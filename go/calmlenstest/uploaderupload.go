package calmlenstest

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"

	"calmlens.com/go/calmlens"
)

// UploaderUpload is what a visitor's browser sends to an uploader
// (POST /uploaders/{id}/assets), as the upload widget and CalmLensAppClient send it.
type UploaderUpload struct {
	// UploaderID is the uploader the file is uploaded through (required).
	UploaderID string
	// UploadToken is a token signed with UploadTokens.Sign by the mock's own client, for an uploader
	// whose access is calmlens.UploaderAccessToken. An uploader open to anyone needs none.
	UploadToken string
	// Name is the file's name (required).
	Name string
	// ContentType is the file's MIME type, such as "image/png" (required).
	ContentType string
	// Bytes are the file's content.
	Bytes []byte
	// ExternalID is the asset's external ID. A token signed with an ExternalID sets it instead.
	ExternalID *string
	// AuthorID is who wrote the content. A token signed with an AuthorID sets it instead.
	AuthorID *string
	// ParentID is the open bundle the upload joins as a sub-asset. Only a token signed with a ParentID
	// names one: any other ParentID fails with uploader/field-not-allowed, as a browser's does.
	ParentID *string
	// Queue returns as soon as the upload is stored, with its decision pending, as an upload sent
	// with ?wait=false does. Without it the upload waits for its decision, as in CalmLens.
	Queue bool
}

// uploaderUploadTokens are the upload tokens' nonces that have uploaded an asset.
type uploaderUploadTokens struct {
	sync.Mutex
	used map[string]bool
}

// ReceiveUploaderUpload simulates a browser upload through an uploader arriving, so a server
// that hands out upload tokens and reads the uploads back can be tested without a browser. The
// uploader applies as in CalmLens: its folder, visibility, processing options, file types and size
// limit. An uploader whose access is token needs UploadToken: a token for another uploader, or one
// that is malformed or signed with another key, fails with upload-token/invalid, an expired one
// with upload-token/expired, and a token that already uploaded an asset with upload-token/used.
// An upload that fails leaves its token unused. Like CalmLens, the upload waits for its decision
// unless Queue is set. The asset is returned as the project's API returns it.
func (m *MockServerClient) ReceiveUploaderUpload(ctx context.Context, upload UploaderUpload) (*calmlens.Asset, error) {
	if upload.UploaderID == "" || upload.Name == "" || upload.ContentType == "" {
		return nil, &calmlens.Error{Code: calmlens.CodeSDKInvalidArgument, Message: "UploaderID, Name and ContentType are required"}
	}
	var uploader calmlens.JSON
	m.mu.Lock()
	for _, candidate := range m.config.uploaders {
		if candidate["id"] == upload.UploaderID {
			uploader = candidate
		}
	}
	m.mu.Unlock()
	if uploader == nil {
		return nil, mockError(calmlens.CodeUploaderNotFound)
	}
	externalID, authorID, nonce := upload.ExternalID, upload.AuthorID, ""
	var parentID *string
	if upload.UploadToken != "" || uploader["access"] == string(calmlens.UploaderAccessToken) {
		claims, err := m.readUploadToken(upload.UploadToken, upload.UploaderID)
		if err != nil {
			return nil, err
		}
		if claims.X != "" {
			externalID = &claims.X
		}
		if claims.A != "" {
			authorID = &claims.A
		}
		if claims.P != "" {
			parentID = &claims.P
		}
		nonce = claims.N
		m.uploaderTokens.Lock()
		used := m.uploaderTokens.used[nonce]
		m.uploaderTokens.Unlock()
		if used {
			return nil, mockError(calmlens.CodeUploadTokenUsed)
		}
	}
	// Like the API, browsers add sub-assets only to the bundle their server signs into their token.
	if upload.ParentID != nil && *upload.ParentID != "" && (parentID == nil || *upload.ParentID != *parentID) {
		failure := mockError(calmlens.CodeUploaderFieldNotAllowed).(*calmlens.Error)
		failure.Details = calmlens.JSON{"field": "parentId"}
		return nil, failure
	}
	options := calmlens.SubmitAssetOptions{
		Name: upload.Name, Content: &calmlens.Content{Type: upload.ContentType, Bytes: upload.Bytes},
		UploaderID: &upload.UploaderID, ExternalID: externalID, AuthorID: authorID, ParentID: parentID,
	}
	submit := m.Assets.Classify
	if upload.Queue {
		submit = m.Assets.Create
	}
	asset, err := submit(ctx, options)
	if err != nil {
		return nil, err
	}
	if nonce != "" {
		m.uploaderTokens.Lock()
		if m.uploaderTokens.used == nil {
			m.uploaderTokens.used = map[string]bool{}
		}
		m.uploaderTokens.used[nonce] = true
		m.uploaderTokens.Unlock()
	}
	return asset, nil
}

// uploadTokenMaxTTLSeconds is the longest an upload token may last, as the API allows: an hour.
const uploadTokenMaxTTLSeconds = 3600

type uploadTokenClaims struct {
	V int    `json:"v"`
	U string `json:"u"`
	K string `json:"k"`
	E int64  `json:"e"`
	N string `json:"n"`
	X string `json:"x"`
	A string `json:"a"`
	P string `json:"p"`
}

// readUploadToken checks a token as the API does: signed with the mock's key, for this uploader and
// not expired.
func (m *MockServerClient) readUploadToken(token, uploaderID string) (uploadTokenClaims, error) {
	var claims uploadTokenClaims
	body, signature, ok := strings.Cut(strings.TrimPrefix(token, "clut_"), ".")
	keyHash := sha256.Sum256([]byte(m.options.APIKey))
	mac := hmac.New(sha256.New, []byte(hex.EncodeToString(keyHash[:])))
	mac.Write([]byte("calmlens-upload-token:v1:" + body))
	got, hexErr := hex.DecodeString(signature)
	data, decodeErr := base64.RawURLEncoding.DecodeString(body)
	if !strings.HasPrefix(token, "clut_") || !ok || hexErr != nil || decodeErr != nil ||
		json.Unmarshal(data, &claims) != nil || claims.V != 1 || claims.U != uploaderID || claims.N == "" {
		return claims, mockError(calmlens.CodeUploadTokenInvalid)
	}
	// Like the API: expiry, then a lifetime over the longest a token may last (with a minute for
	// clock skew), then the signature.
	if claims.E <= m.options.Now() {
		return claims, mockError(calmlens.CodeUploadTokenExpired)
	}
	if claims.E > m.options.Now()+(uploadTokenMaxTTLSeconds+60)*1000 {
		failure := mockError(calmlens.CodeUploadTokenInvalid).(*calmlens.Error)
		failure.Message = fmt.Sprintf("The upload token lasts longer than %d seconds, the longest an upload token may last. Sign it with a shorter expiresIn.", uploadTokenMaxTTLSeconds)
		failure.Details = calmlens.JSON{"maxExpiresInSeconds": uploadTokenMaxTTLSeconds}
		return claims, failure
	}
	if !hmac.Equal(got, mac.Sum(nil)) {
		return claims, mockError(calmlens.CodeUploadTokenInvalid)
	}
	return claims, nil
}

// mockError is the *calmlens.Error the API returns for code, with its HTTP status.
func mockError(code calmlens.ErrorCode) error {
	status, ok := calmlens.PublicErrorStatus(code)
	if !ok {
		status = http.StatusBadRequest
	}
	return &calmlens.Error{Code: code, Message: string(code), Status: status}
}
