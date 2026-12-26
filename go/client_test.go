package calmlens

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

type reply struct {
	status int
	result any
	header http.Header
	err    error
}

type harness struct {
	calls  []*http.Request
	bodies [][]byte
	result any
	status int
	header http.Header
	// next replies are used, in order, before falling back to result and status.
	next  []reply
	slept []time.Duration
	// onCall, when set, runs for each request before it is answered.
	onCall func(*http.Request)
	mu     sync.Mutex
}

func setup(t *testing.T) (*ServerClient, *harness) {
	t.Helper()
	h := &harness{result: JSON{"id": "a", "status": "allowed"}, status: 200}
	client, err := NewServerClient(Options{APIKey: "key", ProjectID: "p /?", HTTPClient: &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		h.mu.Lock()
		defer h.mu.Unlock()
		var body []byte
		if r.Body != nil {
			body, _ = io.ReadAll(r.Body)
		}
		h.calls = append(h.calls, r)
		h.bodies = append(h.bodies, body)
		if h.onCall != nil {
			h.onCall(r)
		}
		current := reply{status: h.status, result: h.result, header: h.header}
		if len(h.next) > 0 {
			current, h.next = h.next[0], h.next[1:]
		}
		if current.err != nil {
			return nil, current.err
		}
		data, _ := json.Marshal(current.result)
		if raw, ok := current.result.([]byte); ok {
			data = raw
		}
		header := current.header.Clone()
		if header == nil {
			header = http.Header{}
		}
		return &http.Response{StatusCode: current.status, Body: io.NopCloser(bytes.NewReader(data)), Header: header, Request: r}, nil
	})}})
	if err != nil {
		t.Fatal(err)
	}
	client.sleep = func(_ context.Context, d time.Duration) error {
		h.slept = append(h.slept, d)
		return nil
	}
	return client, h
}
func (h *harness) last() *http.Request { return h.calls[len(h.calls)-1] }
func (h *harness) body() JSON {
	var result JSON
	json.Unmarshal(h.bodies[len(h.bodies)-1], &result)
	return result
}

// form reads request i's upload form: its options, the file part's type and the file's bytes.
func (h *harness) form(t *testing.T, i int) (JSON, string, []byte) {
	t.Helper()
	options, fileType, file := readUploadForm(t, fmt.Sprintf("request %d", i+1), h.bodies[i], h.calls[i].Header.Get("Content-Type"))
	var fields JSON
	if err := json.Unmarshal(options, &fields); err != nil {
		t.Fatal(err)
	}
	return fields, fileType, file
}

// transportQuery fails unless request i's query holds only transport values: an upload's fields
// travel in its body, never in the URL that proxies and servers log.
func (h *harness) transportQuery(t *testing.T, i int) {
	t.Helper()
	for key := range h.calls[i].URL.Query() {
		switch key {
		case "wait", "contentType", "sizeInBytes", "partNumber", "isFinal", "totalSizeInBytes", "sha256", "totalSha256", "parallelParts":
		default:
			t.Fatalf("request %d sent %s in its URL: %s", i+1, key, h.calls[i].URL)
		}
	}
}

func TestTextAndRawUploads(t *testing.T) {
	c, h := setup(t)
	ctx := context.Background()
	_, err := c.Assets.Classify(ctx, SubmitAssetOptions{Name: "text", Content: &Content{Type: "text/plain", PlainText: Ptr("héllo 🌍")}, Metadata: map[string]any{"x": false}, Tags: []string{"a b", "c"}, AltText: Ptr("A greeting"), ProcessingOptions: &ProcessingOptions{RetainContent: Ptr(false)}})
	if err != nil {
		t.Fatal(err)
	}
	// Text goes as JSON with the asset's fields; only wait is in the query.
	want := JSON{"name": "text", "metadata": map[string]any{"x": false}, "tags": []any{"a b", "c"}, "altText": "A greeting", "processingOptions": map[string]any{"retainContent": false}, "content": map[string]any{"plainText": "héllo 🌍", "type": "text/plain"}}
	if !reflect.DeepEqual(h.body(), want) || h.last().Header.Get("X-Api-Key") != "key" || h.last().Header.Get("Content-Type") != "application/json" || h.last().Header.Get("X-CalmLens-Upload") != "" {
		t.Fatalf("text upload %s %v", h.bodies[0], h.last().Header)
	}
	if h.last().URL.RawQuery != "wait=true" {
		t.Fatal(h.last().URL)
	}
	if !strings.Contains(h.last().URL.EscapedPath(), "p%20%2F%3F") {
		t.Fatal(h.last().URL)
	}
	// Bytes in every representation go as an upload form whose file part holds them as they are.
	forms := []Content{{Base64: Ptr("data:text/plain;base64,YWJj")}, {Bytes: []byte("abc")}, {Data: strings.NewReader("abc"), SizeInBytes: Ptr(int64(3))}, {Data: io.MultiReader(strings.NewReader("abc"))}}
	for _, content := range forms {
		content.Type = "text/csv"
		_, err = c.Assets.Create(ctx, SubmitAssetOptions{Name: "x", ExternalID: Ptr("rows"), Content: &content})
		if err != nil {
			t.Fatal(err)
		}
		last := len(h.calls) - 1
		options, fileType, file := h.form(t, last)
		if !reflect.DeepEqual(options, JSON{"name": "x", "externalId": "rows"}) || fileType != "text/csv" || string(file) != "abc" || h.last().Header.Get("X-CalmLens-Upload") != "content" {
			t.Fatalf("form %v %q %q", options, fileType, file)
		}
		h.transportQuery(t, last)
		if q := h.last().URL.Query(); q.Get("contentType") != "text/csv" {
			t.Fatal(h.last().URL)
		}
		// The whole form's length is sent when the file's size is known.
		if content.Data == nil || content.SizeInBytes != nil {
			if h.last().ContentLength != int64(len(h.bodies[last])) {
				t.Fatal("Content-Length", h.last().ContentLength, len(h.bodies[last]))
			}
		}
	}
	_, err = c.Assets.Classify(ctx, SubmitAssetOptions{Name: "project", URL: "https://example.com", Metadata: map[string]any{"a": 1}})
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := h.body()["metadata"].(map[string]any); !ok {
		t.Fatal("JSON metadata must remain an object")
	}
}

// The first part of a multipart upload carries the asset's fields in its body too: plain text
// as JSON, bytes in the form's options part.
// Text without a name is named after its external ID, else "text".
func TestClassifyTextNamesTheAssetAfterItsExternalID(t *testing.T) {
	c, h := setup(t)
	ctx := context.Background()
	for _, tc := range []struct {
		options ClassifyTextOptions
		name    string
	}{
		{ClassifyTextOptions{Text: "hi", ExternalID: Ptr("comment-42")}, "comment-42"},
		{ClassifyTextOptions{Text: "hi"}, "text"},
		{ClassifyTextOptions{Text: "hi", ExternalID: Ptr("")}, "text"},
		{ClassifyTextOptions{Text: "hi", Name: "bio", ExternalID: Ptr("user-7")}, "bio"},
	} {
		if _, err := c.Text.Classify(ctx, tc.options); err != nil {
			t.Fatal(err)
		}
		if got := h.body()["name"]; got != tc.name {
			t.Errorf("name = %v, want %s", got, tc.name)
		}
	}
}

