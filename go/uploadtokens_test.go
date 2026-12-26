package calmlens

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

func TestAnUploadTokenFixesItsAsset(t *testing.T) {
	c, _ := setup(t)
	signed, err := c.ClientTokens.Sign(context.Background(), SignClientTokenOptions{Upload: &ClientTokenUploadOptions{
		UploaderID: "uploader-1", SingleUse: Ptr(false), Name: Ptr("photo.jpg"), Visibility: VisibilityPrivate,
		ProcessingOptions: &ProcessingOptions{RetainContent: Ptr(true)}, MaxSizeInBytes: Ptr(int64(1024)),
		AllowedContentTypes: []string{"image/jpeg", "image/png"}, Metadata: map[string]any{"order": 7}, Tags: []string{"source"}, PolicyID: Ptr("pol_1"),
	}})
	if err != nil {
		t.Fatal(err)
	}
	body, _, _ := strings.Cut(strings.TrimPrefix(signed.Token, "clct_"), ".")
	data, err := base64.RawURLEncoding.DecodeString(body)
	if err != nil {
		t.Fatal(err)
	}
	var claims struct {
		U map[string]any `json:"u"`
	}
	if err := json.Unmarshal(data, &claims); err != nil {
		t.Fatal(err)
	}
	want := map[string]any{
		"u": "uploader-1", "l": "photo.jpg", "v": "private", "o": map[string]any{"retainContent": true}, "s": 1024.0,
		"c": "image/jpeg,image/png", "m": map[string]any{"order": 7.0}, "g": []any{"source"}, "y": "pol_1",
	}
	if !reflect.DeepEqual(claims.U, want) {
		t.Fatalf("claims = %v, want %v", claims.U, want)
	}
}

func TestAnUploadTokenTheAPIWouldRefuseIsNotSigned(t *testing.T) {
	c, _ := setup(t)
	for name, upload := range map[string]ClientTokenUploadOptions{
		"blank name":        {Name: Ptr(" ")},
		"visibility":        {Visibility: "hidden"},
		"no size":           {MaxSizeInBytes: Ptr(int64(0))},
		"no types":          {AllowedContentTypes: []string{}},
		"type":              {AllowedContentTypes: []string{"not a type"}},
		"metadata too long": {Metadata: map[string]any{"a": strings.Repeat("x", 8192)}},
		"blank tag":         {Tags: []string{""}},
		"blank policy":      {PolicyID: Ptr(" ")},
		"policy too long":   {PolicyID: Ptr(strings.Repeat("p", 65))},
	} {
		upload.UploaderID = "uploader-1"
		if _, err := c.ClientTokens.Sign(context.Background(), SignClientTokenOptions{Upload: &upload}); CodeOf(err) != CodeSDKInvalidArgument {
			t.Errorf("%s: %v", name, err)
		}
	}
}
