package workmail

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/coreos/go-oidc/v3/oidc/oidctest"
)

const (
	directoryID    = "12345678-abcd-1234-abcd-1234567890ab"
	subscriptionID = "87654321-dcba-4321-dcba-ba0987654321"
)

var googleConfig = PubSub{Topic: "projects/shop/topics/gmail", Subscription: "projects/shop/subscriptions/relay", ServiceAccount: "relay@shop.iam.gserviceaccount.com"}

func postHook(t *testing.T, h http.Handler, path, token string, payload any, expect int) string {
	t.Helper()
	raw, _ := json.Marshal(payload)
	req := httptest.NewRequest(http.MethodPost, origin+Prefix+path, strings.NewReader(string(raw)))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	if w.Code != expect {
		t.Fatalf("hook returned %d, expected %d", w.Code, expect)
	}
	return w.Body.String()
}

func TestGmailNotificationVerification(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	keys := &oidctest.Server{Algorithms: []string{oidc.RS256}, PublicKeys: []oidctest.PublicKey{{PublicKey: key.Public(), KeyID: "test", Algorithm: oidc.RS256}}}
	keys.SetIssuer("https://accounts.google.com")
	f := liveFixture(t, "google", &PushConfig{Google: &googleConfig}, func(r *http.Request) *http.Response {
		switch r.URL.String() {
		case "https://www.googleapis.com/oauth2/v3/certs":
			if r.Header.Get("Authorization") != "" {
				t.Error("forwarded mailbox token")
			}
			w := httptest.NewRecorder()
			r.URL.Path = "/keys"
			keys.ServeHTTP(w, r)
			return w.Result()
		case gmailAPI + "watch":
			var request struct {
				TopicName string
				LabelIDs  []string
			}
			if r.Method != "POST" || json.NewDecoder(r.Body).Decode(&request) != nil || request.TopicName != googleConfig.Topic || len(request.LabelIDs) != 2 {
				t.Error("wrong watch registration")
			}
			return providerResponse(map[string]string{"expiration": fmt.Sprint(time.Now().Add(6 * 24 * time.Hour).UnixMilli())})
		case gmailAPI + "stop":
			if r.Method != "POST" {
				t.Error("wrong watch cleanup")
			}
			return providerResponse(nil)
		}
		return nil
	})
	h := f.server.(*handler)
	r := httptest.NewRequest("GET", origin+Prefix+"events?userId=ops", nil)
	l := &listener{changed: make(chan struct{}, 1), cancel: func() {}}
	c, remove, err := h.subscribe(t.Context(), r, f.s, l)
	if err != nil {
		t.Fatal(err)
	}
	defer remove()
	if c.Watch.ID != f.address || time.Until(c.Watch.Expires) < time.Hour {
		t.Fatal("watch missing")
	}
	sign := func(audience, account string, verified bool) string {
		claims, _ := json.Marshal(map[string]any{"iss": "https://accounts.google.com", "aud": audience, "sub": "push-service",
			"iat": time.Now().Unix(), "exp": time.Now().Add(time.Hour).Unix(), "email": account, "email_verified": verified})
		return oidctest.SignIDToken(key, "test", oidc.RS256, string(claims))
	}
	const path = "google/push"
	const audience = origin + Prefix + path
	token := sign(audience, googleConfig.ServiceAccount, true)
	data := func(addr, subscription string) any {
		msg, _ := json.Marshal(map[string]any{"emailAddress": addr, "historyId": 12345})
		return map[string]any{"subscription": subscription, "message": map[string]string{"data": base64.StdEncoding.EncodeToString(msg)}}
	}
	event := data(f.address, googleConfig.Subscription)
	for _, invalid := range []string{"", "not-signed", sign(audience, "other@shop.example", true), sign("other", googleConfig.ServiceAccount, true), sign(audience, googleConfig.ServiceAccount, false)} {
		postHook(t, h, path, invalid, event, 401)
	}
	postHook(t, h, path, token, data(f.address, "another-workspace"), 403)
	postHook(t, h, path, token, data("different@shop.example", googleConfig.Subscription), 204)
	if len(l.changed) > 0 {
		t.Fatal("cross-account signal")
	}
	postHook(t, h, path, token, event, 204)
	postHook(t, h, path, token, event, 204)
	if len(l.changed) != 1 {
		t.Fatal("push signal was missing or duplicated")
	}
	f.request(t, "disconnect", "userId=ops", 204)
}

func waitForListeners(t *testing.T, ctx context.Context, hub *eventHub, member Member, count int) {
	t.Helper()
	for {
		hub.mu.Lock()
		ready := len(hub.byMember[member]) == count
		hub.mu.Unlock()
		if ready {
			return
		}
		select {
		case <-ctx.Done():
			t.Fatal("socket registration stalled")
		case <-time.After(time.Millisecond):
		}
	}
}

