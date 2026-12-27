//go:build !norelay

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
	"strings"
	"testing"

	"codename/api/internal/delivery"
	bolt "go.etcd.io/bbolt"
)

func newGroup(users ...string) Command {
	return Command{Action: "create", ID: rand.Text(), MemberIDs: users}
}

func invite(peer, user string) Command {
	return Command{Action: "add", ID: rand.Text(), Peer: peer, MemberID: user}
}

func removeMember(peer, user string) Command {
	return Command{Action: "remove", ID: rand.Text(), Peer: peer, MemberID: user}
}

func leave(peer string) Command {
	return Command{Action: "leave", ID: rand.Text(), Peer: peer}
}

func rename(peer, name string) Command {
	return Command{Action: "rename", ID: rand.Text(), Peer: peer, Text: name}
}

func TestGroupCommandValidation(t *testing.T) {
	m := Member{WorkspaceID: "shop", UserID: "a"}
	group := "group:0-" + rand.Text()
	for _, name := range []string{"", "   ", strings.Repeat("😊", 81), "x\n", "\tteam", "a\x00b", "a\u202eb", "a\u2028b", "a\u2029b", "\xff"} {
		if !errors.Is(validate(m, rename(group, name)), ErrInvalid) {
			t.Errorf("accepted invalid name %q", name)
		}
	}
	for _, c := range []Command{
		newGroup(), newGroup("b"), newGroup("a", "b"), newGroup("b", "b"), newGroup("b", group),
		{Action: "create", ID: rand.Text(), Peer: "b", MemberIDs: []string{"b", "c"}},
		{Action: "create", ID: rand.Text(), MemberIDs: []string{"b", "c"}, Text: "no"},
		{Action: "send", ID: rand.Text(), Peer: "b", Text: "no", MemberIDs: []string{"c", "d"}},
		invite("b", "c"), rename("b", "name"), leave("b"), removeMember("b", "c"),
		removeMember(group, "a"), removeMember(group, ""), removeMember(group, "group:another"),
		{Action: "leave", ID: rand.Text(), Peer: group, MemberID: "b"},
		{Action: "remove", ID: rand.Text(), Peer: group, MemberID: "b", Text: "x"},
		{Action: "rename", ID: rand.Text(), Peer: group, Text: "x", MemberID: "b"},
		{Action: "rename", ID: rand.Text(), Peer: group, Text: "x", Targets: []string{"rl-0-" + rand.Text()}},
	} {
		if !errors.Is(validate(m, c), ErrInvalid) {
			t.Errorf("accepted invalid action %+v", c)
		}
	}
}

type groupFixture struct {
	t     *testing.T
	dir   string
	store *Store
}

func setupGroups(t *testing.T) *groupFixture {
	t.Helper()
	dir := t.TempDir()
	return &groupFixture{t, dir, openStore(t, dir)}
}

func (g *groupFixture) restart() {
	g.t.Helper()
	if err := g.store.Close(); err != nil {
		g.t.Fatal(err)
	}
	g.store = openStore(g.t, g.dir)
}

func shopMember(user string) Member { return Member{WorkspaceID: "shop", UserID: user} }

func (g *groupFixture) commit(user string, c Command) string {
	g.t.Helper()
	id, err := g.store.Commit(g.t.Context(), shopMember(user), c)
	if err != nil {
		g.t.Fatalf("%s %s: %v", user, c.Action, err)
	}
	return id
}

func (g *groupFixture) rows(user, peer string, after uint64) []Message {
	g.t.Helper()
	shard := route("shop", user, peer, g.store.Shards())
	data, err := g.store.Changes(g.t.Context(), shopMember(user), shard, after, 100)
	if err != nil {
		g.t.Fatal(err)
	}
	return data
}

func (g *groupFixture) find(user, peer, id string) Message {
	g.t.Helper()
	for _, msg := range g.rows(user, peer, 0) {
		if msg.ID == id {
			return msg
		}
	}
	g.t.Fatalf("missing %s for %s", id, user)
	return Message{}
}

