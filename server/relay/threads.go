package relay

import (
	"context"
	"encoding/json"
	"io"
	"mime"
	"net/http"

	bolt "go.etcd.io/bbolt"
)

// A private projection of shared history. No action here changes a chat
// record, attachment, recipient's receipt, or another member's preferences.
type ThreadFlags struct {
	Pinned  bool  `json:"pinned,omitempty"`
	Muted   bool  `json:"muted,omitempty"`
	Unread  bool  `json:"unread,omitempty"`
	Cleared int64 `json:"cleared,omitempty"`
}
type ThreadSettings struct {
	Revision uint64                 `json:"revision"`
	Threads  map[string]ThreadFlags `json:"threads"`
}
type ThreadChange struct {
	Peer    string `json:"peer"`
	Action  string `json:"action"`
	Through int64  `json:"through,omitempty"`
}

func (c ThreadChange) valid() bool {
	if c.Peer != "" && !validUser(c.Peer) && !groupID.MatchString(c.Peer) {
		return false
	}
	if c.Action == "delete" {
		return c.Through > 0 && c.Through < 1<<53
	}
	if c.Through != 0 {
		return false
	}
	switch c.Action {
	case "readAll":
		return c.Peer == ""
	case "read", "unread", "pin", "unpin", "mute", "unmute":
		return true
	}
	return false
}

func (h *handler) updateThread(w http.ResponseWriter, r *http.Request, s Session) {
	if media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); media != "application/json" {
		w.WriteHeader(http.StatusUnsupportedMediaType)
		return
	}
	var c ThreadChange
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048))
	dec.DisallowUnknownFields()
	if dec.Decode(&c) != nil || dec.Decode(new(any)) != io.EOF || !c.valid() {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if current, ok := h.authorize(r); !ok || current != s {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	settings, err := h.Store.UpdateThread(r.Context(), s.Member, c)
	if err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	h.Bus.Publish(s.Member)
	respond(w, settings)
}

func readThreads(b *bolt.Bucket) (*ThreadSettings, error) {
	settings := ThreadSettings{Revision: b.Sequence(), Threads: map[string]ThreadFlags{}}
	err := b.ForEach(func(key, raw []byte) error {
		var flags ThreadFlags
		if err := json.Unmarshal(raw, &flags); err != nil {
			return err
		}
		settings.Threads[string(key[1:])] = flags
		return nil
	})
	return &settings, err
}

// The sequence check keeps ordinary message delivery independent of list size.
func (s *Store) ThreadSettings(ctx context.Context, m Member, after uint64) (*ThreadSettings, error) {
	var settings *ThreadSettings
	err := s.shards[route(m.WorkspaceID, m.UserID, m.UserID, s.Shards())].View(func(tx *bolt.Tx) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		space := tx.Bucket(workspace(m))
		if space == nil {
			return nil
		}
		b := space.Bucket([]byte("threads:" + m.UserID))
		if b == nil || b.Sequence() <= after {
			return nil
		}
		var err error
		settings, err = readThreads(b)
		return err
	})
	return settings, err
}

func (s *Store) UpdateThread(ctx context.Context, m Member, c ThreadChange) (*ThreadSettings, error) {
	if !memberID.MatchString(m.WorkspaceID) || !validUser(m.UserID) || !c.valid() {
		return nil, ErrInvalid
	}
	var settings *ThreadSettings
	err := s.shards[route(m.WorkspaceID, m.UserID, m.UserID, s.Shards())].Update(func(tx *bolt.Tx) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		space, err := tx.CreateBucketIfNotExists(workspace(m))
		if err != nil {
			return err
		}
		b, err := space.CreateBucketIfNotExists([]byte("threads:" + m.UserID))
		if err != nil {
			return err
		}
		settings, err = readThreads(b)
		if err != nil {
			return err
		}
		save := func(id string, flags ThreadFlags) error {
			// Prefix the key because skill announcements have an empty peer ID.
			key := []byte(":" + id)
			if flags == (ThreadFlags{}) {
				delete(settings.Threads, id)
				return b.Delete(key)
			}
			settings.Threads[id] = flags
			raw, err := json.Marshal(flags)
			if err != nil {
				return err
			}
			return b.Put(key, raw)
		}
		if c.Action == "readAll" {
			for peer, v := range settings.Threads {
				if v.Unread {
					v.Unread = false
					if err := save(peer, v); err != nil {
						return err
					}
				}
			}
		} else {
			v := settings.Threads[c.Peer]
			switch c.Action {
			case "read", "unread":
				v.Unread = c.Action == "unread"
			case "pin", "unpin":
				v.Pinned = c.Action == "pin"
			case "mute", "unmute":
				v.Muted = c.Action == "mute"
			case "delete":
				v = ThreadFlags{Cleared: max(c.Through, v.Cleared)}
			}
			if err := save(c.Peer, v); err != nil {
				return err
			}
		}
		settings.Revision, err = b.NextSequence()
		return err
	})
	return settings, err
}
