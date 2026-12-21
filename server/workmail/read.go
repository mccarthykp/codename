package workmail

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"html"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/mail"
	"net/textproto"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	htmltoken "golang.org/x/net/html"
)

const (
	gmailAPI   = "https://gmail.googleapis.com/gmail/v1/users/me/"
	graphAPI   = "https://graph.microsoft.com/v1.0/"
	folderSize = 20
	maxBody    = 32 << 10
)

var errProvider = errors.New("mail provider request failed")

// All endpoints are constructed here from fixed origins. Never forward credentials
// to a callback-provided URL, a message link, or a pagination URL.
func (h *handler) request(ctx context.Context, c Connection, method, endpoint string, payload any, result any) (int, error) {
	var body io.Reader
	if payload != nil {
		data, err := json.Marshal(payload)
		if err != nil {
			return 0, err
		}
		body = bytes.NewReader(data)
	}
	r, err := http.NewRequestWithContext(ctx, method, endpoint, body)
	if err != nil {
		return 0, errProvider
	}
	c.Token.SetAuthHeader(r)
	if payload != nil {
		r.Header.Set("Content-Type", "application/json")
	}
	if c.Provider == "microsoft" && method == "GET" {
		r.Header.Set("Prefer", `outlook.body-content-type="text"`)
	}
	resp, err := h.client.Do(r)
	if err != nil {
		return 0, errProvider
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return resp.StatusCode, errProvider
	}
	if result != nil && json.NewDecoder(io.LimitReader(resp.Body, 12<<20)).Decode(result) != nil {
		return resp.StatusCode, errProvider
	}
	return resp.StatusCode, nil
}

// Ask each mailbox for a bounded result window. A search runs at the provider,
// so matches can come from outside the initial recent-message window.
func (h *handler) read(ctx context.Context, c Connection, q string) ([]MailHeader, error) {
	if q != "" {
		// Keep literal keywords and address components, not search operators.
		q = strings.Join(strings.FieldsFunc(q, func(r rune) bool {
			return !unicode.IsLetter(r) && !unicode.IsNumber(r) && !unicode.IsMark(r) && !strings.ContainsRune("._@+-", r)
		}), " ")
		if q == "" {
			return nil, nil
		}
		q = `"` + q + `"`
	}
	var folders [2][]MailHeader
	var errs [2]error
	var wg sync.WaitGroup
	for i := range folders {
		wg.Go(func() {
			if c.Provider == "google" {
				folders[i], errs[i] = h.gmailIDs(ctx, c, []string{"INBOX", "SENT"}[i], q)
			} else {
				folders[i], errs[i] = h.graphMessages(ctx, c, []string{"inbox", "sentitems"}[i], q)
			}
		})
	}
	wg.Wait()
	seen := map[string]bool{}
	items := make([]MailHeader, 0, 2*folderSize)
	for i, rows := range folders {
		if errs[i] != nil {
			return nil, errs[i]
		}
		for _, row := range rows {
			if !seen[row.ID] {
				items = append(items, row)
				seen[row.ID] = true
			}
		}
	}
	if c.Provider == "google" && len(items) > 0 {
		var err error
		items, err = h.gmailBatch(ctx, c, items)
		if err != nil {
			return nil, err
		}
	}
	slices.SortStableFunc(items, func(a, b MailHeader) int { return b.CreatedAt.Compare(a.CreatedAt) })
	return items, nil
}

func plain(text string, limit int) string {
	if len(text) > limit {
		for limit > 0 && !utf8.RuneStart(text[limit]) {
			limit--
		}
		text = text[:limit]
	}
	return strings.TrimSpace(strings.ToValidUTF8(text, "�"))
}

type address struct{ EmailAddress struct{ Address string } }

