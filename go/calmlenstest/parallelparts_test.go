package calmlenstest

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"testing"

	"calmlens.com/go/calmlens"
)

func sum(data []byte) string {
	digest := sha256.Sum256(data)
	return hex.EncodeToString(digest[:])
}

func TestPartsOfAParallelUploadArriveInAnyOrder(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	file := bytes.Repeat([]byte("0123456789"), 1_100_000)
	const size = 5 << 20
	total := int64(len(file))
	start := func(whole string) *calmlens.Asset {
		t.Helper()
		asset, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "clip.mp4", TotalSizeInBytes: &total, TotalSHA256: whole, ParallelParts: true,
			Part: &calmlens.Content{Type: "video/mp4", Bytes: file[:size], PartNumber: 1, SHA256: sum(file[:size])}})
		if err != nil {
			t.Fatal(err)
		}
		return asset
	}
	send := func(asset *calmlens.Asset, n int, data []byte, checksum string) (*calmlens.Asset, error) {
		return c.Assets.UploadPart(ctx, calmlens.UploadAssetPartOptions{AssetID: asset.ID, Part: calmlens.Content{Bytes: data, PartNumber: n, SHA256: checksum}})
	}

	asset := start(sum(file))
	if asset.Upload.ExpiresAt == nil || *asset.Upload.ExpiresAt <= asset.CreatedAt {
		t.Fatal("an unfinished upload has no expiry")
	}
	if _, err = send(asset, 3, file[2*size:], sum(file)); calmlens.CodeOf(err) != calmlens.CodeUploadChecksumMismatch {
		t.Fatal(err)
	}
	third, err := send(asset, 3, file[2*size:], sum(file[2*size:]))
	if err != nil || third.Upload.Status != calmlens.UploadStatusUploading || *third.Upload.PartsReceived != 2 {
		t.Fatal(third, err)
	}
	other := bytes.Repeat([]byte("x"), len(file)-2*size)
	if _, err = send(asset, 3, other, sum(other)); calmlens.CodeOf(err) != calmlens.CodeUploadPartConflict {
		t.Fatal(err)
	}
	done, err := send(asset, 2, file[size:2*size], "")
	if err != nil || done.Upload.Status != calmlens.UploadStatusCompleted || done.Upload.ExpiresAt != nil || *done.Content.SizeInBytes != total {
		t.Fatal(done, err)
	}

	wrong := start(sum(file[:10]))
	if _, err = send(wrong, 2, file[size:2*size], ""); err != nil {
		t.Fatal(err)
	}
	if _, err = send(wrong, 3, file[2*size:], ""); calmlens.CodeOf(err) != calmlens.CodeUploadChecksumMismatch {
		t.Fatal(err)
	}
	if _, err = c.Assets.Retrieve(ctx, calmlens.RetrieveAssetOptions{AssetID: wrong.ID}); calmlens.CodeOf(err) != calmlens.CodeAssetNotFound {
		t.Fatal(err)
	}
}

func TestAnUploadTokensPolicyModeratesItsAsset(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	policy, err := c.Policies.Create(ctx, calmlens.CreatePolicyOptions{PresetID: calmlens.PolicyPresetKids})
	if err != nil {
		t.Fatal(err)
	}
	uploaders, err := c.Uploaders.Ensure(ctx, calmlens.EnsureUploadersOptions{Uploaders: []calmlens.UploaderDefinition{{Key: "photos", Name: "Photos"}}})
	if err != nil {
		t.Fatal(err)
	}
	upload := func(policyID string) (*calmlens.Asset, error) {
		uploader := uploaders.Uploaders[0].ID
		token, err := c.ClientTokens.Sign(ctx, calmlens.SignClientTokenOptions{Upload: &calmlens.ClientTokenUploadOptions{UploaderID: uploader, PolicyID: &policyID}})
		if err != nil {
			t.Fatal(err)
		}
		return c.ReceiveUploaderUpload(ctx, UploaderUpload{UploaderID: uploader, UploadToken: token.Token, Name: "photo.png", ContentType: "image/png", Bytes: []byte("png")})
	}
	asset, err := upload(policy.ID)
	if err != nil || asset.PolicyID == nil || *asset.PolicyID != policy.ID {
		t.Fatal(asset, err)
	}
	if _, err = upload("pol_00000000000000000000"); calmlens.CodeOf(err) != calmlens.CodePolicyNotFound {
		t.Fatal(err)
	}
}
