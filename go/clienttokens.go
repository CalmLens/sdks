package calmlens

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf16"

	"calmlens.com/go/calmlens/internal/clock"
)

const (
	clientTokenPrefix             = "clct_"
	clientTokenSigningContext     = "calmlens-client-token:v1:"
	clientTokenDefaultTTLSeconds  = 600
	clientTokenMaxTTLSeconds      = 3600
	clientTokenAcceptMaxLength    = 500
	clientTokenAcceptMaxTypes     = 20
	clientTokenAuthorIDMaxLength  = 256
	clientTokenEmailMaxLength     = 320
	clientTokenVerifiedMaxThreads = 50
	clientTokenNameMaxLength      = 1024
	clientTokenPolicyIDMaxLength  = 64
	clientTokenMetadataMaxItems   = 100
	clientTokenMetadataMaxBytes   = 8192
	clientTokenMaxTags            = 100
	clientTokenTagMaxLength       = 256
)

// ClientTokensService signs client tokens locally with the client's API key, with no request to CalmLens.
type ClientTokensService struct{ c *ServerClient }

// ClientTokenReadOptions configures read/browse access on folders, assets, and asset search.
type ClientTokenReadOptions struct {
	// FolderID limits reading to this folder and its subfolders.
	FolderID *string
	// Accept limits reading to these file types, comma-separated (such as "image,video/mp4,.pdf"): asset
	// types, MIME types or extensions, at most 20.
	Accept *string
	// IncludeUnavailable also lists files that are still being checked or unavailable, with their
	// status but without a preview, for someone who manages the files.
	IncludeUnavailable bool
}

// ClientTokenUploadOptions configures upload access through one configured uploader.
type ClientTokenUploadOptions struct {
	// UploaderID is the uploader the token uploads through (required).
	UploaderID string
	// SingleUse makes the token single-use (defaults to true when nil). Set to Ptr(false) for reusable tokens.
	SingleUse *bool
	// ExternalID becomes the uploaded asset's external ID when set (must not be empty).
	ExternalID *string
	// ParentID is an open bundle the upload joins as one of its sub-assets (must not be empty). Create
	// the bundle on your server with Assets.Create and Type AssetTypeBundle, sign a token for each
	// sub-asset, and complete the bundle with Assets.CompleteBundle once the browser has uploaded them.
	ParentID *string
	// Name is the uploaded asset's name, whatever name the upload gives (1 to 1,024 characters).
	Name *string
	// Visibility is the uploaded asset's visibility, instead of the uploader's.
	Visibility Visibility
	// ProcessingOptions override the uploader's.
	ProcessingOptions *ProcessingOptions
	// MaxSizeInBytes is the largest file the token uploads; the uploader's own limit applies too.
	MaxSizeInBytes *int64
	// AllowedContentTypes are the file types the token uploads, such as "image" or "image/jpeg", 1
	// to 20 of them; the uploader's own list applies too.
	AllowedContentTypes []string
	// Metadata is the uploaded asset's metadata by field ID: up to 100 fields and 8,192 bytes as
	// JSON. Whoever holds the token can read it.
	Metadata map[string]any
	// Tags are the uploaded asset's tags, at most 100 of 1 to 256 characters.
	Tags []string
	// PolicyID is the moderation policy for the upload, instead of the uploader's and the project's.
	PolicyID *string
}

