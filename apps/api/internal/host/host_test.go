package host_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"codename/api/internal/host"
)

func TestEmptyHostHasNoImplicitServices(t *testing.T) {
	mux, err := host.New()
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/api/agent/models", "/api/agent/models/explain", "/api/relay/session"} {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
		if w.Code != http.StatusNotFound {
			t.Errorf("%s returned %d", path, w.Code)
		}
	}
	if mux, err := host.New(nil); err == nil || mux != nil {
		t.Fatal("accepted nil module")
	}
}
