package workmail

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/mail"
	"net/url"
	"strings"
	"testing"
	"time"

	"golang.org/x/oauth2"
)

const origin = "https://shop.example"

type vault map[Member]Connection

func (v vault) Load(_ context.Context, m Member) (Connection, bool, error) {
	c, ok := v[m]
	return c, ok, nil
}
func (v vault) Save(_ context.Context, m Member, c Connection) error { v[m] = c; return nil }
func (v vault) Delete(_ context.Context, m Member) error             { delete(v, m); return nil }

type transport func(*http.Request) (*http.Response, error)

func (fn transport) RoundTrip(r *http.Request) (*http.Response, error) { return fn(r) }

type fixture struct {
	server                       http.Handler
	s                            Session
	store                        vault
	provider, address, challenge string
	delivered                    []string
	reject                       bool
}

func setup(t *testing.T, provider string) *fixture {
	t.Helper()
	f := &fixture{provider: provider, store: vault{}, address: "alex@shop.example",
		s: Session{Member: Member{WorkspaceID: "shop", UserID: "ops"}, LoginID: "login", VerifiedEmail: "alex@shop.example"}}
	var err error
	f.server, err = New(Config{Origin: origin, Vault: f.store,
		Clients: map[string]Client{provider: {ID: "client", Secret: "sample-secret", Tenant: "12345678-abcd-1234-abcd-1234567890ab"}},
		Session: func(r *http.Request) (Session, bool) { return f.s, f.s.LoginID != "" },
		Directory: func(_ context.Context, m Member) (map[string]string, error) {
			if m != f.s.Member {
				t.Fatal("wrong directory scope")
			}
			return map[string]string{"finance": "kyle@shop.example"}, nil
		},
		Contacts: func(_ context.Context, m Member) ([]string, error) {
			if m != f.s.Member {
				t.Fatal("wrong contacts scope")
			}
			return []string{"contact@example.org", "invalid address"}, nil
		},
		Recipient: func(_ context.Context, m Member) (string, bool) {
			return "kyle@shop.example", m == (Member{WorkspaceID: "shop", UserID: "finance"})
		},
		Transport: transport(func(r *http.Request) (*http.Response, error) {
			if r.URL.Scheme != "https" {
				t.Fatal("unexpected outbound protocol")
			}
			status := 200
			result := "{}"
			if strings.HasSuffix(r.URL.Path, "/token") {
				if r.FormValue("grant_type") == "authorization_code" {
					if r.FormValue("code") != "code" || oauth2.S256ChallengeFromVerifier(r.FormValue("code_verifier")) != f.challenge {
						t.Fatal("invalid PKCE")
					}
				} else if r.FormValue("refresh_token") != "saved-token" {
					t.Fatal("bad refresh")
				}
				result = `{"access_token":"test-access","token_type":"Bearer","refresh_token":"saved-token","expires_in":3600}`
			} else {
				if r.Header.Get("Authorization") != "Bearer test-access" {
					t.Fatal("missing delegated token")
				}
				switch r.URL.Host + r.URL.Path {
				case "openidconnect.googleapis.com/v1/userinfo":
					result = `{"sub":"employee","hd":"shop.example","email_verified":true,"email":"` + f.address + `"}`
				case "graph.microsoft.com/v1.0/me":
					result = `{"id":"employee","mail":"` + f.address + `"}`
				case "gmail.googleapis.com/gmail/v1/users/me/messages/send":
					var body struct{ Raw string }
					if provider != "google" || json.NewDecoder(r.Body).Decode(&body) != nil {
						t.Fatal("invalid Gmail payload")
					}
					raw, err := base64.RawURLEncoding.DecodeString(body.Raw)
					if err != nil || !strings.Contains(string(raw), "From: <alex@shop.example>") || !strings.Contains(string(raw), "Subject: Update") ||
						!strings.Contains(string(raw), base64.StdEncoding.EncodeToString([]byte("Good morning"))) {
						t.Fatalf("wrong MIME message %q", raw)
					}
					f.delivered = append(f.delivered, string(raw))
				case "graph.microsoft.com/v1.0/me/sendMail":
					data, _ := io.ReadAll(r.Body)
					if provider != "microsoft" || !strings.Contains(string(data), `"content":"Good morning"`) || !strings.Contains(string(data), `"subject":"Update"`) {
						t.Fatal("invalid Microsoft payload")
					}
					f.delivered = append(f.delivered, string(data))
					status = 202
				default:
					t.Fatalf("unexpected outbound URL %s", r.URL)
				}
				if f.reject && r.Method == "POST" {
					status = 500
				}
			}
			return &http.Response{StatusCode: status, Header: http.Header{"Content-Type": []string{"application/json"}}, Body: io.NopCloser(strings.NewReader(result))}, nil
		}),
	})
	if err != nil {
		t.Fatal(err)
	}
	return f
}

