//go:build !norelay

package relay

import (
	"crypto/rand"
	"errors"
	"fmt"
	"slices"
	"sync"
	"testing"
)

func openStore(t *testing.T, dir string) *Store {
	t.Helper()
	store, err := Open(dir, 4)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := store.Close(); err != nil {
			t.Error(err)
		}
	})
	return store
}

func send(peer, text string) Command {
	return Command{Action: "send", ID: rand.Text(), Peer: peer, Text: text}
}

func TestAttachmentNames(t *testing.T) {
	m := Member{WorkspaceID: "factory", UserID: "ops"}
	post := send("finance", "")
	post.Files = []File{{Name: "工程表-اختبار.csv"}}
	if err := validate(m, post); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"", ".", "..", "dir/file", "dir\\file", "plan\u202egnp.exe", "plan\u0085.txt", "plan\x00.txt", "\xff"} {
		post.Files[0].Name = name
		if !errors.Is(validate(m, post), ErrInvalid) {
			t.Errorf("accepted invalid filename %q", name)
		}
	}
}

func TestDurableConversation(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	s := openStore(t, dir)
	a := Member{WorkspaceID: "factory", UserID: "ops"}
	b := Member{WorkspaceID: "factory", UserID: "finance"}
	outsider := Member{WorkspaceID: "factory", UserID: "admin"}
	other := Member{WorkspaceID: "other", UserID: "ops"}
	tenantShard := route(a.WorkspaceID, a.UserID, b.UserID, 4)
	ctx := t.Context()
	post := send("finance", "Dispatch")
	post.Files = []File{{Name: "file.csv", Data: []byte("data")}}
	id, err := s.Commit(ctx, a, post)
	if err != nil {
		t.Fatal(err)
	}
	if again, err := s.Commit(ctx, a, post); err != nil || again != id {
		t.Fatal(again, err)
	}
	post.Files[0].Data = []byte("different")
	if _, err = s.Commit(ctx, a, post); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	post.Files[0].Data = []byte("data")
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	if bad, err := Open(dir, 3); err == nil {
		bad.Close()
		t.Fatal("accepted a changed shard layout")
	}
	s = openStore(t, dir)
	if again, err := s.Commit(ctx, a, post); err != nil || again != id {
		t.Fatal(again, err)
	}
	rows, err := s.Changes(ctx, b, tenantShard, 0, 100)
	if err != nil || len(rows) != 1 || rows[0].ID != id || len(rows[0].Attachments) != 1 {
		t.Fatal(rows, err)
	}
	fileID := rows[0].Attachments[0]
	file, err := s.Attachment(ctx, b, fileID)
	if err != nil || string(file.Data) != "data" || file.Name != "file.csv" {
		t.Fatal(file, err)
	}
	for _, m := range []Member{other, outsider} {
		if data, err := s.Changes(ctx, m, tenantShard, 0, 100); err != nil || len(data) != 0 {
			t.Fatal("unexpected history", m)
		}
		if _, err := s.Attachment(ctx, m, fileID); !errors.Is(err, ErrDenied) {
			t.Fatal("unexpected file", m)
		}
		reply := send("finance", "Unauthorized")
		reply.ReplyTo = id
		if _, err := s.Commit(ctx, m, reply); !errors.Is(err, ErrDenied) {
			t.Fatal("unexpected reply", m, err)
		}
	}
	receipt := Command{ID: rand.Text(), Action: "read", Targets: []string{id}, Peer: "finance"}
	if _, err = s.Commit(ctx, a, receipt); !errors.Is(err, ErrDenied) {
		t.Fatal("sender marked as read")
	}
	receipt.Peer = "ops"
	receipt.Targets = append(receipt.Targets, "rl-1-"+rand.Text())
	if _, err = s.Commit(ctx, b, receipt); !errors.Is(err, ErrDenied) {
		t.Fatal("partial receipt", err)
	}
	if data, err := s.Changes(ctx, b, tenantShard, rows[0].Version, 100); err != nil || len(data) > 0 {
		t.Fatal("failed transaction leaked", data, err)
	}
	receipt.Targets = receipt.Targets[:1]
	if _, err = s.Commit(ctx, b, receipt); err != nil {
		t.Fatal(err)
	}
	react := Command{ID: rand.Text(), Action: "react", Emoji: "👍🏽", Targets: []string{id}, Peer: "finance"}
	for range 2 {
		if _, err = s.Commit(ctx, a, react); err != nil {
			t.Fatal(err)
		}
	}
	updated, err := s.Changes(ctx, b, tenantShard, rows[0].Version, 10)
	if err != nil || len(updated) != 1 || !updated[0].Read || updated[0].Sequence != rows[0].Sequence ||
		len(updated[0].Reactions) != 1 || !slices.Equal(updated[0].Reactions[0].Users, []string{"ops"}) {
		t.Fatal(updated, err)
	}
	answer := send("ops", "Confirmed")
	answer.ReplyTo = id
	child, err := s.Commit(ctx, b, answer)
	if err != nil {
		t.Fatal(err)
	}
	answer.ID = rand.Text()
	answer.ReplyTo = child
	if _, err = s.Commit(ctx, b, answer); !errors.Is(err, ErrDenied) {
		t.Fatal("nested reply")
	}
	followUp := send("finance", "Thanks")
	followUp.ReplyTo = id
	sibling, err := s.Commit(ctx, a, followUp)
	if err != nil {
		t.Fatal(err)
	}
	replies, err := s.Changes(ctx, b, tenantShard, updated[0].Version, 10)
	if err != nil || len(replies) != 2 || replies[0].ID != child || replies[1].ID != sibling ||
		replies[0].ReplyTo != id || replies[1].ReplyTo != id {
		t.Fatal("expected two direct replies to the same parent", replies, err)
	}
}

