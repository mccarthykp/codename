//go:build !noagent

package composition

import (
	"context"
	"encoding/json"
	"math"
	"slices"
	"time"
	"unicode/utf8"
)

// Query names a registered source. The host uses a fixed adapter per source,
// scopes the record and every row to the principal, and enforces field rights.
// No proposal supplies a workspace, a URL, a record selector or a query string.
type Query struct {
	Source string
	Fields []string
	Limit  int
}

type Row map[string]any
type Read func(context.Context, Principal, Query) ([]Row, error)

type Preview struct {
	Specification json.RawMessage `json:"specification"`
	Snapshot      map[string]any  `json:"snapshot"`
}

// Preview rechecks the complete set of grants on every call before making any
// data reads. Nothing is returned on partial success.
func (g *Guard) Preview(ctx context.Context, who Principal, proposal []byte, read Read) (*Preview, error) {
	if !label(who.WorkspaceID) || !label(who.UserID) || read == nil {
		return nil, ErrDenied
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	spec, reads, permissions, err := g.plan(proposal)
	if err != nil {
		return nil, err
	}
	for _, grant := range permissions {
		ok, err := g.permit(ctx, who, grant)
		if err != nil {
			return nil, err
		}
		if !ok {
			return nil, ErrDenied
		}
	}
	result := &Preview{Specification: spec, Snapshot: make(map[string]any, len(reads))}
	for _, q := range reads {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		request := q
		request.Fields = slices.Clone(q.Fields)
		rows, err := read(ctx, who, request)
		if err != nil {
			return nil, err
		}
		data, err := project(g.catalog.Sources[q.Source], q, rows)
		if err != nil {
			return nil, err
		}
		result.Snapshot[q.Source] = data
	}
	return result, nil
}

func project(src source, q Query, rows []Row) (Row, error) {
	if len(rows) > q.Limit {
		return nil, ErrData
	}
	if src.Kind == "metric" {
		var value any
		if len(rows) > 0 {
			value = rows[0]["value"]
		}
		if !valid(src.Format, value) {
			return nil, ErrData
		}
		return Row{"kind": "metric", "value": value}, nil
	}
	items := make([]Row, 0, len(rows))
	seen := make(map[string]bool)
	for _, row := range rows {
		id, ok := row["id"].(string)
		if !ok || !label(id) || len(id) > 128 || !utf8.ValidString(id) || seen[id] {
			return nil, ErrData
		}
		seen[id] = true
		item := Row{"id": id}
		for _, key := range q.Fields {
			value := row[key]
			format, known := src.Fields[key]
			if !known || !valid(format, value) || (src.Kind == "activity" && value == nil) {
				return nil, ErrData
			}
			item[key] = value
		}
		items = append(items, item)
	}
	switch src.Kind {
	case "table":
		return Row{"kind": "table", "rows": items}, nil
	case "activity":
		return Row{"kind": "activity", "events": items}, nil
	case "record":
		var record Row
		if len(items) > 0 {
			record = items[0]
		}
		return Row{"kind": "record", "record": record}, nil
	}
	return nil, ErrData
}

// Null represents an unavailable value. The UI renders it as a dash.
// Currency values are integral cents. Ratios use 0..1, never a percent string.
func valid(format string, value any) bool {
	if value == nil {
		return true
	}
	var n float64
	switch v := value.(type) {
	case string:
		if !utf8.ValidString(v) || len(v) > 1024 {
			return false
		}
		if format == "datetime" {
			_, err := time.Parse(time.RFC3339, v)
			return err == nil
		}
		return format == "identifier" || format == "text" || format == "status"
	case float64:
		n = v
	case int64:
		n = float64(v)
	case int:
		n = float64(v)
	default:
		return false
	}
	const maxSafeInteger = 1<<53 - 1
	switch format {
	case "currency":
		return math.Abs(n) <= maxSafeInteger && math.Trunc(n) == n
	case "days", "quantity":
		return n >= 0 && n <= maxSafeInteger
	case "percentage":
		return n >= 0 && n <= 1
	}
	return false
}