func (h *handler) graphMessages(ctx context.Context, c Connection, folder, q string) ([]MailHeader, error) {
	args := url.Values{
		"$top":    {strconv.Itoa(folderSize)},
		"$select": {"id,conversationId,isRead,from,toRecipients,ccRecipients,subject,receivedDateTime,sentDateTime,body,bodyPreview"},
	}
	if q != "" {
		args.Set("$search", q)
	} else if folder == "sentitems" {
		args.Set("$orderby", "sentDateTime desc")
	} else {
		args.Set("$orderby", "receivedDateTime desc")
	}
	var result struct {
		Value []struct {
			ID, Subject, BodyPreview, ConversationID string
			IsRead                                   *bool
			From                                     address
			ToRecipients, CcRecipients               []address
			ReceivedDateTime, SentDateTime           time.Time
			Body                                     struct{ ContentType, Content string }
		}
	}
	_, err := h.request(ctx, c, "GET", graphAPI+"me/mailFolders/"+folder+"/messages?"+args.Encode(), nil, &result)
	if err != nil {
		return nil, err
	}
	var rows []MailHeader
	for _, m := range result.Value {
		row := MailHeader{ID: m.ID, ThreadID: m.ConversationID, Unread: m.IsRead != nil && !*m.IsRead, From: m.From.EmailAddress.Address, Subject: plain(m.Subject, 1024), CreatedAt: m.ReceivedDateTime}
		if folder == "sentitems" && !m.SentDateTime.IsZero() {
			row.CreatedAt = m.SentDateTime
		}
		if row.ID == "" || !valid(row.From) || row.CreatedAt.IsZero() {
			continue
		}
		for _, recipient := range append(m.ToRecipients, m.CcRecipients...) {
			if a := recipient.EmailAddress.Address; valid(a) {
				row.Recipients = append(row.Recipients, a)
			}
		}
		row.Body = plain(m.BodyPreview, maxBody)
		if strings.EqualFold(m.Body.ContentType, "text") {
			row.Body = plain(m.Body.Content, maxBody)
		}
		rows = append(rows, row)
		if len(rows) == folderSize {
			break
		}
	}
	return rows, nil
}