func TestOrderingAcrossSessions(t *testing.T) {
	t.Parallel()
	store := openStore(t, t.TempDir())
	ctx := t.Context()
	a, b := Member{WorkspaceID: "one", UserID: "a"}, Member{WorkspaceID: "one", UserID: "b"}
	shard := route("one", "a", "b", 4)
	if shard != route("one", "b", "a", 4) {
		t.Fatal("asymmetric route")
	}
	seen := map[int]bool{}
	for i := range 32 {
		seen[route("one", "a", fmt.Sprint(i), 4)] = true
	}
	if len(seen) != 4 {
		t.Fatal(seen)
	}
	var wg sync.WaitGroup
	var committed [64][2]string
	for i := range committed {
		writer, peer := a, b.UserID
		if i%2 == 0 {
			writer, peer = b, a.UserID
		}
		command := send(peer, fmt.Sprint(i))
		for attempt := range committed[i] {
			wg.Go(func() {
				id, err := store.Commit(ctx, writer, command)
				if err != nil {
					t.Error(err)
				}
				committed[i][attempt] = id
			})
		}
	}
	wg.Wait()
	messages := make(map[string]string, len(committed))
	for i, ids := range committed {
		if ids[0] == "" || ids[0] != ids[1] {
			t.Fatalf("command %d got inconsistent receipts: %q", i, ids)
		}
		messages[ids[0]] = fmt.Sprint(i)
	}
	read := func(m Member) []string {
		var cursor uint64
		var ids []string
		seen := make(map[string]bool)
		for {
			rows, err := store.Changes(ctx, m, shard, cursor, 7)
			if err != nil {
				t.Fatal(err)
			}
			if len(rows) == 0 {
				return ids
			}
			for _, row := range rows {
				if want, ok := messages[row.ID]; !ok || seen[row.ID] || row.Text != want {
					t.Fatalf("unexpected or repeated message %q: %q", row.ID, row.Text)
				}
				seen[row.ID] = true
				if row.Version <= cursor || row.Sequence != row.Version {
					t.Fatal("misordered event")
				}
				cursor = row.Version
				ids = append(ids, row.ID)
			}
		}
	}
	if x, y := read(a), read(b); len(x) != 64 || !slices.Equal(x, y) {
		t.Fatal("diverging delivery", len(x), len(y))
	}
}

