// Package host assembles a single HTTP server from explicitly selected modules.
// The host imports no features. Each module owns its dependencies and the
// authorization and workspace checks on every request.
package host

import (
	"errors"
	"fmt"
	"net/http"
)

// Module supplies fixed, server-owned patterns after validating its dependencies.
type Module interface {
	Routes() (map[string]http.Handler, error)
}

// New returns a fresh mux for one host. Unselected modules expose no routes.
// The caller owns the lifetime of stores and other shared dependencies.
func New(modules ...Module) (*http.ServeMux, error) {
	mux := http.NewServeMux()
	registered := make(map[string]bool)
	for _, module := range modules {
		if module == nil {
			return nil, errors.New("nil API module")
		}
		routes, err := module.Routes()
		if err != nil {
			return nil, err
		}
		for pattern, handler := range routes {
			if pattern == "" || handler == nil || registered[pattern] {
				return nil, fmt.Errorf("invalid or duplicate API route %q", pattern)
			}
			mux.Handle(pattern, handler)
			registered[pattern] = true
		}
	}
	return mux, nil
}
