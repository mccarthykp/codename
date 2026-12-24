//go:build !norelay

package host_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"codename/api/internal/host"
	"codename/api/internal/relay"
)

func TestRelayHostsShareStorageOnlyWithinWorkspace(t *testing.T) {
	store, err := relay.Open(t.TempDir(), 1)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if mux, err := host.New(relay.Config{}); err == nil || mux != nil {
		t.Fatal("registered incomplete Relay configuration")
	}
	// The two tenants share infrastructure and deliberately reuse user and
	// command IDs. The trusted callback, never the query, selects the tenant.
	registry := make(map[string]http.Handler)
	for _, tenant := range []string{"east", "west"} {
		origin := "https://" + tenant + ".example"
		config := relay.Config{
			Origin: origin,
			Store:  store,
			Session: func(r *http.Request) (relay.Session, bool) {
				c, err := r.Cookie("session")
				if err != nil || c.Value != tenant+"-session" {
					return relay.Session{}, false
				}
				return relay.Session{Member: relay.Member{WorkspaceID: tenant, UserID: "ops"}, LoginID: c.Value}, true
			},
			Active: func(_ context.Context, m relay.Member) bool {
				return m.WorkspaceID == tenant && (m.UserID == "ops" || m.UserID == "finance")
			},
		}
		if mux, err := host.New(config, config); err == nil || mux != nil {
			t.Fatal("accepted duplicate Relay routes")
		}
		mux, err := host.New(config)
		if err != nil {
			t.Fatal(err)
		}
		page, err := relay.Dashboard([]byte("<html><head></head></html>"), tenant)
		if err != nil {
			t.Fatal(err)
		}
		mux.Handle("GET /dashboard.html", page)
		registry[origin] = mux
	}
	router, err := host.Workspaces(registry, trustedOrigin)
	if err != nil {
		t.Fatal(err)
	}
	for _, tenant := range []string{"east", "west"} {
		origin := "https://" + tenant + ".example"
		other := "east"
		if tenant == other {
			other = "west"
		}
		ctx := context.WithValue(t.Context(), ingressKey{}, origin)
		req := httptest.NewRequestWithContext(ctx, http.MethodGet, origin+"/dashboard.html?workspaceId="+other, nil)
		res := httptest.NewRecorder()
		router.ServeHTTP(res, req)
		if res.Code != http.StatusOK || !strings.Contains(res.Body.String(), `content="`+tenant+`"`) {
			t.Fatalf("wrong dashboard for %s: %s", tenant, res.Body.String())
		}
		post := func(base, workspace, login string, want int) {
			t.Helper()
			body := `{"id":"same-client-id-12345","action":"send","peer":"finance","message":"` + tenant + `"}`
			request := httptest.NewRequestWithContext(ctx, http.MethodPost, base+relay.Prefix+"commands?userId=ops&workspaceId="+workspace, strings.NewReader(body))
			request.AddCookie(&http.Cookie{Name: "session", Value: login + "-session"})
			request.Header.Set("Origin", base)
			request.Header.Set("Content-Type", "application/json")
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != want {
				t.Errorf("%s %s returned %d, want %d", base, workspace, response.Code, want)
			}
		}
		post("https://"+other+".example", other, other, http.StatusForbidden)
		post(origin, other, tenant, http.StatusUnauthorized)
		post(origin, tenant, other, http.StatusUnauthorized)
		post(origin, tenant, tenant, http.StatusOK)
	}
	for _, tenant := range []string{"east", "west"} {
		rows, err := store.Changes(t.Context(), relay.Member{WorkspaceID: tenant, UserID: "finance"}, 0, 0, 10)
		if err != nil || len(rows) != 1 || rows[0].Text != tenant {
			t.Fatalf("%s got %+v, %v", tenant, rows, err)
		}
	}
}
