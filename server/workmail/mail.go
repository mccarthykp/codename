// Package workmail connects a member's own Google Workspace or Microsoft 365
// mailbox. The host supplies verified sessions, the workspace directory and storage.
package workmail

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"codename/server/delivery"

	"golang.org/x/oauth2"
)

const Prefix = "/api/mail/"

type Client struct {
	ID, Secret string
	// Microsoft 365 requires the customer's directory tenant GUID.
	Tenant string
}

type Member = delivery.Member

type Session struct {
	Member
	// LoginID must be opaque, per login and stable through an OAuth redirect.
	LoginID, VerifiedEmail string
}

// Connection contains sensitive credentials. Store encrypted, isolated by Member.
type Connection struct {
	Provider, Address, Subject string
	Token                      oauth2.Token
	Watch                      Watch
}

type Vault interface {
	Load(context.Context, Member) (Connection, bool, error)
	Save(context.Context, Member, Connection) error
	Delete(context.Context, Member) error
}

// MailHeader is the visible envelope and optional plaintext of one message.
// Recipients contains only the addresses the current member can see.
type MailHeader struct {
	ID         string    `json:"id"`
	ThreadID   string    `json:"threadId,omitempty"`
	Unread     bool      `json:"unread,omitempty"`
	From       string    `json:"from"`
	Recipients []string  `json:"recipients"`
	Subject    string    `json:"subject"`
	Body       string    `json:"body,omitempty"`
	CreatedAt  time.Time `json:"createdAt"`
}

type Config struct {
	Origin string
	// WorkspaceID pins this handler to one workspace. Required for provider push.
	WorkspaceID string
	// ReadMail adds delegated read scopes and provider-native history and search.
	ReadMail bool
	Push     *PushConfig
	Clients  map[string]Client
	Vault    Vault
	// Session must recheck active membership on each request.
	Session func(*http.Request) (Session, bool)
	// Recipient resolves only an active, verified member of the supplied workspace.
	Recipient func(context.Context, Member) (string, bool)
	// Directory optionally returns active member IDs and verified addresses visible to this member.
	Directory func(context.Context, Member) (map[string]string, error)
	// Contacts optionally supplies addresses from this member's address book.
	Contacts func(context.Context, Member) ([]string, error)
	// History optionally supplies headers from the host's per-member mail index.
	// It must scope every result to this workspace, member and verified mailbox.
	History   func(context.Context, Member, string) ([]MailHeader, error)
	Transport http.RoundTripper
}

type attempt struct {
	member                             Member
	provider, verifier, address, login string
	expires                            time.Time
}

type handler struct {
	cfg       Config
	client    *http.Client
	providers map[string]*oauth2.Config
	mu        sync.Mutex
	pending   map[string]attempt
	locks     map[Member]*memberLock
	events    *eventHub
}

// Service exposes cleanup only to the trusted host, outside member HTTP routes.
type Service interface {
	http.Handler
	Disconnect(context.Context, Member) error
}

