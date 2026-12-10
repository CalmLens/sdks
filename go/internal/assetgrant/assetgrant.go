// Package assetgrant signs and reads the grants of locally signed asset URLs, as
// packages/shared/src/AssetUrlSigning.ts does: the SDK signs them with the API key, and the
// mock's CDN checks them against the mock's key.
package assetgrant

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"regexp"
	"strconv"
	"strings"
)

// TokenPrefix starts a grant's token, the URL segment that takes the asset's place.
const TokenPrefix = "sig_"

const (
	version      = "k1"
	keyIDContext = "calmlens-asset-grant-key-id:v1:"
	macContext   = "calmlens-asset-grant-key:v1"
	keyIDBytes   = 9
	macBytes     = 16
	externalPfx  = "ext:"
)

// Claims are what a grant grants: one asset of one project, by ID or by external ID, until
// ExpiresAt (unix milliseconds; the grant carries it rounded up to the second).
type Claims struct {
	ProjectID  string
	AssetID    string
	ExternalID string
	Original   bool
	ExpiresAt  int64
}

// secret is the key's signing secret: the lowercase hex SHA-256 of the key.
func secret(apiKey string) string {
	sum := sha256.Sum256([]byte(apiKey))
	return hex.EncodeToString(sum[:])
}

// KeyID is the ID a grant names its key by.
func KeyID(apiKey string) string {
	sum := sha256.Sum256([]byte(keyIDContext + secret(apiKey)))
	return base64.RawURLEncoding.EncodeToString(sum[:keyIDBytes])
}

func mac(apiKey, projectID, payload string) []byte {
	h := hmac.New(sha256.New, []byte(secret(apiKey)))
	h.Write([]byte(macContext + "\n" + projectID + "\n" + payload))
	return h.Sum(nil)[:macBytes]
}

// ExpirySeconds is the expiry a grant carries for expiresAt: whole seconds, rounded up.
func ExpirySeconds(expiresAt int64) int64 {
	seconds := expiresAt / 1000
	if expiresAt%1000 > 0 {
		seconds++
	}
	return seconds
}

// Sign returns the grant's token: "sig_" and the base64url payload and MAC.
func Sign(claims Claims, apiKey string) string {
	flags := ""
	if claims.Original {
		flags = "o"
	}
	asset := claims.AssetID
	if asset == "" {
		asset = externalPfx + claims.ExternalID
	}
	payload := strings.Join([]string{version, KeyID(apiKey), strconv.FormatInt(ExpirySeconds(claims.ExpiresAt), 36), flags, asset}, ".")
	signed := append([]byte(payload), mac(apiKey, claims.ProjectID, payload)...)
	return TokenPrefix + base64.RawURLEncoding.EncodeToString(signed)
}

var (
	keyIDText  = regexp.MustCompile(`^[0-9A-Za-z_-]+$`)
	expiryText = regexp.MustCompile(`^[0-9a-z]+$`)
)

// Verify reads a token signed for projectID with apiKey; ok is false for a token that isn't
// one, names another key or doesn't verify. The claims' ExpiresAt is the carried second in
// milliseconds; checking it is the caller's.
func Verify(token, projectID, apiKey string) (claims Claims, ok bool) {
	data, err := base64.RawURLEncoding.DecodeString(strings.TrimPrefix(token, TokenPrefix))
	if !strings.HasPrefix(token, TokenPrefix) || err != nil || len(data) <= macBytes {
		return claims, false
	}
	payload, sum := string(data[:len(data)-macBytes]), data[len(data)-macBytes:]
	parts := strings.SplitN(payload, ".", 5)
	if len(parts) != 5 || parts[0] != version || !keyIDText.MatchString(parts[1]) || !expiryText.MatchString(parts[2]) || (parts[3] != "" && parts[3] != "o") {
		return claims, false
	}
	if parts[1] != KeyID(apiKey) || !hmac.Equal(sum, mac(apiKey, projectID, payload)) {
		return claims, false
	}
	expiry, err := strconv.ParseInt(parts[2], 36, 64)
	if err != nil {
		return claims, false
	}
	claims = Claims{ProjectID: projectID, Original: parts[3] == "o", ExpiresAt: expiry * 1000}
	switch asset := parts[4]; {
	case strings.HasPrefix(asset, externalPfx) && len(asset) > len(externalPfx):
		claims.ExternalID = asset[len(externalPfx):]
	case asset != "" && !strings.HasPrefix(asset, externalPfx):
		claims.AssetID = asset
	default:
		return Claims{}, false
	}
	return claims, true
}

// TransformSignatureParam is the query parameter that carries a transform's signature.
const TransformSignatureParam = "s"

const (
	transformMacContext = "calmlens-transform:v1"
	transformMacBytes   = 12
)

// SignTransform signs a transform with apiKey: the key's ID, then the first 12 bytes of an
// HMAC-SHA256 under its signing secret over the project, asset segment, resource and selector,
// each as the URL's path writes it, base64url-encoded: 28 characters. It never expires.
func SignTransform(apiKey, projectID, assetSegment, resource, selector string) string {
	h := hmac.New(sha256.New, []byte(secret(apiKey)))
	h.Write([]byte(strings.Join([]string{transformMacContext, projectID, assetSegment, resource, selector}, "\n")))
	return KeyID(apiKey) + base64.RawURLEncoding.EncodeToString(h.Sum(nil)[:transformMacBytes])
}
