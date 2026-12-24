//go:build !noagent

package composition

import (
	"encoding/json"
	"slices"
)

// Scope restricts the compiled guard to a trusted report. A valid proposal for
// another report must fail before the first adapter read, even for an admin.
func (g *Guard) Scope(names ...string) (*Guard, error) {
	if g == nil || len(names) == 0 {
		return nil, ErrInvalid
	}
	restricted := *g
	restricted.catalog.Sources = make(map[string]source, len(names))
	for _, name := range names {
		s, ok := g.catalog.Sources[name]
		if !ok || len(s.Permissions) == 0 {
			return nil, ErrInvalid
		}
		restricted.catalog.Sources[name] = s
	}
	return &restricted, nil
}

// Requirements returns the union of business grants needed to expose the
// entire report to the model. Preview still checks each proposed operation.
func (g *Guard) Requirements() []string {
	var grants []string
	for _, s := range g.catalog.Sources {
		grants = append(grants, s.Permissions...)
	}
	slices.Sort(grants)
	return slices.Compact(grants)
}

// Definitions returns a detached description of the allowed sources, with no
// adapter, data, session or credentials. The caller supplies the bundled schema
// constraints for the corresponding skill version.
func (g *Guard) Definitions() (json.RawMessage, error) {
	return json.Marshal(g.catalog.Sources)
}
