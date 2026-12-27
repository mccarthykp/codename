//go:build !noagent

package agent_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"codename/api/internal/agent"
	"codename/api/internal/composition"
	"codename/api/internal/workspace"
)

var contracts = os.DirFS("../../../web/design-system/workspace-ui-composer/references")

func catalog(t *testing.T, permit composition.Permit) *agent.Registry {
	t.Helper()
	g, err := composition.New(contracts, permit)
	if err != nil {
		t.Fatal(err)
	}
	r, err := agent.NewRegistry(g)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func supplierGrant(_ context.Context, m workspace.Member, grant string) (bool, error) {
	return m.UserID == "same-user" && (m.WorkspaceID == "plant-a" || m.WorkspaceID == "plant-b") &&
		(grant == "suppliers.read" || grant == "procurement.analytics.read"), nil
}

func session(t *testing.T, tenant, login string, admin bool, grants ...string) workspace.Access {
	t.Helper()
	m := workspace.Member{WorkspaceID: tenant, UserID: "same-user"}
	b := workspace.Binding{Origin: "https://" + tenant + ".example.test", LoginID: login}
	a, err := workspace.Resolve(t.Context(), b, func(context.Context, workspace.Binding) (workspace.Facts, error) {
		return workspace.Facts{RegisteredOrigin: b.Origin, WorkspaceID: tenant, LoginID: b.LoginID, SignedIn: m,
			ExpiresAt: time.Now().Add(time.Hour), Membership: m, Active: true, PermanentAdmin: admin, Grants: grants}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return a
}

func policy(tenant string, provider agent.Provider) agent.Policy {
	return agent.Policy{WorkspaceID: tenant, Enabled: true, Entitled: map[agent.Skill]bool{agent.Compose: true, agent.Docs: true},
		Routes: map[string]agent.Route{"selected": {Provider: provider, Target: "route-" + tenant, Revision: "test-v1", Enabled: true,
			SupportsDrafts: true, SupportsDocs: true, AllowPrompt: true}},
		Limits: agent.Limits{InputTokens: 2000, OutputTokens: 4000, Concurrency: 2, QueueDepth: 1, Timeout: 15 * time.Second},
	}
}

var draft = agent.Request{RequestID: "draft-1", Skill: agent.Compose, Model: "selected", Prompt: "Create a read-only supplier watchlist."}

func grantsFor(provider agent.Provider) []string {
	use := agent.UseWorkspace
	if provider == agent.Codename {
		use = agent.UseCodename
	}
	return []string{use, agent.DraftModules, agent.ReadData, "suppliers.read", "procurement.analytics.read"}
}

func TestParseRequest(t *testing.T) {
	raw, err := json.Marshal(draft)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := agent.ParseRequest(raw); err != nil || got != draft {
		t.Fatal(got, err)
	}
	prefix := strings.TrimSuffix(string(raw), "}")
	for _, bad := range []string{
		"", "{}", "[1]", "null", "{", prefix, prefix + ",}", string(raw) + "{}", string(raw) + "!",
		prefix + `,"workspaceId":"other"}`, prefix + `,"userId":"admin"}`, prefix + `,"grants":["admin"]}`,
		prefix + `,"model":"override"}`, prefix + `,"\u006dodel":"override"}`, prefix + `,"history":[]}`,
		prefix + `,"target":"http://local"}`, prefix + `,"credential":"key"}`, prefix + `,"sources":[]}`,
		strings.Replace(string(raw), "draft-1", "", 1), strings.Replace(string(raw), "draft-1", "invalid id", 1),
		strings.Replace(string(raw), "prompt", "Prompt", 1), strings.Replace(string(raw), "selected", "https://model.example", 1),
		strings.Replace(string(raw), "/codename", "/publish", 1), strings.Replace(string(raw), draft.Prompt, " ", 1),
		strings.Replace(string(raw), draft.Prompt, strings.Repeat("x", 8193), 1),
		strings.Replace(string(raw), draft.Prompt, "\xff", 1),
		strings.Repeat(" ", agent.MaxRequestBytes) + string(raw), `{"prompt":1}`, `{"model":null}`,
	} {
		if _, err := agent.ParseRequest([]byte(bad)); !errors.Is(err, agent.ErrRequest) {
			t.Errorf("accepted invalid input %.70q", bad)
		}
	}
}

func TestEveryRouteRequiresIndependentCapabilities(t *testing.T) {
	reg := catalog(t, supplierGrant)
	for _, provider := range []agent.Provider{agent.Codename, agent.OpenAI, agent.Anthropic} {
		t.Run(string(provider), func(t *testing.T) {
			policy := policy("plant-a", provider)
			grants := grantsFor(provider)
			for i, grant := range grants {
				other := slices.Delete(slices.Clone(grants), i, i+1)
				// Another model grant must not substitute for this model.
				for _, use := range []string{agent.UseCodename, agent.UseWorkspace} {
					if grant != use {
						other = append(other, use)
					}
				}
				a := session(t, "plant-a", "one", true, other...)
				approval, err := reg.Authorize(t.Context(), a, policy, draft)
				if err != agent.ErrDenied {
					t.Errorf("missing %s: %v", grant, err)
				}
				if _, _, err := approval.Inputs(); err != agent.ErrDenied {
					t.Fatal("denied call yielded inputs")
				}
			}
			a := session(t, "plant-a", "one", false, grants...)
			approval, err := reg.Authorize(t.Context(), a, policy, draft)
			if err != nil {
				t.Fatal(err)
			}
			job, input, err := approval.Inputs()
			if err != nil || job.RequestID != draft.RequestID || job.Route.Provider != provider || job.Member != a.Member() || input.Skill != draft.Skill || input.Version != 1 || input.Prompt != draft.Prompt {
				t.Fatal("wrong dispatch", err)
			}
			payload, err := json.Marshal(input)
			if err != nil {
				t.Fatal(err)
			}
			for _, private := range []string{"plant-a", "same-user", "draft-1", "purchases.", "Tandem", "14550000", "selected", "history", "credential", "route-", "login", "test-v1"} {
				if strings.Contains(string(payload), private) {
					t.Fatalf("leaked %q", private)
				}
			}
			if b, _ := json.Marshal(job); string(b) != "{}" {
				t.Fatal("internal routing is serializable")
			}
			var defs map[string]any
			if json.Unmarshal(input.Sources, &defs) != nil || len(defs) != 4 || defs["suppliers.performance"] == nil {
				t.Fatal("wrong source scope")
			}
			input.Sources[0] = '['
			if _, other, err := approval.Inputs(); err != nil || !json.Valid(other.Sources) {
				t.Fatal("provider could alter shared catalog")
			}
		})
	}
}

func TestDocsAndManagementAreIndependent(t *testing.T) {
	reg := catalog(t, supplierGrant)
	user := session(t, "plant-a", "one", false, agent.UseCodename, agent.ReadDocs, agent.ManageModels, agent.ReadUsage)
	cfg := policy("plant-a", agent.Codename)
	r := agent.Request{RequestID: "docs-1", Model: "selected", Skill: agent.Docs, Prompt: "How do approvals work?"}
	approval, err := reg.Authorize(t.Context(), user, cfg, r)
	if err != nil {
		t.Fatal(err)
	}
	if _, input, err := approval.Inputs(); err != nil || input.Skill != agent.Docs || len(input.Sources) != 0 {
		t.Fatal("docs got data sources")
	}
	if _, err := approval.ValidateDraft(t.Context(), nil, nil, nil); err != agent.ErrDenied {
		t.Fatal("docs authorized a preview")
	}
	if _, err := reg.Authorize(t.Context(), user, cfg, draft); err != agent.ErrDenied {
		t.Fatal("docs grant implied drafting")
	}
	admin := session(t, "plant-a", "one", true, agent.UseCodename, agent.ManageModels, agent.ReadUsage)
	if _, err := reg.Authorize(t.Context(), admin, cfg, r); err != agent.ErrDenied {
		t.Fatal("missing docs permission")
	}
	for _, g := range []string{agent.ManageModels, agent.ReadUsage} {
		if agent.CanAdminister(user, g) || !agent.CanAdminister(admin, g) {
			t.Fatal("admin access", g)
		}
	}
	if agent.CanAdminister(admin, agent.UseCodename) || agent.CanAdminister(session(t, "plant-a", "two", true), agent.ReadUsage) {
		t.Fatal("unrelated or missing grant allowed")
	}
}

func TestRejectInvalidPolicyAndRouteChanges(t *testing.T) {
	reg := catalog(t, supplierGrant)
	a := session(t, "plant-a", "one", false, grantsFor(agent.Codename)...)
	cfg := policy("plant-a", agent.Codename)
	approval, err := reg.Authorize(t.Context(), a, cfg, draft)
	if err != nil {
		t.Fatal(err)
	}
	for name, mutate := range map[string]func(*agent.Policy, *agent.Route){
		"tenant":          func(p *agent.Policy, _ *agent.Route) { p.WorkspaceID = "plant-b" },
		"kill switch":     func(p *agent.Policy, _ *agent.Route) { p.Enabled = false },
		"entitlement":     func(p *agent.Policy, _ *agent.Route) { p.Entitled = nil },
		"disabled route":  func(_ *agent.Policy, r *agent.Route) { r.Enabled = false },
		"sharing blocked": func(_ *agent.Policy, r *agent.Route) { r.AllowPrompt = false },
		"provider":        func(_ *agent.Policy, r *agent.Route) { r.Provider = "local" },
		"unsupported":     func(_ *agent.Policy, r *agent.Route) { r.SupportsDrafts = false },
		"url":             func(_ *agent.Policy, r *agent.Route) { r.Target = "https://unregistered.test" },
		"unpinned":        func(_ *agent.Policy, r *agent.Route) { r.Revision = "" },
		"tokens":          func(p *agent.Policy, _ *agent.Route) { p.Limits.InputTokens = 0 },
		"concurrency":     func(p *agent.Policy, _ *agent.Route) { p.Limits.Concurrency = 0 },
		"timeout":         func(p *agent.Policy, _ *agent.Route) { p.Limits.Timeout = 0 },
	} {
		t.Run(name, func(t *testing.T) {
			p := policy("plant-a", agent.Codename)
			route := p.Routes["selected"]
			mutate(&p, &route)
			p.Routes["selected"] = route
			if _, err := reg.Authorize(t.Context(), a, p, draft); err != agent.ErrDenied {
				t.Fatal(err)
			}
		})
	}
	for _, user := range []workspace.Access{
		session(t, "plant-a", "two", false, grantsFor(agent.Codename)...),
		session(t, "plant-b", "one", false, grantsFor(agent.Codename)...),
	} {
		if approval.Recheck(t.Context(), user, cfg) != agent.ErrDenied {
			t.Fatal("changed session")
		}
	}
	cfg.Limits.OutputTokens--
	if approval.Recheck(t.Context(), a, cfg) != agent.ErrDenied {
		t.Fatal("changed limits")
	}
	cfg = policy("plant-a", agent.Codename)
	route := cfg.Routes["selected"]
	route.Revision = "test-v2"
	cfg.Routes["selected"] = route
	if approval.Recheck(t.Context(), a, cfg) != agent.ErrDenied {
		t.Fatal("changed revision")
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := reg.Authorize(ctx, a, cfg, draft); err != context.Canceled {
		t.Fatal(err)
	}
	if _, err := reg.Authorize(t.Context(), a, cfg, agent.Request{}); err != agent.ErrRequest {
		t.Fatal(err)
	}
	if _, err := agent.NewRegistry(nil); err != composition.ErrInvalid {
		t.Fatal(err)
	}
}
