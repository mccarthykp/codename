//go:build !norelay

// Package relay provides authenticated direct and group messaging. The host supplies
// sessions and a workspace directory. Chat never accepts a browser-set sender.
package relay

import (
	"context"
	"errors"
	"hash/fnv"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"codename/api/internal/delivery"
)

type Member = delivery.Member
type Session struct {
	Member
	LoginID string
}

type Config struct {
	Origin  string
	Session func(*http.Request) (Session, bool)
	Active  func(context.Context, Member) bool
	Store   Storage
	Bus     delivery.Bus
}

type Storage interface {
	Shards() int
	ThreadSettings(context.Context, Member, uint64) (*ThreadSettings, error)
	UpdateThread(context.Context, Member, ThreadChange) (*ThreadSettings, error)
	Bindings(context.Context, Member) (BindingSettings, error)
	SaveBindings(context.Context, Member, BindingSettings) error
	// Participants returns a snapshot only to a current member of this group.
	Participants(context.Context, Member, string) ([]string, error)
	Commit(context.Context, Member, Command) (string, error)
	Changes(context.Context, Member, int, uint64, int) ([]Message, error)
	Attachment(context.Context, Member, string) (File, error)
}

type Reaction struct {
	Emoji string   `json:"emoji"`
	Users []string `json:"users"`
}

type Message struct {
	ID           string     `json:"id"`
	SenderID     string     `json:"senderId"`
	UserID       string     `json:"userId"`
	GroupID      string     `json:"groupId,omitempty"`
	GroupName    string     `json:"groupName,omitempty"`
	CreatedGroup bool       `json:"createdGroup,omitempty"`
	Left         bool       `json:"left,omitempty"`
	Participants []string   `json:"participants,omitempty"`
	AddedID      string     `json:"addedId,omitempty"`
	Text         string     `json:"message"`
	CreatedAt    time.Time  `json:"createdAt"`
	Sequence     uint64     `json:"sequence"`
	Version      uint64     `json:"version"`
	Read         bool       `json:"read"`
	Edited       bool       `json:"edited,omitempty"`
	Deleted      bool       `json:"deleted,omitempty"`
	ReplyTo      string     `json:"replyTo,omitempty"`
	Reactions    []Reaction `json:"reactions,omitempty"`
	Attachments  []string   `json:"attachments,omitempty"`
}

type File struct {
	Name string
	Data []byte
}

type Command struct {
	ID        string   `json:"id"`
	Action    string   `json:"action"`
	Peer      string   `json:"peer"`
	MemberID  string   `json:"memberId,omitempty"`
	MemberIDs []string `json:"memberIds,omitempty"`
	Text      string   `json:"message,omitempty"`
	ReplyTo   string   `json:"replyTo,omitempty"`
	Emoji     string   `json:"emoji,omitempty"`
	Targets   []string `json:"targets,omitempty"`
	Files     []File   `json:"-"`
	// A snapshot supplied by the HTTP handler for group writes. Commit must
	// reject a different membership to prevent stale authorization.
	Expected []string `json:"-"`
}

const maxFiles = 8
const maxBytes = 20 << 20

var (
	ErrInvalid  = errors.New("invalid Relay request")
	ErrDenied   = errors.New("Relay entry unavailable")
	ErrConflict = errors.New("command ID already used")
	memberID    = regexp.MustCompile(`^[A-Za-z0-9_.:@-]{1,128}$`)
	commandID   = regexp.MustCompile(`^[A-Za-z0-9_-]{16,80}$`)
	groupID     = regexp.MustCompile(`^group:[0-9]{1,3}-[A-Za-z0-9_-]{20,64}$`)
	messageID   = regexp.MustCompile(`^rl-[0-9]{1,3}-[A-Za-z0-9_-]{20,64}$`)
)

func validUser(id string) bool {
	return memberID.MatchString(id) && !strings.HasPrefix(id, "group:")
}

func (m Message) groupEvent() bool { return m.CreatedGroup || m.AddedID != "" }

func (m Message) includes(user string) bool {
	if m.GroupID != "" {
		return slices.Contains(m.Participants, user)
	}
	return m.SenderID == user || m.UserID == user
}

func (m Message) belongsTo(user, peer string) bool {
	if m.GroupID != "" {
		return m.GroupID == peer && m.includes(user)
	}
	return m.SenderID == user && m.UserID == peer || m.SenderID == peer && m.UserID == user
}

// Keep the routing function stable across restarts and across both directions.
// The whole conversation, including receipts and files, has one write owner.
func route(workspace, a, b string, shards int) int {
	// The shard selected at group creation stays fixed across roster changes.
	if groupID.MatchString(a) {
		a, b = b, a
	}
	if groupID.MatchString(b) {
		part, _, _ := strings.Cut(b[len("group:"):], "-")
		n, _ := strconv.Atoi(part)
		return n % shards
	}
	if a > b {
		a, b = b, a
	}
	h := fnv.New64a()
	h.Write([]byte(workspace + "\x00" + a + "\x00" + b))
	return int(h.Sum64() % uint64(shards))
}

