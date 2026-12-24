//go:build !nopeople && noorgchart

package people

import (
	"context"
	"testing"

	"codename/api/internal/workspace"
)

func TestOrgChartOmitted(t *testing.T) {
	lookup := func(context.Context, workspace.Binding) (workspace.Facts, error) {
		t.Fatal("disabled view attempted a lookup")
		return workspace.Facts{}, nil
	}
	if rows, err := Read(t.Context(), binding, lookup, "org-chart", nil); rows != nil || err != workspace.ErrDenied {
		t.Fatal("disabled org chart accepted")
	}
}
