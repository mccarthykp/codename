//go:build !noagent && !nomodels

package models

import (
	"context"
	"errors"
	"time"

	"codename/api/internal/agent"
	"codename/api/internal/workspace"

	"github.com/jackc/pgx/v5"
)

// Standard, short-context text inference only. Units are nano-USD per token.
// Keep old rate cards for reconciliation when introducing a new version.
const priceVersion = "standard-text-v1"

type price struct {
	provider              agent.Provider
	revision              string
	input, cached, output int64
}

var catalog = map[string]price{
	"gpt-5.4":           {agent.OpenAI, "gpt-5.4-2026-03-05", 2500, 250, 15000},
	"gpt-5.4-mini":      {agent.OpenAI, "gpt-5.4-mini-2026-03-17", 750, 75, 4500},
	"gpt-5.4-nano":      {agent.OpenAI, "gpt-5.4-nano-2026-03-17", 200, 20, 1250},
	"claude-opus-4-6":   {agent.Anthropic, "claude-opus-4-6", 5000, 500, 25000},
	"claude-sonnet-4-6": {agent.Anthropic, "claude-sonnet-4-6", 3000, 300, 15000},
	"claude-haiku-4-5":  {agent.Anthropic, "claude-haiku-4-5-20251001", 1000, 100, 5000},
}

// Input includes cache hits. No cache writes, long context, images, tools,
// priority tiers or unpriced models are allowed through this adapter.
func (p price) cost(u agent.Usage) (int64, error) {
	if u.InputTokens < 0 || u.InputTokens > 2_000_000 || u.CachedTokens < 0 || u.CachedTokens > u.InputTokens || u.OutputTokens < 0 || u.OutputTokens > 2_000_000 {
		return 0, ErrProvider
	}
	return int64(u.InputTokens-u.CachedTokens)*p.input + int64(u.CachedTokens)*p.cached + int64(u.OutputTokens)*p.output, nil
}

type ticket struct {
	member         workspace.Member
	request, model string
	max            int64
}

