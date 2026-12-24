//go:build !noagent && !nomodels

package models

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"testing/iotest"
	"time"

	"codename/api/internal/agent"
	"codename/api/internal/composition"
	"codename/api/internal/workspace"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

type help struct{}

func (help) Retrieve(context.Context, workspace.Access, string) ([]agent.Article, error) {
	return []agent.Article{{Title: "Help", Text: "Open settings."}}, nil
}

const key = "sk-proj-synthetic_for_tests_only"
const second = "sk-ant-api03-synthetic_for_tests_only"
const reply = `{"status":"completed","output":[{"content":[{"type":"output_text","text":"OK"}]}],"usage":{"input_tokens":100,"input_tokens_details":{"cached_tokens":25},"output_tokens":7}}`

func respond(text string) *http.Response {
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(text))}
}
func TestAdapters(t *testing.T) {
	for _, v := range []struct {
		model, key, response string
		stream               bool
		cost                 int64
	}{
		{"gpt-5.4-nano", key, reply, false, 24250},
		{"gpt-5.4-nano", key, `data: {"type":"response.completed","response":` + reply + "}\n", true, 24250},
		{"claude-sonnet-4-6", second, `{"content":[{"type":"text","text":"OK"}],"usage":{"input_tokens":75,"cache_read_input_tokens":25,"output_tokens":7}}`, false, 337500},
		{"claude-sonnet-4-6", second, `data: {"type":"message_start","message":{"usage":{"input_tokens":75,"cache_read_input_tokens":25,"output_tokens":1}}}
data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"OK"}}
data: {"type":"message_delta","usage":{"output_tokens":5}}
data: {"type":"message_delta","usage":{"input_tokens":75,"output_tokens":7},"delta":{"stop_reason":"end_turn"}}
data: {"type":"message_stop"}
`, true, 337500},
	} {
		p := catalog[v.model]
		m := workspace.Member{WorkspaceID: "one", UserID: "example@example.com"}
		job := agent.Job{Member: m, Route: agent.Route{Provider: p.provider, Revision: p.revision}, Limits: agent.Limits{OutputTokens: 25}}
		answer, u, state, err := call(t.Context(), transport(func(req *http.Request) (*http.Response, error) {
			raw, _ := io.ReadAll(req.Body)
			var payload struct {
				Safety   string `json:"safety_identifier"`
				Metadata struct {
					ID string `json:"user_id"`
				}
			}
			if json.Unmarshal(raw, &payload) != nil || bytes.Contains(raw, []byte(m.UserID)) || bytes.Contains(raw, []byte(v.key)) {
				t.Fatal("unexpected body")
			}
			hash := identifier(m)
			if len(hash) != 64 || hash == identifier(workspace.Member{WorkspaceID: "two", UserID: m.UserID}) {
				t.Fatal("bad attribution")
			}
			if p.provider == agent.OpenAI {
				if req.Host != "api.openai.com" || req.Header.Get("Authorization") != "Bearer "+key || payload.Safety != hash {
					t.Fatal("bad OpenAI request")
				}
			} else if req.Host != "api.anthropic.com" || req.Header.Get("x-api-key") != second || payload.Metadata.ID != hash {
				t.Fatal("bad Anthropic request")
			}
			return respond(v.response), nil
		}), job, []byte(v.key), "test", v.stream)
		cost, e := p.cost(u)
		if err != nil || e != nil || answer != "OK" || state != "settled" || cost != v.cost {
			t.Fatalf("%s: %v %+v %d", v.model, err, u, cost)
		}
	}
	for _, k := range []string{"sk-admin-abcdefgh1234567890abcdef", "sk-ant-admin01-abcdefgh1234567890abcdef", "anything", "sk-proj-abc\n"} {
		for _, p := range keyFormat {
			if p.MatchString(k) {
				t.Fatal("accepted invalid key")
			}
		}
	}
}

func TestRejectAmbiguousReplies(t *testing.T) {
	for _, body := range []string{
		reply + "{}",
		strings.Replace(reply, `"output_tokens":7`, `"output_tokens":0,"output_tokens":7`, 1),
		strings.Replace(reply, `"text":"OK"`, `"text":"OK","text":"replacement"`, 1),
	} {
		job := agent.Job{Route: agent.Route{Provider: agent.OpenAI}}
		text, _, state, err := call(t.Context(), transport(func(*http.Request) (*http.Response, error) {
			return respond(body), nil
		}), job, []byte(key), "help", false)
		if !errors.Is(err, ErrProvider) || state != "unknown" || text != "" {
			t.Fatalf("ambiguous response accepted or refunded: %s %v", state, err)
		}
	}
	_, _, state, err := call(t.Context(), transport(func(*http.Request) (*http.Response, error) {
		t.Fatal("unexpected provider dispatch")
		return nil, nil
	}), agent.Job{}, []byte(key), "help", false)
	if !errors.Is(err, ErrProvider) || state != "released" {
		t.Fatal("expected unknown provider to fail before dispatch")
	}
}

