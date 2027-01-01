package calmlenstest

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"calmlens.com/go/calmlens"
	"calmlens.com/go/calmlens/internal/fixtures"
)

func TestMockLifecycle(t *testing.T) {
	c, err := NewServerClient(Options{Now: func() int64 { return 123 }})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	root, err := c.Folders.Create(ctx, calmlens.CreateFolderOptions{Name: "Root"})
	if err != nil {
		t.Fatal(err)
	}
	child, err := c.Folders.Create(ctx, calmlens.CreateFolderOptions{Name: "Child", ParentID: &root.ID})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = c.Folders.Move(ctx, calmlens.MoveFolderOptions{FolderID: root.ID, ParentID: &child.ID}); err == nil {
		t.Fatal("cycle allowed")
	}
	if err = c.Folders.Delete(ctx, calmlens.FolderIDOptions{FolderID: root.ID}); err == nil {
		t.Fatal("deleted nonempty folder")
	}
	if _, err = c.Folders.Create(ctx, calmlens.CreateFolderOptions{Name: "Root"}); err == nil {
		t.Fatal("duplicate allowed")
	}
	keep := &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(true)}
	a, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: "text", ProcessingOptions: keep, Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("hello")}})
	if err != nil || a.Classification.Status != calmlens.ClassificationStatusCompleted || (a.Classification.Moderation.Decision == nil || *a.Classification.Moderation.Decision != calmlens.ModerationDecisionAllowed) || *a.Classification.CompletedAt != 123 ||
		a.Content.Status != calmlens.ContentStatusStored || *a.Content.Format != "text/plain" || *a.Content.SizeInBytes != 5 || a.CreatedAt != 123 {
		t.Fatal(a, err)
	}
	page, err := c.Assets.List(ctx, calmlens.ListAssetsOptions{})
	if err != nil || len(page.Items) != 1 {
		t.Fatal(page, err)
	}
	c.DatabaseStorage.Assets[a.ID]["classification"].(calmlens.JSON)["status"] = string(calmlens.ClassificationStatusFailed)
	c.DatabaseStorage.Assets[a.ID]["classification"].(calmlens.JSON)["moderation"].(calmlens.JSON)["decision"] = nil
	a, err = c.Assets.Retry(ctx, calmlens.AssetIDOptions{AssetID: a.ID})
	if err != nil || a.Classification.Status != calmlens.ClassificationStatusProcessing || a.Classification.Moderation.Decision != nil || a.Classification.CompletedAt != nil {
		t.Fatal(a, err)
	}
	if _, err = c.Assets.Retry(ctx, calmlens.AssetIDOptions{AssetID: a.ID}); calmlens.CodeOf(err) != calmlens.CodeAssetNotRetryable {
		t.Fatal("retried processing asset", err)
	}
	failing, err := NewServerClient(Options{Moderate: func(input ModerationInput) *Decision {
		if input.Trigger == TriggerUpload {
			return NewDecision(OutcomeFailed)
		}
		return nil
	}})
	if err != nil {
		t.Fatal(err)
	}
	failed, err := failing.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "f", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("f")}})
	if err != nil || failed.Classification.Status != calmlens.ClassificationStatusFailed || failed.Classification.FailureReason == nil ||
		*failed.Classification.FailureReason != calmlens.AssetFailureReasonProcessingError {
		t.Fatal(failed, err)
	}
	failed, err = failing.Assets.Retry(ctx, calmlens.AssetIDOptions{AssetID: failed.ID})
	if err != nil || failed.Classification.Status != calmlens.ClassificationStatusProcessing || failed.Classification.FailureReason != nil {
		t.Fatal(failed, err)
	}
	res, err := c.CDN.Serve(ctx, calmlens.CDNServeOptions{CDNAssetURLOptions: calmlens.CDNAssetURLOptions{AssetID: a.ID}})
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != 403 {
		t.Fatal(res.StatusCode)
	}
	// The retried asset is still being moderated, which the CDN withholds; finish it first.
	if _, err = c.CompleteProcessing(a.ID, nil); err != nil {
		t.Fatal(err)
	}
	c.DatabaseStorage.Assets[a.ID]["visibility"] = "public"
	res, err = c.CDN.Serve(ctx, calmlens.CDNServeOptions{CDNAssetURLOptions: calmlens.CDNAssetURLOptions{AssetID: a.ID, Resource: calmlens.ResourceOriginal}})
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if string(body) != "hello" || res.StatusCode != 200 {
		t.Fatal(string(body), res.StatusCode)
	}
	// The grant carries whole seconds, rounded up.
	signed, err := c.CDN.SignAssetURL(calmlens.SignAssetURLOptions{AssetID: a.ID, ExpiresIn: 1})
	if err != nil || signed.ExpiresAt != 2000 {
		t.Fatal(signed, err)
	}
}

// A grant serves until its expiry, then the CDN refuses it; a held asset can't be signed.
func TestDecisionPendingReviewIsRequestedWhenApplied(t *testing.T) {
	c, err := NewServerClient(Options{
		Now: func() int64 { return 1234 },
		Moderate: func(ModerationInput) *Decision {
			return NewDecision(OutcomeLimited).PendingReview(PendingReviewUncertain, "violence")
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	asset, err := c.Assets.Classify(context.Background(), calmlens.SubmitAssetOptions{Name: "a.txt", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("hi")}})
	if err != nil {
		t.Fatal(err)
	}
	want := &calmlens.AssetPendingReview{RequestedAt: 1234, Reason: PendingReviewUncertain, UncertainCategories: []calmlens.Category{"violence"}}
	if got := asset.Classification.Moderation.PendingReview; !sameJSON(got, want) {
		t.Fatalf("%+v", got)
	}
}

// The shared scenarios upload through an uploader whole; a multipart upload's first part is checked
// against its declared total and takes the uploader's fields too.
func TestUploaderAppliesToAMultipartFirstPart(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	limit := int64(10)
	if _, err = c.Projects.RetrieveSettings(ctx, calmlens.RetrieveProjectSettingsOptions{}); err != nil {
		t.Fatal(err)
	}
	uploaders, err := c.Uploaders.Ensure(ctx, calmlens.EnsureUploadersOptions{Uploaders: []calmlens.UploaderDefinition{
		{Key: "small", Name: "Small", Visibility: calmlens.VisibilityPublic, MaxSizeInBytes: &limit, AllowedContentTypes: []string{"image/*"}},
	}})
	if err != nil {
		t.Fatal(err)
	}
	id := &uploaders.Uploaders[0].ID
	first := func(total int64, kind string) calmlens.SubmitAssetOptions {
		return calmlens.SubmitAssetOptions{Name: "a", UploaderID: id, TotalSizeInBytes: &total, Part: &calmlens.Content{Type: kind, Base64: calmlens.Ptr("aGVsbG8="), PartNumber: 1, IsFinal: total == 5}}
	}
	var tooLarge *calmlens.Error
	if _, err = c.Assets.Create(ctx, first(11, "image/png")); !errors.As(err, &tooLarge) || tooLarge.Code != calmlens.CodeUploadTooLarge || tooLarge.Details["source"] != "uploader" {
		t.Fatal(err)
	}
	var refused *calmlens.Error
	if _, err = c.Assets.Create(ctx, first(5, "application/pdf")); !errors.As(err, &refused) || refused.Code != calmlens.CodeUploadUnsupportedType || refused.Details["source"] != "uploader" {
		t.Fatal(err)
	}
	asset, err := c.Assets.Create(ctx, first(5, "image/png"))
	if err != nil {
		t.Fatal(err)
	}
	if asset.Visibility != calmlens.VisibilityPublic {
		t.Fatal(asset.Visibility)
	}
}

func TestMockSignedAssetURLExpiresAndHeldAssetsAreNotServed(t *testing.T) {
	now := int64(1000)
	c, err := NewServerClient(Options{APIKey: CreateMockAPIKey([]Grant{{Actions: []string{"assets:share"}}}), Now: func() int64 { return now }})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	a, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: "a.png", Visibility: calmlens.VisibilityPrivate,
		ProcessingOptions: &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(true)},
		Content:           &calmlens.Content{Type: "image/png", Bytes: []byte("hello")}})
	if err != nil {
		t.Fatal(err)
	}
	signed, err := c.CDN.SignAssetURL(calmlens.SignAssetURLOptions{AssetID: a.ID, ExpiresIn: 60, Resource: calmlens.ResourceOriginal})
	if err != nil || signed.ExpiresAt != 61000 {
		t.Fatal(signed, err)
	}
	fetch := func() (int, string, calmlens.ErrorCode) {
		res, err := c.FetchCDN(ctx, signed.URL)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var failure struct{ Code calmlens.ErrorCode }
		body, _ := io.ReadAll(res.Body)
		_ = json.Unmarshal(body, &failure)
		return res.StatusCode, res.Header.Get("Cache-Control"), failure.Code
	}
	now = signed.ExpiresAt - 12_999
	if status, cache, _ := fetch(); status != http.StatusOK || cache != "private, max-age=12, must-revalidate" {
		t.Fatal("seconds remaining:", status, cache)
	}
	now = signed.ExpiresAt - 1
	if status, cache, _ := fetch(); status != http.StatusOK || cache != "private, max-age=0, must-revalidate" {
		t.Fatal("before expiry:", status, cache)
	}
	now = signed.ExpiresAt
	if status, _, code := fetch(); status != http.StatusForbidden || code != calmlens.CodeSignedURLExpired {
		t.Fatal("at expiry:", status, code)
	}
	now = 1000
	c.DatabaseStorage.Assets[a.ID]["content"].(calmlens.JSON)["safetyHold"] = calmlens.JSON{"reason": "csam-suspected"}
	if status, _, code := fetch(); status != http.StatusForbidden || code != "asset/not-available" {
		t.Fatal("served a held asset:", status, code)
	}
}

// The mock's CDN serves only grants its own API key signed for its project, intact; a grant by
// external ID finds the asset uploaded with it.
func TestMockCDNChecksTheGrantsKeyAndSignature(t *testing.T) {
	c, err := NewServerClient(Options{APIKey: CreateMockAPIKey([]Grant{{Actions: []string{"assets:share"}}})})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if _, err = c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: "a.png", ExternalID: calmlens.Ptr("post.1"), Visibility: calmlens.VisibilityPrivate,
		ProcessingOptions: &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(true)},
		Content:           &calmlens.Content{Type: "image/png", Bytes: []byte("hello")}}); err != nil {
		t.Fatal(err)
	}
	status := func(u string) (int, calmlens.ErrorCode) {
		res, err := c.FetchCDN(ctx, u)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var failure struct{ Code calmlens.ErrorCode }
		body, _ := io.ReadAll(res.Body)
		_ = json.Unmarshal(body, &failure)
		return res.StatusCode, failure.Code
	}
	signed, err := c.CDN.SignAssetURL(calmlens.SignAssetURLOptions{ExternalID: "post.1"})
	if err != nil {
		t.Fatal(err)
	}
	if code, _ := status(signed.URL); code != http.StatusOK {
		t.Fatal("own grant:", code)
	}
	other, err := calmlens.NewServerClient(calmlens.Options{APIKey: "sk_other", ProjectID: "project-1", CDNBaseURL: "https://mock.calmlens.invalid/v1"})
	if err != nil {
		t.Fatal(err)
	}
	foreign, err := other.CDN.SignAssetURL(calmlens.SignAssetURLOptions{ExternalID: "post.1"})
	if err != nil {
		t.Fatal(err)
	}
	if _, code := status(foreign.URL); code != calmlens.CodeSignedURLInvalid {
		t.Fatal("another key's grant:", code)
	}
	// Like the CDN, a grant lasting over 24 hours (and a minute for clock skew) is refused with
	// the longest a signed URL may last.
	long, err := c.CDN.SignAssetURL(calmlens.SignAssetURLOptions{ExternalID: "post.1", ExpiresIn: calmlens.MaxSignedURLExpiresIn + 120})
	if err != nil {
		t.Fatal(err)
	}
	res, err := c.FetchCDN(ctx, long.URL)
	if err != nil {
		t.Fatal(err)
	}
	var lifetime struct {
		Code    calmlens.ErrorCode
		Details map[string]any
	}
	_ = json.NewDecoder(res.Body).Decode(&lifetime)
	res.Body.Close()
	if res.StatusCode != http.StatusForbidden || lifetime.Code != calmlens.CodeSignedURLInvalid || lifetime.Details["maxExpiresInSeconds"] != float64(calmlens.MaxSignedURLExpiresIn) {
		t.Fatalf("a grant lasting over 24 hours: %d %+v", res.StatusCode, lifetime)
	}
	// Like the CDN, a region claim must be a country.
	for _, claims := range []string{`{"region":"XX"}`, `{"region":"EU"}`, `{"ageConfirmed":"yes"}`, `{"colour":"red"}`, `null`} {
		if code, failure := status(signed.URL + "?viewerClaims=" + url.QueryEscape(claims)); code != http.StatusBadRequest || failure != calmlens.CodeViewerClaimsInvalid {
			t.Fatalf("claims %s: %d %s", claims, code, failure)
		}
	}
	if code, _ := status(signed.URL + "?viewerClaims=" + url.QueryEscape(`{"region":"DE","ageConfirmed":true}`)); code != http.StatusOK {
		t.Fatal("a country's claims:", code)
	}
	tampered := strings.Replace(signed.URL, "/rendered", "", 1)
	tampered = tampered[:len(tampered)-2] + "AA/rendered"
	if _, code := status(tampered); code != calmlens.CodeSignedURLInvalid {
		t.Fatal("tampered grant:", code)
	}
}

func TestMockCDNChecksTransformBoundGrants(t *testing.T) {
	c, err := NewServerClient(Options{APIKey: CreateMockAPIKey([]Grant{{Actions: []string{"assets:share"}}})})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	a, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{
		Name: "a.png", Visibility: calmlens.VisibilityPrivate,
		ProcessingOptions: &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(true)},
		Content:           &calmlens.Content{Type: "image/png", Bytes: []byte("hello")},
	})
	if err != nil {
		t.Fatal(err)
	}
	status := func(u string) (int, calmlens.ErrorCode) {
		res, err := c.FetchCDN(ctx, u)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var failure struct{ Code calmlens.ErrorCode }
		body, _ := io.ReadAll(res.Body)
		_ = json.Unmarshal(body, &failure)
		return res.StatusCode, failure.Code
	}
	signed, err := c.CDN.SignAssetURL(calmlens.SignAssetURLOptions{
		AssetID:   a.ID,
		Transform: "width=640,overlays.0.text=Sample",
	})
	if err != nil {
		t.Fatal(err)
	}
	if code, _ := status(signed.URL); code != http.StatusOK {
		t.Fatalf("signed transform URL: %d", code)
	}
	base, _, _ := strings.Cut(signed.URL, "/rendered/")
	for _, allowed := range []string{
		base + "/rendered/width=640,overlays.0.text=Sample,format=webp,dpr=2",
		base + "/info",
	} {
		if code, failure := status(allowed); code != http.StatusOK {
			t.Fatalf("expected 200 for %s, got %d (%s)", allowed, code, failure)
		}
	}
	for _, denied := range []string{
		base + "/rendered/width=640",
		base + "/rendered",
		base + "/rendered/@sm",
		base + "/original",
		base + "/preview/width=640,overlays.0.text=Sample",
	} {
		if code, failure := status(denied); code != http.StatusForbidden || failure != calmlens.CodeSignedURLNotGranted {
			t.Fatalf("expected 403 signed-url/not-granted for %s, got %d (%s)", denied, code, failure)
		}
	}
}
func TestMockCapturesRequestsAndAcceptsClientOptions(t *testing.T) {
	c, err := NewServerClient(Options{ProjectID: "my project", BaseURL: "http://localhost:8787/api/v1/", Timeout: time.Second})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	folder, err := c.Folders.Create(ctx, calmlens.CreateFolderOptions{Name: "Inbox"})
	if err != nil {
		t.Fatal(err)
	}
	a, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "note", FolderID: &folder.ID, Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("hi")}})
	if err != nil || a.Classification.Status != calmlens.ClassificationStatusProcessing || a.Classification.Moderation.Decision != nil || a.Content.Status != calmlens.ContentStatusStored {
		t.Fatal(a, err)
	}
	if _, err = c.Assets.Retrieve(ctx, calmlens.RetrieveAssetOptions{AssetID: a.ID}); err != nil {
		t.Fatal(err)
	}
	requests := c.Requests()
	if len(requests) != 3 {
		t.Fatalf("captured %d requests", len(requests))
	}
	create := requests[0]
	if create.Method != "POST" || create.Path != "/projects/my project/folders" || create.Body["name"] != "Inbox" {
		t.Fatalf("%+v", create)
	}
	upload := requests[1]
	// Text arrives as JSON with the asset's fields; only wait is in the query.
	if upload.Path != "/projects/my project/assets" || upload.Header.Get("X-CalmLens-Upload") != "" || len(upload.Query) != 1 || upload.Query.Get("wait") != "false" || !reflect.DeepEqual(upload.Body, calmlens.JSON{"name": "note", "folderId": folder.ID, "content": map[string]any{"plainText": "hi", "type": "text/plain"}}) || upload.File != nil {
		t.Fatalf("%+v", upload)
	}
	if requests[2].Method != "GET" || requests[2].Path != "/assets/"+a.ID || !reflect.DeepEqual(create.Status, calmlens.Ptr(http.StatusCreated)) || !reflect.DeepEqual(requests[2].Status, calmlens.Ptr(http.StatusOK)) {
		t.Fatalf("%+v", requests[2])
	}
	c.ClearRequests()
	if len(c.Requests()) != 0 {
		t.Fatal("requests not cleared")
	}
	if _, err = NewServerClient(Options{Timeout: -time.Second}); err == nil {
		t.Fatal("invalid timeout accepted")
	}
	if _, err = NewServerClient(Options{BaseURL: "localhost"}); err == nil {
		t.Fatal("invalid base URL accepted")
	}
}

func TestMockAppliesUploadTimeoutAndResponseSizeLimit(t *testing.T) {
	if _, err := NewServerClient(Options{UploadTimeout: -time.Second}); calmlens.CodeOf(err) != calmlens.CodeSDKInvalidConfig {
		t.Fatal("invalid upload timeout accepted", err)
	}
	c, err := NewServerClient(Options{UploadTimeout: time.Minute, MaxResponseBytes: 64})
	if err != nil {
		t.Fatal(err)
	}
	// The limit applies to the mock's answers as to the API's.
	_, err = c.Assets.Create(context.Background(), calmlens.SubmitAssetOptions{Name: "note", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("hi")}})
	if calmlens.CodeOf(err) != calmlens.CodeSDKResponseTooLarge {
		t.Fatal("response size limit not applied", err)
	}
}

func TestMockSimulatesTransportFailures(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	offline := errors.New("connection reset by peer")
	if err = c.FailNextRequest(RequestFailure{Err: offline}, RequestFailure{Err: context.DeadlineExceeded}); err != nil {
		t.Fatal(err)
	}
	_, err = c.Folders.List(ctx, calmlens.ListFoldersOptions{})
	var sdk *calmlens.Error
	if !errors.As(err, &sdk) || sdk.Code != "sdk/transport-error" || !errors.Is(err, offline) {
		t.Fatalf("transport failure: %v", err)
	}
	_, err = c.Assets.Retrieve(ctx, calmlens.RetrieveAssetOptions{AssetID: "missing"})
	if !errors.As(err, &sdk) || sdk.Code != "sdk/timeout" || !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("timeout: %v", err)
	}
	if _, err = c.Folders.List(ctx, calmlens.ListFoldersOptions{}); err != nil {
		t.Fatalf("failure queue not drained: %v", err)
	}
	requests := c.Requests()
	if len(requests) != 3 || requests[0].Status != nil || requests[1].Status != nil || !reflect.DeepEqual(requests[2].Status, calmlens.Ptr(http.StatusOK)) {
		t.Fatalf("failed requests should be captured without a status: %+v", requests)
	}
}

func TestMockRefusesFailuresItCannotInject(t *testing.T) {
	c, _ := NewServerClient(Options{})
	for name, failure := range map[string]RequestFailure{
		// The shared scenarios cover a misspelt operation and details or Retry-After on a timeout.
		"unknown code":                     {Code: "upload/no-such-error"},
		"no code or error":                 {Operation: "assets.create"},
		"code and error":                   {Code: FailureTimeout, Err: errors.New("offline")},
		"details on a transport error":     {Err: errors.New("offline"), Details: calmlens.JSON{"reason": "slow"}},
		"Retry-After on a transport error": {Err: errors.New("offline"), RetryAfter: calmlens.Ptr(time.Second)},
		"fractional Retry-After":           {Code: calmlens.CodeUsageFreeUploadsExhausted, RetryAfter: calmlens.Ptr(1500 * time.Millisecond)},
	} {
		if err := c.FailNextRequest(RequestFailure{Code: FailureTimeout}, failure); calmlens.CodeOf(err) != calmlens.CodeSDKInvalidArgument {
			t.Errorf("%s: got %v, want sdk/invalid-argument", name, err)
		}
	}
	// A refused call queues nothing, not even its valid failures.
	if _, err := c.Folders.List(context.Background(), calmlens.ListFoldersOptions{}); err != nil {
		t.Fatalf("a refused failure was queued: %v", err)
	}
}

func TestOperationsListsTheNamesAFailureAccepts(t *testing.T) {
	c, _ := NewServerClient(Options{})
	operations := Operations()
	if !slices.Contains(operations, "assets.uploadPart") || !slices.Contains(operations, "cdn.serve") {
		t.Fatalf("operations: %v", operations)
	}
	for _, operation := range operations {
		if err := c.FailNextRequest(RequestFailure{Code: FailureTimeout, Operation: operation}); err != nil {
			t.Errorf("%s: %v", operation, err)
		}
	}
	// Changing the returned slice doesn't change what the mock accepts.
	operations[0] = "assets.upload_part"
	if err := c.FailNextRequest(RequestFailure{Code: FailureTimeout, Operation: "assets.upload_part"}); calmlens.CodeOf(err) != calmlens.CodeSDKInvalidArgument {
		t.Fatalf("got %v, want sdk/invalid-argument", err)
	}
}

func TestMockRefusesStandingFailuresWithACount(t *testing.T) {
	c, _ := NewServerClient(Options{})
	// FailRequests fails every request, so a count is refused, and nothing is queued.
	if err := c.FailRequests(RequestFailure{Code: FailureTimeout}, RequestFailure{Code: FailureTimeout, Times: 2}); calmlens.CodeOf(err) != calmlens.CodeSDKInvalidArgument {
		t.Fatalf("got %v, want sdk/invalid-argument", err)
	}
	if _, err := c.Folders.List(context.Background(), calmlens.ListFoldersOptions{}); err != nil {
		t.Fatalf("a refused failure was queued: %v", err)
	}
}

func TestMockServesOnlyAbsoluteURLsWithAContentType(t *testing.T) {
	c, _ := NewServerClient(Options{})
	for name, served := range map[string][2]string{
		"relative URL": {"/photo.png", "image/png"},
		"no host":      {"https:photo.png", "image/png"},
		"blank type":   {"https://example.test/photo", "  "},
	} {
		if err := c.ServeURL(served[0], []byte("hello"), served[1]); calmlens.CodeOf(err) != calmlens.CodeSDKInvalidArgument {
			t.Errorf("%s: got %v, want sdk/invalid-argument", name, err)
		}
	}
	// URLs are compared once parsed, so the host's case doesn't matter.
	if err := c.ServeURL("https://EXAMPLE.test/photo", []byte("hello"), "image/png"); err != nil {
		t.Fatal(err)
	}
	asset, err := c.Assets.Classify(context.Background(), calmlens.SubmitAssetOptions{Name: "photo", URL: "https://example.test/photo"})
	if err != nil || asset.Type != calmlens.AssetTypeImage || asset.Content.SizeInBytes == nil || *asset.Content.SizeInBytes != 5 {
		t.Fatalf("got %+v, %v", asset, err)
	}
}

