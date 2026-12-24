package host_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"codename/api/internal/host"
)

type ingressKey struct{}

func trustedOrigin(ctx context.Context) (string, bool) {
	origin, ok := ctx.Value(ingressKey{}).(string)
	return origin, ok
}

func TestTrustedOriginRequired(t *testing.T) {
	const origin = "https://east.example"
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})
	for _, invalid := range []map[string]http.Handler{
		nil, {origin: nil}, {"http://east.example": handler}, {origin + "/admin": handler},
	} {
		if _, err := host.Workspaces(invalid, trustedOrigin); err == nil {
			t.Fatal("accepted invalid registry")
		}
	}
	registry := map[string]http.Handler{origin: handler}
	if _, err := host.Workspaces(registry, nil); err == nil {
		t.Fatal("accepted missing ingress")
	}
	router, err := host.Workspaces(registry, trustedOrigin)
	if err != nil {
		t.Fatal(err)
	}
	delete(registry, origin)
	registry["https://new.example"] = handler
	for _, tc := range []struct {
		trusted, requested string
		want               int
	}{
		{origin, origin, http.StatusNoContent},
		{"", origin, http.StatusForbidden},
		{"https://west.example", origin, http.StatusForbidden},
		{origin, "https://west.example", http.StatusForbidden},
		{"https://new.example", "https://new.example", http.StatusForbidden},
	} {
		ctx := t.Context()
		if tc.trusted != "" {
			ctx = context.WithValue(ctx, ingressKey{}, tc.trusted)
		}
		req := httptest.NewRequestWithContext(ctx, http.MethodGet, tc.requested+"/?workspaceId=east", nil)
		req.Header.Set("X-Forwarded-Host", "east.example")
		req.Header.Set("X-Forwarded-Proto", "https")
		req.Header.Set("Origin", origin)
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != tc.want {
			t.Errorf("trusted %q, requested %q, got %d", tc.trusted, tc.requested, w.Code)
		}
	}
}
