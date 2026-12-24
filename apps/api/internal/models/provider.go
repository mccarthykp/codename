//go:build !noagent && !nomodels

package models

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"io"
	"net/http"
	"strings"

	"codename/api/internal/agent"
	"codename/api/internal/workspace"
)

func identifier(m workspace.Member) string {
	digest := sha256.Sum256([]byte(m.WorkspaceID + "\x00" + m.UserID))
	return hex.EncodeToString(digest[:])
}

// These are the only billable operations. Host transport is supplied explicitly
// and the handler never follows redirects, changes routes or retries a POST.
func call(ctx context.Context, transport http.RoundTripper, job agent.Job, key []byte, text string, stream bool) (string, agent.Usage, string, error) {
	const oai = "https://api.openai.com/v1/responses"
	const claude = "https://api.anthropic.com/v1/messages"
	if job.Route.Provider != agent.OpenAI && job.Route.Provider != agent.Anthropic {
		return "", agent.Usage{}, "released", ErrProvider
	}
	url := oai
	id := identifier(job.Member)
	body := map[string]any{"model": job.Route.Revision, "stream": stream}
	openAI := job.Route.Provider == agent.OpenAI
	if openAI {
		body["input"] = text
		body["max_output_tokens"] = job.Limits.OutputTokens
		body["safety_identifier"] = id
		body["store"] = false
		body["service_tier"] = "default"
	} else {
		url = claude
		body["messages"] = []map[string]string{{"role": "user", "content": text}}
		body["max_tokens"] = job.Limits.OutputTokens
		body["metadata"] = map[string]string{"user_id": id}
		body["service_tier"] = "standard_only"
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return "", agent.Usage{}, "released", ErrProvider
	}
	req, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(raw))
	if err != nil || ctx.Err() != nil {
		return "", agent.Usage{}, "released", ErrProvider
	}
	req.Header.Set("Content-Type", "application/json")
	if openAI {
		req.Header.Set("Authorization", "Bearer "+string(key))
	} else {
		req.Header.Set("x-api-key", string(key))
		req.Header.Set("anthropic-version", "2023-06-01")
	}
	resp, err := transport.RoundTrip(req)
	if err != nil || resp == nil || resp.Body == nil {
		return "", agent.Usage{}, "unknown", ErrProvider
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		switch resp.StatusCode {
		case 400, 401, 403, 404, 413, 422, 429:
			return "", agent.Usage{}, "released", ErrProvider
		}
		return "", agent.Usage{}, "unknown", ErrProvider
	}
	limited := &io.LimitedReader{R: resp.Body, N: (4 << 20) + 1}
	result, err := decodeResponse(limited, openAI, stream)
	u, valid := result.Usage.counts(openAI)
	if !valid || limited.N == 0 {
		return "", agent.Usage{}, "unknown", ErrProvider
	}
	answer := result.text()
	if err != nil || answer == "" {
		return "", u, "settled", ErrProvider
	}
	return answer, u, "settled", nil
}

type tokenCounts struct {
	Input   *int `json:"input_tokens"`
	Output  *int `json:"output_tokens"`
	Details struct {
		Cached int `json:"cached_tokens"`
	} `json:"input_tokens_details"`
	Read  int `json:"cache_read_input_tokens"`
	Write int `json:"cache_creation_input_tokens"`
}

func (v tokenCounts) counts(openAI bool) (agent.Usage, bool) {
	if v.Input == nil || v.Output == nil || v.Write != 0 || *v.Input < 0 || *v.Input > 2_000_000 || v.Read < 0 || v.Read > 2_000_000 {
		return agent.Usage{}, false
	}
	u := agent.Usage{InputTokens: *v.Input, OutputTokens: *v.Output, CachedTokens: v.Details.Cached}
	if !openAI {
		u.InputTokens += v.Read
		u.CachedTokens = v.Read
	}
	_, err := (price{}).cost(u)
	return u, err == nil
}

type part struct {
	Type string `json:"type"`
	Text string `json:"text"`
}
type response struct {
	Usage   tokenCounts `json:"usage"`
	Status  string      `json:"status"`
	Content []part      `json:"content"`
	Output  []struct {
		Content []part `json:"content"`
	} `json:"output"`
}

func (r response) text() string {
	var b strings.Builder
	for _, c := range r.Content {
		if c.Type == "text" {
			b.WriteString(c.Text)
		}
	}
	for _, o := range r.Output {
		for _, c := range o.Content {
			if c.Type == "output_text" {
				b.WriteString(c.Text)
			}
		}
	}
	return b.String()
}

func decodeResponse(r io.Reader, openAI, stream bool) (response, error) {
	var result response
	if !stream {
		if err := json.UnmarshalRead(r, &result); err != nil {
			return response{}, ErrProvider
		}
		if openAI && result.Status != "completed" {
			return result, ErrProvider
		}
		return result, nil
	}
	// Responses emits full usage on the final response. Messages reports input
	// at message_start and cumulative output at message_delta, never a sum.
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 4096), 4<<20)
	var output strings.Builder
	// The final Messages delta can carry complete usage even if the connection
	// closes before message_stop. Charge that usage and discard partial text.
	var final response
	for scanner.Scan() {
		data, ok := bytes.CutPrefix(scanner.Bytes(), []byte("data:"))
		if !ok {
			continue
		}
		var e struct {
			Type     string         `json:"type"`
			Message  response       `json:"message"`
			Response response       `json:"response"`
			Delta    jsontext.Value `json:"delta"`
			Usage    jsontext.Value `json:"usage"`
		}
		if json.Unmarshal(data, &e) != nil {
			return response{}, ErrProvider
		}
		if openAI {
			switch e.Type {
			case "response.completed":
				if e.Response.Status != "completed" {
					return e.Response, ErrProvider
				}
				return e.Response, nil
			case "response.failed", "response.incomplete":
				return e.Response, ErrProvider
			}
			continue
		}
		switch e.Type {
		case "message_start":
			result.Usage = e.Message.Usage
			result.Usage.Output = nil
		case "content_block_delta":
			var d part
			if json.Unmarshal(e.Delta, &d) != nil {
				return response{}, ErrProvider
			}
			if d.Type == "text_delta" {
				output.WriteString(d.Text)
			}
		case "message_delta":
			// Merge cumulative totals into the start event. A delta may repeat
			// the input count without repeating its cache breakdown.
			if json.Unmarshal(e.Usage, &result.Usage) != nil {
				return response{}, ErrProvider
			}
			var delta struct {
				StopReason string `json:"stop_reason"`
			}
			if len(e.Delta) != 0 && json.Unmarshal(e.Delta, &delta) != nil {
				return response{}, ErrProvider
			}
			if delta.StopReason != "" {
				final.Usage = result.Usage
			}
		case "message_stop":
			result.Content = []part{{Type: "text", Text: output.String()}}
			return result, nil
		case "error":
			return final, ErrProvider
		}
	}
	if err := scanner.Err(); err != nil {
		return final, err
	}
	// A clean EOF without the terminal event is still an incomplete response.
	return final, ErrProvider
}