// harassment.insult is a test input signal; the qualifier it declares is harassment-abuse.
func TestDecisionRefusesAnUnknownQualifierWithTheTestInputDetails(t *testing.T) {
	err := NewDecision(OutcomeBlocked).Flag("harassment", 0.93, map[string]float64{"harassment-insult": 0.91}).Err()
	var sdkError *calmlens.Error
	if !errors.As(err, &sdkError) || sdkError.Code != calmlens.CodeSDKInvalidArgument {
		t.Fatalf("got %v, want sdk/invalid-argument", err)
	}
	details := sdkError.Details
	allowed, _ := details["allowed"].([]string)
	if details["category"] != "harassment" || details["qualifier"] != "harassment-insult" || details["reason"] != "unknown-qualifier" ||
		!slices.Contains(allowed, "harassment-abuse") {
		t.Fatalf("details %v", details)
	}
}

func TestMockReturnsAnInvalidModerateDecisionFromTheRequest(t *testing.T) {
	c, _ := NewServerClient(Options{Moderate: func(ModerationInput) *Decision {
		return NewDecision(OutcomeBlocked).Flag("violence", 2, nil)
	}})
	_, err := c.Assets.Classify(context.Background(), calmlens.SubmitAssetOptions{Name: "n", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("x")}})
	if calmlens.CodeOf(err) != calmlens.CodeSDKInvalidArgument {
		t.Fatalf("got %v, want sdk/invalid-argument", err)
	}
	if len(c.DatabaseStorage.Assets) != 0 {
		t.Fatal("the refused upload was stored")
	}
}

func TestMockErrorsUseAPIStatusesAndShape(t *testing.T) {
	c, _ := NewServerClient(Options{})
	ctx := context.Background()
	_, err := c.Assets.Retrieve(ctx, calmlens.RetrieveAssetOptions{AssetID: "asset_00000000000000000099"})
	var apiErr *calmlens.Error
	if !errors.As(err, &apiErr) || apiErr.Status != 404 || apiErr.Code != calmlens.CodeAssetNotFound || apiErr.Details == nil || len(apiErr.Details) != 0 || apiErr.RequestID == "" || !calmlens.IsNotFound(err) {
		t.Fatalf("%#v", apiErr)
	}
	folder, _ := c.Folders.Create(ctx, calmlens.CreateFolderOptions{Name: "Box"})
	if _, err = c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "n", FolderID: &folder.ID, Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("x")}}); err != nil {
		t.Fatal(err)
	}
	err = c.Folders.Delete(ctx, calmlens.FolderIDOptions{FolderID: folder.ID})
	if !errors.As(err, &apiErr) || apiErr.Status != 409 || apiErr.Code != calmlens.CodeFolderNotEmpty {
		t.Fatal(err)
	}
}

func TestMockListHonoursFilterSortAndFolder(t *testing.T) {
	now := int64(0)
	c, _ := NewServerClient(Options{Now: func() int64 { now++; return now }})
	ctx := context.Background()
	folder, _ := c.Folders.Create(ctx, calmlens.CreateFolderOptions{Name: "Inbox"})
	create := func(name string, folderID *string) string {
		a, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: name, FolderID: folderID, Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr(name)}})
		if err != nil {
			t.Fatal(err)
		}
		return a.ID
	}
	create("b", nil)
	blocked := create("a", &folder.ID)
	create("c", &folder.ID)
	c.DatabaseStorage.Assets[blocked]["classification"].(calmlens.JSON)["moderation"].(calmlens.JSON)["decision"] = string(calmlens.ModerationStatusBlocked)
	names := func(options calmlens.ListAssetsOptions) string {
		page, err := c.Assets.List(ctx, options)
		if err != nil {
			t.Fatal(err)
		}
		out := []string{}
		for _, a := range page.Items {
			out = append(out, a.Name)
		}
		return fmt.Sprint(out)
	}
	if got := names(calmlens.ListAssetsOptions{Sort: "-createdAt"}); got != "[c a b]" {
		t.Fatal(got)
	}
	if got := names(calmlens.ListAssetsOptions{Filter: calmlens.Ptr("classification.moderation.decision==null"), Sort: "-createdAt"}); got != "[c b]" {
		t.Fatal(got)
	}
	if got := names(calmlens.ListAssetsOptions{Filter: calmlens.Ptr("classification.moderation.decision==blocked,name=in=(b,x)"), Sort: "-createdAt"}); got != "[a b]" {
		t.Fatal(got)
	}
	if got := names(calmlens.ListAssetsOptions{Filter: calmlens.Ptr("classification.status==processing;content.format==text/plain"), Sort: "createdAt"}); got != "[b a c]" {
		t.Fatal(got)
	}
	if got := names(calmlens.ListAssetsOptions{Filter: calmlens.Ptr("folderId==" + folder.ID)}); got != "[c a]" {
		t.Fatal(got)
	}
	if got := names(calmlens.ListAssetsOptions{Filter: calmlens.Ptr("folderId==null")}); got != "[b]" {
		t.Fatal(got)
	}
}

func TestMockRendersEachTypeAtUploadAndAtDecision(t *testing.T) {
	c, _ := NewServerClient(Options{})
	ctx := context.Background()
	keep := &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(true)}
	submit := func(queued bool, options calmlens.SubmitAssetOptions) *calmlens.Asset {
		t.Helper()
		options.ProcessingOptions, options.Visibility = keep, calmlens.VisibilityPublic
		submit := c.Assets.Classify
		if queued {
			submit = c.Assets.Create
		}
		a, err := submit(ctx, options)
		if err != nil {
			t.Fatal(options.Name, err)
		}
		return a
	}
	file := func(name, mime string) calmlens.SubmitAssetOptions {
		return calmlens.SubmitAssetOptions{Name: name, Content: &calmlens.Content{Type: mime, Bytes: []byte("hello")}}
	}
	type rendering struct {
		kind, format string
		peaks        bool
		preview      bool
	}
	check := func(a *calmlens.Asset, want *rendering, decided bool) {
		t.Helper()
		r, p := a.Content.Rendered, a.Content.Preview
		if want == nil {
			if r != nil || p != nil {
				t.Fatalf("%s: rendered %+v, preview %+v", a.Name, r, p)
			}
			return
		}
		if r == nil || string(r.Kind) != want.kind || r.Format != want.format || (r.Peaks != nil) != want.peaks || len(r.Peaks) != 0 {
			t.Fatalf("%s: rendered %+v", a.Name, r)
		}
		if (p != nil) != want.preview {
			t.Fatalf("%s: preview %+v", a.Name, p)
		}
		if p != nil && (p.Thumbhash != nil) != decided || p != nil && decided && *p.AverageColor != mockAverageColor {
			t.Fatalf("%s: preview %+v", a.Name, p)
		}
	}
	// At upload: an image, a PDF and browser-safe media render as uploaded; nothing else yet.
	for _, tc := range []struct {
		options calmlens.SubmitAssetOptions
		want    *rendering
	}{
		{file("a.png", "image/png"), &rendering{kind: "image", format: "image/png", preview: true}},
		{file("a.pdf", "application/pdf"), &rendering{kind: "pdf", format: "application/pdf"}},
		{file("a.ogg", "audio/ogg"), &rendering{kind: "audio", format: "audio/ogg"}},
		{file("a.mov", "video/quicktime"), nil},
		{file("a.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"), nil},
		{calmlens.SubmitAssetOptions{Name: "project", URL: "https://example.com"}, nil},
	} {
		check(submit(true, tc.options), tc.want, false)
	}
	// At decision, every type has its rendered file and preview, with the preview's ThumbHash.
	for _, tc := range []struct {
		options calmlens.SubmitAssetOptions
		want    *rendering
	}{
		{file("b.png", "image/png"), &rendering{kind: "image", format: "image/png", preview: true}},
		{calmlens.SubmitAssetOptions{Name: "project", URL: "https://example.com"}, &rendering{kind: "image", format: "image/png", preview: true}},
		{file("b.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"), &rendering{kind: "pdf", format: "application/pdf", preview: true}},
		{file("b.xlsx", "application/vnd.ms-excel"), nil},
		{file("b.mov", "video/quicktime"), &rendering{kind: "video", format: "video/mp4"}},
		{file("b.mp4", "video/mp4"), &rendering{kind: "video", format: "video/mp4"}},
		{file("b.wav", "audio/wav"), &rendering{kind: "audio", format: "audio/mp4", peaks: true, preview: true}},
		{file("b.txt", "text/plain"), nil},
		{file("b.bin", "application/json"), nil},
	} {
		a := submit(false, tc.options)
		// Audio, video, documents and websites are moderated in the background.
		if a.Classification.Status != calmlens.ClassificationStatusCompleted {
			var err error
			if a, err = c.CompleteProcessing(a.ID, nil); err != nil {
				t.Fatal(tc.options.Name, err)
			}
		}
		check(a, tc.want, true)
		if a.Type == calmlens.AssetTypeAudio && (*a.Content.Preview.Width != waveformWidth || *a.Content.Preview.Height != waveformHeight) {
			t.Fatalf("waveform preview: %+v", a.Content.Preview)
		}
	}
}

func TestMockServesStandInBytesForRenderedFilesAndPreviews(t *testing.T) {
	c, _ := NewServerClient(Options{})
	ctx := context.Background()
	a, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: "b.wav", Visibility: calmlens.VisibilityPublic,
		ProcessingOptions: &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(true)},
		Content:           &calmlens.Content{Type: "audio/wav", Bytes: []byte("hello")}})
	if err != nil {
		t.Fatal(err)
	}
	// Audio is moderated in the background; once allowed, the CDN may deliver it.
	if _, err := c.CompleteProcessing(a.ID, nil); err != nil {
		t.Fatal(err)
	}
	placeholder, err := placeholderPNG(mockThumbHash)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		resource                            calmlens.CDNResource
		transform, contentType, body, cache string
	}{
		{calmlens.ResourceOriginal, "", "audio/wav", "hello", "public, max-age=86400, must-revalidate"},
		{calmlens.ResourceRendered, "", "audio/mp4", "hello", "public, max-age=86400, must-revalidate"},
		{calmlens.ResourcePreview, "width=10", "image/png", string(placeholder), "public, max-age=86400, must-revalidate"},
	} {
		res, err := c.CDN.Serve(ctx, calmlens.CDNServeOptions{CDNAssetURLOptions: calmlens.CDNAssetURLOptions{AssetID: a.ID, Resource: tc.resource, Transform: tc.transform}})
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if res.StatusCode != 200 || res.Header.Get("Content-Type") != tc.contentType || string(body) != tc.body || res.Header.Get("Cache-Control") != tc.cache {
			t.Fatalf("%s: %d %s %q %s", tc.resource, res.StatusCode, res.Header.Get("Content-Type"), body, res.Header.Get("Cache-Control"))
		}
		if (res.Header.Get("ETag") != "") != (tc.resource == calmlens.ResourcePreview) || res.Header.Get("Expires") != "" {
			t.Fatalf("%s: ETag %q, Expires %q", tc.resource, res.Header.Get("ETag"), res.Header.Get("Expires"))
		}
	}
}

func TestMockServesTheEmbedPageOfAnyAssetButNoHLSStream(t *testing.T) {
	c, _ := NewServerClient(Options{})
	ctx := context.Background()
	// The shared scenarios cover video and images; the embed page also shows other types.
	a, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: "b.txt", Visibility: calmlens.VisibilityPublic,
		ProcessingOptions: &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(true)},
		Content:           &calmlens.Content{Type: "text/plain", Bytes: []byte("hello")}})
	if err != nil || a.Content.Rendered != nil {
		t.Fatal(a, err)
	}
	res, err := c.CDN.Serve(ctx, calmlens.CDNServeOptions{CDNAssetURLOptions: calmlens.CDNAssetURLOptions{AssetID: a.ID, Resource: calmlens.ResourceEmbed}})
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if res.StatusCode != 200 || res.Header.Get("Content-Type") != "text/html; charset=utf-8" || !strings.HasPrefix(string(body), "<!doctype html>") {
		t.Fatalf("embed: %d %s %q", res.StatusCode, res.Header.Get("Content-Type"), body)
	}
	audio, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: "b.wav", Visibility: calmlens.VisibilityPublic,
		ProcessingOptions: &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(true),
			Features: &calmlens.ProcessingFeatures{Streaming: &calmlens.StreamingFeatureOptions{Enabled: true}}},
		Content: &calmlens.Content{Type: "audio/wav", Bytes: []byte("hello")}})
	if err != nil {
		t.Fatal(err)
	}
	// Audio is moderated in the background; once allowed, the CDN may deliver it.
	if audio, err = c.CompleteProcessing(audio.ID, nil); err != nil || audio.Content.Rendered == nil || audio.Content.Rendered.Kind != calmlens.AssetRenderedKindAudio || audio.Content.HLS != nil || audio.Content.Captions != nil {
		t.Fatal(audio, err)
	}
	m := c
	for _, tc := range []struct {
		path   string
		status int
		code   calmlens.ErrorCode
	}{
		// A selector after the embed page is refused before the asset is looked up.
		{"/missing/embed/width=10", http.StatusBadRequest, calmlens.CodeTransformInvalid},
		// The mock prepares no stream, so neither its master playlist nor anything beneath it is served.
		{"/" + audio.ID + "/hls/index.m3u8", http.StatusNotFound, calmlens.CodeAssetNoRenderedVersion},
		{"/" + audio.ID + "/hls/video-0/index.m3u8", http.StatusNotFound, calmlens.CodeAssetNoRenderedVersion},
		// The mock transcribes nothing, so it serves no captions, and they take no selector.
		{"/" + audio.ID + "/captions.vtt", http.StatusNotFound, calmlens.CodeAssetNoRenderedVersion},
		{"/missing/captions.vtt/width=10", http.StatusBadRequest, calmlens.CodeTransformInvalid},
	} {
		req, _ := http.NewRequest("GET", m.options.CDNBaseURL+"/assets/"+m.options.ProjectID+tc.path, nil)
		res, err := transport{m}.RoundTrip(req)
		if err != nil {
			t.Fatal(err)
		}
		var refused struct{ Code calmlens.ErrorCode }
		_ = json.NewDecoder(res.Body).Decode(&refused)
		res.Body.Close()
		if res.StatusCode != tc.status || refused.Code != tc.code {
			t.Fatalf("%s: %d %s", tc.path, res.StatusCode, refused.Code)
		}
	}
	// Like other resources, the embed page of blocked content is refused.
	if _, err = c.Assets.Decide(ctx, calmlens.DecideAssetOptions{AssetID: a.ID, Decision: calmlens.ModerationDecisionBlocked, Note: "Blocked"}); err != nil {
		t.Fatal(err)
	}
	res, err = c.CDN.Serve(ctx, calmlens.CDNServeOptions{CDNAssetURLOptions: calmlens.CDNAssetURLOptions{AssetID: a.ID, Resource: calmlens.ResourceEmbed}})
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusForbidden {
		t.Fatalf("blocked embed: %d", res.StatusCode)
	}
}

func TestMockSafetyHoldWithholdsEveryResourceAndTheTimeline(t *testing.T) {
	c, _ := NewServerClient(Options{})
	ctx := context.Background()
	a, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: "a.png", Visibility: calmlens.VisibilityPublic,
		ProcessingOptions: &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(true)},
		Content:           &calmlens.Content{Type: "image/png", Bytes: []byte("hello")}})
	if err != nil || a.Content.Preview == nil || a.Content.Preview.Thumbhash == nil {
		t.Fatal(a, err)
	}
	c.WithStorage(func(db *InMemoryDatabaseStorage, _ *InMemoryImageStorage) {
		db.Assets[a.ID]["content"].(calmlens.JSON)["safetyHold"] = calmlens.JSON{"placedAt": 1, "reason": string(calmlens.SafetyHoldReasonSuspectedIllegalContent)}
	})
	for _, resource := range []calmlens.CDNResource{calmlens.ResourceOriginal, calmlens.ResourceRendered, calmlens.ResourcePreview, calmlens.ResourceHLS, calmlens.ResourceCaptions, calmlens.ResourceEmbed, calmlens.ResourcePlaceholder} {
		res, err := c.CDN.Serve(ctx, calmlens.CDNServeOptions{CDNAssetURLOptions: calmlens.CDNAssetURLOptions{AssetID: a.ID, Resource: resource}})
		if err != nil {
			t.Fatal(err)
		}
		var body struct{ Code string }
		_ = json.NewDecoder(res.Body).Decode(&body)
		res.Body.Close()
		if res.StatusCode != http.StatusForbidden || body.Code != "asset/not-available" {
			t.Fatalf("%s: %d %s", resource, res.StatusCode, body.Code)
		}
	}
	// The page size is checked first, then the hold.
	if _, err = c.Assets.ListTimeline(ctx, calmlens.ListAssetTimelineOptions{AssetID: a.ID, PageSize: 101}); calmlens.CodeOf(err) != calmlens.CodeValidationInvalidRequest {
		t.Fatal(err)
	}
	var held *calmlens.Error
	if _, err = c.Assets.ListTimeline(ctx, calmlens.ListAssetTimelineOptions{AssetID: a.ID}); !errors.As(err, &held) || held.Code != calmlens.CodeAssetHeld || held.Status != http.StatusLocked || held.Details["hold"] != "safety" {
		t.Fatal(err)
	}
	// A decision while held keeps the rendered file and preview withheld.
	if a, err = c.Assets.Decide(ctx, calmlens.DecideAssetOptions{AssetID: a.ID, Decision: calmlens.ModerationDecisionBlocked, Note: "Held"}); err != nil || a.Content.Rendered != nil || a.Content.Preview != nil {
		t.Fatal(a, err)
	}
}

func TestMockEventsFeedRefusesMalformedFiltersAndEnqueuedEventsHaveActors(t *testing.T) {
	c, _ := NewServerClient(Options{})
	ctx := context.Background()
	refused := func(options calmlens.ListEventsOptions, code, path string) {
		t.Helper()
		_, err := c.Events.List(ctx, options)
		var apiErr *calmlens.Error
		if !errors.As(err, &apiErr) || apiErr.Code != calmlens.CodeValidationInvalidRequest || !reflect.DeepEqual(withoutIssueMessages(apiErr.Details), issue(string(code), path)) {
			t.Fatalf("%+v: got %v, want %s at %s", options, err, code, path)
		}
	}
	refused(calmlens.ListEventsOptions{Types: []calmlens.EventType{calmlens.EventAssetBlocked, "blocked"}}, "validation/invalid-value", "types.1")
	refused(calmlens.ListEventsOptions{AssetID: "asset-1"}, "validation/invalid-format", "assetId")
	start, err := c.Events.List(ctx, calmlens.ListEventsOptions{})
	if err != nil {
		t.Fatal(err)
	}
	keyID := "key_1"
	stored := c.EnqueueEvent(calmlens.Event{Type: calmlens.EventConnectorDisabled}, calmlens.Event{Type: calmlens.EventAPIKeyDeleted, Actor: calmlens.Actor{Type: calmlens.ActorUser, ID: &keyID}})
	page, err := c.Events.List(ctx, calmlens.ListEventsOptions{Cursor: start.NextCursor})
	if err != nil || len(page.Items) != 2 {
		t.Fatal(page, err)
	}
	// An event enqueued without an actor is the mock API key's; a given one is kept.
	if stored[0].Actor.Type != calmlens.ActorAPIKey || stored[0].Actor.ID == nil || *stored[0].Actor.ID != MockAPIKeyID || page.Items[0].Actor.Type != calmlens.ActorAPIKey || page.Items[0].Actor.ID == nil || *page.Items[0].Actor.ID != MockAPIKeyID ||
		page.Items[1].Actor.Type != calmlens.ActorUser || *page.Items[1].Actor.ID != keyID {
		t.Fatalf("actors %+v %+v", stored, page.Items)
	}
}

func TestMockSignsClientTokensWithItsKeyWithoutARequest(t *testing.T) {
	key := CreateMockAPIKey(nil)
	c, err := NewServerClient(Options{APIKey: key})
	if err != nil {
		t.Fatal(err)
	}
	signed, err := c.ClientTokens.Sign(context.Background(), calmlens.SignClientTokenOptions{
		Upload: &calmlens.ClientTokenUploadOptions{UploaderID: "upl-1"},
	})
	if err != nil {
		t.Fatal(err)
	}
	rest, _ := strings.CutPrefix(signed.Token, "clct_")
	body, signature, _ := strings.Cut(rest, ".")
	hash := sha256.Sum256([]byte(key))
	mac := hmac.New(sha256.New, []byte(hex.EncodeToString(hash[:])))
	mac.Write([]byte("calmlens-client-token:v1:" + body))
	if signature != hex.EncodeToString(mac.Sum(nil)) || len(c.Requests()) != 0 {
		t.Fatalf("signature %q, %d requests", signature, len(c.Requests()))
	}
	fixed, err := SignClientToken(key, "project-1", calmlens.SignClientTokenOptions{
		Read: &calmlens.ClientTokenReadOptions{},
	}, time.UnixMilli(1_700_000_000_000), "")
	if err != nil || !strings.HasPrefix(fixed.Token, "clct_") || fixed.ExpiresAt != 1_700_000_600_000 {
		t.Fatalf("SignClientToken: %+v, %v", fixed, err)
	}
}

func TestMockWaitForDecisionReadsStorage(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	queued, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "note", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("hi")}})
	if err != nil || queued.Classification.Moderation.Decision != nil {
		t.Fatal(queued, err)
	}
	c.ClearRequests()
	// The hour passes at once: mock waits only advance the client's clock.
	started := time.Now()
	_, err = c.Assets.WaitForDecision(ctx, calmlens.WaitForDecisionOptions{AssetID: queued.ID, Timeout: calmlens.Ptr(time.Hour)})
	var timeout *calmlens.Error
	if !errors.As(err, &timeout) || timeout.Code != calmlens.CodeSDKTimeout || timeout.Details["moderationDecision"] != nil || time.Since(started) > 5*time.Second {
		t.Fatal(err, time.Since(started))
	}
	// Every check read the asset again.
	requests := c.Requests()
	if len(requests) < 2 || requests[1].Method != http.MethodGet || requests[1].Path != "/assets/"+queued.ID {
		t.Fatal(requests)
	}
	// A decided asset still processing isn't settled yet.
	c.WithStorage(func(db *InMemoryDatabaseStorage, _ *InMemoryImageStorage) {
		db.Assets[queued.ID]["classification"].(calmlens.JSON)["moderation"].(calmlens.JSON)["decision"] = string(calmlens.ModerationStatusBlocked)
	})
	_, err = c.Assets.WaitForDecision(ctx, calmlens.WaitForDecisionOptions{AssetID: queued.ID, Timeout: calmlens.Ptr(time.Duration(0))})
	if !errors.As(err, &timeout) || timeout.Code != calmlens.CodeSDKTimeout || timeout.Details["classificationStatus"] != string(calmlens.ClassificationStatusProcessing) {
		t.Fatal(err)
	}
	c.WithStorage(func(db *InMemoryDatabaseStorage, _ *InMemoryImageStorage) {
		db.Assets[queued.ID]["classification"].(calmlens.JSON)["status"] = string(calmlens.ClassificationStatusCompleted)
	})
	got, err := c.Assets.WaitForDecision(ctx, calmlens.WaitForDecisionOptions{AssetID: queued.ID})
	if err != nil || got.ID != queued.ID || (got.Classification.Moderation.Decision == nil || *got.Classification.Moderation.Decision != calmlens.ModerationDecisionBlocked) {
		t.Fatal(got, err)
	}
	if _, err = c.Assets.WaitForDecision(ctx, calmlens.WaitForDecisionOptions{AssetID: "asset_00000000000000000099"}); calmlens.CodeOf(err) != calmlens.CodeAssetNotFound {
		t.Fatal(err)
	}
}