func New(cfg Config) (Service, error) {
	u, err := url.Parse(cfg.Origin)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || cfg.Origin != "https://"+u.Host ||
		cfg.Session == nil || cfg.Recipient == nil || cfg.Vault == nil || len(cfg.Clients) == 0 {
		return nil, errors.New("workmail requires an HTTPS origin, registered clients, session, directory and vault")
	}
	h := &handler{cfg: cfg, providers: make(map[string]*oauth2.Config), pending: make(map[string]attempt),
		locks: make(map[Member]*memberLock), client: &http.Client{Transport: cfg.Transport, Timeout: 15 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	for name, client := range cfg.Clients {
		p, err := provider(name, client, cfg.Origin+Prefix+name+"/callback")
		if err != nil {
			return nil, err
		}
		if cfg.ReadMail {
			scope := "https://www.googleapis.com/auth/gmail.readonly"
			if name == "microsoft" {
				scope = "https://graph.microsoft.com/Mail.Read"
			}
			p.Scopes = append(p.Scopes, scope)
		}
		h.providers[name] = p
	}
	if cfg.Push != nil {
		h.events, err = newEventHub(cfg, h.client)
		if err != nil {
			return nil, err
		}
	}
	return h, nil
}

// Require a single plain mailbox. Reject display names, aliases with delimiters,
// header injection, multiple recipients and invalid DNS labels.
var mailbox = regexp.MustCompile("^[a-zA-Z0-9!#$%&'*+/=?^_{}|~\\x60-]+(?:\\.[a-zA-Z0-9!#$%&'*+/=?^_{}|~\\x60-]+)*@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$")

func valid(address string) bool {
	return len(address) <= 254 && strings.IndexByte(address, '@') <= 64 && mailbox.MatchString(address)
}

func (h *handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
	if h.events != nil && r.Method == http.MethodPost {
		// Provider callbacks have no browser session. Only these exact paths
		// accept provider authentication in place of the origin and login checks.
		switch r.URL.Path {
		case Prefix + "google/push":
			h.events.googlePush(w, r)
			return
		case Prefix + "microsoft/push":
			h.events.microsoftPush(w, r)
			return
		}
	}
	if r.Method == "POST" && r.Header.Get("Origin") != h.cfg.Origin {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	s, ok := h.cfg.Session(r)
	if !ok || s.WorkspaceID == "" || s.UserID == "" || s.LoginID == "" || !valid(s.VerifiedEmail) ||
		h.cfg.WorkspaceID != "" && h.cfg.WorkspaceID != s.WorkspaceID {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	if h.events != nil && r.Method == http.MethodGet && r.URL.Path == Prefix+"events" {
		h.serveEvents(w, r, s)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 35*time.Second)
	defer cancel()
	r = r.WithContext(context.WithValue(ctx, oauth2.HTTPClient, h.client))
	limit := int64(maxEnvelope)
	if r.Method == http.MethodPost && r.URL.Path == Prefix+"send" {
		// Allow for separate base64 padding on each file.
		limit += int64(base64.StdEncoding.EncodedLen(maxFileBytes) + 4*maxFiles)
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	switch r.Method + " " + r.URL.Path {
	case "GET " + Prefix + "history":
		h.history(w, r, s, "")
	case "POST " + Prefix + "search":
		kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if !h.cfg.ReadMail || kind != "application/x-www-form-urlencoded" || r.ParseForm() != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		q := strings.TrimSpace(r.PostForm.Get("q"))
		if r.PostForm.Get("userId") != s.UserID {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		if n := len([]rune(q)); n < 3 || n > 160 {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		h.history(w, r, s, q)
	case "GET " + Prefix + "status":
		h.status(w, r, s)
	case "POST " + Prefix + "connect":
		h.connect(w, r, s)
	case "GET " + Prefix + "google/callback", "GET " + Prefix + "microsoft/callback":
		h.callback(w, r, s)
	case "POST " + Prefix + "send":
		h.send(w, r, s)
	default:
		http.NotFound(w, r)
	}
}

// Disconnect is for host-managed offboarding and account changes. The host
// must authorize the operation and supply the verified workspace and member.
func (h *handler) Disconnect(ctx context.Context, member Member) error {
	defer h.lock(member)()
	linked, _, err := h.cfg.Vault.Load(ctx, member)
	if err != nil {
		return err
	}
	if err := h.cfg.Vault.Delete(ctx, member); err != nil {
		return err
	}
	h.mu.Lock()
	for key, tx := range h.pending {
		if tx.member == member {
			delete(h.pending, key)
		}
	}
	h.mu.Unlock()
	h.retire(ctx, member, linked)
	return nil
}

// Never hold a shared workspace lock across provider calls. A slow refresh
// serializes work only for this member. Idle locks leave the registry.
type memberLock struct {
	sync.Mutex
	users int
}

func (h *handler) lock(member Member) func() {
	h.mu.Lock()
	lock := h.locks[member]
	if lock == nil {
		lock = &memberLock{}
		h.locks[member] = lock
	}
	lock.users++
	h.mu.Unlock()

	lock.Lock()
	return func() {
		lock.Unlock()
		h.mu.Lock()
		lock.users--
		if lock.users == 0 {
			delete(h.locks, member)
		}
		h.mu.Unlock()
	}
}

func (h *handler) history(w http.ResponseWriter, r *http.Request, s Session, q string) {
	if q == "" && r.URL.Query().Get("userId") != s.UserID {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	ctx := r.Context()
	native := h.cfg.ReadMail && (q != "" || h.cfg.History == nil)
	unlock := h.lock(s.Member)
	linked, status := h.account(ctx, s, native)
	unlock()
	if status != 0 {
		w.WriteHeader(status)
		return
	}

	var items []MailHeader
	var err error
	switch {
	case native:
		items, err = h.read(ctx, linked, q)
	case h.cfg.History != nil:
		items, err = h.cfg.History(ctx, s.Member, s.VerifiedEmail)
	default:
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	var directory map[string]string
	if q == "" && h.cfg.Directory != nil {
		directory, err = h.cfg.Directory(ctx, s.Member)
		if err != nil {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
	}
	// Provider requests can outlive a logout or disconnect.
	if !h.stillConnected(r, s, linked) {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	if items == nil {
		items = []MailHeader{}
	}
	response := map[string]any{"userId": s.UserID, "email": s.VerifiedEmail, "items": items}
	if directory != nil {
		response["directory"] = directory
	}
	if h.cfg.ReadMail {
		response["searchable"] = true
		response["realtime"] = h.events.enabled(linked.Provider)
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(response)
}

func (h *handler) stillConnected(r *http.Request, s Session, linked Connection) bool {
	fresh, active := h.cfg.Session(r)
	if !active || fresh != s {
		return false
	}
	stored, ok, err := h.cfg.Vault.Load(r.Context(), s.Member)
	return err == nil && ok && stored.Provider == linked.Provider && stored.Subject == linked.Subject && strings.EqualFold(stored.Address, s.VerifiedEmail)
}

// Caller holds the member lock so refresh-token rotation cannot race reconnect.
func (h *handler) account(ctx context.Context, s Session, verify bool) (Connection, int) {
	linked, ok, err := h.cfg.Vault.Load(ctx, s.Member)
	if err != nil {
		return Connection{}, http.StatusServiceUnavailable
	}
	p := h.providers[linked.Provider]
	if !ok || p == nil || linked.Subject == "" || !strings.EqualFold(linked.Address, s.VerifiedEmail) {
		return Connection{}, http.StatusConflict
	}
	if verify {
		token, err := p.TokenSource(ctx, &linked.Token).Token()
		if err != nil {
			return Connection{}, http.StatusConflict
		}
		subject, ok := h.identity(ctx, linked.Provider, token, s.VerifiedEmail)
		if !ok || subject != linked.Subject {
			return Connection{}, http.StatusConflict
		}
		if token != &linked.Token {
			linked.Token = *token
			if h.cfg.Vault.Save(ctx, s.Member, linked) != nil {
				return Connection{}, http.StatusServiceUnavailable
			}
		}
	}
	return linked, 0
}

func (h *handler) status(w http.ResponseWriter, r *http.Request, s Session) {
	q := r.URL.Query()
	if q.Get("userId") != s.UserID {
		w.WriteHeader(403)
		return
	}
	linked, ok, err := h.cfg.Vault.Load(r.Context(), s.Member)
	if err != nil {
		w.WriteHeader(503)
		return
	}
	name := ""
	if ok && h.providers[linked.Provider] != nil && strings.EqualFold(linked.Address, s.VerifiedEmail) {
		name = linked.Provider
	}
	recipient := ""
	if id := q.Get("recipientId"); id != "" {
		if address, found := h.cfg.Recipient(r.Context(), Member{WorkspaceID: s.WorkspaceID, UserID: id}); found && valid(address) {
			recipient = address
		}
	}
	var directory map[string]string
	if h.cfg.Directory != nil {
		directory, err = h.cfg.Directory(r.Context(), s.Member)
		if err != nil {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
	}
	var contacts []string
	if h.cfg.Contacts != nil {
		if addresses, err := h.cfg.Contacts(r.Context(), s.Member); err == nil {
			for _, address := range addresses {
				if valid(address) {
					contacts = append(contacts, address)
				}
			}
		}
	}
	var providers []string
	for _, p := range []string{"google", "microsoft"} {
		if h.providers[p] != nil {
			providers = append(providers, p)
		}
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"userId": s.UserID, "email": s.VerifiedEmail, "recipient": recipient, "directory": directory, "contacts": contacts, "providers": providers, "connected": name})
}

func (h *handler) connect(w http.ResponseWriter, r *http.Request, s Session) {
	name := r.PostFormValue("provider")
	p := h.providers[name]
	if p == nil || r.PostFormValue("userId") != s.UserID {
		w.WriteHeader(403)
		return
	}
	state, verifier := oauth2.GenerateVerifier(), oauth2.GenerateVerifier()
	now := time.Now()
	h.mu.Lock()
	for key, tx := range h.pending {
		if !now.Before(tx.expires) || tx.login == s.LoginID && tx.member == s.Member {
			delete(h.pending, key)
		}
	}
	h.pending[state] = attempt{s.Member, name, verifier, s.VerifiedEmail, s.LoginID, now.Add(10 * time.Minute)}
	h.mu.Unlock()
	options := []oauth2.AuthCodeOption{oauth2.S256ChallengeOption(verifier), oauth2.SetAuthURLParam("login_hint", s.VerifiedEmail)}
	if name == "google" {
		options = append(options, oauth2.AccessTypeOffline, oauth2.SetAuthURLParam("prompt", "consent"))
	}
	http.Redirect(w, r, p.AuthCodeURL(state, options...), http.StatusSeeOther)
}

func (h *handler) callback(w http.ResponseWriter, r *http.Request, s Session) {
	q := r.URL.Query()
	defer h.lock(s.Member)()
	key := q.Get("state")
	h.mu.Lock()
	tx, ok := h.pending[key]
	delete(h.pending, key)
	h.mu.Unlock()
	if !ok || tx.login != s.LoginID || tx.member != s.Member || tx.address != s.VerifiedEmail ||
		!time.Now().Before(tx.expires) || r.URL.Path != Prefix+tx.provider+"/callback" || q.Get("code") == "" || q.Has("error") {
		http.Error(w, "Authorization canceled or expired. Try connecting again.", 400)
		return
	}
	ctx := r.Context()
	token, err := h.providers[tx.provider].Exchange(ctx, q.Get("code"), oauth2.VerifierOption(tx.verifier))
	if err != nil || !token.Valid() {
		http.Error(w, "Could not authorize this account.", 502)
		return
	}
	subject, ok := h.identity(ctx, tx.provider, token, s.VerifiedEmail)
	if !ok {
		http.Error(w, "Connect your verified workspace email account.", 403)
		return
	}
	if fresh, active := h.cfg.Session(r); !active || fresh != s {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	linked := Connection{Provider: tx.provider, Address: s.VerifiedEmail, Subject: subject, Token: *token}
	old, exists, err := h.cfg.Vault.Load(ctx, s.Member)
	if err != nil {
		w.WriteHeader(503)
		return
	}
	if exists {
		// Reauthorization may refresh the grant, never replace a managed mailbox.
		if old.Provider != linked.Provider || old.Subject != linked.Subject || !strings.EqualFold(old.Address, linked.Address) {
			http.Error(w, "Contact your workspace administrator to change email accounts.", http.StatusConflict)
			return
		}
		linked.Watch = old.Watch
	}
	if h.cfg.Vault.Save(ctx, s.Member, linked) != nil {
		w.WriteHeader(503)
		return
	}
	nonce := oauth2.GenerateVerifier()
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; script-src 'nonce-"+nonce+"'")
	io.WriteString(w, `<!doctype html><title>Email connected</title>Workspace email connected. You can close this tab.<script nonce="`+nonce+`">window.close()</script>`)
}

const (
	maxEnvelope  = 128 << 10
	maxFiles     = 5
	maxFileBytes = 2 << 20
)

type attachment struct {
	Name    string
	Content []byte
}

func validFiles(files []attachment, size int64) bool {
	if len(files) > maxFiles {
		return false
	}
	total := 0
	for _, file := range files {
		if file.Content == nil || strings.TrimSpace(file.Name) == "" || len(file.Name) > 255 ||
			strings.ContainsAny(file.Name, "/\\") || strings.IndexFunc(file.Name, func(r rune) bool { return r < 32 || r == 127 }) >= 0 {
			return false
		}
		total += len(file.Content)
		size -= int64(base64.StdEncoding.EncodedLen(len(file.Content)))
	}
	return total <= maxFileBytes && size <= maxEnvelope
}

type recipient struct{ RecipientID, To string }
type message struct {
	UserID, RecipientID, To, Subject, Body string
	Recipients                             []recipient
	Attachments                            []attachment
	addresses                              []string
}

func (h *handler) send(w http.ResponseWriter, r *http.Request, s Session) {
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	var m message
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if kind != "application/json" || d.Decode(&m) != nil || d.Decode(new(any)) != io.EOF ||
		!validFiles(m.Attachments, d.InputOffset()) ||
		strings.TrimSpace(m.Subject) == "" || strings.ContainsAny(m.Subject, "\r\n\x00") ||
		len([]rune(m.Subject)) > 180 || strings.TrimSpace(m.Body) == "" || len([]rune(m.Body)) > 16000 {
		w.WriteHeader(400)
		return
	}
	if m.To != "" || m.RecipientID != "" {
		if m.Recipients != nil {
			w.WriteHeader(400)
			return
		}
		m.Recipients = []recipient{{To: m.To, RecipientID: m.RecipientID}}
	}
	if len(m.Recipients) == 0 {
		w.WriteHeader(400)
		return
	}
	for _, target := range m.Recipients {
		if (target.To == "") == (target.RecipientID == "") || target.To != "" && !valid(target.To) {
			w.WriteHeader(400)
			return
		}
	}
	if m.UserID != s.UserID {
		w.WriteHeader(403)
		return
	}
	ctx := r.Context()
	defer h.lock(s.Member)()
	linked, status := h.account(ctx, s, true)
	if status != 0 {
		w.WriteHeader(status)
		return
	}
	// Resolve the entire envelope before sending a single provider request.
	seen := make(map[string]bool)
	for _, target := range m.Recipients {
		address := target.To
		if target.RecipientID != "" {
			var found bool
			address, found = h.cfg.Recipient(ctx, Member{WorkspaceID: s.WorkspaceID, UserID: target.RecipientID})
			if !found || !valid(address) {
				w.WriteHeader(403)
				return
			}
		}
		key := strings.ToLower(address)
		if !seen[key] {
			seen[key] = true
			m.addresses = append(m.addresses, address)
		}
	}
	// Check membership again after any network round trips.
	fresh, ok := h.cfg.Session(r)
	if !ok || fresh != s {
		w.WriteHeader(403)
		return
	}
	if !h.deliver(ctx, linked.Provider, &linked.Token, s.VerifiedEmail, m) {
		w.WriteHeader(502)
		return
	}
	if h.events != nil {
		h.events.sent(s.Member)
	}
	w.WriteHeader(http.StatusAccepted)
}
