// Package agentauth verifies a workspace administrator's provider identity.
// It does not grant model access or expose provider tokens to the browser.
package agentauth

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"html/template"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"
)

const Prefix = "/api/agent/auth/"

type Client struct {
	ID     string
	Secret string // Empty for a registered public client.
}

type Identity struct {
	Provider, Issuer, ClientID, Subject string
}

type Config struct {
	Origin    string // Exact HTTPS origin of the dashboard, without a trailing slash.
	Clients   map[string]Client
	Transport http.RoundTripper // Optional outbound transport for discovery, exchange and keys.
	// Return a stable, opaque ID bound to this login, workspace and user only
	// for a currently authenticated permanent workspace admin.
	AdminSession func(*http.Request) (sessionID string, ok bool)
	// Record the verified identity for this session. Never use a browser flag
	// as evidence of authentication or as a permanent workspace grant.
	OnVerified func(ctx context.Context, sessionID string, identity Identity) error
}

type provider struct {
	oauth2.Config
	issuer   string
	verifier *oidc.IDTokenVerifier
}

type transaction struct {
	provider, state, nonce, verifier, requestID string
	expires                                     time.Time
}

type handler struct {
	config    Config
	client    *http.Client
	providers map[string]provider
	mu        sync.Mutex
	pending   map[string]transaction // One outstanding sign-in per admin session.
}

// New discovers only configured providers. Mount the result at Prefix without
// stripping the path. Pending requests are local to this server process.
func New(ctx context.Context, cfg Config) (http.Handler, error) {
	origin, err := url.Parse(cfg.Origin)
	if err != nil || origin.Scheme != "https" || origin.Hostname() == "" || cfg.Origin != "https://"+origin.Host {
		return nil, errors.New("expected an HTTPS dashboard origin")
	}
	if cfg.AdminSession == nil || cfg.OnVerified == nil || len(cfg.Clients) == 0 {
		return nil, errors.New("admin session, identity callback and registered clients are required")
	}
	// Prevent forwarding a code or secret to a redirect target.
	clientHTTP := &http.Client{
		Transport:     cfg.Transport,
		Timeout:       10 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	ctx = oidc.ClientContext(ctx, clientHTTP)
	h := &handler{config: cfg, client: clientHTTP, providers: make(map[string]provider), pending: make(map[string]transaction)}
	for name, client := range cfg.Clients {
		if strings.TrimSpace(client.ID) == "" {
			return nil, errors.New("missing provider client ID")
		}
		var issuer, alg string
		style := oauth2.AuthStyleInParams
		switch name {
		case "openai":
			issuer, alg = "https://auth.openai.com", oidc.RS256
			if client.Secret != "" {
				style = oauth2.AuthStyleInHeader
			}
		case "anthropic":
			issuer, alg = "https://identity.anthropic.com/users", oidc.ES256
		default:
			return nil, errors.New("unsupported identity provider")
		}
		p, err := oidc.NewProvider(ctx, issuer)
		if err != nil {
			return nil, err
		}
		endpoints := p.Endpoint()
		endpoints.AuthStyle = style
		h.providers[name] = provider{
			Config: oauth2.Config{
				ClientID: client.ID, ClientSecret: client.Secret, Endpoint: endpoints,
				RedirectURL: cfg.Origin + Prefix + name + "/callback",
				Scopes:      []string{oidc.ScopeOpenID},
			},
			issuer:   issuer,
			verifier: p.Verifier(&oidc.Config{ClientID: client.ID, SupportedSigningAlgs: []string{alg}}),
		}
	}
	mux := http.NewServeMux()
	mux.HandleFunc("POST "+Prefix+"{provider}/start", h.serve)
	mux.HandleFunc("GET "+Prefix+"{provider}/callback", h.serve)
	return mux, nil
}

func (h *handler) serve(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	name := r.PathValue("provider")
	p, ok := h.providers[name]
	if !ok || r.Method == http.MethodHead {
		http.NotFound(w, r)
		return
	}
	session, ok := h.config.AdminSession(r)
	if !ok || session == "" || (r.Method == http.MethodPost && r.Header.Get("Origin") != h.config.Origin) {
		http.Error(w, "An active workspace admin session is required.", http.StatusForbidden)
		return
	}
	if r.Method == http.MethodPost {
		h.start(w, p, name, session)
		return
	}

	query, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil || len(query["state"]) != 1 || len(query["code"]) > 1 || len(query["iss"]) > 1 || len(query["error"]) > 1 {
		http.Error(w, "Invalid sign-in response.", http.StatusBadRequest)
		return
	}
	h.mu.Lock()
	tx, exists := h.pending[session]
	valid := exists && tx.provider == name && time.Now().Before(tx.expires) && equal(tx.state, query.Get("state"))
	if valid {
		delete(h.pending, session)
	}
	h.mu.Unlock()
	if !valid {
		http.Error(w, "Sign-in expired or invalid. Start again in Workspace model.", http.StatusBadRequest)
		return
	}

	result := "failed"
	if (name == "anthropic" || query.Has("iss")) && query.Get("iss") != p.issuer {
		finish(w, tx.requestID, result)
		return
	}
	if query.Has("error") {
		if query.Get("error") == "access_denied" && !query.Has("code") {
			result = "canceled"
		}
	} else if code := query.Get("code"); code != "" {
		ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
		defer cancel()
		if identity, ok := p.verify(oidc.ClientContext(ctx, h.client), tx, code); ok && h.config.OnVerified(ctx, session, identity) == nil {
			result = "confirmed"
		}
	}
	finish(w, tx.requestID, result)
}

func (h *handler) start(w http.ResponseWriter, p provider, name, session string) {
	tx := transaction{
		provider: name, state: oauth2.GenerateVerifier(), nonce: oauth2.GenerateVerifier(),
		verifier: oauth2.GenerateVerifier(), requestID: oauth2.GenerateVerifier(),
		expires: time.Now().Add(10 * time.Minute),
	}
	h.mu.Lock()
	for key, t := range h.pending {
		if time.Now().After(t.expires) {
			delete(h.pending, key)
		}
	}
	if len(h.pending) >= 1024 {
		h.mu.Unlock()
		http.Error(w, "Try again later.", http.StatusTooManyRequests)
		return
	}
	h.pending[session] = tx
	h.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{
		"url":       p.AuthCodeURL(tx.state, oidc.Nonce(tx.nonce), oauth2.S256ChallengeOption(tx.verifier)),
		"requestId": tx.requestID,
	})
}