func TestMockHashListEntriesFromAssetsPagesAndCascade(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	list, err := c.HashLists.Create(ctx, calmlens.CreateHashListOptions{Name: "Removed", Action: calmlens.HashListActionBlock})
	if err != nil {
		t.Fatal(err)
	}
	a, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: "text", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("hello")}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = c.HashLists.AddEntry(ctx, calmlens.AddHashListEntryOptions{HashListID: list.ID, AssetID: a.ID}); calmlens.CodeOf(err) != calmlens.CodeHashListAssetNotHashed {
		t.Fatalf("added an asset without a perceptual hash: %v", err)
	}
	hash := strings.Repeat("ab", 32)
	c.WithStorage(func(db *InMemoryDatabaseStorage, _ *InMemoryImageStorage) {
		content := db.Assets[a.ID]["content"].(calmlens.JSON)
		content["perceptualHash"], content["perceptualHashQuality"] = hash, float64(73)
	})
	fromAsset, err := c.HashLists.AddEntry(ctx, calmlens.AddHashListEntryOptions{HashListID: list.ID, AssetID: a.ID, Label: calmlens.Ptr("Report 1")})
	if err != nil || fromAsset.Hash != hash || fromAsset.Quality == nil || *fromAsset.Quality != 73 || fromAsset.AssetID == nil || *fromAsset.AssetID != a.ID || *fromAsset.Label != "Report 1" || c.lastStatus != http.StatusCreated {
		t.Fatalf("entry from asset: %+v, status %d, %v", fromAsset, c.lastStatus, err)
	}
	again, err := c.HashLists.AddEntry(ctx, calmlens.AddHashListEntryOptions{HashListID: list.ID, Hash: strings.ToUpper(hash)})
	if err != nil || again.ID != fromAsset.ID || c.lastStatus != http.StatusOK {
		t.Fatalf("re-adding a listed hash: %+v, status %d, %v", again, c.lastStatus, err)
	}
	second, err := c.HashLists.AddEntry(ctx, calmlens.AddHashListEntryOptions{HashListID: list.ID, Hash: strings.Repeat("0", 64)})
	if err != nil {
		t.Fatal(err)
	}
	ids := []string{}
	for cursor := ""; ; {
		page, err := c.HashLists.ListEntries(ctx, calmlens.ListHashListEntriesOptions{HashListID: list.ID, Cursor: cursor, PageSize: 1})
		if err != nil || len(page.Items) != 1 {
			t.Fatalf("page after %q: %+v, %v", cursor, page, err)
		}
		ids = append(ids, page.Items[0].ID)
		if !page.HasMore {
			break
		}
		cursor = *page.NextCursor
	}
	if len(ids) != 2 || !slices.Contains(ids, fromAsset.ID) || !slices.Contains(ids, second.ID) {
		t.Fatalf("paged entries %v, want %s and %s", ids, fromAsset.ID, second.ID)
	}
	if err = c.HashLists.Delete(ctx, calmlens.HashListIDOptions{HashListID: list.ID}); err != nil {
		t.Fatal(err)
	}
	if err = c.HashLists.RemoveEntry(ctx, calmlens.HashListEntryIDOptions{HashListID: list.ID, EntryID: second.ID}); calmlens.CodeOf(err) != calmlens.CodeHashListNotFound {
		t.Fatalf("removed entry of a deleted list: %v", err)
	}
	if len(c.DatabaseStorage.HashListEntries) != 0 {
		t.Fatalf("entry outlived its list: %v", c.DatabaseStorage.HashListEntries)
	}
	if _, err = c.HashLists.ListEntries(ctx, calmlens.ListHashListEntriesOptions{HashListID: list.ID}); calmlens.CodeOf(err) != calmlens.CodeHashListNotFound {
		t.Fatalf("listed entries of a deleted list: %v", err)
	}
}

func TestMockDecideValidatesLikeTheAPI(t *testing.T) {
	c, _ := NewServerClient(Options{})
	ctx := context.Background()
	asset, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: "n", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("x")}})
	if err != nil {
		t.Fatal(err)
	}
	refused := func(options calmlens.DecideAssetOptions, code calmlens.ErrorCode, path string) {
		t.Helper()
		options.AssetID = asset.ID
		_, err := c.Assets.Decide(ctx, options)
		var apiErr *calmlens.Error
		if path == "" {
			if !errors.As(err, &apiErr) || apiErr.Code != code {
				t.Fatalf("%+v: got %v, want %s", options, err, code)
			}
			return
		}
		if !errors.As(err, &apiErr) || apiErr.Code != calmlens.CodeValidationInvalidRequest || !reflect.DeepEqual(withoutIssueMessages(apiErr.Details), issue(string(code), path)) {
			t.Fatalf("%+v: got %v %v, want %s at %q", options, err, apiErr, code, path)
		}
	}
	refused(calmlens.DecideAssetOptions{Decision: "approved", Note: "x"}, "validation/invalid-value", "decision")
	refused(calmlens.DecideAssetOptions{Decision: calmlens.ModerationDecisionBlocked, Note: "  "}, "validation/too-small", "note")
	refused(calmlens.DecideAssetOptions{Decision: calmlens.ModerationDecisionBlocked, Note: strings.Repeat("x", 1500)}, "validation/too-big", "note")
	refused(calmlens.DecideAssetOptions{Decision: calmlens.ModerationDecisionPurged, Note: "x"}, "validation/invalid-value", "confirmPurge")
	purged, err := c.Assets.Decide(ctx, calmlens.DecideAssetOptions{AssetID: asset.ID, Decision: calmlens.ModerationDecisionPurged, Note: " Illegal ", ConfirmPurge: true})
	if err != nil {
		t.Fatal(err)
	}
	// The decision names the API key that decided, never a person, and the purge removed the
	// content after it.
	history := purged.Classification.Moderation.History
	decided, removed := history[len(history)-2], history[len(history)-1]
	if decided.Type != calmlens.AssetHistoryDecided || decided.Note == nil || *decided.Note != "Illegal" || !*decided.Applied ||
		decided.Actor.Type != calmlens.ActorAPIKey || decided.Actor.ID == nil || *decided.Actor.ID != MockAPIKeyID ||
		removed.Type != calmlens.AssetHistoryContentRemoved || *removed.Reason != "policy" {
		t.Fatalf("history %+v", history)
	}
	refused(calmlens.DecideAssetOptions{Decision: calmlens.ModerationDecisionAllowed, Note: "x"}, calmlens.CodeAssetContentPurged, "")
	if blocked, err := c.Assets.Decide(ctx, calmlens.DecideAssetOptions{AssetID: asset.ID, Decision: calmlens.ModerationDecisionBlocked, Note: "x"}); err != nil || (blocked.Classification.Moderation.Decision == nil || *blocked.Classification.Moderation.Decision != calmlens.ModerationDecisionBlocked) {
		t.Fatalf("blocking purged content: %v", err)
	}
}

// issue is the details of a validation/invalid-request error for one issue, without its message.
func issue(code, path string) map[string]any {
	return map[string]any{"issues": []any{map[string]any{"path": path, "code": code}}}
}

// withoutIssueMessages drops each issue's message from a validation error's details, to compare
// the rest with issue.
func withoutIssueMessages(details map[string]any) map[string]any {
	issues, ok := details["issues"].([]any)
	if !ok {
		return details
	}
	stripped := make([]any, len(issues))
	for i, item := range issues {
		copied := map[string]any{}
		for key, value := range item.(map[string]any) {
			if key != "message" {
				copied[key] = value
			}
		}
		stripped[i] = copied
	}
	return map[string]any{"issues": stripped}
}

// The mock refuses, like the API's schema and before looking up the asset, what the typed client
// can't send: metadata that isn't a map object, null for fields that don't take
// null, and uploads of types CalmLens can't moderate.
func TestMockValidatesRequestsTheClientCannotSend(t *testing.T) {
	m, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	upload := func(mode string) http.Header {
		return http.Header{"X-Calmlens-Upload": {mode}, "Content-Type": {"multipart/form-data; boundary=b"}}
	}
	// form is an upload form body: the options part, then the file part.
	form := func(options string) string {
		return "--b\r\nContent-Disposition: form-data; name=\"options\"\r\nContent-Type: application/json\r\n\r\n" + options + "\r\n--b\r\nContent-Disposition: form-data; name=\"file\"\r\nContent-Type: text/plain\r\n\r\nhello\r\n--b--\r\n"
	}
	fileFirst := "--b\r\nContent-Disposition: form-data; name=\"file\"\r\n\r\nhello\r\n--b\r\nContent-Disposition: form-data; name=\"options\"\r\n\r\n{\"name\":\"x\"}\r\n--b--\r\n"
	jsonHeader := http.Header{"Content-Type": {"application/json"}}
	assets := "/projects/project-1/assets"
	cases := []struct {
		name, method, path, query string
		header                    http.Header
		body                      string
		code                      calmlens.ErrorCode
		details                   map[string]any
	}{
		{"JSON metadata array item not an object", "POST", assets, "wait=true", jsonHeader, `{"name":"x","url":"https://example.com","metadata":["a"]}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-type", "metadata.0")},
		{"raw upload metadata array item not an object", "POST", assets, "contentType=text%2Fplain", upload("content"), form(`{"name":"x","metadata":["source"]}`), calmlens.CodeValidationInvalidRequest, issue("validation/invalid-type", "metadata.0")},
		{"JSON metadata string", "POST", assets, "wait=true", jsonHeader, `{"name":"x","url":"https://example.com","metadata":"x"}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-value", "metadata")},
		{"JSON metadata number", "POST", assets, "wait=true", jsonHeader, `{"name":"x","url":"https://example.com","metadata":5}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-value", "metadata")},
		{"JSON metadata bool", "POST", assets, "wait=true", jsonHeader, `{"name":"x","url":"https://example.com","metadata":true}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-value", "metadata")},
		{"JSON metadata array missing id", "POST", assets, "wait=true", jsonHeader, `{"name":"x","url":"https://example.com","metadata":[{"value":"a"}]}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-type", "metadata.0.id")},
		{"JSON metadata array non-string id", "POST", assets, "wait=true", jsonHeader, `{"name":"x","url":"https://example.com","metadata":[{"id":123,"value":"a"}]}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-type", "metadata.0.id")},
		{"JSON metadata array empty id", "POST", assets, "wait=true", jsonHeader, `{"name":"x","url":"https://example.com","metadata":[{"id":"","value":"a"}]}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-value", "metadata.0.id")},
		{"JSON metadata array id >= 256", "POST", assets, "wait=true", jsonHeader, `{"name":"x","url":"https://example.com","metadata":[{"id":"` + strings.Repeat("a", 256) + `","value":"a"}]}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-value", "metadata.0.id")},
		{"JSON metadata array id control char", "POST", assets, "wait=true", jsonHeader, `{"name":"x","url":"https://example.com","metadata":[{"id":"a\nb","value":"a"}]}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-value", "metadata.0.id")},
		{"JSON metadata array missing value", "POST", assets, "wait=true", jsonHeader, `{"name":"x","url":"https://example.com","metadata":[{"id":"a"}]}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-value", "metadata.0.value")},
		{"batch update-metadata null", "POST", assets + "/batch", "", jsonHeader, `{"assetIds":["asset_aaaaaaaaaaaaaaaaaaaa"],"operation":"update-metadata","metadata":null}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-value", "metadata")},
		{"batch update-metadata empty object", "POST", assets + "/batch", "", jsonHeader, `{"assetIds":["asset_aaaaaaaaaaaaaaaaaaaa"],"operation":"update-metadata","metadata":{}}`, calmlens.CodeValidationInvalidRequest, issue("validation/too-small", "metadata")},
		{"batch update-metadata empty array", "POST", assets + "/batch", "", jsonHeader, `{"assetIds":["asset_aaaaaaaaaaaaaaaaaaaa"],"operation":"update-metadata","metadata":[]}`, calmlens.CodeValidationInvalidRequest, issue("validation/too-small", "metadata")},
		{"upload form option the API doesn't know", "POST", assets, "contentType=text%2Fplain", upload("content"), form(`{"name":"x","colour":"red"}`), calmlens.CodeValidationInvalidRequest, issue("validation/unknown-field", "")},
		{"upload form with its file first", "POST", assets, "contentType=text%2Fplain", upload("content"), fileFirst, calmlens.CodeUploadPayloadInvalid, map[string]any{}},
		{"raw upload that isn't a form", "POST", assets, "contentType=text%2Fplain", http.Header{"X-Calmlens-Upload": {"content"}, "Content-Type": {"text/plain"}}, "hello", calmlens.CodeRequestUnsupportedContentType, map[string]any{"contentType": "text/plain"}},
		{"upload form with fields in its query", "POST", assets, "contentType=text%2Fplain&tags=d&authorId=u", upload("content"), form(`{"name":"x"}`), calmlens.CodeUploadOptionsInQuery, map[string]any{"fields": []any{"tags", "authorId"}}},
		{"JSON text with fields in its query", "POST", assets, "wait=true&context=" + url.QueryEscape(`{"items":[]}`), jsonHeader, `{"name":"x","content":{"plainText":"hi","type":"text/plain"}}`, calmlens.CodeUploadOptionsInQuery, map[string]any{"fields": []any{"context"}}},
		{"update metadata array item not an object", "PATCH", "/assets/missing", "", jsonHeader, `{"metadata":["a"]}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-type", "metadata.0")},
		{"update null name", "PATCH", "/assets/missing", "", jsonHeader, `{"name":null}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-type", "name")},
		{"delete with permanent not a boolean", "DELETE", "/assets/missing", "permanent=yes", http.Header{}, "", calmlens.CodeValidationInvalidRequest, issue("validation/invalid-type", "permanent")},
		{"raw upload of a refused type", "POST", assets, "contentType=application%2Fzip", upload("content"), form(`{"name":"x"}`), calmlens.CodeUploadUnsupportedType, map[string]any{"mimeType": "application/zip", "source": "calmlens"}},
		{"first part of a refused type", "POST", assets, "isFinal=true&contentType=application%2Fx-made-up", upload("part"), form(`{"name":"x"}`), calmlens.CodeUploadUnsupportedType, map[string]any{"mimeType": "application/x-made-up", "source": "calmlens"}},
		{"text of a refused type", "POST", assets, "wait=true", jsonHeader, `{"name":"x","content":{"plainText":"hi","type":"application/x-made-up"}}`, calmlens.CodeUploadUnsupportedType, map[string]any{"mimeType": "application/x-made-up", "source": "calmlens"}},
		{"whitespace text", "POST", assets, "wait=true", jsonHeader, `{"name":"x","content":{"plainText":"  "}}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-format", "content.plainText")},
		{"text without a name", "POST", assets, "wait=true", jsonHeader, `{"content":{"plainText":"hi"}}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-type", "name")},
		{"upload form without a name", "POST", assets, "contentType=text%2Fplain", upload("content"), form(`{"tags":[]}`), calmlens.CodeValidationInvalidRequest, issue("validation/invalid-type", "name")},
		{"image over 10 MiB in one request", "POST", assets, "contentType=image%2Fpng", upload("content"), "--b\r\nContent-Disposition: form-data; name=\"options\"\r\n\r\n{\"name\":\"x\"}\r\n--b\r\nContent-Disposition: form-data; name=\"file\"\r\n\r\n" + strings.Repeat("x", 10*1024*1024+1) + "\r\n--b--\r\n", calmlens.CodeUploadTooLarge, map[string]any{"limitBytes": float64(10 * 1024 * 1024), "source": "plan"}},
		{"video declaring over 2 GiB in parts", "POST", assets, "contentType=video%2Fmp4&partNumber=1&isFinal=false&totalSizeInBytes=2147483649", upload("part"), form(`{"name":"x"}`), calmlens.CodeUploadTooLarge, map[string]any{"limitBytes": float64(2 * 1024 * 1024 * 1024), "source": "plan"}},
		{"first part numbered 2", "POST", assets, "contentType=video%2Fmp4&partNumber=2&isFinal=true", upload("part"), form(`{"name":"x"}`), calmlens.CodeUploadUseUploadPart, map[string]any{}},
		{"first part number that isn't a number", "POST", assets, "contentType=video%2Fmp4&partNumber=abc&isFinal=true", upload("part"), form(`{"name":"x"}`), calmlens.CodeValidationInvalidRequest, issue("validation/invalid-type", "partNumber")},
		{"blank sizeInBytes", "POST", assets, "contentType=text%2Fplain&sizeInBytes=", upload("content"), form(`{"name":"x"}`), calmlens.CodeValidationInvalidRequest, issue("validation/too-small", "sizeInBytes")},
		{"search pageSize that isn't a number", "GET", "/projects/project-1/assets/search", "query=x&pageSize=abc", http.Header{}, "", calmlens.CodeValidationInvalidRequest, issue("validation/invalid-type", "pageSize")},
		{"reserved folder name", "POST", "/projects/project-1/folders", "", jsonHeader, `{"name":" .. "}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-value", "name")},
		{"folder name with a slash", "POST", "/projects/project-1/folders", "", jsonHeader, `{"name":"a/b"}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-value", "name")},
		{"hash list name too long", "POST", "/projects/project-1/hash-lists", "", jsonHeader, `{"name":"` + strings.Repeat("x", 200) + `","action":"flag"}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-value", "name")},
		{"hash list without an action", "POST", "/projects/project-1/hash-lists", "", jsonHeader, `{"name":"List"}`, calmlens.CodeValidationInvalidRequest, issue("validation/invalid-value", "action")},
		{"form whose sizeInBytes isn't its file's", "POST", assets, "contentType=text%2Fplain&sizeInBytes=99", upload("content"), form(`{"name":"x"}`), calmlens.CodeUploadPayloadInvalid, map[string]any{}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			req, err := http.NewRequest(c.method, "https://api.calmlens.com/v1"+c.path+"?"+c.query, strings.NewReader(c.body))
			if err != nil {
				t.Fatal(err)
			}
			req.Header = c.header.Clone()
			req.Header.Set("X-Api-Key", m.options.APIKey)
			res, err := transport{m}.RoundTrip(req)
			if err != nil {
				t.Fatal(err)
			}
			defer res.Body.Close()
			var body struct {
				Code    calmlens.ErrorCode
				Details map[string]any
			}
			if err = json.NewDecoder(res.Body).Decode(&body); err != nil {
				t.Fatal(err)
			}
			status, _ := calmlens.PublicErrorStatus(c.code)
			if res.StatusCode != status || body.Code != c.code || !reflect.DeepEqual(withoutIssueMessages(body.Details), c.details) {
				t.Fatalf("got %d %s %v; want %d %s %v", res.StatusCode, body.Code, body.Details, status, c.code, c.details)
			}
		})
	}
	if len(m.DatabaseStorage.Assets) != 0 {
		t.Fatalf("stored %d assets", len(m.DatabaseStorage.Assets))
	}
}

// Like the API's strict schema, PATCH /assets/:id refuses a field an asset can't be updated with,
// naming it, and changes nothing.
func TestMockAssetUpdateRefusesUnknownFields(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	a, err := c.Assets.Create(context.Background(), calmlens.SubmitAssetOptions{Name: "note", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("hi")}})
	if err != nil {
		t.Fatal(err)
	}
	req, err := http.NewRequest("PATCH", "https://api.calmlens.com/v1/assets/"+a.ID, strings.NewReader(`{"name":"renamed","folderId":null}`))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Api-Key", c.options.APIKey)
	res, err := transport{c}.RoundTrip(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var body struct {
		Code    calmlens.ErrorCode
		Message string
		Details map[string]any
	}
	if err = json.NewDecoder(res.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != http.StatusBadRequest || body.Code != calmlens.CodeValidationInvalidRequest ||
		!reflect.DeepEqual(withoutIssueMessages(body.Details), issue("validation/unknown-field", "")) || !strings.Contains(body.Message, "folderId") {
		t.Fatalf("got %d %s %q %v", res.StatusCode, body.Code, body.Message, body.Details)
	}
	if name := c.DatabaseStorage.Assets[a.ID]["name"]; name != "note" {
		t.Fatalf("the refused update renamed the asset to %v", name)
	}
}

// Like the API, plain text content without a type is text/plain: the client sends it as
// text/plain, and the mock accepts a JSON body that leaves the type out.
func TestPlainTextWithoutTypeIsTextPlain(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	a, err := c.Assets.Classify(context.Background(), calmlens.SubmitAssetOptions{Name: "note", Content: &calmlens.Content{PlainText: calmlens.Ptr("hi")}})
	if err != nil {
		t.Fatal(err)
	}
	if *a.Content.Format != "text/plain" || !reflect.DeepEqual(c.Requests()[0].Body["content"], map[string]any{"plainText": "hi", "type": "text/plain"}) {
		t.Fatalf("format %s, request %v", *a.Content.Format, c.Requests()[0].Body)
	}
	req, err := http.NewRequest("POST", "https://api.calmlens.com/v1/projects/project-1/assets?wait=true", strings.NewReader(`{"name":"raw","content":{"plainText":"hello"}}`))
	if err != nil {
		t.Fatal(err)
	}
	req.Header = http.Header{"Content-Type": {"application/json"}, "X-Api-Key": {c.options.APIKey}}
	res, err := transport{c}.RoundTrip(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var raw calmlens.Asset
	if err = json.NewDecoder(res.Body).Decode(&raw); err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != http.StatusOK || raw.Content.Format == nil || *raw.Content.Format != "text/plain" {
		t.Fatalf("status %d, format %v", res.StatusCode, raw.Content.Format)
	}
}

func TestMockStoresUploadTagsAndKeepsProcessingOptionsOutOfTheAsset(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	keep := &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(true)}
	uploaded, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "photo.png", Content: &calmlens.Content{Type: "image/png", Bytes: []byte{1, 2, 3}}, Tags: []string{"catalogue", "backpacks"}, ProcessingOptions: keep})
	if err != nil {
		t.Fatal(err)
	}
	project, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "project", URL: "https://example.com", Tags: []string{"landing"}})
	if err != nil {
		t.Fatal(err)
	}
	text, err := c.Text.Classify(ctx, calmlens.ClassifyTextOptions{Text: "hello", Tags: []string{"comment"}})
	if err != nil {
		t.Fatal(err)
	}
	retrieved, err := c.Assets.Retrieve(ctx, calmlens.RetrieveAssetOptions{AssetID: project.ID})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(uploaded.Tags, []string{"catalogue", "backpacks"}) || !reflect.DeepEqual(retrieved.Tags, []string{"landing"}) || !reflect.DeepEqual(text.Tags, []string{"comment"}) {
		t.Fatal(uploaded.Tags, retrieved.Tags, text.Tags)
	}
	// The upload's processing options still apply, though the asset doesn't return them.
	if _, ok := uploaded.ExtraFields()["processingOptions"]; ok || uploaded.Content.Status != calmlens.ContentStatusStored {
		t.Fatal(uploaded.ExtraFields()["processingOptions"], uploaded.Content.Status)
	}
}

func TestMockAutoTagsAndAltTextStartEmptyAndCanBeEditedAndCleared(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	a, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "photo.png", Content: &calmlens.Content{Type: "image/png", Bytes: []byte{1, 2, 3}}})
	if err != nil {
		t.Fatal(err)
	}
	if a.AutoTags == nil || len(a.AutoTags) != 0 || a.AltText != nil {
		t.Fatal(a.AutoTags, a.AltText)
	}
	updated, err := c.Assets.Update(ctx, calmlens.UpdateAssetOptions{AssetID: a.ID, AutoTags: calmlens.Set([]string{"beach"}), AltText: calmlens.Set("A beach")})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(updated.AutoTags, []string{"beach"}) || updated.AltText == nil || *updated.AltText != "A beach" {
		t.Fatal(updated.AutoTags, updated.AltText)
	}
	cleared, err := c.Assets.Update(ctx, calmlens.UpdateAssetOptions{AssetID: a.ID, AutoTags: calmlens.Null[[]string](), AltText: calmlens.Null[string]()})
	if err != nil {
		t.Fatal(err)
	}
	if cleared.AutoTags == nil || len(cleared.AutoTags) != 0 || cleared.AltText != nil {
		t.Fatal(cleared.AutoTags, cleared.AltText)
	}
}

func TestMockFindSimilarChecksTheQueryAndHasNoIndex(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	a, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "photo.png", Content: &calmlens.Content{Type: "image/png", Bytes: []byte{1, 2, 3}}})
	if err != nil {
		t.Fatal(err)
	}
	found, err := c.Assets.FindSimilar(ctx, calmlens.FindSimilarAssetsOptions{AssetID: a.ID})
	if err != nil {
		t.Fatal(err)
	}
	if found.Mode != calmlens.SimilarAssetsModeSimilar || found.Status != calmlens.SimilarAssetsStatusUnavailable || found.Items == nil || len(found.Items) != 0 {
		t.Fatal(found)
	}
	duplicates, err := c.Assets.FindSimilar(ctx, calmlens.FindSimilarAssetsOptions{AssetID: a.ID, Mode: calmlens.SimilarAssetsModeDuplicates, PageSize: 20})
	if err != nil || duplicates.Mode != calmlens.SimilarAssetsModeDuplicates {
		t.Fatal(err, duplicates)
	}
	if _, err = c.Assets.FindSimilar(ctx, calmlens.FindSimilarAssetsOptions{AssetID: "missing"}); calmlens.CodeOf(err) != calmlens.CodeAssetNotFound {
		t.Fatal(err)
	}
	for _, refused := range []struct {
		options    calmlens.FindSimilarAssetsOptions
		code, path string
	}{
		{calmlens.FindSimilarAssetsOptions{Mode: "closest"}, "validation/invalid-value", "mode"},
		{calmlens.FindSimilarAssetsOptions{PageSize: -1}, "validation/too-small", "pageSize"},
		{calmlens.FindSimilarAssetsOptions{PageSize: 21}, "validation/too-big", "pageSize"},
	} {
		refused.options.AssetID = a.ID
		_, err := c.Assets.FindSimilar(ctx, refused.options)
		var apiErr *calmlens.Error
		if !errors.As(err, &apiErr) || apiErr.Code != calmlens.CodeValidationInvalidRequest || !reflect.DeepEqual(withoutIssueMessages(apiErr.Details), issue(refused.code, refused.path)) {
			t.Fatal(refused.options, err)
		}
	}
}

// Like the API, a repeated upload form is told apart by its options, not its random boundary.
func TestMockReplaysAnUploadFormByItsOptionsNotItsBoundary(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	upload := func(externalID string) (*calmlens.Asset, error) {
		return c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "photo.png", ExternalID: &externalID, Content: &calmlens.Content{Type: "image/png", Bytes: []byte{1, 2, 3}}, Params: calmlens.Params{IdempotencyKey: "upload-1"}})
	}
	first, err := upload("a photo")
	if err != nil {
		t.Fatal(err)
	}
	again, err := upload("a photo")
	requests := c.Requests()
	boundary := func(r CapturedRequest) string { return r.Header.Get("Content-Type") }
	if err != nil || again.ID != first.ID || len(c.DatabaseStorage.Assets) != 1 || boundary(requests[0]) == boundary(requests[1]) {
		t.Fatal(again, err, boundary(requests[0]), boundary(requests[1]))
	}
	if _, err = upload("another photo"); calmlens.CodeOf(err) != calmlens.CodeIdempotencyKeyReused {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(requests[0].Body, calmlens.JSON{"name": "photo.png", "externalId": "a photo"}) || !reflect.DeepEqual(requests[0].File, []byte{1, 2, 3}) {
		t.Fatalf("captured %v %v", requests[0].Body, requests[0].File)
	}
}

