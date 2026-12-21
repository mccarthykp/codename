package workmail

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/mail"
	"net/textproto"
	"regexp"
	"strings"
	"time"

	"golang.org/x/oauth2"
)

var tenant = regexp.MustCompile(`(?i)^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$`)

func provider(name string, c Client, callback string) (*oauth2.Config, error) {
	if c.ID == "" || c.Secret == "" {
		return nil, errors.New("workmail requires confidential OAuth clients")
	}
	p := &oauth2.Config{ClientID: c.ID, ClientSecret: c.Secret, RedirectURL: callback}
	p.Endpoint.AuthStyle = oauth2.AuthStyleInParams
	switch name {
	case "google":
		p.Endpoint.AuthURL = "https://accounts.google.com/o/oauth2/v2/auth"
		p.Endpoint.TokenURL = "https://oauth2.googleapis.com/token"
		p.Scopes = []string{"openid", "email", "https://www.googleapis.com/auth/gmail.send"}
	case "microsoft":
		if !tenant.MatchString(c.Tenant) {
			return nil, errors.New("Microsoft 365 requires a registered organization tenant ID")
		}
		base := "https://login.microsoftonline.com/" + c.Tenant + "/oauth2/v2.0/"
		p.Endpoint.AuthURL = base + "authorize"
		p.Endpoint.TokenURL = base + "token"
		p.Scopes = []string{"offline_access", "https://graph.microsoft.com/User.Read", "https://graph.microsoft.com/Mail.Send"}
	default:
		return nil, errors.New("unsupported mail provider")
	}
	return p, nil
}

// Use each provider's authenticated self endpoint. An address entered in the
// browser or returned as an unverified login hint is never a sending identity.
func (h *handler) identity(ctx context.Context, name string, t *oauth2.Token, expected string) (string, bool) {
	endpoint := "https://openidconnect.googleapis.com/v1/userinfo"
	if name == "microsoft" {
		endpoint = "https://graph.microsoft.com/v1.0/me?$select=id,mail"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return "", false
	}
	t.SetAuthHeader(req)
	resp, err := h.client.Do(req)
	if err != nil {
		return "", false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", false
	}
	var profile struct {
		ID, Mail, Email, Sub, HD string
		Verified                 bool `json:"email_verified"`
	}
	if json.NewDecoder(io.LimitReader(resp.Body, 32768)).Decode(&profile) != nil {
		return "", false
	}
	if name == "microsoft" {
		return profile.ID, profile.ID != "" && strings.EqualFold(expected, profile.Mail)
	}
	return profile.Sub, profile.Sub != "" && profile.Verified && profile.HD != "" && strings.EqualFold(expected, profile.Email)
}

func gmailPayload(from string, m message) any {
	// Pad and wrap the body as MIME base64, then encode the complete message
	// as the Gmail API's URL-safe raw field.
	to := make([]string, len(m.addresses))
	for i, address := range m.addresses {
		to[i] = (&mail.Address{Address: address}).String()
	}
	header := "From: " + (&mail.Address{Address: from}).String() + "\r\n" +
		"To: " + strings.Join(to, ",\r\n ") + "\r\n" +
		"Date: " + time.Now().UTC().Format(time.RFC1123Z) + "\r\n" +
		"Subject: " + mime.QEncoding.Encode("UTF-8", m.Subject) + "\r\n" +
		"MIME-Version: 1.0\r\n"
	body := []byte(strings.ReplaceAll(strings.ReplaceAll(m.Body, "\r\n", "\n"), "\n", "\r\n"))
	var raw bytes.Buffer
	raw.WriteString(header)
	const text = "text/plain; charset=utf-8"
	if len(m.Attachments) == 0 {
		raw.WriteString("Content-Type: " + text + "\r\nContent-Transfer-Encoding: base64\r\n\r\n")
		writeBase64(&raw, body)
	} else {
		mixed := multipart.NewWriter(&raw)
		raw.WriteString("Content-Type: multipart/mixed; boundary=" + mixed.Boundary() + "\r\n\r\n")
		// The multipart writer only writes to an in-memory buffer.
		part, _ := mixed.CreatePart(textproto.MIMEHeader{
			"Content-Type": {text}, "Content-Transfer-Encoding": {"base64"},
		})
		writeBase64(part, body)
		for _, file := range m.Attachments {
			part, _ = mixed.CreatePart(textproto.MIMEHeader{
				"Content-Type":              {"application/octet-stream"},
				"Content-Transfer-Encoding": {"base64"},
				"Content-Disposition":       {mime.FormatMediaType("attachment", map[string]string{"filename": file.Name})},
			})
			writeBase64(part, file.Content)
		}
		mixed.Close()
	}
	return map[string]string{"raw": base64.RawURLEncoding.EncodeToString(raw.Bytes())}
}

func writeBase64(w io.Writer, data []byte) {
	// Each 57-byte chunk encodes to a single 76-character MIME line.
	var line [78]byte
	for len(data) > 0 {
		n := min(len(data), 57)
		base64.StdEncoding.Encode(line[:], data[:n])
		end := base64.StdEncoding.EncodedLen(n)
		line[end], line[end+1] = '\r', '\n'
		w.Write(line[:end+2])
		data = data[n:]
	}
}

func (h *handler) deliver(ctx context.Context, name string, t *oauth2.Token, from string, m message) bool {
	var endpoint string
	var payload any
	expected := http.StatusAccepted
	switch name {
	case "google":
		endpoint = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
		payload = gmailPayload(from, m)
		expected = http.StatusOK
	case "microsoft":
		endpoint = "https://graph.microsoft.com/v1.0/me/sendMail"
		to := make([]any, len(m.addresses))
		for i, address := range m.addresses {
			to[i] = map[string]any{"emailAddress": map[string]string{"address": address}}
		}
		mail := map[string]any{
			"subject":      m.Subject,
			"body":         map[string]string{"contentType": "Text", "content": m.Body},
			"toRecipients": to,
		}
		if len(m.Attachments) > 0 {
			files := make([]map[string]any, len(m.Attachments))
			for i, file := range m.Attachments {
				files[i] = map[string]any{
					"@odata.type": "#microsoft.graph.fileAttachment", "name": file.Name,
					"contentType": "application/octet-stream", "contentBytes": file.Content,
				}
			}
			mail["attachments"] = files
		}
		payload = map[string]any{"message": mail}
	default:
		return false
	}
	data, err := json.Marshal(payload)
	if err != nil {
		return false
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(data))
	if err != nil {
		return false
	}
	req.Header.Set("Content-Type", "application/json")
	t.SetAuthHeader(req)
	resp, err := h.client.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	io.Copy(io.Discard, io.LimitReader(resp.Body, 32768))
	return resp.StatusCode == expected
}