func equal(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }

func (p provider) verify(ctx context.Context, tx transaction, code string) (Identity, bool) {
	tokens, err := p.Exchange(ctx, code, oauth2.VerifierOption(tx.verifier), oauth2.SetAuthURLParam("client_id", p.ClientID))
	if err != nil {
		return Identity{}, false
	}
	raw, _ := tokens.Extra("id_token").(string)
	token, err := p.verifier.Verify(ctx, raw)
	if err != nil || !equal(token.Nonce, tx.nonce) || strings.TrimSpace(token.Subject) == "" ||
		token.IssuedAt.IsZero() || token.IssuedAt.After(time.Now().Add(5*time.Second)) {
		return Identity{}, false
	}
	var claims struct {
		AuthorizedParty string `json:"azp"`
	}
	if token.Claims(&claims) != nil || (len(token.Audience) > 1 || claims.AuthorizedParty != "") && claims.AuthorizedParty != p.ClientID {
		return Identity{}, false
	}
	return Identity{Provider: tx.provider, Issuer: token.Issuer, ClientID: p.ClientID, Subject: token.Subject}, true
}

var resultPage = template.Must(template.New("result").Parse(`<!doctype html>
<meta charset="utf-8"><title>codename · Sign-in</title>
<p>Return to Workspace model in codename. You can close this tab.</p>
<script nonce="{{.Nonce}}">
  history.replaceState(null, "", location.pathname);
  const channel = new BroadcastChannel("codename:signin:" + {{.ID}});
  channel.postMessage({{.Result}});
  channel.close();
  window.close();
</script>`))

func finish(w http.ResponseWriter, id, result string) {
	nonce := oauth2.GenerateVerifier()
	w.Header().Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; script-src 'nonce-"+nonce+"'")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	resultPage.Execute(w, struct{ Nonce, ID, Result string }{nonce, id, result})
}
