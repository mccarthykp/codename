//go:build !norelay

package relay

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"codename/api/internal/resourceid"

	bolt "go.etcd.io/bbolt"
)

type Store struct{ shards []*bolt.DB }

func (s *Store) Shards() int { return len(s.shards) }
func (s *Store) Close() error {
	var result error
	for _, db := range s.shards {
		result = errors.Join(result, db.Close())
	}
	return result
}

// One fsynced database per shard. Refuse to silently remap an existing store
// or replace a missing shard. Open the directory only on a single writer host.
func Open(directory string, count int) (*Store, error) {
	if directory == "" || count < 1 || count > 128 {
		return nil, ErrInvalid
	}
	if err := os.MkdirAll(directory, 0700); err != nil {
		return nil, err
	}
	manifest := filepath.Join(directory, "relay.json")
	type layout struct {
		ID     string
		Count  int
		Schema int
	}
	var l layout
	data, err := os.ReadFile(manifest)
	fresh := os.IsNotExist(err)
	if fresh {
		id, err := resourceid.New()
		if err != nil {
			return nil, err
		}
		l = layout{id, count, 1}
		if files, err := filepath.Glob(filepath.Join(directory, "relay-*.db")); err != nil || len(files) > 0 {
			return nil, errors.New("missing Relay manifest")
		}
	} else if err != nil || json.Unmarshal(data, &l) != nil || l.ID == "" || l.Count != count || l.Schema != 1 {
		return nil, errors.New("incompatible Relay shard layout")
	}
	s := &Store{}
	ok := false
	defer func() {
		if !ok {
			_ = s.Close()
		}
	}()
	for i := range count {
		path := filepath.Join(directory, fmt.Sprintf("relay-%03d.db", i))
		if !fresh {
			if _, err := os.Stat(path); err != nil {
				return nil, err
			}
		}
		db, err := bolt.Open(path, 0600, &bolt.Options{Timeout: time.Second})
		if err != nil {
			return nil, err
		}
		s.shards = append(s.shards, db)
		key := []byte("layout")
		tag := fmt.Appendf(nil, "%s/%d/%d", l.ID, count, i)
		if err := db.Update(func(tx *bolt.Tx) error {
			if fresh {
				b, err := tx.CreateBucket(key)
				if err != nil {
					return err
				}
				return b.Put(key, tag)
			}
			if b := tx.Bucket(key); b == nil || !bytes.Equal(b.Get(key), tag) {
				return errors.New("wrong Relay shard")
			}
			return nil
		}); err != nil {
			return nil, err
		}
	}
	if fresh {
		data, _ := json.Marshal(l)
		if err := os.WriteFile(manifest, data, 0600); err != nil {
			return nil, err
		}
	}
	ok = true
	return s, nil
}

func workspace(m Member) []byte { return []byte("w:" + m.WorkspaceID) }
func stream(id string) []byte   { return []byte("u:" + id) }
func number(v uint64) []byte    { return binary.BigEndian.AppendUint64(nil, v) }
func lookup(bucket *bolt.Bucket, id string) (storedMessage, error) {
	var m storedMessage
	if bucket == nil {
		return m, ErrDenied
	}
	data := bucket.Get([]byte(id))
	if data == nil {
		return m, ErrDenied
	}
	err := json.Unmarshal(data, &m)
	return m, err
}

// The participant index is also the durable delivery queue. An edit replaces
// the previous index entry with the latest snapshot at a higher cursor.
func indexMessage(b *bolt.Bucket, user string, msg *Message, old uint64) error {
	idx, err := b.CreateBucketIfNotExists(stream(user))
	if err != nil {
		return err
	}
	if old != 0 {
		if err = idx.Delete(number(old)); err != nil {
			return err
		}
	}
	key := []byte(msg.ID)
	if msg.Left {
		key = historyKey(msg.ID, user)
	}
	return idx.Put(number(msg.Version), key)
}

func save(b *bolt.Bucket, msg *storedMessage) error {
	old := msg.Version
	version, err := b.NextSequence()
	if err != nil {
		return err
	}
	msg.Version = version
	if old == 0 {
		msg.Sequence = version
	}
	body, err := json.Marshal(msg)
	if err != nil {
		return err
	}
	if err = b.Put([]byte(msg.ID), body); err != nil {
		return err
	}
	audience := msg.Participants
	if msg.GroupID == "" {
		audience = []string{msg.SenderID, msg.UserID}
	}
	for _, id := range audience {
		if err = indexMessage(b, id, &msg.Message, old); err != nil {
			return err
		}
	}
	return nil
}

