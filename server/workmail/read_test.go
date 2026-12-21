package workmail

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"strings"
	"testing"
)

func liveFixture(t *testing.T, name string, push *PushConfig, provider func(*http.Request) *http.Response) *fixture {
	t.Helper()
	f := setup(t, name)
	cfg := f.server.(*handler).cfg
	cfg.WorkspaceID = f.s.WorkspaceID
	cfg.ReadMail = true
	cfg.Push = push
	fallback := cfg.Transport
	cfg.Transport = transport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Scheme != "https" {
			t.Error("insecure mail request")
		}
		if resp := provider(r); resp != nil {
			if r.URL.Host != "www.googleapis.com" && r.Header.Get("Authorization") != "Bearer test-access" {
				t.Error("missing delegated access token")
			}
			return resp, nil
		}
		return fallback.RoundTrip(r)
	})
	var err error
	f.server, err = New(cfg)
	if err != nil {
		t.Fatal(err)
	}
	f.request(t, f.start(t), "", 200)
	return f
}

func providerResponse(data any) *http.Response {
	w := httptest.NewRecorder()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(data)
	return w.Result()
}

func mockGmailBatch(t *testing.T, r *http.Request) *http.Response {
	t.Helper()
	_, args, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	reader := multipart.NewReader(r.Body, args["boundary"])
	w := httptest.NewRecorder()
	writer := multipart.NewWriter(w)
	w.Header().Set("Content-Type", "multipart/mixed; boundary="+writer.Boundary())
	for _, id := range []string{"m1", "m2"} {
		part, err := reader.NextPart()
		if err != nil {
			t.Fatal(err)
		}
		request, _ := io.ReadAll(part)
		if !strings.HasPrefix(string(request), "GET /gmail/v1/users/me/messages/"+id+"?") || !strings.Contains(string(request), "threadId,labelIds") {
			t.Error("missing Gmail message")
		}
		sender, recipient, body := "kyle@shop.example", "alex@shop.example", "Review order 👋"
		stamp := "1750000000000"
		if id == "m2" {
			sender, recipient, body = recipient, sender, "Order approved"
			stamp = "1750000001000"
		}
		message := map[string]any{
			"id": id, "internalDate": stamp, "threadId": "order",
			"payload": map[string]any{
				"mimeType": "multipart/mixed",
				"headers": []map[string]string{
					{"name": "From", "value": "Author <" + sender + ">"},
					{"name": "To", "value": recipient},
					{"name": "Cc", "value": "visible@shop.example"},
					{"name": "Bcc", "value": "private@shop.example"},
					{"name": "Subject", "value": "=?utf-8?q?Sales_order?="},
				},
				"parts": []map[string]any{
					{"mimeType": "text/plain", "filename": "secret.txt", "body": map[string]string{"data": base64.RawURLEncoding.EncodeToString([]byte("Attachment"))}},
					{"mimeType": "text/plain", "body": map[string]string{"data": base64.RawURLEncoding.EncodeToString([]byte(body))}},
				},
			},
		}
		if id == "m1" {
			message["labelIds"] = []string{"UNREAD"}
		}
		payload, _ := json.Marshal(message)
		out, _ := writer.CreatePart(textproto.MIMEHeader{"Content-Type": {"application/http"}})
		fmt.Fprintf(out, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n%s", len(payload), payload)
	}
	if _, err := reader.NextPart(); err != io.EOF {
		t.Fatal("duplicate API calls for a recycled ID")
	}
	writer.Close()
	return w.Result()
}

func TestMailboxReadAndSearch(t *testing.T) {
	for _, provider := range []string{"google", "microsoft"} {
		t.Run(provider, func(t *testing.T) {
			search := ""
			f := liveFixture(t, provider, nil, func(r *http.Request) *http.Response {
				args := r.URL.Query()
				switch r.URL.Host + r.URL.Path {
				case "gmail.googleapis.com/gmail/v1/users/me/messages":
					if args.Get("q") != search || args.Get("maxResults") != "20" {
						t.Error("invalid Gmail listing")
					}
					if args.Get("labelIds") == "INBOX" {
						return providerResponse(map[string]any{"messages": []map[string]string{{"id": "m1"}}})
					}
					if args.Get("labelIds") != "SENT" {
						t.Error("wrong folder")
					}
					return providerResponse(map[string]any{"messages": []map[string]string{{"id": "m2"}, {"id": "m1"}}})
				case "gmail.googleapis.com/batch/gmail/v1":
					return mockGmailBatch(t, r)
				case "graph.microsoft.com/v1.0/me/mailFolders/inbox/messages", "graph.microsoft.com/v1.0/me/mailFolders/sentitems/messages":
					if !strings.Contains(args.Get("$select"), "conversationId,isRead") || args.Get("$search") != search || args.Get("$top") != "20" || r.Header.Get("Prefer") != `outlook.body-content-type="text"` {
						t.Error("invalid Graph listing")
					}
					sender, recipient, body, id := "kyle@shop.example", "alex@shop.example", "Review order 👋", "m1"
					if strings.Contains(r.URL.Path, "sentitems") {
						sender, recipient, body, id = recipient, sender, "Order approved", "m2"
					}
					mailbox := func(s string) any { return map[string]any{"emailAddress": map[string]string{"address": s}} }
					return providerResponse(map[string]any{"value": []any{map[string]any{
						"id": id, "conversationId": "order", "isRead": id == "m2", "subject": "Sales order", "from": mailbox(sender),
						"toRecipients": []any{mailbox(recipient)}, "ccRecipients": []any{mailbox("visible@shop.example")},
						"bccRecipients":    []any{mailbox("private@shop.example")},
						"body":             map[string]string{"contentType": "text", "content": body},
						"receivedDateTime": "2026-12-01T12:30:00Z", "sentDateTime": "2026-12-01T12:35:00Z",
					}}})
				}
				return nil
			})
			h := f.server.(*handler)
			scope := strings.ToLower(strings.Join(h.providers[provider].Scopes, " "))
			if !strings.Contains(scope, "mail.read") || strings.Contains(scope, "write") {
				t.Fatal("wrong delegated scopes")
			}
			h.cfg.Directory = func(_ context.Context, member Member) (map[string]string, error) {
				if member != f.s.Member {
					t.Fatal("directory requested for another member")
				}
				return map[string]string{"finance": "kyle@shop.example"}, nil
			}
			check := func(w *httptest.ResponseRecorder) {
				var result struct {
					Directory  map[string]string
					Items      []MailHeader
					Searchable bool
					Realtime   *bool
				}
				if json.NewDecoder(w.Body).Decode(&result) != nil || len(result.Items) != 2 || !result.Searchable || result.Realtime == nil || *result.Realtime {
					t.Fatal("invalid history envelope")
				}
				if search == "" && result.Directory["finance"] != "kyle@shop.example" {
					t.Fatal("missing workspace directory")
				}
				a, b := result.Items[0], result.Items[1]
				if a.Unread || !b.Unread || b.ThreadID != "order" || a.ThreadID != b.ThreadID {
					t.Fatal("missing conversation or unread metadata")
				}
				if a.From != f.s.VerifiedEmail || a.Body != "Order approved" || b.Subject != "Sales order" || b.Body != "Review order 👋" || !a.CreatedAt.After(b.CreatedAt) {
					t.Fatalf("incomplete history: %#v", result.Items)
				}
				if strings.Join(b.Recipients, ",") != "alex@shop.example,visible@shop.example" {
					t.Fatal("wrong recipient visibility")
				}
			}
			check(f.request(t, "history?userId=ops", "", 200))
			search = `"sales order"`
			check(f.request(t, "search", "userId=ops&q=sales+order", 200))
			f.request(t, "search", "userId=ops&q=ab", 400)
			f.request(t, "search", "userId=admin&q=private", 403)
			f.s.WorkspaceID = "different-company"
			f.request(t, "history?userId=ops", "", 401)
			f.request(t, "search", "userId=ops&q=private", 401)
			f.s.WorkspaceID = "shop"
			f.address = "former-employee@shop.example"
			f.request(t, "history?userId=ops", "", 409)
		})
	}
}

func TestReadSafeguards(t *testing.T) {
	f := setup(t, "google")
	if strings.Contains(strings.Join(f.server.(*handler).providers["google"].Scopes, " "), "gmail.readonly") {
		t.Error("read without opt-in")
	}
	f.request(t, "search", "userId=ops&q=order", 400)
	cb := f.start(t)
	f.request(t, "disconnect", "userId=ops", 204)
	f.request(t, cb, "", 400)
	f.request(t, f.start(t), "", 200)
	h := f.server.(*handler)
	h.cfg.History = func(context.Context, Member, string) ([]MailHeader, error) {
		delete(f.store, f.s.Member)
		return []MailHeader{{Subject: "Private"}}, nil
	}
	f.request(t, "history?userId=ops", "", 403)
	p := gmailPart{MIMEType: "text/html"}
	p.Body.Data = base64.RawURLEncoding.EncodeToString([]byte(`<p>Review &amp; order</p><script>ignore</script><img src="https://tracker.example/">`))
	if p.text("text/html") != "Review & order" {
		t.Fatal("unsafe HTML conversion")
	}
	if got := plain(strings.Repeat("☃", maxBody), maxBody); len(got) > maxBody || strings.HasSuffix(got, "�") {
		t.Fatal("unsafe body truncation")
	}
}