func validFileName(name string) bool {
	return name != "" && name != "." && name != ".." && len(name) <= 255 && utf8.ValidString(name) &&
		!strings.ContainsFunc(name, func(r rune) bool {
			return r == '/' || r == '\\' || unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r)
		})
}

func validGroupName(text string) bool {
	name := strings.TrimSpace(text)
	return name != "" && utf8.ValidString(name) && utf8.RuneCountInString(name) <= 80 &&
		!strings.ContainsFunc(text, func(r rune) bool {
			return unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r) || r == '\u2028' || r == '\u2029'
		})
}

func (c Command) changesGroup() bool {
	return c.Action == "add" || c.Action == "remove" || c.Action == "leave" || c.Action == "rename"
}

func validate(m Member, c Command) error {
	if !memberID.MatchString(m.WorkspaceID) || !validUser(m.UserID) || !commandID.MatchString(c.ID) {
		return ErrInvalid
	}
	if c.Action == "create" {
		if c.Peer != "" || c.MemberID != "" || len(c.MemberIDs) < 2 || c.Text != "" ||
			c.ReplyTo != "" || c.Emoji != "" || len(c.Targets) != 0 || len(c.Files) != 0 {
			return ErrInvalid
		}
		seen := map[string]bool{m.UserID: true}
		for _, id := range c.MemberIDs {
			if !validUser(id) || seen[id] {
				return ErrInvalid
			}
			seen[id] = true
		}
		return nil
	}
	if c.MemberIDs != nil || (!validUser(c.Peer) && !groupID.MatchString(c.Peer)) || m.UserID == c.Peer {
		return ErrInvalid
	}
	if c.changesGroup() {
		if !groupID.MatchString(c.Peer) ||
			c.ReplyTo != "" || c.Emoji != "" || len(c.Targets) != 0 || len(c.Files) != 0 {
			return ErrInvalid
		}
		switch c.Action {
		case "add", "remove":
			if !validUser(c.MemberID) || c.MemberID == m.UserID || c.Text != "" {
				return ErrInvalid
			}
		case "leave":
			if c.MemberID != "" || c.Text != "" {
				return ErrInvalid
			}
		case "rename":
			if c.MemberID != "" || !validGroupName(c.Text) {
				return ErrInvalid
			}
		}
		return nil
	}
	if c.MemberID != "" {
		return ErrInvalid
	}
	if c.Action == "send" {
		if len(c.Targets) != 0 || c.Emoji != "" || len(c.Files) > maxFiles || utf8.RuneCountInString(c.Text) > 8000 ||
			(len(c.Files) == 0 && strings.TrimSpace(c.Text) == "") || (c.ReplyTo != "" && !messageID.MatchString(c.ReplyTo)) {
			return ErrInvalid
		}
		size := 0
		for _, f := range c.Files {
			size += len(f.Data)
			if size > maxBytes || !validFileName(f.Name) {
				return ErrInvalid
			}
		}
		return nil
	}
	if len(c.Files) != 0 || c.ReplyTo != "" || len(c.Targets) == 0 || len(c.Targets) > 100 {
		return ErrInvalid
	}
	for _, id := range c.Targets {
		if !messageID.MatchString(id) {
			return ErrInvalid
		}
	}
	if c.Action == "edit" && len(c.Targets) == 1 && c.Emoji == "" && strings.TrimSpace(c.Text) != "" && utf8.RuneCountInString(c.Text) <= 8000 {
		return nil
	}
	if c.Text == "" {
		if c.Action == "read" && c.Emoji == "" {
			return nil
		}
		if len(c.Targets) == 1 && (c.Action == "delete" && c.Emoji == "" || c.Action == "react" && validEmoji(c.Emoji)) {
			return nil
		}
	}
	return ErrInvalid
}

// Match a single pictograph, join sequence, flag, or keycap. Keep this in
// step with the emoji variants in the client picker.
const pictograph = `[\p{So}\x{203c}\x{2049}\x{2190}-\x{21ff}\x{2300}-\x{23ff}\x{25a0}-\x{27bf}\x{2934}\x{2935}\x{2b00}-\x{2bff}\x{3030}\x{303d}\x{3297}\x{3299}]\x{fe0f}?[\x{1f3fb}-\x{1f3ff}]?`

var (
	glyph    = regexp.MustCompile(`^(?:[0-9#*]\x{fe0f}?\x{20e3}|\x{1f3f4}[\x{e0061}-\x{e007a}]{2,6}\x{e007f}|` + pictograph + `(?:\x{200d}` + pictograph + `)*)$`)
	regional = regexp.MustCompile(`[\x{1f1e6}-\x{1f1ff}]`)
)

func validEmoji(value string) bool {
	if len(value) > 96 {
		return false
	}
	if regional.MatchString(value) {
		return len(value) == 8 && len(regional.FindAllString(value, 2)) == 2
	}
	return glyph.MatchString(value)
}