// An error says how to find out whether a write was applied: the Idempotency-Key it was sent
// with (an upload's own, also for a failed part) and, for an upload, its external ID. A read's
// error carries neither.
func TestErrorsCarryTheIdempotencyKeyAndExternalID(t *testing.T) {
	c, h := setup(t)
	ctx := context.Background()
	noRetries := Params{MaxRetries: Ptr(0)}
	h.next = []reply{{err: context.DeadlineExceeded}}
	_, err := c.Text.Classify(ctx, ClassifyTextOptions{Text: "hi", ExternalID: Ptr("comment-42"), Params: Params{MaxRetries: Ptr(0), IdempotencyKey: "upload-1"}})
	var sdkErr *Error
	if !errors.As(err, &sdkErr) || sdkErr.Code != CodeSDKTimeout || sdkErr.IdempotencyKey != "upload-1" || sdkErr.ExternalID != "comment-42" {
		t.Fatalf("upload timeout: %v %+v", err, sdkErr)
	}
	// An API error too, with the key the SDK generated and sent.
	h.next = []reply{{status: 409, result: JSON{"code": CodeAssetDuplicateExternalID}}}
	_, err = c.Text.Classify(ctx, ClassifyTextOptions{Text: "hi", Params: noRetries})
	if !errors.As(err, &sdkErr) || sdkErr.Code != CodeAssetDuplicateExternalID || sdkErr.IdempotencyKey == "" || sdkErr.IdempotencyKey != h.last().Header.Get("Idempotency-Key") || sdkErr.ExternalID != "" {
		t.Fatalf("generated key: %+v, sent %q", sdkErr, h.last().Header.Get("Idempotency-Key"))
	}
	// A failed part carries the upload's key, not the part's own.
	h.next = []reply{{status: 200, result: JSON{"id": "asset_1", "upload": JSON{"status": "uploading"}}}, {status: 400, result: JSON{"code": CodeValidationInvalidRequest}}}
	_, err = c.Assets.Create(ctx, SubmitAssetOptions{Name: "clip.mp4", ExternalID: Ptr("clip-1"), Content: &Content{Type: "video/mp4", Bytes: fileOf(12 * mib)}, Params: Params{MaxRetries: Ptr(0), IdempotencyKey: "clip-upload"}})
	if !errors.As(err, &sdkErr) || sdkErr.Code != CodeValidationInvalidRequest || h.last().Header.Get("Idempotency-Key") == "clip-upload" || sdkErr.IdempotencyKey != "clip-upload" || sdkErr.ExternalID != "clip-1" {
		t.Fatalf("part error: %v %+v, sent %q", err, sdkErr, h.last().Header.Get("Idempotency-Key"))
	}
	h.next = []reply{{err: context.DeadlineExceeded}}
	_, err = c.Assets.Retrieve(ctx, RetrieveAssetOptions{AssetID: "a", Params: noRetries})
	if !errors.As(err, &sdkErr) || sdkErr.Code != CodeSDKTimeout || sdkErr.IdempotencyKey != "" || sdkErr.Details != nil {
		t.Fatalf("read timeout: %+v", sdkErr)
	}
}

func TestFirstPartsCarryTheAssetFieldsInTheirBody(t *testing.T) {
	c, h := setup(t)
	ctx := context.Background()
	thread := &ModerationContext{Items: []ModerationContextItem{{AssetID: "asset-earlier"}}}
	total := int64(6 * mib)
	fields := SubmitAssetOptions{Name: "clip.mp4", ExternalID: Ptr("a clip"), AuthorID: Ptr("user-2"), Context: thread, TotalSizeInBytes: &total}
	binary := fields
	binary.Part = &Content{Type: "video/mp4", Bytes: fileOf(5 * mib)}
	if _, err := c.Assets.Create(ctx, binary); err != nil {
		t.Fatal(err)
	}
	options, fileType, file := h.form(t, 0)
	wantFields := JSON{"name": "clip.mp4", "externalId": "a clip", "authorId": "user-2", "context": map[string]any{"items": []any{map[string]any{"assetId": "asset-earlier"}}}}
	if !reflect.DeepEqual(options, wantFields) || fileType != "video/mp4" || !bytes.Equal(file, fileOf(5*mib)) || h.last().Header.Get("X-CalmLens-Upload") != "part" {
		t.Fatalf("first part form %v %q", options, fileType)
	}
	h.transportQuery(t, 0)
	if q := h.last().URL.Query(); q.Get("totalSizeInBytes") != "6291456" || q.Get("partNumber") != "1" || q.Get("isFinal") != "false" || q.Get("sizeInBytes") != "5242880" {
		t.Fatal(h.last().URL)
	}
	text := fields
	text.Name = "notes.txt"
	text.Part = &Content{Type: "text/plain", PlainText: Ptr("hi"), IsFinal: true}
	text.TotalSizeInBytes = Ptr(int64(2))
	if _, err := c.Assets.Create(ctx, text); err != nil {
		t.Fatal(err)
	}
	wantText := JSON{"name": "notes.txt", "externalId": "a clip", "authorId": "user-2", "context": wantFields["context"], "part": map[string]any{"plainText": "hi", "type": "text/plain", "partNumber": json.Number("1"), "isFinal": true}, "totalSizeInBytes": json.Number("2")}
	var sent JSON
	if err := decodeJSON(h.bodies[1], &sent); err != nil || !reflect.DeepEqual(sent, wantText) || h.last().URL.RawQuery != "wait=false" || h.last().Header.Get("X-CalmLens-Upload") != "" {
		t.Fatalf("text part %s %s", h.bodies[1], h.last().URL)
	}
}

func TestMultipartLeavesTheWaitChoiceToTheServer(t *testing.T) {
	c, h := setup(t)
	ctx := context.Background()
	size := int64(10 * 1024 * 1024)
	h.result = JSON{"id": "a", "status": "uploading", "sizeInBytes": 5 * 1024 * 1024}
	total := int64(12 * 1024 * 1024)
	_, err := c.Assets.Create(ctx, SubmitAssetOptions{Name: "x.png", TotalSizeInBytes: &total, Part: &Content{Type: "image/png", Bytes: make([]byte, 5*1024*1024)}})
	if err != nil {
		t.Fatal(err)
	}
	first := h.last().URL.Query()
	if first.Get("partNumber") != "1" || first.Get("wait") != "false" || first.Get("totalSizeInBytes") != "12582912" {
		t.Fatal(h.last().URL)
	}
	// A fresh client finishing an upload sends no wait choice: the server applies the saved one.
	other, h2 := setup(t)
	if _, err = other.Assets.UploadPart(ctx, UploadAssetPartOptions{AssetID: "a", Part: Content{PartNumber: 2, IsFinal: true, Data: bytes.NewReader(make([]byte, size)), SizeInBytes: &size}}); err != nil {
		t.Fatal(err)
	}
	if q := h2.last().URL.Query(); q.Has("wait") || q.Get("sizeInBytes") != "10485760" || h2.last().ContentLength != size {
		t.Fatal("part request", h2.last().URL, h2.last().ContentLength)
	}
	if _, err = other.Assets.UploadPart(ctx, UploadAssetPartOptions{AssetID: "a", Wait: Ptr(true), Part: Content{PartNumber: 2, IsFinal: true, Bytes: []byte("x")}}); err != nil {
		t.Fatal(err)
	}
	if h2.last().URL.Query().Get("wait") != "true" {
		t.Fatal("wait override not sent", h2.last().URL)
	}
	// Part sizes and image totals are the API's to judge: a declared total over the image limit
	// and a small part that isn't the last are sent as given.
	huge := int64(21 * 1024 * 1024)
	_, err = c.Assets.Create(ctx, SubmitAssetOptions{Name: "x.png", TotalSizeInBytes: &huge, Part: &Content{Type: "image/png", Bytes: make([]byte, 1024)}})
	if q := h.last().URL.Query(); err != nil || len(h.calls) != 2 || q.Get("totalSizeInBytes") != "22020096" || q.Get("sizeInBytes") != "1024" || q.Get("isFinal") != "false" {
		t.Fatal(err, len(h.calls), h.last().URL)
	}
	_, err = other.Assets.UploadPart(ctx, UploadAssetPartOptions{AssetID: "a", Part: Content{PartNumber: 2, Bytes: make([]byte, 1024)}})
	if q := h2.last().URL.Query(); err != nil || len(h2.calls) != 3 || q.Get("sizeInBytes") != "1024" || q.Get("isFinal") != "false" {
		t.Fatal(err, len(h2.calls), h2.last().URL)
	}
}

