//go:build !noagent

package agent_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"math"
	"os"
	"reflect"
	"testing"

	"codename/api/internal/agent"
	"codename/api/internal/composition"
	"codename/api/internal/workspace"
)

type supplier struct {
	ID, Name, Status     string
	TotalSpend, LeadTime int
	OnTimeRate           float64
}

func testData(t *testing.T) map[string][]supplier {
	t.Helper()
	raw, err := os.ReadFile("../../../web/design-system/suppliers.sample.json")
	if err != nil {
		t.Fatal(err)
	}
	var a []supplier
	if err := json.Unmarshal(raw, &a); err != nil {
		t.Fatal(err)
	}
	return map[string][]supplier{
		"plant-a": a,
		"plant-b": {{ID: "n", Name: "Birch Fixtures", TotalSpend: 123400, LeadTime: 2, OnTimeRate: 1, Status: "On track"}},
	}
}

// Test adapter only. Always derive all four sources from the same scoped rows.
func fixtures(data map[string][]supplier) composition.Read {
	return func(ctx context.Context, who workspace.Member, q composition.Query) ([]composition.Row, error) {
		rows := data[who.WorkspaceID]
		if len(rows) == 0 || who.UserID != "same-user" {
			return nil, workspace.ErrDenied
		}
		var spend, days, basisPoints int
		var items []composition.Row
		for _, s := range rows {
			spend += s.TotalSpend
			days += s.LeadTime
			basisPoints += int(math.Round(s.OnTimeRate * 10000))
			items = append(items, composition.Row{"id": s.ID, "name": s.Name, "status": s.Status,
				"totalSpend": s.TotalSpend, "leadTime": s.LeadTime, "onTimeRate": s.OnTimeRate, "unrequested": "omit me"})
		}
		n := float64(len(rows))
		switch q.Source {
		case "suppliers.totalSpend":
			return []composition.Row{{"value": spend}}, nil
		case "suppliers.averageLeadTime":
			return []composition.Row{{"value": float64(days) / n}}, nil
		case "suppliers.onTimeRate":
			return []composition.Row{{"value": float64(basisPoints) / (n * 10000)}}, nil
		case "suppliers.performance":
			return items, nil
		}
		return nil, composition.ErrInvalid
	}
}

