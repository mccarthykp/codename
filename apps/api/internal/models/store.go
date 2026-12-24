//go:build !noagent && !nomodels

// Package models implements workspace-owned inference settings and metering.
// Only a trusted host binds requests to workspaces and logins.
package models

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha256"
	"errors"
	"regexp"
	"slices"
	"strings"
	"time"

	"codename/api/internal/agent"
	"codename/api/internal/workspace"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Identity struct {
	WorkspaceID string
	workspace.Binding
}

type Store struct {
	db   *pgxpool.Pool
	keys cipher.AEAD
}

func New(db *pgxpool.Pool, encryptionKey []byte) (*Store, error) {
	if db == nil || len(encryptionKey) != 32 {
		return nil, errors.New("database and 32-byte encryption key required")
	}
	block, err := aes.NewCipher(encryptionKey)
	if err != nil {
		return nil, err
	}
	keys, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	return &Store{db, keys}, nil
}

var (
	ErrLimit    = errors.New("model allowance or concurrency limit reached")
	ErrConflict = errors.New("settings changed or request already processed")
	ErrProvider = errors.New("model response unavailable")
)

const maxMicroUSD int64 = 1_000_000_000_000

var keyFormat = map[string]*regexp.Regexp{
	"openai":    regexp.MustCompile(`^sk-proj-[A-Za-z0-9_-]{20,480}$`),
	"anthropic": regexp.MustCompile(`^sk-ant-api03-[A-Za-z0-9_-]{20,480}$`),
}

type Provider struct {
	Enabled bool                `json:"enabled"`
	Models  []string            `json:"models"`
	Roles   map[string][]string `json:"roles"`
}
type Seat struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Role      string `json:"role"`
	Title     string `json:"title"`
	Allowance *int64 `json:"allowanceMicroUsd"`
	TopUp     int64  `json:"topUpMicroUsd"`
	Paused    bool   `json:"paused"`
}
type Spend struct {
	User     string `json:"user"`
	Model    string `json:"model"`
	Requests int64  `json:"requests"`
	Tokens   int64  `json:"tokens"`
	Used     int64  `json:"usedNanoUsd"`
	Reserved int64  `json:"reservedNanoUsd"`
}
type Settings struct {
	CanManage    bool                `json:"canManage"`
	Revision     int64               `json:"revision"`
	Period       string              `json:"period"`
	Enabled      bool                `json:"enabled"`
	Default      int64               `json:"defaultMicroUsd"`
	Cap          int64               `json:"workspaceMicroUsd"`
	Efforts      []string            `json:"effortLevels"`
	Providers    map[string]Provider `json:"providers"`
	Seats        []Seat              `json:"seats"`
	Usage        []Spend             `json:"usage"`
	CanReadUsage bool                `json:"canReadUsage"`
}
type Change struct {
	Revision  int64
	Action    string
	Provider  string
	Key       string
	Config    *Provider
	Enabled   *bool
	Default   *int64
	Cap       *int64
	Efforts   []string
	User      string
	Allowance *int64
	TopUp     *int64
	Paused    *bool
	Period    string
}

type account struct {
	workspace.Access
	role    string
	enabled bool
	paused  bool
	period  time.Time
}

func (s *Store) transaction(ctx context.Context, tenant string, fn func(pgx.Tx) error) error {
	if tenant == "" {
		return workspace.ErrDenied
	}
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT set_config('app.workspace',$1,true)", tenant); err != nil {
			return err
		}
		return fn(tx)
	})
}