func toggle(m *Message, user, glyph string) error {
	for i, r := range m.Reactions {
		if r.Emoji != glyph {
			continue
		}
		j := slices.Index(r.Users, user)
		if j < 0 {
			m.Reactions[i].Users = append(r.Users, user)
		} else if len(r.Users) == 1 {
			m.Reactions = slices.Delete(m.Reactions, i, i+1)
		} else {
			m.Reactions[i].Users = slices.Delete(r.Users, j, j+1)
		}
		return nil
	}
	if len(m.Reactions) >= 128 {
		return ErrInvalid
	}
	m.Reactions = append(m.Reactions, Reaction{glyph, []string{user}})
	return nil
}

// Prepare the retry fingerprint before acquiring the writer. Frame each file
// separately so a different combination of metadata and content cannot match.
func fingerprint(c Command) []byte {
	h := sha256.New()
	_ = json.NewEncoder(h).Encode(c)
	for _, f := range c.Files {
		h.Write(number(uint64(len(f.Name))))
		h.Write([]byte(f.Name))
		h.Write(number(uint64(len(f.Data))))
		h.Write(f.Data)
	}
	return h.Sum(nil)
}

func (s *Store) Commit(ctx context.Context, m Member, c Command) (string, error) {
	if err := validate(m, c); err != nil {
		return "", err
	}
	owner := c.Peer
	if c.Action == "create" {
		// The creation command selects the shard, including on retries. No
		// direct conversation or its messages participate in group creation.
		owner = c.ID
	}
	shard := route(m.WorkspaceID, m.UserID, owner, len(s.shards))
	token := []byte("c:" + strconv.Itoa(len(m.UserID)) + ":" + m.UserID + ":" + c.ID)
	digest := fingerprint(c)
	var result string
	err := s.shards[shard].Update(func(tx *bolt.Tx) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		b, err := tx.CreateBucketIfNotExists(workspace(m))
		if err != nil {
			return err
		}
		if prior := b.Get(token); prior != nil {
			if !bytes.HasPrefix(prior, digest) {
				return ErrConflict
			}
			result = string(prior[len(digest):])
			return nil
		}
		var members []string
		if groupID.MatchString(c.Peer) {
			members, err = participants(b, m.UserID, c.Peer)
			if err != nil {
				return err
			}
			if c.Expected != nil && !slices.Equal(c.Expected, members) {
				return ErrConflict
			}
		}
		if c.Action == "create" {
			id, err := resourceid.New()
			if err != nil {
				return err
			}
			result = fmt.Sprintf("group:%d-%s", shard, id)
			members = append([]string{m.UserID}, c.MemberIDs...)
			if err := saveRoster(b, result, members); err != nil {
				return err
			}
		} else if c.changesGroup() {
			result = c.Peer
			members, err = updateGroup(ctx, b, m.UserID, c, members)
			if err != nil {
				return err
			}
		}
		if c.Action == "send" || c.Action == "add" || c.Action == "create" {
			if c.ReplyTo != "" {
				parent, err := lookup(b, c.ReplyTo)
				if err != nil || parent.ReplyTo != "" || parent.Deleted || parent.groupEvent() || !parent.belongsTo(m.UserID, c.Peer) {
					return ErrDenied
				}
			}
			now := time.Now().UTC().Truncate(time.Millisecond)
			if prior := b.Get([]byte("time")); len(prior) == 8 {
				last := time.UnixMilli(int64(binary.BigEndian.Uint64(prior))).UTC()
				if now.Before(last) {
					now = last
				}
			}
			if err := b.Put([]byte("time"), number(uint64(now.UnixMilli()))); err != nil {
				return err
			}
			id, err := resourceid.New()
			if err != nil {
				return err
			}
			msg := storedMessage{
				ID: fmt.Sprintf("rl-%d-%s", shard, id), SenderID: m.UserID, UserID: c.Peer,
				CreatedAt: now, Text: strings.TrimSpace(c.Text), ReplyTo: c.ReplyTo,
			}
			switch c.Action {
			case "create":
				msg.UserID, msg.CreatedGroup, msg.Text = result, true, "Created the group"
			case "add":
				msg.UserID, msg.AddedID, msg.Text = result, c.MemberID, "Member added"
			case "send":
				result = msg.ID
			}
			if members != nil {
				msg.setGroup(msg.UserID, string(b.Get(nameKey(msg.UserID))), members)
			}
			for i, file := range c.Files {
				id := msg.ID + "." + strconv.Itoa(i)
				if err := b.Put([]byte("n:"+id), []byte(file.Name)); err != nil {
					return err
				}
				if err := b.Put([]byte("f:"+id), file.Data); err != nil {
					return err
				}
				msg.Attachments = append(msg.Attachments, id)
			}
			if msg.Text == "" {
				msg.Text = strconv.Itoa(len(c.Files)) + " attachment"
				if len(c.Files) > 1 {
					msg.Text += "s"
				}
			}
			if err := save(b, &msg); err != nil {
				return err
			}
		} else {
			for _, id := range c.Targets {
				msg, err := lookup(b, id)
				if err != nil || !msg.belongsTo(m.UserID, c.Peer) || msg.groupEvent() && c.Action != "read" {
					return ErrDenied
				}
				switch c.Action {
				case "read":
					if msg.SenderID == m.UserID {
						return ErrDenied
					}
					if msg.forUser(m.UserID).Read {
						continue
					}
					if msg.GroupID == "" {
						msg.Read = true
					} else {
						msg.Readers = append(msg.Readers, m.UserID)
					}
				case "edit", "delete":
					if msg.SenderID != m.UserID || msg.Deleted {
						return ErrDenied
					}
					if c.Action == "edit" {
						msg.Edited = true
						msg.Text = strings.TrimSpace(c.Text)
					} else {
						// Keep files still referenced by a former member’s history.
						if err := releaseFiles(b, &msg.Message); err != nil {
							return err
						}
						msg.Attachments = nil
						// Preserve existing reactions. Later reaction commands are denied.
						msg.Read = true
						msg.Deleted = true
						msg.Edited = false
						msg.Text = "Message deleted"
					}
				case "react":
					if msg.Deleted {
						return ErrDenied
					}
					if err := toggle(&msg.Message, m.UserID, c.Emoji); err != nil {
						return err
					}
				default:
					return ErrInvalid
				}
				if err := save(b, &msg); err != nil {
					return err
				}
			}
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		return b.Put(token, append(digest, []byte(result)...))
	})
	return result, err
}

