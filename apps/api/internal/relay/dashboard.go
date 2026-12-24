//go:build !norelay

package relay

import (
	"bytes"
	"errors"
	"html"
	"net/http"
	"strings"
	"unicode/utf8"
)

// Dashboard binds a shared, immutable build to the workspace registered by
// the host. Never derive this value from a request. Only the public workspace
// ID varies across tenants. API authorization remains session based.
func Dashboard(page []byte, workspaceID string) (http.Handler, error) {
	before, after, ok := bytes.Cut(page, []byte("</head>"))
	if !ok || bytes.Contains(page, []byte("codename-relay-workspace")) ||
		workspaceID == "" || strings.TrimSpace(workspaceID) != workspaceID ||
		!utf8.ValidString(workspaceID) || strings.ContainsAny(workspaceID, "\r\n\x00") {
		return nil, errors.New("invalid workspace dashboard configuration")
	}
	meta := []byte(`<meta name="codename-relay-workspace" content="` + html.EscapeString(workspaceID) + `"></head>`)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.Method == http.MethodHead {
			return
		}
		for _, part := range [][]byte{before, meta, after} {
			if _, err := w.Write(part); err != nil {
				return
			}
		}
	}), nil
}