func (g *groupFixture) deny(user string, commands ...Command) {
	g.t.Helper()
	for _, c := range commands {
		if _, err := g.store.Commit(g.t.Context(), shopMember(user), c); !errors.Is(err, ErrDenied) {
			g.t.Fatalf("%s %s expected denial, got %v", user, c.Action, err)
		}
	}
}

func TestGroupHistoryAndIsolation(t *testing.T) {
	t.Parallel()
	g := setupGroups(t)
	ctx := t.Context()
	direct := send("b", "private")
	direct.Files = []File{{Name: "private.txt", Data: []byte("secret")}}
	dm := g.commit("a", direct)
	before := g.find("b", "a", dm)
	if _, err := g.store.Commit(ctx, shopMember("a"), invite("b", "c")); !errors.Is(err, ErrInvalid) {
		t.Fatal("direct chat accepted an invitation", err)
	}
	create := newGroup("b", "c")
	group := g.commit("a", create)
	if !groupID.MatchString(group) || g.commit("a", create) != group {
		t.Fatal("unstable group ID")
	}
	changed := create
	changed.MemberIDs = []string{"b", "d"}
	if _, err := g.store.Commit(ctx, shopMember("a"), changed); !errors.Is(err, ErrConflict) {
		t.Fatal("changed retry payload accepted", err)
	}
	history := g.rows("c", group, 0)
	if len(history) != 1 || !history[0].CreatedGroup || history[0].Read ||
		history[0].GroupID != group || history[0].SenderID != "a" || !slices.Equal(history[0].Participants, []string{"a", "b", "c"}) {
		t.Fatal("incorrect initial group history", history)
	}
	event := history[0]
	if after := g.find("b", "a", dm); after.Version != before.Version || after.GroupID != "" {
		t.Fatal("direct message was changed", after)
	}
	if _, err := g.store.Attachment(ctx, shopMember("c"), dm+".0"); !errors.Is(err, ErrDenied) {
		t.Fatal("direct attachment leaked", err)
	}
	g.deny("a", invite(group, "c"),
		Command{Action: "react", ID: rand.Text(), Peer: group, Targets: []string{event.ID}, Emoji: "👍"},
		Command{Action: "edit", ID: rand.Text(), Peer: group, Targets: []string{event.ID}, Text: "no"},
		Command{Action: "delete", ID: rand.Text(), Peer: group, Targets: []string{event.ID}},
		Command{Action: "send", ID: rand.Text(), Peer: group, ReplyTo: event.ID, Text: "cannot reply"},
		Command{Action: "send", ID: rand.Text(), Peer: group, ReplyTo: dm, Text: "other conversation"},
		Command{Action: "edit", ID: rand.Text(), Peer: group, Targets: []string{dm}, Text: "other conversation"})
	post := send(group, "design")
	post.Files = []File{{Name: "plan.txt", Data: []byte("drawing")}}
	root := g.commit("a", post)
	reply := send(group, "approved")
	reply.ReplyTo = root
	child := g.commit("c", reply)
	g.commit("b", Command{Action: "read", ID: rand.Text(), Peer: group, Targets: []string{event.ID, root, child}})
	g.commit("c", Command{Action: "edit", ID: rand.Text(), Peer: group, Targets: []string{child}, Text: "updated"})
	g.commit("a", Command{Action: "react", ID: rand.Text(), Peer: group, Targets: []string{child}, Emoji: "🔥"})
	old := g.find("b", group, root)
	for _, actor := range []Member{shopMember("d"), {WorkspaceID: "other", UserID: "a"}} {
		if _, err := g.store.Participants(ctx, actor, group); !errors.Is(err, ErrDenied) {
			t.Fatal("membership visible", actor)
		}
		if _, err := g.store.Attachment(ctx, actor, root+".0"); !errors.Is(err, ErrDenied) {
			t.Fatal("unauthorized file", actor)
		}
		for _, cmd := range []Command{send(group, "no"), invite(group, "e"), rename(group, "no")} {
			if _, err := g.store.Commit(ctx, actor, cmd); !errors.Is(err, ErrDenied) {
				t.Fatal("unauthorized group write", err)
			}
		}
	}
	stale := send(group, "stale")
	stale.Expected = event.Participants
	add := invite(group, "d")
	if g.commit("c", add) != group {
		t.Fatal("changed group ID")
	}
	if _, err := g.store.Commit(ctx, shopMember("a"), stale); !errors.Is(err, ErrConflict) {
		t.Fatal("accepted stale membership", err)
	}
	g.restart()
	if g.commit("a", create) != group || g.commit("c", add) != group || g.commit("c", reply) != child {
		t.Fatal("lost idempotency")
	}
	history = g.rows("d", group, 0)
	if len(history) != 4 || history[3].AddedID != "d" || history[3].Text != "Member added" {
		t.Fatal("wrong history", history)
	}
	for _, msg := range history {
		if msg.GroupID != group || !slices.Equal(msg.Participants, []string{"a", "b", "c", "d"}) || !msg.Read || msg.UserID != "d" {
			t.Fatal("wrong later membership", msg)
		}
	}
	for _, user := range []string{"a", "b", "c", "d"} {
		if !g.find(user, group, history[3].ID).Read {
			t.Fatal("member addition produced an unread message for", user)
		}
	}
	if m := g.find("d", group, child); !m.Edited || m.Text != "updated" || len(m.Reactions) != 1 || m.ReplyTo != root {
		t.Fatal("later history missing", m)
	}
	if m := g.find("d", group, root); m.Sequence != old.Sequence || m.CreatedAt != old.CreatedAt {
		t.Fatal("lost creation order", m)
	}
	if g.find("a", group, child).Read || !g.find("b", group, child).Read || !g.find("b", group, event.ID).Read || g.find("c", group, event.ID).Read {
		t.Fatal("receipts leaked")
	}
	if f, err := g.store.Attachment(ctx, shopMember("d"), root+".0"); err != nil || string(f.Data) != "drawing" {
		t.Fatal("lost file", err)
	}
	g.commit("a", Command{Action: "delete", ID: rand.Text(), Peer: group, Targets: []string{root}})
	if _, err := g.store.Attachment(ctx, shopMember("d"), root+".0"); !errors.Is(err, ErrDenied) {
		t.Fatal("deleted attachment accessible")
	}
}

