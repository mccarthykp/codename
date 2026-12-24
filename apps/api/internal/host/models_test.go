//go:build !noagent && !nomodels

package host_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"codename/api/internal/host"
	"codename/api/internal/models"
	"codename/api/internal/workspace"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestModelsOnlyHostRequiresAuthentication(t *testing.T) {
	if mux, err := host.New(&models.Service{}); err == nil || mux != nil {
		t.Fatal("registered incomplete models service")
	}
	// The unconnected pool must never be reached for unauthenticated requests.
	store, err := models.New(&pgxpool.Pool{}, make([]byte, 32))
	if err != nil {
		t.Fatal(err)
	}
	service := &models.Service{Store: store}
	if mux, err := host.New(service); err == nil || mux != nil {
		t.Fatal("registered models without authentication")
	}
	service.Authenticate = func(*http.Request) (models.Identity, error) {
		return models.Identity{}, workspace.ErrDenied
	}
	mux, err := host.New(service)
	if err != nil {
		t.Fatal(err)
	}
	for path, want := range map[string]int{
		models.Prefix:                http.StatusForbidden,
		models.Prefix + "/available": http.StatusForbidden,
		"/api/relay/session":         http.StatusNotFound,
	} {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "https://factory.example"+path, nil))
		if w.Code != want {
			t.Errorf("%s returned %d, want %d", path, w.Code, want)
		}
	}
}
