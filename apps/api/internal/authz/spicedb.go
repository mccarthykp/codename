// Package authz adds optional SpiceDB checks to verified workspace access.
// It cannot establish identity, assign grants or authorize a row or field.
package authz

import (
	"context"
	"encoding/base64"
	"slices"

	"codename/api/internal/workspace"
)

// This is the complete allowlist. Never turn an arbitrary grant into a
// relation name. Model use, skills and each business grant stay independent.
var permissions = map[string]string{
	"people.org-chart.read":      "read_org_chart",
	"people.employees.read":      "read_employees",
	"people.hiring.read":         "read_hiring",
	"people.onboarding.read":     "read_onboarding",
	"people.time-tracking.read":  "read_time_tracking",
	"models.codename.use":        "use_codename",
	"models.workspace.use":       "use_workspace_model",
	"models.manage":              "manage_models",
	"models.usage.read":          "read_usage",
	"agent.docs":                 "read_docs",
	"agent.modules.draft":        "draft_modules",
	"agent.data.read":            "read_agent_data",
	"suppliers.read":             "read_suppliers",
	"procurement.analytics.read": "read_procurement_analytics",
}

func allowed(a workspace.Access, grants []string) bool {
	if len(grants) == 0 || len(grants) > len(permissions) {
		return false
	}
	for i, grant := range grants {
		if permissions[grant] == "" || !a.Has(grant) || slices.Contains(grants[:i], grant) {
			return false
		}
		if (grant == "models.manage" || grant == "models.usage.read") && !a.PermanentAdmin() {
			return false
		}
	}
	return true
}

// Check requires all server-selected grants at one fully consistent SpiceDB
// revision. For operations that need fresh directory checks, use Require.
func (s *SpiceDB) Check(ctx context.Context, a workspace.Access, grants ...string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if !allowed(a, grants) {
		return workspace.ErrDenied
	}
	m := a.Member()
	// Raw base64url excludes the separator and encodes opaque IDs losslessly.
	// SpiceDB limits object IDs to 1024 bytes, including both subject components.
	enc := base64.RawURLEncoding
	if enc.EncodedLen(len(m.WorkspaceID))+1+enc.EncodedLen(len(m.UserID)) > 1024 {
		return workspace.ErrDenied
	}
	tenant := enc.EncodeToString([]byte(m.WorkspaceID))
	member := tenant + "|" + enc.EncodeToString([]byte(m.UserID))
	items := make([]check, len(grants))
	for i, grant := range grants {
		items[i].Resource = object{"workspace", tenant}
		items[i].Subject.Object = object{"member", member}
		items[i].Permission = permissions[grant]
	}
	if err := s.checkBulk(ctx, items); err != nil {
		return err
	}
	if !a.Active() {
		return workspace.ErrDenied
	}
	return ctx.Err()
}

// Require scopes a host directory to exactly these grants. Revalidate identity
// and effective grants after network I/O. Each feature recheck runs both again.
func (s *SpiceDB) Require(base workspace.Lookup, grants ...string) workspace.Lookup {
	scope := slices.Clone(grants)
	return func(ctx context.Context, b workspace.Binding) (workspace.Facts, error) {
		before, err := workspace.Resolve(ctx, b, base)
		if err != nil {
			return workspace.Facts{}, err
		}
		if err := s.Check(ctx, before, scope...); err != nil {
			return workspace.Facts{}, err
		}
		var facts workspace.Facts
		after, err := workspace.Resolve(ctx, b, func(ctx context.Context, b workspace.Binding) (workspace.Facts, error) {
			var err error
			facts, err = base(ctx, b)
			return facts, err
		})
		if err != nil {
			return workspace.Facts{}, err
		}
		if !before.SameSession(after) || !allowed(after, scope) {
			return workspace.Facts{}, workspace.ErrDenied
		}
		facts.Grants = slices.Clone(scope)
		return facts, nil
	}
}