func TestMockAssetsCarryTheirLatestEventSequence(t *testing.T) {
	var moderated []int64
	c, err := NewServerClient(Options{Moderate: func(input ModerationInput) *Decision {
		moderated = append(moderated, input.Asset.Sequence)
		if input.Trigger == TriggerComplete {
			return NewDecision(OutcomeAllowed)
		}
		return NewDecision(OutcomePending)
	}})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	start, err := c.Events.List(ctx, calmlens.ListEventsOptions{})
	if err != nil {
		t.Fatal(err)
	}
	latest := func() calmlens.Event {
		t.Helper()
		page, err := c.Events.List(ctx, calmlens.ListEventsOptions{Cursor: start.NextCursor, PageSize: 100})
		if err != nil || len(page.Items) == 0 {
			t.Fatal(page, err)
		}
		return page.Items[len(page.Items)-1]
	}

	// asset.uploaded only: processing hasn't settled.
	uploaded, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "note.txt", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("hello")}})
	if err != nil || uploaded.Sequence != 1 {
		t.Fatal(uploaded, err)
	}
	// asset.classified and asset.allowed follow; Moderate saw the asset after asset.uploaded.
	processed, err := c.CompleteProcessing(uploaded.ID, nil)
	if err != nil || processed.Sequence != 3 || latest().Resource.Sequence != 3 {
		t.Fatal(processed, err)
	}
	if !reflect.DeepEqual(moderated, []int64{0, 1}) {
		t.Fatalf("Moderate saw sequences %v", moderated)
	}
	decided, err := c.Decide(uploaded.ID, OutcomeBlocked)
	if decision := latest(); err != nil || decided.Sequence != 4 || decision.Type != calmlens.EventAssetBlocked || decision.Resource.Sequence != 4 {
		t.Fatal(decided, decision, err)
	}
	retrieved, err := c.Assets.Retrieve(ctx, calmlens.RetrieveAssetOptions{AssetID: uploaded.ID})
	if err != nil || retrieved.Sequence != 4 {
		t.Fatal(retrieved, err)
	}
	page, err := c.Assets.List(ctx, calmlens.ListAssetsOptions{})
	if err != nil || len(page.Items) != 1 || page.Items[0].Sequence != 4 {
		t.Fatal(page, err)
	}
	found, err := c.Assets.Search(ctx, calmlens.SearchAssetsOptions{Query: "note"})
	if err != nil || len(found.Items) != 1 || found.Items[0].Asset.Sequence != 4 {
		t.Fatal(found, err)
	}
	// The mock keeps the sequence itself, not in storage.
	if _, stored := c.DatabaseStorage.Assets[uploaded.ID]["sequence"]; stored {
		t.Fatal("sequence written to storage")
	}

	// An enqueued event changes no stored state but still takes the asset's next number, and
	// Events.RetrieveAsset retrieves the asset as it is now.
	queued := c.EnqueueEvent(calmlens.Event{Type: calmlens.EventAssetReviewRequested, Resource: &calmlens.EventResource{Kind: calmlens.EventResourceKindAsset, ID: uploaded.ID}})[0]
	c.ClearRequests()
	asset, err := c.Events.RetrieveAsset(ctx, &queued)
	if err != nil || queued.Resource.Sequence != 5 || asset.ID != uploaded.ID || asset.Sequence != 5 {
		t.Fatal(queued, asset, err)
	}
	requests := c.Requests()
	if len(requests) != 1 || requests[0].Method != http.MethodGet || requests[0].Path != "/assets/"+uploaded.ID {
		t.Fatalf("requests %+v", requests)
	}
}

func TestMockRetrieveAssetOfAnEventWithoutAnAssetSendsNothing(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	events := c.EnqueueEvent(
		calmlens.Event{Type: calmlens.EventConnectorDisabled},
		calmlens.Event{Type: calmlens.EventAPIKeyCreated, Resource: &calmlens.EventResource{Kind: calmlens.EventResourceKindAPIKey, ID: MockAPIKeyID}},
	)
	if events[0].Resource != nil || events[1].Resource.Sequence != 1 {
		t.Fatal(events)
	}
	for _, event := range events {
		asset, err := c.Events.RetrieveAsset(context.Background(), &event)
		if err != nil || asset != nil || len(c.Requests()) != 0 {
			t.Fatal(asset, err, c.Requests())
		}
	}
}

func TestMockDuplicateExternalIDNamesTheAssetThatHasIt(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	text := func(name string, externalID *string) (*calmlens.Asset, error) {
		return c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: name, ExternalID: externalID, Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr(name)}})
	}
	holder, err := text("a", calmlens.Ptr("post-1"))
	if err != nil {
		t.Fatal(err)
	}
	refused := func(err error) {
		t.Helper()
		var apiErr *calmlens.Error
		if !errors.As(err, &apiErr) || apiErr.Code != calmlens.CodeAssetDuplicateExternalID || apiErr.Status != http.StatusConflict || !reflect.DeepEqual(apiErr.Details, calmlens.JSON{"assetId": holder.ID}) {
			t.Fatalf("got %v, want %s naming %s", err, calmlens.CodeAssetDuplicateExternalID, holder.ID)
		}
	}
	_, err = text("b", calmlens.Ptr("post-1"))
	refused(err)
	other, err := text("c", nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = c.Assets.Update(ctx, calmlens.UpdateAssetOptions{AssetID: other.ID, ExternalID: calmlens.Set("post-1")})
	refused(err)
}

// Like the API, the mock reads each referenced post's text from its asset, at most 2,000
// characters of it, and keeps the most recent 10 references that fit in 8,000 characters; a post
// whose content is gone adds no text, a reference to an asset the project doesn't have is listed
// in missingItems, and one to an asset whose content isn't retained is refused.
func TestMockKeepsTheContextReferencesWhoseTextFits(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	post := func(characters int, keep bool) string {
		t.Helper()
		a, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{
			Name:              "post",
			ProcessingOptions: &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(keep)},
			Content:           &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr(strings.Repeat("é", characters))},
		})
		if err != nil {
			t.Fatal(err)
		}
		return a.ID
	}
	reply := func(ids ...string) (*calmlens.Asset, error) {
		items := make([]calmlens.ModerationContextItem, len(ids))
		for i, id := range ids {
			items[i] = calmlens.ModerationContextItem{AssetID: id}
		}
		return c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{
			Name:              "reply",
			ProcessingOptions: &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(true)},
			Content:           &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("reply")},
			Context:           &calmlens.ModerationContext{Items: items},
		})
	}
	ids := func(items []calmlens.ModerationContextItem) []string {
		got := []string{}
		for _, item := range items {
			got = append(got, item.AssetID)
		}
		return got
	}
	kept := func(ids_ ...string) []string {
		t.Helper()
		a, err := reply(ids_...)
		if err != nil {
			t.Fatal(err)
		}
		return ids(a.Context.Items)
	}
	long, short, overLong := post(1600, true), post(10, true), post(2500, true)
	gone := post(1500, true)
	if _, err := c.Assets.RemoveContent(ctx, calmlens.AssetIDOptions{AssetID: gone}); err != nil {
		t.Fatal(err)
	}
	if got := kept(short, long, long, long, long, long); !slices.Equal(got, []string{long, long, long, long, long}) {
		t.Fatalf("the oldest doesn't fit in 8,000 characters, kept %v", got)
	}
	shorts := slices.Repeat([]string{short}, 12)
	if got := kept(shorts...); len(got) != 10 {
		t.Fatalf("kept %d of 12 short posts", len(got))
	}
	if got := kept(long, gone, long, long, long, long); !slices.Equal(got, []string{long, gone, long, long, long, long}) {
		t.Fatalf("a post whose content was removed adds no text, kept %v", got)
	}
	if got := kept(short, overLong, overLong, overLong, overLong); !slices.Equal(got, []string{overLong, overLong, overLong, overLong}) {
		t.Fatalf("an over-long post counts its first 2,000 characters, kept %v", got)
	}
	unknown := strings.Replace(long, long[len(long)-4:], "zzzz", 1)
	a, err := reply(unknown, short)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(ids(a.Context.Items), []string{short}) || !slices.Equal(ids(a.Context.MissingItems), []string{unknown}) {
		t.Fatalf("an unknown post is listed as missing: %v %v", ids(a.Context.Items), ids(a.Context.MissingItems))
	}
	if a, err = reply(unknown); err != nil || len(a.Context.Items) != 0 || !slices.Equal(ids(a.Context.MissingItems), []string{unknown}) {
		t.Fatalf("only an unknown post: %v %v", a, err)
	}
	unretained := post(10, false)
	var apiErr *calmlens.Error
	if _, err = reply(short, unretained); !errors.As(err, &apiErr) || apiErr.Code != calmlens.CodeContextContentNotRetained || apiErr.Status != 400 || apiErr.Details["assetId"] != unretained {
		t.Fatalf("a post whose content isn't retained: %v", err)
	}
}

func TestMockSetPerceptualHashMakesANearMatchOfAListedImage(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	keep := &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(true)}
	upload := func(name, data string) *calmlens.Asset {
		t.Helper()
		asset, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: name, Content: &calmlens.Content{Type: "image/png", Bytes: []byte(data)}, ProcessingOptions: keep})
		if err != nil {
			t.Fatal(err)
		}
		return asset
	}
	// flip inverts the first bits (a multiple of 4) of a hex hash.
	flip := func(hash string, bits int) string {
		out := []byte(hash)
		for i := range bits / 4 {
			digit, _ := strconv.ParseUint(string(out[i]), 16, 8)
			out[i] = strconv.FormatUint(15-digit, 16)[0]
		}
		return string(out)
	}
	original := upload("original.png", "original")
	listed := *original.Content.PerceptualHash
	list, err := c.HashLists.Create(ctx, calmlens.CreateHashListOptions{Name: "Removed images", Action: calmlens.HashListActionBlock})
	if err != nil {
		t.Fatal(err)
	}
	entry, err := c.HashLists.AddEntry(ctx, calmlens.AddHashListEntryOptions{HashListID: list.ID, AssetID: original.ID})
	if err != nil {
		t.Fatal(err)
	}
	matches := func(asset *calmlens.Asset) [][2]any {
		out := [][2]any{}
		for _, match := range asset.Classification.Moderation.Raw.HashMatches {
			out = append(out, [2]any{match.Distance, string(match.Action)})
		}
		return out
	}

	if err := c.SetPerceptualHash([]byte("resized"), flip(listed, 12), 100); err != nil {
		t.Fatal(err)
	}
	copy := upload("resized.png", "resized")
	moderation := copy.Classification.Moderation
	match := moderation.Raw.HashMatches
	if *copy.Content.PerceptualHash != flip(listed, 12) || *moderation.Decision != calmlens.ModerationDecisionBlocked || string(*moderation.Automated.Source) != "hash-list" || moderation.Automated.Decision != calmlens.ModerationDecisionBlocked ||
		len(match) != 1 || match[0].HashListID != list.ID || match[0].HashListEntryID != entry.ID || match[0].Distance != 12 || match[0].Action != calmlens.HashListActionBlock {
		t.Fatalf("near copy: hash %s, decision %v, matches %+v", *copy.Content.PerceptualHash, *moderation.Decision, match)
	}

	// A block list only flags a looser match, and ignores one more than 31 bits away.
	if err := c.SetPerceptualHash([]byte("resized"), flip(listed, 20), 100); err != nil {
		t.Fatal(err)
	}
	if copy := upload("resized.png", "resized"); *copy.Classification.Moderation.Decision != calmlens.ModerationDecisionAllowed || !reflect.DeepEqual(matches(copy), [][2]any{{20, "flag"}}) {
		t.Fatalf("loose copy: %v %v", *copy.Classification.Moderation.Decision, matches(copy))
	}
	if err := c.SetPerceptualHash([]byte("resized"), flip(listed, 32), 100); err != nil {
		t.Fatal(err)
	}
	if copy := upload("resized.png", "resized"); len(matches(copy)) != 0 {
		t.Fatalf("distant copy matched: %v", matches(copy))
	}

	// A hash below quality 50 matches nothing.
	if err := c.SetPerceptualHash([]byte("resized"), listed, 40); err != nil {
		t.Fatal(err)
	}
	if copy := upload("resized.png", "resized"); *copy.Content.PerceptualHashQuality != 40 || len(matches(copy)) != 0 {
		t.Fatalf("low-quality copy: quality %v, matches %v", *copy.Content.PerceptualHashQuality, matches(copy))
	}
	for _, invalid := range []struct {
		hash    string
		quality int
	}{{"abc", 100}, {strings.Repeat("0", 64), 101}} {
		if err := c.SetPerceptualHash([]byte("resized"), invalid.hash, invalid.quality); calmlens.CodeOf(err) != calmlens.CodeSDKInvalidArgument {
			t.Fatalf("SetPerceptualHash(%q, %d): %v", invalid.hash, invalid.quality, err)
		}
	}
}

func TestMockAttemptsAndErrorsHaveServerTimingAsLiveOnes(t *testing.T) {
	var attempts []calmlens.Attempt
	c, err := NewServerClient(Options{OnAttempt: func(a calmlens.Attempt) { attempts = append(attempts, a) }})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if _, err = c.Text.Classify(ctx, calmlens.ClassifyTextOptions{Text: "hello"}); err != nil {
		t.Fatal(err)
	}
	_, err = c.Assets.Retrieve(ctx, calmlens.RetrieveAssetOptions{AssetID: "asset_00000000000000000099"})
	var apiErr *calmlens.Error
	if !errors.As(err, &apiErr) || apiErr.Status != http.StatusNotFound || apiErr.ServerTiming == nil || apiErr.ClientOverhead == nil {
		t.Fatalf("%#v", err)
	}
	if err = c.FailNextRequest(RequestFailure{Code: FailureTransportError}); err != nil {
		t.Fatal(err)
	}
	if _, err = c.Folders.List(ctx, calmlens.ListFoldersOptions{}); calmlens.CodeOf(err) != calmlens.CodeSDKTransportError {
		t.Fatalf("%v", err)
	}
	if len(attempts) != 3 || attempts[0].Status != http.StatusOK {
		t.Fatalf("%+v", attempts)
	}
	for _, attempt := range attempts[:2] {
		timing := attempt.ServerTiming
		if timing == nil || attempt.ClientOverhead == nil || timing.Cold || len(timing.Phases) != 0 || timing.Total < 0 ||
			timing.Total > attempt.Duration || *attempt.ClientOverhead != attempt.Duration-timing.Total {
			t.Fatalf("%+v", attempt)
		}
	}
	// A simulated network failure gets no response, so no timing, as live.
	if attempts[2].ServerTiming != nil || attempts[2].ClientOverhead != nil {
		t.Fatalf("%+v", attempts[2])
	}
}

// A settings patch changes only what it sends: humanReview merges member by member, null returns a
// setting to its default, and the revision is checked as for a full update.
func TestMockPatchesProjectSettings(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if _, err = c.Projects.ReplaceSettings(ctx, calmlens.ReplaceProjectSettingsOptions{Settings: calmlens.ProjectSettingsInput{
		RetainContent: calmlens.Ptr(false), HumanReview: &calmlens.HumanReviewSettingsInput{AllowedSamplePercent: calmlens.Ptr(10.0)},
	}}); err != nil {
		t.Fatal(err)
	}
	patched, err := c.Projects.UpdateSettings(ctx, calmlens.UpdateProjectSettingsOptions{Revision: 2, Settings: calmlens.ProjectSettingsPatch{
		StreamingEnabled: calmlens.Set(true),
		HumanReview:      calmlens.Set(calmlens.HumanReviewSettingsPatch{UncertaintyMarginPercent: calmlens.Set(5.0)}),
	}})
	if err != nil {
		t.Fatal(err)
	}
	got := patched.Settings
	if patched.Revision != 3 || got.RetainContent || !got.StreamingEnabled || got.HumanReview.AllowedSamplePercent != 10 || got.HumanReview.UncertaintyMarginPercent != 5 {
		t.Fatalf("%+v", patched)
	}
	reset, err := c.Projects.UpdateSettings(ctx, calmlens.UpdateProjectSettingsOptions{Settings: calmlens.ProjectSettingsPatch{RetainContent: calmlens.Null[bool]()}})
	if err != nil || !reset.Settings.RetainContent || !reset.Settings.StreamingEnabled {
		t.Fatal(reset, err)
	}
	if _, err = c.Projects.UpdateSettings(ctx, calmlens.UpdateProjectSettingsOptions{Revision: 2, Settings: calmlens.ProjectSettingsPatch{StreamingEnabled: calmlens.Set(false)}}); calmlens.CodeOf(err) != calmlens.CodeProjectSettingsRevisionConflict {
		t.Fatal(err)
	}
}

// The author rule and bot and spam signals start at the API's defaults, a patch merges into them
// member by member at every level, and null returns them to their defaults.
func TestMockPatchesAuthorSettingsOntoTheirDefaults(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	initial, err := c.Projects.RetrieveSettings(ctx, calmlens.RetrieveProjectSettingsOptions{})
	if err != nil {
		t.Fatal(err)
	}
	rules, signals := initial.Settings.AuthorRules, initial.Settings.AuthorSignals
	if rules.Enabled || rules.Strikes != 3 || rules.WindowDays != 30 || rules.Status != calmlens.AuthorRuleStatusWatched || rules.DurationDays != 7 {
		t.Fatalf("%+v", rules)
	}
	velocity, repetition := signals.Velocity, signals.Repetition
	if velocity.Enabled || velocity.Uploads != 30 || velocity.WindowMinutes != 10 || velocity.Effect != calmlens.AuthorSignalEffectWatch || velocity.DurationDays != 1 {
		t.Fatalf("%+v", velocity)
	}
	if !repetition.Enabled || repetition.Copies != 5 || repetition.WindowHours != 24 || repetition.AcrossAuthors || repetition.Effect != calmlens.AuthorSignalEffectWatch || repetition.DurationDays != 7 {
		t.Fatalf("%+v", repetition)
	}
	patched, err := c.Projects.UpdateSettings(ctx, calmlens.UpdateProjectSettingsOptions{Settings: calmlens.ProjectSettingsPatch{
		AuthorRules: calmlens.Set(calmlens.AuthorRulesPatch{Enabled: calmlens.Set(true), Strikes: calmlens.Set(2)}),
		AuthorSignals: calmlens.Set(calmlens.AuthorSignalRulesPatch{
			Velocity: calmlens.Set(calmlens.VelocitySignalRulePatch{Enabled: calmlens.Set(true), Uploads: calmlens.Set(5)}),
		}),
	}})
	if err != nil {
		t.Fatal(err)
	}
	sent := c.Requests()[len(c.Requests())-1].Body["settings"]
	want := map[string]any{
		"authorRules":   map[string]any{"enabled": true, "strikes": float64(2)},
		"authorSignals": map[string]any{"velocity": map[string]any{"enabled": true, "uploads": float64(5)}},
	}
	if !reflect.DeepEqual(sent, want) {
		t.Fatalf("sent %v", sent)
	}
	rules, signals = patched.Settings.AuthorRules, patched.Settings.AuthorSignals
	if !rules.Enabled || rules.Strikes != 2 || rules.WindowDays != 30 || rules.Status != calmlens.AuthorRuleStatusWatched || rules.DurationDays != 7 {
		t.Fatalf("%+v", rules)
	}
	if !signals.Velocity.Enabled || signals.Velocity.Uploads != 5 || signals.Velocity.WindowMinutes != 10 || signals.Velocity.DurationDays != 1 {
		t.Fatalf("%+v", signals.Velocity)
	}
	if signals.Repetition.String() != repetition.String() {
		t.Fatalf("repetition changed: %+v", signals.Repetition)
	}
	cleared, err := c.Projects.UpdateSettings(ctx, calmlens.UpdateProjectSettingsOptions{Settings: calmlens.ProjectSettingsPatch{
		AuthorRules: calmlens.Null[calmlens.AuthorRulesPatch](), AuthorSignals: calmlens.Null[calmlens.AuthorSignalRulesPatch](),
	}})
	if err != nil {
		t.Fatal(err)
	}
	if cleared.Settings.String() != initial.Settings.String() {
		t.Fatalf("%+v", cleared.Settings)
	}
}

