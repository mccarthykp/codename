package relay

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"regexp"
	"strings"

	bolt "go.etcd.io/bbolt"
)

// BindingSettings contains overrides only. Missing actions have no shortcut.
// Revision prevents a stale browser from replacing newer edits.
type BindingSettings struct {
	Revision  uint64         `json:"revision"`
	Overrides map[string]any `json:"overrides"`
}

var bindingKey = regexp.MustCompile(`^(?:[^+a-z\s\p{C}\p{Z}]|[A-Z][A-Za-z0-9]{1,31})$`)

func validChord(chord string) bool {
	if len(chord) == 0 || len(chord) > 128 {
		return false
	}
	keys, mod := strings.CutPrefix(chord, "Mod+")
	keys = strings.TrimPrefix(keys, "Alt+")
	keys = strings.TrimPrefix(keys, "Shift+")
	if mod && strings.Contains(keys, "+") {
		return false
	}
	seen := make(map[string]bool)
	for key := range strings.SplitSeq(keys, "+") {
		switch key {
		case "Mod", "Alt", "Shift", "Meta", "Control", "Ctrl", "Command", "Cmd", "AltGraph", "Tab", "Escape":
			return false
		}
		if seen[key] || !bindingKey.MatchString(key) {
			return false
		}
		seen[key] = true
	}
	return true
}

func bindingAction(id string) bool {
	switch id {
	case "notifications", "agent", "preferences", "messages", "sidebar", "guide", "search", "preferred", "unread", "sort", "filter":
		return true
	}
	return false
}

func (settings BindingSettings) valid() bool {
	if settings.Overrides == nil {
		return false
	}
	seen := make(map[string]bool)
	for action, value := range settings.Overrides {
		if action == "modes" {
			modes, ok := value.(map[string]any)
			if !ok {
				return false
			}
			for id, trigger := range modes {
				chord, ok := settings.Overrides[id].(string)
				if !ok {
					return false
				}
				switch trigger {
				case "Press":
				case "Hold", "Release":
					if strings.HasPrefix(chord, "Mod+") {
						return false
					}
				default:
					return false
				}
			}
			continue
		}
		chord, ok := value.(string)
		if !bindingAction(action) || !ok || seen[chord] || !validChord(chord) {
			return false
		}
		seen[chord] = true
	}
	return true
}

func (h *handler) bindings(w http.ResponseWriter, r *http.Request, s Session) {
	if r.Method == "GET" {
		settings, err := h.Store.Bindings(r.Context(), s.Member)
		if err != nil {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		respond(w, settings)
		return
	}
	if media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); media != "application/json" {
		w.WriteHeader(http.StatusUnsupportedMediaType)
		return
	}
	var next BindingSettings
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
	dec.DisallowUnknownFields()
	if dec.Decode(&next) != nil || dec.Decode(new(any)) != io.EOF || !next.valid() {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if current, ok := h.authorize(r); !ok || current != s {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	err := h.Store.SaveBindings(r.Context(), s.Member, next)
	switch {
	case errors.Is(err, ErrConflict):
		w.WriteHeader(http.StatusConflict)
	case err != nil:
		w.WriteHeader(http.StatusServiceUnavailable)
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

// Private member preferences never enter the chat log or its delivery stream.
func readBindings(tx *bolt.Tx, m Member) (BindingSettings, error) {
	current := BindingSettings{Overrides: map[string]any{}}
	if bucket := tx.Bucket(workspace(m)); bucket != nil {
		if raw := bucket.Get([]byte("bindings:" + m.UserID)); raw != nil {
			if err := json.Unmarshal(raw, &current); err != nil {
				return BindingSettings{}, err
			}
		}
	}
	// Omit retired actions without resetting the member's other shortcuts or revision.
	modes, _ := current.Overrides["modes"].(map[string]any)
	for action := range current.Overrides {
		if action != "modes" && !bindingAction(action) {
			delete(current.Overrides, action)
			delete(modes, action)
		}
	}
	return current, nil
}

func (s *Store) Bindings(ctx context.Context, m Member) (BindingSettings, error) {
	if !memberID.MatchString(m.WorkspaceID) || !memberID.MatchString(m.UserID) {
		return BindingSettings{}, ErrInvalid
	}
	var result BindingSettings
	err := s.shards[route(m.WorkspaceID, m.UserID, m.UserID, s.Shards())].View(func(tx *bolt.Tx) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		var err error
		result, err = readBindings(tx, m)
		return err
	})
	return result, err
}

func (s *Store) SaveBindings(ctx context.Context, m Member, next BindingSettings) error {
	if !memberID.MatchString(m.WorkspaceID) || !memberID.MatchString(m.UserID) || !next.valid() {
		return ErrInvalid
	}
	return s.shards[route(m.WorkspaceID, m.UserID, m.UserID, s.Shards())].Update(func(tx *bolt.Tx) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		current, err := readBindings(tx, m)
		if err != nil {
			return err
		}
		if current.Revision != next.Revision {
			return ErrConflict
		}
		next.Revision++
		raw, err := json.Marshal(next)
		if err != nil {
			return err
		}
		bucket, err := tx.CreateBucketIfNotExists(workspace(m))
		if err != nil {
			return err
		}
		return bucket.Put([]byte("bindings:"+m.UserID), raw)
	})
}
