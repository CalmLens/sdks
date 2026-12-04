package calmlens

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"reflect"
	"strings"
	"testing"
)

const mib = 1 << 20

// fileOf returns distinct bytes, so a part sent from the wrong offset shows.
func fileOf(length int) []byte {
	out := make([]byte, length)
	for i := range out {
		out[i] = byte(i * 7 % 251)
	}
	return out
}

func uploadReply(status string, parts any) reply {
	return reply{status: 200, result: JSON{"id": "asset-1", "upload": JSON{"status": status, "partsReceived": parts}}}
}

func apiErrorReply(code ErrorCode, status int, details JSON) reply {
	return reply{status: status, result: JSON{"code": code, "message": code, "requestId": "req", "details": details}}
}

// splitClient is a scripted client that splits content over partSize bytes.
func splitClient(t *testing.T, partSize int64, replies ...reply) (*ServerClient, *harness) {
	t.Helper()
	c, h := setup(t)
	c.options.PartSizeBytes = partSize
	c.maxRetries = 1
	h.next = replies
	return c, h
}

func sentQuery(h *harness, name string) []string {
	var values []string
	for _, call := range h.calls {
		values = append(values, call.URL.Query().Get(name))
	}
	return values
}

func sentKeys(h *harness) []string {
	var keys []string
	for _, call := range h.calls {
		keys = append(keys, call.Header.Get("Idempotency-Key"))
	}
	return keys
}

func equal(t *testing.T, name string, got, want []string) {
	t.Helper()
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Fatalf("%s = %q, want %q", name, got, want)
	}
}

// Check the metadata-only lookup before inspecting the actual upload requests.
func checkAndRemoveResumeProbe(t *testing.T, h *harness) {
	t.Helper()
	if h.calls[0].Header.Get("Idempotency-Replay-Only") != "true" {
		t.Fatal("missing resume probe")
	}
	_, _, file := h.form(t, 0)
	if len(file) != 0 {
		t.Fatalf("resume probe sent %d file bytes", len(file))
	}
	h.calls, h.bodies = h.calls[1:], h.bodies[1:]
}

func TestContentLargerThanPartSizeIsSentInPartsWithDerivedKeys(t *testing.T) {
	c, h := splitClient(t, 5*mib, uploadReply("uploading", 1), uploadReply("uploading", 2), uploadReply("completed", nil))
	file := fileOf(11 * mib)
	asset, err := c.Assets.Classify(context.Background(), SubmitAssetOptions{Name: "clip.mp4", ExternalID: Ptr("a clip"), AuthorID: Ptr("user-2"), Context: &ModerationContext{Items: []ModerationContextItem{{AssetID: "asset-earlier"}}}, Content: &Content{Type: "video/mp4", Bytes: file}, Params: Params{IdempotencyKey: "upload-1"}})
	if err != nil || asset.Upload.Status != "completed" {
		t.Fatal(asset, err)
	}
	// A fresh key sends part 1 at once, with no progress check first.
	for _, call := range h.calls {
		if call.Header.Get("Idempotency-Replay-Only") != "" {
			t.Fatal("a fresh upload checked the API's progress")
		}
	}
	var paths []string
	for _, call := range h.calls {
		paths = append(paths, call.URL.EscapedPath())
	}
	equal(t, "paths", paths, []string{"/v1/projects/p%20%2F%3F/assets", "/v1/assets/asset-1/part", "/v1/assets/asset-1/part"})
	equal(t, "keys", sentKeys(h), []string{"upload-1", "upload-1:part-2", "upload-1:part-3"})
	equal(t, "partNumber", sentQuery(h, "partNumber"), []string{"1", "2", "3"})
	equal(t, "isFinal", sentQuery(h, "isFinal"), []string{"false", "false", "true"})
	equal(t, "sizeInBytes", sentQuery(h, "sizeInBytes"), []string{"5242880", "5242880", "1048576"})
	equal(t, "totalSizeInBytes", sentQuery(h, "totalSizeInBytes"), []string{"11534336", "", ""})
	// Whether to wait goes with the first part, which saves it for the upload.
	equal(t, "wait", sentQuery(h, "wait"), []string{"true", "", ""})
	// The first part is a form carrying the asset's fields; later parts are the raw bytes.
	options, fileType, first := h.form(t, 0)
	if h.calls[0].Header.Get("X-CalmLens-Upload") != "part" || fileType != "video/mp4" || !reflect.DeepEqual(options, JSON{"name": "clip.mp4", "externalId": "a clip", "authorId": "user-2", "context": map[string]any{"items": []any{map[string]any{"assetId": "asset-earlier"}}}}) {
		t.Fatal(h.calls[0].Header, options, fileType)
	}
	for i := range h.calls {
		h.transportQuery(t, i)
	}
	if !bytes.Equal(bytes.Join(append([][]byte{first}, h.bodies[1:]...), nil), file) {
		t.Fatal("the parts do not join into the file")
	}
}

