//go:build !norelay

package relay

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"codename/api/internal/delivery"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

// A test host binds one login to a directory member. Query parameters never
// select the identity. Tests can change the signed-in member between requests.
func testSession(member *Member) func(*http.Request) (Session, bool) {
	return func(r *http.Request) (Session, bool) {
		cookie, err := r.Cookie("login")
		if err != nil || cookie.Value != "test-session" {
			return Session{}, false
		}
		return Session{*member, cookie.Value}, true
	}
}

func TestDeliveryAndReplay(t *testing.T) {
	t.Parallel()
	store := openStore(t, t.TempDir())
	srv := httptest.NewUnstartedServer(nil)
	defer srv.Close()
	origin := "http://" + srv.Listener.Addr().String()
	var revoked atomic.Bool
	active := func(_ context.Context, m Member) bool {
		return m.WorkspaceID == "a" && (m.UserID == "bob" || m.UserID == "jo" || m.UserID == "cam" || m.UserID == "dan")
	}
	h, err := New(Config{Origin: origin, Store: store, Active: active,
		Session: func(r *http.Request) (Session, bool) {
			cookie, err := r.Cookie("verified")
			if err != nil || cookie.Value == "bob" && revoked.Load() {
				return Session{}, false
			}
			m := Member{WorkspaceID: "a", UserID: cookie.Value}
			return Session{m, "login"}, active(r.Context(), m)
		}})
	if err != nil {
		t.Fatal(err)
	}
	srv.Config.Handler = h
	srv.Start()
	ctx, stop := context.WithTimeout(t.Context(), 10*time.Second)
	defer stop()
	post := func(c Command) int {
		t.Helper()
		data, _ := json.Marshal(c)
		req, _ := http.NewRequestWithContext(ctx, "POST", srv.URL+Prefix+"commands?userId=jo&workspaceId=a", strings.NewReader(string(data)))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", origin)
		req.AddCookie(&http.Cookie{Name: "verified", Value: "jo"})
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		return res.StatusCode
	}
	dial := func(id, from, after string) (*websocket.Conn, int) {
		headers := http.Header{}
		headers.Set("Origin", from)
		headers.Set("Cookie", "verified=bob")
		conn, res, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(srv.URL, "http")+Prefix+"events?workspaceId=a&userId="+id+"&after="+after, &websocket.DialOptions{HTTPHeader: headers})
		if res == nil {
			t.Fatal(err)
		}
		if conn != nil {
			t.Cleanup(func() { conn.CloseNow() })
		}
		return conn, res.StatusCode
	}
	for _, bad := range []struct {
		user, origin, after string
		status              int
	}{
		{"jo", origin, "", 401}, {"bob", "https://outside.invalid", "", 403}, {"bob", origin, "-1", 400},
	} {
		if _, code := dial(bad.user, bad.origin, bad.after); code != bad.status {
			t.Fatal("incorrect handshake", code)
		}
	}
	type frame struct {
		Type  string
		Shard int
		Items []Message
	}
	receive := func(c *websocket.Conn, kind string) frame {
		t.Helper()
		var f frame
		if err := wsjson.Read(ctx, c, &f); err != nil || f.Type != kind {
			t.Fatal("unexpected frame", err, f)
		}
		return f
	}
	conn, status := dial("bob", origin, "")
	if status != 101 {
		t.Fatal(status)
	}
	receive(conn, "ready")
	if post(send("bob", "one")) != 200 {
		t.Fatal("first send")
	}
	first := receive(conn, "changes")
	if len(first.Items) != 1 || first.Items[0].Text != "one" {
		t.Fatal(first)
	}
	_ = conn.CloseNow()
	if post(send("bob", "two")) != 200 {
		t.Fatal("second send")
	}
	cursors := []string{"0", "0", "0", "0"}
	cursors[first.Shard] = fmt.Sprint(first.Items[0].Version)
	conn, status = dial("bob", origin, strings.Join(cursors, ","))
	if status != 101 {
		t.Fatal(status)
	}
	replay := receive(conn, "changes")
	if len(replay.Items) != 1 || replay.Items[0].Text != "two" {
		t.Fatal(replay)
	}
	receive(conn, "ready")
	if post(newGroup("bob", "cam", "dan")) != 200 {
		t.Fatal("group creation")
	}
	group := receive(conn, "changes")
	if len(group.Items) != 1 || !group.Items[0].CreatedGroup {
		t.Fatal("group creation exposed prior direct chat", group)
	}
	id := group.Items[0].GroupID
	cursors[replay.Shard] = fmt.Sprint(replay.Items[0].Version)
	cursors[group.Shard] = fmt.Sprint(group.Items[0].Version)
	if post(removeMember(id, "bob")) != 200 {
		t.Fatal("group removal")
	}
	checkDeparture := func() {
		t.Helper()
		f := receive(conn, "changes")
		if len(f.Items) != 1 || f.Items[0].ID != group.Items[0].ID || !f.Items[0].Left ||
			!f.Items[0].Read || f.Items[0].Version <= group.Items[0].Version {
			t.Fatal("invalid departure history", f)
		}
	}
	checkDeparture()
	_ = conn.CloseNow()
	if post(send(id, "only current members")) != 200 {
		t.Fatal("post-departure message")
	}
	conn, status = dial("bob", origin, strings.Join(cursors, ","))
	if status != 101 {
		t.Fatal(status)
	}
	checkDeparture()
	receive(conn, "ready")
	revoked.Store(true)
	if post(send("bob", "private")) != 200 {
		t.Fatal("third send")
	}
	if _, _, err := conn.Read(ctx); websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
		t.Fatal("revocation", err)
	}
}