func BenchmarkCommit(b *testing.B) {
	store, err := Open(b.TempDir(), 4)
	if err != nil {
		b.Fatal(err)
	}
	defer store.Close()
	m := Member{WorkspaceID: "factory", UserID: "ops"}
	b.ReportAllocs()
	for b.Loop() {
		if _, err := store.Commit(b.Context(), m, send("finance", "Dispatch confirmed")); err != nil {
			b.Fatal(err)
		}
	}
}

func TestSenderChangesAndReplay(t *testing.T) {
	t.Parallel()
	store := openStore(t, t.TempDir())
	a, b := Member{WorkspaceID: "one", UserID: "a"}, Member{WorkspaceID: "one", UserID: "b"}
	shard := route("one", "a", "b", 4)
	ctx := t.Context()
	commit := func(m Member, c Command) string {
		t.Helper()
		id, err := store.Commit(ctx, m, c)
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	changes := func(after uint64) []Message {
		t.Helper()
		rows, err := store.Changes(ctx, b, shard, after, 64)
		if err != nil {
			t.Fatal(err)
		}
		return rows
	}
	post := send("b", "Quarterly draft")
	post.Files = []File{{"test.txt", []byte("sample")}}
	id := commit(a, post)
	root := changes(0)[0]
	answer := send("a", "OK")
	answer.ReplyTo = id
	reply := commit(b, answer)
	for _, action := range []string{"edit", "delete"} {
		cmd := Command{ID: rand.Text(), Peer: "a", Action: action, Targets: []string{id}}
		if action == "edit" {
			cmd.Text = "Not mine"
		}
		if _, err := store.Commit(ctx, b, cmd); !errors.Is(err, ErrDenied) {
			t.Fatal("recipient changed message", err)
		}
	}
	edit := Command{ID: rand.Text(), Peer: "b", Action: "edit", Targets: []string{id}, Text: "Updated"}
	commit(a, edit)
	commit(a, edit)
	edited := changes(root.Version)
	if len(edited) != 2 || edited[0].ID != reply || !edited[1].Edited || edited[1].Text != "Updated" || edited[1].Read ||
		!edited[1].CreatedAt.Equal(root.CreatedAt) || edited[1].Sequence != root.Sequence {
		t.Fatal(edited)
	}
	react := Command{ID: rand.Text(), Peer: "a", Action: "react", Targets: []string{id}, Emoji: "❤️"}
	commit(b, react)
	remove := Command{ID: rand.Text(), Peer: "b", Action: "delete", Targets: []string{id}}
	commit(a, remove)
	commit(a, remove)
	after := changes(edited[1].Version)
	if len(after) != 1 || !after[0].Deleted || after[0].Text != "Message deleted" || !after[0].Read ||
		len(after[0].Attachments) != 0 || len(after[0].Reactions) != 1 || after[0].Reactions[0].Emoji != react.Emoji ||
		!slices.Equal(after[0].Reactions[0].Users, []string{b.UserID}) || changes(0)[0].ReplyTo != id {
		t.Fatal(after)
	}
	if _, err := store.Attachment(ctx, a, root.Attachments[0]); !errors.Is(err, ErrDenied) {
		t.Fatal("file was accessible", err)
	}
	edit.ID, react.ID = rand.Text(), rand.Text()
	if _, err := store.Commit(ctx, a, edit); !errors.Is(err, ErrDenied) {
		t.Fatal("restored text", err)
	}
	if _, err := store.Commit(ctx, b, react); !errors.Is(err, ErrDenied) {
		t.Fatal("recreated reactions", err)
	}
}