// A policy update's settings merge into the policy's: one category's action changes and every
// other category and field stays.
func TestMockPolicyUpdateMergesSettings(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	policy, err := c.Policies.Create(ctx, calmlens.CreatePolicyOptions{PresetID: calmlens.PolicyPresetKids})
	if err != nil {
		t.Fatal(err)
	}
	before := policy.Settings.CategorySettings
	updated, err := c.Policies.Update(ctx, calmlens.UpdatePolicyOptions{PolicyID: policy.ID, Revision: policy.Revision, Settings: &calmlens.PolicySettingsPatch{
		CategorySettings: calmlens.Set(map[calmlens.Category]*calmlens.CategoryPolicySettingsPatch{calmlens.CategoryProfanity: {Action: calmlens.Set(calmlens.ModerationActionAllow)}}),
	}})
	if err != nil {
		t.Fatal(err)
	}
	after := updated.Settings.CategorySettings
	if len(after) != len(before) || after[calmlens.CategoryProfanity].Action != calmlens.ModerationActionAllow ||
		!sameJSON(after[calmlens.CategoryProfanity].Allowances, before[calmlens.CategoryProfanity].Allowances) ||
		!sameJSON(after[calmlens.CategoryViolence], before[calmlens.CategoryViolence]) {
		t.Fatalf("%+v", after)
	}
}

// A policy keeps Review on a category's action and on its rules.
func TestMockPolicyKeepsReview(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	policy, err := c.Policies.Create(ctx, calmlens.CreatePolicyOptions{PresetID: calmlens.PolicyPresetKids})
	if err != nil {
		t.Fatal(err)
	}
	review := true
	updated, err := c.Policies.Update(ctx, calmlens.UpdatePolicyOptions{PolicyID: policy.ID, Revision: policy.Revision, Settings: &calmlens.PolicySettingsPatch{
		CategorySettings: calmlens.Set(map[calmlens.Category]*calmlens.CategoryPolicySettingsPatch{calmlens.CategorySpam: {
			Review:       calmlens.Set(true),
			Restrictions: calmlens.Set([]calmlens.PolicyRule{{When: []calmlens.Qualifier{"spam-promotion"}, Action: calmlens.ModerationActionBlock, Review: &review}}),
		}}),
	}})
	if err != nil {
		t.Fatal(err)
	}
	spam := updated.Settings.CategorySettings[calmlens.CategorySpam]
	if spam.Review == nil || !*spam.Review || len(spam.Restrictions) != 1 || spam.Restrictions[0].Review == nil || !*spam.Restrictions[0].Review {
		t.Fatalf("%+v", spam)
	}
	if updated.Settings.CategorySettings[calmlens.CategoryViolence].Review != nil {
		t.Fatal("review set on a category that didn't ask for it")
	}
}

// Since reads events from a past time at once, the iterator continues with the cursor alone, and
// Since with a Cursor is refused.
func TestMockEventsSince(t *testing.T) {
	now := int64(1000)
	c, err := NewServerClient(Options{Now: func() int64 { return now }})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	for _, name := range []string{"a.txt", "b.txt", "c.txt"} {
		now += 1000
		if _, err = c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: name, Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("hi")}}); err != nil {
			t.Fatal(err)
		}
	}
	names := func(options calmlens.ListEventsOptions) []string {
		var seen []string
		it := c.Events.ListAll(options)
		for it.Next(ctx) {
			if event := it.Event(); event.Type == calmlens.EventAssetAllowed {
				seen = append(seen, event.Resource.ID)
			}
		}
		if it.Err() != nil {
			t.Fatal(it.Err())
		}
		return seen
	}
	all := names(calmlens.ListEventsOptions{Since: calmlens.Ptr(int64(0)), PageSize: 1})
	recent := names(calmlens.ListEventsOptions{Since: calmlens.Ptr(int64(3000))})
	if len(all) != 3 || len(recent) != 2 || recent[0] != all[1] {
		t.Fatal(all, recent)
	}
	fromDefault := names(calmlens.ListEventsOptions{PageSize: 1})
	if !reflect.DeepEqual(fromDefault, all) {
		t.Fatalf("omitting Cursor and Since gave %v, want %v", fromDefault, all)
	}
	page, err := c.Events.List(ctx, calmlens.ListEventsOptions{})
	if err != nil || len(page.Items) == 0 {
		t.Fatal(page, err)
	}
	if _, err = c.Events.List(ctx, calmlens.ListEventsOptions{Cursor: page.NextCursor, Since: calmlens.Ptr(int64(0))}); calmlens.CodeOf(err) != calmlens.CodeValidationInvalidRequest {
		t.Fatal(err)
	}
}

// The history records the automated decision first, every report (with its reporter), the queue
// entry, and each decision with its categories and the review it settled; asset.reported is sent
// per report and asset.review-completed when a decision settles the review.
func TestMockAssetHistory(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	asset, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: "a.txt", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("hi")}})
	if err != nil {
		t.Fatal(err)
	}
	first, err := c.Assets.RequestReview(ctx, calmlens.RequestAssetReviewOptions{AssetID: asset.ID, Note: "rude", ReporterID: "member-1"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = c.Assets.RequestReview(ctx, calmlens.RequestAssetReviewOptions{AssetID: asset.ID, ReporterID: "member-2"}); err != nil {
		t.Fatal(err)
	}
	// Confirming the decision while the review waits is recorded without being applied.
	confirmed, err := c.Assets.Decide(ctx, calmlens.DecideAssetOptions{AssetID: asset.ID, Decision: calmlens.ModerationDecisionAllowed, Note: "fine"})
	if err != nil {
		t.Fatal(err)
	}
	blocked, err := c.Assets.Decide(ctx, calmlens.DecideAssetOptions{AssetID: asset.ID, Decision: calmlens.ModerationDecisionBlocked, Note: "on second look", Categories: []calmlens.Category{calmlens.CategoryHarassment}})
	if err != nil {
		t.Fatal(err)
	}
	if confirmed.Classification.Moderation.PendingReview != nil {
		t.Fatal("the confirmation left the review waiting")
	}
	var kinds []string
	for _, entry := range blocked.Classification.Moderation.History {
		kinds = append(kinds, string(entry.Type))
	}
	if fmt.Sprint(kinds) != "[moderated reported review-requested reported decided decided]" {
		t.Fatal(kinds)
	}
	h := blocked.Classification.Moderation.History
	if *h[0].Decision != calmlens.ModerationDecisionAllowed || *h[1].ReporterID != "member-1" || *h[1].Note != "rude" || *h[1].ReviewID != first.ID ||
		*h[3].ReporterID != "member-2" || h[3].Note != nil || *h[3].ReviewID != first.ID || h[1].Actor.ID == nil || *h[1].Actor.ID != MockAPIKeyID {
		t.Fatalf("%+v", h)
	}
	if *h[4].Applied || *h[4].ReviewID != first.ID || *h[4].PreviousDecision != calmlens.ModerationDecisionAllowed ||
		!*h[5].Applied || h[5].ReviewID != nil || !sameJSON(h[5].Categories, []calmlens.Category{calmlens.CategoryHarassment}) {
		t.Fatalf("%+v %+v", h[4], h[5])
	}
	counts := map[calmlens.EventType]int{}
	page, err := c.Events.List(ctx, calmlens.ListEventsOptions{Since: calmlens.Ptr(int64(0)), PageSize: 100})
	if err != nil {
		t.Fatal(err)
	}
	for _, event := range page.Items {
		counts[event.Type]++
		if event.Type == calmlens.EventAssetBlocked {
			if fact, _ := event.Facts.Get(calmlens.FactReviewerCategories); !sameJSON(fact.Value, []any{"harassment"}) {
				t.Fatalf("%+v", event.Facts)
			}
		}
	}
	if counts[calmlens.EventAssetReported] != 2 || counts[calmlens.EventAssetReviewRequested] != 1 || counts[calmlens.EventAssetReviewCompleted] != 1 {
		t.Fatal(counts)
	}
}

// A browser upload through an uploader arrives as CalmLens receives it: the uploader's rules apply,
// a token uploader needs a token for it signed with the project's key, the token's external ID is
// the asset's, and a token uploads one asset; a failed upload leaves it unused.
func TestMockReceivesUploaderUploads(t *testing.T) {
	now := time.Now().UnixMilli()
	c, err := NewServerClient(Options{Now: func() int64 { return now }})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	limit := int64(10)
	uploaders, err := c.Uploaders.Ensure(ctx, calmlens.EnsureUploadersOptions{Uploaders: []calmlens.UploaderDefinition{
		{Key: "avatar", Name: "Avatar", Visibility: calmlens.VisibilityPublic, MaxSizeInBytes: &limit, AllowedContentTypes: []string{"image/*"}},
		{Key: "open", Name: "Open", Access: calmlens.UploaderAccessAnyone, DailyUploadLimit: calmlens.Ptr(5)},
	}})
	if err != nil {
		t.Fatal(err)
	}
	avatar, open := uploaders.Uploaders[0].ID, uploaders.Uploaders[1].ID
	code := func(err error) calmlens.ErrorCode {
		var sdkErr *calmlens.Error
		if !errors.As(err, &sdkErr) {
			t.Fatalf("not an SDK error: %v", err)
		}
		return sdkErr.Code
	}
	token, err := c.ClientTokens.Sign(ctx, calmlens.SignClientTokenOptions{
		Upload: &calmlens.ClientTokenUploadOptions{UploaderID: avatar, ExternalID: calmlens.Ptr("user-42")},
		Author: &calmlens.ClientTokenAuthorOptions{ID: "author-42"},
	})
	if err != nil {
		t.Fatal(err)
	}
	png := UploaderUpload{UploaderID: avatar, UploadToken: token.Token, Name: "me.png", ContentType: "image/png", Bytes: []byte("png")}
	if _, err = c.ReceiveUploaderUpload(ctx, UploaderUpload{UploaderID: avatar, Name: "me.png", ContentType: "image/png", Bytes: []byte("png")}); code(err) != calmlens.CodeClientTokenRequired {
		t.Fatalf("no token: %v", err)
	}
	other, _ := c.ClientTokens.Sign(ctx, calmlens.SignClientTokenOptions{
		Upload: &calmlens.ClientTokenUploadOptions{UploaderID: open},
	})
	if _, err = c.ReceiveUploaderUpload(ctx, UploaderUpload{UploaderID: avatar, UploadToken: other.Token, Name: "me.png", ContentType: "image/png", Bytes: []byte("png")}); code(err) != calmlens.CodeClientTokenInvalid {
		t.Fatalf("another uploader's token: %v", err)
	}
	// Signing rejects lifetimes over an hour.
	if _, err = c.ClientTokens.Sign(ctx, calmlens.SignClientTokenOptions{
		Upload:    &calmlens.ClientTokenUploadOptions{UploaderID: avatar},
		ExpiresIn: 3600 + 120,
	}); code(err) != calmlens.CodeSDKInvalidArgument {
		t.Fatalf("signing over an hour: %v", err)
	}
	tooBig := png
	tooBig.Bytes = []byte("more than ten bytes")
	if _, err = c.ReceiveUploaderUpload(ctx, tooBig); code(err) != calmlens.CodeUploadTooLarge {
		t.Fatalf("over the uploader's limit: %v", err)
	}
	asset, err := c.ReceiveUploaderUpload(ctx, png)
	if err != nil {
		t.Fatal(err)
	}
	if asset.ExternalID == nil || *asset.ExternalID != "user-42" || asset.AuthorID == nil || *asset.AuthorID != "author-42" || asset.Visibility != calmlens.VisibilityPublic || asset.UploaderID == nil || *asset.UploaderID != avatar {
		t.Fatalf("uploaded %+v", asset)
	}
	if _, err = c.ReceiveUploaderUpload(ctx, png); code(err) != calmlens.CodeClientTokenUsed {
		t.Fatalf("reused single-use token: %v", err)
	}
	reusable, err := c.ClientTokens.Sign(ctx, calmlens.SignClientTokenOptions{
		Upload: &calmlens.ClientTokenUploadOptions{UploaderID: avatar, SingleUse: calmlens.Ptr(false)},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = c.ReceiveUploaderUpload(ctx, UploaderUpload{UploaderID: avatar, UploadToken: reusable.Token, Name: "r1.png", ContentType: "image/png", Bytes: []byte("png")}); err != nil {
		t.Fatalf("first reusable upload: %v", err)
	}
	if _, err = c.ReceiveUploaderUpload(ctx, UploaderUpload{UploaderID: avatar, UploadToken: reusable.Token, Name: "r2.png", ContentType: "image/png", Bytes: []byte("png")}); err != nil {
		t.Fatalf("second reusable upload: %v", err)
	}
	if _, err = c.ReceiveUploaderUpload(ctx, UploaderUpload{UploaderID: open, Name: "a.txt", ContentType: "text/plain", Bytes: []byte("hi")}); err != nil {
		t.Fatalf("an uploader open to anyone needs no token: %v", err)
	}
	late, _ := c.ClientTokens.Sign(ctx, calmlens.SignClientTokenOptions{
		Upload: &calmlens.ClientTokenUploadOptions{UploaderID: avatar},
	})
	now += 2 * time.Hour.Milliseconds()
	if _, err = c.ReceiveUploaderUpload(ctx, UploaderUpload{UploaderID: avatar, UploadToken: late.Token, Name: "me.png", ContentType: "image/png", Bytes: []byte("png")}); code(err) != calmlens.CodeClientTokenExpired {
		t.Fatalf("expired token: %v", err)
	}
}

// A browser upload joins the bundle its token names (claim p) as a sub-asset, and can't name another.
// An upload's folder path is sent in an upload form's options and kept by createBundle, and is
// refused where the API refuses it.
func TestMockUploadFolderPath(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	content := &calmlens.Content{Type: "image/png", Bytes: []byte("png")}
	folder := func(path string) *calmlens.UploadFolder {
		return &calmlens.UploadFolder{Path: path, CreateIfMissing: true}
	}
	raw, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "a.png", Content: content, Folder: folder("users / 123")})
	if err != nil || raw.FolderID == nil {
		t.Fatalf("raw upload: %+v, %v", raw, err)
	}
	if made, err := c.Folders.Retrieve(ctx, calmlens.FolderIDOptions{FolderID: *raw.FolderID}); err != nil || made.Name != "123" || made.ParentID == nil {
		t.Fatalf("folder: %+v, %v", made, err)
	}
	bundle, err := c.Assets.CreateBundle(ctx, calmlens.CreateBundleOptions{
		Name: "Post", Folder: folder("users/123"), SubAssets: []calmlens.BundleSubAsset{{Name: "b.png", Content: content}},
	})
	if err != nil || bundle.FolderID == nil || *bundle.FolderID != *raw.FolderID {
		t.Fatalf("bundle: %+v, %v", bundle, err)
	}
	if text, err := c.Text.Classify(ctx, calmlens.ClassifyTextOptions{Text: "hello", Folder: folder("users/123")}); err != nil || text.FolderID == nil || *text.FolderID != *raw.FolderID {
		t.Fatalf("text: %+v, %v", text, err)
	}

	refusal := func(options calmlens.SubmitAssetOptions) *calmlens.Error {
		t.Helper()
		options.Name, options.Content = "c.png", content
		var refused *calmlens.Error
		if _, err := c.Assets.Create(ctx, options); !errors.As(err, &refused) {
			t.Fatalf("got %v, want a refusal", err)
		}
		return refused
	}
	for _, path := range []string{"", "/a", "a/", "a//b", "a/../b", strings.Repeat("a", 101), "a" + strings.Repeat("/a", 10)} {
		refused := refusal(calmlens.SubmitAssetOptions{Folder: folder(path)})
		if refused.Code != calmlens.CodeValidationInvalidRequest || !reflect.DeepEqual(withoutIssueMessages(refused.Details), issue("validation/invalid-value", "folder.path")) {
			t.Errorf("path %q: %v", path, refused)
		}
	}
	if refused := refusal(calmlens.SubmitAssetOptions{Folder: folder("a"), FolderID: raw.FolderID}); refused.Code != calmlens.CodeValidationInvalidRequest {
		t.Errorf("both folders: %v", refused)
	}

	open, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Type: calmlens.AssetTypeBundle, Name: "Open"})
	if err != nil {
		t.Fatal(err)
	}
	if refused := refusal(calmlens.SubmitAssetOptions{Folder: folder("a"), ParentID: &open.ID}); refused.Code != calmlens.CodeBundleSubAssetFieldNotAllowed || refused.Details["field"] != "folder" {
		t.Errorf("sub-asset: %v", refused)
	}
	uploaders, err := c.Uploaders.Ensure(ctx, calmlens.EnsureUploadersOptions{Uploaders: []calmlens.UploaderDefinition{
		{Key: "own", Name: "Own", FolderID: calmlens.Set(*raw.FolderID)}, {Key: "none", Name: "None"},
	}})
	if err != nil {
		t.Fatal(err)
	}
	if refused := refusal(calmlens.SubmitAssetOptions{Folder: folder("a"), UploaderID: &uploaders.Uploaders[0].ID}); refused.Code != calmlens.CodeUploaderFieldNotAllowed || refused.Details["field"] != "folder" {
		t.Errorf("uploader with a folder: %v", refused)
	}
	if asset, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "d.png", Content: content, Folder: folder("users/123"), UploaderID: &uploaders.Uploaders[1].ID}); err != nil || asset.FolderID == nil || *asset.FolderID != *raw.FolderID {
		t.Errorf("uploader without a folder: %+v, %v", asset, err)
	}
}

// An upload with ReturnExisting returns the asset that has its external ID as it is, and is refused
// where there is no one asset to return.
func TestMockReturnExisting(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	content := &calmlens.Content{Type: "image/png", Bytes: []byte("png")}
	first, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "a.png", Content: content, ExternalID: calmlens.Ptr("photo-1"), ReturnExisting: true})
	if err != nil {
		t.Fatal(err)
	}
	if again, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: "b.png", Content: content, ExternalID: calmlens.Ptr("photo-1"), ReturnExisting: true}); err != nil || again.ID != first.ID || again.Name != "a.png" {
		t.Fatalf("upload: %+v, %v", again, err)
	}
	if again, err := c.Text.Classify(ctx, calmlens.ClassifyTextOptions{Text: "hello", ExternalID: calmlens.Ptr("photo-1"), ReturnExisting: true}); err != nil || again.ID != first.ID {
		t.Fatalf("text: %+v, %v", again, err)
	}
	if len(c.DatabaseStorage.Assets) != 1 {
		t.Fatalf("stored %d assets, want 1", len(c.DatabaseStorage.Assets))
	}

	open, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Type: calmlens.AssetTypeBundle, Name: "Open"})
	if err != nil {
		t.Fatal(err)
	}
	external := calmlens.Ptr("photo-1")
	for name, refusal := range map[string]struct {
		options calmlens.SubmitAssetOptions
		code    calmlens.ErrorCode
	}{
		"no external ID": {calmlens.SubmitAssetOptions{Content: content}, calmlens.CodeValidationInvalidRequest},
		"overwrite":      {calmlens.SubmitAssetOptions{Content: content, ExternalID: external, Overwrite: true}, calmlens.CodeValidationInvalidRequest},
		"part":           {calmlens.SubmitAssetOptions{Part: &calmlens.Content{Type: "image/png", Bytes: []byte("png"), PartNumber: 1, IsFinal: true}, ExternalID: external}, calmlens.CodeValidationInvalidRequest},
		"bundle":         {calmlens.SubmitAssetOptions{Type: calmlens.AssetTypeBundle, ExternalID: external}, calmlens.CodeValidationInvalidRequest},
		"sub-asset":      {calmlens.SubmitAssetOptions{Content: content, ParentID: &open.ID}, calmlens.CodeBundleSubAssetFieldNotAllowed},
	} {
		refusal.options.Name, refusal.options.ReturnExisting = "c.png", true
		var refused *calmlens.Error
		if _, err := c.Assets.Create(ctx, refusal.options); !errors.As(err, &refused) || refused.Code != refusal.code || refused.Details["field"] != "returnExisting" {
			t.Errorf("%s: %v", name, err)
		}
	}
	var refused *apiError
	if _, err := c.findExistingAsset(calmlens.JSON{"externalId": "photo-1", "returnExisting": "yes"}, false); !errors.As(err, &refused) || refused.issue == nil || refused.issue.code != "validation/invalid-type" {
		t.Errorf("not a boolean: %v", err)
	}
}

// A move names its folder by ID or by path, not both.
func TestMockMoveByFolderPath(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	asset, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "a.png", Content: &calmlens.Content{Type: "image/png", Bytes: []byte("png")}})
	if err != nil {
		t.Fatal(err)
	}
	moved, err := c.Assets.Move(ctx, calmlens.MoveAssetOptions{AssetID: asset.ID, Folder: &calmlens.UploadFolder{Path: "users/123", CreateIfMissing: true}})
	if err != nil || moved.FolderID == nil {
		t.Fatalf("by path: %+v, %v", moved, err)
	}
	for _, body := range []calmlens.JSON{{}, {"folderId": *moved.FolderID, "folder": map[string]any{"path": "users/123"}}} {
		var refused *apiError
		if _, err := c.assetRoute("POST", asset.ID, "move", body, nil, nil, 0); !errors.As(err, &refused) || refused.code != calmlens.CodeValidationInvalidRequest || refused.details["field"] != "folderId" {
			t.Errorf("%v: %v", body, err)
		}
	}
	if moved, err = c.Assets.Move(ctx, calmlens.MoveAssetOptions{AssetID: asset.ID}); err != nil || moved.FolderID != nil {
		t.Errorf("to the root: %+v, %v", moved, err)
	}
}