// onlySeeker hides bytes.Reader's ReadAt, as a file wrapper might.
type onlySeeker struct{ io.ReadSeeker }

func TestADroppedPartIsRetriedWithItsKeyAndAPartTheAPIHasIsSkipped(t *testing.T) {
	c, h := splitClient(t, 5*mib,
		uploadReply("uploading", 1),
		reply{err: errors.New("connection reset")},
		uploadReply("uploading", 2),
		// Part 3's response was lost before: the API asks for part 4.
		apiErrorReply(CodeInvalidUploadPartNumber, 409, JSON{"expectedPartNumber": 4, "receivedPartNumber": 3}),
		uploadReply("completed", nil),
	)
	file := fileOf(16 * mib)
	size := int64(len(file))
	reader := bytes.NewReader(append([]byte("skipped"), file...))
	if _, err := reader.Seek(7, io.SeekStart); err != nil {
		t.Fatal(err)
	}
	asset, err := c.Assets.Create(context.Background(), SubmitAssetOptions{Name: "report.pdf", Content: &Content{Type: "application/pdf", Data: onlySeeker{reader}, SizeInBytes: &size}, Params: Params{IdempotencyKey: "upload-2"}})
	if err != nil || asset.Upload.Status != "completed" {
		t.Fatal(asset, err)
	}
	equal(t, "keys", sentKeys(h), []string{"upload-2", "upload-2:part-2", "upload-2:part-2", "upload-2:part-3", "upload-2:part-4"})
	equal(t, "isFinal", sentQuery(h, "isFinal"), []string{"false", "false", "false", "false", "true"})
	if !bytes.Equal(h.bodies[1], file[5*mib:10*mib]) || !bytes.Equal(h.bodies[2], h.bodies[1]) || !bytes.Equal(h.bodies[4], file[15*mib:]) {
		t.Fatal("a part was read from the wrong offset")
	}
}

func TestARepeatedCallAfterAFailedPartChecksProgressAndSendsOnlyMissingParts(t *testing.T) {
	c, h := splitClient(t, 5*mib, uploadReply("uploading", 1), apiErrorReply(CodeInvalidUploadPayload, 400, JSON{}))
	file := fileOf(16 * mib)
	options := SubmitAssetOptions{Name: "report.pdf", Content: &Content{Type: "application/pdf", Bytes: file}, Params: Params{IdempotencyKey: "resume"}}
	if _, err := c.Assets.Create(context.Background(), options); CodeOf(err) != CodeInvalidUploadPayload {
		t.Fatal(err)
	}
	// The progress check finds parts 1 to 3 recorded, so only part 4 goes.
	h.calls, h.bodies, h.next = nil, nil, []reply{uploadReply("uploading", 3), uploadReply("completed", nil)}
	asset, err := c.Assets.Create(context.Background(), options)
	if err != nil || asset.Upload.Status != "completed" {
		t.Fatal(asset, err)
	}
	checkAndRemoveResumeProbe(t, h)
	equal(t, "part numbers", sentQuery(h, "partNumber"), []string{"4"})
	if !bytes.Equal(h.bodies[0], file[15*mib:]) {
		t.Fatal("resume sent bytes from the wrong offset")
	}
	// The finished upload is forgotten: the same key again starts with part 1.
	h.calls, h.bodies, h.next = nil, nil, []reply{uploadReply("completed", nil)}
	if _, err = c.Assets.Create(context.Background(), options); err != nil {
		t.Fatal(err)
	}
	if len(h.calls) != 1 || h.calls[0].Header.Get("Idempotency-Replay-Only") != "" || len(h.bodies[0]) < 5*mib {
		t.Fatal("a finished upload's key still checked progress")
	}
}

func TestAFinalPartThatFindsTheUploadCompletedReadsTheAssetBack(t *testing.T) {
	c, h := splitClient(t, DefaultPartSizeBytes,
		uploadReply("uploading", 1),
		apiErrorReply(CodeUploadNotOpen, 409, JSON{}),
		uploadReply("completed", nil),
	)
	asset, err := c.Assets.Create(context.Background(), SubmitAssetOptions{Name: "clip.mp4", Content: &Content{Type: "video/mp4", Bytes: fileOf(9 * mib)}})
	if err != nil || asset.Upload.Status != "completed" {
		t.Fatal(asset, err)
	}
	if len(h.calls) != 3 || h.calls[2].Method != http.MethodGet || h.calls[2].URL.Path != "/v1/assets/asset-1" {
		t.Fatal(h.calls)
	}
	// Without a caller's key, the parts share a generated one.
	if keys := sentKeys(h); keys[1] != keys[0]+":part-2" {
		t.Fatal(keys)
	}
}