func (s *Store) reserve(ctx context.Context, tx pgx.Tx, a account, c Settings, job agent.Job) (ticket, []byte, error) {
	m := a.Member()
	t := ticket{member: m, request: job.RequestID, model: job.Route.Target}
	p, ok := catalog[t.model]
	limits := job.Limits
	if !ok || p.provider != job.Route.Provider || p.revision != job.Route.Revision || !c.Enabled || a.paused ||
		!a.Has(agent.UseWorkspace) || m != job.Member || !c.Providers[string(p.provider)].permits(t.model, a.role) ||
		limits.InputTokens < 1 || limits.InputTokens > 100_000 || limits.OutputTokens < 1 || limits.OutputTokens > 32_000 || limits.Concurrency < 1 {
		return t, nil, workspace.ErrDenied
	}
	t.max, _ = p.cost(agent.Usage{InputTokens: limits.InputTokens, OutputTokens: limits.OutputTokens})
	var userCap, total, individual int64
	var inFlight int
	var sealed []byte
	err := tx.QueryRow(ctx, `SELECT COALESCE(m.allowance_micro_usd,w.default_micro_usd)+
    CASE WHEN m.top_up_period=$3 THEN m.top_up_micro_usd ELSE 0 END,p.ciphertext
    FROM ai_members m JOIN ai_workspaces w USING(workspace_id) JOIN ai_providers p USING(workspace_id)
    WHERE m.workspace_id=$1 AND user_id=$2 AND provider=$4 AND is_enabled AND NOT paused`,
		m.WorkspaceID, m.UserID, a.period, string(p.provider)).Scan(&userCap, &sealed)
	if err != nil {
		return t, nil, err
	}
	err = tx.QueryRow(ctx, `SELECT
    COALESCE(max(used_nano_usd+reserved_nano_usd) FILTER(WHERE actor=''),0),
    COALESCE(max(used_nano_usd+reserved_nano_usd) FILTER(WHERE actor=$2),0)
    FROM ai_monthly WHERE workspace_id=$1 AND period=$3 AND actor IN ('',$2)`, m.WorkspaceID, m.UserID, a.period).Scan(&total, &individual)
	if err != nil {
		return t, nil, err
	}
	err = tx.QueryRow(ctx, `SELECT count(*) FROM ai_ledger WHERE workspace_id=$1 AND outcome='reserved'`, m.WorkspaceID).Scan(&inFlight)
	if err != nil {
		return t, nil, err
	}
	if userCap > 2*maxMicroUSD || c.Cap > maxMicroUSD || userCap < 0 || c.Cap < 0 || total > c.Cap*1000-t.max || individual > userCap*1000-t.max || inFlight >= limits.Concurrency {
		return t, nil, ErrLimit
	}
	key, err := s.keys.Open(nil, nil, sealed, []byte(m.WorkspaceID+"\x00"+string(p.provider)))
	if err != nil {
		return t, nil, ErrProvider
	}
	tag, err := tx.Exec(ctx, `INSERT INTO ai_ledger(workspace_id,user_id,request_id,period,provider,model,price_version,skill,reserved_nano_usd)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
		m.WorkspaceID, m.UserID, t.request, a.period, string(p.provider), t.model, priceVersion, string(agent.Docs), t.max)
	if err != nil || tag.RowsAffected() != 1 {
		clear(key)
		if err == nil {
			err = ErrConflict
		}
		return t, nil, err
	}
	return t, key, nil
}

// A lost response is not evidence of a free call. Keep the hold for
// reconciliation but free concurrency. All known outcomes release the hold.
func (s *Store) finish(ctx context.Context, t ticket, u agent.Usage, outcome string) error {
	cost, err := catalog[t.model].cost(u)
	if err != nil {
		outcome = "unknown"
		u = agent.Usage{}
		cost = 0
	}
	return s.transaction(ctx, t.member.WorkspaceID, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE ai_ledger SET outcome=$4,finished_at=clock_timestamp(),
   reserved_nano_usd=CASE WHEN $4='unknown' THEN reserved_nano_usd ELSE 0 END,
   used_nano_usd=$5,input_tokens=$6,cached_tokens=$7,output_tokens=$8
   WHERE workspace_id=$1 AND user_id=$2 AND request_id=$3 AND outcome='reserved'`,
			t.member.WorkspaceID, t.member.UserID, t.request, outcome, cost, u.InputTokens, u.CachedTokens, u.OutputTokens)
		if err == nil && tag.RowsAffected() != 1 {
			return ErrConflict
		}
		return err
	})
}

// Reconcile is a trusted operations hook, never an HTTP route. A nil usage
// releases only a confirmed unbilled attempt. Never refund by age alone.
func (s *Store) Reconcile(ctx context.Context, m workspace.Member, request string, usage *agent.Usage) error {
	return s.transaction(ctx, m.WorkspaceID, func(tx pgx.Tx) error {
		var model, version string
		err := tx.QueryRow(ctx, `SELECT model,price_version FROM ai_ledger WHERE workspace_id=$1 AND user_id=$2 AND request_id=$3
   AND (outcome='unknown' OR (outcome='reserved' AND started_at<clock_timestamp()-interval '15 minutes')) FOR UPDATE`,
			m.WorkspaceID, m.UserID, request).Scan(&model, &version)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrConflict
		}
		if err != nil {
			return err
		}
		p, ok := catalog[model]
		if !ok || version != priceVersion {
			return ErrProvider
		}
		var u agent.Usage
		state := "released"
		if usage != nil {
			u = *usage
			state = "settled"
		}
		cost, err := p.cost(u)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE ai_ledger SET outcome=$4,finished_at=clock_timestamp(),reserved_nano_usd=0,
   used_nano_usd=$5,input_tokens=$6,cached_tokens=$7,output_tokens=$8
   WHERE workspace_id=$1 AND user_id=$2 AND request_id=$3`, m.WorkspaceID, m.UserID, request, state, cost, u.InputTokens, u.CachedTokens, u.OutputTokens)
		return err
	})
}

func (s *Store) settle(ctx context.Context, t ticket, u agent.Usage, outcome string) error {
	cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	return s.finish(cleanup, t, u, outcome)
}
