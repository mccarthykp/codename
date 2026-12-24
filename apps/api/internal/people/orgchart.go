//go:build !nopeople && !noorgchart

package people

func orgChartProjection(view string) (projection, bool) {
	if view != "org-chart" {
		return nil, false
	}
	return func(entry Entry, row *Row) bool {
		row.Role = entry.Role
		return true
	}, true
}
