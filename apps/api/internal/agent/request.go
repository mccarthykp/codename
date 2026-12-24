//go:build !noagent

// Package agent contains contracts and authorization checks for a future
// workspace host. It exposes no endpoints and implements no model clients.
package agent

import (
	"encoding/json/v2"
	"errors"
	"regexp"
	"strings"
	"unicode/utf8"
)

var ErrRequest = errors.New("invalid agent request")

// Request is the complete v1 browser input. A host must also cap the body
// while reading it. Resolve all other values from trusted server state.
type Request struct {
	RequestID string `json:"requestId"`
	Skill     Skill  `json:"skill"`
	Model     string `json:"model"`
	Prompt    string `json:"prompt"`
}

const MaxRequestBytes = 16 << 10

var identifier = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$`)

func (r Request) valid() bool {
	return identifier.MatchString(r.RequestID) && (r.Skill == Compose || r.Skill == Docs) && identifier.MatchString(r.Model) &&
		utf8.ValidString(r.Prompt) && len(r.Prompt) <= 8192 && strings.TrimSpace(r.Prompt) != "" && !strings.ContainsRune(r.Prompt, 0)
}

// ParseRequest accepts a single, case-sensitive object. The v2 decoder
// rejects duplicate names and invalid UTF-8 before authorization.
func ParseRequest(raw []byte) (Request, error) {
	var r Request
	if len(raw) > MaxRequestBytes || json.Unmarshal(raw, &r, json.RejectUnknownMembers(true)) != nil || !r.valid() {
		return Request{}, ErrRequest
	}
	return r, nil
}
