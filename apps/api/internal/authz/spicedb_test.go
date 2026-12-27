package authz

import (
	"context"
	"encoding/json/v2"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"codename/api/internal/workspace"
)

const employees = "people.employees.read"
const secret = "synthetic-test-key"

var binding = workspace.Binding{Origin: "https://demo.example", LoginID: "private-login"}

func facts(tenant, user string, grants ...string) workspace.Facts {
	m := workspace.Member{WorkspaceID: tenant, UserID: user}
	return workspace.Facts{
		RegisteredOrigin: binding.Origin, WorkspaceID: tenant, LoginID: binding.LoginID,
		SignedIn: m, Membership: m, Active: true, ExpiresAt: time.Now().Add(time.Minute), Grants: grants,
	}
}

func access(t *testing.T, f workspace.Facts) workspace.Access {
	t.Helper()
	a, err := workspace.Resolve(t.Context(), binding, func(context.Context, workspace.Binding) (workspace.Facts, error) {
		return f, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return a
}

func testClient(t *testing.T, serve http.HandlerFunc) *SpiceDB {
	t.Helper()
	server := httptest.NewServer(serve)
	t.Cleanup(server.Close)
	s, err := NewSpiceDB(server.URL, secret)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

// Mock only the wire exchange. Validate the exact tenant, actor and grants
// in each test and produce a valid response before injecting any failures.
func mock(t *testing.T, tenant, member string, permissions []string, mutate func(string) string) *SpiceDB {
	t.Helper()
	var checked atomic.Bool
	t.Cleanup(func() {
		if !checked.Load() {
			t.Error("no scoped permission check reached SpiceDB")
		}
	})
	return testClient(t, func(w http.ResponseWriter, r *http.Request) {
		var req bulkRequest
		if r.Method != http.MethodPost || r.URL.RequestURI() != "/v1/permissions/checkbulk" ||
			r.Header.Get("Authorization") != "Bearer "+secret || r.Header.Get("Content-Type") != "application/json" ||
			json.UnmarshalRead(r.Body, &req, json.RejectUnknownMembers(true)) != nil || !req.Consistency.FullyConsistent || len(req.Items) == 0 || len(req.Items) != len(permissions) {
			t.Error("invalid SpiceDB request")
			return
		}
		var pairs []map[string]any
		for i, item := range req.Items {
			if item.Context != nil || item.Subject.Relation != "" || item.Resource != (object{"workspace", tenant}) ||
				item.Subject.Object != (object{"member", member}) || item.Permission != permissions[i] {
				t.Errorf("unexpected request scope or permission: %+v", item)
				http.Error(w, "denied", http.StatusForbidden)
				return
			}
			pairs = append(pairs, map[string]any{"request": item, "item": map[string]string{"permissionship": "PERMISSIONSHIP_HAS_PERMISSION"}})
		}
		checked.Store(true)
		raw, err := json.Marshal(map[string]any{"checkedAt": map[string]string{"token": "opaque"}, "pairs": pairs})
		if err != nil {
			t.Error(err)
			return
		}
		body := string(raw)
		if mutate != nil {
			body = mutate(body)
		}
		fmt.Fprint(w, body)
	})
}

func TestCheckScopes(t *testing.T) {
	grants := []string{"models.codename.use", "agent.modules.draft", "agent.data.read", "suppliers.read", "procurement.analytics.read"}
	want := []string{"use_codename", "draft_modules", "read_agent_data", "read_suppliers", "read_procurement_analytics"}
	// Literal wire IDs independently pin the encoding used by the schema,
	// including delimiters and a wildcard in the original opaque IDs.
	seen := make(map[string]bool)
	for _, tc := range []struct{ tenant, user, resource, subject string }{
		{"acme", "pat", "YWNtZQ", "YWNtZQ|cGF0"},
		{"birch", "pat", "YmlyY2g", "YmlyY2g|cGF0"},
		{"a|b", "c", "YXxi", "YXxi|Yw"},
		{"a", "b|c", "YQ", "YQ|Ynxj"},
		{"a", "*", "YQ", "YQ|Kg"},
	} {
		if seen[tc.subject] || !strings.HasPrefix(tc.subject, tc.resource+"|") {
			t.Fatal("ambiguous scope", tc.resource, tc.subject)
		}
		seen[tc.subject] = true
		s := mock(t, tc.resource, tc.subject, want, nil)
		a := access(t, facts(tc.tenant, tc.user, grants...))
		if err := s.Check(t.Context(), a, grants...); err != nil {
			t.Fatal(err)
		}
	}
	// Check the entire wire vocabulary, including the two admin-only grants.
	grants = append(grants, "models.workspace.use", "models.manage", "models.usage.read", "agent.docs",
		"people.org-chart.read", employees, "people.hiring.read", "people.onboarding.read", "people.time-tracking.read")
	want = append(want, "use_workspace_model", "manage_models", "read_usage", "read_docs",
		"read_org_chart", "read_employees", "read_hiring", "read_onboarding", "read_time_tracking")
	admin := facts("acme", "pat", grants...)
	admin.PermanentAdmin = true
	s := mock(t, "YWNtZQ", "YWNtZQ|cGF0", want, nil)
	if err := s.Check(t.Context(), access(t, admin), grants...); err != nil {
		t.Fatal(err)
	}
}

func TestDenyBeforeNetwork(t *testing.T) {
	s := testClient(t, func(http.ResponseWriter, *http.Request) { t.Error("unchecked identity or grant reached SpiceDB") })
	f := facts("acme", "pat", employees, "agent.modules.publish", "models.manage", "models.usage.read")
	a := access(t, f)
	for _, grants := range [][]string{nil, {employees, employees}, {"agent.modules.publish"}, {employees, "agent.data.read"}, {"models.manage"}, {"models.usage.read"}} {
		if err := s.Check(t.Context(), a, grants...); err != workspace.ErrDenied {
			t.Fatal("unexpected access", grants, err)
		}
	}
	for _, a := range []workspace.Access{{}, access(t, facts(strings.Repeat("x", 768), "pat", employees))} {
		if err := s.Check(t.Context(), a, employees); err != workspace.ErrDenied {
			t.Fatal("invalid subject", err)
		}
	}
	f.SignedIn.WorkspaceID = "birch"
	lookup := func(context.Context, workspace.Binding) (workspace.Facts, error) { return f, nil }
	if _, err := workspace.Resolve(t.Context(), binding, s.Require(lookup, employees)); err != workspace.ErrDenied {
		t.Fatal("mismatched login reached SpiceDB")
	}
}

func TestRequireRevalidatesDirectory(t *testing.T) {
	s := mock(t, "YWNtZQ", "YWNtZQ|cGF0", []string{"read_employees"}, nil)
	for _, change := range []string{"none", "revoked", "different tenant", "different user", "disabled", "offline"} {
		t.Run(change, func(t *testing.T) {
			f := facts("acme", "pat", employees, "suppliers.read")
			calls := 0
			lookup := func(context.Context, workspace.Binding) (workspace.Facts, error) {
				calls++
				if calls == 2 {
					switch change {
					case "revoked":
						f.Grants = nil
					case "different tenant":
						f = facts("birch", "pat", employees)
					case "different user":
						f = facts("acme", "sam", employees)
					case "disabled":
						f.Active = false
					case "offline":
						return f, errors.New("directory unavailable")
					}
				}
				return f, nil
			}
			requested := []string{employees}
			scoped := s.Require(lookup, requested...)
			requested[0] = "suppliers.read"
			a, err := workspace.Resolve(t.Context(), binding, scoped)
			if change == "none" {
				if err != nil || !a.Has(employees) || a.Has("suppliers.read") {
					t.Fatal("failed to restrict directory grants", err)
				}
			} else if err == nil || a.Active() {
				t.Fatal("directory changed during check")
			}
		})
	}
}

func TestFailClosed(t *testing.T) {
	for name, mutate := range map[string]func(string) string{
		"missing":      func(string) string { return "{}" },
		"missing pair": func(string) string { return `{"checkedAt":{"token":"revision"},"pairs":[]}` },
		"trailing":     func(s string) string { return s + "{}" },
		"oversize":     func(s string) string { return s + strings.Repeat(" ", 64<<10) },
		"duplicate": func(s string) string {
			return strings.Replace(s, `"permissionship":`, `"permissionship":"PERMISSIONSHIP_NO_PERMISSION","permissionship":`, 1)
		},
		"foreign":     func(s string) string { return strings.Replace(s, "YWNtZQ|cGF0", "YmlyY2g|cGF0", 1) },
		"wrong grant": func(s string) string { return strings.Replace(s, "read_employees", "read_usage", 1) },
		"partial caveat": func(s string) string {
			return strings.Replace(s, `"permissionship"`, `"partialCaveatInfo":{},"permissionship"`, 1)
		},
		"denied":      func(s string) string { return strings.Replace(s, "HAS_PERMISSION", "NO_PERMISSION", 1) },
		"conditional": func(s string) string { return strings.Replace(s, "HAS_PERMISSION", "CONDITIONAL_PERMISSION", 1) },
		"rpc error":   func(s string) string { return strings.Replace(s, `"item":`, `"error":{"code":13},"item":`, 1) },
	} {
		t.Run(name, func(t *testing.T) {
			s := mock(t, "YWNtZQ", "YWNtZQ|cGF0", []string{"read_agent_data", "read_employees"}, mutate)
			a := access(t, facts("acme", "pat", "agent.data.read", employees))
			want := ErrUnavailable
			if name == "denied" || name == "conditional" || name == "partial caveat" {
				want = workspace.ErrDenied
			}
			if err := s.Check(t.Context(), a, "agent.data.read", employees); err != want {
				t.Fatalf("invalid bulk response: got %v, want %v", err, want)
			}
		})
	}
}

func TestConfigurationAndFailures(t *testing.T) {
	for _, endpoint := range []string{"", "http://example.org", "http://127.0.0.1.example", "https://host/path", "https://host?key=secret", "https://user:password@host"} {
		if _, err := NewSpiceDB(endpoint, secret); err == nil || strings.Contains(err.Error(), "password") {
			t.Fatal("accepted unsafe endpoint or leaked configuration")
		}
	}
	for _, key := range []string{"", "  ", "a\nb"} {
		if _, err := NewSpiceDB("https://example.org", key); err == nil {
			t.Fatal("accepted invalid token")
		}
	}
	a := access(t, facts("acme", "pat", employees))
	var redirects atomic.Int32
	s := testClient(t, func(w http.ResponseWriter, r *http.Request) {
		redirects.Add(1)
		w.Header().Set("Location", "/elsewhere")
		http.Error(w, secret, http.StatusTemporaryRedirect)
	})
	if strings.Contains(fmt.Sprintf("%+v %#v", s, s), secret) {
		t.Fatal("formatted client contains key")
	}
	if err := s.Check(t.Context(), a, employees); err != ErrUnavailable || redirects.Load() != 1 {
		t.Fatal("followed redirect or exposed error body", err)
	}
	unblock := make(chan struct{})
	defer close(unblock)
	s = testClient(t, func(http.ResponseWriter, *http.Request) { <-unblock })
	s.client.Timeout = 50 * time.Millisecond
	if err := s.Check(t.Context(), a, employees); err != ErrUnavailable {
		t.Fatal("timeout did not fail closed", err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := s.Check(ctx, a, employees); err != context.Canceled {
		t.Fatal(err)
	}
	if err := (*SpiceDB)(nil).Check(t.Context(), a, employees); err != ErrUnavailable {
		t.Fatal("missing service did not fail closed")
	}
}
