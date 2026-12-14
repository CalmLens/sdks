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
	version                 = "k1"
	keyIDContext            = "calmlens-asset-grant-key-id:v1:"
	macContext              = "calmlens-asset-grant-key:v1"
	transformGrantContext   = "calmlens-asset-grant-transform:v1"
	keyIDBytes              = 9
	macBytes                = 16
	transformGrantHashBytes = 12
	externalPfx             = "ext:"
)

// Claims are what a grant grants: one asset of one project, by ID or by external ID, for Scope's
// resources, until ExpiresAt (unix milliseconds; the grant carries it rounded up to the second).
type Claims struct {
	ProjectID  string
	AssetID    string
	ExternalID string
	Scope      Scope
	ExpiresAt  int64
}

// Scope is what a grant serves, as its payload carries it: ScopeAll every resource but the
// original, ScopeOriginal the original too, LensScope only one lens's rendered and preview
// images, and TransformScope only one resource with matching normalized transform options.
type Scope string

const (
	ScopeAll      Scope = ""
	ScopeOriginal Scope = "o"
)

// LensScope is the scope of a grant for only lens's images.
func LensScope(lens string) Scope { return Scope("@" + lens) }

// TransformScope is the scope of a grant bound to a resource and normalized transform selector hash.
func TransformScope(hash string) Scope { return Scope("t:" + hash) }

// Lens is the lens a lens's scope names, and whether it is one.
func (s Scope) Lens() (string, bool) {
	if strings.HasPrefix(string(s), "@") {
		return string(s[1:]), true
	}
	return "", false
}

// Transform is the transform hash a transform-bound scope names, and whether it is one.
func (s Scope) Transform() (string, bool) {
	if strings.HasPrefix(string(s), "t:") {
		return string(s[2:]), true
	}
	return "", false
}

// lensIdentifier is a lens identifier, as a lens-bound grant names it: as the lens API allows it.
var (
	lensIdentifier = regexp.MustCompile(`^[a-z0-9-]{1,50}$`)
	transformHash  = regexp.MustCompile(`^[0-9A-Za-z_-]{16}$`)
)

// valid reports whether a payload's scope field is one.
func (s Scope) valid() bool {
	if s == ScopeAll || s == ScopeOriginal {
		return true
	}
	if hash, ok := s.Transform(); ok {
		return transformHash.MatchString(hash)
	}
	lens, ok := s.Lens()
	return ok && lensIdentifier.MatchString(lens)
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
	asset := claims.AssetID
	if asset == "" {
		asset = externalPfx + claims.ExternalID
	}
	payload := strings.Join([]string{version, KeyID(apiKey), strconv.FormatInt(ExpirySeconds(claims.ExpiresAt), 36), string(claims.Scope), asset}, ".")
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
	if len(parts) != 5 || parts[0] != version || !keyIDText.MatchString(parts[1]) || !expiryText.MatchString(parts[2]) || !Scope(parts[3]).valid() {
		return claims, false
	}
	if parts[1] != KeyID(apiKey) || !hmac.Equal(sum, mac(apiKey, projectID, payload)) {
		return claims, false
	}
	expiry, err := strconv.ParseInt(parts[2], 36, 64)
	if err != nil {
		return claims, false
	}
	claims = Claims{ProjectID: projectID, Scope: Scope(parts[3]), ExpiresAt: expiry * 1000}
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

// SignedTransformSelector omits format and integer dpr (1, 2, 3) entries from selector.
func SignedTransformSelector(selector string) string {
	entries := strings.Split(selector, ",")
	protected := entries[:0]
	for _, entry := range entries {
		if strings.HasPrefix(entry, "format=") || entry == "dpr=1" || entry == "dpr=2" || entry == "dpr=3" {
			continue
		}
		protected = append(protected, entry)
	}
	return strings.Join(protected, ",")
}

// TransformHash returns the 16-char base64url hash of (resource, SignedTransformSelector(selector))
// for transform-bound grants.
func TransformHash(resource, selector string) string {
	sum := sha256.Sum256([]byte(transformGrantContext + "\n" + resource + "\n" + SignedTransformSelector(selector)))
	return base64.RawURLEncoding.EncodeToString(sum[:transformGrantHashBytes])
}

// SignTransform signs a transform with apiKey: the key's ID, then the first 12 bytes of an
// HMAC-SHA256 under its signing secret over the project, asset segment, resource and filtered selector,
// each as the URL's path writes it, base64url-encoded: 28 characters. It never expires.
func SignTransform(apiKey, projectID, assetSegment, resource, selector string) string {
	h := hmac.New(sha256.New, []byte(secret(apiKey)))
	h.Write([]byte(strings.Join([]string{transformMacContext, projectID, assetSegment, resource, SignedTransformSelector(selector)}, "\n")))
	return KeyID(apiKey) + base64.RawURLEncoding.EncodeToString(h.Sum(nil)[:transformMacBytes])
}
