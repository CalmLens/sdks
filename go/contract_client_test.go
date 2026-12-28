package calmlens

// Replays the shared fixtures that drive the real client through a scripted HTTP transport
// (format in packages/sdk-contract/README.md): requests.json, paths.json, errors.json,
// client-cases.json and surface.json's defaults. Each fixture case is its own subtest.

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"net/url"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"calmlens.com/go/calmlens/internal/fixtures"
)

// scriptedResponse is one canned answer of a fixture.
type scriptedResponse struct {
	Status         int               `json:"status"`
	Headers        map[string]string `json:"headers"`
	Body           json.RawMessage   `json:"body"`
	BodyText       *string           `json:"bodyText"`
	BodyBase64     *string           `json:"bodyBase64"`
	TransportError bool              `json:"transportError"`
	Hang           bool              `json:"hang"`
}

// recordedRequest is a request the scripted transport received.
type recordedRequest struct {
	method string
	url    *url.URL
	header http.Header
	body   []byte
}

// scriptedTransport answers requests with responses in order and records them. cancel runs
// once cancelAfter requests have been sent.
type scriptedTransport struct {
	responses   []scriptedResponse
	cancelAfter int
	cancel      context.CancelFunc
	mu          sync.Mutex
	received    []recordedRequest
}

var errConnectionReset = errors.New("connection reset by peer")

func (s *scriptedTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	var body []byte
	if req.Body != nil {
		body, _ = io.ReadAll(req.Body)
		req.Body.Close()
	}
	s.mu.Lock()
	s.received = append(s.received, recordedRequest{method: req.Method, url: req.URL, header: req.Header.Clone(), body: body})
	count := len(s.received)
	s.mu.Unlock()
	if count > len(s.responses) {
		return nil, fmt.Errorf("request %d has no scripted response", count)
	}
	scripted := s.responses[count-1]
	if s.cancelAfter == count && s.cancel != nil {
		s.cancel()
	}
	if scripted.Hang {
		<-req.Context().Done()
		return nil, req.Context().Err()
	}
	if scripted.TransportError {
		return nil, errConnectionReset
	}
	return scripted.response(req), nil
}

func (scripted scriptedResponse) response(req *http.Request) *http.Response {
	status := scripted.Status
	if status == 0 {
		status = 200
	}
	var data []byte
	switch {
	case len(scripted.Body) > 0:
		// Compact keeps the fixture's key order, as the JS SDK's JSON.stringify of the body does.
		var compact bytes.Buffer
		_ = json.Compact(&compact, scripted.Body)
		data = compact.Bytes()
	case scripted.BodyBase64 != nil:
		data, _ = base64.StdEncoding.DecodeString(*scripted.BodyBase64)
	case scripted.BodyText != nil:
		data = []byte(*scripted.BodyText)
	}
	header := http.Header{}
	for name, value := range scripted.Headers {
		header.Set(name, value)
	}
	length := int64(len(data))
	if declared, err := strconv.ParseInt(header.Get("Content-Length"), 10, 64); err == nil {
		length = declared
	}
	if req.Method == http.MethodHead || status == http.StatusNoContent {
		data = nil
	}
	return &http.Response{StatusCode: status, Status: strconv.Itoa(status) + " " + http.StatusText(status), Proto: "HTTP/1.1", ProtoMajor: 1, ProtoMinor: 1,
		Header: header, Body: io.NopCloser(bytes.NewReader(data)), ContentLength: length, Request: req}
}

// fixtureArgs decodes a fixture's JavaScript-style arguments, resolving the $bytes, $stream and
// $fill markers, into Go values.
type fixtureArgs map[string]any

func decodeArgs(t *testing.T, raw json.RawMessage) fixtureArgs {
	t.Helper()
	args := fixtureArgs{}
	if len(raw) > 0 && string(raw) != "null" {
		if err := json.Unmarshal(raw, &args); err != nil {
			t.Fatal(err)
		}
	}
	return args
}

// into decodes the arguments into a Go option struct; field names match case-insensitively.
func into[T any](t *testing.T, args fixtureArgs) T {
	t.Helper()
	data, err := json.Marshal(args)
	if err != nil {
		t.Fatal(err)
	}
	var v T
	if err = json.Unmarshal(data, &v); err != nil {
		t.Fatalf("decode %s into %T: %v", data, v, err)
	}
	// A client case step's requestOptions are the call's Params.
	if stepParams != nil {
		if field := reflect.ValueOf(&v).Elem().FieldByName("Params"); field.IsValid() && field.Type() == reflect.TypeFor[Params]() {
			field.Set(reflect.ValueOf(*stepParams))
			stepParamsUsed = true
		}
	}
	return v
}

// stepStopAfter is the current client case step's stopAfter: an iterator step stops consuming
// after that many items, as a caller breaking out of its loop does (0 for all of them).
var stepStopAfter int

// stopped reports whether an iterator step has consumed stepStopAfter items.
func stopped(consumed int) bool { return stepStopAfter > 0 && consumed >= stepStopAfter }

// stepParams are the current client case step's requestOptions, which into gives the options it
// decodes; stepParamsUsed records that a call took them.
var (
	stepParams     *Params
	stepParamsUsed bool
)

// requestParams turns a step's requestOptions (JavaScript names) into Params.
func requestParams(t *testing.T, raw json.RawMessage) *Params {
	t.Helper()
	if len(raw) == 0 {
		return nil
	}
	var options map[string]any
	if err := decodeJSON(raw, &options); err != nil {
		t.Fatal(err)
	}
	params := &Params{}
	for key, value := range options {
		switch key {
		case "timeoutMs":
			ms, _ := value.(json.Number).Int64()
			params.Timeout = time.Duration(ms) * time.Millisecond
		case "deadlineMs":
			ms, _ := value.(json.Number).Float64()
			params.Deadline = time.Duration(ms * float64(time.Millisecond))
		case "maxRetries":
			n, _ := value.(json.Number).Int64()
			params.MaxRetries = Ptr(int(n))
		case "idempotencyKey":
			params.IdempotencyKey = value.(string)
		case "headers":
			params.Headers = http.Header{}
			for name, header := range value.(map[string]any) {
				params.Headers.Set(name, header.(string))
			}
		case "extraQuery":
			params.ExtraQuery = url.Values{}
			for name, item := range value.(map[string]any) {
				params.ExtraQuery.Set(name, fmt.Sprint(item))
			}
		case "extraBody":
			params.ExtraBody = value.(map[string]any)
		default:
			t.Fatalf("unknown request option %s", key)
		}
	}
	return params
}

func markerValue(value any, key string) (any, bool) {
	object, ok := value.(map[string]any)
	if !ok {
		return nil, false
	}
	inner, ok := object[key]
	return inner, ok
}

// oneShot is a stream that can be read once and cannot be rewound.
type oneShot struct{ io.Reader }

// fixtureContent decodes a content or part object.
func fixtureContent(t *testing.T, value any) *Content {
	t.Helper()
	object, ok := value.(map[string]any)
	if !ok {
		return nil
	}
	content := &Content{}
	if text, ok := object["type"].(string); ok {
		content.Type = text
	}
	if text, ok := object["plainText"].(string); ok {
		content.PlainText = &text
	}
	if text, ok := object["base64"].(string); ok {
		content.Base64 = &text
	}
	for _, key := range []string{"uint8Array", "buffer"} {
		if raw, ok := object[key]; ok {
			content.Bytes = fixtureBytes(t, raw)
		}
	}
	if raw, ok := object["data"]; ok {
		encoded, _ := markerValue(raw, "$stream")
		data, err := base64.StdEncoding.DecodeString(encoded.(string))
		if err != nil {
			t.Fatal(err)
		}
		content.Data = oneShot{bytes.NewReader(data)}
	}
	if size, ok := object["sizeInBytes"].(float64); ok {
		content.SizeInBytes = Ptr(int64(size))
	}
	if part, ok := object["partNumber"].(float64); ok {
		content.PartNumber = int(part)
	}
	if final, ok := object["isFinal"].(bool); ok {
		content.IsFinal = final
	}
	return content
}