// fixedClaims are the claims for what the token fixes for its asset, encoded to follow the
// uploader's.
func (o *ClientTokenUploadOptions) fixedClaims() (string, error) {
	var claims strings.Builder
	if o.Name != nil {
		if strings.TrimSpace(*o.Name) == "" || len(utf16.Encode([]rune(*o.Name))) > clientTokenNameMaxLength {
			return "", invalid(CodeSDKInvalidArgument, "Upload.Name must be 1 to 1,024 characters")
		}
		claims.WriteString(`,"l":` + jsonString(*o.Name))
	}
	if o.Visibility != "" {
		if o.Visibility != VisibilityPublic && o.Visibility != VisibilityPrivate {
			return "", invalid(CodeSDKInvalidArgument, "Upload.Visibility must be public or private")
		}
		claims.WriteString(`,"v":` + jsonString(string(o.Visibility)))
	}
	if o.ProcessingOptions != nil {
		options, err := encodeJSON(o.ProcessingOptions)
		if err != nil {
			return "", argumentError("Could not encode Upload.ProcessingOptions", err)
		}
		claims.WriteString(`,"o":` + string(options))
	}
	if o.MaxSizeInBytes != nil {
		if *o.MaxSizeInBytes < 1 {
			return "", invalid(CodeSDKInvalidArgument, "Upload.MaxSizeInBytes must be a positive whole number")
		}
		claims.WriteString(`,"s":` + strconv.FormatInt(*o.MaxSizeInBytes, 10))
	}
	if o.AllowedContentTypes != nil {
		types := strings.Join(o.AllowedContentTypes, ",")
		if !validClientTokenAccept(types) {
			return "", invalid(CodeSDKInvalidArgument, "Upload.AllowedContentTypes must be 1 to 20 file types such as image, video/mp4 or .pdf")
		}
		claims.WriteString(`,"c":` + jsonString(types))
	}
	if o.Metadata != nil {
		metadata, err := encodeJSON(o.Metadata)
		if err != nil {
			return "", argumentError("Could not encode Upload.Metadata", err)
		}
		if len(o.Metadata) > clientTokenMetadataMaxItems || len(metadata) > clientTokenMetadataMaxBytes {
			return "", invalid(CodeSDKInvalidArgument, "Upload.Metadata must have at most 100 fields and 8,192 bytes as JSON")
		}
		claims.WriteString(`,"m":` + string(metadata))
	}
	if o.Tags != nil {
		if len(o.Tags) > clientTokenMaxTags || slices.ContainsFunc(o.Tags, func(tag string) bool {
			return strings.TrimSpace(tag) == "" || len(utf16.Encode([]rune(tag))) > clientTokenTagMaxLength
		}) {
			return "", invalid(CodeSDKInvalidArgument, "Upload.Tags must be at most 100 tags of 1 to 256 characters")
		}
		tags, err := encodeJSON(o.Tags)
		if err != nil {
			return "", argumentError("Could not encode Upload.Tags", err)
		}
		claims.WriteString(`,"g":` + string(tags))
	}
	if o.PolicyID != nil {
		if strings.TrimSpace(*o.PolicyID) == "" || len(utf16.Encode([]rune(*o.PolicyID))) > clientTokenPolicyIDMaxLength {
			return "", invalid(CodeSDKInvalidArgument, "Upload.PolicyID must be 1 to 64 characters")
		}
		claims.WriteString(`,"y":` + jsonString(*o.PolicyID))
	}
	return claims.String(), nil
}

// ClientTokenAuthorOptions attaches your signed-in user's identity for Discussions SSO and upload authorId attribution.
type ClientTokenAuthorOptions struct {
	// ID is your user's ID, 1 to 256 characters: used directly as their CalmLens author ID (required).
	ID string
	// Name is the display name readers see (required when signing in to CalmLens Discussions).
	Name *string
	// AvatarURL is the user's picture's URL; empty leaves it out. CalmLens imports it once per
	// URL, moderates it and serves it from its CDN; a picture the author uploaded themselves
	// takes precedence.
	AvatarURL string
	// Email is an email address for reply notifications, at most 320 characters; empty leaves it out.
	Email string
	// Verified marks the author as verified across all threads (when set and VerifiedThreads is empty).
	Verified *bool
	// VerifiedThreads marks the author as verified on specific thread keys (1 to 50 non-empty keys).
	VerifiedThreads []string
	// AgeConfirmed says your server has confirmed that this person is an adult. In a private thread,
	// an adult's age-restricted message reaches the other members covered instead of being removed,
	// and only members who are confirmed adults can open it.
	AgeConfirmed bool
}

// SignClientTokenOptions describes one client token. Pass at least one of Read, Upload, or Author.
type SignClientTokenOptions struct {
	// Read grants read/browse access on folders, assets, and asset search. Pass &ClientTokenReadOptions{} for whole-project access.
	Read *ClientTokenReadOptions
	// Upload grants upload access through one configured uploader.
	Upload *ClientTokenUploadOptions
	// Author attaches your signed-in user's identity for Discussions SSO and upload authorId attribution.
	Author *ClientTokenAuthorOptions
	// ExpiresIn is how long the token lasts, in seconds, 1 to 3600. Zero means 600 (10 minutes).
	ExpiresIn int
	// SkipHumanCheck lets uploads with the token, and posts by the author it signs in, skip the
	// project's human check. For automated tests only: never set it on tokens for real visitors.
	SkipHumanCheck bool
	// Update allows renaming the files Read lists and changing their alt text. The API key needs assets:update.
	Update bool
	// Delete allows deleting the files Read lists. The API key needs assets:delete.
	Delete bool
}

// SignedClientToken is a signed client token and when it stops being accepted.
type SignedClientToken struct {
	// Token is the `clct_…` token you pass to `<CalmLensMediaPicker>`, `<CalmLensUploader>`, `<CalmLensComments>`, or `CalmLensAppClient`.
	Token string `json:"token"`
	// ExpiresAt is when the token stops being accepted, in milliseconds since the Unix epoch.
	ExpiresAt int64 `json:"expiresAt"`
}