func watchlist(t *testing.T) []byte {
	t.Helper()
	raw, err := os.ReadFile("testdata/supplier-watchlist.json")
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func approval(t *testing.T, reg *agent.Registry, tenant string, provider agent.Provider) (agent.Approval, agent.Refresh) {
	t.Helper()
	a := session(t, tenant, "login", false, grantsFor(provider)...)
	p := policy(tenant, provider)
	grant, err := reg.Authorize(t.Context(), a, p, draft)
	if err != nil {
		t.Fatal(err)
	}
	return grant, func(context.Context) (workspace.Access, agent.Policy, error) { return a, p, nil }
}

func TestWatchlistContracts(t *testing.T) {
	catalog := catalog(t, supplierGrant)
	raw := watchlist(t)
	read := fixtures(testData(t))
	for _, tc := range []struct {
		tenant, name string
		count, spend int
		days, rate   float64
	}{
		{"plant-a", "Northern Tooling", 4, 14550000, 7, .925},
		{"plant-b", "Birch Fixtures", 1, 123400, 2, 1},
	} {
		t.Run(tc.tenant, func(t *testing.T) {
			t.Parallel()
			var first *composition.Preview
			for _, provider := range []agent.Provider{agent.Codename, agent.OpenAI, agent.Anthropic} {
				p, refresh := approval(t, catalog, tc.tenant, provider)
				calls := 0
				result, err := p.ValidateDraft(t.Context(), raw, refresh, func(ctx context.Context, m workspace.Member, q composition.Query) ([]composition.Row, error) {
					calls++
					if m.WorkspaceID != tc.tenant {
						t.Fatal("incorrect tenant")
					}
					return read(ctx, m, q)
				})
				if err != nil || calls != 4 || len(result.Snapshot) != 4 {
					t.Fatal("incomplete report", calls, err)
				}
				if first != nil && !reflect.DeepEqual(result, first) {
					t.Fatal("model changed the specification or values")
				}
				first = result
				for key, want := range map[string]any{"totalSpend": tc.spend, "averageLeadTime": tc.days, "onTimeRate": tc.rate} {
					if got := result.Snapshot["suppliers."+key].(composition.Row)["value"]; got != want {
						t.Fatalf("%s got %v want %v", key, got, want)
					}
				}
				rows := result.Snapshot["suppliers.performance"].(composition.Row)["rows"].([]composition.Row)
				if len(rows) != tc.count {
					t.Fatal("wrong row count")
				}
				found := false
				for _, r := range rows {
					if len(r) != 6 || r["unrequested"] != nil {
						t.Fatal("extra field")
					}
					if r["id"] == "n" {
						found = r["name"] == tc.name
					}
				}
				if !found {
					t.Fatal("row identity crossed tenants")
				}
			}
		})
	}
}

func TestListProjectsOnlyRequestedFields(t *testing.T) {
	p, refresh := approval(t, catalog(t, supplierGrant), "plant-a", agent.Codename)
	var doc map[string]any
	if err := json.Unmarshal(watchlist(t), &doc); err != nil {
		t.Fatal(err)
	}
	layout := doc["module"].(map[string]any)["layout"].(map[string]any)
	table := layout["sections"].([]any)[1].(map[string]any)
	table["columns"] = table["columns"].([]any)[:3]
	layout["type"] = "list"
	layout["sections"] = []any{table}
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	read := fixtures(testData(t))
	calls := 0
	result, err := p.ValidateDraft(t.Context(), raw, refresh, func(ctx context.Context, m workspace.Member, q composition.Query) ([]composition.Row, error) {
		calls++
		if q.Source != "suppliers.performance" || !reflect.DeepEqual(q.Fields, []string{"name", "status", "onTimeRate"}) || q.Limit != 100 {
			t.Fatal(q)
		}
		return read(ctx, m, q)
	})
	if err != nil || calls != 1 {
		t.Fatal(calls, err)
	}
	body, err := json.Marshal(result)
	if err != nil || bytes.Contains(body, []byte("totalSpend")) || bytes.Contains(body, []byte("leadTime")) || bytes.Contains(body, []byte("omit me")) {
		t.Fatal("unrequested data")
	}
}

func TestScopeAndRevocationDenyBeforeRead(t *testing.T) {
	p, fresh := approval(t, catalog(t, supplierGrant), "plant-a", agent.Codename)
	other, err := fs.ReadFile(contracts, "purchase-summary.json")
	if err != nil {
		t.Fatal(err)
	}
	never := func(context.Context, workspace.Member, composition.Query) ([]composition.Row, error) {
		t.Fatal("forbidden data read")
		return nil, nil
	}
	raw := watchlist(t)
	for _, bad := range [][]byte{
		other, bytes.Replace(raw, []byte(`"schemaVersion": 1`), []byte(`"schemaVersion": 42`), 1),
		bytes.Replace(raw, []byte(`"module":`), []byte(`"workspaceId":"plant-b","module":`), 1),
		bytes.Replace(raw, []byte(`"field": "status"`), []byte(`"field": "email"`), 1),
		bytes.Replace(raw, []byte(`"module":`), []byte(`"action":"publish","module":`), 1),
	} {
		if result, err := p.ValidateDraft(t.Context(), bad, fresh, never); result != nil || err != composition.ErrInvalid {
			t.Fatal("untrusted or out-of-scope result", err)
		}
	}
	revoked := session(t, "plant-a", "login", false, agent.UseCodename, agent.ReadData, agent.DraftModules, "suppliers.read")
	if result, err := p.ValidateDraft(t.Context(), raw, func(context.Context) (workspace.Access, agent.Policy, error) {
		return revoked, policy("plant-a", agent.Codename), nil
	}, never); result != nil || err != agent.ErrDenied {
		t.Fatal("permission revoked after inference", err)
	}
	denied, refresh := approval(t, catalog(t, func(_ context.Context, m workspace.Member, g string) (bool, error) {
		return m.WorkspaceID == "plant-a" && m.UserID == "same-user" && g == "suppliers.read", nil
	}), "plant-a", agent.Codename)
	if result, err := denied.ValidateDraft(t.Context(), raw, refresh, never); result != nil || err != composition.ErrDenied {
		t.Fatal("business policy", err)
	}
}

func TestNoPartialDataOnInterruptedRead(t *testing.T) {
	p, fresh := approval(t, catalog(t, supplierGrant), "plant-a", agent.OpenAI)
	raw := watchlist(t)
	read := fixtures(testData(t))
	for _, after := range []int{0, 1, 4} {
		calls := 0
		refresh := func(ctx context.Context) (workspace.Access, agent.Policy, error) {
			a, cfg, err := fresh(ctx)
			if calls >= after {
				cfg.Enabled = false
			}
			return a, cfg, err
		}
		result, err := p.ValidateDraft(t.Context(), raw, refresh, func(ctx context.Context, m workspace.Member, q composition.Query) ([]composition.Row, error) {
			calls++
			return read(ctx, m, q)
		})
		if result != nil || err != agent.ErrDenied || calls != after {
			t.Fatal("revoked before release", err, calls)
		}
	}
	unavailable := errors.New("directory unavailable")
	if got, err := p.ValidateDraft(t.Context(), raw, func(context.Context) (workspace.Access, agent.Policy, error) {
		return workspace.Access{}, agent.Policy{}, unavailable
	}, read); got != nil || err != unavailable {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	got, err := p.ValidateDraft(ctx, raw, fresh, func(ctx context.Context, m workspace.Member, q composition.Query) ([]composition.Row, error) {
		cancel()
		return read(ctx, m, q)
	})
	if got != nil || err != context.Canceled {
		t.Fatal("cancellation", err)
	}
}