func TestMockUploaderUploadsJoinTheTokensBundle(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	uploaders, err := c.Uploaders.Ensure(ctx, calmlens.EnsureUploadersOptions{Uploaders: []calmlens.UploaderDefinition{
		{Key: "post", Name: "Post", Visibility: calmlens.VisibilityPublic},
	}})
	if err != nil {
		t.Fatal(err)
	}
	uploaderID := uploaders.Uploaders[0].ID
	bundle, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Type: calmlens.AssetTypeBundle, Name: "Post", AuthorID: calmlens.Ptr("author-7")})
	if err != nil {
		t.Fatal(err)
	}
	other, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Type: calmlens.AssetTypeBundle, Name: "Other"})
	if err != nil {
		t.Fatal(err)
	}
	token, err := c.ClientTokens.Sign(ctx, calmlens.SignClientTokenOptions{
		Upload: &calmlens.ClientTokenUploadOptions{UploaderID: uploaderID, ParentID: &bundle.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	upload := UploaderUpload{UploaderID: uploaderID, UploadToken: token.Token, Name: "photo.png", ContentType: "image/png", Bytes: []byte("png")}
	elsewhere := upload
	elsewhere.ParentID = &other.ID
	var refused *calmlens.Error
	if _, err = c.ReceiveUploaderUpload(ctx, elsewhere); !errors.As(err, &refused) || refused.Code != calmlens.CodeUploaderFieldNotAllowed || refused.Details["field"] != "parentId" {
		t.Fatalf("a parentId the token doesn't name: %v", err)
	}
	subAsset, err := c.ReceiveUploaderUpload(ctx, upload)
	if err != nil {
		t.Fatal(err)
	}
	if subAsset.ParentID == nil || *subAsset.ParentID != bundle.ID || subAsset.AuthorID == nil || *subAsset.AuthorID != "author-7" || subAsset.Classification.Moderation.Decision != nil {
		t.Fatalf("subAsset %+v", subAsset)
	}
	children, err := c.Assets.ListChildren(ctx, calmlens.ListAssetChildrenOptions{AssetID: other.ID})
	if err != nil || len(children.Items) != 0 {
		t.Fatalf("the other bundle's sub-assets: %v, %v", children, err)
	}
}

// The mock words a refusal by its reason, and describes a number the API reads with
// z.coerce.number() as the number it read, as the API does: each request sends the value of a
// mock-validation.json case and gets that case's message.
func TestMockValidationMessagesFollowTheReasonAndCoercion(t *testing.T) {
	m, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	fixture := fixtures.Read[struct{ Cases []map[string]any }](t, "mock-validation.json")
	// expected is the API's message for the fixture's case of operation, variant and value.
	expected := func(operation, variant string, value any) string {
		for _, c := range fixture.Cases {
			if c["operation"] == operation && c["value"] == value && (c["variant"] == nil && variant == "" || c["variant"] == variant) {
				return c["path"].(string) + ": " + c["message"].(string)
			}
		}
		t.Fatalf("mock-validation.json has no %s %s case for %v", operation, variant, value)
		return ""
	}
	longName := fixtureValue(t, fixture.Cases, "hashLists.create", "too-long")
	cases := []struct {
		operation, variant, value, method, path, query, body string
	}{
		{"folders.create", "reserved", ".", "POST", "/projects/project-1/folders", "", `{"name":"."}`},
		{"folders.create", "slash", "a/b", "POST", "/projects/project-1/folders", "", `{"name":"a/b"}`},
		{"hashLists.create", "too-long", longName, "POST", "/projects/project-1/hash-lists", "", `{"name":"` + longName + `","action":"flag"}`},
		{"assets.list", "duplicate", "id,id", "GET", "/projects/project-1/assets", "sort=id,id", ""},
		{"folders.list", "too-many", "name,createdAt", "GET", "/projects/project-1/folders", "sort=name,createdAt", ""},
		{"assets.list", "", "zz", "GET", "/projects/project-1/assets", "sort=zz", ""},
		{"assets.search", "", "abc", "GET", "/projects/project-1/assets/search", "query=x&pageSize=abc", ""},
		{"assets.search", "", "1.5", "GET", "/projects/project-1/assets/search", "query=x&pageSize=1.5", ""},
	}
	for _, c := range cases {
		t.Run(c.operation+" "+c.variant+" "+c.query, func(t *testing.T) {
			req, err := http.NewRequest(c.method, "https://api.calmlens.com/v1"+c.path+"?"+c.query, strings.NewReader(c.body))
			if err != nil {
				t.Fatal(err)
			}
			req.Header = http.Header{"Content-Type": {"application/json"}, "X-Api-Key": {m.options.APIKey}}
			res, err := transport{m}.RoundTrip(req)
			if err != nil {
				t.Fatal(err)
			}
			defer res.Body.Close()
			var body struct {
				Code    calmlens.ErrorCode
				Message string
			}
			if err = json.NewDecoder(res.Body).Decode(&body); err != nil {
				t.Fatal(err)
			}
			if want := expected(c.operation, c.variant, c.value); body.Code != calmlens.CodeValidationInvalidRequest || body.Message != want {
				t.Fatalf("got %s %q, want %q", body.Code, body.Message, want)
			}
		})
	}
}

// fixtureValue is the string value of the mock-validation.json case of operation and variant.
func fixtureValue(t *testing.T, cases []map[string]any, operation, variant string) string {
	t.Helper()
	for _, c := range cases {
		if c["operation"] == operation && c["variant"] == variant {
			if value, ok := c["value"].(string); ok {
				return value
			}
		}
	}
	t.Fatalf("mock-validation.json has no %s %s case", operation, variant)
	return ""
}

// A narrower key sees the trash only in the folders where it holds assets:trash, and a refusal
// names the permission it lacks; the test's own controls still reach a trashed asset.
func TestMockTrashFollowsAssetsTrashGrants(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	trash, err := c.Folders.Create(ctx, calmlens.CreateFolderOptions{Name: "Trash allowed"})
	if err != nil {
		t.Fatal(err)
	}
	other, err := c.Folders.Create(ctx, calmlens.CreateFolderOptions{Name: "Other"})
	if err != nil {
		t.Fatal(err)
	}
	upload := func(folder *calmlens.Folder) *calmlens.Asset {
		a, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "note", FolderID: &folder.ID, Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("hi")}})
		if err != nil {
			t.Fatal(err)
		}
		if _, err = c.Assets.Delete(ctx, calmlens.DeleteAssetOptions{AssetID: a.ID}); err != nil {
			t.Fatal(err)
		}
		return a
	}
	allowed, refused := upload(trash), upload(other)
	c.SetAPIKeyGrants([]Grant{
		{Actions: []string{"assets:read", "assets:delete"}, IncludeSubfolders: true},
		{Actions: []string{"assets:trash"}, FolderID: &trash.ID, IncludeSubfolders: true},
	})

	page, err := c.Assets.List(ctx, calmlens.ListAssetsOptions{Trashed: true})
	if err != nil || len(page.Items) != 1 || page.Items[0].ID != allowed.ID {
		t.Fatal(page, err)
	}
	if a, err := c.Assets.Retrieve(ctx, calmlens.RetrieveAssetOptions{AssetID: allowed.ID, IncludeTrashed: true}); err != nil || a.TrashedAt == nil {
		t.Fatal(a, err)
	}
	var denied *calmlens.Error
	_, err = c.Assets.Retrieve(ctx, calmlens.RetrieveAssetOptions{AssetID: refused.ID, IncludeTrashed: true})
	if !errors.As(err, &denied) || denied.Code != calmlens.CodeAuthPermissionDenied || denied.Details["permission"] != "assets:trash" {
		t.Fatal(err)
	}
	if _, err = c.CompleteProcessing(refused.ID, nil); err != nil {
		t.Fatal("a test's own control reaches a trashed asset:", err)
	}
}

func TestMockMovesChildAssetsWithTheirParentAndNeverOnTheirOwn(t *testing.T) {
	c, _ := NewServerClient(Options{})
	ctx := context.Background()
	folder, _ := c.Folders.Create(ctx, calmlens.CreateFolderOptions{Name: "Pages"})
	create := func(name string) string {
		a, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: name, Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr(name)}})
		if err != nil {
			t.Fatal(err)
		}
		return a.ID
	}
	parent, child, grandchild := create("page"), create("extracted"), create("nested")
	// The mock extracts no children itself, so these are linked as the pipeline would link them.
	c.DatabaseStorage.Assets[child]["parentId"] = parent
	c.DatabaseStorage.Assets[grandchild]["parentId"] = child
	folders := func() []any {
		return []any{c.DatabaseStorage.Assets[parent]["folderId"], c.DatabaseStorage.Assets[child]["folderId"], c.DatabaseStorage.Assets[grandchild]["folderId"]}
	}
	moved, err := c.Assets.Move(ctx, calmlens.MoveAssetOptions{AssetID: parent, FolderID: &folder.ID})
	if err != nil || moved.FolderID == nil || *moved.FolderID != folder.ID || !reflect.DeepEqual(folders(), []any{folder.ID, folder.ID, folder.ID}) {
		t.Fatal(folders(), err)
	}
	var apiErr *calmlens.Error
	_, err = c.Assets.Move(ctx, calmlens.MoveAssetOptions{AssetID: child})
	if !errors.As(err, &apiErr) || apiErr.Status != 409 || apiErr.Code != calmlens.CodeAssetChildNotMovable {
		t.Fatal(err)
	}
	// The whole batch is refused, so the parent named before the child stays where it is.
	_, err = c.Assets.Batch(ctx, calmlens.BatchAssetsOptions{AssetIDs: []string{parent, child}, Operation: calmlens.AssetBatchOperationMove, FolderID: calmlens.Null[string]()})
	if !errors.As(err, &apiErr) || apiErr.Code != calmlens.CodeAssetChildNotMovable || !reflect.DeepEqual(folders(), []any{folder.ID, folder.ID, folder.ID}) {
		t.Fatal(folders(), err)
	}
	if _, err = c.Assets.Batch(ctx, calmlens.BatchAssetsOptions{AssetIDs: []string{parent}, Operation: calmlens.AssetBatchOperationMove, FolderID: calmlens.Null[string]()}); err != nil || !reflect.DeepEqual(folders(), []any{nil, nil, nil}) {
		t.Fatal(folders(), err)
	}
}

func TestMockImportsAGuestByEmailAndRefusesAnAuthorWithNeither(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	line := calmlens.DiscussionImportLine{
		ID: "c1", Thread: calmlens.DiscussionImportThread{Key: "post-1"}, Body: "Hello", CreatedAt: 1_700_000_000_000,
		Author: calmlens.DiscussionImportAuthor{Name: "Guest", Email: calmlens.Set("Guest@Example.com")},
	}
	result, err := c.Discussions.Import(ctx, calmlens.ImportDiscussionsOptions{Posts: []calmlens.DiscussionImportLine{line}})
	if err != nil || result.Imported != 1 {
		t.Fatalf("import %+v %v", result, err)
	}
	digest := sha256.Sum256([]byte("guest@example.com"))
	var subjects []any
	for _, author := range c.DatabaseStorage.Authors {
		if author["subject"] != nil {
			subjects = append(subjects, author["subject"])
		}
		if !strings.HasPrefix(author["authorId"].(string), "athr_") {
			t.Fatalf("expected guest authorId with athr_ prefix, got %v", author["authorId"])
		}
	}
	if want := []any{"email:" + hex.EncodeToString(digest[:])}; !reflect.DeepEqual(subjects, want) {
		t.Fatalf("author subjects %v, want %v", subjects, want)
	}

	line.ID, line.Author = "c2", calmlens.DiscussionImportAuthor{Name: "Nobody"}
	_, err = c.Discussions.Import(ctx, calmlens.ImportDiscussionsOptions{Posts: []calmlens.DiscussionImportLine{line}})
	var apiErr *calmlens.Error
	if !errors.As(err, &apiErr) || apiErr.Code != calmlens.CodeValidationInvalidRequest ||
		!reflect.DeepEqual(withoutIssueMessages(apiErr.Details), issue("validation/invalid-value", "posts.0.author.id")) {
		t.Fatalf("an author with neither id nor email: %v", err)
	}
}

