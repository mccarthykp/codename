//go:build !norelay

package relay

import (
	"bytes"
	"context"
	"encoding/json"
	"slices"
	"strings"

	bolt "go.etcd.io/bbolt"
)

// One stored snapshot per message. Readers is private to storage; each recipient
// sees only their own read flag. Legacy direct records decode without migration.
type storedMessage struct {
	Message
	Readers []string `json:"readBy,omitempty"`
}

func (msg storedMessage) forUser(user string) Message {
	out := msg.Message
	if msg.GroupID != "" {
		// Roster updates are history only, including older persisted additions.
		out.Read = msg.Deleted || msg.AddedID != "" || msg.SenderID == user || slices.Contains(msg.Readers, user)
		out.UserID = user
		if msg.SenderID == user {
			out.UserID = msg.GroupID
		}
	}
	return out
}

func participants(b *bolt.Bucket, user, group string) ([]string, error) {
	if b == nil {
		return nil, ErrDenied
	}
	var members []string
	if json.Unmarshal(b.Get([]byte(group)), &members) != nil || !slices.Contains(members, user) {
		return nil, ErrDenied
	}
	return members, nil
}

func (s *Store) Participants(ctx context.Context, m Member, group string) ([]string, error) {
	if !groupID.MatchString(group) {
		return nil, ErrDenied
	}
	shard := route(m.WorkspaceID, m.UserID, group, len(s.shards))
	var members []string
	err := s.shards[shard].View(func(tx *bolt.Tx) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		var err error
		members, err = participants(tx.Bucket(workspace(m)), m.UserID, group)
		return err
	})
	return members, err
}

// Keep names separate from the original roster so existing groups can be
// opened without a migration.
func nameKey(group string) []byte { return []byte("name:" + group) }

// Private snapshots share a prefix per message, so file cleanup can check
// whether another former member still has a copy without scanning history.
func historyKey(id, user string) []byte { return []byte("left:" + id + ":" + user) }

func saveRoster(b *bolt.Bucket, group string, members []string) error {
	data, err := json.Marshal(members)
	if err != nil {
		return err
	}
	return b.Put([]byte(group), data)
}

func (msg *storedMessage) setGroup(group, name string, members []string) {
	msg.GroupID, msg.UserID, msg.Participants, msg.GroupName = group, group, members, name
}

// Store the departing user's projected history separately. Later edits,
// reactions and membership changes only update the live message. Give the
// snapshot a fresh cursor so connected clients also switch to read-only.
func freezeMessage(b *bolt.Bucket, user string, msg storedMessage) error {
	frozen := msg.forUser(user)
	frozen.Left, frozen.Read = true, true
	version, err := b.NextSequence()
	if err != nil {
		return err
	}
	frozen.Version = version
	data, err := json.Marshal(frozen)
	if err != nil {
		return err
	}
	if err := b.Put(historyKey(msg.ID, user), data); err != nil {
		return err
	}
	return indexMessage(b, user, &frozen, msg.Version)
}

// A member rejoining a group receives one live copy of each message. Remove
// the private copy and its delivery cursor before saving the new roster.
func clearFrozenMessage(b *bolt.Bucket, user string, live *Message) error {
	key := historyKey(live.ID, user)
	data := b.Get(key)
	if data == nil {
		return nil
	}
	var old Message
	if err := json.Unmarshal(data, &old); err != nil {
		return err
	}
	if err := b.Bucket(stream(user)).Delete(number(old.Version)); err != nil {
		return err
	}
	if err := b.Delete(key); err != nil {
		return err
	}
	if live.Deleted {
		return releaseFiles(b, &old)
	}
	return nil
}

// File bytes are immutable. Live history and private snapshots share the
// same bytes until the final reference disappears.
func releaseFiles(b *bolt.Bucket, msg *Message) error {
	if len(msg.Attachments) == 0 {
		return nil
	}
	prefix := historyKey(msg.ID, "")
	cur := b.Cursor()
	for k, data := cur.Seek(prefix); bytes.HasPrefix(k, prefix); k, data = cur.Next() {
		// Departures after a deletion only retain the placeholder.
		var old struct{ Attachments []string }
		if err := json.Unmarshal(data, &old); err != nil {
			return err
		}
		if len(old.Attachments) != 0 {
			return nil
		}
	}
	for _, id := range msg.Attachments {
		if err := b.Delete([]byte("n:" + id)); err != nil {
			return err
		}
		if err := b.Delete([]byte("f:" + id)); err != nil {
			return err
		}
	}
	return nil
}

// Collect matching IDs before rewriting any participant's stream.
func historyIDs(ctx context.Context, b *bolt.Bucket, user, peer string) ([]string, error) {
	idx := b.Bucket(stream(user))
	if idx == nil {
		return nil, nil
	}
	var ids []string
	err := idx.ForEach(func(_, id []byte) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		msg, err := lookup(b, string(id))
		if err != nil {
			return err
		}
		if !msg.Left && msg.belongsTo(user, peer) {
			ids = append(ids, msg.ID)
		}
		return nil
	})
	return ids, err
}

// Membership, name, history and stream cursors change in one transaction on
// the group's shard. No group change can involve a direct conversation.
func updateGroup(ctx context.Context, b *bolt.Bucket, user string, c Command, members []string) ([]string, error) {
	if len(members) < 3 {
		return nil, ErrDenied
	}
	var removed string
	switch c.Action {
	case "add":
		if slices.Contains(members, c.MemberID) {
			return nil, ErrDenied
		}
		members = append(members, c.MemberID)
	case "leave", "remove":
		removed = c.MemberID
		if c.Action == "leave" {
			removed = user
		}
		i := slices.Index(members, removed)
		if len(members) <= 3 || i < 0 {
			return nil, ErrDenied
		}
		members = slices.Delete(members, i, i+1)
	case "rename":
		if err := b.Put(nameKey(c.Peer), []byte(strings.TrimSpace(c.Text))); err != nil {
			return nil, err
		}
	}
	if c.Action != "rename" {
		if err := saveRoster(b, c.Peer, members); err != nil {
			return nil, err
		}
	}

	ids, err := historyIDs(ctx, b, user, c.Peer)
	if err != nil {
		return nil, err
	}
	name := string(b.Get(nameKey(c.Peer)))
	for _, id := range ids {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		msg, err := lookup(b, id)
		if err != nil {
			return nil, err
		}
		msg.setGroup(c.Peer, name, members)
		if c.Action == "add" {
			if err := clearFrozenMessage(b, c.MemberID, &msg.Message); err != nil {
				return nil, err
			}
			// The invitee receives history without a flood of new-message alerts.
			msg.Readers = append(msg.Readers, c.MemberID)
		}
		if removed != "" {
			if err := freezeMessage(b, removed, msg); err != nil {
				return nil, err
			}
			if i := slices.Index(msg.Readers, removed); i >= 0 {
				msg.Readers = slices.Delete(msg.Readers, i, i+1)
			}
		}
		if err := save(b, &msg); err != nil {
			return nil, err
		}
	}
	return members, nil
}