func TestGraphWebSocket(t *testing.T) {
	var watchers, removed atomic.Int32
	f := liveFixture(t, "microsoft", &PushConfig{Microsoft: true}, func(r *http.Request) *http.Response {
		switch r.URL.String() {
		case graphAPI + "subscriptions":
			var sub struct {
				Resource, ClientState, NotificationURL string
				ExpirationDateTime                     time.Time
			}
			if r.Method != "POST" || json.NewDecoder(r.Body).Decode(&sub) != nil || sub.Resource != "users/employee/messages" ||
				sub.NotificationURL != origin+Prefix+"microsoft/push" || len(sub.ClientState) < 40 || time.Until(sub.ExpirationDateTime) > 7*24*time.Hour {
				t.Error("invalid Graph subscription")
			}
			watchers.Add(1)
			return providerResponse(map[string]any{"id": subscriptionID, "expirationDateTime": sub.ExpirationDateTime})
		case graphAPI + "subscriptions/" + subscriptionID:
			if r.Method == "DELETE" {
				removed.Add(1)
				return providerResponse(nil)
			}
			if r.Method != "PATCH" {
				t.Error("invalid renewal")
			}
			return providerResponse(map[string]any{"id": subscriptionID, "expirationDateTime": time.Now().Add(6 * 24 * time.Hour)})
		}
		return nil
	})
	h := f.server.(*handler)
	h.cfg.History = func(context.Context, Member, string) ([]MailHeader, error) { return nil, nil }
	if !strings.Contains(f.request(t, "history?userId=ops", "", 200).Body.String(), `"realtime":true`) {
		t.Fatal("missing socket flag")
	}
	challenge := postHook(t, h, "microsoft/push?validationToken=hello%20%2B%20world", "", nil, 200)
	if challenge != "hello + world" {
		t.Fatal("wrong validation response")
	}
	server := httptest.NewServer(h)
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	socket := "ws" + strings.TrimPrefix(server.URL, "http") + Prefix + "events?userId=ops"
	options := &websocket.DialOptions{Host: "shop.example", HTTPHeader: http.Header{"Origin": {"https://other.example"}}}
	if conn, res, err := websocket.Dial(ctx, socket, options); err == nil || res == nil || res.StatusCode != 403 {
		if conn != nil {
			conn.CloseNow()
		}
		t.Fatal("cross-origin subscription")
	}
	options.HTTPHeader.Set("Origin", origin)
	f.request(t, "events?userId=another", "", 403)
	connect := func(n int) *websocket.Conn {
		t.Helper()
		conn, _, err := websocket.Dial(ctx, socket, options)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { conn.CloseNow() })
		waitForListeners(t, ctx, h.events, f.s.Member, n)
		return conn
	}
	first, second := connect(1), connect(2)
	linked := f.store[f.s.Member]
	if watchers.Load() != 1 || linked.Watch.ID != subscriptionID {
		t.Fatal("tabs did not share a subscription")
	}
	signal := func(secret, tenant, resource string, expect int) {
		payload := map[string]any{"value": []any{map[string]string{"tenantId": tenant, "resource": resource, "clientState": secret, "subscriptionId": subscriptionID}}}
		postHook(t, h, "microsoft/push", "", payload, expect)
	}
	const resource = "Users/employee/Messages/example"
	signal("incorrect-secret", directoryID, resource, 403)
	signal(linked.Watch.Secret, "another-tenant", resource, 403)
	signal(linked.Watch.Secret, directoryID, "users/another/messages/test", 403)
	read := func(conn *websocket.Conn) {
		t.Helper()
		kind, msg, err := conn.Read(ctx)
		if err != nil || kind != websocket.MessageText || string(msg) != `{"type":"mail.changed"}` {
			t.Fatalf("unexpected event: %s %v", msg, err)
		}
	}
	signal(linked.Watch.Secret, directoryID, resource, 202)
	read(first)
	read(second)
	f.request(t, "send", internal, 202)
	read(first)
	read(second)
	expiring := linked
	expiring.Watch.Expires = time.Now().Add(time.Hour)
	renewed, err := h.watch(ctx, expiring)
	if err != nil || renewed.Secret != expiring.Watch.Secret || time.Until(renewed.Expires) < 24*time.Hour {
		t.Fatal("failed to renew in place")
	}
	f.request(t, "disconnect", "userId=ops", 204)
	if removed.Load() != 1 {
		t.Fatal("subscription not retired")
	}
	if _, _, err := first.Read(ctx); err == nil || ctx.Err() != nil {
		t.Fatal("socket remained active after disconnect")
	}
}

func TestPushDisabledUnlessConfigured(t *testing.T) {
	f := setup(t, "google")
	cfg := f.server.(*handler).cfg
	cfg.Push = &PushConfig{Google: &googleConfig}
	if _, err := New(cfg); err == nil {
		t.Fatal("no workspace pin")
	}
	cfg.WorkspaceID = f.s.WorkspaceID
	if _, err := New(cfg); err == nil {
		t.Fatal("no delegated read consent")
	}
	cfg.ReadMail = true
	cfg.Push.Google = &PubSub{}
	if _, err := New(cfg); err == nil {
		t.Fatal("missing Pub/Sub identity")
	}
	cfg.Push = &PushConfig{Microsoft: true}
	if _, err := New(cfg); err == nil {
		t.Fatal("no Graph client")
	}
}

func TestSocketRevocation(t *testing.T) {
	f := liveFixture(t, "google", &PushConfig{Google: &googleConfig}, func(*http.Request) *http.Response { return nil })
	h := f.server.(*handler)
	c := f.store[f.s.Member]
	c.Watch = Watch{ID: f.address, Expires: time.Now().Add(3 * 24 * time.Hour)}
	f.store[f.s.Member] = c
	var revoked atomic.Bool
	h.cfg.Session = func(*http.Request) (Session, bool) { return f.s, !revoked.Load() }
	server := httptest.NewServer(h)
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(server.URL, "http")+Prefix+"events?userId=ops",
		&websocket.DialOptions{Host: "shop.example", HTTPHeader: http.Header{"Origin": {origin}}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	waitForListeners(t, ctx, h.events, f.s.Member, 1)
	revoked.Store(true)
	h.events.sent(f.s.Member)
	if _, _, err = conn.Read(ctx); websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
		t.Fatalf("revoked session remained active or received a signal: %v", err)
	}
}
