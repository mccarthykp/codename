//go:build !norelay

package relay

import (
	"context"
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"codename/api/internal/delivery"
)

const Prefix = "/api/relay/"

type handler struct {
	Config
	host    string
	uploads chan struct{}
}

// Routes registers Relay only when the host supplies a complete configuration.
func (cfg Config) Routes() (map[string]http.Handler, error) {
	h, err := New(cfg)
	if err != nil {
		return nil, err
	}
	return map[string]http.Handler{Prefix: h}, nil
}

func New(cfg Config) (http.Handler, error) {
	origin, err := url.Parse(cfg.Origin)
	if err != nil || origin.Host == "" || origin.User != nil || cfg.Origin != origin.Scheme+"://"+origin.Host ||
		(origin.Scheme != "https" && !(origin.Scheme == "http" && (origin.Hostname() == "127.0.0.1" || origin.Hostname() == "localhost"))) ||
		cfg.Session == nil || cfg.Active == nil || cfg.Store == nil || cfg.Store.Shards() < 1 || cfg.Store.Shards() > 128 {
		return nil, errors.New("Relay requires a pinned origin, sessions, directory and storage")
	}
	if cfg.Bus == nil {
		cfg.Bus = &delivery.Hub{}
	}
	return &handler{cfg, origin.Host, make(chan struct{}, 4)}, nil
}

func (h *handler) authorize(r *http.Request) (Session, bool) {
	s, ok := h.Session(r)
	return s, ok && s.LoginID != "" && validUser(s.UserID) && memberID.MatchString(s.WorkspaceID) &&
		s.UserID == r.URL.Query().Get("userId") && s.WorkspaceID == r.URL.Query().Get("workspaceId") && h.Active(r.Context(), s.Member)
}

func (h *handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	origin := r.Header.Get("Origin")
	if r.Host != h.host || len(r.Header.Values("Origin")) > 1 || (origin != "" || r.Method != "GET" || r.URL.Path == Prefix+"events") && origin != h.Origin {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	s, ok := h.authorize(r)
	if !ok {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	switch {
	case r.Method == "PUT" && r.URL.Path == Prefix+"threads":
		h.updateThread(w, r, s)
	case (r.Method == "GET" || r.Method == "PUT") && r.URL.Path == Prefix+"bindings":
		h.bindings(w, r, s)
	case r.Method == "GET" && r.URL.Path == Prefix+"session":
		respond(w, map[string]any{"workspaceId": s.WorkspaceID, "userId": s.UserID, "shards": h.Store.Shards()})
	case r.Method == "GET" && r.URL.Path == Prefix+"events":
		h.events(w, r, s)
	case r.Method == "POST" && r.URL.Path == Prefix+"commands":
		h.write(w, r, s)
	case r.Method == "GET" && strings.HasPrefix(r.URL.Path, Prefix+"files/"):
		file, err := h.Store.Attachment(r.Context(), s.Member, strings.TrimPrefix(r.URL.Path, Prefix+"files/"))
		if err != nil {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		if current, ok := h.authorize(r); !ok || current != s {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": file.Name}))
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
		w.Header().Set("X-Relay-Name", url.PathEscape(file.Name))
		w.Header().Set("X-Relay-Type", http.DetectContentType(file.Data))
		_, _ = w.Write(file.Data)
	default:
		w.WriteHeader(http.StatusNotFound)
	}
}

func respond(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

const maxCommandBytes = 64 << 10

// Require a single, unambiguous JSON value for every browser write.
func decode(r io.Reader, target any) error {
	if jsonv2.UnmarshalRead(r, target, jsonv2.RejectUnknownMembers(true)) != nil {
		return ErrInvalid
	}
	return nil
}

func upload(r *multipart.Reader, c *Command) error {
	p, err := r.NextPart()
	if err != nil || p.FormName() != "command" {
		return ErrInvalid
	}
	// Read one extra byte so a truncated JSON prefix cannot pass as the whole part.
	command := &io.LimitedReader{R: p, N: maxCommandBytes + 1}
	if decode(command, c) != nil || command.N == 0 || c.Action != "send" {
		return ErrInvalid
	}
	remaining := maxBytes
	for {
		p, err = r.NextPart()
		if err == io.EOF {
			return nil
		}
		if err != nil || p.FormName() != "file" || len(c.Files) >= maxFiles {
			return ErrInvalid
		}
		data, err := io.ReadAll(io.LimitReader(p, int64(remaining)+1))
		if err != nil || len(data) > remaining {
			return ErrInvalid
		}
		remaining -= len(data)
		c.Files = append(c.Files, File{p.FileName(), data})
	}
}

func (h *handler) write(w http.ResponseWriter, r *http.Request, s Session) {
	var c Command
	media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	switch media {
	case "application/json":
		if decode(http.MaxBytesReader(w, r.Body, maxCommandBytes), &c) != nil {
			w.WriteHeader(400)
			return
		}
	case "multipart/form-data":
		select {
		case h.uploads <- struct{}{}:
			defer func() { <-h.uploads }()
		default:
			w.WriteHeader(429)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, maxBytes+(128<<10))
		parts, err := r.MultipartReader()
		if err != nil || upload(parts, &c) != nil {
			w.WriteHeader(400)
			return
		}
	default:
		w.WriteHeader(http.StatusUnsupportedMediaType)
		return
	}
	if validate(s.Member, c) != nil {
		w.WriteHeader(400)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	audience := []string{s.UserID, c.Peer}
	if c.Action == "create" {
		audience = append([]string{s.UserID}, c.MemberIDs...)
	} else if groupID.MatchString(c.Peer) {
		members, err := h.Store.Participants(ctx, s.Member, c.Peer)
		if errors.Is(err, ErrDenied) && c.Action == "leave" {
			// A successful leave removes the caller from the roster. Allow
			// Commit to replay a lost receipt. An empty expected roster can
			// never authorize a fresh leave, even if the user rejoins now.
			members, err = []string{}, nil
		}
		if err != nil {
			if errors.Is(err, ErrDenied) {
				w.WriteHeader(403)
			} else {
				w.WriteHeader(503)
			}
			return
		}
		c.Expected = members
		audience = members
	}
	if c.Action == "add" && !slices.Contains(audience, c.MemberID) {
		audience = append(audience, c.MemberID)
	}
	// Groups with inactive accounts still allow read receipts and departures.
	// Signal the original roster to deliver the exiting member's private copy.
	if c.Action != "read" && c.Action != "remove" && c.Action != "leave" {
		for _, user := range audience {
			if user != s.UserID && !h.Active(ctx, Member{WorkspaceID: s.WorkspaceID, UserID: user}) {
				w.WriteHeader(403)
				return
			}
		}
	}
	if current, ok := h.authorize(r.WithContext(ctx)); !ok || current != s {
		w.WriteHeader(401)
		return
	}
	id, err := h.Store.Commit(ctx, s.Member, c)
	switch {
	case errors.Is(err, ErrInvalid):
		w.WriteHeader(400)
	case errors.Is(err, ErrDenied):
		w.WriteHeader(403)
	case errors.Is(err, ErrConflict):
		w.WriteHeader(409)
	case err != nil:
		w.WriteHeader(503)
	default:
		// Publish only after the transaction succeeds. Replaying a lost response
		// may signal twice, but no socket can read the same cursor twice.
		for _, user := range audience {
			h.Bus.Publish(Member{WorkspaceID: s.WorkspaceID, UserID: user})
		}
		respond(w, map[string]string{"id": id})
	}
}
