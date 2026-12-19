package workmail

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/coder/websocket"
	"golang.org/x/oauth2"
)

// Watch belongs in the same encrypted vault as the OAuth credentials. A watch
// survives a server restart. Only open Relay views keep subscriptions renewed.
type Watch struct {
	ID, Secret string
	Expires    time.Time
}

func (h *handler) watch(ctx context.Context, c Connection) (Watch, error) {
	if c.Provider == "google" {
		var result struct {
			Expiration int64 `json:"expiration,string"`
		}
		_, err := h.request(ctx, c, "POST", gmailAPI+"watch", map[string]any{
			"topicName": h.events.google.Topic, "labelIds": []string{"INBOX", "SENT"}, "labelFilterBehavior": "INCLUDE",
		}, &result)
		if err != nil {
			return Watch{}, err
		}
		return Watch{ID: strings.ToLower(c.Address), Expires: time.UnixMilli(result.Expiration).UTC()}, nil
	}

	const subscriptions = graphAPI + "subscriptions"
	var result struct {
		ID                 string
		ExpirationDateTime time.Time
	}
	expires := time.Now().UTC().Add(6 * 24 * time.Hour)
	old := c.Watch
	if tenant.MatchString(old.ID) && old.Secret != "" && time.Now().Before(old.Expires) {
		status, err := h.request(ctx, c, "PATCH", subscriptions+"/"+old.ID, map[string]any{"expirationDateTime": expires}, &result)
		if err == nil && result.ID == old.ID {
			return Watch{ID: old.ID, Secret: old.Secret, Expires: result.ExpirationDateTime}, nil
		}
		if status != http.StatusNotFound && status != http.StatusGone {
			return Watch{}, errProvider
		}
	}
	secret := oauth2.GenerateVerifier()
	_, err := h.request(ctx, c, "POST", subscriptions, map[string]any{
		"changeType": "created,updated,deleted", "resource": "users/" + c.Subject + "/messages",
		"notificationUrl": h.cfg.Origin + Prefix + "microsoft/push",
		"clientState":     secret, "expirationDateTime": expires,
	}, &result)
	if err != nil || !tenant.MatchString(result.ID) {
		return Watch{}, errProvider
	}
	return Watch{ID: result.ID, Secret: secret, Expires: result.ExpirationDateTime}, nil
}

// Disconnect always removes local access first. Provider cleanup is best effort
// because a user may already have revoked the grant through their provider.
func (h *handler) retire(ctx context.Context, m Member, c Connection) {
	if h.events == nil {
		return
	}
	h.events.closeMember(m)
	if !c.Token.Valid() || c.Watch.ID == "" {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	if c.Provider == "google" {
		h.request(ctx, c, "POST", gmailAPI+"stop", nil, nil)
	} else if c.Provider == "microsoft" && tenant.MatchString(c.Watch.ID) {
		h.request(ctx, c, "DELETE", graphAPI+"subscriptions/"+c.Watch.ID, nil, nil)
	}
}

// Subscribe after the upgrade, so a provider's callback validation round trip
// never delays the WebSocket handshake. Only the first tab registers a watch.
func (h *handler) subscribe(ctx context.Context, r *http.Request, s Session, l *listener) (Connection, func(), error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	ctx = context.WithValue(ctx, oauth2.HTTPClient, h.client)
	defer h.lock(s.Member)()
	c, status := h.account(ctx, s, false)
	if status != 0 || !h.events.enabled(c.Provider) {
		return Connection{}, nil, errProvider
	}
	if c.Watch.ID == "" || time.Until(c.Watch.Expires) < 24*time.Hour {
		c, status = h.account(ctx, s, true)
		if status != 0 {
			return Connection{}, nil, errProvider
		}
		watch, err := h.watch(ctx, c)
		if err != nil || time.Until(watch.Expires) < time.Hour {
			return Connection{}, nil, errProvider
		}
		c.Watch = watch
		if h.cfg.Vault.Save(ctx, s.Member, c) != nil {
			return Connection{}, nil, errProvider
		}
	}
	if !h.stillConnected(r.WithContext(ctx), s, c) {
		return Connection{}, nil, errProvider
	}
	l.key = watchKey{c.Provider, c.Watch.ID}
	l.secret = c.Watch.Secret
	l.subject = c.Subject
	remove := h.events.register(s.Member, l)
	if remove == nil {
		return Connection{}, nil, errProvider
	}
	return c, remove, nil
}

func (h *handler) serveEvents(w http.ResponseWriter, r *http.Request, s Session) {
	if r.Header.Get("Origin") != h.cfg.Origin || r.URL.Query().Get("userId") != s.UserID {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	c, status := h.account(r.Context(), s, false)
	if status != 0 || !h.events.enabled(c.Provider) {
		w.WriteHeader(http.StatusConflict)
		return
	}
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer conn.CloseNow()
	ctx, cancel := context.WithCancel(conn.CloseRead(r.Context()))
	defer cancel()
	l := &listener{changed: make(chan struct{}, 1), cancel: cancel}
	c, remove, err := h.subscribe(ctx, r, s, l)
	if err != nil {
		conn.Close(websocket.StatusTryAgainLater, "Mail events unavailable")
		return
	}
	defer remove()
	ping := time.NewTicker(30 * time.Second)
	defer ping.Stop()
	// Reconnect ahead of expiry. Renewal uses the same persisted subscription,
	// and closed tabs do not leave background workers running.
	renew := time.NewTimer(time.Until(c.Watch.Expires) - time.Hour)
	defer renew.Stop()
	for {
		changed := false
		select {
		case <-ctx.Done():
			return
		case <-renew.C:
			conn.Close(websocket.StatusServiceRestart, "Renew mail events")
			return
		case <-ping.C:
		case <-l.changed:
			changed = true
			select {
			case <-ctx.Done():
				return
			case <-time.After(400 * time.Millisecond):
			}
			select {
			case <-l.changed:
			default:
			}
		}
		check, stop := context.WithTimeout(ctx, 8*time.Second)
		if !h.stillConnected(r.WithContext(check), s, c) {
			stop()
			conn.Close(websocket.StatusPolicyViolation, "Workspace session ended")
			return
		}
		if changed {
			err = conn.Write(check, websocket.MessageText, []byte(`{"type":"mail.changed"}`))
		} else {
			err = conn.Ping(check)
		}
		stop()
		if err != nil {
			return
		}
	}
}
