//go:build !norelay

package relay

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

func resume(after string, shards int) ([]uint64, bool) {
	cursors := make([]uint64, shards)
	if after == "" {
		return cursors, true
	}
	parts := strings.Split(after, ",")
	if len(parts) != shards {
		return nil, false
	}
	for i, raw := range parts {
		n, err := strconv.ParseUint(raw, 10, 53)
		if err != nil {
			return nil, false
		}
		cursors[i] = n
	}
	return cursors, true
}

func (h *handler) events(w http.ResponseWriter, r *http.Request, s Session) {
	cursors, ok := resume(r.URL.Query().Get("after"), h.Store.Shards())
	if !ok {
		w.WriteHeader(400)
		return
	}
	// Register before reading durable history, including on reconnect. Anything
	// racing the initial scan is either in that scan or wakes the next one.
	wake, release := h.Bus.Subscribe(s.Member)
	if release == nil {
		w.WriteHeader(429)
		return
	}
	defer release()
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer conn.CloseNow()
	ctx := conn.CloseRead(r.Context())
	alive := func(check context.Context) bool {
		if current, valid := h.authorize(r.WithContext(check)); valid && current == s {
			return true
		}
		_ = conn.Close(websocket.StatusPolicyViolation, "Session ended")
		return false
	}
	send := func(v any) bool {
		write, stop := context.WithTimeout(ctx, 8*time.Second)
		defer stop()
		return alive(write) && wsjson.Write(write, conn, v) == nil
	}
	const pageSize = 64
	// Read one bounded batch per shard each pass. Never hold a transaction
	// during socket I/O, and never let a busy shard starve other conversations.
	var revision uint64
	flush := func() bool {
		settings, err := h.Store.ThreadSettings(ctx, s.Member, revision)
		if err != nil {
			return false
		}
		if settings != nil {
			if !send(map[string]any{"type": "threads", "settings": settings}) {
				return false
			}
			revision = settings.Revision
		}
		more := true
		for more {
			more = false
			for shard, after := range cursors {
				items, err := h.Store.Changes(ctx, s.Member, shard, after, pageSize)
				if err != nil {
					return false
				}
				if len(items) == 0 {
					continue
				}
				if !send(map[string]any{"type": "changes", "shard": shard, "items": items}) {
					return false
				}
				cursors[shard] = items[len(items)-1].Version
				more = more || len(items) == pageSize
			}
		}
		return true
	}
	if !flush() || !send(map[string]string{"type": "ready"}) {
		return
	}
	tick := time.NewTicker(25 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case _, ok := <-wake:
			if !ok {
				return
			}
		case <-tick.C:
			check, stop := context.WithTimeout(ctx, 8*time.Second)
			ok := alive(check) && conn.Ping(check) == nil
			stop()
			if !ok {
				return
			}
		}
		// The heartbeat also repairs a dropped signal from an external bus.
		if !flush() {
			return
		}
	}
}
