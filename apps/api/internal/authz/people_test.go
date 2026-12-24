//go:build !nopeople

package authz

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"

	"codename/api/internal/people"
	"codename/api/internal/workspace"
)

func TestPeopleReadRechecksSpiceDB(t *testing.T) {
	var revoked atomic.Bool
	s := mock(t, func(w http.ResponseWriter, _ []check, raw string) {
		if revoked.Load() {
			raw = strings.ReplaceAll(raw, "HAS_PERMISSION", "NO_PERMISSION")
		}
		fmt.Fprint(w, raw)
	})
	lookup := func(context.Context, workspace.Binding) (workspace.Facts, error) {
		return facts("acme", "pat", employees), nil
	}
	scoped := s.Require(lookup, employees)
	reads := 0
	directory := func(_ context.Context, m workspace.Member, view string) ([]people.Entry, error) {
		reads++
		if m.WorkspaceID != "acme" || m.UserID != "pat" || view != "employees" {
			t.Fatal("wrong read scope")
		}
		if reads == 2 {
			revoked.Store(true)
		}
		return []people.Entry{{Member: m, Active: true, Name: "Pat"}}, nil
	}
	rows, err := people.Read(t.Context(), binding, scoped, "employees", directory)
	if err != nil || len(rows) != 1 || rows[0].Name != "Pat" {
		t.Fatal("authorized read failed", err)
	}
	for range 2 {
		rows, err = people.Read(t.Context(), binding, scoped, "employees", directory)
		if err != workspace.ErrDenied || rows != nil || reads != 2 {
			t.Fatal("revocation allowed delivery or another read")
		}
	}
}
