package delivery

import "testing"

func TestHubIsolationAndBackpressure(t *testing.T) {
	var h Hub
	alice := Member{WorkspaceID: "factory", UserID: "a"}
	other, stop := h.Subscribe(Member{WorkspaceID: "other", UserID: "a"})
	defer stop()
	var clients []<-chan struct{}
	var release []func()
	for range 8 {
		ch, close := h.Subscribe(alice)
		if close == nil {
			t.Fatal("missing subscriber")
		}
		clients = append(clients, ch)
		release = append(release, close)
	}
	if _, close := h.Subscribe(alice); close != nil {
		t.Fatal("exceeded per-member limit")
	}
	for range 100 {
		h.Publish(alice)
	}
	if len(other) != 0 {
		t.Fatal("cross-workspace signal")
	}
	for i, ch := range clients {
		if len(ch) != 1 {
			t.Fatal("updates should coalesce for each session")
		}
		<-ch
		release[i]()
	}
	h.Publish(alice)
	for _, ch := range clients {
		if len(ch) != 0 {
			t.Fatal("released session still subscribed")
		}
	}
	ch, close := h.Subscribe(alice)
	if close == nil {
		t.Fatal("did not release subscriber capacity")
	}
	defer close()
	h.Publish(alice)
	if len(ch) != 1 {
		t.Fatal("missing signal after reconnect")
	}
}
