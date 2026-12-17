package agentauth

import (
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/coreos/go-oidc/v3/oidc/oidctest"
	"golang.org/x/oauth2"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// Exercise discovery, the code exchange and signature checks with local keys.
// The transport never connects to an outside service.
func TestSignIn(t *testing.T) {
	for _, name := range []string{"openai", "anthropic"} {
		t.Run(name, func(t *testing.T) { testProvider(t, name) })
	}
}

func testProvider(t *testing.T, name string) {
	const origin = "https://workspace.example"
	issuer, alg := "https://auth.openai.com", oidc.RS256
	client := Client{ID: "example-client", Secret: "example-secret"}
	var key crypto.Signer
	var err error
	if name == "anthropic" {
		issuer, alg = "https://identity.anthropic.com/users", oidc.ES256
		client.Secret = ""
		key, err = ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	} else {
		key, err = rsa.GenerateKey(rand.Reader, 2048)
	}
	if err != nil {
		t.Fatal(err)
	}
	mock := &oidctest.Server{
		Algorithms: []string{alg},
		PublicKeys: []oidctest.PublicKey{{PublicKey: key.Public(), KeyID: "test", Algorithm: alg}},
	}
	mock.SetIssuer(issuer)
	path := Prefix + name
	redirect := origin + path + "/callback"
	var params url.Values
	var exchanges, verified int
	ctx := t.Context()
	mockTransport := transport(func(r *http.Request) (*http.Response, error) {
		w := httptest.NewRecorder()
		if r.URL.String() != issuer+"/token" {
			r.URL.Path = strings.TrimPrefix(r.URL.Path, "/users")
			mock.ServeHTTP(w, r)
			return w.Result(), nil
		}
		exchanges++
		if err := r.ParseForm(); err != nil {
			return nil, err
		}
		if oauth2.S256ChallengeFromVerifier(r.Form.Get("code_verifier")) != params.Get("code_challenge") ||
			r.Form.Get("client_id") != client.ID || r.Form.Get("redirect_uri") != redirect || r.Form.Get("grant_type") != "authorization_code" {
			t.Error("wrong token exchange parameters")
		}
		if id, secret, ok := r.BasicAuth(); name == "openai" {
			if !ok || id != client.ID || secret != client.Secret {
				t.Error("missing client authentication")
			}
		} else if ok || r.Form.Has("client_secret") {
			t.Error("wrong public client parameters")
		}
		claims := map[string]any{"iss": issuer, "aud": client.ID, "nonce": params.Get("nonce"),
			"exp": time.Now().Add(time.Hour).Unix(), "iat": time.Now().Unix(), "sub": "test-user"}
		switch r.Form.Get("code") {
		case "bad-nonce":
			claims["nonce"] = "wrong"
		case "expired":
			claims["exp"] = time.Now().Add(-time.Minute).Unix()
		case "bad-audience":
			claims["aud"] = "other"
		case "bad-issuer":
			claims["iss"] = "https://other.example"
		case "bad-party":
			claims["azp"] = "other"
		case "missing-subject":
			delete(claims, "sub")
		}
		data, _ := json.Marshal(claims)
		token := oidctest.SignIDToken(key, "test", alg, string(data))
		if r.Form.Get("code") == "bad-signature" {
			token = token[:strings.LastIndex(token, ".")] + ".AAAA"
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"id_token": token, "access_token": "sensitive-token", "token_type": "Bearer"})
		return w.Result(), nil
	})
	session := "admin"
	failSave := false
	h, err := New(ctx, Config{Origin: origin, Transport: mockTransport, Clients: map[string]Client{name: client},
		AdminSession: func(*http.Request) (string, bool) { return session, session != "" },
		OnVerified: func(_ context.Context, id string, identity Identity) error {
			if id != "admin" || identity != (Identity{name, issuer, client.ID, "test-user"}) {
				t.Error("unexpected identity")
			}
			if failSave {
				return errors.New("internal failure")
			}
			verified++
			return nil
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path, from string, status int) string {
		t.Helper()
		req := httptest.NewRequestWithContext(ctx, method, path, nil)
		req.Header.Set("Origin", from)
		out := httptest.NewRecorder()
		h.ServeHTTP(out, req)
		body := out.Body.String()
		if out.Code != status || out.Header().Get("Cache-Control") != "no-store" ||
			strings.Contains(body, "sensitive-token") || strings.Contains(body, "example-secret") {
			t.Fatalf("unexpected response %d for %s", out.Code, method)
		}
		return body
	}
	call("POST", path+"/start", "https://other.example", 403)
	session = ""
	call("POST", path+"/start", origin, 403)
	session = "admin"
	var start struct{ URL, RequestID string }
	begin := func() string {
		t.Helper()
		if err := json.Unmarshal([]byte(call("POST", path+"/start", origin, 200)), &start); err != nil {
			t.Fatal(err)
		}
		u, err := url.Parse(start.URL)
		if err != nil {
			t.Fatal(err)
		}
		params = u.Query()
		if params.Get("redirect_uri") != redirect || params.Get("scope") != "openid" || params.Get("response_type") != "code" ||
			params.Get("code_challenge_method") != "S256" || params.Get("nonce") == "" || params.Get("state") == "" ||
			len(start.RequestID) != 43 || start.RequestID == params.Get("state") {
			t.Fatal("invalid authorization request")
		}
		return path + "/callback?state=" + params.Get("state")
	}
	check := func(callback, status string) {
		t.Helper()
		body := call("GET", callback, "", 200)
		if !strings.Contains(body, start.RequestID) || !strings.Contains(body, `postMessage("`+status+`")`) {
			t.Fatalf("unexpected callback: %s", body)
		}
	}
	iss := "&iss=" + url.QueryEscape(issuer)
	old := begin()
	current := begin()
	call("GET", old+iss+"&code=old", "", 400)
	call("GET", current+iss+"&code=x&code=y", "", 400)
	session = "other"
	call("GET", current+iss+"&code=x", "", 400)
	session = ""
	call("GET", current+iss+"&code=x", "", 403)
	session = "admin"
	check(current+iss+"&error=access_denied", "canceled")
	check(begin()+"&iss=wrong&code=x", "failed")
	if name == "anthropic" {
		check(begin()+"&code=x", "failed")
	}
	if exchanges != 0 {
		t.Fatal("untrusted callback triggered token exchange")
	}
	for _, code := range []string{"bad-nonce", "bad-issuer", "bad-audience", "bad-signature", "expired", "missing-subject", "bad-party"} {
		check(begin()+iss+"&code="+code, "failed")
	}
	failSave = true
	check(begin()+iss+"&code=ok", "failed")
	failSave = false
	valid := begin() + iss + "&code=ok"
	check(valid, "confirmed")
	call("GET", valid, "", 400)
	if verified != 1 {
		t.Fatalf("verified %d identities", verified)
	}
}