func TestMockDiscussionAttachmentsSettingAndImportValidation(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	project, err := c.Projects.RetrieveSettings(ctx, calmlens.RetrieveProjectSettingsOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if project.Settings.Discussions.Attachments || project.AttachmentUploaderID != nil {
		t.Fatalf("default project attachments = %v uploader = %v, want false / nil", project.Settings.Discussions.Attachments, project.AttachmentUploaderID)
	}

	updated, err := c.Projects.UpdateSettings(ctx, calmlens.UpdateProjectSettingsOptions{
		Settings: calmlens.ProjectSettingsPatch{
			Discussions: calmlens.Set(calmlens.DiscussionSettingsPatch{Attachments: calmlens.Set(true)}),
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if !updated.Settings.Discussions.Attachments || updated.AttachmentUploaderID != nil {
		t.Fatalf("updated project attachments = %v uploader = %v, want true / nil", updated.Settings.Discussions.Attachments, updated.AttachmentUploaderID)
	}

	line := calmlens.DiscussionImportLine{
		ID:        "c1",
		Thread:    calmlens.DiscussionImportThread{Key: "post-1"},
		Author:    calmlens.DiscussionImportAuthor{ID: "u-1", Name: "Ada"},
		Body:      "Look at these",
		CreatedAt: 1_700_000_000_000,
		Attachments: []calmlens.DiscussionImportAttachment{
			{URL: "https://example.com/1.png"},
			{URL: "http://example.com/2.mp4"},
			{URL: "https://example.com/3.jpg"},
			{URL: "https://example.com/4.webp"},
		},
	}
	result, err := c.Discussions.Import(ctx, calmlens.ImportDiscussionsOptions{Posts: []calmlens.DiscussionImportLine{line}})
	if err != nil || result.Imported != 1 {
		t.Fatalf("import with 4 attachments: %+v %v", result, err)
	}

	posts, err := c.Posts.List(ctx, calmlens.ListPostsOptions{})
	if err != nil || len(posts.Items) != 1 || posts.Items[0].Attachments == nil || len(posts.Items[0].Attachments) != 0 {
		t.Fatalf("listed post attachments: %+v %v", posts, err)
	}
	retrieved, err := c.Posts.Retrieve(ctx, calmlens.PostIDOptions{PostID: posts.Items[0].ID})
	if err != nil || retrieved.Attachments == nil || len(retrieved.Attachments) != 0 {
		t.Fatalf("retrieved post attachments: %+v %v", retrieved, err)
	}
	exported, err := c.Authors.Export(ctx, calmlens.AuthorIDOptions{AuthorID: posts.Items[0].Author.AuthorID})
	if err != nil || len(exported.Posts) != 1 || exported.Posts[0].Attachments == nil || len(exported.Posts[0].Attachments) != 0 {
		t.Fatalf("exported post attachments: %+v %v", exported, err)
	}

	expectValidation := func(name string, gotErr error, code, path string) {
		t.Helper()
		var apiErr *calmlens.Error
		if !errors.As(gotErr, &apiErr) || apiErr.Code != calmlens.CodeValidationInvalidRequest ||
			!reflect.DeepEqual(withoutIssueMessages(apiErr.Details), issue(code, path)) {
			t.Fatalf("%s: got %v, want %s at %s", name, gotErr, code, path)
		}
	}

	tooMany := line
	tooMany.ID = "c2"
	tooMany.Attachments = append(slices.Clone(line.Attachments), calmlens.DiscussionImportAttachment{URL: "https://example.com/5.png"})
	_, err = c.Discussions.Import(ctx, calmlens.ImportDiscussionsOptions{Posts: []calmlens.DiscussionImportLine{tooMany}})
	expectValidation("too many attachments", err, "validation/too-big", "posts.0.attachments")

	badScheme := line
	badScheme.ID = "c3"
	badScheme.Attachments = []calmlens.DiscussionImportAttachment{{URL: "ftp://example.com/1.png"}}
	_, err = c.Discussions.Import(ctx, calmlens.ImportDiscussionsOptions{Posts: []calmlens.DiscussionImportLine{badScheme}})
	expectValidation("non-http attachment url", err, "validation/invalid-format", "posts.0.attachments.0.url")

	_, err = c.Request(ctx, calmlens.RequestOptions{
		Method: "POST",
		Path:   "/projects/" + project.ProjectID + "/discussion-imports",
		Body: map[string]any{
			"posts": []any{map[string]any{
				"id":          "c4",
				"thread":      map[string]any{"key": "post-1"},
				"author":      map[string]any{"id": "u-1", "name": "Ada"},
				"body":        "Missing url",
				"createdAt":   1_700_000_000_000,
				"attachments": []any{map[string]any{}},
			}},
		},
	})
	expectValidation("missing attachment url", err, "validation/invalid-type", "posts.0.attachments.0.url")

	_, err = c.Request(ctx, calmlens.RequestOptions{
		Method: "POST",
		Path:   "/projects/" + project.ProjectID + "/discussion-imports",
		Body: map[string]any{
			"posts": []any{map[string]any{
				"id":          "c5",
				"thread":      map[string]any{"key": "post-1"},
				"author":      map[string]any{"id": "u-1", "name": "Ada"},
				"body":        "Null url",
				"createdAt":   1_700_000_000_000,
				"attachments": []any{map[string]any{"url": nil}},
			}},
		},
	})
	expectValidation("null attachment url", err, "validation/invalid-type", "posts.0.attachments.0.url")
}

func TestMockUnifiedProjectSettingsReplaceAndUpdate(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	initial, err := c.Projects.RetrieveSettings(ctx, calmlens.RetrieveProjectSettingsOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if initial.AvatarUploaderID != nil || initial.AttachmentUploaderID != nil ||
		len(initial.Settings.Origins) != 0 || initial.Settings.DefaultFolderID != nil ||
		initial.Settings.HumanCheck != calmlens.ProjectHumanCheckInvisible || initial.Settings.NativeApps {
		t.Fatalf("unexpected initial settings: %+v", initial)
	}

	folder, err := c.Folders.Create(ctx, calmlens.CreateFolderOptions{Name: "Visitors"})
	if err != nil {
		t.Fatal(err)
	}

	replaced, err := c.Projects.ReplaceSettings(ctx, calmlens.ReplaceProjectSettingsOptions{
		Revision: initial.Revision,
		Settings: calmlens.ProjectSettingsInput{
			Origins:         []string{"https://App.Example.com"},
			DefaultFolderID: calmlens.Set(folder.ID),
			HumanCheck:      calmlens.ProjectHumanCheckAlways,
			NativeApps:      calmlens.Ptr(true),
			Discussions: &calmlens.DiscussionSettings{
				Enabled:        true,
				Premoderation:  calmlens.DiscussionPremoderationOff,
				NewAuthorPosts: 3,
				Sort:           calmlens.DiscussionSortNewest,
				CloseAfterDays: calmlens.Ptr(14),
				SignIn:         calmlens.DiscussionSignIn{SSO: true, Email: false},
			},
			Theme: &calmlens.SiteTheme{
				ColorScheme: calmlens.SiteColorSchemeDark,
				Radius:      calmlens.Ptr(12),
				Light:       calmlens.SiteThemePalette{Primary: calmlens.Ptr("#112233")},
			},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(replaced.Settings.Origins, []string{"https://app.example.com"}) ||
		replaced.Settings.DefaultFolderID == nil || *replaced.Settings.DefaultFolderID != folder.ID ||
		replaced.Settings.HumanCheck != calmlens.ProjectHumanCheckAlways || !replaced.Settings.NativeApps ||
		!replaced.Settings.Discussions.Enabled || *replaced.Settings.Discussions.CloseAfterDays != 14 ||
		!replaced.Settings.Discussions.SignIn.SSO || replaced.Settings.Discussions.SignIn.Email ||
		replaced.Settings.Theme.ColorScheme != calmlens.SiteColorSchemeDark || *replaced.Settings.Theme.Radius != 12 ||
		replaced.Settings.Theme.Light.Primary == nil || *replaced.Settings.Theme.Light.Primary != "#112233" {
		t.Fatalf("unexpected replaced settings: %+v", replaced.Settings)
	}

	patched, err := c.Projects.UpdateSettings(ctx, calmlens.UpdateProjectSettingsOptions{
		Revision: replaced.Revision,
		Settings: calmlens.ProjectSettingsPatch{
			DefaultFolderID: calmlens.Null[string](),
			Discussions: calmlens.Set(calmlens.DiscussionSettingsPatch{
				CloseAfterDays: calmlens.Null[int](),
				SignIn:         calmlens.Set(calmlens.DiscussionSignInPatch{Email: calmlens.Set(true)}),
			}),
			Theme: calmlens.Set(calmlens.SiteThemePatch{
				Radius: calmlens.Null[int](),
				Dark:   calmlens.Set(calmlens.SiteThemePalettePatch{Surface: calmlens.Set("#000000")}),
			}),
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if patched.Settings.DefaultFolderID != nil || patched.Settings.Discussions.CloseAfterDays != nil ||
		!patched.Settings.Discussions.SignIn.SSO || !patched.Settings.Discussions.SignIn.Email ||
		patched.Settings.Theme.Radius != nil || patched.Settings.Theme.Light.Primary == nil ||
		*patched.Settings.Theme.Light.Primary != "#112233" ||
		patched.Settings.Theme.Dark.Surface == nil || *patched.Settings.Theme.Dark.Surface != "#000000" {
		t.Fatalf("unexpected patched settings: %+v", patched.Settings)
	}

	if _, err = c.Projects.UpdateSettings(ctx, calmlens.UpdateProjectSettingsOptions{
		Settings: calmlens.ProjectSettingsPatch{DefaultFolderID: calmlens.Set("fldr_00000000000000000000")},
	}); calmlens.CodeOf(err) != calmlens.CodeFolderNotFound {
		t.Fatalf("missing default folder: %v", err)
	}
}

func TestMockProjectUsage(t *testing.T) {
	now := int64(1760000000000)
	c, err := NewServerClient(Options{Now: func() int64 { return now }})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	if _, err = c.Text.Classify(ctx, calmlens.ClassifyTextOptions{Text: "hello"}); err != nil {
		t.Fatal(err)
	}

	monthUsage, err := c.Projects.RetrieveUsage(ctx, calmlens.RetrieveProjectUsageOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if monthUsage.ProjectID != DefaultProjectID || monthUsage.Period.Kind != calmlens.ProjectUsagePeriodMonth ||
		monthUsage.Period.Start >= monthUsage.Period.End || monthUsage.UpdatedAt != float64(now) {
		t.Fatalf("unexpected month usage: %+v", monthUsage)
	}
	var textMeter *calmlens.ProjectUsageMeter
	for i := range monthUsage.Meters {
		if monthUsage.Meters[i].Meter == calmlens.UsageMeterTextClassificationTokens {
			textMeter = &monthUsage.Meters[i]
			break
		}
	}
	if textMeter == nil || textMeter.Quantity != 1 || len(textMeter.Daily) != 1 || textMeter.Daily[0].Quantity != 1 {
		t.Fatalf("expected text_classification_tokens meter count 1, got %+v", textMeter)
	}

	yearUsage, err := c.Projects.RetrieveUsage(ctx, calmlens.RetrieveProjectUsageOptions{Period: calmlens.ProjectUsagePeriodYear})
	if err != nil {
		t.Fatal(err)
	}
	if yearUsage.Period.Kind != calmlens.ProjectUsagePeriodYear || yearUsage.Period.End != float64(now) {
		t.Fatalf("unexpected year usage: %+v", yearUsage)
	}

	if _, err = c.Projects.RetrieveUsage(ctx, calmlens.RetrieveProjectUsageOptions{Period: "week"}); calmlens.CodeOf(err) != calmlens.CodeValidationInvalidRequest {
		t.Fatalf("expected validation error for invalid period, got %v", err)
	}
	if _, err = c.Projects.RetrieveUsage(ctx, calmlens.RetrieveProjectUsageOptions{
		Params: calmlens.Params{ExtraQuery: url.Values{"unknown": {"1"}}},
	}); calmlens.CodeOf(err) != calmlens.CodeValidationInvalidRequest {
		t.Fatalf("expected validation error for unknown query param, got %v", err)
	}
}

func TestMockUploadersCRUDAndConflicts(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	created, err := c.Uploaders.Create(ctx, calmlens.CreateUploaderOptions{
		Key:                 "avatars",
		Name:                "Avatars",
		AllowedContentTypes: []string{"image/*", "image/*"},
		MaxSizeInBytes:      calmlens.Ptr(int64(4096)),
	})
	if err != nil {
		t.Fatal(err)
	}
	if created.LastResponse.StatusCode != http.StatusCreated || created.Revision != 1 ||
		!reflect.DeepEqual(created.AllowedContentTypes, []string{"image/*"}) ||
		created.MaxSizeInBytes == nil || *created.MaxSizeInBytes != 4096 {
		t.Fatalf("created uploader: %+v", created)
	}

	if _, err = c.Uploaders.Create(ctx, calmlens.CreateUploaderOptions{Key: "avatars", Name: "Duplicate"}); calmlens.CodeOf(err) != calmlens.CodeUploaderKeyTaken {
		t.Fatalf("duplicate key: %v", err)
	}

	retrieved, err := c.Uploaders.Retrieve(ctx, calmlens.UploaderIDOptions{UploaderID: created.ID})
	if err != nil || retrieved.ID != created.ID || retrieved.Key != "avatars" {
		t.Fatalf("retrieved uploader: %+v %v", retrieved, err)
	}

	updated, err := c.Uploaders.Update(ctx, calmlens.UpdateUploaderOptions{
		UploaderID:          created.ID,
		Revision:            calmlens.Ptr(created.Revision),
		Name:                calmlens.Ptr("Profile photos"),
		AllowedContentTypes: calmlens.Null[[]string](),
		MaxSizeInBytes:      calmlens.Null[int64](),
		Visibility:          calmlens.VisibilityPublic,
	})
	if err != nil {
		t.Fatal(err)
	}
	if updated.Revision != 2 || updated.Name != "Profile photos" ||
		updated.AllowedContentTypes != nil || updated.MaxSizeInBytes != nil ||
		updated.Visibility != calmlens.VisibilityPublic {
		t.Fatalf("updated uploader: %+v", updated)
	}

	if _, err = c.Uploaders.Update(ctx, calmlens.UpdateUploaderOptions{
		UploaderID: created.ID,
		Revision:   calmlens.Ptr(1),
		Name:       calmlens.Ptr("Stale"),
	}); calmlens.CodeOf(err) != calmlens.CodeUploaderRevisionConflict {
		t.Fatalf("stale uploader update: %v", err)
	}

	if _, err = c.Uploaders.Retrieve(ctx, calmlens.UploaderIDOptions{UploaderID: "upl_missing"}); calmlens.CodeOf(err) != calmlens.CodeUploaderNotFound {
		t.Fatalf("missing uploader retrieve: %v", err)
	}
}

func TestMockUploaderSettingsByType(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	byType := map[string]calmlens.UploaderTypeSettings{
		"image":               {MaxSizeInBytes: calmlens.Ptr(int64(4))},
		"video":               {},
		"plaintext-document":  {MaxSizeInBytes: calmlens.Ptr(int64(3))},
		"multimedia-document": {MaxSizeInBytes: calmlens.Ptr(int64(2))},
	}
	created, err := c.Uploaders.Create(ctx, calmlens.CreateUploaderOptions{Key: "media", Name: "Media", ByType: byType})
	if err != nil {
		t.Fatal(err)
	}
	if limit := created.ByType["image"].MaxSizeInBytes; len(created.ByType) != 3 || limit == nil || *limit != 4 {
		t.Fatalf("created settings: %+v", created.ByType)
	}
	same, err := c.Uploaders.Update(ctx, calmlens.UpdateUploaderOptions{UploaderID: created.ID, ByType: calmlens.Set(byType)})
	if err != nil || same.Revision != 1 {
		t.Fatalf("same settings again: %+v %v", same, err)
	}
	upload := func(contentType string) error {
		_, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{
			Name: "file", Content: &calmlens.Content{Type: contentType, Bytes: []byte("hello")}, UploaderID: &created.ID,
		})
		return err
	}
	for contentType, limit := range map[string]string{
		"Image/PNG; q=1":                  "4",
		"application/json; charset=utf-8": "3",
		"application/msword":              "2",
	} {
		var failure *calmlens.Error
		if err := upload(contentType); !errors.As(err, &failure) || failure.Code != calmlens.CodeUploadTooLarge ||
			fmt.Sprint(failure.Details["limitBytes"]) != limit {
			t.Errorf("%s over its type's limit of %s: %v", contentType, limit, err)
		}
	}
	if err := upload("video/mp4"); err != nil {
		t.Fatalf("video without a limit: %v", err)
	}
	cleared, err := c.Uploaders.Update(ctx, calmlens.UpdateUploaderOptions{
		UploaderID: created.ID, ByType: calmlens.Null[map[string]calmlens.UploaderTypeSettings](),
	})
	if err != nil || cleared.ByType != nil || cleared.Revision != 2 {
		t.Fatalf("cleared settings: %+v %v", cleared, err)
	}
}

func TestMockUploaderFileTypes(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	uploader, err := c.Uploaders.Create(ctx, calmlens.CreateUploaderOptions{
		Key: "scans", Name: "Scans", AllowedContentTypes: []string{"image", ".PDF", ".pdf"},
		MaxSizeInBytes: calmlens.Ptr(int64(3)),
		ByType: map[string]calmlens.UploaderTypeSettings{
			"multimedia-document": {MaxSizeInBytes: calmlens.Ptr(int64(20))},
			".pdf":                {MaxSizeInBytes: calmlens.Ptr(int64(5))},
		},
	})
	if err != nil || !reflect.DeepEqual(uploader.AllowedContentTypes, []string{"image", ".pdf"}) {
		t.Fatalf("created: %+v %v", uploader, err)
	}
	upload := func(contentType, content string) error {
		_, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{
			Name: "scan.pdf", Content: &calmlens.Content{Type: contentType, Bytes: []byte(content)}, UploaderID: &uploader.ID,
		})
		return err
	}
	if err := upload("application/pdf", "12345"); err != nil {
		t.Fatalf("a PDF within its limit: %v", err)
	}
	if err := upload("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "1"); calmlens.CodeOf(err) != calmlens.CodeUploadUnsupportedType {
		t.Fatalf("a .docx file: %v", err)
	}
	for contentType, limit := range map[string]string{"application/pdf": "5", "image/png": "3"} {
		var failure *calmlens.Error
		if err := upload(contentType, "123456"); !errors.As(err, &failure) || failure.Code != calmlens.CodeUploadTooLarge ||
			fmt.Sprint(failure.Details["limitBytes"]) != limit {
			t.Errorf("%s over its limit of %s: %v", contentType, limit, err)
		}
	}
}

func TestMockAcceptFiltersByFileType(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	for name, contentType := range map[string]string{
		"scan photo": "image/png", "scan report": "application/pdf", "scan letter": "application/msword", "scan note": "text/plain",
	} {
		if _, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: name, Content: &calmlens.Content{Type: contentType, Bytes: []byte("x")}}); err != nil {
			t.Fatal(err)
		}
	}
	for accept, want := range map[string][]string{
		"image, .PDF":         {"scan photo", "scan report"},
		"multimedia-document": {"scan letter", "scan report"},
		"text/*":              {"scan note"},
		"":                    {"scan letter", "scan note", "scan photo", "scan report"},
	} {
		page, err := c.Assets.List(ctx, calmlens.ListAssetsOptions{Accept: accept})
		if err != nil {
			t.Fatal(err)
		}
		found, err := c.Assets.Search(ctx, calmlens.SearchAssetsOptions{Query: "scan", Accept: accept})
		if err != nil {
			t.Fatal(err)
		}
		listed, searched := []string{}, []string{}
		for _, asset := range page.Items {
			listed = append(listed, asset.Name)
		}
		for _, item := range found.Items {
			searched = append(searched, item.Asset.Name)
		}
		slices.Sort(listed)
		slices.Sort(searched)
		if !reflect.DeepEqual(listed, want) || !reflect.DeepEqual(searched, want) {
			t.Errorf("accept %q lists %v and finds %v, want %v", accept, listed, searched, want)
		}
	}
}

func TestMockMetadataFieldsCRUDDefaultsAndAssetValidation(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	strField, err := c.MetadataFields.Create(ctx, calmlens.CreateMetadataFieldOptions{
		ID:          "authorName",
		Title:       "Author",
		Description: "Display name",
		Type:        calmlens.MetadataFieldTypeString,
	})
	if err != nil {
		t.Fatal(err)
	}
	if strField.LastResponse.StatusCode != http.StatusCreated ||
		strField.Icon != calmlens.MetadataFieldIconTag || strField.Color != "#64748b" {
		t.Fatalf("created field defaults: %+v", strField)
	}

	if _, err = c.MetadataFields.Create(ctx, calmlens.CreateMetadataFieldOptions{
		ID: "authorName", Title: "Dup", Type: calmlens.MetadataFieldTypeString,
	}); calmlens.CodeOf(err) != calmlens.CodeMetadataFieldAlreadyExists {
		t.Fatalf("duplicate field: %v", err)
	}

	fetched, err := c.MetadataFields.Retrieve(ctx, calmlens.MetadataFieldIDOptions{FieldID: "authorName"})
	if err != nil || fetched.Description != "Display name" {
		t.Fatalf("retrieve field: %+v %v", fetched, err)
	}

	updated, err := c.MetadataFields.Update(ctx, calmlens.UpdateMetadataFieldOptions{
		FieldID:     "authorName",
		Revision:    2,
		Title:       calmlens.Ptr("Account name"),
		Description: calmlens.Null[string](),
		Icon:        calmlens.MetadataFieldIconUser,
		Color:       calmlens.Ptr("#2563eb"),
	})
	if err != nil || updated.Title != "Account name" || updated.Description != "" || updated.Icon != calmlens.MetadataFieldIconUser || updated.Color != "#2563eb" {
		t.Fatalf("updated field: %+v %v", updated, err)
	}

	ensured, err := c.MetadataFields.Ensure(ctx, calmlens.EnsureMetadataFieldsOptions{
		Fields: []calmlens.MetadataField{
			{ID: "views", Title: "Views", Type: calmlens.MetadataFieldTypeNumber},
			{ID: "featured", Title: "Featured", Type: calmlens.MetadataFieldTypeBoolean},
			{ID: "publishedAt", Title: "Published", Type: calmlens.MetadataFieldTypeDate},
			{ID: "sourceUrl", Title: "Source", Type: calmlens.MetadataFieldTypeURL},
		},
	})
	if err != nil || len(ensured.Fields) != 5 || ensured.Fields[1].Icon != calmlens.MetadataFieldIconTag || ensured.Fields[1].Color != "#64748b" {
		t.Fatalf("ensured fields: %+v %v", ensured, err)
	}

	asset, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{
		Name:    "doc",
		Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("hello")},
		Metadata: map[string]any{
			"authorName":  "Ada",
			"views":       42,
			"featured":    true,
			"publishedAt": "2026-05-01T12:00:00Z",
			"sourceUrl":   "https://example.com/post",
		},
	})
	if err != nil || asset.Metadata["authorName"] != "Ada" || asset.Metadata["featured"] != true {
		t.Fatalf("valid metadata create: %+v %v", asset, err)
	}

	for _, bad := range []map[string]any{
		{"authorName": 123},
		{"views": "not-a-number"},
		{"featured": "yes"},
		{"publishedAt": "not-a-date"},
		{"sourceUrl": "ftp://example.com"},
	} {
		if _, err = c.Assets.Create(ctx, calmlens.SubmitAssetOptions{
			Name:     "bad",
			Content:  &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("bad")},
			Metadata: bad,
		}); calmlens.CodeOf(err) != calmlens.CodeValidationInvalidRequest {
			t.Fatalf("expected metadata validation error for %v, got %v", bad, err)
		}
		if _, err = c.Assets.Update(ctx, calmlens.UpdateAssetOptions{
			AssetID:  asset.ID,
			Metadata: calmlens.Set(bad),
		}); calmlens.CodeOf(err) != calmlens.CodeValidationInvalidRequest {
			t.Fatalf("expected update metadata validation error for %v, got %v", bad, err)
		}
	}

	if _, err = c.Assets.Batch(ctx, calmlens.BatchAssetsOptions{
		AssetIDs:  []string{asset.ID},
		Operation: calmlens.AssetBatchOperationUpdateMetadata,
		Metadata:  map[string]any{"views": "oops"},
	}); calmlens.CodeOf(err) != calmlens.CodeValidationInvalidRequest {
		t.Fatalf("expected batch metadata validation error, got %v", err)
	}

	if _, err = c.Assets.Batch(ctx, calmlens.BatchAssetsOptions{
		AssetIDs:  []string{asset.ID},
		Operation: calmlens.AssetBatchOperationUpdateMetadata,
		Metadata:  map[string]any{"views": 99, "featured": nil},
	}); err != nil {
		t.Fatal(err)
	}
	afterBatch, err := c.Assets.Retrieve(ctx, calmlens.RetrieveAssetOptions{AssetID: asset.ID})
	if err != nil {
		t.Fatal(err)
	}
	if _, exists := afterBatch.Metadata["featured"]; exists || fmt.Sprint(afterBatch.Metadata["views"]) != "99" || afterBatch.Metadata["authorName"] != "Ada" {
		t.Fatalf("after batch metadata: %+v", afterBatch.Metadata)
	}

	cleared, err := c.Assets.Update(ctx, calmlens.UpdateAssetOptions{
		AssetID:  asset.ID,
		Metadata: calmlens.Null[map[string]any](),
	})
	if err != nil || len(cleared.Metadata) != 0 {
		t.Fatalf("cleared metadata: %+v %v", cleared, err)
	}
}

func TestMockLegacyMetadataArrayValidationAndNormalization(t *testing.T) {
	m, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if _, err := m.MetadataFields.Create(ctx, calmlens.CreateMetadataFieldOptions{
		ID: "views", Title: "Views", Type: calmlens.MetadataFieldTypeNumber,
	}); err != nil {
		t.Fatal(err)
	}

	send := func(method, path, query string, header http.Header, body string) (int, map[string]any) {
		t.Helper()
		req, err := http.NewRequest(method, "https://api.calmlens.com/v1"+path+"?"+query, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header = header.Clone()
		req.Header.Set("X-Api-Key", m.options.APIKey)
		res, err := transport{m}.RoundTrip(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var decoded map[string]any
		if err := json.NewDecoder(res.Body).Decode(&decoded); err != nil {
			t.Fatal(err)
		}
		return res.StatusCode, decoded
	}

	jsonHeader := http.Header{"Content-Type": {"application/json"}}
	uploadHeader := http.Header{"X-Calmlens-Upload": {"content"}, "Content-Type": {"multipart/form-data; boundary=b"}}
	form := func(options string) string {
		return "--b\r\nContent-Disposition: form-data; name=\"options\"\r\nContent-Type: application/json\r\n\r\n" + options + "\r\n--b\r\nContent-Disposition: form-data; name=\"file\"\r\nContent-Type: text/plain\r\n\r\nhello\r\n--b--\r\n"
	}
	assetsPath := "/projects/project-1/assets"

	// Declared field validation runs after normalizing [{ id, value }].
	status, badBody := send("POST", assetsPath, "wait=true", jsonHeader, `{"name":"bad","url":"https://example.com","metadata":[{"id":"views","value":"nope"}]}`)
	if status != http.StatusBadRequest || badBody["code"] != string(calmlens.CodeValidationInvalidRequest) {
		t.Fatalf("expected declared field error on legacy array, got %d %+v", status, badBody)
	}

	// Over 100 items and over 16384 bytes fail with validation/too-big.
	tooMany := make([]map[string]any, 101)
	for i := range tooMany {
		tooMany[i] = map[string]any{"id": fmt.Sprintf("k%d", i), "value": i}
	}
	tooManyBytes, _ := json.Marshal(map[string]any{"name": "many", "url": "https://example.com", "metadata": tooMany})
	status, tooManyBody := send("POST", assetsPath, "wait=true", jsonHeader, string(tooManyBytes))
	if status != http.StatusBadRequest || !reflect.DeepEqual(withoutIssueMessages(asJSON(tooManyBody["details"])), issue("validation/too-big", "metadata")) {
		t.Fatalf("expected too-big for >100 items, got %d %+v", status, tooManyBody)
	}
	tooLargeBytes, _ := json.Marshal(map[string]any{"name": "big", "url": "https://example.com", "metadata": []map[string]any{{"id": "big", "value": strings.Repeat("x", 16385)}}})
	status, tooLargeBody := send("POST", assetsPath, "wait=true", jsonHeader, string(tooLargeBytes))
	if status != http.StatusBadRequest || !reflect.DeepEqual(withoutIssueMessages(asJSON(tooLargeBody["details"])), issue("validation/too-big", "metadata")) {
		t.Fatalf("expected too-big for >16384 bytes, got %d %+v", status, tooLargeBody)
	}

	// JSON create normalizes legacy array and omits null values.
	status, created := send("POST", assetsPath, "wait=true", jsonHeader, `{"name":"one","url":"https://example.com","metadata":[{"id":"views","value":12},{"id":"ignored","value":null}]}`)
	if status != http.StatusOK || !reflect.DeepEqual(created["metadata"], map[string]any{"views": float64(12)}) {
		t.Fatalf("legacy create metadata: %d %+v", status, created)
	}
	assetID := created["id"].(string)

	// Raw/multipart upload normalizes legacy array too.
	status, uploaded := send("POST", assetsPath, "contentType=text%2Fplain", uploadHeader, form(`{"name":"raw","metadata":[{"id":"views","value":7},{"id":"drop","value":null}]}`))
	if status != http.StatusOK || !reflect.DeepEqual(uploaded["metadata"], map[string]any{"views": float64(7)}) {
		t.Fatalf("legacy raw upload metadata: %d %+v", status, uploaded)
	}

	// Update with legacy array replaces metadata and omits null values.
	status, updated := send("PATCH", "/assets/"+assetID, "", jsonHeader, `{"metadata":[{"id":"views","value":20},{"id":"author","value":"Ada"},{"id":"gone","value":null}]}`)
	if status != http.StatusOK || !reflect.DeepEqual(updated["metadata"], map[string]any{"views": float64(20), "author": "Ada"}) {
		t.Fatalf("legacy update metadata: %d %+v", status, updated)
	}

	// Batch update-metadata with legacy array merges and deletes keys with value: null.
	batchPayload, _ := json.Marshal(map[string]any{
		"assetIds":  []string{assetID},
		"operation": "update-metadata",
		"metadata": []map[string]any{
			{"id": "views", "value": 99},
			{"id": "author", "value": nil},
		},
	})
	status, batchResp := send("POST", assetsPath+"/batch", "", jsonHeader, string(batchPayload))
	if status != http.StatusAccepted || batchResp["assetCount"] != float64(1) {
		t.Fatalf("legacy batch update-metadata: %d %+v", status, batchResp)
	}
	retrieved, err := m.Assets.Retrieve(ctx, calmlens.RetrieveAssetOptions{AssetID: assetID})
	if err != nil {
		t.Fatal(err)
	}
	if _, exists := retrieved.Metadata["author"]; exists || len(retrieved.Metadata) != 1 || fmt.Sprint(retrieved.Metadata["views"]) != "99" {
		t.Fatalf("after legacy batch update-metadata: %#v", retrieved.Metadata)
	}
}

func TestMockAssetAltTextAndBatchSetVisibility(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	textAsset, err := c.Text.Classify(ctx, calmlens.ClassifyTextOptions{
		Text:    "Hello world",
		AltText: calmlens.Ptr("  Greeting text  "),
	})
	if err != nil || textAsset.AltText == nil || *textAsset.AltText != "Greeting text" {
		t.Fatalf("text classify altText: %+v %v", textAsset, err)
	}

	imgAsset, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{
		Name:    "photo.png",
		AltText: calmlens.Ptr("Sunset"),
		Content: &calmlens.Content{Type: "image/png", Bytes: []byte("png")},
	})
	if err != nil || imgAsset.AltText == nil || *imgAsset.AltText != "Sunset" || imgAsset.Visibility != calmlens.VisibilityPrivate {
		t.Fatalf("multipart create altText: %+v %v", imgAsset, err)
	}

	batch, err := c.Assets.Batch(ctx, calmlens.BatchAssetsOptions{
		AssetIDs:   []string{textAsset.ID, imgAsset.ID},
		Operation:  calmlens.AssetBatchOperationSetVisibility,
		Visibility: calmlens.VisibilityPublic,
	})
	if err != nil || batch.AssetCount != 2 {
		t.Fatalf("batch set-visibility: %+v %v", batch, err)
	}

	reloaded, err := c.Assets.Retrieve(ctx, calmlens.RetrieveAssetOptions{AssetID: imgAsset.ID})
	if err != nil || reloaded.Visibility != calmlens.VisibilityPublic {
		t.Fatalf("visibility after batch: %+v %v", reloaded, err)
	}

	if _, err = c.Assets.Batch(ctx, calmlens.BatchAssetsOptions{
		AssetIDs:   []string{imgAsset.ID},
		Operation:  calmlens.AssetBatchOperationSetVisibility,
		Visibility: calmlens.VisibilityPublic,
		Tags:       []string{"extra"},
	}); calmlens.CodeOf(err) != calmlens.CodeValidationInvalidRequest {
		t.Fatalf("expected extra argument refusal, got %v", err)
	}
}

func TestMockTimelineRouteSearchCursorAndSignalsLimit(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	var assets []*calmlens.Asset
	for _, name := range []string{"alpha-1", "alpha-2", "alpha-3"} {
		a, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{
			Name:     name,
			AuthorID: calmlens.Ptr("author-signals-1"),
			Content:  &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("alpha item")},
		})
		if err != nil {
			t.Fatal(err)
		}
		assets = append(assets, a)
	}

	timeline, err := c.Assets.ListTimeline(ctx, calmlens.ListAssetTimelineOptions{AssetID: assets[0].ID})
	if err != nil || len(timeline.Items) != 0 {
		t.Fatalf("timeline: %+v %v", timeline, err)
	}
	lastReq := c.Requests()[len(c.Requests())-1]
	if lastReq.Path != "/assets/"+assets[0].ID+"/timeline" {
		t.Fatalf("timeline path %q, want /assets/%s/timeline", lastReq.Path, assets[0].ID)
	}

	signals, err := c.Authors.ListSignals(ctx, calmlens.ListAuthorSignalsOptions{AuthorID: "author-signals-1", PageSize: 25})
	if err != nil || len(signals.Items) != 0 {
		t.Fatalf("signals: %+v %v", signals, err)
	}
	if _, err = c.Authors.ListSignals(ctx, calmlens.ListAuthorSignalsOptions{AuthorID: "author-signals-1", PageSize: 101}); calmlens.CodeOf(err) != calmlens.CodeValidationInvalidRequest {
		t.Fatalf("expected pageSize>100 validation error, got %v", err)
	}

	page1, err := c.Assets.Search(ctx, calmlens.SearchAssetsOptions{Query: "alpha", PageSize: 2, Mode: calmlens.SearchModeKeyword})
	if err != nil || len(page1.Items) != 2 || !page1.HasMore || page1.NextCursor == nil {
		t.Fatalf("search page1: %+v %v", page1, err)
	}
	page2, err := c.Assets.Search(ctx, calmlens.SearchAssetsOptions{Query: "alpha", PageSize: 2, Mode: calmlens.SearchModeKeyword, Cursor: *page1.NextCursor})
	if err != nil || len(page2.Items) != 1 || page2.HasMore || page2.NextCursor != nil {
		t.Fatalf("search page2: %+v %v", page2, err)
	}
	if page1.Items[0].Asset.ID == page2.Items[0].Asset.ID || page1.Items[1].Asset.ID == page2.Items[0].Asset.ID {
		t.Fatalf("duplicate asset across search pages")
	}
	if _, err = c.Assets.Search(ctx, calmlens.SearchAssetsOptions{Query: "alpha", PageSize: 2, Mode: calmlens.SearchModeHybrid, Cursor: *page1.NextCursor}); calmlens.CodeOf(err) != calmlens.CodeCursorInvalid {
		t.Fatalf("mismatched search cursor: %v", err)
	}
}

func TestMockSearchFiltersByDecision(t *testing.T) {
	ctx := context.Background()
	c, err := NewServerClient(Options{Moderate: func(input ModerationInput) *Decision {
		if strings.Contains(input.Asset.Name, "pending") {
			return NewDecision(OutcomePending)
		}
		if strings.Contains(input.Asset.Name, "blocked") {
			return NewDecision(OutcomeBlocked)
		}
		return NewDecision(OutcomeAllowed)
	}})
	if err != nil {
		t.Fatal(err)
	}

	pending1, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "signal-pending-1", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("signal")}})
	if err != nil {
		t.Fatal(err)
	}
	pending2, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "signal-pending-2", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("signal")}})
	if err != nil {
		t.Fatal(err)
	}
	allowed, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: "signal-allowed", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("signal")}})
	if err != nil {
		t.Fatal(err)
	}
	blocked, err := c.Assets.Classify(ctx, calmlens.SubmitAssetOptions{Name: "signal-blocked", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("signal")}})
	if err != nil {
		t.Fatal(err)
	}

	gotAllowed, err := c.Assets.Search(ctx, calmlens.SearchAssetsOptions{Query: "signal", Decision: calmlens.ModerationStatusAllowed})
	if err != nil || len(gotAllowed.Items) != 1 || gotAllowed.Items[0].Asset.ID != allowed.ID {
		t.Fatalf("allowed search: %+v %v", gotAllowed, err)
	}
	gotBlocked, err := c.Assets.Search(ctx, calmlens.SearchAssetsOptions{Query: "signal", Decision: calmlens.ModerationStatusBlocked})
	if err != nil || len(gotBlocked.Items) != 1 || gotBlocked.Items[0].Asset.ID != blocked.ID {
		t.Fatalf("blocked search: %+v %v", gotBlocked, err)
	}
	page1, err := c.Assets.Search(ctx, calmlens.SearchAssetsOptions{Query: "signal", Decision: calmlens.ModerationStatusPending, PageSize: 1})
	if err != nil || len(page1.Items) != 1 || !page1.HasMore || page1.NextCursor == nil {
		t.Fatalf("pending search page1: %+v %v", page1, err)
	}
	page2, err := c.Assets.Search(ctx, calmlens.SearchAssetsOptions{Query: "signal", Decision: calmlens.ModerationStatusPending, PageSize: 1, Cursor: *page1.NextCursor})
	if err != nil || len(page2.Items) != 1 || page2.HasMore || page2.NextCursor != nil {
		t.Fatalf("pending search page2: %+v %v", page2, err)
	}
	gotIDs := []string{page1.Items[0].Asset.ID, page2.Items[0].Asset.ID}
	if !((gotIDs[0] == pending1.ID && gotIDs[1] == pending2.ID) || (gotIDs[0] == pending2.ID && gotIDs[1] == pending1.ID)) {
		t.Fatalf("pending IDs = %v, want %s and %s", gotIDs, pending1.ID, pending2.ID)
	}
	if _, err = c.Assets.Search(ctx, calmlens.SearchAssetsOptions{Query: "signal", Decision: calmlens.ModerationStatusAllowed, PageSize: 1, Cursor: *page1.NextCursor}); calmlens.CodeOf(err) != calmlens.CodeCursorInvalid {
		t.Fatalf("expected cursor/invalid when decision changes, got %v", err)
	}
	if _, err = c.Assets.Search(ctx, calmlens.SearchAssetsOptions{Query: "signal", Decision: calmlens.ModerationStatus("invalid")}); calmlens.CodeOf(err) != calmlens.CodeValidationInvalidRequest {
		t.Fatalf("expected validation/invalid-request for bad decision, got %v", err)
	}
}

