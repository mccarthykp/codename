// Package workspace defines the identity boundary shared by server features.
// The host provides the directory and validates the session cookie and request
// origin before lookup. No client request body carries an actor or permissions.
package workspace

import (
	"context"
	"errors"
	"net/url"
	"slices"
	"strings"
	"time"
)

var ErrDenied = errors.New("workspace access denied")

// Member is the smallest safe key for per-user data. User IDs can repeat.
type Member struct{ WorkspaceID, UserID string }

// Binding identifies an already authenticated request. Origin is the canonical
// workspace origin from the trusted host, LoginID a server-side session handle.
type Binding struct {
	Origin, LoginID string
}

// Facts joins three independent records. Lookup must use the host registry,
// verify the login is still valid, and resolve current role and personal grants,
// including delegation expiry. A lookup error must never use cached grants.
type Facts struct {
	RegisteredOrigin, WorkspaceID string
	LoginID                       string
	SignedIn                      Member
	ExpiresAt                     time.Time
	Membership                    Member
	Active, PermanentAdmin        bool
	Grants                        []string
}

type Lookup func(context.Context, Binding) (Facts, error)

// Access is a single authorization snapshot. Resolve again after any external
// call and at each protected operation. Its zero value authorizes nothing.
type Access struct {
	binding   Binding
	member    Member
	admin     bool
	grants    []string
	expiresAt time.Time
}

func (a Access) Member() Member { return a.member }

// Active bounds even a previously successful lookup. The directory should
// cap validity at the next grant expiry as well as the session deadline.
func (a Access) Active() bool         { return time.Now().Before(a.expiresAt) }
func (a Access) PermanentAdmin() bool { return a.admin && a.Active() }
func (a Access) Has(grant string) bool {
	return grant != "" && a.Active() && slices.Contains(a.grants, grant)
}

// SameSession does not imply equal permissions. Check the newer Access.
func (a Access) SameSession(b Access) bool {
	return a.Active() && b.Active() && a.member == b.member && a.binding == b.binding
}

// ValidOrigin checks canonical HTTPS origin syntax. The trusted host must
// separately match it to a registered workspace and a verified session.
func ValidOrigin(origin string) bool {
	u, err := url.Parse(origin)
	return err == nil && u.Scheme == "https" && u.Hostname() != "" && origin == "https://"+u.Host
}

func Resolve(ctx context.Context, b Binding, lookup Lookup) (Access, error) {
	if err := ctx.Err(); err != nil {
		return Access{}, err
	}
	if lookup == nil || !validID(b.LoginID) || !ValidOrigin(b.Origin) {
		return Access{}, ErrDenied
	}
	facts, err := lookup(ctx, b)
	if err != nil {
		return Access{}, err
	}
	if err := ctx.Err(); err != nil {
		return Access{}, err
	}
	m := facts.Membership
	if !facts.Active || !validID(m.WorkspaceID) || !validID(m.UserID) ||
		facts.WorkspaceID != m.WorkspaceID || facts.RegisteredOrigin != b.Origin ||
		facts.LoginID != b.LoginID || facts.SignedIn != m || !time.Now().Before(facts.ExpiresAt) {
		return Access{}, ErrDenied
	}
	return Access{
		binding: b, member: m, admin: facts.PermanentAdmin,
		grants: slices.Clone(facts.Grants), expiresAt: facts.ExpiresAt,
	}, nil
}

func validID(id string) bool {
	return id != "" && id == strings.TrimSpace(id) && !strings.ContainsAny(id, "\x00\r\n")
}
