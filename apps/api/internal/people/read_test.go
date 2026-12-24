//go:build !nopeople

package people

import (
	"context"
	"reflect"
	"testing"
	"time"

	"codename/api/internal/workspace"
)

var binding = workspace.Binding{Origin: "https://factory.example", LoginID: "session"}
var viewer = workspace.Member{WorkspaceID: "factory", UserID: "viewer"}

func current() workspace.Facts {
	return workspace.Facts{
		RegisteredOrigin: binding.Origin, LoginID: binding.LoginID, WorkspaceID: viewer.WorkspaceID,
		SignedIn: viewer, Membership: viewer, Active: true, ExpiresAt: time.Now().Add(time.Minute),
	}
}

func TestSeparateViews(t *testing.T) {
	checkViews(t, map[string][]Row{
		"employees":     {{ID: "employee", Name: "Sam", Role: "Operations", Email: "sam@example.com"}},
		"time-tracking": {{ID: "employee", Name: "Sam", ClockedIn: new(false)}},
		"onboarding":    {},
		"hiring":        {},
	})
}

func checkViews(t *testing.T, views map[string][]Row) {
	t.Helper()
	facts := current()
	facts.PermanentAdmin = true
	lookup := func(context.Context, workspace.Binding) (workspace.Facts, error) { return facts, nil }
	member := workspace.Member{WorkspaceID: viewer.WorkspaceID, UserID: "employee"}
	entry := Entry{Member: member, Active: true, Name: "Sam", Role: "Operations", Email: "sam@example.com", ClockedIn: new(false)}

	for view, want := range views {
		for _, grant := range []string{"admin", "people.org-chart.read", "people.employees.read", "people.time-tracking.read", "people.onboarding.read", "people.hiring.read"} {
			facts.Grants = []string{grant}
			allowed := grant == "people."+view+".read"
			read := func(_ context.Context, user workspace.Member, requested string) ([]Entry, error) {
				if !allowed || user != viewer || requested != view || len(want) == 0 {
					t.Fatalf("unexpected directory read for %q with %q", view, grant)
				}
				return []Entry{entry, {Member: viewer, Name: "Removed", Active: false, ClockedIn: new(true)}}, nil
			}
			rows, err := Read(t.Context(), binding, lookup, view, read)
			if allowed && (err != nil || !reflect.DeepEqual(rows, want)) {
				t.Fatalf("view %q: got %#v, %v", view, rows, err)
			}
			if !allowed && (err != workspace.ErrDenied || rows != nil) {
				t.Fatalf("access to %q with %q", view, grant)
			}
		}
	}
}

func TestReadScope(t *testing.T) {
	facts := current()
	facts.Grants = []string{"people.time-tracking.read", "people.unregistered.read"}
	lookup := func(context.Context, workspace.Binding) (workspace.Facts, error) { return facts, nil }
	for _, failure := range []string{"unregistered", "tenant", "revoked", "reassigned", "no clock"} {
		t.Run(failure, func(t *testing.T) {
			original := facts
			defer func() { facts = original }()
			view := "time-tracking"
			if failure == "unregistered" {
				view = failure
			}
			read := func(context.Context, workspace.Member, string) ([]Entry, error) {
				entry := Entry{Member: viewer, Active: true, Name: "Sam", ClockedIn: new(true)}
				switch failure {
				case "unregistered":
					t.Fatal("read for unregistered view")
				case "tenant":
					entry.Member.WorkspaceID = "elsewhere"
				case "revoked":
					facts.Grants = nil
				case "reassigned":
					facts.Membership.UserID = "other"
					facts.SignedIn = facts.Membership
				case "no clock":
					entry.ClockedIn = nil
				}
				return []Entry{entry}, nil
			}
			rows, err := Read(t.Context(), binding, lookup, view, read)
			if failure == "no clock" {
				if err != nil || len(rows) != 0 {
					t.Fatal("unknown clock state inferred from membership")
				}
			} else if err != workspace.ErrDenied || rows != nil {
				t.Fatalf("returned data after scope failure: %v, %v", rows, err)
			}
		})
	}
}