func (f *fixture) request(t *testing.T, path, body string, want int) *httptest.ResponseRecorder {
	t.Helper()
	method := "GET"
	if body != "" {
		method = "POST"
	}
	req := httptest.NewRequest(method, origin+Prefix+path, strings.NewReader(body))
	req.Header.Set("Origin", origin)
	if strings.HasPrefix(body, "{") {
		req.Header.Set("Content-Type", "application/json")
	} else {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	w := httptest.NewRecorder()
	f.server.ServeHTTP(w, req)
	if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("%s returned %v, expected %v: %s", path, w.Code, want, w.Body)
	}
	for _, secret := range []string{"saved-token", "sample-secret", "test-access"} {
		if strings.Contains(w.Body.String(), secret) || strings.Contains(w.Header().Get("Location"), secret) {
			t.Fatal("exposed provider secret")
		}
	}
	return w
}

func (f *fixture) start(t *testing.T) string {
	t.Helper()
	w := f.request(t, "connect", "userId=ops&provider="+f.provider, 303)
	target, err := url.Parse(w.Header().Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	q := target.Query()
	f.challenge = q.Get("code_challenge")
	if q.Get("state") == "" || q.Get("code_challenge_method") != "S256" || f.challenge == "" ||
		q.Get("redirect_uri") != origin+Prefix+f.provider+"/callback" ||
		!strings.Contains(strings.ToLower(q.Get("scope")), "mail.send") {
		t.Fatal("bad authorization request")
	}
	return f.provider + "/callback?code=code&state=" + q.Get("state")
}

const internal = `{"userId":"ops","recipientId":"finance","subject":"Update","body":"Good morning"}`
const external = `{"userId":"ops","to":"outside@example.org","subject":"Update","body":"Good morning"}`

func TestMailFiles(t *testing.T) {
	const name = "pièce 1.csv"
	content := bytes.Repeat([]byte{0, 255, 123}, 48000)
	files := []attachment{{Name: name, Content: content}, {Name: "other.txt", Content: []byte("second")}}
	withFiles := func(files []attachment) string {
		body, err := json.Marshal(files)
		if err != nil {
			t.Fatal(err)
		}
		return strings.TrimSuffix(external, "}") + `,"attachments":` + string(body) + "}"
	}
	for _, provider := range []string{"google", "microsoft"} {
		t.Run(provider, func(t *testing.T) {
			f := setup(t, provider)
			f.request(t, f.start(t), "", 200)
			f.request(t, "send", withFiles(files), 202)
			if provider == "microsoft" {
				var body struct {
					Message struct {
						Attachments []struct {
							Name         string
							ContentBytes []byte
							Type         string `json:"@odata.type"`
						}
					}
				}
				if err := json.Unmarshal([]byte(f.delivered[0]), &body); err != nil {
					t.Fatal(err)
				}
				got := body.Message.Attachments
				if len(got) != len(files) {
					t.Fatal("missing Graph attachments")
				}
				for i, file := range files {
					if got[i].Type != "#microsoft.graph.fileAttachment" || got[i].Name != file.Name || !bytes.Equal(got[i].ContentBytes, file.Content) {
						t.Fatal("invalid Graph attachment")
					}
				}
				return
			}
			msg, err := mail.ReadMessage(strings.NewReader(f.delivered[0]))
			if err != nil {
				t.Fatal(err)
			}
			kind, params, err := mime.ParseMediaType(msg.Header.Get("Content-Type"))
			if err != nil || kind != "multipart/mixed" {
				t.Fatal("expected MIME multipart")
			}
			reader := multipart.NewReader(msg.Body, params["boundary"])
			for _, file := range append([]attachment{{Content: []byte("Good morning")}}, files...) {
				part, err := reader.NextPart()
				if err != nil {
					t.Fatal(err)
				}
				got, err := io.ReadAll(base64.NewDecoder(base64.StdEncoding, part))
				if err != nil || part.FileName() != file.Name || !bytes.Equal(got, file.Content) {
					t.Fatal("invalid MIME part")
				}
			}
			if _, err := reader.NextPart(); err != io.EOF {
				t.Fatal("unexpected MIME part")
			}
		})
	}
	f := setup(t, "google")
	f.request(t, f.start(t), "", 200)
	for _, invalid := range []string{"../data", "bad\r\nBcc: me", " ", strings.Repeat("x", 256)} {
		f.request(t, "send", withFiles([]attachment{{Name: invalid, Content: content}}), 400)
	}
	f.request(t, "send", withFiles([]attachment{files[1], files[1], files[1], files[1], files[1], files[1]}), 400)
	f.request(t, "send", withFiles([]attachment{{Name: "one", Content: make([]byte, maxFileBytes)}, files[1]}), 400)
	if len(f.delivered) > 0 {
		t.Fatal("sent an invalid attachment")
	}
}

func (f *fixture) disconnect(t *testing.T) {
	t.Helper()
	if err := f.server.(Service).Disconnect(context.Background(), f.s.Member); err != nil {
		t.Fatal(err)
	}
}

func TestManagedMailbox(t *testing.T) {
	f := setup(t, "google")
	f.request(t, f.start(t), "", 200)
	f.request(t, "disconnect", "userId=ops", 404)
	f.request(t, f.start(t), "", 200) // Renewing the same identity is allowed.
	original := f.store[f.s.Member]
	for _, field := range []string{"provider", "subject", "address"} {
		stored := original
		switch field {
		case "provider":
			stored.Provider = "microsoft"
		case "subject":
			stored.Subject = "previous-employee"
		case "address":
			stored.Address = "previous@shop.example"
		}
		f.store[f.s.Member] = stored
		f.request(t, f.start(t), "", 409)
		if got := f.store[f.s.Member]; got.Provider != stored.Provider || got.Subject != stored.Subject || got.Address != stored.Address {
			t.Fatalf("replaced managed mailbox after %s changed", field)
		}
	}
	f.disconnect(t)
	f.request(t, f.start(t), "", 200)
}

func TestWorkspaceMail(t *testing.T) {
	for _, name := range []string{"google", "microsoft"} {
		t.Run(name, func(t *testing.T) {
			f := setup(t, name)
			f.request(t, "send", internal, 409)
			cb := f.start(t)
			f.request(t, cb, "", 200)
			f.request(t, cb, "", 400)
			f.request(t, "disconnect", "userId=ops", 404)
			if f.store[f.s.Member].Provider != name {
				t.Fatal("member disconnected managed email")
			}
			status := f.request(t, "status?userId=ops&recipientId=finance", "", 200)
			if !strings.Contains(status.Body.String(), name) || !strings.Contains(status.Body.String(), "kyle@shop.example") {
				t.Fatal("incomplete account")
			}
			if !strings.Contains(status.Body.String(), `"contacts":["contact@example.org"]`) ||
				!strings.Contains(status.Body.String(), `"directory":{"finance":"kyle@shop.example"}`) {
				t.Fatal("invalid address suggestions")
			}
			f.request(t, "send", internal, 202)
			f.request(t, "send", strings.Replace(internal, "finance", "unknown", 1), 403)
			f.request(t, "send", strings.Replace(internal, "ops", "admin", 1), 403)
			f.request(t, "send", strings.Replace(internal, "Update", `OK\r\nBcc: other@example.org`, 1), 400)
			f.request(t, "send", strings.Replace(internal, `"body"`, `"to":"other@example.org","body"`, 1), 400)
			f.request(t, "send", strings.Replace(internal, `"body"`, `"from":"other@example.org","body"`, 1), 400)
			f.request(t, "send", strings.Replace(external, "outside@example.org", "x@example.org,second@example.org", 1), 400)
			expired := f.store[f.s.Member]
			expired.Token.Expiry = time.Now().Add(-time.Hour)
			f.store[f.s.Member] = expired
			f.request(t, "send", external, 202)
			if len(f.delivered) != 2 || !strings.Contains(f.delivered[0], "kyle@shop.example") || !strings.Contains(f.delivered[1], "outside@example.org") ||
				f.store[f.s.Member].Token.Expiry.Before(time.Now()) {
				t.Fatal("wrong recipients or expired token")
			}
			multiple := strings.Replace(external, `"to":"outside@example.org"`, `"recipients":[{"to":"outside@example.org"},{"recipientId":"finance"},{"to":"KYLE@shop.example"}]`, 1)
			f.request(t, "send", strings.Replace(multiple, "finance", "unknown", 1), 403)
			f.request(t, "send", strings.Replace(multiple, "KYLE@shop.example", `bad\r\nBcc: a@example.org`, 1), 400)
			f.request(t, "send", multiple, 202)
			if len(f.delivered) != 3 || !strings.Contains(f.delivered[2], "outside@example.org") || strings.Count(strings.ToLower(f.delivered[2]), "kyle@shop.example") != 1 {
				t.Fatal("expected one delivery with two unique recipients")
			}
			f.reject = true
			f.request(t, "send", internal, 502)
			f.address = "other@shop.example"
			f.request(t, "send", internal, 409)
			if len(f.delivered) != 4 {
				t.Fatal("attempted to send with the wrong mailbox")
			}
			f.disconnect(t)
			f.request(t, "send", internal, 409)
		})
	}
}

func TestRelayHistory(t *testing.T) {
	f := setup(t, "google")
	const path = "history?userId=ops"
	f.request(t, path, "", 409)
	f.request(t, f.start(t), "", 200)
	f.request(t, path, "", 204)
	calls := 0
	f.server.(*handler).cfg.History = func(_ context.Context, m Member, address string) ([]MailHeader, error) {
		calls++
		if m != (Member{WorkspaceID: "shop", UserID: "ops"}) || address != "alex@shop.example" {
			t.Fatal("wrong mailbox")
		}
		return []MailHeader{{ID: "123", From: "other@example.org", Recipients: []string{address}, Subject: "Quote"}}, nil
	}
	f.request(t, "history?userId=admin", "", 403)
	result := f.request(t, path, "", 200)
	if !strings.Contains(result.Body.String(), "other@example.org") {
		t.Fatal("missing external sender")
	}
	f.s.VerifiedEmail = "replacement@shop.example"
	f.request(t, path, "", 409)
	f.s.VerifiedEmail = f.address
	f.disconnect(t)
	f.request(t, path, "", 409)
	if calls != 1 {
		t.Fatal("mailbox read outside the verified session")
	}
}

func TestIsolation(t *testing.T) {
	f := setup(t, "google")
	req := httptest.NewRequest("POST", origin+Prefix+"send", strings.NewReader(external))
	req.Header.Set("Origin", "https://other.example")
	w := httptest.NewRecorder()
	f.server.ServeHTTP(w, req)
	if w.Code != 403 {
		t.Fatal("unexpected cross-origin access")
	}
	cb := f.start(t)
	f.s.LoginID = "different-login"
	f.request(t, cb, "", 400)
	cb = f.start(t)
	f.s.WorkspaceID = "other"
	f.request(t, cb, "", 400)
	f.s.WorkspaceID = "shop"
	f.address = "other@shop.example"
	f.request(t, f.start(t), "", 403)
	f.s.LoginID = ""
	f.request(t, "send", internal, 401)
	if len(f.store) != 0 || len(f.delivered) != 0 {
		t.Fatal("unauthorized connection")
	}
	if _, err := New(Config{}); err == nil {
		t.Fatal("missing configuration accepted")
	}
	if _, err := provider("microsoft", Client{ID: "a", Secret: "b", Tenant: "common"}, ""); err == nil {
		t.Fatal("missing organization restriction")
	}
}