func (s *Store) Changes(ctx context.Context, m Member, shard int, after uint64, limit int) ([]Message, error) {
	if shard < 0 || shard >= len(s.shards) || limit < 1 || limit > 128 || after >= 1<<53 {
		return nil, ErrInvalid
	}
	var out []Message
	err := s.shards[shard].View(func(tx *bolt.Tx) error {
		b := tx.Bucket(workspace(m))
		if b == nil || b.Bucket(stream(m.UserID)) == nil {
			return nil
		}
		cur := b.Bucket(stream(m.UserID)).Cursor()
		for k, id := cur.Seek(number(after + 1)); k != nil && len(out) < limit; k, id = cur.Next() {
			if err := ctx.Err(); err != nil {
				return err
			}
			msg, err := lookup(b, string(id))
			if err != nil {
				return err
			}
			if msg.Left {
				if !bytes.Equal(id, historyKey(msg.ID, m.UserID)) {
					return ErrDenied
				}
				out = append(out, msg.Message)
			} else if msg.includes(m.UserID) {
				out = append(out, msg.forUser(m.UserID))
			} else {
				return ErrDenied
			}
		}
		return nil
	})
	return out, err
}

func (s *Store) Attachment(ctx context.Context, m Member, id string) (File, error) {
	parent, _, ok := strings.Cut(id, ".")
	if !ok || !messageID.MatchString(parent) {
		return File{}, ErrDenied
	}
	part, _, _ := strings.Cut(parent[3:], "-")
	shard, err := strconv.Atoi(part)
	if err != nil || shard >= len(s.shards) {
		return File{}, ErrDenied
	}
	var file File
	err = s.shards[shard].View(func(tx *bolt.Tx) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		b := tx.Bucket(workspace(m))
		msg, err := lookup(b, parent)
		if err != nil {
			return ErrDenied
		}
		if !msg.includes(m.UserID) {
			msg, err = lookup(b, string(historyKey(parent, m.UserID)))
			if err != nil || !msg.Left || msg.ID != parent {
				return ErrDenied
			}
		}
		if !slices.Contains(msg.Attachments, id) {
			return ErrDenied
		}
		file.Name = string(b.Get([]byte("n:" + id)))
		file.Data = bytes.Clone(b.Get([]byte("f:" + id)))
		return nil
	})
	return file, err
}