func TestCommandPartLimit(t *testing.T) {
	const command = `{"action":"send"}`
	for _, extra := range []int{0, 1} {
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		if err := form.WriteField("command", command+strings.Repeat(" ", maxCommandBytes-len(command)+extra)); err != nil {
			t.Fatal(err)
		}
		if err := form.Close(); err != nil {
			t.Fatal(err)
		}
		err := upload(multipart.NewReader(&body, form.Boundary()), &Command{})
		if (err != nil) != (extra > 0) {
			t.Fatalf("extra bytes %d: %v", extra, err)
		}
	}
}

func TestWritePolicy(t *testing.T) {
	t.Parallel()
	s := openStore(t, t.TempDir())
	identity := Member{WorkspaceID: "shop", UserID: "alex"}
	h, err := New(Config{Origin: "https://workspace.test", Store: s,
		Session: testSession(&identity),
		Active: func(ctx context.Context, m Member) bool {
			return m.WorkspaceID == "shop" && (m.UserID == "kevin" || m.UserID == "alex")
		}})
	if err != nil {
		t.Fatal(err)
	}
	login := "test-session"
	write := func(origin, user, workspace, body string) int {
		r := httptest.NewRequest("POST", "https://workspace.test/api/relay/commands?userId="+user+"&workspaceId="+workspace, strings.NewReader(body))
		r.AddCookie(&http.Cookie{Name: "login", Value: login})
		r.Header.Set("Origin", origin)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}
	origin := "https://workspace.test"
	data, _ := json.Marshal(send("kevin", "ok"))
	for _, bad := range []struct {
		origin, user, workspace, payload string
		status                           int
	}{
		{"", "alex", "shop", string(data), 403},
		{origin, "alex", "other", string(data), 401},
		{origin, "kevin", "shop", string(data), 401},
		{origin, "alex", "shop", strings.Replace(string(data), "kevin", "former", 1), 403},
		{origin, "alex", "shop", strings.Replace(string(data), "{", "{\"senderId\":\"kevin\",", 1), 400},
		{origin, "alex", "shop", string(data) + string(data), 400},
		{origin, "alex", "shop", strings.Replace(string(data), "{", `{"peer":"kevin",`, 1), 400},
		{origin, "alex", "shop", strings.Replace(string(data), `"action"`, `"Action"`, 1), 400},
	} {
		if code := write(bad.origin, bad.user, bad.workspace, bad.payload); code != bad.status {
			t.Errorf("want %d got %d", bad.status, code)
		}
	}
	login = "expired"
	if code := write(origin, "alex", "shop", string(data)); code != 401 {
		t.Fatal("invalid login", code)
	}
	for shard := range s.Shards() {
		if rows, err := s.Changes(t.Context(), identity, shard, 0, 1); err != nil || len(rows) != 0 {
			t.Fatal("rejected command persisted", rows, err)
		}
	}
	login = "test-session"
	if code := write(origin, "alex", "shop", string(data)); code != 200 {
		t.Fatal(code)
	}
	identity.UserID = "former"
	if code := write(origin, "former", "shop", string(data)); code != 401 {
		t.Fatal("inactive account", code)
	}
	identity.UserID = "alex"
	for _, emoji := range []string{"©️", "🏴", "👩🏽‍🔧", "🇺🇸", "2️⃣", "👍", "👨‍👩‍👦"} {
		if !validEmoji(emoji) {
			t.Fatalf("rejected %q", emoji)
		}
	}
	for _, emoji := range []string{"bad", "👋👋", "", "^", "~", "🇺", "🏽"} {
		c := Command{ID: rand.Text(), Peer: "kevin", Action: "react", Targets: []string{"rl-0-" + rand.Text()}, Emoji: emoji}
		if validate(identity, c) == nil {
			t.Fatal("accepted invalid emoji")
		}
	}
}

