package authz

import (
	"context"
	"encoding/json/v2"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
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
func mock(t *testing.T, reply func(http.ResponseWriter, []check, string)) *SpiceDB {
	t.Helper()
	return testClient(t, func(w http.ResponseWriter, r *http.Request) {
		var req bulkRequest
		if r.Method != http.MethodPost || r.URL.RequestURI() != "/v1/permissions/checkbulk" ||
			r.Header.Get("Authorization") != "Bearer "+secret || r.Header.Get("Content-Type") != "application/json" ||
			json.UnmarshalRead(r.Body, &req, json.RejectUnknownMembers(true)) != nil || !req.Consistency.FullyConsistent || len(req.Items) == 0 {
			t.Error("invalid SpiceDB request")
			return
		}
		var pairs []map[string]any
		for _, item := range req.Items {
			if item.Context != nil || item.Subject.Relation != "" {
				t.Error("unexpected relation or context")
			}
			pairs = append(pairs, map[string]any{"request": item, "item": map[string]string{"permissionship": "PERMISSIONSHIP_HAS_PERMISSION"}})
		}
		raw, err := json.Marshal(map[string]any{"checkedAt": map[string]string{"token": "opaque"}, "pairs": pairs})
		if err != nil {
			t.Error(err)
			return
		}
		reply(w, req.Items, string(raw))
	})
}

func TestCheckScopes(t *testing.T) {
	grants := []string{"models.codename.use", "agent.modules.draft", "agent.data.read", "suppliers.read", "procurement.analytics.read"}
	want := []string{"use_codename", "draft_modules", "read_agent_data", "read_suppliers", "read_procurement_analytics"}
	cases := []struct{ tenant, user string }{
		{"acme", "pat"}, {"birch", "pat"}, {"a|b", "c"}, {"a", "b|c"}, {"a", "*"},
	}
	requests := make(chan []check, len(cases))
	s := mock(t, func(w http.ResponseWriter, items []check, raw string) {
		requests <- items
		fmt.Fprint(w, raw)
	})
	seen := make(map[string]bool)
	for _, tc := range cases {
		a := access(t, facts(tc.tenant, tc.user, grants...))
		if err := s.Check(t.Context(), a, grants...); err != nil {
			t.Fatal(err)
		}
		items := <-requests
		if len(items) != len(grants) {
			t.Fatal("missing grant")
		}
		res, member := items[0].Resource, items[0].Subject.Object
		if res.Type != "workspace" || member.Type != "member" || seen[member.ID] || !strings.HasPrefix(member.ID, res.ID+"|") {
			t.Fatal("ambiguous scope", res, member)
		}
		if tc.tenant == "acme" && (res.ID != "YWNtZQ" || member.ID != "YWNtZQ|cGF0") {
			t.Fatal("subject encoding diverged from schema fixture")
		}
		seen[member.ID] = true
		for i, item := range items {
			if item.Resource != res || item.Subject.Object != member || item.Permission != want[i] {
				t.Fatal("wrong permission scope", item)
			}
		}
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
	s := mock(t, func(w http.ResponseWriter, _ []check, raw string) { fmt.Fprint(w, raw) })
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
			s := mock(t, func(w http.ResponseWriter, _ []check, raw string) { fmt.Fprint(w, mutate(raw)) })
			a := access(t, facts("acme", "pat", "agent.data.read", employees))
			if err := s.Check(t.Context(), a, "agent.data.read", employees); err == nil {
				t.Fatal("accepted invalid bulk response")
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

func TestSpiceDBDemo(t *testing.T) {
	key := os.Getenv("SPICEDB_DEMO_TOKEN")
	if key == "" {
		t.Skip("see infra/spicedb for the optional local demo")
	}
	s, err := NewSpiceDB("http://127.0.0.1:54823", key)
	if err != nil {
		t.Fatal(err)
	}
	// Give the directory every grant so a negative result must come from
	// SpiceDB. The endpoint and IDs here are fixed to local synthetic data.
	all := slices.Sorted(maps.Keys(permissions))
	for _, tc := range []struct {
		tenant, user string
		grants       []string
		want         error
	}{
		{"acme", "pat", all, nil},
		{"birch", "pat", []string{"people.org-chart.read"}, nil},
		{"birch", "pat", []string{employees}, workspace.ErrDenied},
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
