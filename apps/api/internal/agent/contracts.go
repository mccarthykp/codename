//go:build !noagent

package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"time"

	"codename/api/internal/composition"
	"codename/api/internal/workspace"
)

// Service is the host-facing contract. Bind a request ID to the member and
// normalized operation before charging. Neither operation is mounted yet.
type Service interface {
	ProposeModule(context.Context, workspace.Binding, Request) (*composition.Preview, error)
	Explain(context.Context, workspace.Binding, Request) (string, error)
}

// Job stays inside the gateway. Resolve the target using both WorkspaceID
// and Target, enforce a deadline, and never serialize it into a model request.
type Job struct {
	RequestID string           `json:"-"`
	Member    workspace.Member `json:"-"`
	Route     Route            `json:"-"`
	Limits    Limits           `json:"-"`
}

// Input is the complete v1 model payload. Skill and version select a pinned
// instruction bundle. The composer receives only the scoped source dictionary.
// No history, attachment, record, tenant identifier or credential is appended.
type Input struct {
	Skill   Skill           `json:"skill"`
	Version int             `json:"version"`
	Prompt  string          `json:"prompt"`
	Sources json.RawMessage `json:"sources,omitempty"`
}

func (p Approval) Inputs() (Job, Input, error) {
	if p.registry == nil || !p.access.Active() {
		return Job{}, Input{}, ErrDenied
	}
	input := Input{Skill: p.request.Skill, Version: 1, Prompt: p.request.Prompt}
	if input.Skill == Compose {
		input.Sources = bytes.Clone(p.registry.sources)
	}
	return Job{RequestID: p.request.RequestID, Member: p.access.Member(), Route: p.route, Limits: p.limits}, input, nil
}

type Usage struct{ InputTokens, CachedTokens, OutputTokens int }

// Settle once even on cancellation, with actual usage when known.
// No fees or token counts come from the browser.
type Reservation interface {
	Settle(context.Context, Usage) error
}

// Meter reserves tenant and global concurrency and spend atomically. A failed
// reservation means zero model calls.
type Meter interface {
	Reserve(context.Context, Job) (Reservation, error)
}

// A host retrieves product help under the current viewer's policy.
type Article struct{ Title, Text string }
type Documentation interface {
	Retrieve(context.Context, workspace.Access, string) ([]Article, error)
}

// Separate output types keep documentation answers out of module validation.
// Do not give providers credentials for any business operations.
type Gateway interface {
	Propose(context.Context, Job, Input) (json.RawMessage, Usage, error)
	Explain(context.Context, Job, Input, []Article) (string, Usage, error)
}

// Event contains a server-generated trace ID and outcome. Keep client keys,
// raw errors, requests and inference payloads out of logs.
type Event struct {
	TraceID  string
	Member   workspace.Member
	Skill    Skill
	Version  int
	Provider Provider
	Revision string
	Duration time.Duration
	Usage    Usage
	Outcome  string
}
type Audit interface {
	Record(context.Context, Event) error
}

// Refresh re-resolves the same authenticated request and current policy.
// The Read implementation must also enforce workspace, row and field scope
// inside one consistent read transaction, before computing any aggregates.
type Refresh func(context.Context) (workspace.Access, Policy, error)

// ValidateDraft is the read-only boundary for untrusted model output. Recheck
// after inference, before each tool call and before releasing the projection.
// The executable host, inference adapters and data readers are separate work.
func (p Approval) ValidateDraft(ctx context.Context, proposal []byte, refresh Refresh, read composition.Read) (*composition.Preview, error) {
	if p.request.Skill != Compose || refresh == nil || read == nil {
		return nil, ErrDenied
	}
	check := func() error {
		if err := ctx.Err(); err != nil {
			return err
		}
		current, policy, err := refresh(ctx)
		if err != nil {
			return err
		}
		return p.Recheck(ctx, current, policy)
	}
	if err := check(); err != nil {
		return nil, err
	}
	preview, err := p.registry.report.Preview(ctx, p.access.Member(), proposal, func(ctx context.Context, who workspace.Member, query composition.Query) ([]composition.Row, error) {
		if err := check(); err != nil {
			return nil, err
		}
		return read(ctx, who, query)
	})
	if err != nil {
		return nil, err
	}
	if err := check(); err != nil {
		return nil, err
	}
	return preview, nil
}
