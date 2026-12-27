//go:build !noagent && !nomodels && !norelay && !nopeople && !noorgchart

package host_test

import (
	"os/exec"
	"slices"
	"strings"
	"testing"
)

// Inspect transitive imports, not just which packages the host registers.
// This also catches accidental imports through shared helpers and init functions.
func TestBuildProfiles(t *testing.T) {
	for _, test := range []struct {
		target, tags                 string
		agent, models, people, relay bool
	}{
		{"./...", "", true, true, true, true},
		{"./...", "noagent", false, false, true, true},
		{"./...", "nomodels", true, false, true, true},
		{"./...", "norelay", true, true, true, false},
		{"./...", "nopeople", true, true, false, true},
		{"./...", "noorgchart", true, true, true, true},
		{"./...", "noagent,norelay,nopeople", false, false, false, false},
		{"./internal/host", "", false, false, false, false},
		{"./cmd/relay-local", "", false, false, false, true},
		{"./cmd/relay-local", "noagent", false, false, false, true},
	} {
		t.Run(test.target+"-"+test.tags, func(t *testing.T) {
			cmd := exec.CommandContext(t.Context(), "go", "list", "-deps", "-tags="+test.tags, test.target)
			cmd.Dir = "../.."
			output, err := cmd.CombinedOutput()
			if err != nil {
				t.Fatalf("go list: %v\n%s", err, output)
			}
			packages := strings.Fields(string(output))
			for pkg, expected := range map[string]bool{
				"codename/api/internal/host":               true,
				"codename/api/internal/agent":              test.agent,
				"codename/api/internal/composition":        test.agent,
				"github.com/santhosh-tekuri/jsonschema/v6": test.agent,
				"codename/api/internal/models":             test.models,
				"github.com/jackc/pgx/v5":                  test.models,
				"codename/api/internal/people":             test.people,
				"codename/api/internal/relay":              test.relay,
				"codename/api/cmd/relay-local":             test.relay,
				"github.com/coder/websocket":               test.relay,
				"go.etcd.io/bbolt":                         test.relay,
			} {
				if slices.Contains(packages, pkg) != expected {
					t.Errorf("expected %s present=%t", pkg, expected)
				}
			}
		})
	}
}

// The org chart is a view in the People package. Check its behavior in
// addition to the package graph so removal cannot disable sibling views.
func TestWithoutOrgChart(t *testing.T) {
	cmd := exec.CommandContext(t.Context(), "go", "test", "-count=1", "-v", "-tags=noorgchart", "../people")
	if output, err := cmd.CombinedOutput(); err != nil || !strings.Contains(string(output), "--- PASS: TestOrgChartOmitted ") {
		t.Fatalf("go test: %v\n%s", err, output)
	}
}