func TestSendRechecksLoginBeforeCommit(t *testing.T) {
	t.Parallel()
	const origin = "https://workspace.test"
	dir := t.TempDir()
	store := openStore(t, dir)
	sender := Member{WorkspaceID: "shop", UserID: "alex"}
	peer := Member{WorkspaceID: "shop", UserID: "kevin"}
	hub := &delivery.Hub{}
	changes, release := hub.Subscribe(peer)
	defer release()
	payload, err := json.Marshal(send(peer.UserID, "private"))
	if err != nil {
		t.Fatal(err)
	}
	login := testSession(&sender)
	post := func(rotate bool, want int) {
		t.Helper()
		var uploaded bytes.Buffer
		h, err := New(Config{Origin: origin, Store: store, Bus: hub,
			Active: func(_ context.Context, m Member) bool { return m == sender || m == peer },
			Session: func(r *http.Request) (Session, bool) {
				current, ok := login(r)
				// The same member has a different login once the body arrives.
				if rotate && uploaded.Len() > 0 {
					current.LoginID = "replacement"
				}
				return current, ok
			},
		})
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest("POST", origin+Prefix+"commands?userId=alex&workspaceId=shop", io.TeeReader(bytes.NewReader(payload), &uploaded))
		r.AddCookie(&http.Cookie{Name: "login", Value: "test-session"})
		r.Header.Set("Origin", origin)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want || !bytes.Equal(uploaded.Bytes(), payload) || (want != http.StatusOK && w.Body.Len() != 0) {
			t.Fatalf("expected %d after the upload, got %d with %d response bytes", want, w.Code, w.Body.Len())
		}
		if (len(changes) > 0) != (want == http.StatusOK) {
			t.Fatal("delivery signal did not match commit outcome")
		}
	}
	post(true, http.StatusUnauthorized)
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	post(false, http.StatusServiceUnavailable)
	store = openStore(t, dir)
	for shard := range store.Shards() {
		if rows, err := store.Changes(t.Context(), peer, shard, 0, 1); err != nil || len(rows) != 0 {
			t.Fatal("uncommitted message appeared after restart", err)
		}
	}
	post(false, http.StatusOK)
}
