// Package delivery routes notifications of committed changes. Payloads remain
// in the owning service, so slow sockets cannot stall writers or grow a queue.
package delivery

import (
	"sync"

	"codename/api/internal/workspace"
)

type Member = workspace.Member

type Signal chan struct{}

func (s Signal) Notify() {
	select {
	case s <- struct{}{}:
	default:
	}
}

// Use a separate bus per service. A nil release means the session limit was reached.
type Bus interface {
	Subscribe(Member) (<-chan struct{}, func())
	Publish(Member)
}

type Hub struct {
	mu        sync.Mutex
	listeners map[Member]map[Signal]struct{}
}

func (h *Hub) Subscribe(m Member) (<-chan struct{}, func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(h.listeners[m]) >= 8 {
		return nil, nil
	}
	if h.listeners == nil {
		h.listeners = make(map[Member]map[Signal]struct{})
	}
	if h.listeners[m] == nil {
		h.listeners[m] = make(map[Signal]struct{})
	}
	s := make(Signal, 1)
	h.listeners[m][s] = struct{}{}
	return s, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		delete(h.listeners[m], s)
		if len(h.listeners[m]) == 0 {
			delete(h.listeners, m)
		}
	}
}

func (h *Hub) Publish(m Member) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for s := range h.listeners[m] {
		s.Notify()
	}
}
