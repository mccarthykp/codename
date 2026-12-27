//go:build integration

package authz

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/json/v2"
	"maps"
	"net/http"
	"os"
	"regexp"
	"slices"
	"testing"

	"codename/api/internal/workspace"
)

func localSpiceDB(t *testing.T, origin string) *SpiceDB {
	t.Helper()
	if !regexp.MustCompile(`^http://127[.]0[.]0[.]1:[1-9][0-9]{0,4}$`).MatchString(origin) {
		t.Fatal("SpiceDB integration requires an IPv4 loopback test origin")
	}
	s, err := NewSpiceDB(origin, os.Getenv("SPICEDB_DEMO_TOKEN"))
	if err != nil {
		t.Fatal("run the local test services or supply the disposable demo token")
	}
	t.Cleanup(s.client.CloseIdleConnections)
	return s
}

func TestSpiceDBDemo(t *testing.T) {
	origin := os.Getenv("SPICEDB_TEST_URL")
	if origin == "" {
		origin = "http://127.0.0.1:54823" // Optional read-only demo.
	}
	s := localSpiceDB(t, origin)
	// Give the directory every grant so a negative result must come from
	// SpiceDB. The endpoint and IDs here are fixed to local synthetic data.
	all := slices.Sorted(maps.Keys(permissions))
	for _, tc := range []struct {
		tenant, user string
		grants       []string
		want         error
	}{
		{"acme", "pat", all, nil},
		{"acme", "manager", []string{"models.manage"}, nil},
		{"acme", "manager", []string{"models.usage.read"}, workspace.ErrDenied},
		{"acme", "auditor", []string{"models.usage.read"}, nil},
		{"acme", "auditor", []string{"models.manage"}, workspace.ErrDenied},
		{"birch", "pat", []string{"agent.modules.draft"}, workspace.ErrDenied},
		{"birch", "pat", []string{"people.org-chart.read"}, nil},
		{"birch", "pat", []string{employees}, workspace.ErrDenied},
		{"birch", "pat", []string{"models.manage"}, workspace.ErrDenied},
		{"birch", "pat", []string{"models.usage.read"}, workspace.ErrDenied},
		{"acme", "sam", []string{"agent.modules.draft"}, nil},
		{"acme", "sam", []string{"models.manage"}, workspace.ErrDenied},
		{"acme", "sam", []string{"models.usage.read"}, workspace.ErrDenied},
		{"acme", "sam", []string{"agent.modules.draft", "suppliers.read"}, workspace.ErrDenied},
		{"birch", "sam", []string{employees}, workspace.ErrDenied},
	} {
		f := facts(tc.tenant, tc.user, all...)
		f.PermanentAdmin = true
		if err := s.Check(t.Context(), access(t, f), tc.grants...); err != tc.want {
			t.Errorf("%s/%s %v: got %v, want %v", tc.tenant, tc.user, tc.grants, err, tc.want)
		}
	}
}

func writableSpiceDB(t *testing.T) (*SpiceDB, string, func(operation, relation string)) {
	t.Helper()
	if os.Getenv("CODENAME_TEST_SERVICES") != "ephemeral" {
		t.Fatal("relationship changes require the disposable test service")
	}
	origin := os.Getenv("SPICEDB_TEST_URL")
	s := localSpiceDB(t, origin)
	ctx := t.Context()
	tenant := "authz-test-" + rand.Text()
	encoded := base64.RawURLEncoding.EncodeToString([]byte(tenant))

	// The application has no relationship writer. Provision exactly one
	// test-owned member through the local, in-memory SpiceDB v1 API.
	change := func(operation, relation string) {
		t.Helper()
		raw, err := json.Marshal(map[string]any{
			"updates": []any{map[string]any{
				"operation": operation,
				"relationship": map[string]any{
					"resource": object{"workspace", encoded},
					"relation": relation,
					"subject":  map[string]object{"object": {"member", encoded + "|cGF0"}},
				},
			}},
		})
		if err != nil {
			t.Fatal(err)
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, origin+"/v1/relationships/write", bytes.NewReader(raw))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+s.token)
		req.Header.Set("Content-Type", "application/json")
		res, err := s.client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var result struct {
			WrittenAt struct {
				Token string `json:"token"`
			} `json:"writtenAt"`
		}
		if res.StatusCode != http.StatusOK || json.UnmarshalRead(res.Body, &result) != nil || result.WrittenAt.Token == "" {
			t.Fatalf("SpiceDB %s %s failed (status %d)", operation, relation, res.StatusCode)
		}
	}
	return s, tenant, change
}

func TestSpiceDBGrantBoundaries(t *testing.T) {
	// Pin each business grant to a relationship independently of the Go
	// permission mapping. A single grant must never unlock another operation.
	relations := map[string]string{
		"people.org-chart.read":      "org_chart_reader",
		"people.employees.read":      "employee_reader",
		"people.hiring.read":         "hiring_reader",
		"people.onboarding.read":     "onboarding_reader",
		"people.time-tracking.read":  "time_tracking_reader",
		"models.codename.use":        "codename_user",
		"models.workspace.use":       "workspace_model_user",
		"models.manage":              "model_manager",
		"models.usage.read":          "usage_reader",
		"agent.docs":                 "docs_reader",
		"agent.modules.draft":        "module_drafter",
		"agent.data.read":            "agent_data_reader",
		"suppliers.read":             "supplier_reader",
		"procurement.analytics.read": "procurement_analytics_reader",
	}
	grants := slices.Sorted(maps.Keys(relations))
	if !slices.Equal(grants, slices.Sorted(maps.Keys(permissions))) {
		t.Fatal("test every supported grant against its own SpiceDB relationship")
	}
	s, tenant, change := writableSpiceDB(t)
	f := facts(tenant, "pat", grants...)
	f.PermanentAdmin = true
	a := access(t, f)
	change("OPERATION_CREATE", "active")
	change("OPERATION_CREATE", "permanent_admin")
	for _, granted := range grants {
		change("OPERATION_CREATE", relations[granted])
		t.Run(granted, func(t *testing.T) {
			for _, requested := range grants {
				var want error
				if requested != granted {
					want = workspace.ErrDenied
				}
				if err := s.Check(t.Context(), a, requested); err != want {
					t.Errorf("with only %s, checking %s: got %v, want %v", granted, requested, err, want)
				}
			}
		})
		change("OPERATION_DELETE", relations[granted])
	}
	change("OPERATION_DELETE", "permanent_admin")
	change("OPERATION_DELETE", "active")
}
