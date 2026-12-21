package relay

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"codename/server/delivery"
)

func invite(peer, user string) Command {
	return Command{Action: "add", ID: rand.Text(), Peer: peer, MemberID: user}
}

func TestGroupHistoryAndIsolation(t *testing.T) {
	dir := t.TempDir()
	ctx := t.Context()
	store := openStore(t, dir)
	member := func(user string) Member { return Member{WorkspaceID: "shop", UserID: user} }
	shard := route("shop", "a", "b", store.Shards())
	commit := func(user string, c Command) string {
		t.Helper()
		id, err := store.Commit(ctx, member(user), c)
		if err != nil {
			t.Fatalf("%s %s: %v", user, c.Action, err)
		}
		return id
	}
	rows := func(user string, after uint64) []Message {
		t.Helper()
		data, err := store.Changes(ctx, member(user), shard, after, 100)
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	find := func(user, id string) Message {
		t.Helper()
		for _, m := range rows(user, 0) {
			if m.ID == id {
				return m
			}
		}
		t.Fatalf("missing %s for %s", id, user)
		return Message{}
	}
	post := send("b", "design")
	post.Files = []File{{Name: "plan.txt", Data: []byte("drawing")}}
	root := commit("a", post)
	reply := send("a", "approved")
	reply.ReplyTo = root
	child := commit("b", reply)
	commit("b", Command{Action: "react", ID: rand.Text(), Peer: "a", Emoji: "👍", Targets: []string{root}})
	commit("b", Command{Action: "read", ID: rand.Text(), Peer: "a", Targets: []string{root}})
	old := find("a", root)
	// A participant's other private chats sharing this shard must not be converted.
	other := "z" // Same low shard bits as "b" in the four-shard fixture.
	if route("shop", "a", other, store.Shards()) != shard {
		t.Fatal("test requires unrelated direct messages on the same shard")
	}
	private := commit("a", send(other, "secret"))
	before := find("a", private).Version
	add := invite("b", "c")
	group := commit("a", add)
	if !groupID.MatchString(group) || route("shop", group, "c", store.Shards()) != shard || commit("a", add) != group {
		t.Fatal("unstable group ID")
	}
	for _, user := range []string{"a", "b", "c"} {
		history := rows(user, before)
		if len(history) != 3 {
			t.Fatal("unexpected backfill", user, history)
		}
		for _, msg := range history {
			if msg.GroupID != group || !slices.Equal(msg.Participants, []string{"a", "b", "c"}) || msg.ID == private {
				t.Fatal("group history", msg)
			}
			if msg.SenderID == user && msg.UserID != group || msg.SenderID != user && msg.UserID != user {
				t.Fatal("wrong projection", user, msg)
			}
		}
		m := find(user, root)
		if m.Sequence != old.Sequence || m.CreatedAt != old.CreatedAt || len(m.Reactions) != 1 || !m.Read || find(user, child).ReplyTo != root {
			t.Fatal("lost metadata", m)
		}
		if f, err := store.Attachment(ctx, member(user), old.Attachments[0]); err != nil || string(f.Data) != "drawing" {
			t.Fatal("lost attachment", err)
		}
	}
	if find("a", child).Read || !find("c", child).Read {
		t.Fatal("wrong historic unread flags")
	}
	event := rows("b", before)[2]
	if event.AddedID != "c" || event.Text != "Member added" || event.SenderID != "a" || event.Read {
		t.Fatal("missing event", event)
	}

	dm := commit("a", send("b", "private again"))
	if find("b", dm).GroupID != "" || len(rows("c", event.Version)) != 0 {
		t.Fatal("future DM leaked")
	}
	for _, actor := range []Member{member(other), {WorkspaceID: "other", UserID: "a"}} {
		if _, err := store.Participants(ctx, actor, group); !errors.Is(err, ErrDenied) {
			t.Fatal("membership visible", actor)
		}
		if _, err := store.Attachment(ctx, actor, old.Attachments[0]); !errors.Is(err, ErrDenied) {
			t.Fatal("unauthorized file")
		}
		for _, cmd := range []Command{send(group, "no"), invite(group, "d")} {
			if _, err := store.Commit(ctx, actor, cmd); !errors.Is(err, ErrDenied) {
				t.Fatal("unauthorized group write", err)
			}
		}
	}
	for _, cmd := range []Command{
		invite(group, "c"),
		{Action: "react", ID: rand.Text(), Peer: group, Targets: []string{event.ID}, Emoji: "👍"},
		{Action: "edit", ID: rand.Text(), Peer: group, Targets: []string{event.ID}, Text: "no"},
		{Action: "delete", ID: rand.Text(), Peer: group, Targets: []string{event.ID}},
		{Action: "edit", ID: rand.Text(), Peer: "b", Targets: []string{root}, Text: "old direct"},
		{Action: "send", ID: rand.Text(), Peer: group, ReplyTo: dm, Text: "other conversation"},
	} {
		if _, err := store.Commit(ctx, member("a"), cmd); !errors.Is(err, ErrDenied) {
			t.Fatal("unexpected authorization", cmd, err)
		}
	}
	reply = send(group, "third")
	reply.ReplyTo = root
	newID := commit("c", reply)
	commit("b", Command{Action: "read", ID: rand.Text(), Peer: group, Targets: []string{event.ID, newID}})
	commit("c", Command{Action: "edit", ID: rand.Text(), Peer: group, Targets: []string{newID}, Text: "updated"})
	commit("a", Command{Action: "react", ID: rand.Text(), Peer: group, Targets: []string{newID}, Emoji: "🔥"})
	stale := send(group, "stale")
	stale.Expected = []string{"a", "b", "c"}
	if commit("c", invite(group, "d")) != group {
		t.Fatal("changed group ID")
	}
	if _, err := store.Commit(ctx, member("a"), stale); !errors.Is(err, ErrConflict) {
		t.Fatal("accepted stale membership", err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store = openStore(t, dir)
	if commit("a", add) != group || commit("c", reply) != newID {
		t.Fatal("lost idempotency")
	}
	if len(rows("d", 0)) != 5 {
		t.Fatal("incomplete or extra group messages", rows("d", 0))
	}
	for _, msg := range rows("d", 0) {
		if msg.GroupID != group || !slices.Equal(msg.Participants, []string{"a", "b", "c", "d"}) {
			t.Fatal("wrong later membership", msg)
		}
	}
	if m := find("d", newID); !m.Read || !m.Edited || m.Text != "updated" || len(m.Reactions) != 1 || m.ReplyTo != root {
		t.Fatal("later history missing", m)
	}
	if find("a", newID).Read || !find("b", newID).Read || !find("b", event.ID).Read || find("c", event.ID).Read {
		t.Fatal("receipts leaked")
	}
	commit("a", Command{Action: "delete", ID: rand.Text(), Peer: group, Targets: []string{root}})
	if _, err := store.Attachment(ctx, member("d"), old.Attachments[0]); !errors.Is(err, ErrDenied) {
		t.Fatal("deleted attachment accessible")
	}
}

func TestGroupCommandDelivery(t *testing.T) {
	store := openStore(t, t.TempDir())
	const origin = "https://workspace.test"
	bus := &delivery.Hub{}
	actor := Member{WorkspaceID: "shop", UserID: "alex"}
	active := map[string]bool{"alex": true, "bob": true, "cam": true, "dan": true}
	h, err := New(Config{Origin: origin, Store: store, Bus: bus,
		Session: func(*http.Request) (Session, bool) { return Session{actor, "session"}, true },
		Active:  func(_ context.Context, m Member) bool { return m.WorkspaceID == "shop" && active[m.UserID] },
	})
	if err != nil {
		t.Fatal(err)
	}
	listeners := map[string]<-chan struct{}{}
	for user := range active {
		ch, stop := bus.Subscribe(Member{WorkspaceID: "shop", UserID: user})
		defer stop()
		listeners[user] = ch
	}
	write := func(c Command, status int) string {
		t.Helper()
		data, _ := json.Marshal(c)
		r := httptest.NewRequest("POST", origin+Prefix+"commands?workspaceId=shop&userId="+actor.UserID, bytes.NewReader(data))
		r.Header.Set("Origin", origin)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%+v expected %d got %d", c, status, w.Code)
		}
		var result struct{ ID string }
		if status == 200 && json.Unmarshal(w.Body.Bytes(), &result) != nil {
			t.Fatal("missing response")
		}
		return result.ID
	}
	signals := func(users ...string) {
		t.Helper()
		for user, ch := range listeners {
			select {
			case <-ch:
				if !slices.Contains(users, user) {
					t.Fatal("unexpected wake-up", user)
				}
			default:
				if slices.Contains(users, user) {
					t.Fatal("missing wake-up", user)
				}
			}
		}
	}
	write(invite("bob", "alex"), 400)
	write(invite("bob", "gone"), 403)
	write(invite("former", "cam"), 403)
	signals()
	group := write(invite("bob", "cam"), 200)
	signals("alex", "bob", "cam")
	shard := route("shop", "alex", "bob", 4)
	if data, err := store.Changes(t.Context(), Member{WorkspaceID: "shop", UserID: "cam"}, shard, 0, 10); err != nil || len(data) != 1 || data[0].AddedID != "cam" || data[0].GroupID != group {
		t.Fatal(data, err)
	}
	actor.UserID = "dan"
	write(send(group, "no"), 403)
	actor.UserID = "cam"
	active["bob"] = false
	write(send(group, "archived"), 403)
	signals()
	active["bob"] = true
	write(send(group, "yes"), 200)
	signals("alex", "bob", "cam")
	write(invite(group, "dan"), 200)
	signals("alex", "bob", "cam", "dan")
}
