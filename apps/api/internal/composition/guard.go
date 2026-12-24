//go:build !noagent

// Package composition validates read-only UI proposals against the same
// versioned contract used by the browser. It has no publishing or HTTP side effects.
package composition

import (
	"context"
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"errors"
	"fmt"
	"io/fs"
	"strings"

	"codename/api/internal/workspace"

	"github.com/santhosh-tekuri/jsonschema/v6"
)

var (
	ErrInvalid = errors.New("invalid workspace module")
	ErrDenied  = errors.New("workspace module access denied")
	ErrData    = errors.New("invalid module data")
)

// Principal is resolved by the host from a verified session, never from a proposal.
type Principal = workspace.Member

// Permit checks current membership and effective permission in the given workspace.
type Permit func(context.Context, Principal, string) (bool, error)

type source struct {
	Kind        string            `json:"kind"`
	Permissions []string          `json:"permissions"`
	Fields      map[string]string `json:"fields,omitempty"`
	Format      string            `json:"format,omitempty"`
	Filter      string            `json:"filter,omitempty"`
}

type registry struct {
	SchemaVersion       int
	DesignSystemVersion string
	Sources             map[string]source
	Limits              struct{ Bytes, Rows int }
	Actions             []json.RawMessage
}

// A Guard can be reused across requests. Only trusted code loads contracts.
type Guard struct {
	catalog registry
	schema  *jsonschema.Schema
	permit  Permit
}

type offline struct{}

func (offline) Load(string) (any, error) {
	return nil, errors.New("external schema references are disabled")
}

// New loads the versioned references directory once at startup, with no network access.
func New(contracts fs.FS, permit Permit) (*Guard, error) {
	if contracts == nil || permit == nil {
		return nil, errors.New("module registry and access policy required")
	}
	g := &Guard{permit: permit}
	if err := load(contracts, "registry.json", &g.catalog); err != nil {
		return nil, err
	}
	r := g.catalog
	if r.SchemaVersion != 1 || r.DesignSystemVersion == "" || len(r.Actions) != 0 ||
		r.Limits.Bytes < 1 || r.Limits.Rows < 1 || len(r.Sources) == 0 {
		return nil, errors.New("unsupported module registry")
	}
	var schema any
	if err := load(contracts, "module.schema.json", &schema); err != nil {
		return nil, err
	}
	const name = "urn:codename:workspace-module"
	c := jsonschema.NewCompiler()
	c.UseLoader(offline{})
	if err := c.AddResource(name, schema); err != nil {
		return nil, err
	}
	var err error
	if g.schema, err = c.Compile(name); err != nil {
		return nil, fmt.Errorf("module schema: %w", err)
	}
	return g, nil
}

func load(contracts fs.FS, name string, out any) error {
	body, err := fs.ReadFile(contracts, name)
	if err != nil {
		return err
	}
	return json.Unmarshal(body, out)
}

type item struct {
	Field, Label, DataSource string
}

type section struct {
	Type, Title, DataSource string
	Children, Fields        []item
	// Metric grids specify "auto". Only data tables carry column objects.
	Columns    json.RawMessage
	Filterable bool
}

type proposal struct {
	SchemaVersion       int
	DesignSystemVersion string
	Module              struct {
		Name, Description   string
		RequiredPermissions []string
		Layout              struct {
			Type     string
			Sections []section
		}
	}
}

func label(s string) bool {
	return s != "" && s == strings.TrimSpace(s)
}

// Validate and project the same decoded value. A second interpretation of the
// supplied bytes could otherwise merge duplicate properties or change case.
func (g *Guard) plan(raw []byte) (json.RawMessage, []Query, []string, error) {
	var doc any
	if len(raw) > g.catalog.Limits.Bytes || jsonv2.Unmarshal(raw, &doc) != nil || g.schema.Validate(doc) != nil {
		return nil, nil, nil, ErrInvalid
	}
	normalized, err := json.Marshal(doc)
	if err != nil {
		return nil, nil, nil, ErrInvalid
	}
	var p proposal
	if json.Unmarshal(normalized, &p) != nil || p.SchemaVersion != g.catalog.SchemaVersion ||
		p.DesignSystemVersion != g.catalog.DesignSystemVersion {
		return nil, nil, nil, ErrInvalid
	}
	m := p.Module
	if len(m.Layout.Sections) == 0 || !label(m.Name) || (m.Description != "" && !label(m.Description)) ||
		(m.Layout.Type == "detail" && m.Layout.Sections[0].Type != "record-detail") {
		return nil, nil, nil, ErrInvalid
	}

	sections := make(map[string]bool)
	var reads []Query
	for _, s := range m.Layout.Sections {
		if sections[s.Type] || (s.Type != "metric-grid" && !label(s.Title)) {
			return nil, nil, nil, ErrInvalid
		}
		sections[s.Type] = true
		fields := s.Fields
		if s.Type == "data-table" && json.Unmarshal(s.Columns, &fields) != nil {
			return nil, nil, nil, ErrInvalid
		}
		if s.Type == "metric-grid" {
			fields = s.Children
		}
		ids, labels := make(map[string]bool), make(map[string]bool)
		q := Query{Source: s.DataSource, Limit: g.catalog.Limits.Rows}
		for _, f := range fields {
			key := f.Field
			if s.Type == "metric-grid" {
				key = f.DataSource
				reads = append(reads, Query{Source: key, Limit: 1})
			} else {
				q.Fields = append(q.Fields, key)
			}
			fold := strings.ToLower(f.Label)
			if !label(f.Label) || ids[key] || labels[fold] {
				return nil, nil, nil, ErrInvalid
			}
			ids[key], labels[fold] = true, true
		}
		if s.Filterable && !ids[g.catalog.Sources[s.DataSource].Filter] {
			return nil, nil, nil, ErrInvalid
		}
		switch s.Type {
		case "metric-grid":
			continue
		case "record-detail":
			q.Limit = 1
		case "activity-feed":
			q.Fields = []string{"title", "when", "actor"}
		}
		reads = append(reads, q)
	}

	// A document can describe requirements, but cannot supply or omit grants.
	required := make(map[string]bool)
	for _, q := range reads {
		src := g.catalog.Sources[q.Source]
		if len(src.Permissions) == 0 {
			return nil, nil, nil, ErrInvalid
		}
		for _, permission := range src.Permissions {
			required[permission] = true
		}
	}
	if len(required) == 0 || len(required) != len(m.RequiredPermissions) {
		return nil, nil, nil, ErrInvalid
	}
	for _, permission := range m.RequiredPermissions {
		if !required[permission] {
			return nil, nil, nil, ErrInvalid
		}
		delete(required, permission)
	}
	return normalized, reads, m.RequiredPermissions, nil
}
