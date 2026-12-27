//go:build integration && !noagent && !nomodels

package models

import (
	"encoding/json/v2"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"sync"
	"testing"
	"time"

	"codename/api/internal/agent"
	"codename/api/internal/host"
	"codename/api/internal/workspace"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func TestPostgresHTTPContract(t *testing.T) {
	t.Parallel()
	store := postgresStore(t)
	admin := seedWorkspace(t, store)
	ctx := t.Context()

	// Compare the actual JSON, including missing vs null fields and empty
	// arrays, with the same wire fixture consumed by the React tests.
	raw, err := os.ReadFile("../../../../tests/fixtures/model-responses.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixture map[string]map[string]any
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatal(err)
	}
	check := func(name, method, path, body string) {
		t.Helper()
		var got map[string]any
		before := time.Now().UTC().Format("2006-01")
		response := testHTTP(t, store, admin, method, path, admin.Origin, body, 200)
		if err := json.Unmarshal(response, &got); err != nil {
			t.Fatal(err)
		}
		if name == "settings" {
			if period := got["period"]; period != before && period != time.Now().UTC().Format("2006-01") {
				t.Fatalf("invalid UTC billing month %v", period)
			}
			got["period"] = "2026-01"
		}
		if !reflect.DeepEqual(got, fixture[name]) {
			t.Fatalf("%s %s differs from the shared %s fixture: got %#v, want %#v", method, path, name, got, fixture[name])
		}
	}
	check("settings", "POST", "", `{"action":"power","enabled":true,"revision":0}`)
	check("settings", "GET", "", "")
	check("available", "GET", "/available", "")

	// These writes must leave both the revision and the settings intact.
	// The absent provider is rejected after the optimistic revision update.
	const configure = `{"action":"configure","revision":1,"provider":"openai","config":{"enabled":true,"models":[],"roles":{}}}`
	testHTTP(t, store, admin, "POST", "", admin.Origin, configure, 400)
	const disable = `{"action":"power","enabled":false,"revision":1}`
	worker := admin
	worker.LoginID = "worker"
	// Even both administrative grants cannot elevate an ordinary member.
	// A permanent admin with usage access alone gets read-only settings.
	setRole := func(permanent bool, grants ...string) {
		t.Helper()
		if err := store.transaction(ctx, admin.WorkspaceID, func(tx pgx.Tx) error {
			tag, err := tx.Exec(ctx, `UPDATE ai_members SET permanent_admin=$2,grants=$3 WHERE workspace_id=$1 AND user_id='worker'`, admin.WorkspaceID, permanent, grants)
			if err == nil && tag.RowsAffected() != 1 {
				return errors.New("missing worker")
			}
			return err
		}); err != nil {
			t.Fatal(err)
		}
	}
	setRole(false, agent.ReadUsage, agent.ManageModels)
	testHTTP(t, store, worker, "GET", "", "", "", 403)
	testHTTP(t, store, worker, "POST", "", worker.Origin, disable, 403)
	setRole(true, agent.ReadUsage)
	var readOnly Settings
	if err := json.Unmarshal(testHTTP(t, store, worker, "GET", "", "", "", 200), &readOnly); err != nil ||
		readOnly.CanManage || !readOnly.CanReadUsage || !readOnly.Enabled || readOnly.Revision != 1 {
		t.Fatal("expected read-only usage access", err)
	}
	testHTTP(t, store, worker, "POST", "", worker.Origin, disable, 403)
	// Both accounts have the same login handle. Use the target's current
	// revision so that a stale revision cannot mask a broken tenant check.
	target := seedWorkspace(t, store)
	foreign := target
	foreign.Origin = admin.Origin
	testHTTP(t, store, foreign, "GET", "", "", "", 403)
	testHTTP(t, store, foreign, "POST", "", foreign.Origin, `{"action":"power","enabled":true,"revision":0}`, 403)
	if saved, err := store.admin(ctx, target, nil); err != nil || saved.Enabled || saved.Revision != 0 {
		t.Fatal("cross-tenant write changed the target workspace", err)
	}
	check("settings", "GET", "", "")

	// An expired login must deny settings, the member menu and writes even
	// when the account still has both administrative grants.
	if err := store.transaction(ctx, admin.WorkspaceID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `UPDATE ai_sessions SET expires_at=clock_timestamp()-interval '1 second' WHERE workspace_id=$1 AND user_id='admin'`, admin.WorkspaceID)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	testHTTP(t, store, admin, "GET", "", "", "", 403)
	testHTTP(t, store, admin, "GET", "/available", "", "", 403)
	testHTTP(t, store, admin, "POST", "", admin.Origin, disable, 403)
	if err := store.transaction(ctx, admin.WorkspaceID, func(tx pgx.Tx) error {
		var enabled bool
		var revision int
		if err := tx.QueryRow(ctx, "SELECT enabled,revision FROM ai_workspaces WHERE workspace_id=$1", admin.WorkspaceID).Scan(&enabled, &revision); err != nil {
			return err
		}
		if !enabled || revision != 1 {
			return fmt.Errorf("rejected write changed settings: enabled=%t revision=%d", enabled, revision)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}

func TestPostgresRevisionRace(t *testing.T) {
	t.Parallel()
	store := postgresStore(t)
	admin := seedWorkspace(t, store)
	mux, err := host.New(&Service{Store: store, Authenticate: testLogin(admin)})
	if err != nil {
		t.Fatal(err)
	}

	// Release all four clients with the same revision but distinct values.
	// Check the winning response and a fresh read after every writer returns.
	var results [4]*httptest.ResponseRecorder
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := range results {
		wg.Go(func() {
			body := fmt.Sprintf(`{"action":"budget","revision":0,"defaultMicroUsd":%d,"workspaceMicroUsd":%d}`, i+1, 100+i)
			<-start
			results[i] = request(t.Context(), mux, admin, "POST", "", admin.Origin, body)
		})
	}
	close(start)
	wg.Wait()
	winner := -1
	for i, result := range results {
		if result.Code == http.StatusConflict && result.Body.Len() == 0 {
			continue
		}
		var settings Settings
		if result.Code != http.StatusOK || winner != -1 || json.Unmarshal(result.Body.Bytes(), &settings) != nil ||
			settings.Revision != 1 || settings.Default != int64(i+1) || settings.Cap != int64(100+i) {
			t.Fatalf("writer %d returned %d with unexpected state, previous winner %d", i, result.Code, winner)
		}
		winner = i
	}
	saved, err := store.admin(t.Context(), admin, nil)
	if err != nil || winner < 0 || saved.Revision != 1 || saved.Default != int64(winner+1) || saved.Cap != int64(100+winner) {
		t.Fatalf("winner %d persisted revision %d and budget %d/%d: %v", winner, saved.Revision, saved.Default, saved.Cap, err)
	}
}

func TestPostgresTransactions(t *testing.T) {
	t.Parallel()
	store := postgresStore(t)
	admin := seedWorkspace(t, store)
	other := seedWorkspace(t, store)
	ctx := t.Context()
	tenant := admin.WorkspaceID
	for _, tc := range []struct{ name, code, sql, target string }{
		{"duplicate member", "23505", `INSERT INTO ai_members (workspace_id,user_id,display_name,role_id,role_name) VALUES ($1,'worker','duplicate','ops','Ops')`, tenant},
		{"unknown session member", "23503", `INSERT INTO ai_sessions VALUES ($1,'missing','login',now())`, tenant},
		{"missing grants", "23502", `UPDATE ai_members SET grants=NULL WHERE workspace_id=$1 AND user_id='worker'`, tenant},
		{"negative allowance", "23514", `UPDATE ai_members SET allowance_micro_usd=-1 WHERE workspace_id=$1 AND user_id='worker'`, tenant},
		{"cross-tenant session", "42501", `INSERT INTO ai_sessions VALUES ($1,'worker','foreign',now())`, other.WorkspaceID},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := store.transaction(ctx, tenant, func(tx pgx.Tx) error {
				_, err := tx.Exec(ctx, tc.sql, tc.target)
				return err
			})
			if e, ok := errors.AsType[*pgconn.PgError](err); !ok || e.Code != tc.code {
				t.Fatalf("expected SQLSTATE %s, got %v", tc.code, err)
			}
		})
	}

	// A ledger entry and both balances must commit or roll back together.
	member := workspace.Member{WorkspaceID: tenant, UserID: "worker"}
	insert := func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `INSERT INTO ai_ledger (workspace_id,user_id,request_id,period,provider,model,price_version,skill,reserved_nano_usd,outcome)
			VALUES ($1,'worker','recovery','2026-01-01','openai','gpt-5.4-nano',$2,'/codename-docs',500000,'unknown')`, tenant, priceVersion)
		return err
	}
	abort := errors.New("abort after reservation")
	err := store.transaction(ctx, tenant, func(tx pgx.Tx) error {
		if err := insert(tx); err != nil {
			return err
		}
		var balances int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM ai_monthly WHERE actor IN ('','worker') AND reserved_nano_usd=500000`).Scan(&balances); err != nil {
			return err
		}
		if balances != 2 {
			return fmt.Errorf("expected both pending balances, got %d", balances)
		}
		return abort
	})
	if !errors.Is(err, abort) {
		t.Fatal("transaction did not propagate abort", err)
	}
	if err := store.transaction(ctx, tenant, func(tx pgx.Tx) error {
		var remaining int
		if err := tx.QueryRow(ctx, `SELECT (SELECT count(*) FROM ai_ledger)+(SELECT count(*) FROM ai_monthly)`).Scan(&remaining); err != nil {
			return err
		}
		if remaining != 0 {
			return fmt.Errorf("%d ledger or balance rows survived rollback", remaining)
		}
		return insert(tx)
	}); err != nil {
		t.Fatal(err)
	}

	// Confirm recovery in the original billing period. The same user ID in
	// another workspace cannot settle or release this pending attempt.
	if err := store.Reconcile(ctx, workspace.Member{WorkspaceID: other.WorkspaceID, UserID: member.UserID}, "recovery", nil); !errors.Is(err, ErrConflict) {
		t.Fatal("another tenant recovered a reservation", err)
	}
	if err := store.Reconcile(ctx, member, "recovery", &agent.Usage{InputTokens: 1, CachedTokens: 2}); !errors.Is(err, ErrProvider) {
		t.Fatal("invalid token counts settled a reservation", err)
	}
	if err := store.Reconcile(ctx, member, "recovery", &agent.Usage{InputTokens: 100, CachedTokens: 25, OutputTokens: 7}); err != nil {
		t.Fatal(err)
	}
	if err := store.transaction(ctx, tenant, func(tx pgx.Tx) error {
		var settled int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM ai_monthly
			WHERE period='2026-01-01' AND actor IN ('','worker') AND reserved_nano_usd=0 AND used_nano_usd=24250`).Scan(&settled); err != nil {
			return err
		}
		if settled != 2 {
			return fmt.Errorf("expected both balances to settle, got %d", settled)
		}
		// Removing a membership cascades to its sessions, while the settled
		// spend must remain auditable.
		if _, err := tx.Exec(ctx, `DELETE FROM ai_members WHERE workspace_id=$1 AND user_id='worker'`, tenant); err != nil {
			return err
		}
		var logins, charges int
		if err := tx.QueryRow(ctx, `SELECT (SELECT count(*) FROM ai_sessions WHERE user_id='worker'),
			(SELECT count(*) FROM ai_ledger WHERE user_id='worker' AND outcome='settled' AND used_nano_usd=24250)`).Scan(&logins, &charges); err != nil {
			return err
		}
		if logins != 0 || charges != 1 {
			return fmt.Errorf("removal left %d sessions and %d charges", logins, charges)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	var visible int
	if err := store.db.QueryRow(ctx, "SELECT count(*) FROM ai_members").Scan(&visible); err != nil || visible != 0 {
		t.Fatal("transaction leaked workspace scope to the pool", visible, err)
	}
}

func TestPostgresFailureRecovery(t *testing.T) {
	t.Parallel()
	store := postgresStore(t)
	admin := seedWorkspace(t, store)
	ctx := t.Context()

	// A deferred constraint lets every statement succeed, then fails COMMIT.
	// It exists for this transaction only. The migration stays unchanged.
	wrote := false
	err := store.transaction(ctx, admin.WorkspaceID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "CREATE TEMP TABLE reject_commit (id int UNIQUE DEFERRABLE INITIALLY DEFERRED) ON COMMIT DROP"); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "INSERT INTO reject_commit VALUES (1), (1)"); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, "UPDATE ai_workspaces SET enabled=true, revision=revision+1 WHERE workspace_id=$1", admin.WorkspaceID)
		wrote = err == nil && tag.RowsAffected() == 1
		return err
	})
	if e, ok := errors.AsType[*pgconn.PgError](err); !wrote || !ok || e.Code != "23505" {
		t.Fatalf("expected deferred constraint failure after writing settings, wrote=%t err=%v", wrote, err)
	}

	// Fail requests at connection acquisition, without stopping shared services.
	store.db.Close()
	const enable = `{"action":"power","enabled":true,"revision":0}`
	testHTTP(t, store, admin, "GET", "", "", "", http.StatusServiceUnavailable)
	testHTTP(t, store, admin, "GET", "/available", "", "", http.StatusServiceUnavailable)
	testHTTP(t, store, admin, "POST", "", admin.Origin, enable, http.StatusServiceUnavailable)

	fresh := postgresStore(t)
	if saved, err := fresh.admin(ctx, admin, nil); err != nil || saved.Enabled || saved.Revision != 0 {
		t.Fatal("failed writes changed persistent settings", err)
	}
	testHTTP(t, fresh, admin, "POST", "", admin.Origin, enable, http.StatusOK)
	if saved, err := fresh.admin(ctx, admin, nil); err != nil || !saved.Enabled || saved.Revision != 1 {
		t.Fatal("new connection did not recover at the original revision", err)
	}
}
