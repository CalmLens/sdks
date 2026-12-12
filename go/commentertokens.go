package calmlens

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf16"

	"calmlens.com/go/calmlens/internal/clock"
)

const (
	commenterTokenPrefix            = "clct_"
	commenterTokenSigningContext    = "calmlens-commenter-token:v1:"
	commenterTokenDefaultTTLSeconds = 600
	commenterTokenMaxTTLSeconds     = 3600
	commenterUserIDMaxLength        = 256
	commenterEmailMaxLength         = 320
)

// CommenterTokensService signs commenter tokens, with no request to CalmLens.
type CommenterTokensService struct{ c *ServerClient }

// CommenterTokenUser is your server's signed-in user, as CalmLens Comments shows them.
type CommenterTokenUser struct {
	// ID is your user's ID, 1 to 256 characters: the same ID signs in as the same commenter.
	ID string
	// Name is the name readers see.
	Name string
	// AvatarURL is the user's picture's URL; empty leaves it out. CalmLens imports it once per
	// URL, moderates it and serves it from its CDN; a picture the commenter uploaded themselves
	// takes precedence.
	AvatarURL string
	// Email is an email address for reply emails, at most 320 characters; empty leaves it out.
	Email string
}

// SignCommenterTokenOptions describes one commenter token.
type SignCommenterTokenOptions struct {
	// SiteID is the site the user comments on (required).
	SiteID string
	User   CommenterTokenUser
	// ExpiresInSeconds is how long the token can sign in, 1 to 3600 (an hour). Zero means 600
	// (10 minutes).
	ExpiresInSeconds int
}

// SignedCommenterToken is a signed commenter token and when it stops signing in.
type SignedCommenterToken struct {
	// Token is what you pass to the comments widget on your page.
	Token string `json:"token"`
	// ExpiresAt is in milliseconds since the Unix epoch.
	ExpiresAt int64 `json:"expiresAt"`
}

// Sign signs a token for options.User on options.SiteID with the client's API key, so CalmLens
// Comments signs your signed-in user in without a second account. Give the token to the comments
// widget on your page.
func (s *CommenterTokensService) Sign(_ context.Context, options SignCommenterTokenOptions) (*SignedCommenterToken, error) {
	return signCommenterToken(s.c.options.APIKey, options, time.Now())
}

func init() {
	clock.SignCommenterToken = func(apiKey string, options any, now time.Time) (any, error) {
		return signCommenterToken(apiKey, options.(SignCommenterTokenOptions), now)
	}
}

// signCommenterToken signs a token at now, after the checks Sign makes.
func signCommenterToken(apiKey string, options SignCommenterTokenOptions, now time.Time) (*SignedCommenterToken, error) {
	if options.SiteID == "" {
		return nil, invalid(CodeSDKInvalidArgument, "SiteID is required")
	}
	if options.User.ID == "" || len(utf16.Encode([]rune(options.User.ID))) > commenterUserIDMaxLength {
		return nil, invalid(CodeSDKInvalidArgument, "User.ID must be 1 to 256 characters")
	}
	ttl := options.ExpiresInSeconds
	if ttl == 0 {
		ttl = commenterTokenDefaultTTLSeconds
	}
	if ttl < 1 || ttl > commenterTokenMaxTTLSeconds {
		return nil, invalid(CodeSDKInvalidArgument, "ExpiresInSeconds must be a whole number of seconds, 1 to 3600 (0 for the default)")
	}
	if options.User.Email != "" && !isEmailAddress(options.User.Email) {
		return nil, invalid(CodeSDKInvalidArgument, "User.Email must be an email address")
	}
	prefixLength := 8
	if strings.HasPrefix(apiKey, "clsk_") {
		prefixLength = 13
	}
	prefixLength = min(prefixLength, len(apiKey))
	expiresAt := now.UnixMilli() + int64(ttl)*1000
	// The claims in their fixed order, encoded as JSON.stringify writes them.
	var claims strings.Builder
	claims.WriteString(`{"v":1,"s":` + jsonString(options.SiteID) + `,"k":` + jsonString(apiKey[:prefixLength]))
	claims.WriteString(`,"e":` + strconv.FormatInt(expiresAt, 10) + `,"u":` + jsonString(options.User.ID) + `,"n":` + jsonString(options.User.Name))
	if options.User.AvatarURL != "" {
		claims.WriteString(`,"a":` + jsonString(options.User.AvatarURL))
	}
	if options.User.Email != "" {
		claims.WriteString(`,"m":` + jsonString(options.User.Email))
	}
	claims.WriteString("}")
	body := base64.RawURLEncoding.EncodeToString([]byte(claims.String()))
	keyHash := sha256.Sum256([]byte(apiKey))
	mac := hmac.New(sha256.New, []byte(hex.EncodeToString(keyHash[:])))
	mac.Write([]byte(commenterTokenSigningContext + body))
	return &SignedCommenterToken{Token: commenterTokenPrefix + body + "." + hex.EncodeToString(mac.Sum(nil)), ExpiresAt: expiresAt}, nil
}

// isEmailAddress reports whether text is one "@" with text either side, no whitespace and at most
// 320 characters.
func isEmailAddress(text string) bool {
	local, domain, found := strings.Cut(text, "@")
	return found && local != "" && domain != "" && !strings.Contains(domain, "@") &&
		len(text) <= commenterEmailMaxLength && !strings.ContainsFunc(text, unicode.IsSpace)
}

// jsonString quotes text as JavaScript's JSON.stringify does: only the quote, the backslash and
// control characters are escaped, and everything else (U+2028 and U+2029 included) is written
// as UTF-8.
func jsonString(text string) string {
	var out strings.Builder
	out.WriteByte('"')
	for _, r := range text {
		switch r {
		case '"':
			out.WriteString(`\"`)
		case '\\':
			out.WriteString(`\\`)
		case '\b':
			out.WriteString(`\b`)
		case '\f':
			out.WriteString(`\f`)
		case '\n':
			out.WriteString(`\n`)
		case '\r':
			out.WriteString(`\r`)
		case '\t':
			out.WriteString(`\t`)
		default:
			if r < 0x20 {
				out.WriteString(`\u00`)
				out.WriteString(strconv.FormatInt(int64(r)>>4, 16) + strconv.FormatInt(int64(r)&0xf, 16))
			} else {
				out.WriteRune(r)
			}
		}
	}
	out.WriteByte('"')
	return out.String()
}