var gmailID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,256}$`)

func (h *handler) gmailIDs(ctx context.Context, c Connection, folder, q string) ([]MailHeader, error) {
	args := url.Values{"maxResults": {strconv.Itoa(folderSize)}, "labelIds": {folder}, "fields": {"messages(id)"}}
	if q != "" {
		args.Set("q", q)
	}
	var listing struct{ Messages []struct{ ID string } }
	if _, err := h.request(ctx, c, "GET", gmailAPI+"messages?"+args.Encode(), nil, &listing); err != nil {
		return nil, err
	}
	var rows []MailHeader
	for _, item := range listing.Messages {
		if gmailID.MatchString(item.ID) {
			rows = append(rows, MailHeader{ID: item.ID})
		}
		if len(rows) == folderSize {
			break
		}
	}
	return rows, nil
}

type gmailPart struct {
	MIMEType, Filename string
	Headers            []struct{ Name, Value string }
	Body               struct{ Data string }
	Parts              []gmailPart
}
type gmailMessage struct {
	ID, Snippet, ThreadID string
	LabelIDs              []string
	InternalDate          int64 `json:"internalDate,string"`
	Payload               gmailPart
}

// List only returns IDs. Use a single multipart call for all visible messages
// instead of sequentially loading the body for each search hit.
func (h *handler) gmailBatch(ctx context.Context, c Connection, ids []MailHeader) ([]MailHeader, error) {
	var buf bytes.Buffer
	batch := multipart.NewWriter(&buf)
	for _, item := range ids {
		part, err := batch.CreatePart(textproto.MIMEHeader{"Content-Type": {"application/http"}})
		if err != nil {
			return nil, err
		}
		io.WriteString(part, "GET /gmail/v1/users/me/messages/"+item.ID+"?format=full&fields=id,threadId,labelIds,internalDate,snippet,payload HTTP/1.1\r\n\r\n")
	}
	if err := batch.Close(); err != nil {
		return nil, err
	}
	r, err := http.NewRequestWithContext(ctx, "POST", "https://gmail.googleapis.com/batch/gmail/v1", &buf)
	if err != nil {
		return nil, err
	}
	c.Token.SetAuthHeader(r)
	r.Header.Set("Content-Type", "multipart/mixed; boundary="+batch.Boundary())
	res, err := h.client.Do(r)
	if err != nil {
		return nil, errProvider
	}
	defer res.Body.Close()
	kind, params, err := mime.ParseMediaType(res.Header.Get("Content-Type"))
	if res.StatusCode != 200 || err != nil || kind != "multipart/mixed" || params["boundary"] == "" {
		return nil, errProvider
	}
	reader := multipart.NewReader(io.LimitReader(res.Body, 24<<20), params["boundary"])
	var rows []MailHeader
	for _, item := range ids {
		part, err := reader.NextPart()
		if err != nil {
			return nil, errProvider
		}
		response, err := http.ReadResponse(bufio.NewReader(part), nil)
		if err != nil {
			return nil, errProvider
		}
		if response.StatusCode == 404 {
			response.Body.Close()
			continue
		} // Removed after listing.
		var msg gmailMessage
		err = json.NewDecoder(io.LimitReader(response.Body, 8<<20)).Decode(&msg)
		response.Body.Close()
		if err != nil || response.StatusCode != 200 || msg.ID != item.ID {
			return nil, errProvider
		}
		if row, ok := msg.entry(); ok {
			rows = append(rows, row)
		}
	}
	return rows, nil
}

func (msg gmailMessage) entry() (MailHeader, bool) {
	row := MailHeader{ID: msg.ID, ThreadID: msg.ThreadID, Unread: slices.Contains(msg.LabelIDs, "UNREAD"), CreatedAt: time.UnixMilli(msg.InternalDate).UTC()}
	for _, header := range msg.Payload.Headers {
		switch strings.ToLower(header.Name) {
		case "from":
			if a, err := mail.ParseAddress(header.Value); err == nil {
				row.From = a.Address
			}
		case "to", "cc":
			list, _ := mail.ParseAddressList(header.Value)
			for _, a := range list {
				if valid(a.Address) {
					row.Recipients = append(row.Recipients, a.Address)
				}
			}
		case "subject":
			decoded, err := new(mime.WordDecoder).DecodeHeader(header.Value)
			if err != nil {
				decoded = header.Value
			}
			row.Subject = plain(decoded, 1024)
		}
	}
	if !valid(row.From) || msg.InternalDate <= 0 {
		return row, false
	}
	row.Body = msg.Payload.text("text/plain")
	if row.Body == "" {
		row.Body = msg.Payload.text("text/html")
	}
	if row.Body == "" {
		row.Body = plain(html.UnescapeString(msg.Snippet), maxBody)
	}
	return row, true
}

func (p gmailPart) text(want string) string {
	if p.Filename != "" {
		return ""
	}
	if strings.HasPrefix(strings.ToLower(p.MIMEType), "multipart/") {
		for _, part := range p.Parts {
			if body := part.text(want); body != "" {
				return body
			}
		}
	}
	if !strings.EqualFold(p.MIMEType, want) || p.Body.Data == "" {
		return ""
	}
	raw, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(p.Body.Data, "="))
	if err != nil {
		return ""
	}
	if want == "text/plain" {
		return plain(string(raw), maxBody)
	}
	// Tokenize HTML-only messages locally. Never render or load remote content.
	z := htmltoken.NewTokenizer(bytes.NewReader(raw))
	var out strings.Builder
	hidden := false
	for out.Len() < maxBody {
		kind := z.Next()
		switch kind {
		case htmltoken.ErrorToken:
			return plain(out.String(), maxBody)
		case htmltoken.StartTagToken, htmltoken.EndTagToken:
			name, _ := z.TagName()
			switch string(name) {
			case "style", "script", "title":
				hidden = kind == htmltoken.StartTagToken
			}
		case htmltoken.TextToken:
			if !hidden {
				out.Write(z.Text())
				out.WriteByte(' ')
			}
		}
	}
	return plain(out.String(), maxBody)
}
