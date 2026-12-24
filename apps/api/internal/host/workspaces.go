package host

import (
	"context"
	"errors"
	"maps"
	"net/http"

	"codename/api/internal/workspace"
)

// Workspaces routes to one registered host per canonical HTTPS origin.
// Trusted ingress middleware must attest the origin in the request context.
// A match selects a handler only. It never authenticates a member.
func Workspaces(registry map[string]http.Handler, verifiedOrigin func(context.Context) (string, bool)) (http.Handler, error) {
	if len(registry) == 0 || verifiedOrigin == nil {
		return nil, errors.New("workspace registry and trusted ingress required")
	}
	hosts := maps.Clone(registry)
	for origin, handler := range hosts {
		if !workspace.ValidOrigin(origin) || handler == nil {
			return nil, errors.New("invalid workspace origin or handler")
		}
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin, ok := verifiedOrigin(r.Context())
		handler := hosts[origin]
		if !ok || handler == nil || origin != "https://"+r.Host {
			w.Header().Set("Cache-Control", "no-store")
			w.WriteHeader(http.StatusForbidden)
			return
		}
		handler.ServeHTTP(w, r)
	}), nil
}
