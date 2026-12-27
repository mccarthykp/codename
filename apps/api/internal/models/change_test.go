//go:build !noagent && !nomodels

package models

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"codename/api/internal/agent"
	"codename/api/internal/workspace"
)

// The trusted host has already selected the account. A client cannot switch
// it via a header, query parameter or JSON field.
func testLogin(id Identity) func(*http.Request) (Identity, error) {
	return func(r *http.Request) (Identity, error) {
		cookie, err := r.Cookie("session")
		if err != nil || cookie.Value == "" || cookie.Value != id.LoginID {
			return Identity{}, workspace.ErrDenied
		}
		return id, nil
	}
}

func TestChangeContract(t *testing.T) {
	for _, fields := range []string{
		`"action":"power","enabled":false`,
		`"action":"key","provider":"openai","key":"` + key + `"`,
		`"action":"remove","provider":"openai"`,
		`"action":"budget","defaultMicroUsd":0,"workspaceMicroUsd":0`,
		`"action":"efforts","effortLevels":["low","medium"]`,
		`"action":"configure","provider":"openai","config":{"enabled":true,"models":[],"roles":{}}`,
		`"action":"seat","user":"ops","period":"2026-12","paused":false,"topUpMicroUsd":0,"allowanceMicroUsd":null`,
	} {
		body := `{"revision":0,` + fields + `}`
		c, err := parseChange([]byte(body))
		if err != nil || c.Revision != 0 || c.Action == "" {
			t.Fatal("valid action rejected", err)
		}
		if c.Action == "seat" && (c.Allowance != nil || c.Paused == nil || *c.Paused) {
			t.Fatal("explicit inheritance and false must survive decoding")
		}
	}
	const power = `{"action":"power","enabled":true,"revision":0`
	for _, bad := range []string{
		`{}`, `{"action":"power","enabled":true}`, `{"revision":null,"action":"power","enabled":true}`,
		`{"revision":0,"action":"power","Enabled":true}`, power + `,"enabled":false}`, power + `,"Enabled":true}`,
		power + `,"rev\u0069sion":1}`, power + `,"key":"unused"}`, power + `,"workspaceId":"another"}`, power + `}{}`,
		`{"action":"seat","revision":1,"user":"ops","period":"2026-12","paused":false,"topUpMicroUsd":0}`,
		`{"action":"configure","revision":2,"provider":"openai","config":{"models":[],"roles":{}}}`,
		`{"action":"configure","revision":2,"provider":"openai","config":{"enabled":true,"models":[],"roles":{"a":[],"a":[]}}}`,
	} {
		if _, err := parseChange([]byte(bad)); !errors.Is(err, agent.ErrRequest) {
			t.Error("invalid change accepted", bad)
		}
	}
}

func TestModelRequestGuards(t *testing.T) {
	const origin = "https://workspace.test"
	handler := Service{Store: &Store{}, Authenticate: testLogin(Identity{"test", workspace.Binding{Origin: origin, LoginID: "login"}})}
	for _, tc := range []struct {
		origin, media, body string
		status              int
	}{
		{"https://other.test", "application/json", "{}", 403},
		{origin, "text/plain", "{}", 415},
		{origin, "application/json; charset=iso-8859-1", "{}", 415},
		{origin, "application/json; charset=utf-8", "{}", 400},
		{origin, "application/json", strings.Repeat(" ", agent.MaxRequestBytes+1), 413},
	} {
		req := httptest.NewRequest("POST", origin+Prefix, strings.NewReader(tc.body))
		req.AddCookie(&http.Cookie{Name: "session", Value: "login"})
		req.Header.Set("Origin", tc.origin)
		req.Header.Set("Content-Type", tc.media)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != tc.status || rec.Header().Get("X-Content-Type-Options") != "nosniff" || rec.Body.Len() != 0 {
			t.Fatalf("expected empty %d response with nosniff, got %d", tc.status, rec.Code)
		}
	}
	for _, tc := range []struct {
		method, path, login string
		status              int
	}{
		{"GET", "", "", 403},
		{"GET", "/available", "invalid", 403},
		{"GET", "/missing", "login", 404},
		{"DELETE", "", "login", 405},
	} {
		req := httptest.NewRequest(tc.method, origin+Prefix+tc.path, nil)
		if tc.login != "" {
			req.AddCookie(&http.Cookie{Name: "session", Value: tc.login})
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != tc.status || rec.Body.Len() > 0 || rec.Header().Get("Cache-Control") != "no-store" ||
			(tc.status == http.StatusMethodNotAllowed && rec.Header().Get("Allow") != "GET, POST") {
			t.Fatalf("%s %s: expected empty %d, got %d", tc.method, tc.path, tc.status, rec.Code)
		}
	}
}
