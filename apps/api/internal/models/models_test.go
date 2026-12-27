//go:build !noagent && !nomodels

package models

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"testing/iotest"

	"codename/api/internal/agent"
	"codename/api/internal/workspace"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

const key = "sk-proj-synthetic_for_tests_only"
const second = "sk-ant-api03-synthetic_for_tests_only"
const reply = `{"status":"completed","output":[{"content":[{"type":"output_text","text":"OK"}]}],"usage":{"input_tokens":100,"input_tokens_details":{"cached_tokens":25},"output_tokens":7}}`

func respond(text string) *http.Response {
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(text))}
}
func TestAdapters(t *testing.T) {
	for _, v := range []struct {
		model, key, response string
		stream               bool
		cost                 int64
	}{
		{"gpt-5.4-nano", key, reply, false, 24250},
		{"gpt-5.4-nano", key, `data: {"type":"response.completed","response":` + reply + "}\n", true, 24250},
		{"claude-sonnet-4-6", second, `{"content":[{"type":"text","text":"OK"}],"usage":{"input_tokens":75,"cache_read_input_tokens":25,"output_tokens":7}}`, false, 337500},
		{"claude-sonnet-4-6", second, `data: {"type":"message_start","message":{"usage":{"input_tokens":75,"cache_read_input_tokens":25,"output_tokens":1}}}
data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"OK"}}
data: {"type":"message_delta","usage":{"output_tokens":5}}
data: {"type":"message_delta","usage":{"input_tokens":75,"output_tokens":7},"delta":{"stop_reason":"end_turn"}}
data: {"type":"message_stop"}
`, true, 337500},
	} {
		p := catalog[v.model]
		m := workspace.Member{WorkspaceID: "one", UserID: "example@example.com"}
		job := agent.Job{Member: m, Route: agent.Route{Provider: p.provider, Revision: p.revision}, Limits: agent.Limits{OutputTokens: 25}}
		answer, u, state, err := call(t.Context(), transport(func(req *http.Request) (*http.Response, error) {
			raw, _ := io.ReadAll(req.Body)
			var payload struct {
				Safety   string `json:"safety_identifier"`
				Metadata struct {
					ID string `json:"user_id"`
				}
			}
			if json.Unmarshal(raw, &payload) != nil || bytes.Contains(raw, []byte(m.UserID)) || bytes.Contains(raw, []byte(v.key)) {
				t.Fatal("unexpected body")
			}
			hash := identifier(m)
			if len(hash) != 64 || hash == identifier(workspace.Member{WorkspaceID: "two", UserID: m.UserID}) {
				t.Fatal("bad attribution")
			}
			if p.provider == agent.OpenAI {
				if req.Host != "api.openai.com" || req.Header.Get("Authorization") != "Bearer "+key || payload.Safety != hash {
					t.Fatal("bad OpenAI request")
				}
			} else if req.Host != "api.anthropic.com" || req.Header.Get("x-api-key") != second || payload.Metadata.ID != hash {
				t.Fatal("bad Anthropic request")
			}
			return respond(v.response), nil
		}), job, []byte(v.key), "test", v.stream)
		cost, e := p.cost(u)
		if err != nil || e != nil || answer != "OK" || state != "settled" || cost != v.cost {
			t.Fatalf("%s: %v %+v %d", v.model, err, u, cost)
		}
	}
	for _, k := range []string{"sk-admin-abcdefgh1234567890abcdef", "sk-ant-admin01-abcdefgh1234567890abcdef", "anything", "sk-proj-abc\n"} {
		for _, p := range keyFormat {
			if p.MatchString(k) {
				t.Fatal("accepted invalid key")
			}
		}
	}
}

func TestRejectAmbiguousReplies(t *testing.T) {
	for _, body := range []string{
		reply + "{}",
		strings.Replace(reply, `"output_tokens":7`, `"output_tokens":0,"output_tokens":7`, 1),
		strings.Replace(reply, `"text":"OK"`, `"text":"OK","text":"replacement"`, 1),
	} {
		job := agent.Job{Route: agent.Route{Provider: agent.OpenAI}}
		text, _, state, err := call(t.Context(), transport(func(*http.Request) (*http.Response, error) {
			return respond(body), nil
		}), job, []byte(key), "help", false)
		if !errors.Is(err, ErrProvider) || state != "unknown" || text != "" {
			t.Fatalf("ambiguous response accepted or refunded: %s %v", state, err)
		}
	}
	_, _, state, err := call(t.Context(), transport(func(*http.Request) (*http.Response, error) {
		t.Fatal("unexpected provider dispatch")
		return nil, nil
	}), agent.Job{}, []byte(key), "help", false)
	if !errors.Is(err, ErrProvider) || state != "released" {
		t.Fatal("expected unknown provider to fail before dispatch")
	}
}

func TestInterruptedStreams(t *testing.T) {
	// Keep any confirmed final usage when the transport fails before the stop event.
	const start = `data: {"type":"message_start","message":{"usage":{"input_tokens":19,"output_tokens":1}}}
data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"partial"}}
`
	const end = `data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":4}}
`
	job := agent.Job{Route: agent.Route{Provider: agent.Anthropic}}
	reader := io.MultiReader(strings.NewReader(start+end), iotest.ErrReader(io.ErrUnexpectedEOF))
	result, err := decodeResponse(reader, false, true)
	if !errors.Is(err, io.ErrUnexpectedEOF) || result.Usage.Output == nil || *result.Usage.Output != 4 || result.text() != "" {
		t.Fatalf("lost usage or exposed a partial answer after read failure: %+v %v", result, err)
	}
	for _, tc := range []struct {
		event, state string
		output       int
	}{
		{start, "unknown", 0},
		{start + end, "settled", 4},
	} {
		text, usage, state, err := call(t.Context(), transport(func(*http.Request) (*http.Response, error) {
			return respond(tc.event), nil
		}), job, []byte(second), "help", true)
		if err == nil || text != "" || state != tc.state || usage.OutputTokens != tc.output {
			t.Fatalf("unexpected interrupted stream: %q %+v %s %v", text, usage, state, err)
		}
	}
}
