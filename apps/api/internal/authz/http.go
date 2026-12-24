package authz

import (
	"bytes"
	"context"
	"encoding/json/v2"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"time"

	"codename/api/internal/workspace"
)

// ErrUnavailable is safe to report without including transport errors,
// credentials, upstream response bodies or identity data. Always deny on error.
var ErrUnavailable = errors.New("authorization service unavailable")

type SpiceDB struct {
	client          *http.Client
	endpoint, token string
}

func (SpiceDB) String() string   { return "SpiceDB" }
func (SpiceDB) GoString() string { return "authz.SpiceDB{...}" }

var bearer = regexp.MustCompile(`^[a-zA-Z0-9._~+/-]+=*$`)

// NewSpiceDB accepts only a server-configured origin and secret. Plain HTTP is
// limited to literal loopback for local development. Reuse one client per host.
func NewSpiceDB(origin, token string) (*SpiceDB, error) {
	u, err := url.Parse(origin)
	if err != nil || u.Hostname() == "" || origin != u.Scheme+"://"+u.Host ||
		(u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "::1"))) ||
		!bearer.MatchString(token) {
		return nil, errors.New("invalid SpiceDB origin or token")
	}
	return &SpiceDB{
		client: &http.Client{
			Timeout:       2 * time.Second,
			Transport:     &http.Transport{IdleConnTimeout: time.Minute, MaxResponseHeaderBytes: 16 << 10},
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
		endpoint: origin + "/v1/permissions/checkbulk",
		token:    token,
	}, nil
}

// Authzed v1 CheckBulkPermissions. The response must echo each request in
// order. No relation, caveat context or debug trace is requested.
type object struct {
	Type string `json:"objectType"`
	ID   string `json:"objectId"`
}

type check struct {
	Resource   object `json:"resource"`
	Permission string `json:"permission"`
	Subject    struct {
		Object   object `json:"object"`
		Relation string `json:"optionalRelation,omitempty"`
	} `json:"subject"`
	Context *struct{} `json:"context,omitempty"`
}

type bulkRequest struct {
	Consistency struct {
		FullyConsistent bool `json:"fullyConsistent"`
	} `json:"consistency"`
	Items []check `json:"items"`
}

type bulkResponse struct {
	CheckedAt struct {
		Token string `json:"token"`
	} `json:"checkedAt"`
	Pairs []struct {
		Request check `json:"request"`
		Item    struct {
			Permissionship    string `json:"permissionship"`
			PartialCaveatInfo any    `json:"partialCaveatInfo"`
			DebugTrace        any    `json:"debugTrace"`
		} `json:"item"`
	} `json:"pairs"`
}

func (s *SpiceDB) checkBulk(ctx context.Context, items []check) error {
	if s == nil || s.client == nil {
		return ErrUnavailable
	}
	payload := bulkRequest{Items: items}
	payload.Consistency.FullyConsistent = true
	body, err := json.Marshal(payload)
	if err != nil {
		return ErrUnavailable
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.endpoint, bytes.NewReader(body))
	if err != nil {
		return ErrUnavailable
	}
	req.Header.Set("Authorization", "Bearer "+s.token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.client.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return ErrUnavailable
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return ErrUnavailable
	}
	// Reject oversized, ambiguous and partial responses, including per-item
	// RPC errors (the "error" arm of the oneof is intentionally unsupported).
	const limit = 64 << 10
	raw, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	var result bulkResponse
	if err != nil || len(raw) > limit || json.Unmarshal(raw, &result, json.RejectUnknownMembers(true)) != nil ||
		result.CheckedAt.Token == "" || len(result.Pairs) != len(items) {
		return ErrUnavailable
	}
	for i, pair := range result.Pairs {
		if pair.Request != items[i] {
			return ErrUnavailable
		}
		if pair.Item.Permissionship != "PERMISSIONSHIP_HAS_PERMISSION" || pair.Item.PartialCaveatInfo != nil || pair.Item.DebugTrace != nil {
			return workspace.ErrDenied
		}
	}
	return nil
}
