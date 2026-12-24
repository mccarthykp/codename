//go:build !noagent

package agent

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"codename/api/internal/composition"
	"codename/api/internal/workspace"
)

var ErrDenied = errors.New("agent operation denied")

type Skill string

const (
	Compose Skill = "/codename"
	Docs    Skill = "/codename-docs"
)

// Model consumption, administration, Agent capabilities and data rights are
// independent. Business grants come from the composition registry.
const (
	UseCodename  = "models.codename.use"
	UseWorkspace = "models.workspace.use"
	ManageModels = "models.manage"
	ReadUsage    = "models.usage.read"
	ReadDocs     = "agent.docs"
	ReadData     = "agent.data.read"
	DraftModules = "agent.modules.draft"
)

func CanAdminister(a workspace.Access, permission string) bool {
	return a.PermanentAdmin() && (permission == ManageModels || permission == ReadUsage) && a.Has(permission)
}

type Provider string

const (
	Codename  Provider = "codename"
	OpenAI    Provider = "openai"
	Anthropic Provider = "anthropic"
)

// Route is server configuration, never a destination supplied by the browser.
// Target is an opaque reference in the workspace's approved endpoint directory.
// The gateway resolves credentials for that target and pinned revision locally.
type Route struct {
	Provider                     Provider
	Target, Revision             string
	Enabled, AllowPrompt         bool
	SupportsDrafts, SupportsDocs bool
}

// Limits must also be enforced by a shared reservation service across replicas.
type Limits struct {
	InputTokens, OutputTokens, Concurrency, QueueDepth int
	Timeout                                            time.Duration
}

type Policy struct {
	WorkspaceID string
	Enabled     bool
	Entitled    map[Skill]bool
	Routes      map[string]Route
	Limits      Limits
}

// Registry is compiled once against the trusted, versioned UI catalog. Only
// the supplier report is in scope for the first private draft contract.
type Registry struct {
	report   *composition.Guard
	required []string
	sources  json.RawMessage
}

func NewRegistry(guard *composition.Guard) (*Registry, error) {
	report, err := guard.Scope("suppliers.totalSpend", "suppliers.averageLeadTime", "suppliers.onTimeRate", "suppliers.performance")
	if err != nil {
		return nil, err
	}
	sources, err := report.Definitions()
	if err != nil {
		return nil, err
	}
	return &Registry{report: report, required: report.Requirements(), sources: sources}, nil
}

// Approval binds a single request to one identity, one skill and one route.
// It cannot be deserialized from a browser, or used as a durable permission.
type Approval struct {
	access   workspace.Access
	registry *Registry
	request  Request
	route    Route
	limits   Limits
}

func (reg *Registry) Authorize(ctx context.Context, a workspace.Access, policy Policy, req Request) (Approval, error) {
	if err := ctx.Err(); err != nil {
		return Approval{}, err
	}
	if !req.valid() {
		return Approval{}, ErrRequest
	}
	if reg == nil || reg.report == nil || policy.WorkspaceID == "" || a.Member().WorkspaceID != policy.WorkspaceID ||
		!policy.Enabled || !policy.Entitled[req.Skill] {
		return Approval{}, ErrDenied
	}
	route := policy.Routes[req.Model]
	l := policy.Limits
	if !route.Enabled || !route.AllowPrompt || !identifier.MatchString(route.Target) || !identifier.MatchString(route.Revision) ||
		l.InputTokens <= 0 || l.OutputTokens <= 0 || l.Concurrency <= 0 || l.QueueDepth < 0 || l.Timeout <= 0 {
		return Approval{}, ErrDenied
	}
	var use string
	switch route.Provider {
	case Codename:
		use = UseCodename
	case OpenAI, Anthropic:
		use = UseWorkspace
	default:
		return Approval{}, ErrDenied
	}
	if !a.Has(use) {
		return Approval{}, ErrDenied
	}
	switch req.Skill {
	case Docs:
		if !route.SupportsDocs || !a.Has(ReadDocs) {
			return Approval{}, ErrDenied
		}
	case Compose:
		if !route.SupportsDrafts || !a.Has(DraftModules) || !a.Has(ReadData) {
			return Approval{}, ErrDenied
		}
		for _, grant := range reg.required {
			if !a.Has(grant) {
				return Approval{}, ErrDenied
			}
		}
	}
	return Approval{access: a, registry: reg, request: req, route: route, limits: l}, nil
}

// Recheck accepts a freshly resolved identity and policy. A changed route or
// budget invalidates this request. Never silently switch providers.
func (p Approval) Recheck(ctx context.Context, current workspace.Access, policy Policy) error {
	if !p.access.SameSession(current) {
		return ErrDenied
	}
	next, err := p.registry.Authorize(ctx, current, policy, p.request)
	if err != nil {
		return err
	}
	if p.route != next.route || p.limits != next.limits {
		return ErrDenied
	}
	return nil
}
