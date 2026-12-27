//go:build !norelay

package relay

import (
	"fmt"
	"strings"
	"testing"

	"github.com/google/uuid"
	bolt "go.etcd.io/bbolt"
)

func requireRoutedV7(t *testing.T, id, prefix string, shard int) {
	t.Helper()
	suffix, ok := strings.CutPrefix(id, fmt.Sprintf("%s%d-", prefix, shard))
	parsed, err := uuid.Parse(suffix)
	if !ok || err != nil || parsed.String() != suffix || parsed.Version() != 7 || parsed.Variant() != uuid.RFC4122 {
		t.Fatalf("invalid routed UUIDv7 %q", id)
	}
}

func TestRelayRoutedIDs(t *testing.T) {
	t.Parallel()
	g := setupGroups(t)
	create := newGroup("b", "c")
	shard := route("shop", "a", create.ID, g.store.Shards())
	group := g.commit("a", create)
	requireRoutedV7(t, group, "group:", shard)
	post := send(group, "hello")
	id := g.commit("a", post)
	requireRoutedV7(t, id, "rl-", shard)
	g.restart()
	if g.commit("a", create) != group || g.commit("a", post) != id {
		t.Fatal("a retried command replaced a persistent ID")
	}
}

func TestReplyToLegacyRecord(t *testing.T) {
	t.Parallel()
	g := setupGroups(t)
	const group = "group:2-ZQKXS67R7SE6FWWVYTQ5YW3CMY"
	const parent = "rl-2-ZMYSJAO6VRKT2ZZIEI6T7SBSQY"
	err := g.store.shards[2].Update(func(tx *bolt.Tx) error {
		b, err := tx.CreateBucketIfNotExists(workspace(shopMember("a")))
		if err != nil {
			return err
		}
		members := []string{"a", "b", "c"}
		if err := saveRoster(b, group, members); err != nil {
			return err
		}
		msg := storedMessage{ID: parent, SenderID: "a", Text: "legacy"}
		msg.setGroup(group, "", members)
		return save(b, &msg)
	})
	if err != nil {
		t.Fatal(err)
	}
	g.restart()
	post := send(group, "reply")
	post.ReplyTo = parent
	child := g.commit("b", post)
	requireRoutedV7(t, child, "rl-", 2)
	// The legacy ID sorts after the new one. Delivery order follows the cursor.
	rows := g.rows("c", group, 0)
	if len(rows) != 2 || rows[0].ID != parent || rows[1].ID != child || rows[1].ReplyTo != parent || rows[1].Sequence <= rows[0].Sequence {
		t.Fatalf("legacy conversation changed: %+v", rows)
	}
}
