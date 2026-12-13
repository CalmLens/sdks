package calmlens

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"strings"
	"time"

	"calmlens.com/go/calmlens/internal/clock"
)

const (
	uploadTokenPrefix            = "clut_"
	uploadTokenSigningContext    = "calmlens-upload-token:v1:"
	uploadTokenDefaultTTLSeconds = 600
)

// UploadTokensService signs upload tokens, with no request to CalmLens.
type UploadTokensService struct{ c *ServerClient }

// SignUploadTokenOptions describes one upload token.
type SignUploadTokenOptions struct {
	// UploaderID is the uploader the token may upload through (required).
	UploaderID string
	// ExternalID becomes the external ID of the uploaded asset when set (must not be empty).
	ExternalID *string
	// AuthorID is your ID for the person uploading (must not be empty). The uploaded asset gets it
	// as its author ID, so moderation counts it towards their strikes, and the browser can't name
	// another author.
	AuthorID *string
	// ParentID is an open bundle the upload joins as one of its sub-assets (must not be empty). Create
	// the bundle on your server with Assets.Create and Type AssetTypeBundle, sign a token for each
	// sub-asset, and complete the bundle with Assets.CompleteBundle once the browser has uploaded them.
	ParentID *string
	// ExpiresIn is the token's lifetime in seconds, at least 1; the API accepts up to 3600. Zero
	// means 600.
	ExpiresIn int
}

// SignedUploadToken is a signed upload token and when it expires.
type SignedUploadToken struct {
	Token string `json:"token"`
	// ExpiresAt is in milliseconds since the Unix epoch.
	ExpiresAt int64 `json:"expiresAt"`
}

type uploadTokenClaims struct {
	V int    `json:"v"`
	U string `json:"u"`
	K string `json:"k"`
	E int64  `json:"e"`
	N string `json:"n"`
	X string `json:"x,omitempty"`
	A string `json:"a,omitempty"`
	P string `json:"p,omitempty"`
}

// Sign signs a single-use token with the client's API key. A browser can use it as the
// bearer token for an uploader that requires one. Give each upload its own token.
func (s *UploadTokensService) Sign(_ context.Context, options SignUploadTokenOptions) (*SignedUploadToken, error) {
	nonce := make([]byte, 16)
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	nonce[6] = nonce[6]&0x0f | 0x40
	nonce[8] = nonce[8]&0x3f | 0x80
	hexNonce := hex.EncodeToString(nonce)
	return signUploadToken(s.c.options.APIKey, options, time.Now(), hexNonce[0:8]+"-"+hexNonce[8:12]+"-"+hexNonce[12:16]+"-"+hexNonce[16:20]+"-"+hexNonce[20:])
}

func init() {
	clock.SignUploadToken = func(apiKey string, options any, now time.Time, nonce string) (any, error) {
		return signUploadToken(apiKey, options.(SignUploadTokenOptions), now, nonce)
	}
}

// signUploadToken signs a token at now with nonce, after the checks Sign makes.
func signUploadToken(apiKey string, options SignUploadTokenOptions, now time.Time, nonce string) (*SignedUploadToken, error) {
	if options.UploaderID == "" {
		return nil, invalid(CodeSDKInvalidArgument, "Uploader ID is required")
	}
	if options.UploaderID == "." || options.UploaderID == ".." {
		return nil, invalid(CodeSDKInvalidArgument, `Uploader ID cannot be "." or ".."`)
	}
	ttl := options.ExpiresIn
	if ttl == 0 {
		ttl = uploadTokenDefaultTTLSeconds
	}
	if ttl < 1 {
		return nil, invalid(CodeSDKInvalidArgument, "ExpiresIn must be a whole number of seconds, at least 1 (0 for the default)")
	}
	if options.ExternalID != nil && *options.ExternalID == "" {
		return nil, invalid(CodeSDKInvalidArgument, "ExternalID must be a non-empty string")
	}
	if options.AuthorID != nil && *options.AuthorID == "" {
		return nil, invalid(CodeSDKInvalidArgument, "AuthorID must be a non-empty string")
	}
	if options.ParentID != nil && *options.ParentID == "" {
		return nil, invalid(CodeSDKInvalidArgument, "ParentID must be a non-empty string")
	}
	prefixLength := 8
	if strings.HasPrefix(apiKey, "clsk_") {
		prefixLength = 13
	}
	if len(apiKey) < prefixLength {
		prefixLength = len(apiKey)
	}
	expiresAt := now.UnixMilli() + int64(ttl)*1000
	claims := uploadTokenClaims{V: 1, U: options.UploaderID, K: apiKey[:prefixLength], E: expiresAt, N: nonce}
	if options.ExternalID != nil {
		claims.X = *options.ExternalID
	}
	if options.AuthorID != nil {
		claims.A = *options.AuthorID
	}
	if options.ParentID != nil {
		claims.P = *options.ParentID
	}
	// Encoded as JSON.stringify writes it: raw UTF-8, and no escaping of <, > or &.
	encoded, err := encodeJSON(claims)
	if err != nil {
		return nil, err
	}
	body := base64.RawURLEncoding.EncodeToString(encoded)
	keyHash := sha256.Sum256([]byte(apiKey))
	mac := hmac.New(sha256.New, []byte(hex.EncodeToString(keyHash[:])))
	mac.Write([]byte(uploadTokenSigningContext + body))
	return &SignedUploadToken{Token: uploadTokenPrefix + body + "." + hex.EncodeToString(mac.Sum(nil)), ExpiresAt: expiresAt}, nil
}
