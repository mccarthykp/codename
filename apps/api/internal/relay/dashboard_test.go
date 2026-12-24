//go:build !norelay

package relay

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestDashboardUsesOnlyRegisteredWorkspace(t *testing.T) {
	page := []byte("<html><head></head><body></body></html>")
	for _, id := range []string{"east", "west", `a"><script>`} {
		handler, err := Dashboard(page, id)
		if err != nil {
			t.Fatal(err)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", "/dashboard.html?workspaceId=other", nil))
		got := w.Body.String()
		if !strings.Contains(w.Header().Get("Cache-Control"), "no-store") || strings.Contains(got, "other") ||
			strings.Contains(got, "<script>") || strings.Count(got, "codename-relay-workspace") != 1 {
			t.Fatal(got)
		}
		if !strings.Contains(id, "<") && !strings.Contains(got, `content="`+id+`"`) {
			t.Fatal(got)
		}
		if _, err := Dashboard(w.Body.Bytes(), "other"); err == nil {
			t.Fatal("accepted an already bound dashboard")
		}
	}
	if _, err := Dashboard(page, ""); err == nil {
		t.Fatal("missing tenant")
	}
}
