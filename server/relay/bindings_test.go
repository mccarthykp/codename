package relay

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMemberBindings(t *testing.T) {
	dir := t.TempDir()
	store := openStore(t, dir)
	const origin = "https://factory.example"
	member := Member{WorkspaceID: "factory", UserID: "ops"}
	h, err := New(Config{
		Origin: origin, Store: store,
		Session: func(*http.Request) (Session, bool) { return Session{member, "login"}, true },
		Active:  func(context.Context, Member) bool { return true },
	})
	if err != nil {
		t.Fatal(err)
	}
	request := func(method, query, body, from string, status int) BindingSettings {
		t.Helper()
		r := httptest.NewRequest(method, origin+Prefix+"bindings?"+query, strings.NewReader(body))
		r.Header.Set("Origin", from)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s: got %d, expected %d", method, body, w.Code, status)
		}
		var result BindingSettings
		if status == 200 && json.Unmarshal(w.Body.Bytes(), &result) != nil {
			t.Fatal(w.Body.String())
		}
		return result
	}
	const query = "workspaceId=factory&userId=ops"
	if got := request("GET", query, "", origin, 200); got.Revision != 0 || len(got.Overrides) != 0 {
		t.Fatal(got)
	}
	const assignment = `{"revision":0,"overrides":{"notifications":"Mod+N","preferences":"Mod+S","messages":"Mod+M","agent":"Mod+A","search":"/","email":"Mod+Enter","modes":{"search":"Hold"}}}`
	request("PUT", query, assignment, "https://elsewhere.example", 403)
	request("PUT", "workspaceId=factory&userId=admin", assignment, origin, 401)
	request("GET", "workspaceId=other&userId=ops", "", origin, 401)
	for _, invalid := range []string{
		`"metaKey":true`, `"ctrlKey":true`, `"agent":{"ctrlKey":true}`, `"agent":"Meta+A"`, `"agent":"Control+A"`,
		`"agent":"Alt+Meta+J"`, `"agent":"Mod+J+K"`, `"agent":"Mod+"`, `"agent":"Mod+K","messages":"Mod+K"`,
		`"agent":"Mod+A","modes":{"agent":"Hold"}`, `"modes":{"ctrlKey":"Press"}`, `"unknown":"J"`, `"agent":null`, `"email":"Meta+Enter"`, `"email":"S"`,
	} {
		request("PUT", query, `{"revision":0,"overrides":{`+invalid+`}}`, origin, 400)
	}
	request("PUT", query, assignment, origin, 204)
	request("PUT", query, `{"revision":0,"overrides":{}}`, origin, 409)
	got := request("GET", query, "", origin, 200)
	if got.Revision != 1 || got.Overrides["agent"] != "Mod+A" {
		t.Fatal(got)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store = openStore(t, dir)
	for _, other := range []Member{{WorkspaceID: "factory", UserID: "admin"}, {WorkspaceID: "other", UserID: "ops"}} {
		if got, err := store.Bindings(t.Context(), other); err != nil || len(got.Overrides) != 0 {
			t.Fatal(got, err)
		}
	}
	saved, err := store.Bindings(t.Context(), member)
	if err != nil || saved.Overrides["preferences"] != "Mod+S" {
		t.Fatal(saved, err)
	}
	saved.Overrides = map[string]any{}
	if err := store.SaveBindings(t.Context(), member, saved); err != nil {
		t.Fatal(err)
	}
	if got, err := store.Bindings(t.Context(), member); err != nil || len(got.Overrides) != 0 || got.Revision != 2 {
		t.Fatal(got, err)
	}
}
