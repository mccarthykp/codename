//go:build integration && !noagent && !nomodels

package models

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"codename/api/internal/agent"
	"codename/api/internal/composition"
	"codename/api/internal/host"
	"codename/api/internal/workspace"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Only accept the two private connection forms emitted by test-services.mjs.
// Reject additional hosts and pgx options before parsing or attempting a dial.
var testDSN = regexp.MustCompile(`^host=(/tmp/codename-test-[a-zA-Z0-9]{6}|127[.]0[.]0[.]1) port=[1-9][0-9]{0,4} user=codename_test dbname=codename_test sslmode=disable pool_max_conns=4( password=[a-f0-9]{64})?$`)

func postgresStore(t *testing.T) *Store {
	t.Helper()
	ctx := t.Context()
	dsn := os.Getenv("MODEL_TEST_DATABASE")
	if os.Getenv("CODENAME_TEST_SERVICES") != "ephemeral" || !testDSN.MatchString(dsn) {
		t.Fatal("PostgreSQL tests require the disposable test-services runner")
	}
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal("could not initialize the test pool")
	}
	t.Cleanup(pool.Close)
	var safe bool
	err = pool.QueryRow(ctx, `SELECT current_database()='codename_test' AND current_user='codename_test'
		AND NOT rolsuper AND NOT rolbypassrls AND (
			SELECT count(*)=6 AND bool_and(c.relrowsecurity AND c.relforcerowsecurity AND c.relowner<>r.oid)
			FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname IN
				('ai_workspaces','ai_members','ai_sessions','ai_providers','ai_ledger','ai_monthly'))
		FROM pg_roles r WHERE rolname=current_user`).Scan(&safe)
	if err != nil || !safe {
		t.Fatal("expected a migrated disposable database with a non-owner role subject to forced RLS")
	}
	store, err := New(pool, bytes.Repeat([]byte{42}, 32))
	if err != nil {
		t.Fatal(err)
	}
	return store
}

