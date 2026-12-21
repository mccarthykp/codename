package relay

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"slices"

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
		out.Read = msg.Deleted || msg.SenderID == user || slices.Contains(msg.Readers, user)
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

// Membership and history change atomically on the original shard. Collect
// matching IDs before rewriting the index; save advances the participant cursors.
func addMember(ctx context.Context, b *bolt.Bucket, shard int, user string, c Command, members []string) (string, []string, error) {
	group := c.Peer
	if members == nil {
		group = fmt.Sprintf("group:%d-%s", shard, rand.Text())
		members = []string{user, c.Peer}
	}
	if slices.Contains(members, c.MemberID) {
		return "", nil, ErrDenied
	}
	members = append(members, c.MemberID)
	data, err := json.Marshal(members)
	if err != nil {
		return "", nil, err
	}
	if err = b.Put([]byte(group), data); err != nil {
		return "", nil, err
	}

	var ids []string
	if idx := b.Bucket(stream(user)); idx != nil {
		err = idx.ForEach(func(_, id []byte) error {
			if err := ctx.Err(); err != nil {
				return err
			}
			msg, err := lookup(b, string(id))
			if err != nil {
				return err
			}
			if msg.belongsTo(user, c.Peer) {
				ids = append(ids, msg.ID)
			}
			return nil
		})
		if err != nil {
			return "", nil, err
		}
	}
	for _, id := range ids {
		if err := ctx.Err(); err != nil {
			return "", nil, err
		}
		msg, err := lookup(b, id)
		if err != nil {
			return "", nil, err
		}
		if msg.GroupID == "" && msg.Read {
			msg.Readers = append(msg.Readers, msg.UserID)
		}
		// The invitee receives history without a flood of new-message alerts.
		msg.Readers = append(msg.Readers, c.MemberID)
		msg.GroupID, msg.UserID, msg.Participants, msg.Read = group, group, members, false
		if err = save(b, &msg); err != nil {
			return "", nil, err
		}
	}
	return group, members, nil
}
