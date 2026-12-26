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
	// UploadToken is a client token signed with ClientTokens.Sign (with Upload capability) by the mock's
	// own client, for an uploader whose access is calmlens.UploaderAccessToken. An uploader open to
	// anyone needs none.
	UploadToken string
	// Name is the file's name (required).
	Name string
	// ContentType is the file's MIME type, such as "image/png" (required).
	ContentType string
	// Bytes are the file's content.
	Bytes []byte
	// ExternalID is the asset's external ID. A token signed with an ExternalID sets it instead.
	ExternalID *string
	// AuthorID is who wrote the content. A token signed with an Author sets it instead.
	AuthorID *string
	// ParentID is the open bundle the upload joins as a sub-asset. Only a token signed with a ParentID
	// names one: any other ParentID fails with uploader/field-not-allowed, as a browser's does.
	ParentID *string
	// Queue returns as soon as the upload is stored, with its decision pending, as an upload sent
	// with ?wait=false does. Without it the upload waits for its decision, as in CalmLens.
	Queue bool
}

// uploaderUploadTokens are the single-use client tokens' nonces that have uploaded an asset.
type uploaderUploadTokens struct {
	sync.Mutex
	used map[string]bool
}

// ReceiveUploaderUpload simulates a browser upload through an uploader arriving, so a server
// that hands out client tokens and reads the uploads back can be tested without a browser. The
// uploader applies as in CalmLens: its folder, visibility, processing options, file types and size
// limit. An uploader whose access is token needs UploadToken: missing a token fails with
// client-token/required, a token for another project or uploader, lacking upload capability, or
// malformed or signed with another key fails with client-token/invalid, an expired one with
// client-token/expired, and a single-use token that already uploaded an asset with
// client-token/used. An upload that fails leaves its token unused. Like CalmLens, the upload waits
// for its decision unless Queue is set. The asset is returned as the project's API returns it.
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
	var parentID, policyID *string
	if upload.UploadToken != "" || uploader["access"] == string(calmlens.UploaderAccessToken) {
		if upload.UploadToken == "" {
			return nil, mockError(calmlens.CodeClientTokenRequired)
		}
		claims, err := m.readClientUploadToken(upload.UploadToken, upload.UploaderID)
		if err != nil {
			return nil, err
		}
		if claims.U.X != "" {
			externalID = &claims.U.X
		}
		if claims.A != nil && claims.A.U != "" {
			authorID = &claims.A.U
		}
		if claims.U.P != "" {
			parentID = &claims.U.P
		}
		if claims.U.Y != "" {
			policyID = &claims.U.Y
		}
		if claims.U.N != nil {
			nonce = *claims.U.N
			m.uploaderTokens.Lock()
			used := m.uploaderTokens.used[nonce]
			m.uploaderTokens.Unlock()
			if used {
				return nil, mockError(calmlens.CodeClientTokenUsed)
			}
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
		UploaderID: &upload.UploaderID, ExternalID: externalID, AuthorID: authorID, ParentID: parentID, PolicyID: policyID,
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

// clientTokenMaxTTLSeconds is the longest a client token may last, as the API allows: an hour.
const clientTokenMaxTTLSeconds = 3600

type clientTokenUploadClaims struct {
	U string  `json:"u"`
	N *string `json:"n"`
	X string  `json:"x"`
	P string  `json:"p"`
	Y string  `json:"y"`
}

type clientTokenAuthorClaims struct {
	U string `json:"u"`
}

type clientTokenClaims struct {
	V int                      `json:"v"`
	P string                   `json:"p"`
	K string                   `json:"k"`
	E int64                    `json:"e"`
	U *clientTokenUploadClaims `json:"u"`
	A *clientTokenAuthorClaims `json:"a"`
}

// readClientUploadToken checks a token as the API does: signed with the mock's key, for this project
// and uploader, and not expired.
func (m *MockServerClient) readClientUploadToken(token, uploaderID string) (clientTokenClaims, error) {
	var claims clientTokenClaims
	rest, isClientToken := strings.CutPrefix(token, "clct_")
	body, signature, ok := strings.Cut(rest, ".")
	if !isClientToken || !ok || strings.Contains(signature, ".") {
		return claims, mockError(calmlens.CodeClientTokenInvalid)
	}
	keyHash := sha256.Sum256([]byte(m.options.APIKey))
	mac := hmac.New(sha256.New, []byte(hex.EncodeToString(keyHash[:])))
	mac.Write([]byte("calmlens-client-token:v1:" + body))
	got, hexErr := hex.DecodeString(signature)
	data, decodeErr := base64.RawURLEncoding.DecodeString(body)
	if hexErr != nil || decodeErr != nil || len(got) != sha256.Size ||
		json.Unmarshal(data, &claims) != nil || claims.V != 1 || claims.P != m.options.ProjectID ||
		claims.U == nil || claims.U.U != uploaderID || (claims.U.N != nil && *claims.U.N == "") {
		return claims, mockError(calmlens.CodeClientTokenInvalid)
	}
	// Like the API: expiry, then a lifetime over the longest a token may last (with a minute for
	// clock skew), then the signature.
	if claims.E <= m.options.Now() {
		return claims, mockError(calmlens.CodeClientTokenExpired)
	}
	if claims.E > m.options.Now()+(clientTokenMaxTTLSeconds+60)*1000 {
		failure := mockError(calmlens.CodeClientTokenInvalid).(*calmlens.Error)
		failure.Message = fmt.Sprintf("The client token lasts longer than %d seconds, the longest a client token may last. Sign it with a shorter expiresIn.", clientTokenMaxTTLSeconds)
		failure.Details = calmlens.JSON{"maxExpiresInSeconds": clientTokenMaxTTLSeconds}
		return claims, failure
	}
	if !hmac.Equal(got, mac.Sum(nil)) {
		return claims, mockError(calmlens.CodeClientTokenInvalid)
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