func TestContentOfOnePartAndStreamsGoInOneRequest(t *testing.T) {
	c, h := splitClient(t, DefaultPartSizeBytes)
	ctx := context.Background()
	if _, err := c.Assets.Create(ctx, SubmitAssetOptions{Name: "exact.pdf", Content: &Content{Type: "application/pdf", Bytes: fileOf(8 * mib)}}); err != nil {
		t.Fatal(err)
	}
	stream := fileOf(9 * mib)
	size := int64(len(stream))
	if _, err := c.Assets.Create(ctx, SubmitAssetOptions{Name: "stream.pdf", Content: &Content{Type: "application/pdf", Data: io.MultiReader(bytes.NewReader(stream)), SizeInBytes: &size}}); err != nil {
		t.Fatal(err)
	}
	equal(t, "partNumber", sentQuery(h, "partNumber"), []string{"", ""})
	if _, _, exact := h.form(t, 0); len(exact) != 8*mib {
		t.Fatal("content was not sent whole")
	}
	if _, _, streamed := h.form(t, 1); !bytes.Equal(streamed, stream) {
		t.Fatal("content was not sent whole")
	}
}

func TestPartSizeAndSplitUploadLimits(t *testing.T) {
	for _, size := range []int64{MinPartSizeBytes - 1, MaxPartSizeBytes + 1, -1} {
		if _, err := NewServerClient(Options{APIKey: "key", ProjectID: "p", PartSizeBytes: size}); CodeOf(err) != CodeSDKInvalidConfig {
			t.Fatal(size, err)
		}
	}
	c, h := splitClient(t, DefaultPartSizeBytes)
	ctx := context.Background()
	_, err := c.Assets.Create(ctx, SubmitAssetOptions{Name: "clip.mp4", Content: &Content{Type: "video/mp4", Bytes: fileOf(9 * mib)}, Params: Params{IdempotencyKey: strings.Repeat("k", 241)}})
	if CodeOf(err) != CodeSDKInvalidArgument {
		t.Fatal(err)
	}
	// An image over 20 MiB cannot be sent at all; one over 10 MiB can, in parts.
	if _, err = c.Assets.Create(ctx, SubmitAssetOptions{Name: "huge.png", Content: &Content{Type: "image/png", Bytes: fileOf(21 * mib)}}); CodeOf(err) != CodeUploadTooLarge {
		t.Fatal(err)
	}
	if len(h.calls) != 0 {
		t.Fatal("sent", len(h.calls))
	}
	h.next = []reply{uploadReply("uploading", 1), uploadReply("completed", nil)}
	if _, err = c.Assets.Create(ctx, SubmitAssetOptions{Name: "large.png", Content: &Content{Type: "image/png", Bytes: fileOf(15 * mib)}}); err != nil {
		t.Fatal(err)
	}
	equal(t, "partNumber", sentQuery(h, "partNumber"), []string{"1", "2"})
}

func TestMultipartResumeOfCompletedUploadSendsNoFileBytes(t *testing.T) {
	c, h := splitClient(t, 5*mib, uploadReply("uploading", 1), uploadReply("uploading", 2), apiErrorReply(CodeInvalidUploadPayload, 400, JSON{}))
	options := SubmitAssetOptions{Name: "report.pdf", Content: &Content{Type: "application/pdf", Bytes: fileOf(11 * mib)}, Params: Params{IdempotencyKey: "finished"}}
	if _, err := c.Assets.Create(context.Background(), options); CodeOf(err) != CodeInvalidUploadPayload {
		t.Fatal(err)
	}
	h.calls, h.bodies, h.next = nil, nil, []reply{uploadReply("completed", nil)}
	asset, err := c.Assets.Create(context.Background(), options)
	if err != nil || asset.ID != "asset-1" || asset.Upload.Status != "completed" {
		t.Fatal(asset, err)
	}
	checkAndRemoveResumeProbe(t, h)
	if len(h.calls) != 0 {
		t.Fatalf("completed upload sent %d more requests", len(h.calls))
	}
}

func TestTheClientRemembersOnlyTheMostRecentUnfinishedUploads(t *testing.T) {
	unfinished := newUnfinishedUploads()
	for i := range maxUnfinishedUploads + 1 {
		unfinished.add(fmt.Sprint("key-", i))
	}
	if unfinished.has("key-0") || !unfinished.has("key-1") || !unfinished.has(fmt.Sprint("key-", maxUnfinishedUploads)) {
		t.Fatal("the oldest key was kept or a recent one dropped")
	}
	unfinished.remove("key-1")
	if unfinished.has("key-1") {
		t.Fatal("a finished upload's key was kept")
	}
}
