package resourceid

import (
	"testing"

	"github.com/google/uuid"
)

func TestNew(t *testing.T) {
	seen := make(map[string]bool)
	for range 1000 {
		id, err := New()
		if err != nil {
			t.Fatal(err)
		}
		u, err := uuid.Parse(id)
		if err != nil || u.String() != id || u.Version() != 7 || u.Variant() != uuid.RFC4122 || seen[id] {
			t.Fatalf("invalid or repeated UUIDv7 %q", id)
		}
		seen[id] = true
	}
}
