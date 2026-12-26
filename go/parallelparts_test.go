package calmlens

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"testing"
)

// partsAPI answers one upload as the API does for parallelParts: parts arrive in any order, and
// the one that makes the file whole completes it.
type partsAPI struct {
	t        *testing.T
	mu       sync.Mutex
	arrived  sync.Cond
	total    int
	partSize int
	parts    map[int][]byte
	sums     map[int]string
	sent     []int
	keys     map[int]string
	listed   int
	waiting  int
	// together holds each later part until this many have arrived at once.
	together int
	// refuse is the part answered with an error instead of being stored.
	refuse int
}

func newPartsAPI(t *testing.T, total, partSize int) (*ServerClient, *partsAPI) {
	api := &partsAPI{t: t, total: total, partSize: partSize, parts: map[int][]byte{}, sums: map[int]string{}, keys: map[int]string{}}
	api.arrived.L = &api.mu
	client, err := NewServerClient(Options{APIKey: "key", ProjectID: "p", PartSizeBytes: int64(partSize), HTTPClient: &http.Client{Transport: api}})
	if err != nil {
		t.Fatal(err)
	}
	return client, api
}

func (a *partsAPI) count() int { return (a.total + a.partSize - 1) / a.partSize }

func (a *partsAPI) asset() JSON {
	upload := JSON{"status": "uploading", "partsReceived": len(a.parts), "expiresAt": 1}
	if len(a.parts) == a.count() {
		upload = JSON{"status": "completed", "partsReceived": nil, "expiresAt": nil}
	}
	return JSON{"id": "asset-1", "upload": upload}
}

func (a *partsAPI) RoundTrip(r *http.Request) (*http.Response, error) {
	var body []byte
	if r.Body != nil {
		body, _ = io.ReadAll(r.Body)
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	reply := func(status int, value any) (*http.Response, error) {
		data, err := json.Marshal(value)
		if err != nil {
			a.t.Error(err)
		}
		return &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(bytes.NewReader(data)), Request: r}, nil
	}
	if r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/parts") {
		a.listed++
		parts := []JSON{}
		for n := range a.parts {
			parts = append(parts, JSON{"partNumber": n, "sizeInBytes": len(a.parts[n]), "sha256": a.sums[n]})
		}
		return reply(200, JSON{"assetId": "asset-1", "parallel": true, "parts": parts})
	}
	if r.Method == http.MethodGet || r.Header.Get("Idempotency-Replay-Only") == "true" {
		return reply(200, a.asset())
	}
	q := r.URL.Query()
	n, _ := strconv.Atoi(q.Get("partNumber"))
	if n == 1 {
		if q.Get("parallelParts") != "true" {
			a.t.Error("the upload was not started with parallelParts")
		}
		// The first part travels in a form.
		at := bytes.Index(body, []byte("video/mp4\r\n\r\n")) + len("video/mp4\r\n\r\n")
		body = body[at : at+a.partSize]
	} else {
		a.waiting++
		a.arrived.Broadcast()
		for a.waiting < a.together {
			a.arrived.Wait()
		}
	}
	if sum, _ := sha256Hex(bytes.NewReader(body)); sum != q.Get("sha256") {
		a.t.Errorf("part %d was sent with the checksum %q", n, q.Get("sha256"))
	}
	if n == a.refuse {
		return reply(400, JSON{"code": CodeUploadChecksumMismatch, "details": JSON{"scope": "part"}})
	}
	a.sent = append(a.sent, n)
	a.parts[n], a.sums[n], a.keys[n] = body, q.Get("sha256"), r.Header.Get("Idempotency-Key")
	return reply(200, a.asset())
}

func (a *partsAPI) stored() []byte {
	var file []byte
	for n := 1; n <= a.count(); n++ {
		file = append(file, a.parts[n]...)
	}
	return file
}

