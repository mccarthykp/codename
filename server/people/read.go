// Package people provides read-only People views for an authenticated workspace
// host. It mounts no HTTP routes and accepts no client identity or permissions.
package people

import (
	"context"

	"codename/server/workspace"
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

func Read(ctx context.Context, binding workspace.Binding, lookup workspace.Lookup, view string, directory Directory) ([]Row, error) {
	switch view {
	case "org-chart", "onboarding", "hiring", "time-tracking", "employees":
	default:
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
	if view == "onboarding" || view == "hiring" {
		// Neither view has a record source yet. Do not read the directory.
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
		switch view {
		case "org-chart":
			row.Role = entry.Role
		case "employees":
			row.Role, row.Email = entry.Role, entry.Email
		case "time-tracking":
			if entry.ClockedIn == nil {
				continue
			}
			row.ClockedIn = new(*entry.ClockedIn)
		}
		rows = append(rows, row)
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
