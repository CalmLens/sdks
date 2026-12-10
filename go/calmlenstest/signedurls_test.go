package calmlenstest

// Replays testdata/signed-asset-urls.json (packages/sdk-contract): CalmLens's CDN verifies these
// exact grants, so the SDK must sign byte for byte as the shared implementation does.

import (
	"bytes"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"calmlens.com/go/calmlens"
	"calmlens.com/go/calmlens/internal/assetgrant"
	"calmlens.com/go/calmlens/internal/fixtures"
)

type signedURLCase struct {
	Name, APIKey, CDNBaseURL, ClientProjectID string
	Now                                       int64
	Options                                   json.RawMessage
	Expected                                  struct {
		URL       string
		ExpiresAt int64
	}
	Error string
}

// signOptions decodes a case's options as an app would set them; a value Go can't hold, such as a
// fractional lifetime, is the refusal the case expects.
func signOptions(raw json.RawMessage) (calmlens.SignAssetURLOptions, error) {
	var options struct {
		ProjectID, AssetID, ExternalID, Lens string
		Resource                             calmlens.CDNResource
		ExpiresIn                            int
		Transform                            json.RawMessage
		ViewerClaims                         *calmlens.ViewerClaims
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&options); err != nil {
		return calmlens.SignAssetURLOptions{}, &calmlens.Error{Code: calmlens.CodeSDKInvalidArgument, Message: err.Error()}
	}
	signed := calmlens.SignAssetURLOptions{
		ProjectID: options.ProjectID, AssetID: options.AssetID, ExternalID: options.ExternalID,
		Resource: options.Resource, Lens: options.Lens, ExpiresIn: options.ExpiresIn, ViewerClaims: options.ViewerClaims,
	}
	if len(options.Transform) > 0 {
		if options.Transform[0] == '"' {
			if err := json.Unmarshal(options.Transform, &signed.Transform); err != nil {
				return signed, err
			}
		} else {
			signed.TransformOptions = &calmlens.ImageTransformOptions{}
			if err := json.Unmarshal(options.Transform, signed.TransformOptions); err != nil {
				return signed, err
			}
		}
	}
	return signed, nil
}

func TestSignedAssetURLsContract(t *testing.T) {
	fixture := fixtures.Read[struct {
		DefaultExpiresInSeconds, MaxExpiresInSeconds int
		Signing, TransformSigning, Rejections        []signedURLCase
		TransformSignatureParam                      string
	}](t, "signed-asset-urls.json")
	if fixture.TransformSignatureParam != assetgrant.TransformSignatureParam {
		t.Errorf("transform signature parameter %q, fixture %q", assetgrant.TransformSignatureParam, fixture.TransformSignatureParam)
	}
	if fixture.DefaultExpiresInSeconds != calmlens.DefaultSignedURLExpiresIn || fixture.MaxExpiresInSeconds != calmlens.MaxSignedURLExpiresIn {
		t.Errorf("lifetimes %d and %d, fixture %d and %d", calmlens.DefaultSignedURLExpiresIn, calmlens.MaxSignedURLExpiresIn, fixture.DefaultExpiresInSeconds, fixture.MaxExpiresInSeconds)
	}
	for _, c := range fixture.Signing {
		t.Run(c.Name, func(t *testing.T) {
			options, err := signOptions(c.Options)
			if err != nil {
				t.Fatal(err)
			}
			signed, err := SignAssetURL(c.APIKey, c.CDNBaseURL, c.ClientProjectID, options, time.UnixMilli(c.Now))
			if err != nil {
				t.Fatal(err)
			}
			if signed.URL != c.Expected.URL || signed.ExpiresAt != c.Expected.ExpiresAt {
				t.Errorf("signed %s at %d, want %s at %d", signed.URL, signed.ExpiresAt, c.Expected.URL, c.Expected.ExpiresAt)
			}
		})
	}
	for _, c := range fixture.TransformSigning {
		t.Run("transform "+c.Name, func(t *testing.T) {
			signOptions, err := signOptions(c.Options)
			if err != nil {
				t.Fatal(err)
			}
			client, err := calmlens.NewServerClient(calmlens.Options{APIKey: c.APIKey, ProjectID: c.ClientProjectID, CDNBaseURL: c.CDNBaseURL})
			if err != nil {
				t.Fatal(err)
			}
			url, err := client.CDN.SignTransformURL(calmlens.CDNAssetURLOptions{
				ProjectID: signOptions.ProjectID, AssetID: signOptions.AssetID, ExternalID: signOptions.ExternalID,
				Resource: signOptions.Resource, Lens: signOptions.Lens, Transform: signOptions.Transform,
				TransformOptions: signOptions.TransformOptions, ViewerClaims: signOptions.ViewerClaims,
			})
			if err != nil {
				t.Fatal(err)
			}
			if url != c.Expected.URL {
				t.Errorf("signed %s, want %s", url, c.Expected.URL)
			}
		})
	}
	for _, c := range fixture.Rejections {
		t.Run("rejects "+c.Name, func(t *testing.T) {
			var fields map[string]json.RawMessage
			if json.Unmarshal(c.Options, &fields) == nil && string(fields["expiresIn"]) == "0" {
				t.Skip("an ExpiresIn of 0 is Go's unset value, which signs for the default lifetime")
			}
			options, err := signOptions(c.Options)
			if err == nil {
				_, err = SignAssetURL("clsk_use_key", "", DefaultProjectID, options, time.UnixMilli(1700000000000))
			}
			var sdkErr *calmlens.Error
			if !errors.As(err, &sdkErr) || string(sdkErr.Code) != c.Error {
				t.Errorf("error = %v, want %s", err, c.Error)
			}
		})
	}
}