func TestLaterPartsAreSentTogetherWithTheirChecksums(t *testing.T) {
	file := fileOf(27 * mib)
	c, api := newPartsAPI(t, len(file), 5*mib)
	// Parts 2 to 5 are answered only once all four are waiting.
	api.together = 4
	asset, err := c.Assets.Create(context.Background(), SubmitAssetOptions{Name: "clip.mp4", Content: &Content{Type: "video/mp4", Data: onlySeeker{bytes.NewReader(file)}}, Params: Params{IdempotencyKey: "together"}})
	if err != nil || asset.Upload.Status != UploadStatusCompleted {
		t.Fatal(asset, err)
	}
	if !bytes.Equal(api.stored(), file) {
		t.Fatal("the parts do not join into the file")
	}
	if api.keys[1] != "together" || api.keys[6] != "together:part-6" {
		t.Fatal(api.keys)
	}
}

func TestAResumedUploadListsItsPartsAndSendsOnlyTheMissingOnes(t *testing.T) {
	file := fileOf(27 * mib)
	c, api := newPartsAPI(t, len(file), 5*mib)
	api.refuse = 3
	options := SubmitAssetOptions{Name: "clip.mp4", Content: &Content{Type: "video/mp4", Bytes: file}, Params: Params{IdempotencyKey: "resume"}}
	if _, err := c.Assets.Create(context.Background(), options); CodeOf(err) != CodeUploadChecksumMismatch {
		t.Fatal(err)
	}
	if api.listed != 0 {
		t.Fatal("a fresh upload listed its parts")
	}
	had := map[int]bool{}
	for n := range api.parts {
		had[n] = true
	}
	api.refuse, api.sent = 0, nil
	asset, err := c.Assets.Create(context.Background(), options)
	if err != nil || asset.Upload.Status != UploadStatusCompleted {
		t.Fatal(asset, err)
	}
	if len(api.sent) != 6-len(had) || !bytes.Equal(api.stored(), file) {
		t.Fatal("sent", api.sent, "after", had)
	}
	for _, n := range api.sent {
		if had[n] {
			t.Fatal("sent part", n, "again")
		}
	}
}

func TestChecksumsAndParallelPartsOnUploadsSentByHand(t *testing.T) {
	c, h := setup(t)
	h.result = JSON{"id": "asset-1", "upload": JSON{"status": "uploading", "expiresAt": 5}}
	ctx := context.Background()
	total := int64(7)
	asset, err := c.Assets.Create(ctx, SubmitAssetOptions{Name: "a", Part: &Content{Type: "image/png", Bytes: []byte("first"), PartNumber: 1, SHA256: "aa"}, TotalSizeInBytes: &total, TotalSHA256: "bb", ParallelParts: true})
	if err != nil || *asset.Upload.ExpiresAt != 5 {
		t.Fatal(asset, err)
	}
	q := h.last().URL.Query()
	if q.Get("sha256") != "aa" || q.Get("totalSha256") != "bb" || q.Get("parallelParts") != "true" {
		t.Fatal(h.last().URL)
	}
	if _, err = c.Assets.UploadPart(ctx, UploadAssetPartOptions{AssetID: "asset-1", Part: Content{Bytes: []byte("ab"), PartNumber: 2, SHA256: "cc"}}); err != nil || h.last().URL.Query().Get("sha256") != "cc" {
		t.Fatal(h.last().URL, err)
	}
	if _, err = c.Assets.Create(ctx, SubmitAssetOptions{Name: "a", Content: &Content{Type: "image/png", Bytes: []byte("whole"), SHA256: "dd"}}); err != nil || h.last().URL.Query().Get("sha256") != "dd" {
		t.Fatal(h.last().URL, err)
	}
	sent := len(h.calls)
	for _, options := range []SubmitAssetOptions{
		{Name: "a", Content: &Content{Type: "image/png", Bytes: []byte("whole")}, ParallelParts: true},
		{Name: "a", Content: &Content{Type: "text/plain", PlainText: Ptr("text"), SHA256: "dd"}},
	} {
		if _, err = c.Assets.Create(ctx, options); CodeOf(err) != CodeSDKInvalidArgument {
			t.Fatal(err)
		}
	}
	if len(h.calls) != sent {
		t.Fatal("a refused upload was sent")
	}
}