// Every test receives a distinct namespace, even with -count and -shuffle.
// The service runner drops its private cluster after the test process exits.
func seedWorkspace(t *testing.T, store *Store) Identity {
	t.Helper()
	ctx := t.Context()
	w := "test-" + strings.ToLower(rand.Text())
	origin := "https://" + w + ".test"
	err := store.transaction(ctx, w, func(tx pgx.Tx) error {
		if _, e := tx.Exec(ctx, "INSERT INTO ai_workspaces(workspace_id,origin) VALUES($1,$2)", w, origin); e != nil {
			return e
		}
		for _, user := range []string{"admin", "worker", "other"} {
			// Every membership starts without model or skill grants.
			var grants []string
			if e := tx.QueryRow(ctx, `INSERT INTO ai_members(workspace_id,user_id,display_name,role_id,role_name) VALUES($1,$2,$2,'ops','Operations') RETURNING grants`, w, user).Scan(&grants); e != nil {
				return e
			}
			if len(grants) != 0 {
				return fmt.Errorf("expected empty grants for new member, got %v", grants)
			}
			if user == "admin" {
				if _, e := tx.Exec(ctx, `UPDATE ai_members SET permanent_admin=true,grants=grants || $2::text[] WHERE workspace_id=$1 AND user_id='admin'`, w, []string{agent.ManageModels, agent.ReadUsage}); e != nil {
					return e
				}
			}
			hash := sha256.Sum256([]byte(user))
			if _, e := tx.Exec(ctx, `INSERT INTO ai_sessions VALUES($1,$2,$3,now()+interval '1 hour')`, w, user, hash[:]); e != nil {
				return e
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return Identity{w, workspace.Binding{Origin: origin, LoginID: "admin"}}
}

func request(ctx context.Context, handler http.Handler, id Identity, method, path, origin, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequestWithContext(ctx, method, id.Origin+Prefix+path, strings.NewReader(body))
	req.AddCookie(&http.Cookie{Name: "session", Value: id.LoginID})
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", origin)
	out := httptest.NewRecorder()
	handler.ServeHTTP(out, req)
	return out
}

func testHTTP(t *testing.T, store *Store, id Identity, method, path, origin, body string, want int) []byte {
	t.Helper()
	mux, err := host.New(&Service{Store: store, Authenticate: testLogin(id)})
	if err != nil {
		t.Fatal(err)
	}
	out := request(t.Context(), mux, id, method, path, origin, body)
	if out.Code != want || out.Header().Get("Cache-Control") != "no-store" || out.Header().Get("X-Content-Type-Options") != "nosniff" ||
		out.Header().Get("Content-Type") != "application/json" || strings.Contains(out.Body.String(), "sk-") || (want >= 400 && out.Body.Len() != 0) {
		t.Fatalf("unexpected headers, sensitive response or status for %s %s: got %d, want %d", method, path, out.Code, want)
	}
	if path == "/available" && (strings.Contains(out.Body.String(), "allowance") || strings.Contains(out.Body.String(), "seats")) {
		t.Fatal("private admin data in model menu")
	}
	return out.Body.Bytes()
}

type help struct{ tenant string }

func (h help) Retrieve(_ context.Context, a workspace.Access, _ string) ([]agent.Article, error) {
	if a.Member().WorkspaceID != h.tenant || !a.Has(agent.UseWorkspace) || !a.Has(agent.ReadDocs) {
		return nil, workspace.ErrDenied
	}
	return []agent.Article{{Title: "Help", Text: "Open settings."}}, nil
}

func TestPostgres(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	store := postgresStore(t)
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	admin := seedWorkspace(t, store)
	other := seedWorkspace(t, store)
	worker := admin
	worker.LoginID = "worker"
	if _, e := store.admin(ctx, worker, nil); !errors.Is(e, workspace.ErrDenied) {
		t.Fatalf("non-admin: %v", e)
	}
	checkMenu := func(id Identity, enabled, builtin, workspace bool, models int) {
		t.Helper()
		menu, err := store.available(ctx, id)
		must(err)
		if menu.UserID != id.LoginID || menu.Enabled != enabled || menu.Codename != builtin || menu.Workspace != workspace ||
			len(menu.Models) != models || (len(menu.Efforts) > 0) != (models > 0) {
			t.Fatalf("unexpected model access: %+v", menu)
		}
	}
	checkMenu(admin, false, false, false, 0)
	checkMenu(worker, false, false, false, 0)
	const power = `{"action":"power","enabled":true,"revision":0}`
	testHTTP(t, store, worker, "GET", "", "", "", 403)
	testHTTP(t, store, worker, "POST", "", worker.Origin, power, 403)
	testHTTP(t, store, admin, "POST", "", other.Origin, power, 403)
	testHTTP(t, store, admin, "POST", "", admin.Origin, `{"action":"power","enabled":true,"revision":0,"workspaceId":"other"}`, 400)
	testHTTP(t, store, admin, "POST", "", admin.Origin, `{"action":"key","revision":0,"provider":"anthropic","key":"sk-ant-admin01-orgadminexampleonly0000"}`, 400)
	testHTTP(t, store, admin, "POST", "", admin.Origin, power, 200)
	testHTTP(t, store, admin, "POST", "", admin.Origin, power, 409)
	checkMenu(admin, true, true, false, 0)
	checkMenu(worker, true, false, false, 0)
	checkMenu(other, false, false, false, 0)
	rev := int64(1)
	update := func(c Change) Settings {
		c.Revision = rev
		v, e := store.admin(ctx, admin, &c)
		must(e)
		rev = v.Revision
		return v
	}
	on, off := true, false
	for _, k := range []string{"sk-admin-invalid_for_admin_test", "sk-ant-admin01-invalid_for_admin_test"} {
		_, e := store.admin(ctx, admin, &Change{Action: "key", Provider: "openai", Key: k, Revision: rev})
		if !errors.Is(e, agent.ErrRequest) {
			t.Fatal(e)
		}
	}
	const previousKey = "sk-proj-old_synthetic_for_tests_only"
	update(Change{Action: "key", Provider: "openai", Key: previousKey})
	update(Change{Action: "key", Provider: "openai", Key: key})
	must(store.transaction(ctx, admin.WorkspaceID, func(tx pgx.Tx) error {
		var encrypted []byte
		if err := tx.QueryRow(ctx, `SELECT ciphertext FROM ai_providers WHERE workspace_id=$1 AND provider='openai'`, admin.WorkspaceID).Scan(&encrypted); err != nil {
			return err
		}
		if bytes.Contains(encrypted, []byte(key)) {
			t.Fatal("plaintext stored")
		}
		for _, scope := range []string{admin.WorkspaceID + "\x00anthropic", other.WorkspaceID + "\x00openai"} {
			if _, err := store.keys.Open(nil, nil, encrypted, []byte(scope)); err == nil {
				t.Fatal("ciphertext accepted in another scope")
			}
		}
		return nil
	}))
	testHTTP(t, store, admin, "GET", "", "", "", 200)
	testHTTP(t, store, worker, "GET", "/available", "", "", 200)
	checkMenu(worker, true, false, false, 0)
	grant := func(grants ...string) {
		t.Helper()
		must(store.transaction(ctx, worker.WorkspaceID, func(tx pgx.Tx) error {
			_, err := tx.Exec(ctx, "UPDATE ai_members SET grants=$1 WHERE workspace_id=$2 AND NOT permanent_admin", grants, worker.WorkspaceID)
			return err
		}))
	}
	grant(agent.UseCodename)
	checkMenu(worker, true, true, false, 0)
	grant(agent.UseWorkspace, agent.ReadDocs)
	checkMenu(worker, true, false, true, 1)
	c := update(Change{Action: "key", Provider: "anthropic", Key: second})
	raw, err := json.Marshal(c)
	must(err)
	if bytes.Contains(raw, []byte("sk-")) || len(c.Providers) != 2 {
		t.Fatal("provider state")
	}
	isolated, e := store.admin(ctx, other, nil)
	must(e)
	if len(isolated.Providers) != 0 || isolated.Enabled {
		t.Fatal("settings leaked")
	}
	must(store.transaction(ctx, other.WorkspaceID, func(tx pgx.Tx) error {
		var n int
		if e := tx.QueryRow(ctx, "SELECT count(*) FROM ai_members").Scan(&n); e != nil {
			return e
		}
		if n != 3 {
			t.Fatalf("RLS exposed %d members", n)
		}
		return nil
	}))
	if _, e := store.admin(ctx, admin, &Change{Action: "power", Enabled: &off, Revision: 0}); !errors.Is(e, ErrConflict) {
		t.Fatal("stale write")
	}
	model := "gpt-5.4-nano"
	p := catalog[model]
	// 2,000 input at 200 nano + 80 output at 1,250 nano = 500 micro-USD.
	max, zero := int64(500), int64(0)
	update(Change{Action: "budget", Default: &max, Cap: &max})
	g, e := composition.New(os.DirFS("../../../web/design-system/workspace-ui-composer/references"), func(context.Context, workspace.Member, string) (bool, error) {
		t.Error("product help requested business data")
		return false, workspace.ErrDenied
	})
	must(e)
	reg, e := agent.NewRegistry(g)
	must(e)
	service := Service{Store: store, Registry: reg, Docs: help{worker.WorkspaceID}, Authenticate: testLogin(worker),
		Policy: func(ctx context.Context, a workspace.Access) (agent.Policy, error) {
			if a.Member().WorkspaceID != worker.WorkspaceID || !a.Active() {
				return agent.Policy{}, workspace.ErrDenied
			}
			return agent.Policy{WorkspaceID: worker.WorkspaceID, Enabled: true, Entitled: map[agent.Skill]bool{agent.Docs: true}, Routes: map[string]agent.Route{model: {
				Enabled: true, AllowPrompt: true, SupportsDocs: true, Provider: p.provider, Revision: p.revision, Target: model}},
				Limits: agent.Limits{InputTokens: 2000, OutputTokens: 80, Concurrency: 10, Timeout: 10 * time.Second}}, nil
		}}
	post := func(id string) int {
		body := fmt.Sprintf(`{"requestId":"%s","model":"gpt-5.4-nano","skill":"/codename-docs","prompt":"help"}`, id)
		w := request(ctx, &service, worker, "POST", "/explain", worker.Origin, body)
		if w.Code == http.StatusOK {
			var result map[string]string
			if json.Unmarshal(w.Body.Bytes(), &result) != nil || len(result) != 1 || result["text"] != "OK" {
				t.Error("unexpected help payload")
			}
		} else if w.Body.Len() != 0 {
			t.Error("failed explanation returned data")
		}
		return w.Code
	}
	var calls atomic.Int32
	started, release := make(chan struct{}), make(chan struct{})
	service.Transport = transport(func(r *http.Request) (*http.Response, error) {
		if r.Header.Get("Authorization") != "Bearer "+key {
			return nil, errors.New("wrong key after rotation")
		}
		if calls.Add(1) == 1 {
			close(started)
			select {
			case <-release:
			case <-r.Context().Done():
				return nil, r.Context().Err()
			}
		}
		return respond(reply), nil
	})
	update(Change{Action: "power", Enabled: &off})
	checkMenu(admin, false, false, false, 0)
	checkMenu(worker, false, false, false, 0)
	if post("disabled") != 403 || calls.Load() != 0 {
		t.Fatal("disabled workspace allowed inference")
	}
	update(Change{Action: "power", Enabled: &on})
	checkMenu(worker, true, false, true, 2)
	grant(agent.ReadDocs)
	checkMenu(worker, true, false, false, 0)
	if post("ungranted") != 403 || calls.Load() != 0 {
		t.Fatal("missing model grant allowed inference")
	}
	grant(agent.UseWorkspace, agent.ReadDocs)
	done := make(chan int, 1)
	unblock := sync.OnceFunc(func() { close(release) })
	var dispatch sync.WaitGroup
	dispatch.Go(func() { done <- post("first") })
	defer func() {
		unblock()
		dispatch.Wait()
	}()
	select {
	case <-started:
	case status := <-done:
		t.Fatalf("unexpected first status %d", status)
	case <-time.After(5 * time.Second):
		t.Fatal("dispatch timed out")
	}
	if status := post("parallel"); status != 429 {
		t.Errorf("parallel: %d", status)
	}
	alt := worker
	alt.LoginID = "other"
	_, e = service.Explain(ctx, alt, agent.Request{RequestID: "different", Model: model, Skill: agent.Docs, Prompt: "help"})
	if !errors.Is(e, ErrLimit) {
		t.Error("company cap", e)
	}
	snapshot, e := store.admin(ctx, admin, nil)
	must(e)
	if len(snapshot.Usage) != 1 || snapshot.Usage[0].Reserved != 500000 {
		t.Error("reservation missing")
	}
	unblock()
	if status := <-done; status != 200 {
		t.Fatalf("settle: %d", status)
	}
	snapshot, e = store.admin(ctx, admin, nil)
	must(e)
	if snapshot.Usage[0].Used != 24250 || snapshot.Usage[0].Reserved != 0 || snapshot.Usage[0].Tokens != 107 {
		t.Fatalf("%+v", snapshot.Usage)
	}
	cap := int64(2000)
	update(Change{Action: "budget", Default: &max, Cap: &cap})
	if post("over") != 429 || calls.Load() != 1 {
		t.Fatal("seat cap")
	}
	seat := Change{Action: "seat", User: "worker", TopUp: &max, Paused: &off, Period: c.Period}
	stale := seat
	stale.Revision = rev
	stale.Period = "2001-01"
	if _, err := store.admin(ctx, admin, &stale); !errors.Is(err, ErrConflict) {
		t.Fatal("stale top-up", err)
	}
	update(seat)
	if post("first") != 409 || post("topup") != 200 || calls.Load() != 2 {
		t.Fatal("top-up or replay")
	}
	seat.Paused = &on
	update(seat)
	if post("paused") != 403 {
		t.Fatal("paused")
	}
	seat.Paused = &off
	seat.TopUp = &zero
	seat.Allowance = &cap
	update(seat)
	update(Change{Action: "configure", Provider: "openai", Config: &Provider{true, []string{model}, map[string][]string{model: {"finance"}}}})
	if post("role") != 403 {
		t.Fatal("role restriction")
	}
	update(Change{Action: "configure", Provider: "openai", Config: &Provider{true, []string{model}, map[string][]string{}}})
	service.Transport = transport(func(r *http.Request) (*http.Response, error) {
		res := respond("")
		res.StatusCode = http.StatusUnauthorized
		return res, nil
	})
	if post("invalid-key") != 503 {
		t.Fatal("expected provider rejection")
	}
	snapshot, e = store.admin(ctx, admin, nil)
	must(e)
	if snapshot.Usage[0].Reserved != 0 || snapshot.Usage[0].Used != 48500 {
		t.Fatal("rejected call affected spend")
	}
	service.Transport = transport(func(r *http.Request) (*http.Response, error) { return nil, io.ErrUnexpectedEOF })
	if post("lost") != 503 {
		t.Fatal("lost connection")
	}
	snapshot, e = store.admin(ctx, admin, nil)
	must(e)
	if snapshot.Usage[0].Reserved != 500000 || snapshot.Usage[0].Used != 48500 {
		t.Fatal("ambiguous outcome lost reservation")
	}
	member := workspace.Member{WorkspaceID: worker.WorkspaceID, UserID: "worker"}
	must(store.Reconcile(ctx, member, "lost", nil))
	if !errors.Is(store.Reconcile(ctx, member, "lost", nil), ErrConflict) {
		t.Fatal("double release")
	}
	// Offboard in flight. Charge a completed response, withhold the result, and
	// ensure re-enabling the account does not restore the deleted session.
	service.Transport = transport(func(r *http.Request) (*http.Response, error) {
		must(store.transaction(ctx, worker.WorkspaceID, func(tx pgx.Tx) error {
			_, e := tx.Exec(ctx, "UPDATE ai_members SET is_enabled=false WHERE user_id='worker'")
			return e
		}))
		return respond(reply), nil
	})
	if post("revoked") != 403 {
		t.Fatal("revoked")
	}
	snapshot, e = store.admin(ctx, admin, nil)
	must(e)
	if snapshot.Usage[0].Used != 72750 || snapshot.Usage[0].Reserved != 0 {
		t.Fatal(snapshot.Usage)
	}
	must(store.transaction(ctx, worker.WorkspaceID, func(tx pgx.Tx) error {
		_, e := tx.Exec(ctx, "UPDATE ai_members SET is_enabled=true WHERE user_id='worker'")
		return e
	}))
	if _, e = store.available(ctx, worker); !errors.Is(e, workspace.ErrDenied) {
		t.Fatal("session still active")
	}
	must(store.transaction(ctx, admin.WorkspaceID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, "UPDATE ai_members SET grants=$1 WHERE workspace_id=$2 AND user_id='admin'", []string{agent.ManageModels}, admin.WorkspaceID)
		return err
	}))
	// The workspace has accrued spend, but a manager without usage access
	// cannot see even historical charges.
	isolated, e = store.admin(ctx, admin, nil)
	must(e)
	if !isolated.CanManage || isolated.CanReadUsage || len(isolated.Usage) != 0 {
		t.Fatal("management permission exposed usage")
	}
}