func TestMultipartInfersPartSizeFromLenAndSeekableReaders(t *testing.T) {
	c, h := setup(t)
	ctx := context.Background()
	total := int64(10)

	reader := bytes.NewReader([]byte("skip-hello"))
	if _, err := reader.Seek(5, io.SeekStart); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Assets.Create(ctx, SubmitAssetOptions{
		Name:             "part.txt",
		TotalSizeInBytes: &total,
		Part:             &Content{Type: "text/plain", Data: reader, PartNumber: 1, IsFinal: false},
	}); err != nil {
		t.Fatal(err)
	}
	if _, _, file := h.form(t, 0); string(file) != "hello" || h.last().URL.Query().Get("sizeInBytes") != "5" {
		t.Fatalf("bytes.Reader part = %q, sizeInBytes = %q", file, h.last().URL.Query().Get("sizeInBytes"))
	}

	buf := bytes.NewBufferString("world")
	if _, err := c.Assets.UploadPart(ctx, UploadAssetPartOptions{
		AssetID: "a",
		Part:    Content{Type: "text/plain", Data: buf, PartNumber: 2, IsFinal: true},
	}); err != nil {
		t.Fatal(err)
	}
	if string(h.bodies[1]) != "world" || h.last().URL.Query().Get("sizeInBytes") != "5" {
		t.Fatalf("bytes.Buffer part = %q, sizeInBytes = %q", h.bodies[1], h.last().URL.Query().Get("sizeInBytes"))
	}

	seekReader := bytes.NewReader([]byte("prefix-tail"))
	if _, err := seekReader.Seek(7, io.SeekStart); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Assets.UploadPart(ctx, UploadAssetPartOptions{
		AssetID: "a",
		Part:    Content{Type: "text/plain", Data: onlySeeker{seekReader}, PartNumber: 3, IsFinal: true},
	}); err != nil {
		t.Fatal(err)
	}
	if string(h.bodies[2]) != "tail" || h.last().URL.Query().Get("sizeInBytes") != "4" {
		t.Fatalf("onlySeeker part = %q, sizeInBytes = %q", h.bodies[2], h.last().URL.Query().Get("sizeInBytes"))
	}
}

func TestIdempotencyKeysAreSentAndReusedAcrossRetries(t *testing.T) {
	c, h := setup(t)
	ctx := context.Background()
	h.next = []reply{{status: 503, result: []byte("busy")}, {err: errors.New("connection reset")}}
	asset, err := c.Assets.Create(ctx, SubmitAssetOptions{Name: "x", Content: &Content{Type: "text/plain", PlainText: Ptr("hello")}})
	if err != nil || asset.ID != "a" || len(h.calls) != 3 {
		t.Fatal(asset, err, len(h.calls))
	}
	key := h.calls[0].Header.Get("Idempotency-Key")
	if len(key) != 36 || h.calls[1].Header.Get("Idempotency-Key") != key || h.calls[2].Header.Get("Idempotency-Key") != key {
		t.Fatal("key not reused", key)
	}
	for i := range h.bodies {
		if !bytes.Equal(h.bodies[i], h.bodies[0]) || !strings.Contains(string(h.bodies[i]), `"plainText":"hello"`) {
			t.Fatalf("attempt %d sent %q", i, h.bodies[i])
		}
	}
	// A file the SDK can read again is sent again whole in its form.
	h.next = []reply{{err: errors.New("connection reset")}}
	sent := len(h.calls)
	if _, err = c.Assets.Create(ctx, SubmitAssetOptions{Name: "x", Content: &Content{Type: "application/pdf", Data: bytes.NewReader([]byte("%PDF"))}}); err != nil || len(h.calls) != sent+2 {
		t.Fatal(err, len(h.calls)-sent)
	}
	for i := sent; i < len(h.calls); i++ {
		if _, _, file := h.form(t, i); string(file) != "%PDF" {
			t.Fatalf("attempt %d sent %q", i-sent, file)
		}
	}
	if _, err = c.Assets.Create(ctx, SubmitAssetOptions{Name: "x", Content: &Content{Type: "text/plain", PlainText: Ptr("hello")}}); err != nil {
		t.Fatal(err)
	}
	if h.last().Header.Get("Idempotency-Key") == key {
		t.Fatal("a new call reused the previous key")
	}
	if _, err = c.Assets.UploadPart(ctx, UploadAssetPartOptions{AssetID: "a", Params: Params{IdempotencyKey: "mine"}, Part: Content{PartNumber: 2, IsFinal: true, Bytes: []byte("x")}}); err != nil || h.last().Header.Get("Idempotency-Key") != "mine" {
		t.Fatal("caller key not sent", err)
	}
}

func TestValidation(t *testing.T) {
	c, h := setup(t)
	ctx := context.Background()
	cases := []struct {
		options SubmitAssetOptions
		code    ErrorCode
	}{
		{SubmitAssetOptions{Name: "x"}, CodeUploadPayloadInvalid},
		{SubmitAssetOptions{Name: "x", Content: &Content{Bytes: []byte("x")}}, CodeUploadUnsupportedType},
		{SubmitAssetOptions{Name: "x", Part: &Content{Type: " ", Bytes: []byte("x"), IsFinal: true}}, CodeUploadUnsupportedType},
		{SubmitAssetOptions{Name: "x", Part: &Content{Type: "text/plain", Base64: Ptr("YWJ"), IsFinal: true}}, CodeUploadPayloadInvalid},
		{SubmitAssetOptions{Name: "x", Part: &Content{Type: "text/plain", Data: io.MultiReader(strings.NewReader("x")), IsFinal: true}}, CodeUploadPayloadInvalid},
		// Only a bundle is created by its type, and it has no content of its own.
		{SubmitAssetOptions{Name: "x", Type: AssetTypeImage, Content: &Content{Type: "image/png", Bytes: []byte("x")}}, CodeSDKInvalidArgument},
		{SubmitAssetOptions{Name: "x", Type: AssetTypeBundle, Content: &Content{Type: "text/plain", PlainText: Ptr("x")}}, CodeSDKInvalidArgument},
		{SubmitAssetOptions{Name: "x", Type: AssetTypeBundle, URL: "https://example.com/a.png"}, CodeSDKInvalidArgument},
	}
	for _, c2 := range cases {
		if _, err := c.Assets.Create(ctx, c2.options); CodeOf(err) != c2.code {
			t.Fatalf("%+v: got %v, want %s", c2.options, err, c2.code)
		}
	}
	if _, err := c.Assets.CreateBundle(ctx, CreateBundleOptions{Name: "x"}); CodeOf(err) != CodeSDKInvalidArgument {
		t.Fatalf("a bundle without sub-assets: got %v", err)
	}
	if len(h.calls) != 0 {
		t.Fatal("validation sent requests")
	}
}

