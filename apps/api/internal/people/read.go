//go:build !nopeople

// Package people provides read-only People views for an authenticated workspace
// host. It mounts no HTTP routes and accepts no client identity or permissions.
package people

import (
	"context"

	"codename/api/internal/workspace"
)

// Directory must scope records and fields to the verified viewer and view at
// the source. Never infer clock state from login or presence.
type Directory func(ctx context.Context, viewer workspace.Member, view string) ([]Entry, error)

type Entry struct {
	Member            workspace.Member
	Active            bool
	Name, Role, Email string
	ClockedIn         *bool
}

// Row contains only the fields used by the requested view.
type Row struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Role      string `json:"role,omitempty"`
	Email     string `json:"email,omitempty"`
	ClockedIn *bool  `json:"clockedIn,omitempty"`
}

// Each view selects its own fields. A recognized view without an adapter
// returns an empty result and never queries the directory.
type projection func(Entry, *Row) bool

func viewProjection(view string) (projection, bool) {
	switch view {
	case "onboarding", "hiring":
		return nil, true
	case "employees":
		return func(entry Entry, row *Row) bool {
			row.Role, row.Email = entry.Role, entry.Email
			return true
		}, true
	case "time-tracking":
		return func(entry Entry, row *Row) bool {
			if entry.ClockedIn == nil {
				return false
			}
			row.ClockedIn = new(*entry.ClockedIn)
			return true
		}, true
	default:
		return orgChartProjection(view)
	}
}

func Read(ctx context.Context, binding workspace.Binding, lookup workspace.Lookup, view string, directory Directory) ([]Row, error) {
	project, ok := viewProjection(view)
	if !ok {
		return nil, workspace.ErrDenied
	}
	access, err := workspace.Resolve(ctx, binding, lookup)
	if err != nil {
		return nil, err
	}
	grant := "people." + view + ".read"
	if !access.Has(grant) {
		return nil, workspace.ErrDenied
	}
	if project == nil {
		return []Row{}, nil
	}
	if directory == nil {
		return nil, workspace.ErrDenied
	}
	entries, err := directory(ctx, access.Member(), view)
	if err != nil {
		return nil, err
	}
	rows := make([]Row, 0, len(entries))
	for _, entry := range entries {
		if entry.Member.WorkspaceID != access.Member().WorkspaceID || entry.Member.UserID == "" {
			return nil, workspace.ErrDenied
		}
		if !entry.Active {
			continue
		}
		row := Row{ID: entry.Member.UserID, Name: entry.Name}
		if project(entry, &row) {
			rows = append(rows, row)
		}
	}

	// A read can outlive a delegation or a login. Never deliver partial rows.
	current, err := workspace.Resolve(ctx, binding, lookup)
	if err != nil {
		return nil, err
	}
	if !current.SameSession(access) || !current.Has(grant) {
		return nil, workspace.ErrDenied
	}
	return rows, nil
}
