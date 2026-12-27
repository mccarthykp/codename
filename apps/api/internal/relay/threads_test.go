//go:build !norelay

package relay

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPrivateThreads(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	store := openStore(t, t.TempDir())
	member := Member{WorkspaceID: "demo", UserID: "ops"}
	other := Member{WorkspaceID: "demo", UserID: "admin"}
	const origin = "https://factory.example"
	h, err := New(Config{Origin: origin, Store: store,
		Session: testSession(&member),
		Active:  func(_ context.Context, m Member) bool { return m == member || m == other },
	})
	if err != nil {
		t.Fatal(err)
	}
	request := func(user, body string, want int) {
		t.Helper()
		r := httptest.NewRequest("PUT", origin+Prefix+"threads?workspaceId=demo&userId="+user, strings.NewReader(body))
		r.AddCookie(&http.Cookie{Name: "login", Value: "test-session"})
		r.Header.Set("Origin", origin)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s: %d", body, w.Code)
		}
	}
	request("admin", `{"action":"pin","peer":"ops"}`, 401)
	request("ops", `{"action":"delete","peer":"admin"}`, 400)
	request("ops", `{"action":"mute","action":"pin","peer":"admin"}`, 400)
	request("ops", `{"Action":"pin","peer":"admin"}`, 400)
	request("ops", `{"action":"pin","peer":"admin","userId":"admin"}`, 400)
	request("ops", `{"action":"pin","peer":"admin"}`, 200)
	request("ops", `{"action":"mute","peer":"admin"}`, 200)
	request("ops", `{"action":"unread","peer":"admin"}`, 200)
	state, err := store.ThreadSettings(ctx, member, 0)
	if err != nil || state.Threads["admin"] != (ThreadFlags{Pinned: true, Muted: true, Unread: true}) {
		t.Fatal(state, err)
	}
	if next, err := store.ThreadSettings(ctx, member, state.Revision); err != nil || next != nil {
		t.Fatal(next, err)
	}
	request("ops", `{"action":"readAll"}`, 200)
	next, err := store.ThreadSettings(ctx, member, state.Revision)
	if err != nil || next.Threads["admin"] != (ThreadFlags{Pinned: true, Muted: true}) {
		t.Fatal(next, err)
	}
	request("ops", `{"action":"delete","peer":"admin","through":921}`, 200)
	request("ops", `{"action":"delete","peer":"admin","through":520}`, 200)
	next, err = store.ThreadSettings(ctx, member, next.Revision)
	if err != nil || next.Threads["admin"] != (ThreadFlags{Cleared: 921}) {
		t.Fatal(next, err)
	}
	for _, who := range []Member{other, {WorkspaceID: "another", UserID: "ops"}} {
		if leaked, err := store.ThreadSettings(ctx, who, 0); err != nil || leaked != nil {
			t.Fatal(leaked, err)
		}
	}
}