// The error message and helpers; the fields each response gives are in client-cases.json.
func TestErrors(t *testing.T) {
	c, h := setup(t)
	h.status = 404
	h.header = http.Header{"X-Request-Id": {"req_1"}}
	h.result = JSON{"code": "asset/not-found", "message": "Missing", "requestId": "req_body", "details": JSON{"x": 1}}
	asset, err := c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "x"})
	var failure *Error
	if asset != nil || !errors.As(err, &failure) || failure.Code != CodeAssetNotFound || failure.Status != 404 || failure.Details["x"] != json.Number("1") || failure.RequestID != "req_1" || !IsNotFound(err) || IsRetryable(err) {
		t.Fatal(asset, err)
	}
	if message := err.Error(); !strings.Contains(message, string(CodeAssetNotFound)) || !strings.Contains(message, "404") || !strings.Contains(message, "req_1") {
		t.Fatal(message)
	}
	// Without the X-Request-Id header, the request ID comes from the error body.
	h.header = http.Header{}
	_, err = c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "x"})
	if !errors.As(err, &failure) || failure.RequestID != "req_body" {
		t.Fatal(err)
	}
}

func TestLocalFailuresAreSDKErrors(t *testing.T) {
	c, h := setup(t)
	ctx := context.Background()
	asset, err := c.Assets.Update(ctx, UpdateAssetOptions{AssetID: "a", Metadata: Set(map[string]any{"bad": make(chan int)})})
	var failure *Error
	var unsupported *json.UnsupportedTypeError
	if asset != nil || !errors.As(err, &failure) || failure.Code != CodeSDKInvalidArgument || !errors.As(err, &unsupported) {
		t.Fatal(asset, err)
	}
	_, err = c.Assets.Create(ctx, SubmitAssetOptions{Name: "x", Metadata: map[string]any{"bad": math.NaN()}, Content: &Content{Type: "text/plain", PlainText: Ptr("x")}})
	if CodeOf(err) != CodeSDKInvalidArgument || errors.Unwrap(err) == nil {
		t.Fatal(err)
	}
	if _, err = c.Lenses.Ensure(ctx, EnsureLensesOptions{Lenses: []EnsureLensOptions{{Identifier: "x", Transform: JSON{"bad": math.Inf(1)}}}}); CodeOf(err) != CodeSDKInvalidArgument {
		t.Fatal(err)
	}
	if len(h.calls) != 0 {
		t.Fatal("invalid arguments reached the network")
	}
}

func TestResponsesKeepUnknownFieldsAndIntegerPrecision(t *testing.T) {
	c, h := setup(t)
	h.result = JSON{"id": "a", "content": JSON{"image": JSON{"big": json.Number("9007199254740993")}}, "newField": "kept", "visibility": "unlisted", "classification": JSON{"moderation": JSON{"decision": "future-status", "raw": JSON{"categories": JSON{"x": JSON{"status": "future-status"}}}}}}
	asset, err := c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "a"})
	if err != nil {
		t.Fatal(err)
	}
	// Unknown fields stay on the model that has them, nested models included, with their numbers
	// as sent.
	if string(asset.ExtraFields()["newField"]) != `"kept"` || string(asset.Content.ExtraFields()["image"]) != `{"big":9007199254740993}` ||
		!strings.Contains(string(asset.RawJSON()), `"newField":"kept"`) || asset.Classification.ExtraFields() != nil || asset.Visibility != "unlisted" || (asset.Classification.Moderation.Decision == nil || *asset.Classification.Moderation.Decision != "future-status") || asset.Classification.Moderation.Raw.Categories["x"].Status != "future-status" {
		t.Fatalf("%s", asset.RawJSON())
	}
}

func TestRequestsIdentifyTheSDKAndHideTheKey(t *testing.T) {
	c, h := setup(t)
	c.options.APIKey = "sk_live_secret"
	if _, err := c.Folders.List(context.Background(), ListFoldersOptions{}); err != nil {
		t.Fatal(err)
	}
	if got := h.last().Header.Get("User-Agent"); !strings.HasPrefix(got, "calmlens-go/"+Version+" (go") {
		t.Fatal(got)
	}
	if got := h.last().Header.Get("X-CalmLens-Client"); got != "calmlens-go/"+Version {
		t.Fatal(got)
	}
	for _, text := range []string{fmt.Sprint(c), fmt.Sprintf("%+v", c), fmt.Sprintf("%#v", c), fmt.Sprintf("%+v", *c), fmt.Sprintf("%#v", *c), fmt.Sprint(c.options), fmt.Sprintf("%#v", c.options), fmt.Sprintf("%+v", c.options)} {
		if strings.Contains(text, "sk_live_secret") {
			t.Fatal("API key printed:", text)
		}
	}
}

func TestIteratorsFollowEveryPage(t *testing.T) {
	c, h := setup(t)
	ctx := context.Background()
	h.next = []reply{
		{status: 200, result: JSON{"items": []JSON{{"id": "1"}, {"id": "2"}}, "hasMore": true, "nextCursor": "next-token"}},
		{status: 200, result: JSON{"items": []JSON{{"id": "3"}}, "hasMore": false}},
	}
	it := c.Assets.ListAll(ListAssetsOptions{PageSize: 2, Filter: Ptr("classification.moderation.decision==allowed")})
	ids := []string{}
	for it.Next(ctx) {
		ids = append(ids, it.Asset().ID)
	}
	if it.Err() != nil || fmt.Sprint(ids) != "[1 2 3]" || h.calls[1].URL.Query().Get("cursor") != "next-token" || h.calls[1].URL.Query().Get("filter") != "classification.moderation.decision==allowed" {
		t.Fatal(ids, it.Err())
	}
	h.calls = nil
	h.next = []reply{
		{status: 200, result: JSON{"items": []JSON{{"id": "c1"}}, "hasMore": true, "nextCursor": "next-token"}},
		{status: 404, result: JSON{"code": CodeAssetNotFound}},
	}
	ids = nil
	children := c.Assets.ListChildrenAll(ListAssetChildrenOptions{AssetID: "p"})
	children.All(ctx)(func(asset Asset, err error) bool {
		if err != nil {
			ids = append(ids, string(CodeOf(err)))
		} else {
			ids = append(ids, asset.ID)
		}
		return true
	})
	if fmt.Sprint(ids) != "[c1 asset/not-found]" || !strings.HasSuffix(h.calls[0].URL.Path, "/assets/p/children") {
		t.Fatal(ids)
	}
	h.calls = nil
	h.next = []reply{
		{status: 200, result: JSON{"items": []JSON{{"id": "e1"}}, "nextCursor": "c1", "hasMore": true}},
		{status: 200, result: JSON{"items": []JSON{{"id": "e2"}}, "nextCursor": "c2", "hasMore": false}},
	}
	// Each page keeps the filters its cursor belongs to; the types go as one comma-separated value.
	events := c.Events.ListAll(ListEventsOptions{Cursor: "c0", Types: []EventType{EventAssetBlocked, EventAssetPurged}, AssetID: "asset-1"})
	ids = nil
	for events.Next(ctx) {
		ids = append(ids, events.Event().ID)
	}
	if fmt.Sprint(ids) != "[e1 e2]" || events.Cursor() != "c2" || h.calls[1].URL.Query().Get("cursor") != "c1" {
		t.Fatal(ids, events.Cursor())
	}
	for _, call := range h.calls {
		if q := call.URL.Query(); !reflect.DeepEqual(q["types"], []string{"asset.blocked,asset.purged"}) || q.Get("assetId") != "asset-1" {
			t.Fatal("filters not kept", call.URL)
		}
	}
}

