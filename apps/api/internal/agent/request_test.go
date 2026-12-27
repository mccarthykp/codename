//go:build !noagent

package agent_test

import (
	"bytes"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"unicode/utf8"

	"codename/api/internal/agent"
)

func TestRequestByteLimits(t *testing.T) {
	req := draft
	req.RequestID = strings.Repeat("a", 96)
	req.Prompt = strings.Repeat("é", 4096)
	raw, err := json.Marshal(req)
	if err != nil {
		t.Fatal(err)
	}
	body := append(raw, bytes.Repeat([]byte(" "), agent.MaxRequestBytes-len(raw))...)
	if got, err := agent.ParseRequest(body); err != nil || got != req {
		t.Fatal("rejected a request exactly at both byte limits", err)
	}
	for _, invalid := range [][]byte{
		append(body, ' '),
		bytes.Replace(raw, []byte("é"), []byte("éx"), 1),
		bytes.Replace(raw, []byte(req.RequestID), []byte(req.RequestID+"a"), 1),
	} {
		if got, err := agent.ParseRequest(invalid); !errors.Is(err, agent.ErrRequest) || got != (agent.Request{}) {
			t.Fatal("oversized request produced a result", err)
		}
	}
}

func FuzzParseRequest(f *testing.F) {
	const valid = `{"requestId":"r","model":"standard","skill":"/codename","prompt":"Costs?"}`
	f.Add([]byte(valid))
	f.Add([]byte(strings.Replace(valid, "/codename", "/codename-docs", 1)))
	f.Add([]byte(strings.Replace(valid, "Costs?", "\xff", 1)))
	f.Add([]byte(strings.Replace(valid, "Costs?", `\u0000`, 1)))
	f.Add([]byte(valid[:len(valid)-1] + `,"model":"second"}`))
	f.Add([]byte(valid + valid))
	f.Fuzz(func(t *testing.T, raw []byte) {
		got, err := agent.ParseRequest(raw)
		if err != nil {
			if !errors.Is(err, agent.ErrRequest) || got != (agent.Request{}) {
				t.Fatalf("malformed input yielded a partial request or unexpected error: %v", err)
			}
			return
		}
		var fields map[string]string
		if !utf8.Valid(raw) || len(raw) > agent.MaxRequestBytes || json.Unmarshal(raw, &fields) != nil || len(fields) != 4 ||
			fields["requestId"] != got.RequestID || fields["model"] != got.Model ||
			fields["prompt"] != got.Prompt || fields["skill"] != string(got.Skill) ||
			got.RequestID == "" || got.Model == "" || (got.Skill != agent.Compose && got.Skill != agent.Docs) ||
			len(got.Prompt) > 8192 || strings.TrimSpace(got.Prompt) == "" || strings.ContainsRune(got.Prompt, 0) {
			t.Fatal("accepted data outside the four-field request contract")
		}

		// Adding an identity or even an escaped duplicate of an existing field
		// must turn every accepted object into an invalid request.
		prefix := strings.TrimSuffix(strings.TrimSpace(string(raw)), "}")
		for _, suffix := range []string{`,"workspaceId":"other"}`, `,"\u006dodel":"other"}`} {
			if parsed, err := agent.ParseRequest([]byte(prefix + suffix)); !errors.Is(err, agent.ErrRequest) || parsed != (agent.Request{}) {
				t.Fatal("injected field yielded a request", err)
			}
		}
	})
}
