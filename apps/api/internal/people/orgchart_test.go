//go:build !nopeople && !noorgchart

package people

import "testing"

func TestOrgChartProjection(t *testing.T) {
	checkViews(t, map[string][]Row{"org-chart": {{ID: "employee", Name: "Sam", Role: "Operations"}}})
}