// storedLens is the lens the API answers an ensure of definition with.
func storedLens(id string, definition EnsureLensOptions) Lens {
	return Lens{ID: id, Identifier: definition.Identifier, Name: definition.Name, Description: definition.Description, Type: definition.Type, Active: true, Transform: definition.Transform}
}

// Only what can't be sent as a header is refused; the API decides whether a key is real.
func TestNewServerClientChecksTheAPIKeyCanBeAHeader(t *testing.T) {
	for _, key := range []string{"clé", "key\x7f", "key\tvalue"} {
		if _, err := NewServerClient(Options{APIKey: key, ProjectID: "project-1"}); CodeOf(err) != CodeSDKInvalidConfig {
			t.Errorf("%q: %v", key, err)
		}
	}
	if _, err := NewServerClient(Options{APIKey: "!any~FORMAT.at_all", ProjectID: "project-1"}); err != nil {
		t.Error(err)
	}
}

func TestEnsureLensCacheTreatsAbsentActiveAsTrue(t *testing.T) {
	c, h := setup(t)
	ctx := context.Background()
	lens := EnsureLensOptions{Identifier: "thumb", Name: "Thumb", Type: "image"}
	h.result = JSON{"lenses": []Lens{storedLens("l", lens)}}
	if _, err := c.Lenses.Ensure(ctx, EnsureLensesOptions{Lenses: []EnsureLensOptions{lens}}); err != nil {
		t.Fatal(err)
	}
	var sent struct {
		Lenses []map[string]any `json:"lenses"`
	}
	if err := json.Unmarshal(h.bodies[0], &sent); err != nil {
		t.Fatal(err)
	}
	if _, present := sent.Lenses[0]["active"]; present {
		t.Fatalf("sent active for a lens that didn't set it: %s", h.bodies[0])
	}
	active := lens
	active.Active = Ptr(true)
	if _, err := c.Lenses.Ensure(ctx, EnsureLensesOptions{Lenses: []EnsureLensOptions{active}}); err != nil || len(h.calls) != 1 {
		t.Fatal("an explicit true is the same definition", err, len(h.calls))
	}
	inactive := lens
	inactive.Active = Ptr(false)
	if _, err := c.Lenses.Ensure(ctx, EnsureLensesOptions{Lenses: []EnsureLensOptions{inactive}}); err != nil || len(h.calls) != 2 {
		t.Fatal("false is another definition", err, len(h.calls))
	}
	if !strings.Contains(string(h.bodies[1]), `"active":false`) {
		t.Fatalf("sent %s", h.bodies[1])
	}
}

func TestLensCache(t *testing.T) {
	c, h := setup(t)
	ctx := context.Background()
	lens := EnsureLensOptions{Identifier: "thumb", Name: "Thumb", Type: "image", Active: Ptr(true), Transform: ImageTransformOptions{Width: Ptr(20)}}
	h.result = JSON{"lenses": []Lens{storedLens("l", lens)}}
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := c.Lenses.Ensure(ctx, EnsureLensesOptions{Lenses: []EnsureLensOptions{lens}}); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if len(h.calls) != 1 {
		t.Fatal(len(h.calls))
	}
	result, err := c.Lenses.Ensure(ctx, EnsureLensesOptions{Lenses: []EnsureLensOptions{lens, lens}})
	if err != nil || len(result) != 2 {
		t.Fatal(err)
	}
	result[0].Transform.(JSON)["width"] = "changed"
	again, _ := c.Lenses.Ensure(ctx, EnsureLensesOptions{Lenses: []EnsureLensOptions{lens}})
	if again[0].Transform.(JSON)["width"] != json.Number("20") {
		t.Fatal("cache mutated")
	}
	// A changed definition is sent, and replaces the lens's cached one.
	changed := lens
	changed.Name = "Thumb 2"
	h.result = JSON{"lenses": []Lens{storedLens("l", changed)}}
	if _, err = c.Lenses.Ensure(ctx, EnsureLensesOptions{Lenses: []EnsureLensOptions{changed}}); err != nil {
		t.Fatal(err)
	}
	h.result = JSON{"lenses": []Lens{storedLens("l", lens)}}
	if _, err = c.Lenses.Ensure(ctx, EnsureLensesOptions{Lenses: []EnsureLensOptions{lens}}); err != nil {
		t.Fatal(err)
	}
	if len(h.calls) != 3 {
		t.Fatal(len(h.calls))
	}
}

