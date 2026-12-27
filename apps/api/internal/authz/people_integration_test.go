//go:build integration && !nopeople

package authz

import (
	"context"
	"testing"

	"codename/api/internal/people"
	"codename/api/internal/workspace"
)

func TestSpiceDBPeopleGrantRevocation(t *testing.T) {
	s, tenant, change := writableSpiceDB(t)
	ctx := t.Context()
	lookup := func(f workspace.Facts) workspace.Lookup {
		return s.Require(func(_ context.Context, b workspace.Binding) (workspace.Facts, error) {
			if b != binding {
				return workspace.Facts{}, workspace.ErrDenied
			}
			return f, nil
		}, employees)
	}
	pat := facts(tenant, "pat", employees)
	denied := func(f workspace.Facts) {
		t.Helper()
		rows, err := people.Read(ctx, binding, lookup(f), "employees", func(context.Context, workspace.Member, string) ([]people.Entry, error) {
			t.Fatal("unauthorized directory read")
			return nil, workspace.ErrDenied
		})
		if err != workspace.ErrDenied || rows != nil {
			t.Fatalf("expected no People data for %v, got %v, %v", f.SignedIn, rows, err)
		}
	}
	denied(pat)
	change("OPERATION_CREATE", "employee_reader")
	denied(pat) // A grant alone cannot activate a membership.
	change("OPERATION_CREATE", "active")
	denied(facts(tenant, "pat")) // The directory grant is independently required.
	denied(facts(tenant, "sam", employees))
	denied(facts(tenant+"-other", "pat", employees))

	revoke := false
	directory := func(_ context.Context, m workspace.Member, view string) ([]people.Entry, error) {
		if m != pat.Membership || view != "employees" {
			t.Fatal("wrong directory scope", m, view)
		}
		if revoke {
			change("OPERATION_DELETE", "employee_reader")
		}
		return []people.Entry{{Member: m, Active: true, Name: "Pat", Email: "pat@example.test"}}, nil
	}
	scoped := lookup(pat)
	rows, err := people.Read(ctx, binding, scoped, "employees", directory)
	if err != nil || len(rows) != 1 || rows[0] != (people.Row{ID: "pat", Name: "Pat", Email: "pat@example.test"}) {
		t.Fatalf("authorized projection: %v, %v", rows, err)
	}
	revoke = true
	rows, err = people.Read(ctx, binding, scoped, "employees", directory)
	if err != workspace.ErrDenied || rows != nil {
		t.Fatal("mid-read revocation leaked employee data", err)
	}
	denied(pat)
	change("OPERATION_DELETE", "active")
}
