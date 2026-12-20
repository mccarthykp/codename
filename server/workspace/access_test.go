package workspace

import (
	"context"
	"errors"
	"testing"
	"time"
)

var binding = Binding{Origin: "https://a.example.test", LoginID: "session-a"}

func current() Facts {
	member := Member{WorkspaceID: "a", UserID: "pat"}
	return Facts{
		RegisteredOrigin: binding.Origin, WorkspaceID: "a",
		SignedIn: member, LoginID: binding.LoginID, ExpiresAt: time.Now().Add(time.Minute),
		Membership: member, Active: true, Grants: []string{"suppliers.read"},
	}
}

func TestResolve(t *testing.T) {
	f := current()
	lookup := func(_ context.Context, b Binding) (Facts, error) {
		if b != binding {
			t.Fatal("lookup changed session")
		}
		return f, nil
	}
	original, err := Resolve(t.Context(), binding, lookup)
	if err != nil || original.Member() != f.Membership || original.PermanentAdmin() || !original.Has("suppliers.read") || original.Has("admin") {
		t.Fatal("bad initial authorization", err)
	}
	f.Grants[0] = "admin"
	next, err := Resolve(t.Context(), binding, lookup)
	if err != nil || !next.SameSession(original) || next.Has("suppliers.read") || !original.Has("suppliers.read") || next.PermanentAdmin() {
		t.Fatal("grants leaked across calls or elevated admin", err)
	}
	f.Membership.UserID = "jin"
	f.SignedIn = f.Membership
	user, err := Resolve(t.Context(), binding, lookup)
	if err != nil || user.SameSession(original) || (Access{}).SameSession(Access{}) {
		t.Fatal("account change allowed")
	}
}

func TestExpiredSnapshotCannotBeReused(t *testing.T) {
	f := current()
	f.PermanentAdmin = true
	a, err := Resolve(t.Context(), binding, func(context.Context, Binding) (Facts, error) { return f, nil })
	if err != nil || !a.Active() || !a.PermanentAdmin() {
		t.Fatal(err)
	}
	previous := a
	previous.expiresAt = time.Unix(1, 0)
	if previous.Active() || previous.PermanentAdmin() || previous.Has("suppliers.read") || a.SameSession(previous) {
		t.Fatal("expired snapshot retained access")
	}
}

func TestDenyMismatches(t *testing.T) {
	for name, mutate := range map[string]func(*Facts){
		"origin":         func(f *Facts) { f.RegisteredOrigin = "https://b.example.test" },
		"tenant":         func(f *Facts) { f.WorkspaceID = "b" },
		"login":          func(f *Facts) { f.LoginID = "new" },
		"expired":        func(f *Facts) { f.ExpiresAt = time.Now().Add(-time.Second) },
		"session tenant": func(f *Facts) { f.SignedIn.WorkspaceID = "b" },
		"member user":    func(f *Facts) { f.Membership.UserID = "jen" },
		"disabled":       func(f *Facts) { f.Active = false; f.PermanentAdmin = true },
		"empty tenant":   func(f *Facts) { f.Membership.WorkspaceID = ""; f.SignedIn = f.Membership; f.WorkspaceID = "" },
		"empty user":     func(f *Facts) { f.Membership.UserID = " "; f.SignedIn = f.Membership },
	} {
		t.Run(name, func(t *testing.T) {
			f := current()
			mutate(&f)
			a, err := Resolve(t.Context(), binding, func(context.Context, Binding) (Facts, error) { return f, nil })
			if !errors.Is(err, ErrDenied) || a.Member() != (Member{}) || a.Has("suppliers.read") || a.PermanentAdmin() {
				t.Fatal("expected denial")
			}
		})
	}
}

func TestLookupFailure(t *testing.T) {
	offline := errors.New("directory offline")
	for _, b := range []Binding{{}, {Origin: binding.Origin}, {"http://a.example.test", "id"}, {"https://a.example.test/", "id"}, {"https://a.example.test?host=a", "id"}, {"https://actor@a.example.test", "id"}, {":", "id"}} {
		if _, err := Resolve(t.Context(), b, func(context.Context, Binding) (Facts, error) { t.Fatal("invalid lookup"); return Facts{}, nil }); err != ErrDenied {
			t.Fatal(err)
		}
	}
	if _, err := Resolve(t.Context(), binding, nil); err != ErrDenied {
		t.Fatal(err)
	}
	if _, err := Resolve(t.Context(), binding, func(context.Context, Binding) (Facts, error) { return current(), offline }); err != offline {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	for range 2 {
		if _, err := Resolve(ctx, binding, func(context.Context, Binding) (Facts, error) { cancel(); return current(), nil }); err != context.Canceled {
			t.Fatal(err)
		}
	}
}
