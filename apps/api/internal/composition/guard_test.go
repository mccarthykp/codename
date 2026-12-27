//go:build !noagent

package composition

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"math"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
)

// Use the exact documents the browser and the Agent consume.
var examples = os.DirFS("../../../web/design-system/workspace-ui-composer/references")
var viewer = Principal{WorkspaceID: "plant-a", UserID: "sam"}

func example(t testing.TB, name string) []byte {
	t.Helper()
	raw, err := fs.ReadFile(examples, name+".json")
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func policy(t testing.TB, p Permit) *Guard {
	t.Helper()
	g, err := New(examples, p)
	if err != nil {
		t.Fatal(err)
	}
	return g
}

func exampleGrant(_ context.Context, who Principal, grant string) (bool, error) {
	return who == viewer && (grant == "purchases.read" || grant == "suppliers.read" || grant == "procurement.analytics.read"), nil
}

func records(_ context.Context, _ Principal, q Query) ([]Row, error) {
	switch q.Source {
	case "suppliers.performance":
		return []Row{{"id": "A", "name": "North", "leadTime": 6, "totalSpend": int64(51200), "onTimeRate": .9, "status": "On track", "private": "private-value"}}, nil
	case "purchases.summary":
		return []Row{{"id": "1", "reference": "PO-1", "total": 100, "supplier": "North", "material": "Al", "quantity": 1, "status": "Open", "private": "private-value"}}, nil
	case "purchases.history":
		return []Row{{"id": "1", "when": "2026-10-15T13:10:00Z", "title": "Order opened", "actor": "Sam"}}, nil
	case "suppliers.onTimeRate":
		return []Row{{"value": .9}}, nil
	default:
		return []Row{{"value": 1}}, nil
	}
}

func TestReadOnlyExamples(t *testing.T) {
	for name, expected := range map[string]int{"supplier-performance": 4, "purchase-summary": 2} {
		t.Run(name, func(t *testing.T) {
			g := policy(t, exampleGrant)
			raw := example(t, name)
			got, err := g.Preview(t.Context(), viewer, raw, records)
			if err != nil {
				t.Fatal(err)
			}
			if len(got.Snapshot) != expected {
				t.Fatalf("got %d reads", len(got.Snapshot))
			}
			doc, err := json.Marshal(got)
			if err != nil || bytes.Contains(doc, []byte("private")) || !bytes.Contains(doc, []byte("North")) {
				t.Fatalf("snapshot fields do not match requested data: %s %v", doc, err)
			}
		})
	}
}

func TestRejectBeforeDataAccess(t *testing.T) {
	raw := string(example(t, "supplier-performance"))
	g := policy(t, func(context.Context, Principal, string) (bool, error) {
		t.Fatal("invalid spec got past planning")
		return false, nil
	})
	for name, parts := range map[string][2]string{
		"version":            {`"1.0.0"`, `"9.0.0"`},
		"template":           {`"dashboard"`, `"arbitrary"`},
		"extra property":     {`"module": {`, `"module":{"style": {},`},
		"tenant":             {`"module": {`, `"module":{"workspaceID":"other",`},
		"markup":             {"Supplier performance", "<b>New</b>"},
		"invisible label":    {"Supplier performance", "  "},
		"control":            {"Supplier performance", "a\\u202eb"},
		"script":             {"suppliers.performance", "https://invalid.test/script.js"},
		"duplicate grant":    {`"suppliers.read"`, `"procurement.analytics.read"`},
		"missing grant":      {`"suppliers.read",`, ""},
		"extra grant":        {`"suppliers.read",`, `"suppliers.read","purchases.read",`},
		"duplicate source":   {"suppliers.onTimeRate", "suppliers.averageLeadTime"},
		"duplicate field":    {"leadTime", "totalSpend"},
		"duplicate JSON key": {`"label": "Spend"`, `"label":"Cost","label": "Spend"`},
		"duplicate label":    {`"label": "Spend"`, `"label":"sUpPlIeR"`},
		"wrong money format": {`"currency"`, `"text"`},
		"overflow":           {"Supplier performance", strings.Repeat("x", 16385)},
		"action":             {`"module": {`, `"module":{"action":"approve",`},
	} {
		t.Run(name, func(t *testing.T) {
			invalid := strings.Replace(raw, parts[0], parts[1], 1)
			if invalid == raw {
				t.Fatal("fixture changed")
			}
			if result, err := g.Preview(t.Context(), viewer, []byte(invalid), records); !errors.Is(err, ErrInvalid) || result != nil {
				t.Fatalf("invalid document accepted: %v", err)
			}
		})
	}
}

func TestPolicyChecksBeforeAllReads(t *testing.T) {
	raw := example(t, "supplier-performance")
	block := "procurement.analytics.read"
	accessFailure := errors.New("directory unavailable")
	g := policy(t, func(ctx context.Context, who Principal, grant string) (bool, error) {
		if block == "outage" {
			return false, accessFailure
		}
		if grant == block {
			return false, nil
		}
		return exampleGrant(ctx, who, grant)
	})
	calls := 0
	count := func(ctx context.Context, who Principal, q Query) ([]Row, error) {
		if who != viewer {
			t.Fatal("wrong scope")
		}
		calls++
		return records(ctx, who, q)
	}
	if _, err := g.Preview(t.Context(), viewer, raw, count); !errors.Is(err, ErrDenied) {
		t.Fatal(err)
	}
	block = ""
	for _, who := range []Principal{{}, {WorkspaceID: "plant-b", UserID: "sam"}, {WorkspaceID: "plant-a", UserID: "pat"}} {
		if _, err := g.Preview(t.Context(), who, raw, count); !errors.Is(err, ErrDenied) {
			t.Fatal(err)
		}
	}
	block = "outage"
	if _, err := g.Preview(t.Context(), viewer, raw, count); !errors.Is(err, accessFailure) {
		t.Fatal(err)
	}
	if calls != 0 {
		t.Fatal("read before every required check completed")
	}
	block = ""
	if _, err := g.Preview(t.Context(), viewer, raw, count); err != nil || calls != 4 {
		t.Fatal(err, calls)
	}
	block = "suppliers.read"
	if _, err := g.Preview(t.Context(), viewer, raw, count); !errors.Is(err, ErrDenied) || calls != 4 {
		t.Fatal("grants cached between requests")
	}
}

func TestMalformedOrOversizeResults(t *testing.T) {
	g := policy(t, exampleGrant)
	raw := example(t, "supplier-performance")
	for _, bad := range [][]Row{
		{{"id": "1"}, {"id": "1"}}, {{"id": "1", "totalSpend": .01}}, {{"id": "1", "totalSpend": 1 << 54}},
		{{"id": "1", "onTimeRate": 1.5}}, {{"id": "1", "leadTime": math.NaN()}},
		{{"id": "1", "name": Row{}}}, make([]Row, 101),
	} {
		result, err := g.Preview(t.Context(), viewer, raw, func(ctx context.Context, who Principal, q Query) ([]Row, error) {
			if q.Source == "suppliers.performance" {
				if q.Limit != 100 {
					t.Fatal("row limit not applied")
				}
				return bad, nil
			}
			return records(ctx, who, q)
		})
		if !errors.Is(err, ErrData) || result != nil {
			t.Fatal("expected no partial preview", err)
		}
	}
}

func TestGuardInitializationAndCancellation(t *testing.T) {
	if _, err := New(examples, nil); err == nil {
		t.Fatal("missing policy")
	}
	untrusted := fstest.MapFS{
		"registry.json":      {Data: example(t, "registry")},
		"module.schema.json": {Data: []byte(`{"$ref":"https://invalid.test/spec"}`)},
	}
	if _, err := New(untrusted, exampleGrant); err == nil {
		t.Fatal("remote reference accepted")
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := policy(t, exampleGrant).Preview(ctx, viewer, example(t, "purchase-summary"), records); !errors.Is(err, context.Canceled) {
		t.Fatal("cancellation was ignored")
	}
}

func TestScopeCanOnlyNarrowTheCatalog(t *testing.T) {
	guard := policy(t, exampleGrant)
	for _, names := range [][]string{nil, {"unknown"}, {"suppliers.performance", "missing"}} {
		if _, err := guard.Scope(names...); err != ErrInvalid {
			t.Fatal("invalid scope", names, err)
		}
	}
	report, err := guard.Scope("suppliers.totalSpend", "suppliers.performance")
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(report.Requirements(), ","); got != "procurement.analytics.read,suppliers.read" {
		t.Fatal(got)
	}
	if _, err := report.Scope("purchases.summary"); err != ErrInvalid {
		t.Fatal("nested scope added a source")
	}
	raw := example(t, "purchase-summary")
	if _, err := report.Preview(t.Context(), viewer, raw, records); err != ErrInvalid {
		t.Fatal(err)
	}
	if _, err := guard.Preview(t.Context(), viewer, raw, records); err != nil {
		t.Fatal("original guard mutated", err)
	}
}

func TestConcurrentTenantIsolation(t *testing.T) {
	tenants := []string{"red", "blue", "green"}
	g := policy(t, func(_ context.Context, who Principal, grant string) (bool, error) {
		return who.UserID == "sam" && slices.Contains(tenants, who.WorkspaceID) && grant == "purchases.read", nil
	})
	raw := example(t, "purchase-summary")
	var wg sync.WaitGroup
	for _, tenant := range tenants {
		wg.Go(func() {
			got, err := g.Preview(t.Context(), Principal{WorkspaceID: tenant, UserID: "sam"}, raw, func(ctx context.Context, who Principal, q Query) ([]Row, error) {
				if q.Source == "purchases.summary" {
					return []Row{{"id": "1", "supplier": who.WorkspaceID}}, nil
				}
				return nil, nil
			})
			if err != nil {
				t.Error(err)
				return
			}
			body, err := json.Marshal(got.Snapshot)
			if err != nil || !strings.Contains(string(body), `"supplier":"`+tenant+`"`) {
				t.Error("incorrect tenant", tenant)
			}
		})
	}
	wg.Wait()
}

func BenchmarkPreview(b *testing.B) {
	g := policy(b, exampleGrant)
	raw := example(b, "supplier-performance")
	b.ReportAllocs()
	b.ResetTimer()
	for b.Loop() {
		if _, err := g.Preview(b.Context(), viewer, raw, records); err != nil {
			b.Fatal(err)
		}
	}
}