// Serialize short mutations at the workspace row. Never hold locks during I/O
// with a provider. Lock membership and login until the operation commits.
func (s *Store) verified(ctx context.Context, id Identity, write bool, fn func(pgx.Tx, account) error) error {
	return s.transaction(ctx, id.WorkspaceID, func(tx pgx.Tx) error {
		var a account
		access, err := workspace.Resolve(ctx, id.Binding, func(ctx context.Context, b workspace.Binding) (workspace.Facts, error) {
			lock := " FOR SHARE"
			if write {
				lock = " FOR UPDATE"
			}
			var f workspace.Facts
			f.LoginID = b.LoginID
			token := sha256.Sum256([]byte(b.LoginID))
			err := tx.QueryRow(ctx, `SELECT origin,workspace_id,enabled FROM ai_workspaces WHERE workspace_id=$1`+lock, id.WorkspaceID).Scan(&f.RegisteredOrigin, &f.WorkspaceID, &a.enabled)
			if errors.Is(err, pgx.ErrNoRows) {
				return f, workspace.ErrDenied
			}
			if err != nil {
				return f, err
			}
			err = tx.QueryRow(ctx, `SELECT m.workspace_id,m.user_id,m.is_enabled,m.permanent_admin,m.grants,m.role_id,m.paused,
     l.workspace_id,l.user_id,l.expires_at,date_trunc('month',clock_timestamp() AT TIME ZONE 'UTC')::date
     FROM ai_sessions l JOIN ai_members m USING(workspace_id,user_id)
     WHERE l.workspace_id=$1 AND l.login_hash=$2 AND l.expires_at>clock_timestamp() FOR SHARE OF m,l`, id.WorkspaceID, token[:]).
				Scan(&f.Membership.WorkspaceID, &f.Membership.UserID, &f.Active, &f.PermanentAdmin, &f.Grants, &a.role, &a.paused,
					&f.SignedIn.WorkspaceID, &f.SignedIn.UserID, &f.ExpiresAt, &a.period)
			if errors.Is(err, pgx.ErrNoRows) {
				return f, workspace.ErrDenied
			}
			return f, err
		})
		if err != nil {
			return err
		}
		a.Access = access
		return fn(tx, a)
	})
}

func settings(ctx context.Context, tx pgx.Tx, a account) (Settings, error) {
	w := a.Member().WorkspaceID
	c := Settings{CanManage: agent.CanAdminister(a.Access, agent.ManageModels), Period: a.period.Format("2006-01"), Providers: map[string]Provider{}, Seats: []Seat{}, Usage: []Spend{}, CanReadUsage: agent.CanAdminister(a.Access, agent.ReadUsage)}
	err := tx.QueryRow(ctx, `SELECT revision,enabled,default_micro_usd,cap_micro_usd,efforts FROM ai_workspaces WHERE workspace_id=$1`, w).
		Scan(&c.Revision, &c.Enabled, &c.Default, &c.Cap, &c.Efforts)
	if err != nil {
		return c, err
	}
	rows, err := tx.Query(ctx, `SELECT provider,enabled,models,roles FROM ai_providers WHERE workspace_id=$1`, w)
	if err != nil {
		return c, err
	}
	var p Provider
	var name string
	if _, err = pgx.ForEachRow(rows, []any{&name, &p.Enabled, &p.Models, &p.Roles}, func() error {
		c.Providers[name] = p
		p = Provider{}
		return nil
	}); err != nil {
		return c, err
	}
	return c, nil
}