func TestGroupRepliesOnlyTargetParentMessages(t *testing.T) {
	t.Parallel()
	g := setupGroups(t)
	group := g.commit("a", newGroup("b", "c"))
	parent := g.commit("a", send(group, "Confirm delivery"))
	first := send(group, "Confirmed")
	first.ReplyTo = parent
	reply := g.commit("b", first)
	g.restart()

	for _, user := range []string{"a", "b", "c"} {
		nested := send(group, "Nested reply")
		nested.ReplyTo = reply
		g.deny(user, nested)
	}
	next := send(group, "Received")
	next.ReplyTo = parent
	sibling := g.commit("c", next)
	rows := g.rows("a", group, g.find("a", group, parent).Version)
	if len(rows) != 2 || rows[0].ID != reply || rows[1].ID != sibling ||
		rows[0].ReplyTo != parent || rows[1].ReplyTo != parent {
		t.Fatal("expected two group replies to the same parent", rows)
	}
}

func TestExistingGroupRosters(t *testing.T) {
	t.Parallel()
	g := setupGroups(t)
	// Earlier stores used a JSON array under each group ID, without a
	// group name or creation event. They must open without a migration.
	pair, group := "group:0-"+rand.Text(), "group:0-"+rand.Text()
	if err := g.store.shards[0].Update(func(tx *bolt.Tx) error {
		b, err := tx.CreateBucketIfNotExists(workspace(shopMember("a")))
		if err != nil {
			return err
		}
		if err := b.Put([]byte(pair), []byte(`["a","b"]`)); err != nil {
			return err
		}
		return b.Put([]byte(group), []byte(`["a","b","c"]`))
	}); err != nil {
		t.Fatal(err)
	}
	g.restart()
	g.deny("b", invite(pair, "c"), leave(pair), removeMember(pair, "a"), rename(pair, "No"))
	id := g.commit("a", send(group, "existing group"))
	g.commit("c", rename(group, "Renamed"))
	g.commit("b", invite(group, "d"))
	if msg := g.find("d", group, id); !msg.Read || msg.GroupName != "Renamed" || msg.Text != "existing group" {
		t.Fatal("lost existing group history", msg)
	}
}

