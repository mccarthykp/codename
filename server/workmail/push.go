package workmail

import (
	"context"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"

	"codename/server/delivery"

	"github.com/coreos/go-oidc/v3/oidc"
)

// PushConfig enables notifications only for the configured providers. Each
// workspace uses a dedicated HTTPS origin and a matching handler instance.
type PushConfig struct {
	Google    *PubSub
	Microsoft bool
}
type PubSub struct {
	Topic, Subscription, ServiceAccount string
}

type eventHub struct {
	mu       sync.Mutex
	byMember map[Member]map[*listener]bool
	byWatch  map[watchKey]map[*listener]bool
	tenant   string
	google   *PubSub
	verifier *oidc.IDTokenVerifier
}
type watchKey struct{ provider, id string }
type listener struct {
	key             watchKey
	secret, subject string
	changed         delivery.Signal
	cancel          context.CancelFunc
}

var pubsubEncoding = strings.NewReplacer("+", "-", "/", "_")
var topicName = regexp.MustCompile(`^projects/[^/\s]+/topics/[^/\s]+$`)
var subName = regexp.MustCompile(`^projects/[^/\s]+/subscriptions/[^/\s]+$`)

func newEventHub(cfg Config, client *http.Client) (*eventHub, error) {
	if !cfg.ReadMail || cfg.WorkspaceID == "" || cfg.Push.Google == nil && !cfg.Push.Microsoft {
		return nil, errors.New("mail push requires a fixed workspace, read access and an enabled provider")
	}
	hub := &eventHub{
		byMember: make(map[Member]map[*listener]bool),
		byWatch:  make(map[watchKey]map[*listener]bool),
	}
	if cfg.Push.Microsoft {
		hub.tenant = cfg.Clients["microsoft"].Tenant
		if hub.tenant == "" {
			return nil, errors.New("Graph webhooks require the workspace's Microsoft client")
		}
	}
	if g := cfg.Push.Google; g != nil {
		if cfg.Clients["google"].ID == "" || !topicName.MatchString(g.Topic) || !subName.MatchString(g.Subscription) ||
			!valid(g.ServiceAccount) || !strings.HasSuffix(g.ServiceAccount, ".gserviceaccount.com") {
			return nil, errors.New("Gmail push requires a Google client, Pub/Sub topic, subscription and push service account")
		}
		hub.google = g
		keys := oidc.NewRemoteKeySet(oidc.ClientContext(context.Background(), client), "https://www.googleapis.com/oauth2/v3/certs")
		hub.verifier = oidc.NewVerifier("https://accounts.google.com", keys, &oidc.Config{
			ClientID: cfg.Origin + Prefix + "google/push", SupportedSigningAlgs: []string{oidc.RS256},
		})
	}
	return hub, nil
}

func (e *eventHub) enabled(provider string) bool {
	return e != nil && (provider == "google" && e.google != nil || provider == "microsoft" && e.tenant != "")
}

func (e *eventHub) register(member Member, l *listener) func() {
	e.mu.Lock()
	defer e.mu.Unlock()
	if len(e.byMember[member]) >= 8 {
		return nil
	}
	if e.byMember[member] == nil {
		e.byMember[member] = make(map[*listener]bool)
	}
	if e.byWatch[l.key] == nil {
		e.byWatch[l.key] = make(map[*listener]bool)
	}
	e.byMember[member][l] = true
	e.byWatch[l.key][l] = true
	return func() {
		e.mu.Lock()
		defer e.mu.Unlock()
		delete(e.byMember[member], l)
		delete(e.byWatch[l.key], l)
		if len(e.byMember[member]) == 0 {
			delete(e.byMember, member)
		}
		if len(e.byWatch[l.key]) == 0 {
			delete(e.byWatch, l.key)
		}
	}
}

// Collapse bursts for slow clients. Notifications never carry message bodies,
// addresses, access tokens or even message IDs.
func (l *listener) signal() { l.changed.Notify() }

func (e *eventHub) sent(member Member) {
	e.mu.Lock()
	defer e.mu.Unlock()
	for l := range e.byMember[member] {
		l.signal()
	}
}

func (e *eventHub) closeMember(member Member) {
	e.mu.Lock()
	defer e.mu.Unlock()
	for l := range e.byMember[member] {
		l.cancel()
	}
}

func pushJSON(w http.ResponseWriter, r *http.Request, out any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 512<<10))
	if dec.Decode(out) != nil || dec.Decode(new(any)) != io.EOF {
		w.WriteHeader(http.StatusBadRequest)
		return false
	}
	return true
}

func (e *eventHub) googlePush(w http.ResponseWriter, r *http.Request) {
	if e.google == nil {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	raw, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || raw == "" || len(raw) > 8192 {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	token, err := e.verifier.Verify(r.Context(), raw)
	var claims struct {
		Email    string
		Verified bool `json:"email_verified"`
	}
	if err != nil || token.Subject == "" || token.Claims(&claims) != nil || !claims.Verified || claims.Email != e.google.ServiceAccount {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	var body struct {
		Subscription string
		Message      struct{ Data string }
	}
	if !pushJSON(w, r, &body) {
		return
	}
	if body.Subscription != e.google.Subscription {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	payload, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(pubsubEncoding.Replace(body.Message.Data), "="))
	var data struct {
		EmailAddress string
		HistoryID    json.Number
	}
	if err != nil || json.Unmarshal(payload, &data) != nil || !valid(data.EmailAddress) || data.HistoryID == "" {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	key := watchKey{"google", strings.ToLower(data.EmailAddress)}
	e.mu.Lock()
	for l := range e.byWatch[key] {
		l.signal()
	}
	e.mu.Unlock()
	w.WriteHeader(http.StatusNoContent)
}

func (e *eventHub) microsoftPush(w http.ResponseWriter, r *http.Request) {
	if e.tenant == "" {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	if challenge := r.URL.Query().Get("validationToken"); challenge != "" && len(challenge) <= 4096 {
		// Graph verifies ownership before it issues a subscription ID.
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		io.WriteString(w, challenge)
		return
	}
	var body struct {
		Value []struct{ SubscriptionID, ClientState, TenantID, Resource string }
	}
	if !pushJSON(w, r, &body) {
		return
	}
	if len(body.Value) == 0 {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	status := http.StatusAccepted
	e.mu.Lock()
	for _, n := range body.Value {
		if n.SubscriptionID == "" || n.ClientState == "" || !strings.EqualFold(e.tenant, n.TenantID) {
			status = http.StatusForbidden
			continue
		}
		// Offline/expired subscriptions have no listeners. A later login
		// performs an authenticated catch-up directly against the mailbox.
		for l := range e.byWatch[watchKey{"microsoft", n.SubscriptionID}] {
			prefix := "users/" + strings.ToLower(l.subject) + "/messages/"
			if subtle.ConstantTimeCompare([]byte(l.secret), []byte(n.ClientState)) != 1 ||
				!strings.HasPrefix(strings.ToLower(n.Resource), prefix) {
				status = http.StatusForbidden
				continue
			}
			l.signal()
		}
	}
	e.mu.Unlock()
	w.WriteHeader(status)
}