func (s *Store) admin(ctx context.Context, id Identity, change *Change) (Settings, error) {
	var result Settings
	err := s.verified(ctx, id, change != nil, func(tx pgx.Tx, a account) error {
		if !agent.CanAdminister(a.Access, agent.ManageModels) && (change != nil || !agent.CanAdminister(a.Access, agent.ReadUsage)) {
			return workspace.ErrDenied
		}
		w := a.Member().WorkspaceID
		if change != nil {
			var revision int64
			err := tx.QueryRow(ctx, `UPDATE ai_workspaces SET revision=revision+1 WHERE workspace_id=$1 AND revision=$2 RETURNING revision`, w, change.Revision).Scan(&revision)
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrConflict
			}
			if err != nil {
				return err
			}
			if err = s.change(ctx, tx, w, a.period, *change); err != nil {
				return err
			}
		}
		c, err := settings(ctx, tx, a)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT user_id,display_name,role_id,role_name,allowance_micro_usd,
  CASE WHEN top_up_period=$2 THEN top_up_micro_usd ELSE 0 END,paused FROM ai_members
  WHERE workspace_id=$1 AND is_enabled ORDER BY display_name,user_id`, w, a.period)
		if err != nil {
			return err
		}
		var v Seat
		if _, err = pgx.ForEachRow(rows, []any{&v.ID, &v.Name, &v.Role, &v.Title, &v.Allowance, &v.TopUp, &v.Paused}, func() error {
			c.Seats = append(c.Seats, v)
			return nil
		}); err != nil {
			return err
		}
		if c.CanReadUsage {
			rows, err = tx.Query(ctx, `SELECT user_id,model,count(*) FILTER (WHERE outcome='settled'),
    sum(input_tokens+output_tokens)::bigint,sum(used_nano_usd)::bigint,sum(reserved_nano_usd)::bigint
    FROM ai_ledger WHERE workspace_id=$1 AND period=$2 AND outcome!='released' GROUP BY user_id,model ORDER BY user_id,model`, w, a.period)
			if err != nil {
				return err
			}
			var u Spend
			if _, err = pgx.ForEachRow(rows, []any{&u.User, &u.Model, &u.Requests, &u.Tokens, &u.Used, &u.Reserved}, func() error {
				c.Usage = append(c.Usage, u)
				return nil
			}); err != nil {
				return err
			}
		}
		result = c
		return nil
	})
	return result, err
}

func validAmount(n *int64) bool { return n != nil && *n >= 0 && *n <= maxMicroUSD }
func unique(values []string, valid func(string) bool) bool {
	seen := map[string]bool{}
	for _, v := range values {
		if seen[v] || !valid(v) {
			return false
		}
		seen[v] = true
	}
	return true
}
func (s *Store) change(ctx context.Context, tx pgx.Tx, w string, period time.Time, c Change) error {
	var err error
	pattern := keyFormat[c.Provider]
	switch c.Action {
	case "power":
		if c.Enabled == nil {
			return agent.ErrRequest
		}
		_, err = tx.Exec(ctx, "UPDATE ai_workspaces SET enabled=$2 WHERE workspace_id=$1", w, *c.Enabled)
	case "budget":
		if !validAmount(c.Default) || !validAmount(c.Cap) {
			return agent.ErrRequest
		}
		_, err = tx.Exec(ctx, "UPDATE ai_workspaces SET default_micro_usd=$2,cap_micro_usd=$3 WHERE workspace_id=$1", w, *c.Default, *c.Cap)
	case "efforts":
		if len(c.Efforts) == 0 || !unique(c.Efforts, func(e string) bool { return e == "low" || e == "medium" || e == "high" }) {
			return agent.ErrRequest
		}
		_, err = tx.Exec(ctx, "UPDATE ai_workspaces SET efforts=$2 WHERE workspace_id=$1", w, c.Efforts)
	case "seat":
		if c.User == "" || (c.Allowance != nil && !validAmount(c.Allowance)) || !validAmount(c.TopUp) || c.Paused == nil {
			return agent.ErrRequest
		}
		if c.Period != period.Format("2006-01") {
			return ErrConflict
		}
		tag, e := tx.Exec(ctx, `UPDATE ai_members SET allowance_micro_usd=$3,top_up_micro_usd=$4,paused=$5,top_up_period=$6
    WHERE workspace_id=$1 AND user_id=$2 AND is_enabled`, w, c.User, c.Allowance, *c.TopUp, *c.Paused, period)
		if e == nil && tag.RowsAffected() != 1 {
			return agent.ErrRequest
		}
		return e
	case "key":
		if pattern == nil || !pattern.MatchString(c.Key) {
			return agent.ErrRequest
		}
		sealed := s.keys.Seal(nil, nil, []byte(c.Key), []byte(w+"\x00"+c.Provider))
		first := map[string]string{"openai": "gpt-5.4-nano", "anthropic": "claude-haiku-4-5"}
		_, err = tx.Exec(ctx, `INSERT INTO ai_providers(workspace_id,provider,ciphertext,enabled,models)
   VALUES($1,$2,$3,true,ARRAY[$4]::text[]) ON CONFLICT(workspace_id,provider) DO UPDATE SET ciphertext=excluded.ciphertext`, w, c.Provider, sealed, first[c.Provider])
	case "remove":
		if pattern == nil {
			return agent.ErrRequest
		}
		_, err = tx.Exec(ctx, "DELETE FROM ai_providers WHERE workspace_id=$1 AND provider=$2", w, c.Provider)
	case "configure":
		p := c.Config
		valid := func(model string) bool { return string(catalog[model].provider) == c.Provider }
		if p == nil || pattern == nil || p.Models == nil || !unique(p.Models, valid) || p.Roles == nil {
			return agent.ErrRequest
		}
		for model, roles := range p.Roles {
			if !valid(model) || roles == nil || !unique(roles, func(role string) bool { return len(role) > 0 && len(role) <= 128 && !strings.HasPrefix(role, "sk-") }) {
				return agent.ErrRequest
			}
		}
		tag, e := tx.Exec(ctx, `UPDATE ai_providers SET enabled=$3,models=$4,roles=$5 WHERE workspace_id=$1 AND provider=$2`, w, c.Provider, p.Enabled, p.Models, p.Roles)
		if e == nil && tag.RowsAffected() != 1 {
			return agent.ErrRequest
		}
		return e
	default:
		return agent.ErrRequest
	}
	return err
}

func (p Provider) permits(model, role string) bool {
	roles, restricted := p.Roles[model]
	return p.Enabled && slices.Contains(p.Models, model) && (!restricted || slices.Contains(roles, role))
}