func TestGroupCommandDelivery(t *testing.T) {
	t.Parallel()
	store := openStore(t, t.TempDir())
	const origin = "https://workspace.test"
	bus := &delivery.Hub{}
	actor := Member{WorkspaceID: "shop", UserID: "alex"}
	active := map[string]bool{"alex": true, "bob": true, "cam": true, "dan": true}
	h, err := New(Config{Origin: origin, Store: store, Bus: bus,
		Session: testSession(&actor),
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
		r.AddCookie(&http.Cookie{Name: "login", Value: "test-session"})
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
	write(invite("bob", "cam"), 400)
	write(newGroup("bob"), 400)
	write(newGroup("bob", "alex"), 400)
	write(newGroup("bob", "gone"), 403)
	signals()
	group := write(newGroup("bob", "cam"), 200)
	signals("alex", "bob", "cam")
	shard := route("shop", "alex", group, 4)
	if data, err := store.Changes(t.Context(), Member{WorkspaceID: "shop", UserID: "cam"}, shard, 0, 10); err != nil || len(data) != 1 || !data[0].CreatedGroup || data[0].GroupID != group {
		t.Fatal(data, err)
	}
	actor.UserID = "dan"
	write(send(group, "no"), 403)
	actor.UserID = "cam"
	active["bob"] = false
	write(send(group, "archived"), 403)
	write(invite(group, "dan"), 403)
	signals()
	active["bob"] = true
	write(send(group, "yes"), 200)
	signals("alex", "bob", "cam")
	write(invite(group, "gone"), 403)
	write(leave(group), 403)
	write(removeMember(group, "alex"), 403)
	signals()
	write(invite(group, "dan"), 200)
	signals("alex", "bob", "cam", "dan")
	actor.UserID = "dan"
	write(rename(group, "Shop"), 200)
	signals("alex", "bob", "cam", "dan")
	write(removeMember(group, "outside"), 403)
	write(removeMember(group, "dan"), 400)
	active["bob"] = false
	write(rename(group, "Blocked"), 403)
	signals()
	departure := leave(group)
	write(departure, 200)
	signals("alex", "bob", "cam", "dan")
	write(departure, 200)
	write(leave(group), 403)
	write(invite(group, "alex"), 403)
	write(rename(group, "No access"), 403)
	write(removeMember(group, "bob"), 403)
	signals()
	actor.UserID = "cam"
	write(removeMember(group, "bob"), 403)
	signals()
	active["bob"] = true
	write(rename(group, "Shop 2"), 200)
	signals("alex", "bob", "cam")
	write(invite(group, "dan"), 200)
	signals("alex", "bob", "cam", "dan")
	active["bob"] = false
	write(removeMember(group, "bob"), 200)
	signals("alex", "bob", "cam", "dan")
	write(send(group, "Restored"), 200)
	signals("alex", "cam", "dan")
}

func TestGroupDepartureAndRejoin(t *testing.T) {
	t.Parallel()
	g := setupGroups(t)
	ctx := t.Context()
	group := g.commit("a", newGroup("b", "c", "d"))
	post := send(group, "before")
	post.Files = []File{{Name: "plan.txt", Data: []byte("drawing")}}
	root := g.commit("b", post)
	old := g.find("a", group, root)
	name := strings.Repeat("😊", 80)
	if g.commit("c", rename(group, "  "+name+" ")) != group {
		t.Fatal("rename changed group ID")
	}
	for _, user := range []string{"a", "b", "c", "d"} {
		rows := g.rows(user, group, old.Version)
		if len(rows) != 2 || rows[1].ID != root || rows[1].Sequence != old.Sequence || rows[0].GroupName != name ||
			rows[1].GroupName != name || rows[1].Read != (user == "b") {
			t.Fatalf("wrong rename for %s: %+v", user, rows)
		}
	}
	before := g.find("a", group, root).Version
	remove := removeMember(group, "a")
	stale := removeMember(group, "b")
	stale.Expected = old.Participants
	if g.commit("c", remove) != group || g.commit("c", remove) != group {
		t.Fatal("removal was not idempotent")
	}
	if _, err := g.store.Commit(ctx, shopMember("c"), stale); !errors.Is(err, ErrConflict) {
		t.Fatal("accepted stale removal", err)
	}
	g.deny("b", leave(group), removeMember(group, "c"))
	g.deny("a", send(group, "no"), invite(group, "x"), rename(group, "no"), leave(group), removeMember(group, "b"),
		Command{ID: rand.Text(), Action: "react", Peer: group, Targets: []string{root}, Emoji: "👍"})
	if _, err := g.store.Participants(ctx, shopMember("a"), group); !errors.Is(err, ErrDenied) {
		t.Fatal("former member can read live roster")
	}
	archive := g.rows("a", group, before)
	if len(archive) != 2 || archive[1].Text != "before" || archive[1].ID != root {
		t.Fatal("missing private history", archive)
	}
	for _, row := range archive {
		if !row.Read || !row.Left || row.GroupName != name || !slices.Equal(row.Participants, []string{"b", "c", "d"}) {
			t.Fatal("incorrect private projection", row)
		}
	}
	checkFile := func(user, id string, allowed bool) {
		t.Helper()
		file, err := g.store.Attachment(ctx, shopMember(user), id+".0")
		if allowed && (err != nil || file.Name != "plan.txt" || string(file.Data) != "drawing") || !allowed && !errors.Is(err, ErrDenied) {
			t.Fatalf("incorrect file access for %s %s: %+v %v", user, id, file, err)
		}
	}
	checkFile("a", root, true)
	g.commit("b", Command{Action: "edit", ID: rand.Text(), Peer: group, Targets: []string{root}, Text: "after"})
	g.commit("c", Command{Action: "react", ID: rand.Text(), Peer: group, Targets: []string{root}, Emoji: "👍"})
	g.commit("d", rename(group, "New name"))
	next := send(group, "new message")
	next.Files = post.Files
	newID := g.commit("b", next)
	checkFile("a", newID, false)
	g.commit("c", invite(group, "e"))
	g.commit("d", leave(group))
	checkFile("d", root, true)
	g.commit("b", Command{Action: "delete", ID: rand.Text(), Peer: group, Targets: []string{root}})
	g.restart()
	if len(g.rows("a", group, archive[1].Version)) != 0 {
		t.Fatal("departure still receives changes")
	}
	if msg := g.find("a", group, root); msg.Text != "before" || msg.Deleted || msg.Edited || len(msg.Reactions) != 0 || msg.GroupName != name || len(msg.Attachments) != 1 {
		t.Fatal("departed history changed", msg)
	}
	if msg := g.find("d", group, root); !msg.Left || msg.Text != "after" || msg.Deleted || !msg.Edited || len(msg.Reactions) != 1 || msg.GroupName != "New name" {
		t.Fatal("wrong time of departure", msg)
	}
	checkFile("a", root, true)
	checkFile("d", root, true)
	checkFile("b", root, false)
	checkFile("x", root, false)
	if _, err := g.store.Attachment(ctx, Member{WorkspaceID: "other", UserID: "a"}, root+".0"); !errors.Is(err, ErrDenied) {
		t.Fatal("archived file leaked across workspaces")
	}
	g.commit("c", invite(group, "a"))
	rows := g.rows("a", group, 0)
	if len(rows) != 5 || rows[4].AddedID != "a" {
		t.Fatal("incorrect restored history", rows)
	}
	for _, row := range rows {
		if row.Left || !row.Read || row.GroupName != "New name" {
			t.Fatal("incorrect restored message", row)
		}
	}
	checkFile("a", root, false)
	checkFile("a", newID, true)
	checkFile("d", root, true)
	// A later departure retains a deleted placeholder, not the prior files.
	g.commit("a", leave(group))
	checkFile("a", root, false)
	g.commit("b", invite(group, "d"))
	checkFile("d", root, false)
	shard := route("shop", "b", group, g.store.Shards())
	if err := g.store.shards[shard].View(func(tx *bolt.Tx) error {
		b := tx.Bucket(workspace(shopMember("a")))
		if b.Get([]byte("f:"+root+".0")) != nil || b.Get([]byte("n:"+root+".0")) != nil {
			t.Error("unreferenced file was retained")
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}
