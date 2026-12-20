// Package agent contains contracts and authorization checks for a future
// workspace host. It exposes no endpoints and implements no model clients.
package agent

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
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

// ParseRequest accepts one flat object. Go struct decoding alone accepts
// case variants and duplicates, both of which are ambiguous at a trust boundary.
func ParseRequest(raw []byte) (Request, error) {
	if len(raw) > MaxRequestBytes || !utf8.Valid(raw) {
		return Request{}, ErrRequest
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	if tok, err := d.Token(); err != nil || tok != json.Delim('{') {
		return Request{}, ErrRequest
	}
	fields := make(map[string]string, 4)
	for d.More() {
		tok, err := d.Token()
		key, ok := tok.(string)
		if err != nil || !ok || (key != "requestId" && key != "skill" && key != "model" && key != "prompt") {
			return Request{}, ErrRequest
		}
		var value string
		if _, duplicate := fields[key]; duplicate || d.Decode(&value) != nil {
			return Request{}, ErrRequest
		}
		fields[key] = value
	}
	if tok, err := d.Token(); err != nil || tok != json.Delim('}') {
		return Request{}, ErrRequest
	}
	r := Request{RequestID: fields["requestId"], Skill: Skill(fields["skill"]), Model: fields["model"], Prompt: fields["prompt"]}
	if _, err := d.Token(); err != io.EOF || !r.valid() {
		return Request{}, ErrRequest
	}
	return r, nil
}