func TestMockBundleAggregatesChildDecisionsInPrecedenceOrder(t *testing.T) {
	ctx := context.Background()
	cases := []struct {
		name     string
		outcomes []string
		want     calmlens.ModerationDecision
		wantFlag string
	}{
		{"purged beats blocked", []string{OutcomeBlocked, OutcomePurged, OutcomeAllowed}, calmlens.ModerationDecisionPurged, "violence"},
		{"blocked beats age-restricted", []string{OutcomeAgeRestricted, OutcomeBlocked, OutcomeLimited}, calmlens.ModerationDecisionBlocked, "hate"},
		{"age-restricted beats limited", []string{OutcomeLimited, OutcomeAgeRestricted, OutcomeAllowed}, calmlens.ModerationDecisionAgeRestricted, "sexual"},
		{"limited beats allowed", []string{OutcomeAllowed, OutcomeLimited}, calmlens.ModerationDecisionLimited, "harassment"},
		{"all allowed", []string{OutcomeAllowed, OutcomeAllowed}, calmlens.ModerationDecisionAllowed, ""},
	}
	flagFor := map[string]string{
		OutcomePurged:        "violence",
		OutcomeBlocked:       "hate",
		OutcomeAgeRestricted: "sexual",
		OutcomeLimited:       "harassment",
	}
	for _, tc := range cases {
		t.Run(tc.name+"/complete_processing_option", func(t *testing.T) {
			c, err := NewServerClient(Options{
				CompleteProcessing: true,
				Moderate: func(in ModerationInput) *Decision {
					if in.Asset.Type == calmlens.AssetTypeBundle {
						return NewDecision(OutcomeAllowed)
					}
					for i, outcome := range tc.outcomes {
						if in.Asset.Name == fmt.Sprintf("item-%d.txt", i) {
							d := NewDecision(outcome)
							if cat, ok := flagFor[outcome]; ok {
								d.Flag(cat, 0.9, nil)
							}
							return d
						}
					}
					return NewDecision(OutcomeAllowed)
				},
			})
			if err != nil {
				t.Fatal(err)
			}
			subs := make([]calmlens.BundleSubAsset, len(tc.outcomes))
			for i := range tc.outcomes {
				subs[i] = calmlens.BundleSubAsset{
					Name:    fmt.Sprintf("item-%d.txt", i),
					Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("body")},
				}
			}
			bundle, err := c.Assets.CreateBundle(ctx, calmlens.CreateBundleOptions{Name: "Post", SubAssets: subs})
			if err != nil {
				t.Fatal(err)
			}
			settled, err := c.Assets.Retrieve(ctx, calmlens.RetrieveAssetOptions{AssetID: bundle.ID})
			if err != nil {
				t.Fatal(err)
			}
			if settled.Classification.Status != calmlens.ClassificationStatusCompleted {
				t.Fatalf("classification status = %s, want completed", settled.Classification.Status)
			}
			if settled.Classification.Moderation.Decision == nil || *settled.Classification.Moderation.Decision != tc.want {
				t.Fatalf("bundle decision = %v, want %s", settled.Classification.Moderation.Decision, tc.want)
			}
			if tc.wantFlag != "" && !slices.Contains(settled.Classification.Moderation.FlaggedCategories, calmlens.Category(tc.wantFlag)) {
				t.Fatalf("flagged categories = %v, want %s", settled.Classification.Moderation.FlaggedCategories, tc.wantFlag)
			}
		})
	}

	// CompleteProcessing(bundleID, nil) also completes processing children and aggregates their decisions.
	c, err := NewServerClient(Options{
		Moderate: func(in ModerationInput) *Decision {
			if in.Queued && in.Trigger != TriggerComplete {
				return NewDecision(OutcomePending)
			}
			if in.Asset.Name == "bad.txt" {
				return NewDecision(OutcomeBlocked).Flag("violence", 0.95, nil)
			}
			return NewDecision(OutcomeAllowed)
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	bundle, err := c.Assets.CreateBundle(ctx, calmlens.CreateBundleOptions{
		Name: "Post",
		SubAssets: []calmlens.BundleSubAsset{
			{Name: "good.txt", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("ok")}},
			{Name: "bad.txt", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("bad")}},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	settled, err := c.CompleteProcessing(bundle.ID, nil)
	if err != nil {
		t.Fatal(err)
	}
	if settled.Classification.Moderation.Decision == nil || *settled.Classification.Moderation.Decision != calmlens.ModerationDecisionBlocked {
		t.Fatalf("CompleteProcessing bundle decision = %v, want blocked", settled.Classification.Moderation.Decision)
	}
	if !slices.Contains(settled.Classification.Moderation.FlaggedCategories, calmlens.CategoryViolence) {
		t.Fatalf("CompleteProcessing flagged = %v, want violence", settled.Classification.Moderation.FlaggedCategories)
	}
}

func TestMockBundlePropagatesPendingReview(t *testing.T) {
	ctx := context.Background()
	t.Run("uncertain beats sampled and orders categories canonically", func(t *testing.T) {
		c, err := NewServerClient(Options{
			CompleteProcessing: true,
			Moderate: func(in ModerationInput) *Decision {
				switch in.Asset.Name {
				case "sampled.txt":
					return NewDecision(OutcomeAllowed).PendingReview(PendingReviewSampled)
				case "spam.txt":
					return NewDecision(OutcomeLimited).Flag("spam", 0.7, nil).PendingReview(PendingReviewUncertain, "spam")
				case "hate-sexual.txt":
					return NewDecision(OutcomeLimited).Flag("hate", 0.7, nil).PendingReview(PendingReviewUncertain, "hate", "sexual")
				default:
					return NewDecision(OutcomeAllowed)
				}
			},
		})
		if err != nil {
			t.Fatal(err)
		}
		bundle, err := c.Assets.CreateBundle(ctx, calmlens.CreateBundleOptions{
			Name: "Post",
			SubAssets: []calmlens.BundleSubAsset{
				{Name: "sampled.txt", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("a")}},
				{Name: "spam.txt", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("b")}},
				{Name: "hate-sexual.txt", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("c")}},
			},
		})
		if err != nil {
			t.Fatal(err)
		}
		settled, err := c.Assets.Retrieve(ctx, calmlens.RetrieveAssetOptions{AssetID: bundle.ID})
		if err != nil {
			t.Fatal(err)
		}
		review := settled.Classification.Moderation.PendingReview
		if review == nil || review.Reason != calmlens.PendingReviewReasonUncertain {
			t.Fatalf("pendingReview = %+v, want uncertain", review)
		}
		wantCats := []calmlens.Category{calmlens.CategorySexual, calmlens.CategoryHate, calmlens.CategorySpam}
		if !slices.Equal(review.UncertainCategories, wantCats) {
			t.Fatalf("uncertainCategories = %v, want %v", review.UncertainCategories, wantCats)
		}
	})

	t.Run("sampled propagates when no child is uncertain", func(t *testing.T) {
		c, err := NewServerClient(Options{
			Moderate: func(in ModerationInput) *Decision {
				if in.Queued && in.Trigger != TriggerComplete {
					return NewDecision(OutcomePending)
				}
				if in.Asset.Name == "sampled.txt" {
					return NewDecision(OutcomeAllowed).PendingReview(PendingReviewSampled)
				}
				return NewDecision(OutcomeAllowed)
			},
		})
		if err != nil {
			t.Fatal(err)
		}
		bundle, err := c.Assets.CreateBundle(ctx, calmlens.CreateBundleOptions{
			Name: "Post",
			SubAssets: []calmlens.BundleSubAsset{
				{Name: "ok.txt", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("a")}},
				{Name: "sampled.txt", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("b")}},
			},
		})
		if err != nil {
			t.Fatal(err)
		}
		settled, err := c.CompleteProcessing(bundle.ID, nil)
		if err != nil {
			t.Fatal(err)
		}
		review := settled.Classification.Moderation.PendingReview
		if review == nil || review.Reason != calmlens.PendingReviewReasonSampled || len(review.UncertainCategories) != 0 {
			t.Fatalf("pendingReview = %+v, want sampled with no uncertainCategories", review)
		}
	})
}

func TestMockRejectsInvalidOrPrivateRemoteURLs(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	rejected := []struct {
		name string
		url  string
	}{
		{"ftp scheme", "ftp://example.com/file.png"},
		{"file scheme", "file:///etc/passwd"},
		{"javascript scheme", "javascript:alert(1)"},
		{"embedded credentials", "https://user:pass@example.com/file.png"},
		{"embedded username", "https://user@example.com/file.png"},
		{"localhost", "http://localhost/file.png"},
		{"subdomain localhost", "http://app.localhost/file.png"},
		{"ipv4 loopback", "http://127.0.0.1/file.png"},
		{"ipv4 loopback range", "http://127.1.2.3:8080/file.png"},
		{"ipv6 loopback", "http://[::1]/file.png"},
		{"ipv4-mapped ipv6 loopback", "http://[::ffff:127.0.0.1]/file.png"},
		{"ipv4 link-local", "http://169.254.169.254/latest/meta-data"},
		{"ipv6 link-local", "http://[fe80::1]/file.png"},
		{"rfc1918 10/8", "http://10.0.0.1/file.png"},
		{"rfc1918 172.16/12", "http://172.16.0.1/file.png"},
		{"rfc1918 192.168/16", "http://192.168.1.1/file.png"},
		{"ipv6 ula fc00", "http://[fc00::1]/file.png"},
		{"ipv6 ula fd00", "http://[fd12:3456::1]/file.png"},
	}
	for _, tc := range rejected {
		t.Run(tc.name, func(t *testing.T) {
			_, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "remote", URL: tc.url})
			var apiErr *calmlens.Error
			if !errors.As(err, &apiErr) || apiErr.Status != http.StatusBadRequest || apiErr.Code != calmlens.CodeRemoteURLInvalid {
				t.Fatalf("%s (%s): got %v, want 400 %s", tc.name, tc.url, err, calmlens.CodeRemoteURLInvalid)
			}
		})
	}
	for _, okURL := range []string{"https://example.com/photo.png", "http://1.1.1.1/photo.png"} {
		if _, err := c.Assets.Create(ctx, calmlens.SubmitAssetOptions{Name: "ok", URL: okURL}); err != nil {
			t.Fatalf("public URL %s rejected: %v", okURL, err)
		}
	}
}

func TestCDNNormalizesLeadingAtInLens(t *testing.T) {
	now := int64(1700000000000)
	c, err := NewServerClient(Options{Now: func() int64 { return now }})
	if err != nil {
		t.Fatal(err)
	}
	bareURL, err := c.CDN.GetAssetURL(calmlens.CDNAssetURLOptions{AssetID: "ast_1", Lens: "thumb"})
	if err != nil {
		t.Fatal(err)
	}
	atURL, err := c.CDN.GetAssetURL(calmlens.CDNAssetURLOptions{AssetID: "ast_1", Lens: "@thumb"})
	if err != nil {
		t.Fatal(err)
	}
	if atURL != bareURL || !strings.HasSuffix(atURL, "/rendered/@thumb") {
		t.Fatalf("GetAssetURL lens mismatch: bare=%q at=%q", bareURL, atURL)
	}
	bareSigned, err := c.CDN.SignAssetURL(calmlens.SignAssetURLOptions{AssetID: "ast_1", Lens: "thumb", ExpiresIn: 60})
	if err != nil {
		t.Fatal(err)
	}
	atSigned, err := c.CDN.SignAssetURL(calmlens.SignAssetURLOptions{AssetID: "ast_1", Lens: "@thumb", ExpiresIn: 60})
	if err != nil {
		t.Fatal(err)
	}
	if atSigned.URL != bareSigned.URL {
		t.Fatalf("SignAssetURL lens mismatch: bare=%q at=%q", bareSigned.URL, atSigned.URL)
	}
	if _, err := c.CDN.GetAssetURL(calmlens.CDNAssetURLOptions{AssetID: "ast_1", Lens: "@"}); calmlens.CodeOf(err) != calmlens.CodeSDKInvalidArgument {
		t.Fatalf("GetAssetURL('@') code = %q, want %q", calmlens.CodeOf(err), calmlens.CodeSDKInvalidArgument)
	}
	if _, err := c.CDN.SignAssetURL(calmlens.SignAssetURLOptions{AssetID: "ast_1", Lens: "@"}); calmlens.CodeOf(err) != calmlens.CodeSDKInvalidArgument {
		t.Fatalf("SignAssetURL('@') code = %q, want %q", calmlens.CodeOf(err), calmlens.CodeSDKInvalidArgument)
	}
}

func TestThreadsListKeysAndImportThreadStatus(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	_, err = c.Discussions.Import(ctx, calmlens.ImportDiscussionsOptions{
		Posts: []calmlens.DiscussionImportLine{
			{
				ID:        "p1",
				Thread:    calmlens.DiscussionImportThread{Key: "alpha", Status: calmlens.DiscussionThreadStatusClosed},
				Author:    calmlens.DiscussionImportAuthor{ID: "u1", Name: "A"},
				Body:      "first",
				CreatedAt: 1700000000000,
			},
			{
				ID:        "p2",
				Thread:    calmlens.DiscussionImportThread{Key: "beta"},
				Author:    calmlens.DiscussionImportAuthor{ID: "u1", Name: "A"},
				Body:      "second",
				CreatedAt: 1700000001000,
			},
			{
				ID:        "p3",
				Thread:    calmlens.DiscussionImportThread{Key: "gamma", Status: calmlens.DiscussionThreadStatusOpen},
				Author:    calmlens.DiscussionImportAuthor{ID: "u1", Name: "A"},
				Body:      "third",
				CreatedAt: 1700000002000,
			},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	page, err := c.Threads.List(ctx, calmlens.ListThreadsOptions{Keys: []string{"alpha", "gamma"}})
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]calmlens.DiscussionThreadStatus{}
	for _, thread := range page.Items {
		got[thread.Key] = thread.Status
	}
	if len(got) != 2 || got["alpha"] != calmlens.DiscussionThreadStatusClosed || got["gamma"] != calmlens.DiscussionThreadStatusOpen {
		t.Fatalf("threads.List(Keys) = %+v", got)
	}
	reqs := c.Requests()
	last := reqs[len(reqs)-1]
	if last.Query.Get("keys") != "alpha,gamma" {
		t.Fatalf("keys wire query = %q, want alpha,gamma", last.Query.Get("keys"))
	}
	if calmlens.EventResourceKindPost != "post" || calmlens.EventResourceKindThread != "thread" {
		t.Fatalf("unexpected EventResourceKind constants: %q, %q", calmlens.EventResourceKindPost, calmlens.EventResourceKindThread)
	}
}

func TestThreadsCreateRefusalsAndListScope(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	create := func(key string) *calmlens.DiscussionThread {
		t.Helper()
		thread, err := c.Threads.Create(ctx, calmlens.CreateThreadOptions{Key: key, Visibility: calmlens.DiscussionThreadVisibilityPrivate, Members: []string{"ada", "ben"}})
		if err != nil {
			t.Fatal(err)
		}
		return thread
	}
	chat := create("chat-1")
	create("chat-2")
	var refused *calmlens.Error
	if _, err = c.Threads.Create(ctx, calmlens.CreateThreadOptions{Key: "chat-1"}); !errors.As(err, &refused) || refused.Code != calmlens.CodeThreadAlreadyExists || refused.Details["threadId"] != chat.ID {
		t.Fatalf("creating a taken key: %v, want %q naming %s", err, calmlens.CodeThreadAlreadyExists, chat.ID)
	}
	// A public thread refuses members whatever revision the update names.
	article, err := c.Threads.Create(ctx, calmlens.CreateThreadOptions{Key: "article-1"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = c.Threads.Update(ctx, calmlens.UpdateThreadOptions{ThreadID: article.ID, Members: []string{"ada"}, Revision: calmlens.Ptr(9)}); calmlens.CodeOf(err) != calmlens.CodeThreadNotPrivate {
		t.Fatalf("members of a public thread: %v, want %q", err, calmlens.CodeThreadNotPrivate)
	}
	// A cursor only continues the list it came from.
	page, err := c.Threads.List(ctx, calmlens.ListThreadsOptions{MemberID: "ada", PageSize: 1})
	if err != nil {
		t.Fatal(err)
	}
	if page.NextCursor == nil {
		t.Fatal("the first of two private threads has no next page")
	}
	if _, err = c.Threads.List(ctx, calmlens.ListThreadsOptions{MemberID: "ada", PageSize: 1, Cursor: *page.NextCursor}); err != nil {
		t.Fatal(err)
	}
	for _, other := range []calmlens.ListThreadsOptions{{MemberID: "ben"}, {MemberID: "ada", Visibility: calmlens.DiscussionThreadVisibilityPrivate}} {
		other.Cursor = *page.NextCursor
		if _, err = c.Threads.List(ctx, other); !errors.As(err, &refused) || refused.Status != 400 {
			t.Fatalf("a cursor from another list: %v, want a 400", err)
		}
	}
}

func TestPlaintextDocumentServesRenderedUTF8WithoutModelRenderedField(t *testing.T) {
	m, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	note, err := m.Assets.Classify(ctx, calmlens.SubmitAssetOptions{
		Name:              "note.md",
		Visibility:        calmlens.VisibilityPrivate,
		ProcessingOptions: &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(true)},
		Content:           &calmlens.Content{Type: "text/markdown; charset=iso-8859-1", PlainText: calmlens.Ptr("Hello, world!")},
	})
	if err != nil {
		t.Fatal(err)
	}
	if note.Type != calmlens.AssetTypePlaintextDocument || note.Content.Rendered != nil {
		t.Fatalf("note = %+v", note)
	}
	signed, err := m.CDN.SignAssetURL(calmlens.SignAssetURLOptions{AssetID: note.ID, Resource: calmlens.ResourceRendered})
	if err != nil {
		t.Fatal(err)
	}
	fetched, err := m.FetchCDN(ctx, signed.URL)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(fetched.Body)
	fetched.Body.Close()
	if fetched.StatusCode != http.StatusOK || fetched.Header.Get("Content-Type") != "text/markdown; charset=utf-8" || string(body) != "Hello, world!" {
		t.Fatalf("rendered: %d %s %q", fetched.StatusCode, fetched.Header.Get("Content-Type"), body)
	}
	publicNote, err := m.Assets.Classify(ctx, calmlens.SubmitAssetOptions{
		Name:              "public.txt",
		Visibility:        calmlens.VisibilityPublic,
		ProcessingOptions: &calmlens.ProcessingOptions{RetainContent: calmlens.Ptr(true)},
		Content:           &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("Public note")},
	})
	if err != nil {
		t.Fatal(err)
	}
	served, err := m.CDN.Serve(ctx, calmlens.CDNServeOptions{CDNAssetURLOptions: calmlens.CDNAssetURLOptions{
		AssetID: publicNote.ID, Resource: calmlens.ResourceRendered,
	}})
	if err != nil {
		t.Fatal(err)
	}
	servedBody, _ := io.ReadAll(served.Body)
	served.Body.Close()
	if served.StatusCode != http.StatusOK || served.Header.Get("Content-Type") != "text/plain; charset=utf-8" || string(servedBody) != "Public note" {
		t.Fatalf("public rendered: %d %s %q", served.StatusCode, served.Header.Get("Content-Type"), servedBody)
	}
	rejected, err := m.CDN.Serve(ctx, calmlens.CDNServeOptions{CDNAssetURLOptions: calmlens.CDNAssetURLOptions{
		AssetID: publicNote.ID, Resource: calmlens.ResourceRendered, Transform: "width=10",
	}})
	if err != nil {
		t.Fatal(err)
	}
	var rejectedErr struct{ Code calmlens.ErrorCode }
	_ = json.NewDecoder(rejected.Body).Decode(&rejectedErr)
	rejected.Body.Close()
	if rejected.StatusCode != http.StatusBadRequest || rejectedErr.Code != calmlens.CodeTransformInvalid {
		t.Fatalf("transform on rendered: %d %s", rejected.StatusCode, rejectedErr.Code)
	}
	preview, err := m.CDN.Serve(ctx, calmlens.CDNServeOptions{CDNAssetURLOptions: calmlens.CDNAssetURLOptions{
		AssetID: publicNote.ID, Resource: calmlens.ResourcePreview,
	}})
	if err != nil {
		t.Fatal(err)
	}
	var previewErr struct{ Code calmlens.ErrorCode }
	_ = json.NewDecoder(preview.Body).Decode(&previewErr)
	preview.Body.Close()
	if preview.StatusCode != http.StatusNotFound || previewErr.Code != calmlens.CodeAssetNoRenderedVersion {
		t.Fatalf("preview: %d %s", preview.StatusCode, previewErr.Code)
	}
}

func TestFilteredVersions(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	opts := calmlens.SubmitAssetOptions{Name: "note", ExternalID: calmlens.Ptr("post"), Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("one")}}
	first, err := c.Assets.Classify(ctx, opts)
	if err != nil || first.Decision() == nil || *first.Decision() != calmlens.ModerationDecisionAllowed {
		t.Fatal(first, err)
	}
	opts.Content.PlainText = calmlens.Ptr("two")
	next, err := c.Assets.CreateVersion(ctx, opts)
	if err != nil || next.ID == first.ID || !next.IsProcessing() {
		t.Fatal(next, err)
	}
	page, err := c.Assets.List(ctx, calmlens.ListAssetsOptions{Filter: calmlens.Ptr(calmlens.AssetFilter.Decision().Eq(calmlens.ModerationDecisionAllowed))})
	if err != nil || len(page.Items) != 1 || page.Items[0].ID != first.ID {
		t.Fatal(page, err)
	}
	_, err = c.Assets.WaitForDelivery(ctx, calmlens.WaitForDecisionOptions{AssetID: first.ID, Timeout: calmlens.Ptr(time.Duration(0))}, calmlens.DeliveryPreview)
	if calmlens.CodeOf(err) != calmlens.CodeSDKTimeout {
		t.Fatal(err)
	}
}