func TestLensChangesDropTheEnsuredDefinition(t *testing.T) {
	ctx := context.Background()
	lens := EnsureLensOptions{Identifier: "thumb", Name: "Thumb", Type: "image", Active: Ptr(true)}
	stored := storedLens("lens-1", lens)
	for name, change := range map[string]func(*ServerClient) error{
		"update": func(c *ServerClient) error {
			_, err := c.Lenses.Update(ctx, UpdateLensOptions{LensID: "lens-1", Name: Ptr("Renamed")})
			return err
		},
		"delete": func(c *ServerClient) error { return c.Lenses.Delete(ctx, LensIDOptions{LensID: "lens-1"}) },
		"create": func(c *ServerClient) error {
			_, err := c.Lenses.Create(ctx, CreateLensOptions{Identifier: "thumb", Name: "Thumb", Type: "image", Active: Ptr(true)})
			return err
		},
	} {
		t.Run(name, func(t *testing.T) {
			c, h := setup(t)
			h.next = []reply{{status: 200, result: JSON{"lenses": []Lens{stored}}}, {status: 200, result: stored}}
			h.result = JSON{"lenses": []Lens{stored}}
			if _, err := c.Lenses.Ensure(ctx, EnsureLensesOptions{Lenses: []EnsureLensOptions{lens}}); err != nil {
				t.Fatal(err)
			}
			if err := change(c); err != nil {
				t.Fatal(err)
			}
			if _, err := c.Lenses.Ensure(ctx, EnsureLensesOptions{Lenses: []EnsureLensOptions{lens}}); err != nil {
				t.Fatal(err)
			}
			methods := []string{}
			for _, call := range h.calls {
				methods = append(methods, call.Method)
			}
			if want := []string{"PUT", map[string]string{"update": "PATCH", "delete": "DELETE", "create": "POST"}[name], "PUT"}; !reflect.DeepEqual(methods, want) {
				t.Fatalf("requests %v, want %v", methods, want)
			}
		})
	}
}
func TestCDNURLsAndServeHeaders(t *testing.T) {
	c, h := setup(t)
	endpoint, err := c.CDN.GetAssetURL(CDNAssetURLOptions{AssetID: "a/b?", Resource: ResourceRendered, Lens: "my lens"})
	if err != nil || endpoint != "https://cdn.calmlens.com/v1/assets/p%20%2F%3F/a%2Fb%3F/rendered/@my%20lens" {
		t.Fatal(endpoint, err)
	}
	endpoint, _ = c.CDN.GetAssetURL(CDNAssetURLOptions{AssetID: "a", Resource: ResourceRendered, Transform: "width=20,label=[x]"})
	if !strings.HasSuffix(endpoint, "/rendered/width=20,label=%5Bx%5D") {
		t.Fatal(endpoint)
	}
	endpoint, err = c.CDN.GetAssetURL(CDNAssetURLOptions{AssetID: "a", Resource: ResourceRendered, Lens: "x", Transform: "format=avif"})
	if err != nil || !strings.HasSuffix(endpoint, "/@x,format=avif") {
		t.Fatal(endpoint, err)
	}
	_, err = c.CDN.GetAssetURL(CDNAssetURLOptions{AssetID: "a", Resource: ResourceRendered, Transform: "width=1", TransformOptions: ImageTransformOptions{Width: Ptr(1)}})
	if CodeOf(err) != CodeSDKInvalidArgument {
		t.Fatal("expected Transform and TransformOptions error", err)
	}
	// Struct options are encoded through their JSON field names; numbers follow JavaScript's String(n).
	type adjust struct {
		Blur       float64  `json:"blur"`
		Height     *float64 `json:"height"`
		Brightness float64  `json:"brightness"`
		Contrast   float64  `json:"contrast"`
	}
	endpoint, err = c.CDN.GetAssetURL(CDNAssetURLOptions{AssetID: "a", Resource: ResourceRendered, TransformOptions: adjust{Blur: 1e21, Brightness: -0.0, Contrast: 1.5e-7}})
	if err != nil || !strings.HasSuffix(endpoint, "/rendered/blur=1e%2B21,brightness=0,contrast=1.5e-7") {
		t.Fatal(endpoint, err)
	}
	_, err = c.CDN.GetAssetURL(CDNAssetURLOptions{AssetID: "a", Resource: ResourceRendered, TransformOptions: JSON{"width": math.NaN()}})
	if CodeOf(err) != CodeSDKInvalidArgument {
		t.Fatal("expected non-finite option error", err)
	}
	for _, options := range []JSON{{"Width": 1}, {"border": JSON{"bad-name": 1}}, {"quality": nil}} {
		_, err = c.CDN.GetAssetURL(CDNAssetURLOptions{AssetID: "a", Resource: ResourceRendered, TransformOptions: options})
		if CodeOf(err) != CodeSDKInvalidArgument {
			t.Fatal("expected invalid option error", options, err)
		}
	}
	res, err := c.CDN.Serve(context.Background(), CDNServeOptions{CDNAssetURLOptions: CDNAssetURLOptions{AssetID: "a"}, Params: Params{Headers: http.Header{"X-Api-Key": {"wrong"}, "Range": {"bytes=0-1"}}}})
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if h.last().Header.Get("X-Api-Key") != "key" || h.last().Header.Get("Range") != "bytes=0-1" ||
		h.last().Header.Get("X-CalmLens-Client") != "calmlens-go/"+Version {
		t.Fatal(h.last().Header)
	}
}
func TestUnknownCoverageAndReportFields(t *testing.T) {
	var a Asset
	err := json.Unmarshal([]byte(`{"classification":{"moderation":{"provider":"x","flaggedCategories":[],"regions":[],"raw":{"categories":{"violence":{"status":"not-evaluated","reason":"unsupported"}}}}}}`), &a)
	if err != nil || a.Classification.Moderation.Raw.Categories["violence"].Score != nil || string(a.Classification.Moderation.ExtraFields()["provider"]) != `"x"` {
		t.Fatal(a, err)
	}
}

func TestReportFeatureResultsDecode(t *testing.T) {
	var a Asset
	err := json.Unmarshal([]byte(`{"classification":{"moderation":{"flaggedCategories":[],"regions":[],"raw":{"categories":{}}},"personDetection":{"status":"not-evaluated","stage":"beta","reason":"unavailable"},"faceDetection":{"status":"evaluated","stage":"beta","faces":[{"box":{"left":-0.01,"top":0.2,"width":0.3,"height":0.4},"confidence":0.99,"ageRange":{"low":21,"high":30}},{"box":{"left":0.5,"top":0.5,"width":0.1,"height":0.1},"confidence":0.8}]}}}`), &a)
	if err != nil {
		t.Fatal(err)
	}
	people, faces := a.Classification.PersonDetection, a.Classification.FaceDetection
	if people.Status != "not-evaluated" || people.Reason != "unavailable" || people.People != nil {
		t.Fatalf("person detection: %+v", people)
	}
	if faces.Status != "evaluated" || len(faces.Faces) != 2 || faces.Faces[0].Box.Left != -0.01 ||
		faces.Faces[0].AgeRange == nil || faces.Faces[0].AgeRange.High != 30 || faces.Faces[1].AgeRange != nil {
		t.Fatalf("face detection: %+v", faces)
	}
}

// fakeClock makes the client's decision deadline follow the waits its sleep records, and each
// long-poll request take its whole waitTimeout, as the API holds it for a pending asset.
func fakeClock(c *ServerClient, h *harness) {
	clock := time.Unix(0, 0)
	c.now = func() time.Time { return clock }
	c.sleep = func(_ context.Context, d time.Duration) error {
		h.slept = append(h.slept, d)
		clock = clock.Add(d)
		return nil
	}
	h.onCall = func(r *http.Request) {
		if seconds, err := strconv.Atoi(r.URL.Query().Get("waitTimeout")); err == nil {
			clock = clock.Add(time.Duration(seconds) * time.Second)
		}
	}
}

// Each check asks the API to hold the response for the decision, up to 30 s or the time left, and
// the wait ends with the last statuses seen.
func TestWaitForDecisionLongPollsAndTimesOutWithTheLastStatus(t *testing.T) {
	c, h := setup(t)
	fakeClock(c, h)
	h.result = JSON{"id": "a", "upload": JSON{"status": "completed"}, "classification": JSON{"status": ClassificationStatusProcessing, "moderation": JSON{"decision": nil}}}
	_, err := c.Assets.WaitForDecision(context.Background(), WaitForDecisionOptions{AssetID: "a", Timeout: Ptr(75500 * time.Millisecond)})
	var failure *Error
	if !errors.As(err, &failure) || failure.Code != CodeSDKTimeout || failure.Details["assetId"] != "a" || failure.Details["classificationStatus"] != string(ClassificationStatusProcessing) || failure.Details["moderationDecision"] != nil {
		t.Fatal(err)
	}
	// Held for 30 + 30 + 15 whole seconds, each followed at once; then a check without waiting
	// for the half second left, the first pause (0.5 seconds) and a last check.
	var waits []string
	for _, call := range h.calls {
		waits = append(waits, call.URL.Query().Get("waitFor")+":"+call.URL.Query().Get("waitTimeout"))
	}
	if fmt.Sprint(waits) != "[decision:30 decision:30 decision:15 : :]" || fmt.Sprint(h.slept) != "[500ms]" {
		t.Fatal(waits, h.slept)
	}
	// A zero Timeout checks once without waiting.
	h.calls = nil
	if _, err = c.Assets.WaitForDecision(context.Background(), WaitForDecisionOptions{AssetID: "a", Timeout: Ptr(time.Duration(0))}); CodeOf(err) != CodeSDKTimeout || len(h.calls) != 1 || h.calls[0].URL.RawQuery != "" {
		t.Fatal(err, len(h.calls))
	}
	h.calls = nil
	if _, err = c.Assets.WaitForDecision(context.Background(), WaitForDecisionOptions{AssetID: "a", Timeout: Ptr(-time.Second)}); CodeOf(err) != CodeSDKInvalidArgument || len(h.calls) != 0 {
		t.Fatal(err, len(h.calls))
	}
}