func TestInterruptedStreams(t *testing.T) {
	// Keep any confirmed final usage when the transport fails before the stop event.
	const start = `data: {"type":"message_start","message":{"usage":{"input_tokens":19,"output_tokens":1}}}
data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"partial"}}
`
	const end = `data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":4}}
`
	job := agent.Job{Route: agent.Route{Provider: agent.Anthropic}}
	reader := io.MultiReader(strings.NewReader(start+end), iotest.ErrReader(io.ErrUnexpectedEOF))
	result, err := decodeResponse(reader, false, true)
	if !errors.Is(err, io.ErrUnexpectedEOF) || result.Usage.Output == nil || *result.Usage.Output != 4 || result.text() != "" {
		t.Fatalf("lost usage or exposed a partial answer after read failure: %+v %v", result, err)
	}
	for _, tc := range []struct {
		event, state string
		output       int
	}{
		{start, "unknown", 0},
		{start + end, "settled", 4},
	} {
		text, usage, state, err := call(t.Context(), transport(func(*http.Request) (*http.Response, error) {
			return respond(tc.event), nil
		}), job, []byte(second), "help", true)
		if err == nil || text != "" || state != tc.state || usage.OutputTokens != tc.output {
			t.Fatalf("unexpected interrupted stream: %q %+v %s %v", text, usage, state, err)
		}
	}
}

func TestPostgres(t *testing.T) {
	dsn := os.Getenv("MODEL_TEST_DATABASE")
	if dsn == "" {
		t.Skip("set MODEL_TEST_DATABASE to an isolated PostgreSQL test database initialized with schema.sql")
	}
	ctx := t.Context()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	pool, err := pgxpool.New(ctx, dsn)
	must(err)
	defer pool.Close()
	store, err := New(pool, bytes.Repeat([]byte{42}, 32))
	must(err)
	setup := func(suffix string) Identity {
		w := fmt.Sprintf("test-%d-%s", time.Now().UnixNano(), suffix)
		origin := "https://" + w + ".test"
		must(store.transaction(ctx, w, func(tx pgx.Tx) error {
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
		}))
		return Identity{w, workspace.Binding{Origin: origin, LoginID: "admin"}}
	}
	admin := setup("a")
	other := setup("b")
	worker := admin
	worker.LoginID = "worker"
	if _, e := store.admin(ctx, worker, nil); !errors.Is(e, workspace.ErrDenied) {
		t.Fatalf("non-admin: %v", e)
	}
	testHTTP := func(id Identity, method, path, origin, body string, want int) {
		t.Helper()
		h := Service{Store: store, Authenticate: func(*http.Request) (Identity, error) { return id, nil }}
		req := httptest.NewRequest(method, id.Origin+Prefix+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", origin)
		out := httptest.NewRecorder()
		h.ServeHTTP(out, req)
		if out.Code != want || out.Header().Get("Cache-Control") != "no-store" || strings.Contains(out.Body.String(), "sk-") {
			t.Fatalf("unexpected or sensitive %s %s response, status %d", method, path, out.Code)
		}
		if path == "/available" && (strings.Contains(out.Body.String(), "allowance") || strings.Contains(out.Body.String(), "seats")) {
			t.Fatal("private admin data in model menu")
		}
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
	testHTTP(worker, "GET", "", "", "", 403)
	testHTTP(worker, "POST", "", worker.Origin, power, 403)
	testHTTP(admin, "POST", "", other.Origin, power, 403)
	testHTTP(admin, "POST", "", admin.Origin, `{"action":"power","enabled":true,"revision":0,"workspaceId":"other"}`, 400)
	testHTTP(admin, "POST", "", admin.Origin, `{"action":"key","revision":0,"provider":"anthropic","key":"sk-ant-admin01-orgadminexampleonly0000"}`, 400)
	testHTTP(admin, "POST", "", admin.Origin, power, 200)
	testHTTP(admin, "POST", "", admin.Origin, power, 409)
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
	testHTTP(admin, "GET", "", "", "", 200)
	testHTTP(worker, "GET", "/available", "", "", 200)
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
	raw, _ := json.Marshal(c)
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
	g, e := composition.New(os.DirFS("../../../web/design-system/workspace-ui-composer/references"), func(context.Context, workspace.Member, string) (bool, error) { return true, nil })
	must(e)
	reg, e := agent.NewRegistry(g)
	must(e)
	service := Service{Store: store, Registry: reg, Docs: help{}, Authenticate: func(r *http.Request) (Identity, error) { return worker, nil },
		Policy: func(ctx context.Context, a workspace.Access) (agent.Policy, error) {
			return agent.Policy{WorkspaceID: a.Member().WorkspaceID, Enabled: true, Entitled: map[agent.Skill]bool{agent.Docs: true}, Routes: map[string]agent.Route{model: {
				Enabled: true, AllowPrompt: true, SupportsDocs: true, Provider: p.provider, Revision: p.revision, Target: model}},
				Limits: agent.Limits{InputTokens: 2000, OutputTokens: 80, Concurrency: 10, Timeout: 10 * time.Second}}, nil
		}}
	post := func(id string) int {
		r := httptest.NewRequest("POST", worker.Origin+Prefix+"/explain", strings.NewReader(fmt.Sprintf(`{"requestId":"%s","model":"gpt-5.4-nano","skill":"/codename-docs","prompt":"help"}`, id)))
		r.Header.Set("Origin", worker.Origin)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		service.ServeHTTP(w, r)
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
	go func() { done <- post("first") }()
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
	close(release)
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
}