// Sign signs a `clct_…` client token locally with the client's API key and ProjectID, with no network request.
func (s *ClientTokensService) Sign(_ context.Context, options SignClientTokenOptions) (*SignedClientToken, error) {
	return signClientToken(s.c.options.APIKey, s.c.options.ProjectID, options, s.c.now(), "")
}

func init() {
	clock.SignClientToken = func(apiKey, projectID string, options any, now time.Time, nonce string) (any, error) {
		return signClientToken(apiKey, projectID, options.(SignClientTokenOptions), now, nonce)
	}
}

func newClientTokenNonce() (string, error) {
	nonce := make([]byte, 16)
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	nonce[6] = nonce[6]&0x0f | 0x40
	nonce[8] = nonce[8]&0x3f | 0x80
	hexNonce := hex.EncodeToString(nonce)
	return hexNonce[0:8] + "-" + hexNonce[8:12] + "-" + hexNonce[12:16] + "-" + hexNonce[16:20] + "-" + hexNonce[20:], nil
}

// signClientToken signs a token at now with nonce, after the checks Sign makes.
func signClientToken(apiKey, projectID string, options SignClientTokenOptions, now time.Time, nonce string) (*SignedClientToken, error) {
	if projectID == "" {
		return nil, invalid(CodeSDKInvalidArgument, "ProjectID is required")
	}
	ttl := options.ExpiresIn
	if ttl == 0 {
		ttl = clientTokenDefaultTTLSeconds
	}
	if ttl < 1 || ttl > clientTokenMaxTTLSeconds {
		return nil, invalid(CodeSDKInvalidArgument, "ExpiresIn must be a whole number of seconds, 1 to 3600 (0 for the default)")
	}
	if options.Read != nil {
		if options.Read.FolderID != nil {
			if *options.Read.FolderID == "" {
				return nil, invalid(CodeSDKInvalidArgument, "Folder ID is required")
			}
			if *options.Read.FolderID == "." || *options.Read.FolderID == ".." {
				return nil, invalid(CodeSDKInvalidArgument, `Folder ID cannot be "." or ".."`)
			}
		}
		if options.Read.Accept != nil && !validClientTokenAccept(*options.Read.Accept) {
			return nil, invalid(CodeSDKInvalidArgument, "Read.Accept must be comma-separated file types such as image, video/mp4 or .pdf")
		}
	}
	if options.Read == nil && (options.Update || options.Delete) {
		return nil, invalid(CodeSDKInvalidArgument, "Update and Delete need Read, which sets the files they reach")
	}
	var uploadNonce, fixedClaims string
	if options.Upload != nil {
		if options.Upload.UploaderID == "" {
			return nil, invalid(CodeSDKInvalidArgument, "Uploader ID is required")
		}
		if options.Upload.UploaderID == "." || options.Upload.UploaderID == ".." {
			return nil, invalid(CodeSDKInvalidArgument, `Uploader ID cannot be "." or ".."`)
		}
		if options.Upload.ExternalID != nil && *options.Upload.ExternalID == "" {
			return nil, invalid(CodeSDKInvalidArgument, "Upload.ExternalID must be a non-empty string")
		}
		if options.Upload.ParentID != nil && *options.Upload.ParentID == "" {
			return nil, invalid(CodeSDKInvalidArgument, "Upload.ParentID must be a non-empty string")
		}
		var err error
		if fixedClaims, err = options.Upload.fixedClaims(); err != nil {
			return nil, err
		}
		if options.Upload.SingleUse == nil || *options.Upload.SingleUse {
			uploadNonce = nonce
			if uploadNonce == "" {
				var err error
				uploadNonce, err = newClientTokenNonce()
				if err != nil {
					return nil, err
				}
			}
		}
	}
	if options.Author != nil {
		if options.Author.ID == "" || len(utf16.Encode([]rune(options.Author.ID))) > clientTokenAuthorIDMaxLength {
			return nil, invalid(CodeSDKInvalidArgument, "Author.ID must be 1 to 256 characters")
		}
		if options.Author.Email != "" && !isEmailAddress(options.Author.Email) {
			return nil, invalid(CodeSDKInvalidArgument, "Author.Email must be an email address")
		}
		if options.Author.Verified != nil && len(options.Author.VerifiedThreads) > 0 {
			return nil, invalid(CodeSDKInvalidArgument, "Pass either Author.Verified or Author.VerifiedThreads, not both")
		}
		if len(options.Author.VerifiedThreads) > 0 {
			if len(options.Author.VerifiedThreads) > clientTokenVerifiedMaxThreads {
				return nil, invalid(CodeSDKInvalidArgument, "Author.VerifiedThreads must have 1 to 50 non-empty thread keys")
			}
			for _, key := range options.Author.VerifiedThreads {
				if key == "" {
					return nil, invalid(CodeSDKInvalidArgument, "Author.VerifiedThreads must contain only non-empty thread keys")
				}
			}
		}
	}
	if options.Read == nil && options.Upload == nil && options.Author == nil {
		return nil, invalid(CodeSDKInvalidArgument, "Pass at least one capability: Read, Upload, or Author")
	}

	prefixLength := 8
	if strings.HasPrefix(apiKey, "clsk_") {
		prefixLength = 13
	}
	prefixLength = min(prefixLength, len(apiKey))
	expiresAt := now.UnixMilli() + int64(ttl)*1000

	// The claims in their fixed order, encoded as JSON.stringify writes them.
	var claims strings.Builder
	claims.WriteString(`{"v":1,"p":` + jsonString(projectID) + `,"k":` + jsonString(apiKey[:prefixLength]) + `,"e":` + strconv.FormatInt(expiresAt, 10))
	if options.Read != nil {
		var read []string
		if options.Read.FolderID != nil {
			read = append(read, `"f":`+jsonString(*options.Read.FolderID))
		}
		if options.Read.Accept != nil {
			read = append(read, `"t":`+jsonString(*options.Read.Accept))
		}
		if options.Read.IncludeUnavailable {
			read = append(read, `"s":true`)
		}
		claims.WriteString(`,"r":{` + strings.Join(read, ",") + "}")
	}
	if options.Upload != nil {
		claims.WriteString(`,"u":{"u":` + jsonString(options.Upload.UploaderID))
		if uploadNonce != "" {
			claims.WriteString(`,"n":` + jsonString(uploadNonce))
		}
		if options.Upload.ExternalID != nil {
			claims.WriteString(`,"x":` + jsonString(*options.Upload.ExternalID))
		}
		if options.Upload.ParentID != nil {
			claims.WriteString(`,"p":` + jsonString(*options.Upload.ParentID))
		}
		claims.WriteString(fixedClaims)
		claims.WriteByte('}')
	}
	if options.Author != nil {
		claims.WriteString(`,"a":{"u":` + jsonString(options.Author.ID))
		if options.Author.Name != nil {
			claims.WriteString(`,"n":` + jsonString(*options.Author.Name))
		}
		if options.Author.AvatarURL != "" {
			claims.WriteString(`,"a":` + jsonString(options.Author.AvatarURL))
		}
		if options.Author.Email != "" {
			claims.WriteString(`,"m":` + jsonString(options.Author.Email))
		}
		if options.Author.AgeConfirmed {
			claims.WriteString(`,"g":true`)
		}
		if options.Author.Verified != nil {
			if *options.Author.Verified {
				claims.WriteString(`,"v":true`)
			} else {
				claims.WriteString(`,"v":false`)
			}
		} else if len(options.Author.VerifiedThreads) > 0 {
			claims.WriteString(`,"v":[`)
			for i, key := range options.Author.VerifiedThreads {
				if i > 0 {
					claims.WriteByte(',')
				}
				claims.WriteString(jsonString(key))
			}
			claims.WriteByte(']')
		}
		claims.WriteByte('}')
	}
	if options.SkipHumanCheck {
		claims.WriteString(`,"h":true`)
	}
	if options.Update {
		claims.WriteString(`,"w":true`)
	}
	if options.Delete {
		claims.WriteString(`,"d":true`)
	}
	claims.WriteByte('}')

	body := base64.RawURLEncoding.EncodeToString([]byte(claims.String()))
	keyHash := sha256.Sum256([]byte(apiKey))
	mac := hmac.New(sha256.New, []byte(hex.EncodeToString(keyHash[:])))
	mac.Write([]byte(clientTokenSigningContext + body))
	return &SignedClientToken{Token: clientTokenPrefix + body + "." + hex.EncodeToString(mac.Sum(nil)), ExpiresAt: expiresAt}, nil
}

// validClientTokenAccept reports whether accept is a list of file types a client token takes.
func validClientTokenAccept(accept string) bool {
	if len(utf16.Encode([]rune(accept))) > clientTokenAcceptMaxLength {
		return false
	}
	types := splitFileTypes(accept)
	return len(types) > 0 && len(types) <= clientTokenAcceptMaxTypes &&
		!slices.ContainsFunc(types, func(fileType string) bool { return !isFileType(fileType) })
}

// isEmailAddress reports whether text is one "@" with text either side, no whitespace and at most
// 320 characters.
func isEmailAddress(text string) bool {
	local, domain, found := strings.Cut(text, "@")
	return found && local != "" && domain != "" && !strings.Contains(domain, "@") &&
		len(utf16.Encode([]rune(text))) <= clientTokenEmailMaxLength && !strings.ContainsFunc(text, unicode.IsSpace)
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