// A long-poll may take longer than Options.Timeout: each request is allowed its wait plus a margin.
func TestWaitForDecisionAllowsEachRequestItsWait(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(300 * time.Millisecond)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"a","upload":{"status":"completed"},"classification":{"status":"completed","moderation":{"decision":"allowed"}}}`))
	}))
	defer server.Close()
	client, err := NewServerClient(Options{APIKey: "key", ProjectID: "project", BaseURL: server.URL, Timeout: 100 * time.Millisecond})
	if err != nil {
		t.Fatal(err)
	}
	if got, err := client.Assets.WaitForDecision(context.Background(), WaitForDecisionOptions{AssetID: "a"}); err != nil || got.Classification.Status != ClassificationStatusCompleted {
		t.Fatal(got, err)
	}
}

// Retrieve sends waitFor and waitTimeout, and refuses a wait the API can't hold.
func TestRetrieveSendsTheDecisionWait(t *testing.T) {
	c, h := setup(t)
	if _, err := c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "a", WaitFor: AssetWaitForDecision, WaitTimeout: 12 * time.Second}); err != nil {
		t.Fatal(err)
	}
	if got := h.calls[0].URL.Query(); got.Get("waitFor") != "decision" || got.Get("waitTimeout") != "12" {
		t.Fatal(got)
	}
	if _, err := c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "a", WaitTimeout: 1500 * time.Millisecond}); CodeOf(err) != CodeSDKInvalidArgument {
		t.Fatal(err)
	}
	for _, duration := range []time.Duration{-time.Second, 31 * time.Second, 12} {
		if _, err := c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "a", WaitTimeout: duration}); CodeOf(err) != CodeSDKInvalidArgument || len(h.calls) != 1 {
			t.Fatal(err)
		}
	}
}

func TestFindSimilarSendsItsQueryAndDecodesTheMatches(t *testing.T) {
	c, h := setup(t)
	h.result = JSON{"mode": "duplicates", "status": "ready", "items": []JSON{
		{"asset": JSON{"id": "b", "autoTags": []string{"beach"}, "altText": "A beach"}, "score": nil, "distance": 3},
	}}
	got, err := c.Assets.FindSimilar(context.Background(), FindSimilarAssetsOptions{AssetID: "a/b", Mode: SimilarAssetsModeDuplicates, PageSize: 5})
	if err != nil {
		t.Fatal(err)
	}
	if call := h.last(); call.Method != "GET" || !strings.HasSuffix(call.URL.EscapedPath(), "/assets/a%2Fb/similar") || strings.Contains(call.URL.Path, "projects") {
		t.Fatal(call.Method, call.URL)
	}
	if q := h.last().URL.Query(); q.Get("mode") != "duplicates" || q.Get("pageSize") != "5" || len(q) != 2 {
		t.Fatal(q)
	}
	if got.Mode != SimilarAssetsModeDuplicates || got.Status != SimilarAssetsStatusReady || len(got.Items) != 1 {
		t.Fatal(got)
	}
	item := got.Items[0]
	if item.Asset.ID != "b" || item.Score != nil || item.Distance == nil || *item.Distance != 3 ||
		!reflect.DeepEqual(item.Asset.AutoTags, []string{"beach"}) || item.Asset.AltText == nil || *item.Asset.AltText != "A beach" {
		t.Fatal(item)
	}
	// Left unset, the options send no query: the API applies its defaults.
	if _, err = c.Assets.FindSimilar(context.Background(), FindSimilarAssetsOptions{AssetID: "a"}); err != nil || len(h.last().URL.Query()) != 0 {
		t.Fatal(err, h.last().URL)
	}
}

func TestWaitForDecisionWaitsWhileQueuedOrProcessingEvenOnceDecided(t *testing.T) {
	c, h := setup(t)
	fakeClock(c, h)
	asset := func(classification ClassificationStatus, moderation ModerationStatus) reply {
		return reply{status: 200, result: JSON{"id": "a", "upload": JSON{"status": "completed"}, "classification": JSON{"status": classification, "moderation": JSON{"decision": moderation}}}}
	}
	h.next = []reply{
		asset(ClassificationStatusQueued, ModerationStatusPending),
		asset(ClassificationStatusProcessing, ModerationStatusBlocked),
		asset(ClassificationStatusCompleted, ModerationStatusBlocked),
	}
	got, err := c.Assets.WaitForDecision(context.Background(), WaitForDecisionOptions{AssetID: "a", Timeout: Ptr(time.Hour)})
	if err != nil || got.Classification.Status != ClassificationStatusCompleted || (got.Classification.Moderation.Decision == nil || *got.Classification.Moderation.Decision != ModerationDecisionBlocked) || len(h.calls) != 3 {
		t.Fatal(got, err, len(h.calls))
	}
	// A failed asset is settled too.
	h.calls, h.next = nil, []reply{asset(ClassificationStatusFailed, ModerationStatusPending)}
	if got, err = c.Assets.WaitForDecision(context.Background(), WaitForDecisionOptions{AssetID: "a"}); err != nil || got.Classification.Status != ClassificationStatusFailed || len(h.calls) != 1 {
		t.Fatal(got, err, len(h.calls))
	}
}

func TestWaitForDecisionCancelsTheInFlightLookup(t *testing.T) {
	c, _ := setup(t)
	requests := 0
	c.http.(*http.Client).Transport = roundTripFunc(func(request *http.Request) (*http.Response, error) {
		requests++
		<-request.Context().Done()
		return nil, request.Context().Err()
	})
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	_, err := c.Assets.WaitForDecision(ctx, WaitForDecisionOptions{AssetID: "a", Timeout: Ptr(50 * time.Millisecond)})
	var failure *Error
	if !errors.As(err, &failure) || failure.Code != CodeSDKTimeout || failure.Details["assetId"] != "a" || requests != 1 || ctx.Err() != nil {
		t.Fatal(err, requests, ctx.Err())
	}
}

func TestWaitForDecisionStopsWhenCancelled(t *testing.T) {
	c, h := setup(t)
	h.result = JSON{"id": "a", "upload": JSON{"status": "completed"}, "classification": JSON{"status": ClassificationStatusProcessing, "moderation": JSON{"decision": nil}}}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	// Cancel while waiting between checks; the real sleep then returns the context error.
	c.sleep = func(ctx context.Context, d time.Duration) error {
		cancel()
		return sleep(ctx, d)
	}
	_, err := c.Assets.WaitForDecision(ctx, WaitForDecisionOptions{AssetID: "a"})
	if CodeOf(err) != CodeSDKCancelled || !errors.Is(err, context.Canceled) || len(h.calls) != 1 {
		t.Fatal(err, len(h.calls))
	}
	h.calls = nil
	if _, err = c.Assets.WaitForDecision(ctx, WaitForDecisionOptions{AssetID: "a"}); CodeOf(err) != CodeSDKCancelled || len(h.calls) != 0 {
		t.Fatal("cancelled context still checked", err, len(h.calls))
	}
}

func TestParamsChangeOneCall(t *testing.T) {
	c, h := setup(t)
	ctx := context.Background()
	// MaxRetries 0 stops the retry the client would make; the next call retries again.
	h.next = []reply{{status: 503, result: []byte("busy")}, {status: 503, result: []byte("busy")}}
	if _, err := c.Assets.Retrieve(ctx, RetrieveAssetOptions{AssetID: "a", Params: Params{MaxRetries: Ptr(0)}}); CodeOf(err) != CodeSDKHTTPError || len(h.calls) != 1 {
		t.Fatal("MaxRetries 0 retried", err, len(h.calls))
	}
	h.next = []reply{{status: 503, result: []byte("busy")}}
	if _, err := c.Assets.Retrieve(ctx, RetrieveAssetOptions{AssetID: "a"}); err != nil || len(h.calls) != 3 {
		t.Fatal("the next call kept MaxRetries 0", err, len(h.calls))
	}
	// Headers are added but can't replace the SDK's; ExtraBody joins the JSON body without
	// replacing a declared field, and ExtraQuery joins the query.
	params := Params{Headers: http.Header{"X-Trace": {"t-1"}, "X-Api-Key": {"wrong"}}, ExtraBody: map[string]any{"futureField": 1, "name": "ignored"}}
	if _, err := c.Folders.Create(ctx, CreateFolderOptions{Name: "Photos", Params: params}); err != nil {
		t.Fatal(err)
	}
	if got := h.last().Header; got.Get("X-Trace") != "t-1" || got.Get("X-Api-Key") != "key" {
		t.Fatal(got)
	}
	if body := h.body(); fmt.Sprint(body["futureField"]) != "1" || body["name"] != "Photos" {
		t.Fatal(body)
	}
	if _, err := c.Folders.List(ctx, ListFoldersOptions{Params: Params{ExtraQuery: url.Values{"futureFilter": {"x"}}}}); err != nil || h.last().URL.Query().Get("futureFilter") != "x" {
		t.Fatal(err, h.last().URL)
	}
	// IdempotencyKey is sent, makes a POST retryable and is reported on the response.
	h.next = []reply{{status: 503, result: []byte("busy")}}
	folder, err := c.Folders.Create(ctx, CreateFolderOptions{Name: "Retried", Params: Params{IdempotencyKey: "key-1"}})
	if err != nil || h.last().Header.Get("Idempotency-Key") != "key-1" || folder.LastResponse == nil || folder.LastResponse.IdempotencyKey != "key-1" {
		t.Fatal(folder, err)
	}
	if _, err = c.Assets.Retrieve(ctx, RetrieveAssetOptions{AssetID: "a", Params: Params{Timeout: -time.Second}}); CodeOf(err) != CodeSDKInvalidArgument {
		t.Fatal(err)
	}
}

func TestLastResponseHoldsTheResponse(t *testing.T) {
	c, h := setup(t)
	h.header = http.Header{"X-Request-Id": {"req_9"}}
	asset, err := c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "a"})
	if err != nil || asset.LastResponse == nil || asset.LastResponse.StatusCode != 200 || asset.LastResponse.RequestID != "req_9" || asset.LastResponse.Header.Get("X-Request-Id") != "req_9" {
		t.Fatal(asset, err)
	}
	h.result = JSON{"items": []JSON{{"id": "f"}}, "ancestors": []JSON{}, "hasMore": false, "nextCursor": nil}
	page, err := c.Folders.List(context.Background(), ListFoldersOptions{})
	if err != nil || page.LastResponse == nil || page.LastResponse.RequestID != "req_9" || page.Items[0].LastResponse != nil {
		t.Fatal(page, err)
	}
}

func TestUploadTimeoutBoundsBinaryUploadsOnly(t *testing.T) {
	hang := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		if r.Header.Get("Content-Type") == "application/json" {
			return &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(`{"id":"a"}`)), Request: r}, nil
		}
		<-r.Context().Done()
		return nil, r.Context().Err()
	})
	c, err := NewServerClient(Options{APIKey: "key", ProjectID: "p", MaxRetries: Ptr(0), UploadTimeout: 20 * time.Millisecond, HTTPClient: &http.Client{Transport: hang}})
	if err != nil {
		t.Fatal(err)
	}
	// Without the upload deadline, the cancellation ends the call with sdk/cancelled instead.
	ctx, cancel := context.WithCancel(context.Background())
	defer time.AfterFunc(2*time.Second, cancel).Stop()
	_, err = c.Assets.Create(ctx, SubmitAssetOptions{Name: "clip", Content: &Content{Type: "audio/mpeg", Bytes: []byte("ID3")}})
	if CodeOf(err) != CodeSDKTimeout {
		t.Fatal("binary upload not bounded", err)
	}
	if _, err = c.Assets.Create(context.Background(), SubmitAssetOptions{Name: "note", Content: &Content{Type: "text/plain", PlainText: Ptr("hi")}}); err != nil {
		t.Fatal(err)
	}
	if _, err = NewServerClient(Options{APIKey: "key", ProjectID: "p", UploadTimeout: -time.Second}); CodeOf(err) != CodeSDKInvalidConfig {
		t.Fatal(err)
	}
}

// GetAssetInfo reads {url}/info without the API key, with the URL's viewer claims unless the
// options give others, and reports a CDN refusal by its code.
func TestGetAssetInfoKeepsOrReplacesTheURLsClaims(t *testing.T) {
	info := `{"id":"asset-1","projectId":"project-1","type":"image","externalUrl":null,"content":{"format":"image/png","width":4,"height":3,"durationSeconds":null,"pageCount":null,"rendered":null,"preview":null,"hls":null},"availability":"age-restricted"}`
	transport := &scriptedTransport{responses: []scriptedResponse{
		{Body: json.RawMessage(info)},
		{Body: json.RawMessage(info)},
		{Status: 403, Body: json.RawMessage(`{"code":"signed-url/expired","message":"The signed URL has expired"}`), Headers: map[string]string{"content-type": "application/json"}},
	}}
	c, err := NewServerClient(Options{APIKey: "key", ProjectID: "project-1", MaxRetries: Ptr(0), HTTPClient: &http.Client{Transport: transport}})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	assetURL := "https://cdn.calmlens.com/v1/assets/project-1/sig_00/?viewerClaims=" + url.QueryEscape(`{"region":"DE","ageConfirmed":false}`)
	got, err := c.CDN.GetAssetInfo(ctx, assetURL, GetAssetInfoOptions{})
	if err != nil || got.Availability != AssetAvailabilityAgeRestricted || got.Content.Width == nil || *got.Content.Width != 4 {
		t.Fatal(got, err)
	}
	if _, err = c.CDN.GetAssetInfo(ctx, assetURL, GetAssetInfoOptions{ViewerClaims: &ViewerClaims{AgeConfirmed: Ptr(true)}}); err != nil {
		t.Fatal(err)
	}
	_, err = c.CDN.GetAssetInfo(ctx, "https://cdn.calmlens.com/v1/assets/project-1/sig_00", GetAssetInfoOptions{})
	if CodeOf(err) != CodeSignedURLExpired {
		t.Fatal(err)
	}
	want := []string{
		"/v1/assets/project-1/sig_00/info?viewerClaims=" + url.QueryEscape(`{"region":"DE"}`),
		"/v1/assets/project-1/sig_00/info?viewerClaims=" + url.QueryEscape(`{"ageConfirmed":true}`),
		"/v1/assets/project-1/sig_00/info",
	}
	for i, request := range transport.received {
		if got := request.url.RequestURI(); got != want[i] || request.header.Get("X-Api-Key") != "" {
			t.Errorf("request %d: %s with key %q, want %s without a key", i+1, got, request.header.Get("X-Api-Key"), want[i])
		}
	}
	if _, err = c.CDN.GetAssetInfo(ctx, "/assets/project-1/asset-1", GetAssetInfoOptions{}); CodeOf(err) != CodeSDKInvalidArgument {
		t.Fatal("relative URL:", err)
	}
}