func fixtureBytes(t *testing.T, value any) []byte {
	t.Helper()
	if encoded, ok := markerValue(value, "$bytes"); ok {
		data, err := base64.StdEncoding.DecodeString(encoded.(string))
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	if fill, ok := markerValue(value, "$fill"); ok {
		spec := fill.(map[string]any)
		return bytes.Repeat([]byte{byte(spec["byte"].(float64))}, int(spec["length"].(float64)))
	}
	t.Fatalf("unknown byte marker %v", value)
	return nil
}

// fixtureCreateBundle maps createBundle's arguments: the bundle's fields, and sub-assets whose content
// fixtureContent reads.
func fixtureCreateBundle(t *testing.T, args fixtureArgs) CreateBundleOptions {
	t.Helper()
	plain := fixtureArgs{}
	for key, value := range args {
		if key != "subAssets" {
			plain[key] = value
		}
	}
	options := into[CreateBundleOptions](t, plain)
	if key, ok := args["idempotencyKey"].(string); ok {
		options.IdempotencyKey = key
	}
	subAssets, _ := args["subAssets"].([]any)
	for _, value := range subAssets {
		fields := fixtureArgs{}
		for key, field := range value.(map[string]any) {
			if key != "content" {
				fields[key] = field
			}
		}
		data, err := json.Marshal(fields)
		if err != nil {
			t.Fatal(err)
		}
		var subAsset BundleSubAsset
		if err := json.Unmarshal(data, &subAsset); err != nil {
			t.Fatalf("decode %s into BundleSubAsset: %v", data, err)
		}
		subAsset.Content = fixtureContent(t, value.(map[string]any)["content"])
		options.SubAssets = append(options.SubAssets, subAsset)
	}
	return options
}

func fixtureSubmit(t *testing.T, args fixtureArgs) SubmitAssetOptions {
	t.Helper()
	plain := fixtureArgs{}
	for key, value := range args {
		if key != "content" && key != "part" {
			plain[key] = value
		}
	}
	options := into[SubmitAssetOptions](t, plain)
	options.Content, options.Part = fixtureContent(t, args["content"]), fixtureContent(t, args["part"])
	if key, ok := args["idempotencyKey"].(string); ok {
		options.IdempotencyKey = key
	}
	return options
}

// fixtureTransform maps a fixture transform (a selector string or structured options) to
// Transform or TransformOptions. Structured values pass through as decoded, so invalid shapes
// such as arrays reach the SDK's own checks.
func fixtureTransform(value any) (string, any) {
	if text, ok := value.(string); ok {
		return text, nil
	}
	return "", value
}

func fixtureCDN(t *testing.T, args fixtureArgs) CDNAssetURLOptions {
	t.Helper()
	options := CDNAssetURLOptions{}
	if claims, ok := args["viewerClaims"]; ok {
		data, _ := json.Marshal(claims)
		options.ViewerClaims = &ViewerClaims{}
		if err := json.Unmarshal(data, options.ViewerClaims); err != nil {
			t.Fatal(err)
		}
	}
	options.ProjectID, _ = args["projectId"].(string)
	options.AssetID, _ = args["assetId"].(string)
	options.ExternalID, _ = args["externalId"].(string)
	resource, _ := args["resource"].(string)
	options.Resource = CDNResource(resource)
	options.Lens, _ = args["lens"].(string)
	options.Transform, options.TransformOptions = fixtureTransform(args["transform"])
	return options
}

// fixtureCall is an operation's result: a typed value, or the collected items of an iterator
// (with partial holding what was yielded before a failure).
type fixtureCall struct {
	result  any
	partial any
	// response is a raw request's LastResponse.
	response *APIResponse
}

// invoke runs a request-fixture operation with JavaScript-style arguments.
func invoke(t *testing.T, ctx context.Context, c *ServerClient, operation string, args fixtureArgs) (fixtureCall, error) {
	t.Helper()
	one := func(result any, err error) (fixtureCall, error) { return fixtureCall{result: result}, err }
	switch operation {
	case "request":
		options := into[RequestOptions](t, fixtureArgs{})
		options.Method, _ = args["method"].(string)
		options.Path, _ = args["path"].(string)
		options.Body = args["body"]
		if query, ok := args["query"].(map[string]any); ok {
			options.Query = url.Values{}
			for name, value := range query {
				options.Query.Set(name, fmt.Sprint(value))
			}
		}
		if headers, ok := args["headers"].(map[string]any); ok {
			if options.Headers == nil {
				options.Headers = http.Header{}
			}
			for name, value := range headers {
				options.Headers.Set(name, value.(string))
			}
		}
		response, err := c.Request(ctx, options)
		if err != nil {
			return fixtureCall{}, err
		}
		return fixtureCall{result: json.RawMessage(response.Body), response: response.LastResponse}, nil
	case "assets.create":
		return one(c.Assets.Create(ctx, fixtureSubmit(t, args)))
	case "assets.classify":
		return one(c.Assets.Classify(ctx, fixtureSubmit(t, args)))
	case "text.classify":
		options := into[ClassifyTextOptions](t, args)
		if key, ok := args["idempotencyKey"].(string); ok {
			options.IdempotencyKey = key
		}
		return one(c.Text.Classify(ctx, options))
	case "assets.retrieve":
		options := into[RetrieveAssetOptions](t, args)
		options.WaitTimeout *= time.Second // The shared fixture records whole seconds.
		return one(c.Assets.Retrieve(ctx, options))
	case "assets.retrieveByExternalId":
		return one(c.Assets.RetrieveByExternalID(ctx, into[RetrieveAssetByExternalIDOptions](t, args)))
	case "assets.update":
		return one(c.Assets.Update(ctx, into[UpdateAssetOptions](t, args)))
	case "assets.move":
		return one(c.Assets.Move(ctx, into[MoveAssetOptions](t, args)))
	case "assets.list":
		return one(c.Assets.List(ctx, into[ListAssetsOptions](t, args)))
	case "assets.listChildren":
		return one(c.Assets.ListChildren(ctx, into[ListAssetChildrenOptions](t, args)))
	case "assets.listVersions":
		return one(c.Assets.ListVersions(ctx, into[ListAssetVersionsOptions](t, args)))
	case "assets.findSimilar":
		return one(c.Assets.FindSimilar(ctx, into[FindSimilarAssetsOptions](t, args)))
	case "assets.listTimeline":
		return one(c.Assets.ListTimeline(ctx, into[ListAssetTimelineOptions](t, args)))
	case "assets.search":
		return one(c.Assets.Search(ctx, into[SearchAssetsOptions](t, args)))
	case "assets.uploadPart":
		plain := fixtureArgs{}
		for key, value := range args {
			if key != "part" {
				plain[key] = value
			}
		}
		options := into[UploadAssetPartOptions](t, plain)
		if key, ok := args["idempotencyKey"].(string); ok {
			options.IdempotencyKey = key
		}
		if part := fixtureContent(t, args["part"]); part != nil {
			options.Part = *part
		}
		return one(c.Assets.UploadPart(ctx, options))
	case "cdn.signAssetUrl":
		location := fixtureCDN(t, args)
		options := SignAssetURLOptions{ProjectID: location.ProjectID, AssetID: location.AssetID, ExternalID: location.ExternalID,
			Resource: location.Resource, Lens: location.Lens, Transform: location.Transform, TransformOptions: location.TransformOptions, ViewerClaims: location.ViewerClaims}
		if expiresIn, ok := args["expiresIn"].(float64); ok {
			options.ExpiresIn = int(expiresIn)
		}
		return one(c.CDN.SignAssetURL(options))
	case "assets.classifyFeatures":
		return one(c.Assets.ClassifyFeatures(ctx, into[ClassifyFeaturesOptions](t, args)))
	case "assets.retry":
		return one(c.Assets.Retry(ctx, into[AssetIDOptions](t, args)))
	case "assets.completeBundle":
		return one(c.Assets.CompleteBundle(ctx, into[AssetIDOptions](t, args)))
	case "assets.createBundle":
		return one(c.Assets.CreateBundle(ctx, fixtureCreateBundle(t, args)))
	case "assets.decide":
		options := into[DecideAssetOptions](t, args)
		options.AssetID, _ = args["assetId"].(string)
		return one(c.Assets.Decide(ctx, options))
	case "assets.requestReview":
		options := into[RequestAssetReviewOptions](t, args)
		options.AssetID, _ = args["assetId"].(string)
		return one(c.Assets.RequestReview(ctx, options))
	case "assets.removeContent":
		return one(c.Assets.RemoveContent(ctx, into[AssetIDOptions](t, args)))
	case "assets.delete":
		return one(c.Assets.Delete(ctx, into[DeleteAssetOptions](t, args)))
	case "assets.restore":
		return one(c.Assets.Restore(ctx, into[AssetIDOptions](t, args)))
	case "assets.rollback":
		return one(c.Assets.Rollback(ctx, into[AssetIDOptions](t, args)))
	case "assets.batch":
		return one(c.Assets.Batch(ctx, into[BatchAssetsOptions](t, args)))
	case "assets.waitForDecision":
		options := into[WaitForDecisionOptions](t, fixtureArgs{})
		options.AssetID, _ = args["assetId"].(string)
		if ms, ok := args["timeoutMs"].(float64); ok {
			options.Timeout = Ptr(time.Duration(ms * float64(time.Millisecond)))
		}
		return one(c.Assets.WaitForDecision(ctx, options))
	case "events.list":
		return one(c.Events.List(ctx, into[ListEventsOptions](t, args)))
	case "folders.list":
		return one(c.Folders.List(ctx, into[ListFoldersOptions](t, args)))
	case "folders.create":
		return one(c.Folders.Create(ctx, into[CreateFolderOptions](t, args)))
	case "folders.retrieve":
		return one(c.Folders.Retrieve(ctx, into[FolderIDOptions](t, args)))
	case "folders.update":
		options := into[UpdateFolderOptions](t, args)
		options.FolderID, _ = args["folderId"].(string)
		return one(c.Folders.Update(ctx, options))
	case "folders.move":
		return one(c.Folders.Move(ctx, into[MoveFolderOptions](t, args)))
	case "folders.delete":
		return fixtureCall{}, c.Folders.Delete(ctx, into[FolderIDOptions](t, args))
	case "authors.list":
		return one(c.Authors.List(ctx, into[ListAuthorsOptions](t, args)))
	case "authors.retrieve":
		return one(c.Authors.Retrieve(ctx, into[AuthorIDOptions](t, args)))
	case "authors.update":
		return one(c.Authors.Update(ctx, into[UpdateAuthorOptions](t, args)))
	case "authors.delete":
		return fixtureCall{}, c.Authors.Delete(ctx, into[AuthorIDOptions](t, args))
	case "authors.listSignals":
		return one(c.Authors.ListSignals(ctx, into[ListAuthorSignalsOptions](t, args)))
	case "authors.export":
		return one(c.Authors.Export(ctx, into[AuthorIDOptions](t, args)))
	case "authors.deleteAvatar":
		return one(c.Authors.DeleteAvatar(ctx, into[AuthorIDOptions](t, args)))
	case "authors.updateProfile":
		return one(c.Authors.UpdateProfile(ctx, into[UpdateAuthorProfileOptions](t, args)))
	case "authors.endSessions":
		return fixtureCall{}, c.Authors.EndSessions(ctx, into[AuthorIDOptions](t, args))
	case "domains.list":
		return one(c.Domains.List(ctx, into[ListDomainsOptions](t, args)))
	case "domains.iterate":
		return collect(ctx, c.Domains.ListAll(into[ListDomainsOptions](t, args)))
	case "domains.create":
		return one(c.Domains.Create(ctx, into[CreateDomainOptions](t, args)))
	case "domains.retrieve":
		return one(c.Domains.Retrieve(ctx, into[DomainIDOptions](t, args)))
	case "domains.update":
		return one(c.Domains.Update(ctx, into[UpdateDomainOptions](t, args)))
	case "domains.delete":
		return fixtureCall{}, c.Domains.Delete(ctx, into[DomainIDOptions](t, args))
	case "discussions.import":
		return one(c.Discussions.Import(ctx, into[ImportDiscussionsOptions](t, args)))
	case "sharedPages.list":
		return one(c.SharedPages.List(ctx, into[ListSharedPagesOptions](t, args)))
	case "sharedPages.iterate":
		return collect(ctx, c.SharedPages.ListAll(into[ListSharedPagesOptions](t, args)))
	case "sharedPages.create":
		return one(c.SharedPages.Create(ctx, into[CreateSharedPageOptions](t, args)))
	case "sharedPages.retrieve":
		return one(c.SharedPages.Retrieve(ctx, into[SharedPageIDOptions](t, args)))
	case "sharedPages.update":
		return one(c.SharedPages.Update(ctx, into[UpdateSharedPageOptions](t, args)))
	case "sharedPages.delete":
		return fixtureCall{}, c.SharedPages.Delete(ctx, into[SharedPageIDOptions](t, args))
	case "threads.list":
		return one(c.Threads.List(ctx, into[ListThreadsOptions](t, args)))
	case "threads.iterate":
		return collect(ctx, c.Threads.ListAll(into[ListThreadsOptions](t, args)))
	case "threads.create":
		return one(c.Threads.Create(ctx, into[CreateThreadOptions](t, args)))
	case "threads.retrieve":
		return one(c.Threads.Retrieve(ctx, into[ThreadIDOptions](t, args)))
	case "threads.update":
		return one(c.Threads.Update(ctx, into[UpdateThreadOptions](t, args)))
	case "threads.delete":
		return fixtureCall{}, c.Threads.Delete(ctx, into[ThreadIDOptions](t, args))
	case "posts.list":
		return one(c.Posts.List(ctx, into[ListPostsOptions](t, args)))
	case "posts.iterate":
		return collect(ctx, c.Posts.ListAll(into[ListPostsOptions](t, args)))
	case "posts.retrieve":
		return one(c.Posts.Retrieve(ctx, into[PostIDOptions](t, args)))
	case "posts.update":
		return one(c.Posts.Update(ctx, into[UpdatePostOptions](t, args)))
	case "posts.decide":
		options := into[DecidePostOptions](t, args)
		options.PostID, _ = args["postId"].(string)
		return one(c.Posts.Decide(ctx, options))
	case "hashLists.list":
		return one(c.HashLists.List(ctx, into[ListHashListsOptions](t, args)))
	case "hashLists.retrieve":
		return one(c.HashLists.Retrieve(ctx, into[HashListIDOptions](t, args)))
	case "hashLists.create":
		return one(c.HashLists.Create(ctx, into[CreateHashListOptions](t, args)))
	case "hashLists.update":
		return one(c.HashLists.Update(ctx, into[UpdateHashListOptions](t, args)))
	case "hashLists.delete":
		return fixtureCall{}, c.HashLists.Delete(ctx, into[HashListIDOptions](t, args))
	case "hashLists.listEntries":
		return one(c.HashLists.ListEntries(ctx, into[ListHashListEntriesOptions](t, args)))
	case "hashLists.addEntry":
		return one(c.HashLists.AddEntry(ctx, into[AddHashListEntryOptions](t, args)))
	case "hashLists.removeEntry":
		return fixtureCall{}, c.HashLists.RemoveEntry(ctx, into[HashListEntryIDOptions](t, args))
	case "policies.list":
		return one(c.Policies.List(ctx, into[ListPoliciesOptions](t, args)))
	case "policies.retrieveAssigned":
		return one(c.Policies.RetrieveAssigned(ctx, RetrieveAssignedPolicyOptions{}))
	case "policies.retrieve":
		return one(c.Policies.Retrieve(ctx, into[PolicyIDOptions](t, args)))
	case "policies.create":
		return one(c.Policies.Create(ctx, into[CreatePolicyOptions](t, args)))
	case "policies.update":
		return one(c.Policies.Update(ctx, into[UpdatePolicyOptions](t, args)))
	case "policies.reset":
		return one(c.Policies.Reset(ctx, into[ResetPolicyOptions](t, args)))
	case "policies.upgrade":
		return one(c.Policies.Upgrade(ctx, into[UpgradePolicyOptions](t, args)))
	case "policies.setAutomaticUpdates":
		return one(c.Policies.SetAutomaticUpdates(ctx, into[SetPolicyAutomaticUpdatesOptions](t, args)))
	case "policies.delete":
		return fixtureCall{}, c.Policies.Delete(ctx, into[PolicyIDOptions](t, args))
	case "policies.assign":
		return one(c.Policies.Assign(ctx, into[AssignPolicyOptions](t, args)))
	case "lenses.list":
		return one(c.Lenses.List(ctx, into[ListLensesOptions](t, args)))
	case "lenses.create":
		return one(c.Lenses.Create(ctx, into[CreateLensOptions](t, args)))
	case "lenses.retrieve":
		return one(c.Lenses.Retrieve(ctx, into[LensIDOptions](t, args)))
	case "lenses.update":
		return one(c.Lenses.Update(ctx, into[UpdateLensOptions](t, args)))
	case "lenses.delete":
		return fixtureCall{}, c.Lenses.Delete(ctx, into[LensIDOptions](t, args))
	case "uploaders.list":
		return one(c.Uploaders.List(ctx, into[ListUploadersOptions](t, args)))
	case "uploaders.iterate":
		return collect(ctx, c.Uploaders.ListAll(into[ListUploadersOptions](t, args)))
	case "uploaders.retrieve":
		return one(c.Uploaders.Retrieve(ctx, into[UploaderIDOptions](t, args)))
	case "uploaders.create":
		return one(c.Uploaders.Create(ctx, into[CreateUploaderOptions](t, args)))
	case "uploaders.update":
		return one(c.Uploaders.Update(ctx, into[UpdateUploaderOptions](t, args)))
	case "uploaders.ensure":
		return one(c.Uploaders.Ensure(ctx, into[EnsureUploadersOptions](t, args)))
	case "uploaders.delete":
		return fixtureCall{}, c.Uploaders.Delete(ctx, into[UploaderIDOptions](t, args))
	case "projects.retrieveSettings":
		return one(c.Projects.RetrieveSettings(ctx, RetrieveProjectSettingsOptions{}))
	case "projects.retrieveUsage":
		return one(c.Projects.RetrieveUsage(ctx, into[RetrieveProjectUsageOptions](t, args)))
	case "projects.replaceSettings":
		return one(c.Projects.ReplaceSettings(ctx, into[ReplaceProjectSettingsOptions](t, args)))
	case "projects.updateSettings":
		return one(c.Projects.UpdateSettings(ctx, into[UpdateProjectSettingsOptions](t, args)))
	case "metadataFields.list":
		return one(c.MetadataFields.List(ctx, ListMetadataFieldsOptions{}))
	case "metadataFields.retrieve":
		return one(c.MetadataFields.Retrieve(ctx, into[MetadataFieldIDOptions](t, args)))
	case "metadataFields.create":
		return one(c.MetadataFields.Create(ctx, into[CreateMetadataFieldOptions](t, args)))
	case "metadataFields.update":
		return one(c.MetadataFields.Update(ctx, into[UpdateMetadataFieldOptions](t, args)))
	case "metadataFields.ensure":
		return one(c.MetadataFields.Ensure(ctx, into[EnsureMetadataFieldsOptions](t, args)))
	case "metadataFields.delete":
		return fixtureCall{}, c.MetadataFields.Delete(ctx, into[DeleteMetadataFieldOptions](t, args))
	case "lenses.ensure":
		return one(c.Lenses.Ensure(ctx, into[EnsureLensesOptions](t, args)))
	case "assets.iterate", "assets.iterateChildren", "assets.iterateVersions":
		var it *AssetIterator
		switch operation {
		case "assets.iterate":
			it = c.Assets.ListAll(into[ListAssetsOptions](t, args))
		case "assets.iterateChildren":
			it = c.Assets.ListChildrenAll(into[ListAssetChildrenOptions](t, args))
		default:
			it = c.Assets.ListVersionsAll(into[ListAssetVersionsOptions](t, args))
		}
		return collect(ctx, &it.Iterator)
	case "assets.iterateTimeline":
		return collect(ctx, c.Assets.ListTimelineAll(into[ListAssetTimelineOptions](t, args)))
	case "folders.iterate":
		return collect(ctx, c.Folders.ListAll(into[ListFoldersOptions](t, args)))
	case "hashLists.iterate":
		return collect(ctx, c.HashLists.ListAll(into[ListHashListsOptions](t, args)))
	case "hashLists.iterateEntries":
		return collect(ctx, c.HashLists.ListEntriesAll(into[ListHashListEntriesOptions](t, args)))
	case "policies.iterate":
		return collect(ctx, c.Policies.ListAll(into[ListPoliciesOptions](t, args)))
	case "lenses.iterate":
		return collect(ctx, c.Lenses.ListAll(into[ListLensesOptions](t, args)))
	case "events.iterate":
		it := c.Events.ListAll(into[ListEventsOptions](t, args))
		events := []Event{}
		for !stopped(len(events)) && it.Next(ctx) {
			events = append(events, it.Event())
		}
		return fixtureCall{result: events, partial: events}, it.Err()
	case "cdn.serve":
		options := CDNServeOptions{CDNAssetURLOptions: fixtureCDN(t, args)}
		if init, ok := args["init"].(map[string]any); ok {
			options.Method, _ = init["method"].(string)
			if headers, ok := init["headers"].(map[string]any); ok {
				options.Headers = http.Header{}
				for name, value := range headers {
					options.Headers.Set(name, value.(string))
				}
			}
		}
		return one(c.CDN.Serve(ctx, options))
	}
	t.Fatalf("unhandled operation %s", operation)
	return fixtureCall{}, nil
}

// collect gathers every item an iterator yields, with those yielded before a failure as partial.
func collect[T any](ctx context.Context, it *Iterator[T]) (fixtureCall, error) {
	items := []T{}
	for !stopped(len(items)) && it.Next(ctx) {
		items = append(items, it.Item())
	}
	return fixtureCall{result: items, partial: items}, it.Err()
}

// plain turns a value into plain JSON values (float64 numbers) for comparison.
func plain(t *testing.T, value any) any {
	t.Helper()
	data, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	var out any
	if err = json.Unmarshal(data, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// checkResult compares a typed result with the API JSON it should hold: it must encode as the
// JSON decoded into the result's own type does. A nil result is null.
func checkResult(t *testing.T, label string, result any, want json.RawMessage) {
	t.Helper()
	value := reflect.ValueOf(result)
	if result == nil || value.Kind() == reflect.Pointer && value.IsNil() {
		if string(want) != "null" && len(want) != 0 {
			t.Fatalf("%s: got no result, want %s", label, want)
		}
		return
	}
	if string(want) == "null" {
		t.Fatalf("%s: got %#v, want null", label, result)
	}
	typ := value.Type()
	expected := reflect.New(typ)
	if typ.Kind() == reflect.Pointer {
		expected = reflect.New(typ.Elem())
	}
	if err := decodeJSON(want, expected.Interface()); err != nil {
		t.Fatalf("%s: decode %s: %v", label, want, err)
	}
	if typ.Kind() != reflect.Pointer {
		expected = expected.Elem()
	}
	got, _ := json.Marshal(result)
	if wantEncoded, _ := json.Marshal(expected.Interface()); !bytes.Equal(got, wantEncoded) {
		t.Fatalf("%s: got %s\nwant %s", label, got, want)
	}
}

// errorFields are the fields every runner compares, nil where there is none.
func errorFields(t *testing.T, err error) map[string]any {
	t.Helper()
	var e *Error
	if !errors.As(err, &e) {
		t.Fatalf("got %v, want a *calmlens.Error", err)
	}
	fields := map[string]any{"code": string(e.Code), "status": nil, "requestId": nil, "retryAfter": nil, "details": nil}
	if e.Status != 0 {
		fields["status"] = float64(e.Status)
	}
	if e.RequestID != "" {
		fields["requestId"] = e.RequestID
	}
	if e.RetryAfter != nil {
		fields["retryAfter"] = e.RetryAfter.Seconds()
	}
	if e.Details != nil {
		fields["details"] = plain(t, e.Details)
	}
	return fields
}

func checkError(t *testing.T, label string, err error, want map[string]any) {
	t.Helper()
	got := errorFields(t, err)
	if minimum, ok := markerValue(want["retryAfter"], "$gte"); ok {
		if seconds, _ := got["retryAfter"].(float64); seconds < minimum.(float64) {
			t.Fatalf("%s: retryAfter %v, want at least %v", label, got["retryAfter"], minimum)
		}
		want = clone(want)
		want["retryAfter"], got["retryAfter"] = nil, nil
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("%s: error %v, want %v (%v)", label, got, want, err)
	}
}

func clone(value map[string]any) map[string]any {
	out := make(map[string]any, len(value))
	for key, item := range value {
		out[key] = item
	}
	return out
}

// ---- requests.json -------------------------------------------------------------------------

func TestRequestFixtures(t *testing.T) {
	fixtures := fixtures.Read[[]struct {
		Operation string
		Options   json.RawMessage
		Request   struct {
			Method string
			Path   string
			Query  map[string]string
			Body   any
		}
		Response json.RawMessage
		// Result is what the method returns when it isn't the response body.
		Result json.RawMessage
		// FullModel marks a response holding every field of the model its endpoint returns.
		FullModel     bool
		InputContract json.RawMessage
	}](t, "requests.json")
	for index, fixture := range fixtures {
		t.Run(fmt.Sprintf("%d %s", index+1, fixture.Operation), func(t *testing.T) {
			transport := &scriptedTransport{responses: []scriptedResponse{{Body: fixture.Response, Headers: map[string]string{"content-type": "application/json"}}}}
			c, err := NewServerClient(Options{APIKey: "key", ProjectID: "project-1", MaxRetries: Ptr(0), HTTPClient: &http.Client{Transport: transport}})
			if err != nil {
				t.Fatal(err)
			}
			if len(fixture.InputContract) > 0 {
				parts := strings.Split(fixture.Operation, ".")
				target := reflect.ValueOf(c)
				// Go spells initialisms in capitals: retrieveByExternalId is RetrieveByExternalID.
				name := goInitialisms.ReplaceAllString(strings.ToUpper(parts[len(parts)-1][:1])+parts[len(parts)-1][1:], "ID$1")
				if len(parts) > 1 {
					resource := strings.ToUpper(parts[0][:1]) + parts[0][1:]
					if parts[0] == "cdn" {
						resource, name = "CDN", "SignAssetURL"
					}
					target = target.Elem().FieldByName(resource)
				}
				method := target.MethodByName(name)
				if !method.IsValid() {
					t.Fatalf("missing method %s", fixture.Operation)
				}
				declaration := method.Type()
				for i := 0; i < declaration.NumOut(); i++ {
					result := declaration.Out(i)
					if result.Kind() == reflect.Interface && result != reflect.TypeFor[error]() {
						t.Fatalf("%s must declare its result model, got %s", fixture.Operation, result)
					}
				}
			}
			args := decodeArgs(t, fixture.Options)
			if fixture.Operation == "assets.move" && len(args) == 1 {
				t.Skip("MoveAssetOptions.FolderID nil means the root, so a move that names no folder at all can't be sent")
			}
			called, err := invoke(t, context.Background(), c, fixture.Operation, args)
			if err != nil {
				t.Fatal(err)
			}
			if len(transport.received) != 1 {
				t.Fatalf("sent %d requests", len(transport.received))
			}
			r := transport.received[0]
			var body any
			if len(r.body) > 0 {
				body = string(r.body)
				if r.header.Get("Content-Type") == "application/json" {
					if err = json.Unmarshal(r.body, &body); err != nil {
						t.Fatal(err)
					}
				}
			}
			params := map[string]string{}
			for key, values := range r.url.Query() {
				params[key] = values[0]
			}
			if r.method != fixture.Request.Method || r.url.EscapedPath() != fixture.Request.Path || !reflect.DeepEqual(normalizeJSONQuery(params), normalizeJSONQuery(fixture.Request.Query)) || !reflect.DeepEqual(body, fixture.Request.Body) {
				t.Fatalf("got %s %s %v %#v; want %+v", r.method, r.url.EscapedPath(), params, body, fixture.Request)
			}
			// Deletes (except assets.delete) and removals return nothing; ensureLenses returns the
			// lenses; everything else the body.
			want := fixture.Response
			switch {
			case len(fixture.Result) > 0:
				want = fixture.Result
			case strings.HasSuffix(fixture.Operation, ".delete") && fixture.Operation != "assets.delete", fixture.Operation == "hashLists.removeEntry", fixture.Operation == "authors.endSessions":
				want = json.RawMessage("null")
			case fixture.Operation == "lenses.ensure":
				var response struct{ Lenses json.RawMessage }
				_ = json.Unmarshal(fixture.Response, &response)
				want = response.Lenses
			}
			checkResult(t, "result", called.result, want)
			if fixture.FullModel {
				checkCarriesEveryField(t, called.result, want)
			}
		})
	}
}

// checkCarriesEveryField requires that result, encoded back to JSON, holds every leaf of want
// with an equal value. checkResult decodes want into result's own type, so it cannot see a
// field the Go models drop; a full-model fixture fills every field the API can send.
func checkCarriesEveryField(t *testing.T, result any, want json.RawMessage) {
	t.Helper()
	encoded, err := json.Marshal(result)
	if err != nil {
		t.Fatal(err)
	}
	var got, expected any
	if err = json.Unmarshal(encoded, &got); err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(want, &expected); err != nil {
		t.Fatal(err)
	}
	gotLeaves, wantLeaves := map[string]any{}, map[string]any{}
	jsonLeaves(got, "$", gotLeaves)
	jsonLeaves(expected, "$", wantLeaves)
	paths := make([]string, 0, len(wantLeaves))
	for path := range wantLeaves {
		paths = append(paths, path)
	}
	sort.Strings(paths)
	for _, path := range paths {
		value, ok := gotLeaves[path]
		if !ok {
			t.Errorf("result drops %s", path)
		} else if !reflect.DeepEqual(value, wantLeaves[path]) {
			t.Errorf("result has %s = %#v, want %#v", path, value, wantLeaves[path])
		}
	}
}

// jsonLeaves records each scalar, null, empty object and empty array in value by its path.
// Numbers decode as float64, so they compare numerically.
func jsonLeaves(value any, path string, out map[string]any) {
	switch v := value.(type) {
	case map[string]any:
		if len(v) == 0 {
			out[path] = v
		}
		for key, item := range v {
			jsonLeaves(item, path+"."+key, out)
		}
	case []any:
		if len(v) == 0 {
			out[path] = v
		}
		for index, item := range v {
			jsonLeaves(item, fmt.Sprintf("%s[%d]", path, index), out)
		}
	default:
		out[path] = v
	}
}

// normalizeJSONQuery decodes JSON-valued query parameters (metadata, processingOptions), so
// they compare by value: the API parses them.
func normalizeJSONQuery(query map[string]string) map[string]any {
	normalized := make(map[string]any, len(query))
	for key, value := range query {
		var decoded any
		if (strings.HasPrefix(value, "{") || strings.HasPrefix(value, "[")) && json.Unmarshal([]byte(value), &decoded) == nil {
			normalized[key] = decoded
		} else {
			normalized[key] = value
		}
	}
	return normalized
}

// ---- paths.json -----------------------------------------------------------------------------

func TestPathFixtures(t *testing.T) {
	paths := fixtures.Read[struct {
		Rejections []struct {
			Operation string
			Options   json.RawMessage
			Error     string
		}
		CDNURLs []struct {
			Options json.RawMessage
			URL     string
			Error   string
		} `json:"cdnUrls"`
	}](t, "paths.json")
	for _, rejection := range paths.Rejections {
		t.Run(rejection.Operation+" "+string(rejection.Options), func(t *testing.T) {
			transport := &scriptedTransport{}
			c, err := NewServerClient(Options{APIKey: "key", ProjectID: "project-1", HTTPClient: &http.Client{Transport: transport}})
			if err != nil {
				t.Fatal(err)
			}
			_, err = invoke(t, context.Background(), c, rejection.Operation, decodeArgs(t, rejection.Options))
			if got := string(CodeOf(err)); got != rejection.Error || len(transport.received) != 0 {
				t.Fatalf("got %q (%v) after %d requests; want %q before any request", got, err, len(transport.received), rejection.Error)
			}
		})
	}
	c, err := NewServerClient(Options{APIKey: "key", ProjectID: "project-1"})
	if err != nil {
		t.Fatal(err)
	}
	for _, cdn := range paths.CDNURLs {
		t.Run("cdn "+string(cdn.Options), func(t *testing.T) {
			// Unknown fixture options fail the test instead of being ignored.
			args := decodeArgs(t, cdn.Options)
			for key := range args {
				if !strings.Contains(" projectId assetId externalId resource lens transform viewerClaims ", " "+key+" ") {
					t.Fatalf("unknown CDN URL option %s", key)
				}
			}
			got, err := c.CDN.GetAssetURL(fixtureCDN(t, args))
			if got != cdn.URL || cdn.Error != "" && string(CodeOf(err)) != cdn.Error || cdn.Error == "" && err != nil {
				t.Errorf("%s: got %q, %v; want %q, %q", cdn.Options, got, err, cdn.URL, cdn.Error)
			}
		})
	}
}

// ---- errors.json ----------------------------------------------------------------------------

func TestAPIErrorFixtures(t *testing.T) {
	fixtures := fixtures.Read[[]struct {
		Code      string
		Operation string
		Args      json.RawMessage
		Kind      string
		Response  scriptedResponse
		Expected  map[string]any
	}](t, "errors.json")
	for _, fixture := range fixtures {
		t.Run(fixture.Code, func(t *testing.T) {
			transport := &scriptedTransport{responses: []scriptedResponse{fixture.Response}}
			c, err := NewServerClient(Options{APIKey: "key", ProjectID: "project-1", MaxRetries: Ptr(0), HTTPClient: &http.Client{Transport: transport}})
			if err != nil {
				t.Fatal(err)
			}
			_, err = invoke(t, context.Background(), c, fixture.Operation, decodeArgs(t, fixture.Args))
			checkError(t, fixture.Code, err, fixture.Expected)
			checkErrorKind(t, fixture.Code, err, fixture.Kind)
			// A proxy's answer is kept as it was sent.
			if failure := (*Error)(nil); fixture.Response.BodyText != nil && (!errors.As(err, &failure) || failure.Body != *fixture.Response.BodyText) {
				t.Fatalf("Body of %v, want %q", err, *fixture.Response.BodyText)
			}
			// The code constant and the status the SDK knows for it match the API's.
			if status, ok := PublicErrorStatus(ErrorCode(fixture.Code)); !strings.HasPrefix(fixture.Code, "sdk/") && (!ok || float64(status) != fixture.Expected["status"]) {
				t.Fatalf("PublicErrorStatus(%q) = %d, %v", fixture.Code, status, ok)
			}
		})
	}
}

// ---- client-cases.json ----------------------------------------------------------------------

type clientCase struct {
	Name                string
	Area                string
	Requires            string
	Client              map[string]any
	CancelAfterRequests int
	Env                 map[string]string
	ClientFromEnv       bool
	Attempts            []map[string]any
	Logs                *struct {
		Level          string
		MustNotContain []string
	}
	Responses []scriptedResponse
	Steps     []struct {
		Operation      string
		Args           json.RawMessage
		RequestOptions json.RawMessage
		StopAfter      int
		Expect         struct {
			Result        json.RawMessage
			Error         map[string]any
			LastResponse  map[string]any
			PartialResult json.RawMessage
			CDN           *struct {
				Status     int
				Headers    map[string]*string
				BodyBase64 string
			} `json:"cdn"`
		}
	}
	Requests []struct {
		Method     string
		Origin     string
		Path       string
		RawQuery   string
		Query      [][2]string
		Headers    map[string]any
		Body       json.RawMessage
		BodyLength *int
		BodySha256 string
		BodyBase64 *string
		// Form is an upload form: its options part's JSON and its file part.
		Form *struct {
			Options json.RawMessage
			File    struct {
				ContentType string
				BodyLength  int
				BodySha256  string
				BodyBase64  *string
			}
		}
	}
	SleepsMs []any
}

// clientOptions maps a case's JavaScript client options to Options.
func clientOptions(t *testing.T, values map[string]any) (Options, error) {
	t.Helper()
	options := Options{}
	for key, value := range values {
		switch key {
		case "apiKey":
			options.APIKey = value.(string)
		case "projectId":
			options.ProjectID = value.(string)
		case "baseUrl":
			options.BaseURL = value.(string)
		case "cdnBaseUrl":
			options.CDNBaseURL = value.(string)
		case "maxRetries":
			n := value.(float64)
			if n != float64(int(n)) {
				return options, fmt.Errorf("maxRetries %v is not an int", n)
			}
			options.MaxRetries = Ptr(int(n))
		case "timeoutMs":
			options.Timeout = time.Duration(value.(float64) * float64(time.Millisecond))
		case "maxResponseBytes":
			options.MaxResponseBytes = int64(value.(float64))
		case "partSizeBytes":
			options.PartSizeBytes = int64(value.(float64))
		case "appInfo":
			info := value.(map[string]any)
			options.AppInfo = &AppInfo{}
			options.AppInfo.Name, _ = info["name"].(string)
			options.AppInfo.Version, _ = info["version"].(string)
			options.AppInfo.URL, _ = info["url"].(string)
		default:
			t.Fatalf("unknown client option %s", key)
		}
	}
	return options, nil
}

// Cases whose client options Go's types cannot express: the option's zero value means "use the
// default", and a fractional count does not fit an int. Each is checked to be inexpressible.
var inexpressibleClientCases = map[string]string{
	"a fractional maxRetries is refused before any request":  "Options.MaxRetries is an *int, which cannot hold 1.5",
	"a timeoutMs of 0 is refused before any request":         "Options.Timeout zero means DefaultTimeout",
	"a maxResponseBytes of 0 is refused before any request":  "Options.MaxResponseBytes zero means DefaultMaxResponseBytes",
	"a 0 deadlineMs is refused before any request":           "Params.Deadline zero means no deadline",
	"a fractional deadlineMs is refused before any request":  "Params.Deadline is a time.Duration, which holds 1.5ms exactly",
	"create from a URL sends JSON with every optional field": "SubmitAssetOptions.FolderID nil is the same as no folder, so the body leaves out folderId: null",
	"JSON request bodies are sent as application/json":       "CreateFolderOptions.ParentID nil is the same as the root, so the body leaves out parentId: null",
}

// nullFields are the body fields the cases above send as null and Go leaves out.
var nullFields = map[string]string{
	"create from a URL sends JSON with every optional field": "folderId",
	"JSON request bodies are sent as application/json":       "parentId",
}

var goInitialisms = regexp.MustCompile(`Id($|[A-Z])`)

var uuidV4 = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)

func TestClientCases(t *testing.T) {
	fixture := fixtures.Read[struct {
		Client       map[string]any
		EveryRequest struct{ Headers map[string]any }
		Cases        []clientCase
	}](t, "client-cases.json")
	notApplicable := surfaceNotApplicable(t)
	for _, clientCase := range fixture.Cases {
		t.Run(clientCase.Area+": "+clientCase.Name, func(t *testing.T) {
			if clientCase.Requires != "" {
				reason, known := notApplicable[clientCase.Requires]
				if !known {
					t.Fatalf("requires unknown capability %s", clientCase.Requires)
				}
				if reason != "" {
					t.Skip("not applicable: " + reason)
				}
			}
			// The case's environment, and no other CALMLENS_* variable.
			for _, name := range []string{"CALMLENS_API_KEY", "CALMLENS_PROJECT_ID", "CALMLENS_BASE_URL", "CALMLENS_LOG"} {
				t.Setenv(name, clientCase.Env[name])
			}
			for name := range clientCase.Env {
				if !strings.HasPrefix(name, "CALMLENS_") {
					t.Fatalf("env sets %s", name)
				}
				t.Setenv(name, clientCase.Env[name])
			}
			values := clone(fixture.Client)
			for key, value := range clientCase.Client {
				values[key] = value
			}
			if clientCase.ClientFromEnv {
				delete(values, "apiKey")
				delete(values, "projectId")
			}
			everyRequest := clone(fixture.EveryRequest.Headers)
			if key, ok := clientCase.Client["apiKey"]; ok {
				everyRequest["x-api-key"] = key
			}
			options, optionsErr := clientOptions(t, values)
			if reason, ok := inexpressibleClientCases[clientCase.Name]; ok {
				checkInexpressible(t, clientCase, options, optionsErr)
				if _, nullField := nullFields[clientCase.Name]; !nullField {
					t.Skip(reason)
				}
				t.Log(reason)
			} else if optionsErr != nil {
				t.Fatal(optionsErr)
			}
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			transport := &scriptedTransport{responses: clientCase.Responses, cancelAfter: clientCase.CancelAfterRequests, cancel: cancel}
			options.HTTPClient = &http.Client{Transport: transport}
			var attempts []Attempt
			options.OnAttempt = func(attempt Attempt) { attempts = append(attempts, attempt) }
			var logs bytes.Buffer
			if clientCase.Logs != nil {
				level := map[string]slog.Level{"info": slog.LevelInfo, "debug": slog.LevelDebug}[clientCase.Logs.Level]
				options.Logger = slog.New(slog.NewTextHandler(&logs, &slog.HandlerOptions{Level: level}))
			}
			client, constructionErr := NewServerClient(options)
			var slept []time.Duration
			if client != nil {
				// Waits pass no real time, so the client's clock moves on by each of them.
				var waited time.Duration
				client.now = func() time.Time { return time.Now().Add(waited) }
				client.sleep = func(ctx context.Context, d time.Duration) error {
					slept = append(slept, d)
					waited += d
					return ctx.Err()
				}
			}
			for index, step := range clientCase.Steps {
				label := fmt.Sprintf("step %d (%s)", index+1, step.Operation)
				var called fixtureCall
				err := constructionErr
				stepParams, stepParamsUsed = requestParams(t, step.RequestOptions), false
				stepStopAfter = step.StopAfter
				if err == nil {
					called, err = invoke(t, ctx, client, step.Operation, decodeArgs(t, step.Args))
					if stepParams != nil && !stepParamsUsed {
						t.Fatalf("%s: %s took no request options", label, step.Operation)
					}
				}
				stepParams, stepStopAfter = nil, 0
				if want := step.Expect.Error; want != nil {
					checkError(t, label, err, want)
					if len(step.Expect.PartialResult) > 0 {
						checkResult(t, label+" yielded", called.partial, step.Expect.PartialResult)
					}
					break
				}
				if err != nil {
					t.Fatalf("%s: %v", label, err)
				}
				if want := step.Expect.CDN; want != nil {
					response := called.result.(*CDNResponse)
					data, _ := io.ReadAll(response.Body)
					response.Body.Close()
					headers := map[string]*string{}
					for name := range want.Headers {
						if values := response.Header.Values(name); len(values) > 0 {
							headers[name] = &values[0]
						} else {
							headers[name] = nil
						}
					}
					got := map[string]any{"status": response.StatusCode, "headers": plain(t, headers), "bodyBase64": base64.StdEncoding.EncodeToString(data)}
					expected := map[string]any{"status": want.Status, "headers": plain(t, want.Headers), "bodyBase64": want.BodyBase64}
					if !reflect.DeepEqual(got, expected) {
						t.Fatalf("%s: got %v, want %v", label, got, expected)
					}
					continue
				}
				result := step.Expect.Result
				if len(result) == 0 {
					result = json.RawMessage("null")
				}
				checkResult(t, label, called.result, result)
				if want := step.Expect.LastResponse; want != nil {
					checkLastResponse(t, label, called, want)
				}
			}
			checkRequests(t, clientCase, everyRequest, transport.received)
			if clientCase.Attempts != nil {
				checkAttempts(t, attempts, clientCase.Attempts)
			}
			if clientCase.Logs != nil {
				lines := strings.Split(strings.TrimSpace(logs.String()), "\n")
				if logs.Len() == 0 {
					t.Fatal("nothing was logged")
				}
				for _, line := range lines {
					for _, secret := range clientCase.Logs.MustNotContain {
						if strings.Contains(line, secret) {
							t.Fatalf("log line holds %q: %s", secret, line)
						}
					}
				}
			}
			checkSleeps(t, clientCase.SleepsMs, slept)
		})
	}
}

// mustOption is a request option of a step, as JSON.
func mustOption(t *testing.T, raw json.RawMessage, key string) json.RawMessage {
	t.Helper()
	var options map[string]json.RawMessage
	if err := json.Unmarshal(raw, &options); err != nil || options[key] == nil {
		t.Fatalf("the step has no %s: %s", key, raw)
	}
	return options[key]
}

// checkInexpressible checks that a case's client options really cannot be expressed in Go.
func checkInexpressible(t *testing.T, clientCase clientCase, options Options, optionsErr error) {
	t.Helper()
	switch {
	case strings.Contains(clientCase.Name, "maxRetries"):
		if optionsErr == nil {
			t.Fatal("maxRetries 1.5 decoded")
		}
	case strings.Contains(clientCase.Name, "timeoutMs"):
		if options.Timeout != 0 {
			t.Fatal("timeoutMs 0 became", options.Timeout)
		}
	case strings.Contains(clientCase.Name, "deadlineMs"):
		ms, _ := strconv.ParseFloat(string(mustOption(t, clientCase.Steps[0].RequestOptions, "deadlineMs")), 64)
		if deadline := requestParams(t, clientCase.Steps[0].RequestOptions).Deadline; ms != 0 && ms == float64(int64(ms)) || deadline != time.Duration(ms*float64(time.Millisecond)) {
			t.Fatalf("deadlineMs %v is expressible as Params.Deadline %v", ms, deadline)
		}
	case strings.Contains(clientCase.Name, "maxResponseBytes"):
		if options.MaxResponseBytes != 0 {
			t.Fatal("maxResponseBytes 0 became", options.MaxResponseBytes)
		}
	default:
		field := nullFields[clientCase.Name]
		args := decodeArgs(t, clientCase.Steps[0].Args)
		var body map[string]any
		_ = json.Unmarshal(clientCase.Requests[0].Body, &body)
		if value, present := args[field]; !present || value != nil || body[field] != nil {
			t.Fatalf("the case no longer sends %s: null", field)
		}
		if typed, _ := json.Marshal(map[string]any{"submit": fixtureSubmit(t, args), "folder": into[CreateFolderOptions](t, args)}); strings.Contains(string(typed), `"`+field+`":null`) {
			t.Fatalf("%s: null is expressible: %s", field, typed)
		}
		delete(body, field)
		clientCase.Requests[0].Body, _ = json.Marshal(body)
	}
}

func checkRequests(t *testing.T, clientCase clientCase, every map[string]any, received []recordedRequest) {
	t.Helper()
	if len(received) != len(clientCase.Requests) {
		t.Fatalf("sent %d requests, want %d", len(received), len(clientCase.Requests))
	}
	uuids := map[string]string{}
	for index, want := range clientCase.Requests {
		got := received[index]
		label := fmt.Sprintf("request %d", index+1)
		origin := got.url.Scheme + "://" + got.url.Host
		if got.method != want.Method || origin != want.Origin || got.url.EscapedPath() != want.Path {
			t.Fatalf("%s: %s %s%s, want %s %s%s", label, got.method, origin, got.url.EscapedPath(), want.Method, want.Origin, want.Path)
		}
		gotQuery, err := url.ParseQuery(got.url.RawQuery)
		if err != nil {
			t.Fatal(err)
		}
		rawQuery, _ := url.ParseQuery(want.RawQuery)
		if pairs(gotQuery) != sortedPairs(want.Query) || pairs(rawQuery) != sortedPairs(want.Query) {
			t.Fatalf("%s: query %s, want %s (%s)", label, pairs(gotQuery), sortedPairs(want.Query), want.RawQuery)
		}
		headers := clone(every)
		for name, value := range want.Headers {
			headers[name] = value
		}
		for name, expected := range headers {
			checkHeader(t, label, name, got.header.Values(name), expected, uuids)
		}
		if want.Body != nil {
			if string(want.Body) == "null" {
				if len(got.body) != 0 {
					t.Fatalf("%s: body %q, want none", label, got.body)
				}
				continue
			}
			var gotBody, wantBody any
			if err := json.Unmarshal(got.body, &gotBody); err != nil {
				t.Fatalf("%s: body %q: %v", label, got.body, err)
			}
			_ = json.Unmarshal(want.Body, &wantBody)
			if !reflect.DeepEqual(gotBody, wantBody) {
				t.Fatalf("%s: body %s, want %s", label, got.body, want.Body)
			}
			continue
		}
		if want.Form != nil {
			options, fileType, file := readUploadForm(t, label, got.body, got.header.Get("Content-Type"))
			var gotOptions, wantOptions any
			_ = json.Unmarshal(want.Form.Options, &wantOptions)
			if err := json.Unmarshal(options, &gotOptions); err != nil || !reflect.DeepEqual(gotOptions, wantOptions) {
				t.Fatalf("%s: form options %s, want %s", label, options, want.Form.Options)
			}
			sum := sha256.Sum256(file)
			wantFile := want.Form.File
			if fileType != wantFile.ContentType || len(file) != wantFile.BodyLength || hex.EncodeToString(sum[:]) != wantFile.BodySha256 || wantFile.BodyBase64 != nil && base64.StdEncoding.EncodeToString(file) != *wantFile.BodyBase64 {
				t.Fatalf("%s: form file %q of %d bytes (%x), want %q of %d bytes (%s)", label, fileType, len(file), sum, wantFile.ContentType, wantFile.BodyLength, wantFile.BodySha256)
			}
			continue
		}
		sum := sha256.Sum256(got.body)
		if want.BodyLength == nil || len(got.body) != *want.BodyLength || hex.EncodeToString(sum[:]) != want.BodySha256 || want.BodyBase64 != nil && base64.StdEncoding.EncodeToString(got.body) != *want.BodyBase64 {
			t.Fatalf("%s: raw body of %d bytes (%x), want %v bytes (%s)", label, len(got.body), sum, want.BodyLength, want.BodySha256)
		}
	}
}

// readUploadForm reads an upload form as the API does (packages/sdk-contract/README.md,
// "Scripted client cases"): with the boundary from contentType, exactly an options part, then a
// file part, then the closing boundary. It returns the options JSON, the file part's
// Content-Type and the file's bytes.
func readUploadForm(t *testing.T, label string, body []byte, contentType string) (options []byte, fileType string, file []byte) {
	t.Helper()
	media, params, err := mime.ParseMediaType(contentType)
	if err != nil || media != "multipart/form-data" || params["boundary"] == "" {
		t.Fatalf("%s: Content-Type %q is not an upload form", label, contentType)
	}
	delimiter := []byte("\r\n--" + params["boundary"])
	framed := append([]byte("\r\n"), body...)
	if !bytes.HasPrefix(framed, delimiter) {
		t.Fatalf("%s: the form doesn't start with its boundary", label)
	}
	type part struct {
		name, contentType string
		content           []byte
	}
	var parts []part
	for at := 0; !bytes.HasPrefix(framed[at+len(delimiter):], []byte("--")); {
		headerEnd := bytes.Index(framed[at:], []byte("\r\n\r\n"))
		if headerEnd == -1 {
			t.Fatalf("%s: the form ends before its closing boundary", label)
		}
		headerEnd += at
		next := bytes.Index(framed[headerEnd+4:], delimiter)
		if next == -1 {
			t.Fatalf("%s: the form ends before its closing boundary", label)
		}
		next += headerEnd + 4
		var p part
		for _, line := range strings.Split(string(framed[at+len(delimiter)+2:headerEnd]), "\r\n") {
			name, value, _ := strings.Cut(line, ":")
			switch strings.ToLower(strings.TrimSpace(name)) {
			case "content-disposition":
				if _, disposition, err := mime.ParseMediaType(value); err == nil {
					p.name = disposition["name"]
				}
			case "content-type":
				p.contentType = strings.TrimSpace(value)
			}
		}
		p.content = framed[headerEnd+4 : next]
		parts = append(parts, p)
		at = next
	}
	if !bytes.Equal(framed[len(framed)-len(delimiter)-4:], append(append([]byte(nil), delimiter...), "--\r\n"...)) {
		t.Fatalf("%s: the form doesn't end with its closing boundary", label)
	}
	names := make([]string, len(parts))
	for i, p := range parts {
		names[i] = p.name
	}
	if strings.Join(names, ",") != "options,file" {
		t.Fatalf("%s: the form holds %q, not options then file", label, names)
	}
	return parts[0].content, parts[1].contentType, parts[1].content
}

func checkHeader(t *testing.T, label, name string, values []string, expected any, uuids map[string]string) {
	t.Helper()
	if _, ok := markerValue(expected, "$absent"); ok {
		if len(values) != 0 {
			t.Fatalf("%s: %s is %q, want it absent", label, name, values)
		}
		return
	}
	if len(values) != 1 {
		t.Fatalf("%s: %s is %q, want one value", label, name, values)
	}
	actual := values[0]
	if pattern, ok := markerValue(expected, "$regex"); ok {
		if !regexp.MustCompile(pattern.(string)).MatchString(actual) {
			t.Fatalf("%s: %s is %q, want it to match %s", label, name, actual, pattern)
		}
		return
	}
	if uuidLabel, ok := markerValue(expected, "$uuid"); ok {
		if !uuidV4.MatchString(actual) {
			t.Fatalf("%s: %s is %q, want a v4 UUID", label, name, actual)
		}
		key := uuidLabel.(string)
		if known, seen := uuids[key]; seen {
			if known != actual {
				t.Fatalf("%s: %s is %q, want %s (%q) again", label, name, actual, key, known)
			}
			return
		}
		for other, value := range uuids {
			if value == actual {
				t.Fatalf("%s: %s reuses %s", label, name, other)
			}
		}
		uuids[key] = actual
		return
	}
	if actual != expected {
		t.Fatalf("%s: %s is %q, want %q", label, name, actual, expected)
	}
}

func pairs(values url.Values) string {
	list := [][2]string{}
	for key, items := range values {
		for _, item := range items {
			list = append(list, [2]string{key, item})
		}
	}
	return sortedPairs(list)
}

func sortedPairs(list [][2]string) string {
	out := make([]string, len(list))
	for i, pair := range list {
		out[i] = pair[0] + "=" + pair[1]
	}
	sort.Strings(out)
	return strings.Join(out, "&")
}

// checkSleeps compares the waits the client asked for, exact or within [min, max] milliseconds.
func checkSleeps(t *testing.T, want []any, slept []time.Duration) {
	t.Helper()
	if len(slept) != len(want) {
		t.Fatalf("slept %v, want %v", slept, want)
	}
	for i, expected := range want {
		ms := float64(slept[i]) / float64(time.Millisecond)
		switch expected := expected.(type) {
		case float64:
			if ms != expected {
				t.Fatalf("sleep %d is %vms, want %vms", i+1, ms, expected)
			}
		case []any:
			if ms < expected[0].(float64) || ms > expected[1].(float64) {
				t.Fatalf("sleep %d is %vms, want %v", i+1, ms, expected)
			}
		}
	}
}

// surfaceNotApplicable maps every capability id to its Go notApplicable reason ("" when it
// applies).
func surfaceNotApplicable(t *testing.T) map[string]string {
	t.Helper()
	surface := fixtures.Read[struct {
		Capabilities []struct {
			ID            string
			NotApplicable map[string]string
		}
	}](t, "surface.json")
	out := map[string]string{}
	for _, capability := range surface.Capabilities {
		out[capability.ID] = capability.NotApplicable["go"]
	}
	return out
}

// ---- surface.json defaults ------------------------------------------------------------------

func TestClientDefaults(t *testing.T) {
	surface := fixtures.Read[struct {
		Defaults []struct {
			ID         string
			Value      any
			ObservedBy []string
		}
	}](t, "surface.json")
	cases := fixtures.Read[struct{ Cases []struct{ Name string } }](t, "client-cases.json")
	names := map[string]bool{}
	for _, c := range cases.Cases {
		names[c.Name] = true
	}
	c, err := NewServerClient(Options{APIKey: "key", ProjectID: "project-1"})
	if err != nil {
		t.Fatal(err)
	}
	ms := func(d time.Duration) any { return float64(d) / float64(time.Millisecond) }
	var uploadTimeout any
	if c.options.UploadTimeout != 0 {
		uploadTimeout = ms(c.options.UploadTimeout)
	}
	values := map[string]any{
		"baseUrl":                           c.options.BaseURL,
		"cdnBaseUrl":                        c.options.CDNBaseURL,
		"timeoutMs":                         ms(c.options.Timeout),
		"uploadTimeoutMs":                   uploadTimeout,
		"maxRetries":                        float64(c.maxRetries),
		"retryBaseDelayMs":                  ms(RetryBaseDelay),
		"retryMaxDelayMs":                   ms(RetryMaxDelay),
		"retryAfterMaxMs":                   ms(RetryAfterMax),
		"maxResponseBytes":                  float64(c.options.MaxResponseBytes),
		"signedUrlExpiresIn":                float64(DefaultSignedURLExpiresIn),
		"clientTokenExpiresInSeconds":       float64(clientTokenDefaultTTLSeconds),
		"waitForDecisionTimeoutMs":          ms(DefaultDecisionTimeout),
		"waitForDecisionFirstIntervalMs":    ms(decisionPollFirstDelay),
		"waitForDecisionIntervalFactor":     decisionPollFactor,
		"waitForDecisionMaxIntervalMs":      ms(decisionPollMaxDelay),
		"waitForDecisionWaitTimeoutSeconds": float64(MaxAssetWaitTimeout),
		"heldResponseTimeoutMarginMs":       ms(decisionWaitMargin),
		"ensureLensesBatchSize":             float64(EnsureLensesMaxPerRequest),
		"partSizeBytes":                     float64(c.options.PartSizeBytes),
	}
	for _, d := range surface.Defaults {
		t.Run(d.ID, func(t *testing.T) {
			value, known := values[d.ID]
			if !known {
				t.Fatalf("%s is not a known default", d.ID)
			}
			if !reflect.DeepEqual(value, d.Value) {
				t.Fatalf("%s is %v, want %v", d.ID, value, d.Value)
			}
			for _, name := range d.ObservedBy {
				if !names[name] {
					t.Fatalf("no client case %q", name)
				}
			}
		})
	}
}

// errorKinds are the sentinels of surface.json's errorKinds by their Go names; the root kind,
// "Error", is the *Error type itself.
var errorKinds = map[string]error{
	"ErrAPI": ErrAPI, "ErrBadRequest": ErrBadRequest, "ErrAuthentication": ErrAuthentication,
	"ErrPermissionDenied": ErrPermissionDenied, "ErrNotFound": ErrNotFound, "ErrConflict": ErrConflict,
	"ErrPayloadTooLarge": ErrPayloadTooLarge, "ErrUnprocessableEntity": ErrUnprocessableEntity,
	"ErrRateLimit": ErrRateLimit, "ErrServer": ErrServer, "ErrConnection": ErrConnection,
	"ErrTimeout": ErrTimeout, "ErrCancelled": ErrCancelled, "ErrInvalidArgument": ErrInvalidArgument,
	"ErrConfiguration": ErrConfiguration, "ErrInvalidResponse": ErrInvalidResponse,
	"ErrWebhookVerification": ErrWebhookVerification,
}

// checkErrorKind checks that err is the kind surface.json's errorKinds calls kind, and each kind
// above it, through errors.Is (and errors.As for the root), and no other kind.
func checkErrorKind(t *testing.T, label string, err error, kind string) {
	t.Helper()
	surface := fixtures.Read[struct {
		ErrorKinds []struct {
			ID     string
			Parent *string
			Names  struct{ Go string }
		}
	}](t, "surface.json")
	byID := map[string]int{}
	for i, k := range surface.ErrorKinds {
		byID[k.ID] = i
	}
	if _, ok := byID[kind]; !ok {
		t.Fatalf("%s: unknown error kind %q", label, kind)
	}
	want := map[string]bool{}
	for id := &kind; id != nil; id = surface.ErrorKinds[byID[*id]].Parent {
		want[surface.ErrorKinds[byID[*id]].Names.Go] = true
	}
	var failure *Error
	if !errors.As(err, &failure) {
		t.Fatalf("%s: %v is not a *calmlens.Error", label, err)
	}
	wrapped := fmt.Errorf("wrapped: %w", err)
	for name, sentinel := range errorKinds {
		if errors.Is(wrapped, sentinel) != want[name] {
			t.Errorf("%s: errors.Is(err, %s) = %v, want %v (kind %s)", label, name, !want[name], want[name], kind)
		}
	}
}

// checkLastResponse compares a step result's LastResponse with the case's lastResponse.
func checkLastResponse(t *testing.T, label string, called fixtureCall, want map[string]any) {
	t.Helper()
	response := called.response
	if response == nil {
		value := reflect.Indirect(reflect.ValueOf(called.result))
		if field := value.FieldByName("LastResponse"); field.IsValid() {
			response, _ = field.Interface().(*APIResponse)
		}
	}
	if response == nil {
		t.Fatalf("%s: no LastResponse on %T", label, called.result)
	}
	got := map[string]any{"status": response.StatusCode, "requestId": orNil(response.RequestID), "idempotencyKey": orNil(response.IdempotencyKey)}
	if !reflect.DeepEqual(plain(t, got), plain(t, want)) {
		t.Fatalf("%s: lastResponse %v, want %v", label, got, want)
	}
}

// checkAttempts compares the attempt hook's events, without their durations, with the case's.
func checkAttempts(t *testing.T, attempts []Attempt, want []map[string]any) {
	t.Helper()
	got := []map[string]any{}
	for _, attempt := range attempts {
		event := map[string]any{"operation": orNil(attempt.Operation), "method": attempt.Method, "path": attempt.Path, "attempt": attempt.Attempt,
			"delayMs": nil, "status": nil, "requestId": orNil(attempt.RequestID), "errorCode": nil}
		if attempt.WillRetry {
			event["delayMs"] = attempt.Delay.Milliseconds()
		}
		if attempt.Status != 0 {
			event["status"] = attempt.Status
		}
		if attempt.Err != nil {
			event["errorCode"] = string(CodeOf(attempt.Err))
		}
		got = append(got, event)
	}
	if !reflect.DeepEqual(plain(t, got), plain(t, want)) {
		t.Fatalf("attempts %v, want %v", plain(t, got), plain(t, want))
	}
}

// orNil is value, or nil when it is empty.
func orNil(value string) any {
	if value == "" {
		return nil
	}
	return value
}
