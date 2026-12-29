// Package calmlenstest provides an in-memory CalmLens fake for tests. It embeds the real
// client, so validation and request encoding run unchanged, and answers over an in-memory
// transport with the API's status codes and error bodies. It does not classify content or
// apply transforms. Import it only in tests.
package calmlenstest

import (
	"bytes"
	"cmp"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"math"
	"math/bits"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"runtime"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf16"
	"unicode/utf8"

	"calmlens.com/go/calmlens"
	"calmlens.com/go/calmlens/internal/assetgrant"
	"calmlens.com/go/calmlens/internal/clock"
	"calmlens.com/go/calmlens/internal/contract"
)

// Grant is one permission grant encoded into a mock API key by CreateMockAPIKey.
type Grant struct {
	Actions           []string `json:"actions"`
	FolderID          *string  `json:"folderId"`
	IncludeSubfolders bool     `json:"includeSubfolders"`
}

// CreateMockAPIKey returns a mock API key carrying grants, such as
// {Actions: []string{"assets:download"}} for CDN access to private and age-restricted assets.
func CreateMockAPIKey(grants []Grant) string {
	if grants == nil {
		grants = []Grant{}
	}
	b, _ := json.Marshal(grants)
	return "sk_test_" + base64.RawURLEncoding.EncodeToString(b)
}

// StoredContent is the uploaded content of one asset, by part number.
type StoredContent struct {
	Type  string
	Parts map[int][]byte
}

// InMemoryDatabaseStorage holds assets, folders, authors, hash lists, hash list entries, settings,
// discussion threads and discussion posts as API-shaped JSON maps. An asset's
// processing, moderation and content objects are nested calmlens.JSON maps, so a test can change
// them in place, such as
// db.Assets[id]["classification"].(calmlens.JSON)["moderation"].(calmlens.JSON)["decision"] = "blocked".
type InMemoryDatabaseStorage struct {
	Assets  map[string]calmlens.JSON
	Folders map[string]calmlens.JSON
	// Authors are keyed by "<projectId>/<authorId>". Each record holds the API's author fields
	// less strikes, lastStrikeAt and firstSeenAt, which the mock derives when it reads one, plus
	// projectId, id (the author ID), createdAt (when the record began), and optional profile
	// fields (name, avatar, email, replyEmails, profileCreatedAt, subject).
	Authors         map[string]calmlens.JSON
	HashLists       map[string]calmlens.JSON
	HashListEntries map[string]calmlens.JSON
	// Threads and Posts are keyed by ID. A thread's postCount, a
	// post's author and replyCount and an author's profile (from the author's profile fields)
	// are derived when the mock reads them. A post also holds authorId,
	// importId (its source ID in an import) and updatedAt.
	Threads map[string]calmlens.JSON
	Posts   map[string]calmlens.JSON
}

// InMemoryImageStorage holds uploaded content by asset ID.
type InMemoryImageStorage struct{ Content map[string]*StoredContent }

// Options mirrors calmlens.Options (APIKey, ProjectID, BaseURL, CDNBaseURL, Timeout,
// UploadTimeout, MaxRetries, MaxResponseBytes, PartSizeBytes) and adds in-memory storage and deterministic
// ID, clock and moderation controls.
type Options struct {
	APIKey string
	// ProjectID defaults to DefaultProjectID.
	ProjectID string
	// BaseURL and Timeout are validated and applied exactly as by calmlens.NewServerClient; requests
	// never leave the process.
	BaseURL string
	Timeout time.Duration
	// UploadTimeout and MaxResponseBytes are validated and applied as by calmlens.NewServerClient.
	UploadTimeout    time.Duration
	MaxResponseBytes int64
	// PartSizeBytes is validated and applied as by calmlens.NewServerClient: larger content the
	// client can read again is uploaded to the mock in parts.
	PartSizeBytes int64
	// MaxRetries defaults to 0 in the mock, so a FailNextRequest failure fails exactly one call.
	// Set it to test the client's retry behaviour. Waits take no real time: retry backoff and
	// Assets.WaitForDecision only advance the mock client's clock, so WaitForDecision returns
	// sdk/timeout at once for an asset that stays queued or processing.
	MaxRetries *int
	// AppInfo, Logger and OnAttempt work as in calmlens.Options. The mock never reads the
	// environment.
	AppInfo         *calmlens.AppInfo
	Logger          *slog.Logger
	OnAttempt       func(calmlens.Attempt)
	DatabaseStorage *InMemoryDatabaseStorage
	ImageStorage    *InMemoryImageStorage
	// CreateID returns a new ID for an object of the kind prefix names ("asset", "fldr", "hl",
	// "hle", "lens", "evt", "rev", "project", "dom", "cthr", "cmt" or "cmtr"). The default is like the API's: the prefix, "_" and 20
	// random base62 characters, such as asset_e5Gm2Rk8XqT3wLp9VbN4.
	CreateID func(prefix string) string
	// Now returns the current time in unix milliseconds. The default clock is the wall clock,
	// advanced by at least 1 ms per reading so assets created in a row have strictly increasing
	// createdAt values; a Now you supply is used as is.
	Now func() int64
	// Moderate decides each asset the mock moderates: completed uploads (Assets.Create,
	// Assets.Classify, Text.Classify and final parts), Assets.Retry and CompleteProcessing
	// without a decision. Return NewDecision(status), with any Flag, NotEvaluated and
	// PendingReview calls; nil, or no Moderate, means DefaultModerate: queued work stays pending
	// and the rest is allowed. A pending decision leaves the asset processing. Finished
	// processing removes content unless the upload set
	// ProcessingOptions.RetainContent. Moderate runs while the mock answers a
	// request, so it must not call the mock.
	Moderate func(ModerationInput) *Decision
	// CompleteProcessing finishes processing before answering each request: every asset whose
	// upload is complete and which is still processing is decided as CompleteProcessing would
	// with no decision. The upload's own response still says processing; the next request sees
	// the decision.
	CompleteProcessing bool
	// CDNBaseURL defaults to https://mock.calmlens.invalid/v1. CDN.SignAssetURL signs URLs beneath
	// it with APIKey, and the mock's CDN serves only grants that key signed.
	CDNBaseURL string
}

// CapturedRequest is a request the client sent to the mock, already decoded.
type CapturedRequest struct {
	Method string
	// Path is unescaped and relative to the API base URL (or the CDN base URL when CDN is
	// true), for example "/projects/my-project/assets".
	Path   string
	Query  url.Values
	Header http.Header
	// Body is the decoded JSON body (plain text arrives as its content.plainText), the options of
	// an upload form, or nil for empty bodies and raw parts.
	Body calmlens.JSON
	// File is an upload form's file bytes, or nil for any other request.
	File []byte
	// RawBody holds the exact bytes sent, including upload content.
	RawBody []byte
	CDN     bool
	// Status is the HTTP status the mock answered with, or nil when the request failed without a
	// response.
	Status *int
}

type upload struct {
	queue     bool
	totalSize *int64
	// partSize is the size of every part but the last when the upload was started with
	// parallelParts, or 0 when its parts arrive in order.
	partSize int64
	// totalSHA256 is the checksum declared for the whole file, and checksums the ones sent with
	// parts, by part number.
	totalSHA256 string
	checksums   map[int]string
	// mime is the upload's content type, for the API's size limit for it.
	mime string
}

type replay struct {
	fingerprint string
	status      int
	data        []byte
}

// MockServerClient is a calmlens.ServerClient backed by in-memory storage.
type MockServerClient struct {
	*calmlens.ServerClient
	// DatabaseStorage and ImageStorage can be inspected or seeded between calls; do not
	// mutate them concurrently with requests.
	DatabaseStorage *InMemoryDatabaseStorage
	ImageStorage    *InMemoryImageStorage
	options         Options
	uploaderTokens  uploaderUploadTokens
	basePath        string
	cdnPath         string
	lenses          map[string]calmlens.JSON
	domains         map[string]calmlens.JSON
	sharedPages     map[string]calmlens.JSON
	policies        policyStore
	config          configurationStore
	uploads         map[string]*upload
	events          []calmlens.JSON
	// sequences is each resource's latest event sequence by resource ID, which the API keeps on
	// the resource (an asset's Sequence).
	sequences map[string]int64
	replays   map[string]replay
	requests  []CapturedRequest
	// failures are the queued failures, oldest first, each with how many more requests it fails
	// (-1 for every one, from FailRequests).
	failures []queuedFailure
	// servedURLs is each URL ServeURL registered, by its parsed form.
	servedURLs map[string]servedURL
	// perceptualHashes is each image's hash SetPerceptualHash declared, by the image's bytes.
	perceptualHashes map[string]declaredHash
	// pendingReviews is the review the queue holds for each asset waiting for one.
	pendingReviews map[string]calmlens.JSON
	// earlyReports is the review of each asset reported before its decision, which joins the queue
	// once the decision lands.
	earlyReports map[string]calmlens.JSON
	// moderatedAt is when automated moderation decided each asset (its report's time, like the
	// API's processedAt), which a reviewer's later decision doesn't move.
	moderatedAt map[string]int64
	// entryOrder numbers hash list entries in the order they were added, for matches.
	entryOrder   map[string]int
	grants       []Grant
	requestCount int
	// lastStatus is the HTTP status of the last response, 0 when the last request failed
	// without one; the contract tests check it.
	lastStatus int
	// status overrides successStatus for the request being answered, 0 when it does not.
	status int
	// waited is the time the client has spent waiting; mock waits advance it instead of sleeping.
	waited time.Duration
	mu     sync.Mutex

	// processingOptions are the processing options each asset was uploaded with, which the API
	// keeps but doesn't return.
	processingOptions map[string]calmlens.JSON
}

// Failures for RequestFailure.Code besides API error codes.
const (
	// FailureTransportError fails the request as a reset connection would (sdk/transport-error).
	FailureTransportError calmlens.ErrorCode = "transport-error"
	// FailureTimeout fails the request as an expired deadline would (sdk/timeout).
	FailureTimeout calmlens.ErrorCode = "timeout"
)

// urlAssetType is a URL upload's type: the type of its path's file extension
// (mockURLExtensionTypes), compared lower-case without the query or fragment, or website for any
// other extension or none. The mock fetches nothing, so the extension stands in for the fetched
// content's type.
func urlAssetType(rawURL string) string {
	path := rawURL
	if parsed, err := url.Parse(rawURL); err == nil {
		path = parsed.Path
	} else if end := strings.IndexAny(path, "?#"); end != -1 {
		path = path[:end]
	}
	segment := path[strings.LastIndex(path, "/")+1:]
	dot := strings.LastIndex(segment, ".")
	if dot == -1 {
		return string(calmlens.AssetTypeWebsite)
	}
	if kind, ok := mockURLExtensionTypes[strings.ToLower(segment[dot+1:])]; ok {
		return kind
	}
	return string(calmlens.AssetTypeWebsite)
}

// contentAssetType is the type of an asset whose content has contentType, as the API types
// uploads: a web page (text/html or application/xhtml+xml) is a website.
func contentAssetType(contentType string) string {
	lower, _, _ := strings.Cut(strings.ToLower(contentType), ";")
	lower = strings.TrimSpace(lower)
	kind := string(calmlens.AssetTypeFile)
	switch {
	case lower == "text/html" || lower == "application/xhtml+xml":
		return string(calmlens.AssetTypeWebsite)
	case strings.HasPrefix(lower, "image/"):
		kind = string(calmlens.AssetTypeImage)
	case strings.HasPrefix(lower, "video/"):
		kind = string(calmlens.AssetTypeVideo)
	case strings.HasPrefix(lower, "audio/"):
		kind = string(calmlens.AssetTypeAudio)
	case strings.HasPrefix(lower, "text/"):
		kind = string(calmlens.AssetTypePlaintextDocument)
	}
	if strings.Contains(lower, "pdf") || strings.Contains(lower, "document") {
		kind = string(calmlens.AssetTypeMultimediaDocument)
	}
	return kind
}

// servedContent is the content a URL upload of rawURL fetches, when ServeURL registered it.
func (m *MockServerClient) servedContent(rawURL string) (servedURL, bool) {
	key, ok := servedURLKey(rawURL)
	if !ok {
		return servedURL{}, false
	}
	served, ok := m.servedURLs[key]
	served.content = bytes.Clone(served.content)
	return served, ok
}

// detections copies the people or faces a decision supplies: none when it supplies none.
func detections(found []any) []any {
	if len(found) == 0 {
		return []any{}
	}
	return cloneJSON(found).([]any)
}

// RequestFailure is how FailNextRequest fails a request.
type RequestFailure struct {
	// Code is FailureTransportError, FailureTimeout or an API error code, such as
	// calmlens.CodeUsageFreeUploadsExhausted, which the mock answers with its HTTP status.
	Code calmlens.ErrorCode
	// Err, instead of Code, is the transport error the request fails with: the client returns a
	// *calmlens.Error with code sdk/transport-error wrapping it, or sdk/timeout for
	// context.DeadlineExceeded or a net.Error whose Timeout() is true.
	Err error
	// Operation limits the failure to requests from one client method, one of Operations(), such
	// as "assets.create", "assets.uploadPart" or "cdn.serve"; empty for any.
	Operation string
	// Details are the API error's details.
	Details calmlens.JSON
	// RetryAfter, a duration of whole seconds such as calmlens.Ptr(30 * time.Second), is sent
	// as the API error's Retry-After header.
	RetryAfter *time.Duration
	// Times is how many requests FailNextRequest fails with it; zero fails one, as 1 does.
	// FailRequests refuses it, as it fails every request.
	Times int
}

type queuedFailure struct {
	RequestFailure
	remaining int
}

// FailNextRequest queues failures. Each one fails the next Times requests (one when Times is
// zero), or the next of its Operation, without running them: each request is captured, then
// answered with the API error or failed with the transport error. A request takes the oldest
// queued failure that matches it, so a client retry takes the same failure again until it is used
// up, then the next queued failure or the in-memory backend. It returns an sdk/invalid-argument
// error, queueing nothing, for a failure without exactly one of Code and Err, an unknown code or
// operation, Details or RetryAfter without an API error code, a negative or fractional
// RetryAfter, or a negative Times.
func (m *MockServerClient) FailNextRequest(failures ...RequestFailure) error {
	queued := make([]queuedFailure, 0, len(failures))
	for _, failure := range failures {
		if err := checkFailure(failure); err != nil {
			return err
		}
		if failure.Times < 0 {
			return &calmlens.Error{Code: calmlens.CodeSDKInvalidArgument, Message: "Times must be a positive whole number"}
		}
		queued = append(queued, queuedFailure{RequestFailure: failure, remaining: max(failure.Times, 1)})
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.failures = append(m.failures, queued...)
	return nil
}

// FailRequests fails every later request (or every one of its Operation) as FailNextRequest
// would, until ClearFailures. Queued after other failures, it takes the requests they don't. It
// returns the errors FailNextRequest does, and sdk/invalid-argument for a failure with Times.
func (m *MockServerClient) FailRequests(failures ...RequestFailure) error {
	queued := make([]queuedFailure, 0, len(failures))
	for _, failure := range failures {
		if err := checkFailure(failure); err != nil {
			return err
		}
		if failure.Times != 0 {
			return &calmlens.Error{Code: calmlens.CodeSDKInvalidArgument, Message: "FailRequests fails every request, so it takes no Times"}
		}
		queued = append(queued, queuedFailure{RequestFailure: failure, remaining: -1})
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.failures = append(m.failures, queued...)
	return nil
}

// ClearFailures drops every failure FailNextRequest and FailRequests queued, so requests reach
// the in-memory backend again.
func (m *MockServerClient) ClearFailures() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.failures = nil
}

// servedURL is a URL's content, for ServeURL.
type servedURL struct {
	content     []byte
	contentType string
}

// ServeURL makes rawURL, an absolute URL, answer with content and contentType (such as
// "image/png") when a URL upload fetches it, as a project would: the upload stores those bytes
// (Content.Format is contentType, Content.SizeInBytes their length, the CDN's original serves them
// and Options.Moderate receives them) and is typed by contentType as an upload of the bytes would
// be. A text/html or application/xhtml+xml page is a website, which stores nothing, as any URL
// ServeURL didn't register is. URLs are compared once parsed. Registering a URL again replaces its
// content. It returns sdk/invalid-argument for a URL that isn't absolute or an empty contentType.
func (m *MockServerClient) ServeURL(rawURL string, content []byte, contentType string) error {
	key, ok := servedURLKey(rawURL)
	if !ok {
		return &calmlens.Error{Code: calmlens.CodeSDKInvalidArgument, Message: "The URL must be absolute"}
	}
	contentType = strings.TrimSpace(contentType)
	if contentType == "" {
		return &calmlens.Error{Code: calmlens.CodeSDKInvalidArgument, Message: "The content type is required, such as image/png"}
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.servedURLs[key] = servedURL{content: bytes.Clone(content), contentType: contentType}
	return nil
}

// declaredHash is a perceptual hash SetPerceptualHash declared for an image.
type declaredHash struct {
	hash    string
	quality int
}

// SetPerceptualHash makes the mock hash an image upload of exactly content as hash, a PDQ hash of
// 64 hexadecimal characters, with quality (0 to 100), instead of the SHA-256 of its bytes. Hash
// list entries match hashes up to 31 bits away, as in CalmLens, so a test can make a resized or
// recompressed copy a near match of a listed image: declare the copy's hash a few bits from the
// entry's. It returns sdk/invalid-argument for an invalid hash or quality.
func (m *MockServerClient) SetPerceptualHash(content []byte, hash string, quality int) error {
	hash = strings.ToLower(strings.TrimSpace(hash))
	if !pdqHash.MatchString(hash) {
		return &calmlens.Error{Code: calmlens.CodeSDKInvalidArgument, Message: "The hash must be a PDQ hash of 64 hexadecimal characters"}
	}
	if quality < 0 || quality > 100 {
		return &calmlens.Error{Code: calmlens.CodeSDKInvalidArgument, Message: "The quality must be from 0 to 100"}
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.perceptualHashes[string(content)] = declaredHash{hash: hash, quality: quality}
	return nil
}

// hashDistance is how many bits two hex hashes of 64 characters differ by.
func hashDistance(x, y string) int {
	a, errA := hex.DecodeString(x)
	b, errB := hex.DecodeString(y)
	if errA != nil || errB != nil || len(a) != len(b) {
		return 256
	}
	distance := 0
	for i := range a {
		distance += bits.OnesCount8(a[i] ^ b[i])
	}
	return distance
}

// servedURLKey is how ServeURL compares URLs: absolute and parsed, as JavaScript's new URL(url).href.
func servedURLKey(rawURL string) (string, bool) {
	parsed, err := url.Parse(rawURL)
	if err != nil || !parsed.IsAbs() || parsed.Host == "" {
		return "", false
	}
	if parsed.Path == "" {
		parsed.Path = "/"
	}
	parsed.Scheme, parsed.Host = strings.ToLower(parsed.Scheme), strings.ToLower(parsed.Host)
	return parsed.String(), true
}

func checkFailure(failure RequestFailure) error {
	invalid := func(message string) error {
		return &calmlens.Error{Code: calmlens.CodeSDKInvalidArgument, Message: message}
	}
	_, apiCode := calmlens.PublicErrorStatus(failure.Code)
	switch {
	case (failure.Code == "") == (failure.Err == nil):
		return invalid("a request failure needs exactly one of Code and Err")
	case failure.Code != "" && failure.Code != FailureTransportError && failure.Code != FailureTimeout && !apiCode:
		return invalid("unknown request failure " + strconv.Quote(string(failure.Code)))
	case failure.Operation != "" && !slices.Contains(mockOperations, failure.Operation):
		return invalid("unknown operation " + strconv.Quote(failure.Operation))
	case !apiCode && (failure.Details != nil || failure.RetryAfter != nil):
		return invalid("Details and RetryAfter need an API error code")
	case failure.RetryAfter != nil && (*failure.RetryAfter < 0 || *failure.RetryAfter%time.Second != 0):
		return invalid("RetryAfter must be a whole number of seconds")
	}
	return nil
}

// transportFailure is the error a queued transport failure fails its request with.
func transportFailure(failure RequestFailure) error {
	switch {
	case failure.Err != nil:
		return failure.Err
	case failure.Code == FailureTimeout:
		return context.DeadlineExceeded
	}
	return errors.New("mock transport error")
}

// SetAPIKeyGrants replaces the grants of the mock's API key, as editing the key in the portal
// would: later requests, such as CDN.Serve, use them. The key itself stays the same, so its
// idempotency keys still replay.
func (m *MockServerClient) SetAPIKeyGrants(grants []Grant) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.grants = append([]Grant{}, grants...)
}

// Requests returns a copy of every request sent so far, oldest first.
func (m *MockServerClient) Requests() []CapturedRequest {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]CapturedRequest(nil), m.requests...)
}

// ClearRequests forgets captured requests.
func (m *MockServerClient) ClearRequests() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.requests = nil
}

// WithStorage runs fn while holding the mock's lock, so storage can be changed safely
// while other goroutines send requests.
func (m *MockServerClient) WithStorage(fn func(db *InMemoryDatabaseStorage, images *InMemoryImageStorage)) {
	m.mu.Lock()
	defer m.mu.Unlock()
	fn(m.DatabaseStorage, m.ImageStorage)
}

// EnqueueEvent appends events to the mock event feed and returns them as stored. Missing IDs,
// project IDs, actors (the mock's API key: string(calmlens.ActorAPIKey) with ID MockAPIKeyID),
// severities (low), titles (the type), facts and creation times are filled in, and an
// event with a Resource (such as {Kind: calmlens.EventResourceKindAsset, ID: assetID}) takes that
// resource's next Sequence like the API's (any given one is ignored); events without one are
// about no resource. Like the API's events, they carry no copy of the asset: the asset's
// Sequence becomes the event's Resource.Sequence, so Events.RetrieveAsset returns it as it is
// now. Events.List returns them to cursors taken before they were enqueued,
// in order.
func (m *MockServerClient) EnqueueEvent(events ...calmlens.Event) []calmlens.Event {
	m.mu.Lock()
	defer m.mu.Unlock()
	stored := []calmlens.Event{}
	for _, event := range events {
		if event.Severity == "" {
			event.Severity = calmlens.SeverityLow
		}
		if event.Title == "" {
			event.Title = string(event.Type)
		}
		if event.ID == "" {
			event.ID = m.options.CreateID("evt")
		}
		if event.ProjectID == "" {
			event.ProjectID = m.options.ProjectID
		}
		if event.Actor.Type == "" {
			event.Actor = mockAPIKeyActor()
		}
		if event.CreatedAt == 0 {
			event.CreatedAt = m.options.Now()
		}
		if event.Facts == nil {
			event.Facts = []calmlens.EventFact{}
		}
		if event.Resource != nil {
			resource := *event.Resource
			resource.Sequence = m.nextSequence(resource.ID)
			event.Resource = &resource
		}
		data, _ := json.Marshal(event)
		var raw calmlens.JSON
		_ = json.Unmarshal(data, &raw)
		m.events = append(m.events, raw)
		var copied calmlens.Event
		_ = json.Unmarshal(data, &copied)
		stored = append(stored, copied)
	}
	return stored
}

// Decide applies a reviewer's decision (string(calmlens.ModerationStatusAllowed), ...Limited,
// ...AgeRestricted, ...Blocked or ...Purged) to a stored asset, as the portal or API would: the moderation status
// changes (purged also removes the content with removal reason requested, recording an
// asset.content-removed event first), a decided entry joins the asset's history, and an "asset.<decision>"
// event whose Actor is a string(calmlens.ActorUser) joins the events feed. The moderation report stays as
// it was, except that a pending review is settled. When the asset's review waits in the queue, the
// reviewer settles it as the queue does: a decision the asset already has (or one it can't take
// yet) only records the review, with no "asset.<decision>" event, and either way
// asset.review-completed follows. It returns a *calmlens.Error with code asset/not-found for an unknown asset, and
// sdk/invalid-argument for another decision, such as OutcomePending or OutcomeFailed.
func (m *MockServerClient) Decide(assetID, decision string) (*calmlens.Asset, error) {
	switch decision {
	case OutcomeAllowed, OutcomeLimited, OutcomeAgeRestricted, OutcomeBlocked, OutcomePurged:
	default:
		return nil, &calmlens.Error{Code: calmlens.CodeSDKInvalidArgument, Message: "Unknown review decision " + strconv.Quote(decision)}
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	// A test's own control, like the review queue, still reaches an asset in the trash.
	a, err := m.storedAsset(assetID)
	if err != nil {
		return nil, &calmlens.Error{Code: calmlens.CodeAssetNotFound, Message: "Asset not found", Status: http.StatusNotFound}
	}
	review := m.pendingReviewOf(a)
	if review == nil {
		m.recordReview(a, decision, nil, nil, nil)
		return m.toAsset(a)
	}
	// Like the review queue (HumanReviewApi.ts): agreeing with the asset's decision, or deciding one
	// still undecided, only records the review; a purge or a changed decision applies.
	status := section(section(a, "classification"), "moderation")["decision"]
	applied := decision == OutcomePurged || (status != nil && status != decision)
	if applied {
		m.recordReview(a, decision, nil, nil, nil)
	} else {
		m.settleReview(a)
		m.recordDecided(a, mockReviewerActor, decision, status, false, nil, []any{}, nil, review)
		m.settleVersion(a)
	}
	m.recordReviewCompleted(a, mockReviewerActor, review, decision, applied, nil, []any{}, nil)
	return m.toAsset(a)
}

// CompleteProcessing finishes processing a processing asset as the pipeline would, with
// decision, or with Options.Moderate's decision for TriggerComplete when decision is nil, and
// records the pipeline's events. It records no reviewer decision. It returns a *calmlens.Error with
// code asset/not-found for an unknown asset, and sdk/invalid-argument for an asset that isn't
// processing or an invalid decision.
func (m *MockServerClient) CompleteProcessing(assetID string, decision *Decision) (*calmlens.Asset, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	// A test's own control, like the review queue, still reaches an asset in the trash.
	a, err := m.storedAsset(assetID)
	if err != nil {
		return nil, &calmlens.Error{Code: calmlens.CodeAssetNotFound, Message: "Asset not found", Status: http.StatusNotFound}
	}
	if text(section(a, "classification")["status"]) != string(calmlens.ClassificationStatusProcessing) {
		return nil, &calmlens.Error{Code: calmlens.CodeSDKInvalidArgument, Message: "Asset " + assetID + " isn't processing"}
	}
	if decision == nil {
		if text(a["type"]) == string(calmlens.AssetTypeBundle) {
			if err = m.completeBundleChildren(a); err != nil {
				return nil, err
			}
			if decision, err = m.bundleDecision(a, TriggerComplete); err != nil {
				return nil, err
			}
		} else if decision, err = m.decisionFor(a, TriggerComplete, true, nil); err != nil {
			return nil, err
		}
	} else if err = decision.Err(); err != nil {
		return nil, err
	}
	m.settle(a, decision)
	return m.toAsset(a)
}

// completeQueued finishes processing every uploaded asset still processing, as
// CompleteProcessing would with no decision, for Options.CompleteProcessing. It decides child
// assets before parent bundles so bundles aggregate their children's settled decisions.
func (m *MockServerClient) completeQueued() error {
	queued := []calmlens.JSON{}
	for _, a := range m.DatabaseStorage.Assets {
		if a["projectId"] == m.options.ProjectID &&
			text(section(a, "classification")["status"]) == string(calmlens.ClassificationStatusProcessing) &&
			text(section(a, "upload")["status"]) == string(calmlens.UploadStatusCompleted) {
			queued = append(queued, a)
		}
	}
	slices.SortFunc(queued, func(x, y calmlens.JSON) int {
		return cmp.Or(
			cmp.Compare(boolOrder(text(x["type"]) == string(calmlens.AssetTypeBundle)), boolOrder(text(y["type"]) == string(calmlens.AssetTypeBundle))),
			cmp.Compare(number(x["createdAt"]), number(y["createdAt"])),
			cmp.Compare(text(x["id"]), text(y["id"])),
		)
	})
	for _, a := range queued {
		if err := m.moderateStored(a, TriggerComplete); err != nil {
			return err
		}
	}
	return nil
}

// toAsset is a stored asset as the client returns it, with its Sequence as it is now.
func (m *MockServerClient) toAsset(a calmlens.JSON) (*calmlens.Asset, error) {
	data, _ := json.Marshal(m.published(a))
	var asset calmlens.Asset
	if err := json.Unmarshal(data, &asset); err != nil {
		return nil, err
	}
	return &asset, nil
}

// recordReview applies a reviewer's decision to a stored asset, like the API: the moderation
// status changes (purged also removes the content with removal reason requested, recording an
// asset.content-removed event first), a decided entry (and, for a purge, a content-removed entry)
// joins the asset's history, and an "asset.<decision>" event joins the events feed, followed by
// asset.review-completed when a decision through the API settled a waiting review. note is the reviewer's note, or nil
// for the Decide test hook. A decision through the API (with its note) is the mock API key's; the
// Decide test hook's is a reviewer's, whose user ID the mock doesn't know.
func (m *MockServerClient) recordReview(a calmlens.JSON, decision string, note any, categories []any, reason any) {
	moderation := section(section(a, "classification"), "moderation")
	previous := moderation["decision"]
	review := m.pendingReviewOf(a)
	m.applyOutcome(a, decision, string(calmlens.ContentRemovalReasonRequested), nil)
	// Like the API: the human review queue's decision settles its review, and so does the app's
	// own decision through the API, so the asset can be reported again.
	m.settleReview(a)
	actor := mockAPIKeyActor()
	if note == nil {
		actor = mockReviewerActor
	}
	if categories == nil {
		categories = []any{}
	}
	m.recordDecided(a, actor, decision, previous, true, note, categories, reason, review)
	if decision == OutcomePurged {
		m.appendHistory(a, calmlens.JSON{"type": string(calmlens.AssetHistoryContentRemoved), "at": m.options.Now(), "actor": historyActor(actor), "reason": "policy"})
		m.recordLifecycleEvent(string(calmlens.EventAssetContentRemoved), a, actor, "")
	}
	facts := []any{
		calmlens.JSON{"key": string(calmlens.FactAssetType), "value": a["type"]},
		calmlens.JSON{"key": string(calmlens.FactAssetName), "value": a["name"], "url": "https://calmlens.com/go/asset/" + text(a["id"])},
		calmlens.JSON{"key": string(calmlens.FactNote), "value": note},
	}
	if len(categories) > 0 {
		facts = append(facts, calmlens.JSON{"key": string(calmlens.FactReviewerCategories), "value": categories})
	}
	if reason != nil {
		facts = append(facts, calmlens.JSON{"key": string(calmlens.FactReason), "value": reason})
	}
	m.addDecisionEvent(decision, a, actor, facts)
	if review != nil && note != nil {
		m.recordReviewCompleted(a, actor, review, decision, true, note, categories, reason)
	}
	m.settleVersion(a)
}

// recordDecided adds a reviewer's decided entry to the asset's history: the review it settled,
// if any, and whether it changed the decision.
func (m *MockServerClient) recordDecided(a calmlens.JSON, actor calmlens.Actor, decision string, previous any, applied bool, note any, categories []any, reason any, review calmlens.JSON) {
	var reviewID any
	if review != nil {
		reviewID = review["id"]
	}
	entry := calmlens.JSON{
		"type": string(calmlens.AssetHistoryDecided), "at": m.options.Now(), "actor": historyActor(actor),
		"decision": decision, "previousDecision": previous, "applied": applied, "note": note,
		"categories": categories, "reviewId": reviewID, "appealId": nil,
	}
	if reason != nil {
		entry["reason"] = reason
	}
	m.appendHistory(a, entry)
	if !applied {
		return
	}
	// Like the API: the latest applied reviewer's decision is the one in force, copied into review,
	// and its categories are why it applies.
	moderation := section(section(a, "classification"), "moderation")
	moderation["decidedBy"] = string(calmlens.ModerationDeciderReviewer)
	moderation["flaggedCategories"] = categories
	applies := calmlens.JSON{
		"decision": decision, "categories": categories, "note": note, "at": entry["at"],
		"actor": entry["actor"], "reviewId": reviewID, "appealId": nil,
	}
	if reason != nil {
		applies["reason"] = reason
	}
	moderation["review"] = applies
}

// recordReviewCompleted records asset.review-completed for a settled review, like the API.
func (m *MockServerClient) recordReviewCompleted(a calmlens.JSON, actor calmlens.Actor, review calmlens.JSON, decision string, applied bool, note any, categories []any, reason any) {
	facts := []any{
		assetNameFact(a),
		calmlens.JSON{"key": string(calmlens.FactAssetType), "value": a["type"]},
		calmlens.JSON{"key": string(calmlens.FactReviewID), "value": review["id"]},
		calmlens.JSON{"key": string(calmlens.FactDecision), "value": decision},
		calmlens.JSON{"key": string(calmlens.FactAppliedToAsset), "value": applied},
		// The queue's reviewer has no name in the mock.
		calmlens.JSON{"key": string(calmlens.FactReviewerName), "value": reviewerName(actor)},
		calmlens.JSON{"key": string(calmlens.FactNote), "value": note},
	}
	if len(categories) > 0 {
		facts = append(facts, calmlens.JSON{"key": string(calmlens.FactReviewerCategories), "value": categories})
	}
	if reason != nil {
		facts = append(facts, calmlens.JSON{"key": string(calmlens.FactReason), "value": reason})
	}
	m.addEvent(string(calmlens.EventAssetReviewCompleted), string(calmlens.SeverityLow), a, actor, facts)
}

// reviewerName is the reviewer-name fact for a decision by actor: the API's name for an API key
// without one, or nil for the queue's reviewer, whose name the mock doesn't know.
func reviewerName(actor calmlens.Actor) any {
	if actor.Type == calmlens.ActorAPIKey {
		return "An API key"
	}
	return nil
}

// maxHistoryEntries is the most entries an asset's history keeps, like the API: once full,
// reports and queue entries are no longer added, while decisions and content removals still are.
const maxHistoryEntries = 500

// appendHistory adds an entry to the end of the asset's stored history.
func (m *MockServerClient) appendHistory(a calmlens.JSON, entry calmlens.JSON) {
	moderation := section(section(a, "classification"), "moderation")
	history, _ := moderation["history"].([]any)
	kind := entry["type"]
	if len(history) >= maxHistoryEntries && kind != string(calmlens.AssetHistoryDecided) && kind != string(calmlens.AssetHistoryContentRemoved) {
		return
	}
	moderation["history"] = append(history, entry)
}

// historyTime is a history entry's time in unix milliseconds, however the JSON holds it.
func historyTime(at any) float64 {
	switch at := at.(type) {
	case json.Number:
		value, _ := at.Float64()
		return value
	case float64:
		return at
	case int64:
		return float64(at)
	case int:
		return float64(at)
	}
	return 0
}

// historyActor is actor as a history entry records it. Mock API keys and reviewers have no name.
func historyActor(actor calmlens.Actor) calmlens.JSON {
	return calmlens.JSON{"type": string(actor.Type), "id": actor.ID, "name": nil}
}

// moderatedEntry is the history's entry for automated moderation's decision, built from the
// asset's own record as the API builds it: it isn't stored. It is dated when moderation decided,
// or for an asset seeded without the mock deciding it, when its processing completed.
func (m *MockServerClient) moderatedEntry(a calmlens.JSON) calmlens.JSON {
	classification := section(a, "classification")
	automated, _ := section(classification, "moderation")["automated"].(map[string]any)
	if automated == nil || classification["completedAt"] == nil {
		return nil
	}
	at := classification["completedAt"]
	if decided, ok := m.moderatedAt[text(a["id"])]; ok {
		at = decided
	}
	categories := automated["flaggedCategories"]
	if categories == nil {
		categories = []any{}
	}
	return calmlens.JSON{
		"type": string(calmlens.AssetHistoryModerated), "at": at, "actor": historyActor(automatedActor),
		"decision": automated["decision"], "source": automated["source"], "categories": categories,
	}
}

// maxDecisionNote is the longest reviewer note the API accepts after trimming, in UTF-16 code
// units as JavaScript counts string length.
const maxDecisionNote = 1499

// decideAsset answers POST /assets/:id/decisions like the API: the body is validated first
// (a known decision, a trimmed note of 1 to 1499 characters, confirmPurge: true to purge), then
// the asset must exist and have finished uploading and processing (asset/processing). An
// undecided asset (whose processing failed) can only be blocked or purged, and purged content can
// only be blocked. A decision matching the current status settles a review the asset is waiting
// for, leaving the decision as it is and recording it in the history unapplied, and is refused as
// unchanged only when no review is waiting. categories must be known categories, each once. Mock assets carry no safety
// holds and the mock key may make every decision.
func (m *MockServerClient) decideAsset(id string, body calmlens.JSON) (any, error) {
	if !assetIDPattern.MatchString(id) {
		return nil, validation("validation/invalid-format", "assetId", id)
	}
	decision, note, categories, reason, err := readDecision(body, append([]string{OutcomePurged}, postDecisions...))
	if err != nil {
		return nil, err
	}
	a, err := m.asset(id)
	if err != nil {
		return nil, err
	}
	status := section(section(a, "classification"), "moderation")["decision"]
	switch {
	case section(a, "upload")["status"] == "uploading" || text(section(a, "classification")["status"]) == string(calmlens.ClassificationStatusProcessing):
		return nil, fail(calmlens.CodeAssetProcessing)
	case status == nil && decision != OutcomeBlocked && decision != OutcomePurged:
		return nil, fail(calmlens.CodeAssetDecisionNotAllowed)
	case status == decision:
		if _, waiting := section(section(a, "classification"), "moderation")["pendingReview"].(map[string]any); !waiting {
			return nil, fail(calmlens.CodeAssetDecisionUnchanged)
		}
		// Like the API, the confirmation is recorded without changing the decision, and settles
		// the review.
		review := m.pendingReviewOf(a)
		m.settleReview(a)
		m.recordDecided(a, mockAPIKeyActor(), decision, status, false, note, categories, reason, review)
		m.recordReviewCompleted(a, mockAPIKeyActor(), review, decision, false, note, categories, reason)
		m.settleVersion(a)
		return a, nil
	case decision != OutcomeBlocked && decision != OutcomePurged && contentPurged(a):
		return nil, fail(calmlens.CodeAssetContentPurged)
	}
	m.recordReview(a, decision, note, categories, reason)
	return a, nil
}

// postDecisions are the decisions a post can be given: every one but a purge.
var postDecisions = []string{OutcomeAllowed, OutcomeLimited, OutcomeAgeRestricted, OutcomeBlocked}

var decisionReasons = []string{"fake", "off-topic", "duplicate", "misleading", "legal", "other"}

// readDecision reads a decision on an asset or a post as the API's schema does. Allowing records
// no categories or reason, and reason is nil without one.
func readDecision(body calmlens.JSON, decisions []string) (decision, note string, categories []any, reason any, err error) {
	decision = text(body["decision"])
	if !slices.Contains(decisions, decision) {
		return "", "", nil, nil, validation("validation/invalid-value", "decision", field(body, "decision"))
	}
	raw, isText := body["note"].(string)
	note = strings.TrimSpace(raw)
	switch {
	case !isText:
		return "", "", nil, nil, validation("validation/invalid-type", "note", field(body, "note"))
	case note == "":
		return "", "", nil, nil, validation("validation/too-small", "note", note)
	case len(utf16.Encode([]rune(note))) > maxDecisionNote:
		return "", "", nil, nil, validation("validation/too-big", "note", note)
	}
	categories = []any{}
	if raw, given := body["categories"]; given {
		list, isList := raw.([]any)
		if !isList {
			return "", "", nil, nil, validation("validation/invalid-type", "categories", raw)
		}
		for i, category := range list {
			if !slices.Contains(mockCategories, text(category)) {
				return "", "", nil, nil, validation("validation/invalid-value", "categories."+strconv.Itoa(i), category)
			}
			if slices.Index(list, category) != i {
				return "", "", nil, nil, validation("validation/invalid-value", "categories", raw)
			}
		}
		categories = list
	}
	if raw, given := body["reason"]; given {
		if err := checkEnum(raw, "reason", decisionReasons); err != nil {
			return "", "", nil, nil, err
		}
		reason = raw
	}
	if decision == OutcomePurged && body["confirmPurge"] != true {
		return "", "", nil, nil, validation("validation/invalid-value", "confirmPurge", field(body, "confirmPurge"))
	}
	if decision == OutcomeAllowed {
		return decision, note, []any{}, nil, nil
	}
	return decision, note, categories, reason, nil
}

// settleReview settles a review the asset is waiting for: its pendingReview becomes null and the
// queue no longer holds it.
func (m *MockServerClient) settleReview(a calmlens.JSON) {
	section(section(a, "classification"), "moderation")["pendingReview"] = nil
	delete(m.pendingReviews, text(a["id"]))
}

// findByExternalID answers GET /projects/:projectId/assets/by-external-id/:externalId like the
// API: the project's asset outside the trash with exactly that external ID, or asset/not-found.
func (m *MockServerClient) findByExternalID(externalID string) (any, error) {
	if a := m.externalIDHolder(externalID, ""); a != nil {
		return a, nil
	}
	return nil, fail(calmlens.CodeAssetNotFound)
}

// externalIDHolder is the project's asset outside the trash, other than exceptID, that holds
// external, like the API: a trashed asset keeps its externalId but no longer reserves it, and
// lookups by external ID skip it.
func (m *MockServerClient) externalIDHolder(external, exceptID string) calmlens.JSON {
	if external == "" {
		return nil
	}
	for id, a := range m.DatabaseStorage.Assets {
		if id != exceptID && a["projectId"] == m.options.ProjectID && a["externalId"] == external && a["trashedAt"] == nil {
			return a
		}
	}
	return nil
}

// pendingReviewOf is the review the queue holds for an asset, or nil when none is waiting. A
// review a decision left waiting (its pendingReview) gets its ID the first time it is read.
func (m *MockServerClient) pendingReviewOf(a calmlens.JSON) calmlens.JSON {
	id := text(a["id"])
	pending, waiting := section(section(a, "classification"), "moderation")["pendingReview"].(map[string]any)
	if !waiting {
		delete(m.pendingReviews, id)
		return nil
	}
	review := m.pendingReviews[id]
	if review == nil {
		review = calmlens.JSON{
			"id": m.options.CreateID("rev"), "assetId": id, "reason": pending["reason"],
			"status": string(calmlens.ReviewRequestStatusPending), "note": nil, "createdAt": pending["requestedAt"],
		}
		m.pendingReviews[id] = review
	}
	return review
}

// requestReview answers POST /assets/:id/review-requests like the API: the note is validated
// first (a trimmed string of 1 to 1499 characters, when given), then the asset must exist. A held
// asset is asset/held; a child asset, and a purged one or one whose content is gone, are
// asset/not-reviewable with that reason. A review already waiting is answered unchanged with 200;
// otherwise a reported review is answered with 201. On a decided asset it joins the queue at once,
// setting pendingReview and recording asset.review-requested with the API key as its actor. On an
// asset without a decision (uploading, queued, processing or failed) pendingReview stays null and
// the review joins the queue once a decision lands (see queueEarlyReport); a further report before
// then is answered with that review and 200. Every report, including one joining a waiting review,
// adds a reported entry to the asset's history and sends asset.reported with its note and
// reporterId.
func (m *MockServerClient) requestReview(id string, body calmlens.JSON) (any, error) {
	var note any
	if raw, given := body["note"]; given {
		value, isText := raw.(string)
		value = strings.TrimSpace(value)
		switch {
		case !isText:
			return nil, validation("validation/invalid-type", "note", raw)
		case value == "":
			return nil, validation("validation/too-small", "note", value)
		case len(utf16.Encode([]rune(value))) > maxDecisionNote:
			return nil, validation("validation/too-big", "note", value)
		}
		note = value
	}
	var reporterID any
	if raw, given := body["reporterId"]; given {
		value, isText := raw.(string)
		value = strings.TrimSpace(value)
		switch {
		case !isText:
			return nil, validation("validation/invalid-type", "reporterId", raw)
		case value == "":
			return nil, validation("validation/too-small", "reporterId", value)
		case len(utf16.Encode([]rune(value))) > maxReporterID:
			return nil, validation("validation/too-big", "reporterId", value)
		}
		reporterID = value
	}
	a, err := m.asset(id)
	if err != nil {
		return nil, err
	}
	content := section(a, "content")
	if content["safetyHold"] != nil {
		return nil, &apiError{code: calmlens.CodeAssetHeld, status: http.StatusLocked, details: calmlens.JSON{"hold": "safety"}}
	}
	moderation := section(section(a, "classification"), "moderation")
	decision := moderation["decision"]
	reason := ""
	switch {
	case a["parentId"] != nil:
		reason = "child-asset"
	case decision == OutcomePurged || content["status"] == string(calmlens.ContentStatusRemoved):
		reason = "content-unavailable"
	}
	if reason != "" {
		failure := fail(calmlens.CodeAssetNotReviewable).(*apiError)
		failure.details = calmlens.JSON{"reason": reason}
		return nil, failure
	}
	now := m.options.Now()
	if decision == nil {
		// Like the API, a report before the decision is answered and recorded at once, but its
		// review joins the queue (and pendingReview is set) only once the decision lands.
		if early := m.earlyReports[id]; early != nil {
			m.recordReport(a, early, note, reporterID, now)
			m.status = http.StatusOK
			answer := cloneJSON(early).(calmlens.JSON)
			answer["note"] = note
			return answer, nil
		}
		review := calmlens.JSON{
			"id": m.options.CreateID("rev"), "assetId": id, "reason": string(calmlens.PendingReviewReasonReported),
			"status": string(calmlens.ReviewRequestStatusPending), "note": note, "createdAt": now,
		}
		m.earlyReports[id] = review
		m.recordReport(a, review, note, reporterID, now)
		m.status = http.StatusCreated
		return review, nil
	}
	if waiting := m.pendingReviewOf(a); waiting != nil {
		// Like the API, a report joining a waiting review is still recorded and sent.
		m.recordReport(a, waiting, note, reporterID, now)
		m.status = http.StatusOK
		answer := cloneJSON(waiting).(calmlens.JSON)
		answer["note"] = note
		return answer, nil
	}
	review := calmlens.JSON{
		"id": m.options.CreateID("rev"), "assetId": id, "reason": string(calmlens.PendingReviewReasonReported),
		"status": string(calmlens.ReviewRequestStatusPending), "note": note, "createdAt": now,
	}
	m.pendingReviews[id] = review
	moderation["pendingReview"] = calmlens.JSON{"requestedAt": now, "reason": string(calmlens.PendingReviewReasonReported), "uncertainCategories": []any{}}
	m.recordReport(a, review, note, reporterID, now)
	m.queueReport(a, review, now)
	m.status = http.StatusCreated
	return review, nil
}

// queueReport puts a reported review in the queue, like the API: a review-requested entry joins
// the asset's history and asset.review-requested is sent, both with the API key as the actor and
// the asset's current decision as its automated status.
func (m *MockServerClient) queueReport(a, review calmlens.JSON, now int64) {
	uncertainCategories := []any{}
	m.appendHistory(a, calmlens.JSON{
		"type": string(calmlens.AssetHistoryReviewRequested), "at": now, "actor": historyActor(mockAPIKeyActor()),
		"reviewId": review["id"], "reason": string(calmlens.PendingReviewReasonReported), "uncertainCategories": uncertainCategories,
	})
	facts := []any{
		calmlens.JSON{"key": string(calmlens.FactAssetName), "value": a["name"], "url": "https://calmlens.com/go/asset/" + text(a["id"])},
		calmlens.JSON{"key": string(calmlens.FactAssetType), "value": a["type"]},
		calmlens.JSON{"key": string(calmlens.FactReviewID), "value": review["id"]},
		calmlens.JSON{"key": string(calmlens.FactAutomatedStatus), "value": section(section(a, "classification"), "moderation")["decision"]},
		calmlens.JSON{"key": string(calmlens.FactReviewReason), "value": string(calmlens.PendingReviewReasonReported)},
		calmlens.JSON{"key": string(calmlens.FactUncertainCategories), "value": uncertainCategories},
	}
	m.addEvent(string(calmlens.EventAssetReviewRequested), string(calmlens.SeverityLow), a, mockAPIKeyActor(), facts)
}

// maxReporterID is the longest reporterId the API accepts after trimming.
const maxReporterID = 256

// recordReport adds a report's reported entry to the asset's history and sends asset.reported,
// like the API does for every report.
func (m *MockServerClient) recordReport(a, review calmlens.JSON, note, reporterID any, now int64) {
	m.appendHistory(a, calmlens.JSON{
		"type": string(calmlens.AssetHistoryReported), "at": now, "actor": historyActor(mockAPIKeyActor()),
		"reviewId": review["id"], "note": note, "reporterId": reporterID,
	})
	m.addEvent(string(calmlens.EventAssetReported), string(calmlens.SeverityLow), a, mockAPIKeyActor(), []any{
		assetNameFact(a),
		calmlens.JSON{"key": string(calmlens.FactAssetType), "value": a["type"]},
		calmlens.JSON{"key": string(calmlens.FactReviewID), "value": review["id"]},
		calmlens.JSON{"key": string(calmlens.FactNote), "value": note},
		calmlens.JSON{"key": string(calmlens.FactReporterID), "value": reporterID},
	})
}

// contentPurged is whether an asset's content was purged, like the API: it was purged by a
// reviewer, or removed by policy.
func contentPurged(a calmlens.JSON) bool {
	if text(section(section(a, "classification"), "moderation")["decision"]) == string(calmlens.ModerationStatusPurged) {
		return true
	}
	content := section(a, "content")
	if text(content["status"]) == string(calmlens.ContentStatusRemoved) && (text(content["removalReason"]) == string(calmlens.ContentRemovalReasonPolicy) || text(content["removalReason"]) == string(calmlens.ContentRemovalReasonDisposed)) {
		return true
	}
	history, _ := section(section(a, "classification"), "moderation")["history"].([]any)
	return slices.ContainsFunc(history, func(entry any) bool {
		return asJSON(entry)["type"] == string(calmlens.AssetHistoryDecided) && asJSON(entry)["decision"] == OutcomePurged && asJSON(entry)["applied"] == true
	})
}

// nextSequence returns the resource.sequence of the next event about the resource with ID id,
// like the API: 1 for its first event, then one more for each later one.
func (m *MockServerClient) nextSequence(id string) int64 {
	m.sequences[id]++
	return m.sequences[id]
}

// MockAPIKeyID is the ID of every mock API key: the ID of the Actor of the events its requests
// record, and of the actor of its history entries.
const MockAPIKeyID = "key_mock0000000000000000"

// mockAPIKeyActor is the actor of the events the mock's API key causes.
func mockAPIKeyActor() calmlens.Actor {
	return calmlens.Actor{Type: calmlens.ActorAPIKey, ID: calmlens.Ptr(MockAPIKeyID)}
}

// The actors of the mock's other events: a reviewer deciding through the Decide test hook (whose
// user ID the mock doesn't know) and automated moderation.
var (
	mockReviewerActor = calmlens.Actor{Type: calmlens.ActorUser}
	automatedActor    = calmlens.Actor{Type: calmlens.ActorAutomated}
)

// addEvent records an event about asset, caused by actor, in the feed. Its resource names the
// asset's external ID as it is when the event is recorded, or null, as the API's does.
func (m *MockServerClient) addEvent(eventType, severity string, a calmlens.JSON, actor calmlens.Actor, facts []any) {
	now := m.options.Now()
	m.events = append(m.events, calmlens.JSON{
		"id": m.options.CreateID("evt"), "projectId": m.options.ProjectID, "actor": calmlens.JSON{"type": actor.Type, "id": actor.ID},
		"type": eventType, "severity": severity, "title": eventType,
		"description": nil, "resource": calmlens.JSON{"kind": string(calmlens.EventResourceKindAsset), "id": a["id"], "externalId": a["externalId"], "sequence": m.nextSequence(text(a["id"]))},
		"facts": facts, "createdAt": now,
	})
}

// recordLifecycleEvent adds an asset.deleted, asset.trashed, asset.restored,
// asset.content-removed or asset.retried event caused by actor, like the API, with the batch-id
// fact when batchID is set. A deleted asset has no portal page to link its name to.
func (m *MockServerClient) recordLifecycleEvent(eventType string, a calmlens.JSON, actor calmlens.Actor, batchID string) {
	m.addEvent(eventType, string(calmlens.SeverityLow), a, actor, lifecycleFacts(eventType, a, batchID))
}

func lifecycleFacts(eventType string, a calmlens.JSON, batchID string) []any {
	name := calmlens.JSON{"key": string(calmlens.FactAssetName), "value": a["name"]}
	if eventType != string(calmlens.EventAssetDeleted) {
		name["url"] = "https://calmlens.com/go/asset/" + text(a["id"])
	}
	facts := []any{name, calmlens.JSON{"key": string(calmlens.FactAssetType), "value": a["type"]}}
	if batchID != "" {
		facts = append(facts, calmlens.JSON{"key": string(calmlens.FactBatchID), "value": batchID})
	}
	return facts
}

// isAsset is whether a JSON object in a response is an asset: it has an ID and the asset's
// upload, classification and content states.
func isAsset(value calmlens.JSON) bool {
	_, hasID := value["id"].(string)
	_, hasUpload := value["upload"].(map[string]any)
	_, hasClassification := value["classification"].(map[string]any)
	_, hasContent := value["content"].(map[string]any)
	return hasID && hasUpload && hasClassification && hasContent
}

// published is a response value as the API returns it: a copy in which every asset, at any depth
// (such as a page's items or a search result's asset), has its Sequence as it is now, the
// Resource.Sequence of its latest event or 0 before its first. The mock keeps the sequences itself
// rather than in DatabaseStorage, so seeded and edited assets get them too.
func (m *MockServerClient) published(value any) any {
	data, err := json.Marshal(value)
	if err != nil {
		return value
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	var copied any
	if decoder.Decode(&copied) != nil {
		return value
	}
	var walk func(any)
	walk = func(value any) {
		switch value := value.(type) {
		case map[string]any:
			if isAsset(value) {
				value["sequence"] = m.sequences[value["id"].(string)]
				// Like the API, the automated decision, built from the record, joins the stored
				// entries in time order, ahead of entries recorded in the same millisecond.
				moderation := section(section(value, "classification"), "moderation")
				history, _ := moderation["history"].([]any)
				if entry := m.moderatedEntry(value); entry != nil {
					history = append([]any{entry}, history...)
					sort.SliceStable(history, func(i, j int) bool {
						return historyTime(asJSON(history[i])["at"]) < historyTime(asJSON(history[j])["at"])
					})
				}
				if history == nil {
					history = []any{}
				}
				moderation["history"] = history
			}
			for _, child := range value {
				walk(child)
			}
		case []any:
			for _, child := range value {
				walk(child)
			}
		}
	}
	walk(copied)
	return copied
}

// DefaultProjectID is the project ID of a mock built without one.
const DefaultProjectID = "project-1"

// NewServerClient returns a mock client, with project ID DefaultProjectID unless Options.ProjectID
// is set. Invalid options are rejected like calmlens.NewServerClient.
func NewServerClient(options Options) (*MockServerClient, error) {
	if options.ProjectID == "" {
		options.ProjectID = DefaultProjectID
	}
	if options.APIKey == "" {
		options.APIKey = CreateMockAPIKey(nil)
	}
	if options.CreateID == nil {
		options.CreateID = newID
	}
	if options.Now == nil {
		var last atomic.Int64
		options.Now = func() int64 {
			for {
				previous := last.Load()
				next := max(time.Now().UnixMilli(), previous+1)
				if last.CompareAndSwap(previous, next) {
					return next
				}
			}
		}
	}
	if options.Moderate == nil {
		options.Moderate = DefaultModerate
	}
	if options.CDNBaseURL == "" {
		options.CDNBaseURL = "https://mock.calmlens.invalid/v1"
	}
	if options.MaxRetries == nil {
		options.MaxRetries = calmlens.Ptr(0)
	}
	db := options.DatabaseStorage
	if db == nil {
		db = &InMemoryDatabaseStorage{}
	}
	if db.Assets == nil {
		db.Assets = map[string]calmlens.JSON{}
	}
	if db.Folders == nil {
		db.Folders = map[string]calmlens.JSON{}
	}
	if db.Authors == nil {
		db.Authors = map[string]calmlens.JSON{}
	}
	if db.HashLists == nil {
		db.HashLists = map[string]calmlens.JSON{}
	}
	if db.HashListEntries == nil {
		db.HashListEntries = map[string]calmlens.JSON{}
	}
	for _, records := range []*map[string]calmlens.JSON{&db.Threads, &db.Posts} {
		if *records == nil {
			*records = map[string]calmlens.JSON{}
		}
	}
	images := options.ImageStorage
	if images == nil {
		images = &InMemoryImageStorage{}
	}
	if images.Content == nil {
		images.Content = map[string]*StoredContent{}
	}
	mock := &MockServerClient{DatabaseStorage: db, ImageStorage: images, options: options, lenses: map[string]calmlens.JSON{}, domains: map[string]calmlens.JSON{}, sharedPages: map[string]calmlens.JSON{}, uploads: map[string]*upload{}, replays: map[string]replay{}, servedURLs: map[string]servedURL{}, perceptualHashes: map[string]declaredHash{}, pendingReviews: map[string]calmlens.JSON{}, earlyReports: map[string]calmlens.JSON{}, moderatedAt: map[string]int64{}, entryOrder: map[string]int{}, sequences: map[string]int64{}, processingOptions: map[string]calmlens.JSON{}, config: newConfigurationStore()}
	client, err := calmlens.NewServerClient(calmlens.Options{IgnoreEnvironment: true, AppInfo: options.AppInfo, Logger: options.Logger, OnAttempt: options.OnAttempt, APIKey: options.APIKey, ProjectID: options.ProjectID, BaseURL: options.BaseURL, CDNBaseURL: options.CDNBaseURL, Timeout: options.Timeout, UploadTimeout: options.UploadTimeout, MaxRetries: options.MaxRetries, MaxResponseBytes: options.MaxResponseBytes, PartSizeBytes: options.PartSizeBytes, HTTPClient: &http.Client{Transport: transport{mock}}})
	if err != nil {
		return nil, err
	}
	base := options.BaseURL
	if base == "" {
		base = "https://api.calmlens.com/v1"
	}
	parsed, _ := url.Parse(base) // validated by calmlens.NewServerClient
	mock.basePath = strings.TrimRight(parsed.EscapedPath(), "/")
	mock.options.CDNBaseURL = strings.TrimRight(options.CDNBaseURL, "/")
	cdn, _ := url.Parse(mock.options.CDNBaseURL)
	mock.cdnPath = strings.TrimRight(cdn.EscapedPath(), "/")
	// The client's clock is the mock's (Options.Now), moved on by the waits it sleeps, so the
	// asset URLs it signs expire on the mock CDN's clock.
	clock.Set(client, func() time.Time {
		mock.mu.Lock()
		defer mock.mu.Unlock()
		return time.UnixMilli(mock.options.Now()).Add(mock.waited)
	}, func(ctx context.Context, d time.Duration) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		mock.mu.Lock()
		mock.waited += d
		mock.mu.Unlock()
		runtime.Gosched()
		return nil
	})
	mock.grants = keyGrants(options.APIKey)
	mock.ServerClient = client
	return mock, nil
}

// SignClientToken signs a client token with apiKey and projectID as ClientTokens.Sign does (with
// the same checks), but at now and with nonce, so a test can compare exact tokens.
func SignClientToken(apiKey, projectID string, options calmlens.SignClientTokenOptions, now time.Time, nonce string) (*calmlens.SignedClientToken, error) {
	signed, err := clock.SignClientToken(apiKey, projectID, options, now, nonce)
	if err != nil {
		return nil, err
	}
	return signed.(*calmlens.SignedClientToken), nil
}

// SignAssetURL signs an asset URL with apiKey as CDN.SignAssetURL does (with the same checks),
// for a client of projectID whose CDN is cdnBaseURL (https://cdn.calmlens.com/v1 when empty), but
// at now, so a test can compare exact URLs.
func SignAssetURL(apiKey, cdnBaseURL, projectID string, options calmlens.SignAssetURLOptions, now time.Time) (*calmlens.SignedAssetURL, error) {
	if cdnBaseURL == "" {
		cdnBaseURL = "https://cdn.calmlens.com/v1"
	}
	signed, err := clock.SignAssetURL(apiKey, strings.TrimRight(cdnBaseURL, "/"), projectID, options, now)
	if err != nil {
		return nil, err
	}
	return signed.(*calmlens.SignedAssetURL), nil
}

// keyGrants decodes the grants CreateMockAPIKey put in a key; other keys have none.
func keyGrants(apiKey string) []Grant {
	data, err := base64.RawURLEncoding.DecodeString(strings.TrimPrefix(apiKey, "sk_test_"))
	if err != nil {
		return nil
	}
	var grants []Grant
	if json.Unmarshal(data, &grants) != nil {
		return nil
	}
	return grants
}

// transport answers the embedded client's requests from memory. It is unexported so the
// mock does not expose a RoundTrip method.
type transport struct{ m *MockServerClient }

// RoundTrip implements http.RoundTripper.
func (t transport) RoundTrip(req *http.Request) (*http.Response, error) {
	var raw []byte
	var err error
	if req.Body != nil {
		raw, err = io.ReadAll(req.Body)
		req.Body.Close()
		if err != nil {
			return nil, err
		}
	}
	return t.m.roundTrip(req, raw)
}

// apiError is an API failure with the status the API uses for its code.
type apiError struct {
	code    calmlens.ErrorCode
	status  int
	details calmlens.JSON
	// message is the API's message, when the mock gives one; otherwise the code stands in.
	message string
	// issue is a validation refusal's issue until the operation answering the request gives it its
	// message (resolveIssue).
	issue *validationIssue
}

func (e *apiError) Error() string {
	if e.message != "" {
		return e.message
	}
	return string(e.code)
}

func fail(code calmlens.ErrorCode) error {
	status, ok := calmlens.PublicErrorStatus(code)
	if !ok {
		status = http.StatusBadRequest
	}
	return &apiError{code: code, status: status}
}

func (m *MockServerClient) roundTrip(req *http.Request, raw []byte) (*http.Response, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	sent := len(m.requests)
	started := time.Now()
	res, err := m.answer(req, raw)
	m.lastStatus = 0
	if res != nil && !strings.HasPrefix(req.URL.String(), m.options.CDNBaseURL+"/") {
		// Like the API's responses, with the time the in-memory API took as its total, so
		// attempts and errors get ServerTiming and ClientOverhead as live ones do.
		res.Header.Set("Server-Timing", fmt.Sprintf("total;dur=%.3f", float64(time.Since(started).Microseconds())/1000))
	}
	if res != nil {
		m.lastStatus = res.StatusCode
		if len(m.requests) > sent {
			status := res.StatusCode
			m.requests[len(m.requests)-1].Status = &status
		}
	}
	return res, err
}

// answer captures the request and answers it from memory; the caller holds m.mu.
func (m *MockServerClient) answer(req *http.Request, raw []byte) (*http.Response, error) {
	if err := req.Context().Err(); err != nil {
		return nil, err
	}
	if m.options.CompleteProcessing {
		if err := m.completeQueued(); err != nil {
			return nil, err
		}
	}
	cdn := strings.HasPrefix(req.URL.String(), m.options.CDNBaseURL+"/")
	prefix := m.basePath
	if cdn {
		prefix = m.cdnPath
	}
	escaped := strings.Split(strings.Trim(strings.TrimPrefix(req.URL.EscapedPath(), prefix), "/"), "/")
	parts := make([]string, len(escaped))
	for i := range escaped {
		parts[i], _ = url.PathUnescape(escaped[i])
	}
	captured := CapturedRequest{Method: req.Method, Path: "/" + strings.Join(parts, "/"), Query: req.URL.Query(), Header: req.Header.Clone(), RawBody: raw, CDN: cdn}
	if jsonBody(req.Header) && len(raw) > 0 {
		_ = json.Unmarshal(raw, &captured.Body)
	}
	// An upload form's options and file are kept apart, as the API reads them.
	formText, formFile, formErr := "", []byte(nil), error(nil)
	if isUploadForm(req.Header) {
		if formText, formFile, formErr = readUploadForm(req.Header, raw); formErr == nil {
			_ = json.Unmarshal([]byte(formText), &captured.Body)
			captured.File = formFile
		}
	}
	m.requests = append(m.requests, captured)
	m.requestCount++
	header := http.Header{"X-Request-Id": {fmt.Sprintf("req_mock_%d", m.requestCount)}}
	operations := operationsOf(req.Method, parts, req.URL.Query(), captured.Body, cdn)
	for index := range m.failures {
		queued := m.failures[index].RequestFailure
		if queued.Operation != "" && !contains(operations, queued.Operation) {
			continue
		}
		if m.failures[index].remaining > 0 {
			if m.failures[index].remaining--; m.failures[index].remaining == 0 {
				m.failures = append(m.failures[:index:index], m.failures[index+1:]...)
			}
		}
		if _, ok := calmlens.PublicErrorStatus(queued.Code); !ok {
			return nil, transportFailure(queued)
		}
		failure := fail(queued.Code).(*apiError)
		failure.details = queued.Details
		if queued.RetryAfter != nil {
			header.Set("Retry-After", strconv.Itoa(int(*queued.RetryAfter/time.Second)))
		}
		return m.jsonResponse(req, header, nil, failure), nil
	}
	if cdn {
		status, data, contentType := m.serve(req, parts, escaped, header)
		return response(req, status, header, contentType, data), nil
	}
	if req.Header.Get("X-Api-Key") != m.options.APIKey {
		return m.jsonResponse(req, header, nil, fail(calmlens.CodeAPIKeyInvalid)), nil
	}
	// HTTP stacks trim header values, so the API sees the key without surrounding whitespace. Every
	// write (POST, PUT, PATCH or DELETE) reads it, as the API's do; reads ignore it.
	idempotent := isWrite(req.Method)
	key := ""
	if idempotent {
		key = strings.Trim(req.Header.Get("Idempotency-Key"), " \t\r\n")
	}
	// Like the API, raw uploads are compared by query, Content-Type and length, not bytes, and an
	// upload form by its options and file length, not its boundary.
	compared, contentType, length := "", req.Header.Get("Content-Type"), len(raw)
	if jsonBody(req.Header) {
		compared = string(raw)
	}
	if isUploadForm(req.Header) && formErr == nil {
		compared, contentType, length = formText, "multipart/form-data", 0
	}
	fingerprint := strings.Join([]string{req.Method, req.URL.EscapedPath(), req.URL.RawQuery, contentType, req.Header.Get("X-Calmlens-Upload"), strconv.Itoa(length), compared}, "\n")
	if idempotent && len(req.Header.Values("Idempotency-Key")) > 0 {
		if !validIdempotencyKey(key) {
			return m.jsonResponse(req, header, nil, fail(calmlens.CodeIdempotencyInvalidKey)), nil
		}
		if saved, ok := m.replays[key]; ok {
			if saved.fingerprint != fingerprint {
				return m.jsonResponse(req, header, nil, fail(calmlens.CodeIdempotencyKeyReused)), nil
			}
			header.Set("Idempotent-Replayed", "true")
			if req.Header.Get("X-Calmlens-Upload") == "part" && isUploadForm(req.Header) {
				var original calmlens.JSON
				if json.Unmarshal(saved.data, &original) == nil {
					if asset, err := m.storedAsset(text(original["id"])); err == nil {
						data, _ := json.Marshal(m.published(asset))
						return response(req, saved.status, header, "application/json", data), nil
					}
				}
			}
			return response(req, saved.status, header, "application/json", saved.data), nil
		}
	}
	if req.Header.Get("Idempotency-Replay-Only") == "true" {
		return response(req, http.StatusNoContent, header, "", nil), nil
	}
	m.status = 0
	result, err := m.dispatch(req.Method, parts, req.URL.Query(), raw, req.Header)
	if refused := (*apiError)(nil); errors.As(err, &refused) {
		refused.resolveIssue(validationOperation(operations))
	}
	var invalidDecision *calmlens.Error
	if errors.As(err, &invalidDecision) {
		// Options.Moderate returned an invalid decision: the client returns its error as is.
		return nil, invalidDecision
	}
	res := m.jsonResponse(req, header, result, err)
	if err == nil {
		status := successStatus(operations)
		if m.status != 0 {
			status = m.status
		}
		setStatus(res, status)
	}
	// A failed request frees its key, like the API.
	if key != "" && err == nil {
		data, _ := json.Marshal(m.published(result))
		m.replays[key] = replay{fingerprint: fingerprint, status: res.StatusCode, data: data}
	}
	return res, nil
}

// isWrite reports whether method is one the API runs under its Idempotency-Key: a repeat with the
// same key replays the first response.
func isWrite(method string) bool {
	switch method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		return true
	}
	return false
}

// validIdempotencyKey is the API's rule for a key once HTTP has trimmed the header value: 1 to
// 255 printable ASCII characters.
func validIdempotencyKey(key string) bool {
	if key == "" || len(key) > 255 || key[0] == ' ' || key[len(key)-1] == ' ' {
		return false
	}
	for i := 0; i < len(key); i++ {
		if key[i] < 0x20 || key[i] > 0x7e {
			return false
		}
	}
	return true
}

// operationsOf names the JavaScript client methods a request can come from, for
// FailNextRequest. body is the request's decoded JSON body, if any: a text upload (its
// content.plainText) is text.classify's request alone, and a file or URL upload assets.classify's.
func operationsOf(method string, parts []string, q url.Values, body calmlens.JSON, cdn bool) []string {
	if cdn {
		if len(parts) >= 4 && parts[3] == string(calmlens.ResourceInfo) {
			return []string{"cdn.getAssetInfo"}
		}
		return []string{"cdn.serve"}
	}
	if len(parts) >= 3 && parts[0] == "projects" {
		switch route := strings.Join(parts[2:], "/"); {
		case route == "events":
			return []string{"events.list", "events.pages"}
		case route == "lenses" && method == "GET":
			return []string{"lenses.list", "lenses.iterate"}
		case route == "lenses" && method == "POST":
			return []string{"lenses.create"}
		case route == "lenses":
			return []string{"lenses.ensure"}
		case route == "folders" && method == "GET":
			return []string{"folders.list", "folders.iterate"}
		case route == "folders":
			return []string{"folders.create"}
		case route == "authors":
			return []string{"authors.list"}
		case len(parts) == 5 && parts[2] == "authors" && parts[4] == "signals":
			return []string{"authors.listSignals"}
		case len(parts) == 5 && parts[2] == "authors" && parts[4] == "export":
			return []string{"authors.export"}
		case len(parts) == 5 && parts[2] == "authors" && parts[4] == "avatar":
			return []string{"authors.deleteAvatar"}
		case len(parts) == 5 && parts[2] == "authors" && parts[4] == "profile":
			return []string{"authors.updateProfile"}
		case len(parts) == 5 && parts[2] == "authors" && parts[4] == "sessions":
			return []string{"authors.endSessions"}
		case len(parts) == 4 && parts[2] == "authors" && method == "GET":
			return []string{"authors.retrieve"}
		case len(parts) == 4 && parts[2] == "authors" && method == "PATCH":
			return []string{"authors.update"}
		case len(parts) == 4 && parts[2] == "authors":
			return []string{"authors.delete"}
		case route == "hash-lists" && method == "GET":
			return []string{"hashLists.list", "hashLists.iterate"}
		case route == "hash-lists":
			return []string{"hashLists.create"}
		case route == "discussion-imports":
			return []string{"discussions.import"}
		case route == "threads" && method == "POST":
			return []string{"threads.create"}
		case route == "threads":
			return []string{"threads.list", "threads.iterate"}
		case route == "posts":
			return []string{"posts.list", "posts.iterate"}
		case route == "domains" && method == "GET":
			return []string{"domains.list", "domains.iterate"}
		case route == "domains":
			return []string{"domains.create"}
		case route == "shared-pages" && method == "GET":
			return []string{"sharedPages.list", "sharedPages.iterate"}
		case route == "shared-pages":
			return []string{"sharedPages.create"}
		case route == "uploaders" && method == "GET":
			return []string{"uploaders.list", "uploaders.iterate"}
		case route == "uploaders" && method == "POST":
			return []string{"uploaders.create"}
		case route == "uploaders":
			return []string{"uploaders.ensure"}
		case route == "settings" && method == "GET":
			return []string{"projects.retrieveSettings"}
		case route == "usage" && method == "GET":
			return []string{"projects.retrieveUsage"}
		case route == "settings" && method == "PATCH":
			return []string{"projects.updateSettings"}
		case route == "settings":
			return []string{"projects.replaceSettings"}
		case route == "metadata-fields" && method == "GET":
			return []string{"metadataFields.list"}
		case route == "metadata-fields" && method == "POST":
			return []string{"metadataFields.create"}
		case route == "metadata-fields":
			return []string{"metadataFields.ensure"}
		case len(parts) == 4 && parts[2] == "metadata-fields" && method == "GET":
			return []string{"metadataFields.retrieve"}
		case len(parts) == 4 && parts[2] == "metadata-fields" && method == "PATCH":
			return []string{"metadataFields.update"}
		case len(parts) == 4 && parts[2] == "metadata-fields":
			return []string{"metadataFields.delete"}
		case route == "policy" && method == "GET":
			return []string{"policies.retrieveAssigned"}
		case route == "policy":
			return []string{"policies.assign"}
		case route == "assets" && method == "GET":
			return []string{"assets.list", "assets.iterate"}
		case route == "assets/search":
			return []string{"assets.search"}
		case route == "assets/batch":
			return []string{"assets.batch"}
		case len(parts) == 5 && parts[2] == "assets" && parts[3] == "by-external-id":
			return []string{"assets.retrieveByExternalId"}
		case route == "assets" && q.Get("wait") == "false":
			return []string{"assets.create"}
		case route == "assets":
			if _, isText := asJSON(body["content"])["plainText"].(string); isText {
				return []string{"text.classify"}
			}
			return []string{"assets.classify"}
		}
		return nil
	}
	if parts[0] == "policies" {
		switch suffix := strings.Join(parts[min(len(parts), 2):], "/"); {
		case len(parts) == 1 && method == "GET":
			return []string{"policies.list", "policies.iterate"}
		case len(parts) == 1:
			return []string{"policies.create"}
		case suffix == "reset":
			return []string{"policies.reset"}
		case suffix == "upgrade":
			return []string{"policies.upgrade"}
		case suffix == "automatic-updates":
			return []string{"policies.setAutomaticUpdates"}
		case method == "GET":
			return []string{"policies.retrieve"}
		case method == "PATCH":
			return []string{"policies.update"}
		}
		return []string{"policies.delete"}
	}
	if len(parts) < 2 {
		return nil
	}
	suffix := strings.Join(parts[2:], "/")
	switch {
	case parts[0] == "domains" && len(parts) == 2 && method == "GET":
		return []string{"domains.retrieve"}
	case parts[0] == "domains" && len(parts) == 2 && method == "PATCH":
		return []string{"domains.update"}
	case parts[0] == "domains" && len(parts) == 2:
		return []string{"domains.delete"}
	case parts[0] == "shared-pages" && len(parts) == 2 && method == "GET":
		return []string{"sharedPages.retrieve"}
	case parts[0] == "shared-pages" && len(parts) == 2 && method == "PATCH":
		return []string{"sharedPages.update"}
	case parts[0] == "shared-pages" && len(parts) == 2:
		return []string{"sharedPages.delete"}
	case parts[0] == "lenses" && method == "GET":
		return []string{"lenses.retrieve"}
	case parts[0] == "lenses" && method == "PATCH":
		return []string{"lenses.update"}
	case parts[0] == "lenses":
		return []string{"lenses.delete"}
	case parts[0] == "uploaders" && len(parts) == 2 && method == "GET":
		return []string{"uploaders.retrieve"}
	case parts[0] == "uploaders" && len(parts) == 2 && method == "PATCH":
		return []string{"uploaders.update"}
	case parts[0] == "uploaders" && len(parts) == 2:
		return []string{"uploaders.delete"}
	case parts[0] == "hash-lists" && len(parts) == 4 && parts[2] == "entries" && method == "DELETE":
		return []string{"hashLists.removeEntry"}
	case parts[0] == "hash-lists" && suffix == "entries" && method == "GET":
		return []string{"hashLists.listEntries", "hashLists.iterateEntries"}
	case parts[0] == "hash-lists" && suffix == "entries":
		return []string{"hashLists.addEntry"}
	case parts[0] == "hash-lists" && method == "GET":
		return []string{"hashLists.retrieve"}
	case parts[0] == "hash-lists" && method == "PATCH":
		return []string{"hashLists.update"}
	case parts[0] == "hash-lists":
		return []string{"hashLists.delete"}
	}
	switch {
	case parts[0] == "threads" && method == "GET":
		return []string{"threads.retrieve"}
	case parts[0] == "threads" && method == "DELETE":
		return []string{"threads.delete"}
	case parts[0] == "threads":
		return []string{"threads.update"}
	case parts[0] == "posts" && method == "GET":
		return []string{"posts.retrieve"}
	case parts[0] == "posts" && suffix == "decisions":
		return []string{"posts.decide"}
	case parts[0] == "posts":
		return []string{"posts.update"}
	}
	if parts[0] == "folders" {
		switch {
		case suffix == "move":
			return []string{"folders.move"}
		case method == "GET":
			return []string{"folders.retrieve"}
		case method == "PATCH":
			return []string{"folders.update"}
		case method == "DELETE":
			return []string{"folders.delete"}
		}
		return nil
	}
	switch {
	case suffix == "" && method == "GET":
		return []string{"assets.retrieve", "assets.waitForDecision", "events.retrieveAsset"}
	case suffix == "" && method == "PATCH":
		return []string{"assets.update"}
	case suffix == "" && method == "DELETE":
		return []string{"assets.delete"}
	case suffix == "content":
		return []string{"assets.removeContent"}
	case suffix == "children":
		return []string{"assets.listChildren", "assets.iterateChildren"}
	case suffix == "versions":
		return []string{"assets.listVersions", "assets.iterateVersions"}
	case suffix == "timeline":
		return []string{"assets.listTimeline", "assets.iterateTimeline"}
	case suffix == "restore":
		return []string{"assets.restore"}
	case suffix == "rollback":
		return []string{"assets.rollback"}
	case suffix == "similar":
		return []string{"assets.findSimilar"}
	case suffix == "parts":
		return []string{"assets.uploadPart"}
	case suffix == "decisions":
		return []string{"assets.decide"}
	case suffix == "review-requests":
		return []string{"assets.requestReview"}
	case suffix == "classify-features":
		return []string{"assets.classifyFeatures"}
	case suffix == "retry", suffix == "move":
		return []string{"assets." + suffix}
	case suffix == "complete":
		return []string{"assets.completeBundle"}
	}
	return nil
}

// Operations returns the names RequestFailure.Operation accepts, one per client method, named like
// the JavaScript client's method path, such as "assets.create". A part an upload splits off is
// "assets.uploadPart", although the client's OnAttempt hook reports it under the calling method,
// such as "assets.classify". FailNextRequest and FailRequests refuse any other name.
func Operations() []string { return slices.Clone(mockOperations) }

// mockOperations are the operation names operationsOf gives, for RequestFailure.Operation.
var mockOperations = []string{
	"assets.list", "assets.iterate", "assets.search", "assets.retrieve", "assets.retrieveByExternalId", "assets.waitForDecision",
	"assets.update", "assets.listChildren", "assets.iterateChildren", "assets.listVersions",
	"assets.iterateVersions", "assets.restore", "assets.rollback", "assets.findSimilar", "assets.listTimeline",
	"assets.iterateTimeline", "assets.create", "assets.classify", "assets.uploadPart", "assets.move",
	"assets.classifyFeatures", "assets.retry", "assets.completeBundle", "assets.decide", "assets.requestReview", "assets.removeContent", "assets.delete",
	"assets.batch", "text.classify", "cdn.serve", "cdn.getAssetInfo",
	"events.list", "events.pages", "events.retrieveAsset", "folders.list", "folders.iterate", "folders.retrieve",
	"folders.create", "folders.update", "folders.delete", "folders.move", "authors.list",
	"authors.retrieve", "authors.update", "authors.delete", "authors.listSignals", "authors.export", "authors.deleteAvatar", "authors.updateProfile", "authors.endSessions",
	"discussions.import",
	"domains.list", "domains.iterate", "domains.create", "domains.retrieve", "domains.update", "domains.delete",
	"sharedPages.list", "sharedPages.iterate", "sharedPages.create", "sharedPages.retrieve", "sharedPages.update", "sharedPages.delete",
	"threads.list", "threads.iterate", "threads.create", "threads.retrieve", "threads.update",
	"threads.delete",
	"posts.list", "posts.iterate", "posts.retrieve", "posts.update", "posts.decide",
	"hashLists.list",
	"hashLists.iterate", "hashLists.retrieve", "hashLists.create", "hashLists.update",
	"hashLists.delete", "hashLists.listEntries", "hashLists.iterateEntries", "hashLists.addEntry",
	"hashLists.removeEntry", "policies.list", "policies.iterate", "policies.retrieve",
	"policies.create", "policies.update", "policies.reset", "policies.upgrade",
	"policies.setAutomaticUpdates", "policies.delete", "policies.retrieveAssigned",
	"policies.assign", "lenses.list", "lenses.iterate", "lenses.create", "lenses.retrieve",
	"lenses.update", "lenses.delete", "lenses.ensure", "uploaders.list",
	"uploaders.iterate", "uploaders.retrieve", "uploaders.create", "uploaders.update", "uploaders.ensure", "uploaders.delete",
	"projects.retrieveSettings", "projects.retrieveUsage", "projects.replaceSettings", "projects.updateSettings",
	"metadataFields.list", "metadataFields.retrieve", "metadataFields.create", "metadataFields.update", "metadataFields.ensure",
	"metadataFields.delete",
}

// jsonResponse encodes result, or err as the API's error body and status.
func (m *MockServerClient) jsonResponse(req *http.Request, header http.Header, result any, err error) *http.Response {
	status := http.StatusOK
	if err != nil {
		var failure *apiError
		if !errors.As(err, &failure) {
			failure = &apiError{code: calmlens.CodeUploadPayloadInvalid, status: http.StatusBadRequest}
		}
		status = failure.status
		// The API's error body: requestId repeats the X-Request-Id header, and details is always
		// an object.
		details := failure.details
		if details == nil {
			details = calmlens.JSON{}
		}
		result = calmlens.JSON{"code": failure.code, "message": err.Error(), "requestId": header.Get("X-Request-Id"), "traceId": "mock-trace-" + string(failure.code), "details": details}
	}
	data, _ := json.Marshal(m.published(result))
	return response(req, status, header, "application/json", data)
}

// successStatus is the status the API answers a successful request with: 201 Created for a new
// folder, hash list, policy, lens, project, custom domain or thread, 202 Accepted for a queued batch, otherwise 200 OK.
// Adding a hash list entry sets its own status.
func successStatus(operations []string) int {
	switch {
	case contains(operations, "folders.create"), contains(operations, "hashLists.create"), contains(operations, "policies.create"), contains(operations, "lenses.create"), contains(operations, "domains.create"), contains(operations, "sharedPages.create"), contains(operations, "threads.create"), contains(operations, "uploaders.create"), contains(operations, "metadataFields.create"):
		return http.StatusCreated
	case contains(operations, "assets.batch"):
		return http.StatusAccepted
	}
	return http.StatusOK
}

func setStatus(res *http.Response, status int) {
	res.StatusCode = status
	res.Status = fmt.Sprintf("%d %s", status, http.StatusText(status))
}

func response(req *http.Request, status int, header http.Header, contentType string, data []byte) *http.Response {
	if contentType != "" {
		header.Set("Content-Type", contentType)
	}
	header.Set("Content-Length", strconv.Itoa(len(data)))
	body := data
	if req.Method == http.MethodHead {
		body = nil
	}
	return &http.Response{
		Status: fmt.Sprintf("%d %s", status, http.StatusText(status)), StatusCode: status,
		Proto: "HTTP/1.1", ProtoMajor: 1, ProtoMinor: 1, Header: header,
		Body: io.NopCloser(bytes.NewReader(body)), ContentLength: int64(len(data)), Request: req,
	}
}

// duplicateExternalID is asset/duplicate-external-id naming holder, the stored asset that has the
// external ID, in details["assetId"], like the API.
func duplicateExternalID(holder calmlens.JSON) error {
	failure := fail(calmlens.CodeAssetDuplicateExternalID).(*apiError)
	failure.details = calmlens.JSON{"assetId": holder["id"]}
	return failure
}

// asset is the project's asset with this ID. Like the API (uzeAssetWithAccessOrThrow), an asset in
// the trash acts as deleted: only the trash's own operations (retrieving with includeTrashed,
// restoring, deleting for good) see it, through storedAsset, and they check assets:trash with
// requireGrant.
func (m *MockServerClient) asset(id string) (calmlens.JSON, error) {
	a, err := m.storedAsset(id)
	if err == nil && a["trashedAt"] != nil {
		return nil, fail(calmlens.CodeAssetNotFound)
	}
	return a, err
}

// storedAsset is the project's asset with this ID, in the trash or not.
func (m *MockServerClient) storedAsset(id string) (calmlens.JSON, error) {
	a := m.DatabaseStorage.Assets[id]
	if a == nil || a["projectId"] != m.options.ProjectID {
		return nil, fail(calmlens.CodeAssetNotFound)
	}
	return a, nil
}

// requireGrant is auth/permission-denied, naming action in its details, unless the API key holds
// action in folder, as the API's permission check refuses it. The mock's default key has no grants
// and holds every permission, as a full-access key does; give it grants (SetAPIKeyGrants or
// CreateMockAPIKey) to check what a narrower key may do.
func (m *MockServerClient) requireGrant(action, folder string) error {
	if len(m.grants) == 0 || m.keyAllows(folder, m.options.APIKey, action) {
		return nil
	}
	failure := fail(calmlens.CodeAuthPermissionDenied).(*apiError)
	failure.details = calmlens.JSON{"permission": action}
	return failure
}

func (m *MockServerClient) folder(id string) (calmlens.JSON, error) {
	f := m.DatabaseStorage.Folders[id]
	if f == nil || f["projectId"] != m.options.ProjectID {
		return nil, fail(calmlens.CodeFolderNotFound)
	}
	return f, nil
}

func (m *MockServerClient) unique(name, parent, exclude any) error {
	for id, f := range m.DatabaseStorage.Folders {
		if id != exclude && f["projectId"] == m.options.ProjectID && f["name"] == name && f["parentId"] == parent {
			return fail(calmlens.CodeFolderDuplicateName)
		}
	}
	return nil
}

func text(value any) string {
	if s, ok := plain(value).(string); ok {
		return s
	}
	return ""
}

func number(value any) float64 {
	n, _ := asNumber(value)
	return n
}

var errUnknownRoute = &apiError{code: calmlens.CodeRequestRouteNotFound, status: http.StatusNotFound}

const (
	maxAssetMetadataItems = 100
	maxMetadataBytes      = 16384
)

var isoDatePattern = regexp.MustCompile(`(?i)^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$`)

func parseISODate(raw string) bool {
	if !isoDatePattern.MatchString(raw) {
		return false
	}
	layouts := []string{
		time.RFC3339Nano,
		"2006-01-02T15:04:05.999999999-0700",
		"2006-01-02T15:04:05-0700",
		"2006-01-02 15:04:05.999999999Z07:00",
		"2006-01-02 15:04:05Z07:00",
		"2006-01-02 15:04:05.999999999-0700",
		"2006-01-02 15:04:05-0700",
		"2006-01-02T15:04:05.999999999",
		"2006-01-02 15:04:05.999999999",
		"2006-01-02T15:04",
		"2006-01-02 15:04",
		"2006-01-02",
	}
	for _, layout := range layouts {
		if _, err := time.Parse(layout, raw); err == nil {
			return true
		}
	}
	return false
}

func hasASCIIControl(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] < 0x20 || s[i] == 0x7f {
			return true
		}
	}
	return false
}

// normalizeMetadata converts a { [fieldId]: value } map or legacy [{ id, value }] array into a
// plain map, leaving other values nil.
func normalizeMetadata(metadata any) map[string]any {
	if obj, ok := metadata.(map[string]any); ok {
		return obj
	}
	items, ok := metadata.([]any)
	if !ok {
		return nil
	}
	out := make(map[string]any, len(items))
	for _, raw := range items {
		item, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		if id, ok := item["id"].(string); ok {
			out[id] = item["value"]
		}
	}
	return out
}

// checkMetadata refuses metadata the API's schema refuses: null, a JSON object, or a legacy
// [{ id, value }] array of up to 100 entries taking up to 16 KiB as JSON.
func checkMetadata(metadata any) error {
	if metadata == nil {
		return nil
	}
	switch v := metadata.(type) {
	case []any:
		for i, raw := range v {
			item, ok := raw.(map[string]any)
			if !ok {
				return validation("validation/invalid-type", fmt.Sprintf("metadata.%d", i), raw)
			}
			id, isStr := item["id"].(string)
			if !isStr {
				return validation("validation/invalid-type", fmt.Sprintf("metadata.%d.id", i), field(item, "id"))
			}
			if id == "" || len(utf16.Encode([]rune(id))) >= 256 || hasASCIIControl(id) {
				return validation("validation/invalid-value", fmt.Sprintf("metadata.%d.id", i), id)
			}
			if _, hasValue := item["value"]; !hasValue {
				return validation("validation/invalid-value", fmt.Sprintf("metadata.%d.value", i), absent)
			}
		}
		if len(v) > maxAssetMetadataItems {
			return validation("validation/too-big", "metadata", metadata)
		}
		if encoded, err := json.Marshal(v); err != nil || len(encoded) > maxMetadataBytes {
			return validation("validation/too-big", "metadata", metadata)
		}
		return nil
	case map[string]any:
		if len(v) > maxAssetMetadataItems {
			return validation("validation/too-big", "metadata", metadata)
		}
		if encoded, err := json.Marshal(v); err != nil || len(encoded) > maxMetadataBytes {
			return validation("validation/too-big", "metadata", metadata)
		}
		return nil
	default:
		return validation("validation/invalid-value", "metadata", metadata)
	}
}

// cleanMetadata normalizes metadata and drops null entries, returning a fresh metadata map.
func cleanMetadata(metadata any) calmlens.JSON {
	cleaned := calmlens.JSON{}
	for k, v := range normalizeMetadata(metadata) {
		if v != nil {
			cleaned[k] = v
		}
	}
	return cleaned
}

// assertValidMetadata validates metadata shape, size and declared metadata field types.
func (m *MockServerClient) assertValidMetadata(metadata any) error {
	if err := checkMetadata(metadata); err != nil {
		return err
	}
	obj := normalizeMetadata(metadata)
	if obj == nil || len(m.config.fields) == 0 {
		return nil
	}
	fieldsByID := map[string]calmlens.JSON{}
	for _, f := range m.config.fields {
		fieldsByID[text(f["id"])] = f
	}
	issues := []any{}
	for _, key := range slices.Sorted(maps.Keys(obj)) {
		val := obj[key]
		if val == nil {
			continue
		}
		fieldDef := fieldsByID[key]
		if fieldDef == nil {
			continue
		}
		path := "metadata." + key
		switch text(fieldDef["type"]) {
		case "string":
			if _, ok := val.(string); !ok {
				issues = append(issues, calmlens.JSON{"path": path, "message": "Expected a string for " + key, "code": string(calmlens.CodeValidationInvalidType)})
			}
		case "number":
			n, ok := val.(float64)
			if !ok || math.IsNaN(n) || math.IsInf(n, 0) {
				issues = append(issues, calmlens.JSON{"path": path, "message": "Expected a finite number for " + key, "code": string(calmlens.CodeValidationInvalidType)})
			}
		case "boolean":
			if _, ok := val.(bool); !ok {
				issues = append(issues, calmlens.JSON{"path": path, "message": "Expected a boolean for " + key, "code": string(calmlens.CodeValidationInvalidType)})
			}
		case "date":
			s, ok := val.(string)
			if !ok {
				issues = append(issues, calmlens.JSON{"path": path, "message": "Expected an ISO-8601 date string for " + key, "code": string(calmlens.CodeValidationInvalidType)})
			} else if !parseISODate(s) {
				issues = append(issues, calmlens.JSON{"path": path, "message": "Expected a valid ISO-8601 date for " + key, "code": string(calmlens.CodeValidationInvalidValue)})
			}
		case "select":
			s, ok := val.(string)
			allowed, _ := fieldDef["allowedValues"].([]any)
			if !ok {
				issues = append(issues, calmlens.JSON{"path": path, "message": "Expected a string for " + key, "code": string(calmlens.CodeValidationInvalidType)})
			} else if !slices.Contains(allowed, any(s)) {
				names := make([]string, len(allowed))
				for i, item := range allowed {
					names[i] = text(item)
				}
				issues = append(issues, calmlens.JSON{"path": path, "message": "Expected one of the allowed values for " + key + ": " + strings.Join(names, ", "), "code": string(calmlens.CodeValidationInvalidValue)})
			}
		case "url":
			s, ok := val.(string)
			if !ok {
				issues = append(issues, calmlens.JSON{"path": path, "message": "Expected a URL string for " + key, "code": string(calmlens.CodeValidationInvalidType)})
			} else {
				u, err := url.Parse(s)
				if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
					issues = append(issues, calmlens.JSON{"path": path, "message": "Expected a valid HTTP(S) URL for " + key, "code": string(calmlens.CodeValidationInvalidValue)})
				}
			}
		}
	}
	if len(issues) == 0 {
		return nil
	}
	msg := fmt.Sprintf("The request has %d problems; details.issues lists each.", len(issues))
	if len(issues) == 1 {
		first := asJSON(issues[0])
		msg = text(first["path"]) + ": " + text(first["message"])
	}
	return &apiError{
		code:    calmlens.CodeValidationInvalidRequest,
		status:  http.StatusBadRequest,
		message: msg,
		details: calmlens.JSON{"issues": issues},
	}
}

// coercedIntRange is intRange for a field the API reads with z.coerce.number(): the text sent is
// read as JavaScript's Number reads it (coercedNumber), so blank text is 0 and text that isn't a
// number is NaN.
func coercedIntRange(q url.Values, name string, fallback, low, high int) (int, error) {
	if !q.Has(name) {
		return fallback, nil
	}
	value := q.Get(name)
	parsed := coercedNumber(value)
	switch {
	case !wholeNumber(parsed):
		return 0, validation("validation/invalid-type", name, value)
	case parsed < float64(low):
		return 0, validation("validation/too-small", name, value)
	case parsed > float64(high):
		return 0, validation("validation/too-big", name, value)
	}
	return int(parsed), nil
}

// coercedPositiveInt reads a field the API reads with z.coerce.number() and takes as a whole number
// above 0, such as a part's number or size.
func coercedPositiveInt(path string, value any) (int64, error) {
	parsed := coercedNumber(value)
	switch {
	case !wholeNumber(parsed):
		return 0, validation("validation/invalid-type", path, value)
	case parsed <= 0:
		return 0, validation("validation/too-small", path, value)
	}
	return int64(parsed), nil
}

// wholeNumber is whether n is a finite whole number, as zod's int() requires.
func wholeNumber(n float64) bool {
	return !math.IsNaN(n) && !math.IsInf(n, 0) && n == math.Trunc(n)
}

// intRange reads an integer query parameter that must be within [low, high], or fallback when
// it is absent.
func intRange(q url.Values, name string, fallback, low, high int) (int, error) {
	if !q.Has(name) {
		return fallback, nil
	}
	value := q.Get(name)
	parsed, ok := queryNumber(value)
	switch {
	case !ok || parsed != math.Trunc(parsed):
		// Like the API's query coercion, a value the field refuses as the wrong type is reported as
		// the string sent.
		return 0, validation("validation/invalid-type", name, value)
	case parsed < float64(low):
		return 0, validation("validation/too-small", name, parsed)
	case parsed > float64(high):
		return 0, validation("validation/too-big", name, parsed)
	}
	return int(parsed), nil
}

const (
	// defaultPageSize is how many items every cursor list returns when the query has no pageSize.
	defaultPageSize   = 50
	maxEventsPageSize = 100
	maxPageSize       = 100
	maxSearchPageSize = 20
	// maxSimilarAssets is the most assets one GET /assets/{id}/similar returns.
	maxSimilarAssets  = 20
	maxSearchQuery    = 200
	maxFolderPageSize = 100
	minMultipartPart  = 5 * 1024 * 1024
	maxMultipartImage = 20 * 1024 * 1024
	// The API's other plan size limits (uploadLimit).
	maxDirectImageUpload   = 10 * 1024 * 1024
	maxMediaUpload         = 50 * 1024 * 1024
	maxLongMediaUpload     = 2 * 1024 * 1024 * 1024
	maxPDFUpload           = 2000 * 1024 * 1024
	maxOtherDocumentUpload = 50 * 1024 * 1024
	maxFileUpload          = 5000 * 1024 * 1024
	maxUploadParts         = 10_000 // the most parts an upload can have, as in the API
	mockThumbHash          = "1QcSHQRnh493V4dIh4eXh1h4kJUI"
	mockAverageColor       = "#7f7f7f"
	defaultContentType     = "application/octet-stream"
	cdnProtectionPolicy    = "sandbox; default-src 'none'"
)

// jsonBody reports a request whose body is JSON: an application/json body that isn't a raw upload's
// content, which may be JSON too.
func jsonBody(headers http.Header) bool {
	upload := headers.Get("X-CalmLens-Upload")
	return headers.Get("Content-Type") == "application/json" && upload != "content" && upload != "part"
}

func (m *MockServerClient) dispatch(method string, parts []string, q url.Values, raw []byte, headers http.Header) (any, error) {
	body := calmlens.JSON{}
	if jsonBody(headers) && len(raw) > 0 {
		if err := json.Unmarshal(raw, &body); err != nil {
			return nil, fail(calmlens.CodeUploadPayloadInvalid)
		}
	}
	now := m.options.Now()
	if len(parts) >= 1 && parts[0] == "policies" {
		return m.policyRoute(method, parts[1:], body, q)
	}
	if len(parts) < 2 {
		return nil, errUnknownRoute
	}
	if parts[0] == "projects" && len(parts) >= 3 {
		if parts[1] != m.options.ProjectID {
			return nil, fail(calmlens.CodeAPIKeyProjectMismatch)
		}
		route := strings.Join(parts[2:], "/")
		switch {
		case route == "events" && method == "GET":
			return m.listEvents(q)
		case route == "lenses" && method == "PUT":
			return m.ensureLenses(body, now)
		case route == "lenses" && method == "GET":
			return m.listLenses(q)
		case route == "lenses" && method == "POST":
			return m.createLens(body, now)
		case route == "policy":
			return m.projectPolicyRoute(method, body)
		case route == "uploaders" && method == "GET":
			return m.listUploaders(q)
		case route == "uploaders" && method == "POST":
			return m.createUploader(body, now)
		case route == "uploaders" && method == "PUT":
			return m.ensureUploaders(body, now)
		case route == "settings" && method == "GET":
			return m.projectSettings(), nil
		case route == "usage" && method == "GET":
			return m.retrieveProjectUsage(q, now)
		case route == "settings" && method == "PUT":
			return m.updateProjectSettings(body)
		case route == "settings" && method == "PATCH":
			return m.patchProjectSettings(body)
		case route == "metadata-fields" && method == "GET":
			return m.metadataFields(), nil
		case route == "metadata-fields" && method == "POST":
			return m.createMetadataField(body)
		case route == "metadata-fields" && method == "PUT":
			return m.ensureMetadataFields(body)
		case len(parts) == 4 && parts[2] == "metadata-fields" && method == "GET":
			return m.getMetadataField(parts[3])
		case len(parts) == 4 && parts[2] == "metadata-fields" && method == "PATCH":
			return m.updateMetadataField(parts[3], body)
		case len(parts) == 4 && parts[2] == "metadata-fields" && method == "DELETE":
			return m.deleteMetadataField(parts[3], q)
		case route == "folders" && method == "GET":
			return m.listFolders(q)
		case route == "folders" && method == "POST":
			return m.createFolder(body, now)
		case route == "authors" && method == "GET":
			return m.listAuthors(q)
		case len(parts) == 4 && parts[2] == "authors":
			return m.authorRoute(method, parts[3], body, now)
		case len(parts) == 5 && parts[2] == "authors" && parts[4] == "signals" && method == "GET":
			return m.listAuthorSignals(parts[3], q)
		case len(parts) == 5 && parts[2] == "authors" && parts[4] == "export" && method == "GET":
			return m.exportAuthor(parts[3])
		case len(parts) == 5 && parts[2] == "authors" && parts[4] == "avatar" && method == "DELETE":
			// The mock keeps no pictures, so there is none to remove.
			author, err := m.findAuthor(parts[3])
			if err != nil {
				return nil, err
			}
			return m.toAuthor(author, m.authorStrikes()), nil
		case len(parts) == 5 && parts[2] == "authors" && parts[4] == "profile" && method == "PATCH":
			return m.updateAuthorProfile(parts[3], body)
		case len(parts) == 5 && parts[2] == "authors" && parts[4] == "sessions" && method == "DELETE":
			// The mock keeps no comments sessions, so there is none to end.
			if _, err := m.findAuthor(parts[3]); err != nil {
				return nil, err
			}
			return calmlens.JSON{}, nil
		case route == "hash-lists" && method == "GET":
			return m.listHashLists(q)
		case route == "hash-lists" && method == "POST":
			return m.createHashList(body, now)
		case route == "discussion-imports" && method == "POST":
			return m.importDiscussions(m.options.ProjectID, body, now)
		case route == "threads" && method == "GET":
			return m.listThreads(m.options.ProjectID, q)
		case route == "threads" && method == "POST":
			return m.createThread(m.options.ProjectID, body, now)
		case route == "posts" && method == "GET":
			return m.listPosts(m.options.ProjectID, q)
		case route == "domains" && method == "GET":
			return m.listDomains(q)
		case route == "domains" && method == "POST":
			return m.createDomain(body, now)
		case route == "shared-pages" && method == "GET":
			return m.listSharedPages(q, now)
		case route == "shared-pages" && method == "POST":
			return m.createSharedPage(body, now)
		case route == "assets" && method == "GET":
			return m.listAssets(q)
		case route == "assets/search" && method == "GET":
			return m.search(q)
		case route == "assets/batch" && method == "POST":
			return m.batchAssets(body, now)
		case len(parts) == 5 && parts[2] == "assets" && parts[3] == "by-external-id" && method == "GET":
			return m.findByExternalID(parts[4])
		case route == "assets" && method == "POST":
			return m.createAsset(headers, body, q, raw, now)
		}
		return nil, errUnknownRoute
	}
	id := parts[1]
	suffix := strings.Join(parts[2:], "/")
	switch parts[0] {
	case "assets":
		if method == "POST" && suffix == "decisions" {
			return m.decideAsset(id, body)
		}
		if method == "POST" && suffix == "review-requests" {
			return m.requestReview(id, body)
		}
		if method == "GET" && suffix == "timeline" {
			return m.listTimeline(id, q)
		}
		return m.assetRoute(method, id, suffix, body, q, raw, now)
	case "folders":
		return m.folderRoute(method, id, suffix, body, now)
	case "hash-lists":
		return m.hashListRoute(method, id, suffix, body, q, now)
	case "lenses":
		return m.lensRoute(method, id, suffix, body, now)
	case "uploaders":
		return m.uploaderRoute(method, id, suffix, body, now)
	case "domains":
		return m.domainRoute(method, id, suffix, body, now)
	case "shared-pages":
		return m.sharedPageRoute(method, id, suffix, body, now)
	case "threads":
		return m.threadRoute(method, id, suffix, body)
	case "posts":
		return m.postRoute(method, id, suffix, body, now)
	}
	return nil, errUnknownRoute
}

// listTimeline lists an asset's findings timeline like the API (publicGetAssetTimeline.ts):
// refused while a safety hold is on. The mock analyses no audio or video, so it keeps no
// segments: every timeline is empty, and no cursor continues one.
func (m *MockServerClient) listTimeline(id string, q url.Values) (any, error) {
	a, err := m.asset(id)
	if err != nil {
		return nil, err
	}
	if _, err = intRange(q, "pageSize", defaultPageSize, 1, maxPageSize); err != nil {
		return nil, err
	}
	if section(a, "content")["safetyHold"] != nil {
		return nil, &apiError{code: calmlens.CodeAssetHeld, status: http.StatusLocked, details: calmlens.JSON{"hold": "safety"}}
	}
	if q.Has("cursor") {
		return nil, fail(calmlens.CodeCursorInvalid)
	}
	return calmlens.JSON{"items": []any{}, "nextCursor": nil, "hasMore": false}, nil
}

// isAboutAsset is whether a stored event is about the asset with ID assetID.
func isAboutAsset(event calmlens.JSON, assetID string) bool {
	resource, _ := event["resource"].(calmlens.JSON)
	return resource != nil && resource["kind"] == string(calmlens.EventResourceKindAsset) && resource["id"] == assetID
}

// listEvents reads the feed like the API: without cursor, no events and a nextCursor for now;
// with cursor (or from since), up to pageSize (default 50, at most 100) events added since, oldest first.
// nextCursor is never null: it is where to keep polling from.
func (m *MockServerClient) listEvents(q url.Values) (any, error) {
	size, err := intRange(q, "pageSize", defaultPageSize, 1, maxEventsPageSize)
	if err != nil {
		return nil, err
	}
	// types is a comma-separated list of event types and assetId an asset ID, as the API takes.
	var types []string
	if q.Has("types") {
		types = strings.Split(q.Get("types"), ",")
		if index := slices.IndexFunc(types, func(t string) bool { return !eventTypePattern.MatchString(t) }); index >= 0 {
			return nil, validation("validation/invalid-value", "types."+strconv.Itoa(index), types[index])
		}
		types = sortedUnique(types)
	}
	assetID := q.Get("assetId")
	if q.Has("assetId") && !assetIDPattern.MatchString(assetID) {
		return nil, validation("validation/invalid-format", "assetId", assetID)
	}
	matches := func(event calmlens.JSON) bool {
		return (len(types) == 0 || slices.Contains(types, text(event["type"]))) && (assetID == "" || isAboutAsset(event, assetID))
	}
	// Cursors are "<sequence>_mock~<filters>": the number of events already read and, like the
	// API, the filters they belong to. The mock's key holds every permission, so no event type is
	// excluded.
	filters := base64.RawURLEncoding.EncodeToString([]byte(strings.Join(types, ",") + "|" + assetID))
	cursor := q.Get("cursor")
	// since starts from the first event created at or after it, in place of a cursor.
	position := len(m.events)
	switch {
	case q.Has("since") && cursor != "":
		return nil, validation("validation/invalid-value", "since", q.Get("since"))
	case q.Has("since"):
		since, ok := queryNumber(q.Get("since"))
		if !ok || since != math.Trunc(since) {
			return nil, validation("validation/invalid-type", "since", q.Get("since"))
		}
		if since < 0 {
			return nil, validation("validation/too-small", "since", since)
		}
		position = slices.IndexFunc(m.events, func(event calmlens.JSON) bool { return number(event["createdAt"]) >= float64(since) })
		if position < 0 {
			position = len(m.events)
		}
	case cursor == "":
		position = 0
	default:
		sequence, rest, ok := strings.Cut(cursor, "_mock~")
		var err error
		position, err = strconv.Atoi(sequence)
		if !ok || rest != filters || err != nil || position < 0 || position > len(m.events) {
			return nil, fail(calmlens.CodeCursorInvalid)
		}
	}
	events := []calmlens.JSON{}
	next := position
	for ; next < len(m.events) && len(events) < size; next++ {
		if matches(m.events[next]) {
			events = append(events, m.events[next])
		}
	}
	more := slices.ContainsFunc(m.events[next:], matches)
	return calmlens.JSON{"items": events, "nextCursor": fmt.Sprintf("%d_mock~%s", next, filters), "hasMore": more, "excludedTypes": []string{}}, nil
}

// eventTypePattern is an event type's shape (resource.action): the mock checks types without
// the event catalog.
var eventTypePattern = regexp.MustCompile(`^[a-z][a-z-]*\.[a-z][a-z-]*$`)

// sortedUnique returns values sorted, without repeats.
func sortedUnique(values []string) []string {
	sorted := slices.Clone(values)
	slices.Sort(sorted)
	return slices.Compact(sorted)
}

// lensFields are the fields of a lens definition.
var lensFields = []string{"name", "description", "type", "active", "renderOnUpload", "transform"}

// transformHexColour is a colour the API and CDN accept besides transparent: 3, 4, 6 or 8 hex
// digits with an optional "#" (HEX_COLOUR).
var transformHexColour = regexp.MustCompile(`^#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$`)

// overlayExtraCharacters are the Latin Extended-A letters and punctuation beyond Latin-1 that
// every overlay font draws (OVERLAY_CHARACTERS).
const overlayExtraCharacters = "ĀāĂăĄąĆćČčĎďĒēĘęĚěĞğĪīİıŁłŃńŇňŌōŐőŒœŘřŚśŞşŠšŤťŪūŮůŰűŹźŻżŽž‘’‚“”„–—…•€™‹›"

// drawableOverlayRune reports whether overlay text may use r: line breaks, printable ASCII,
// Latin-1 less the soft hyphen, and overlayExtraCharacters.
func drawableOverlayRune(r rune) bool {
	return r == '\n' || r >= 0x20 && r <= 0x7e || r >= 0xa0 && r <= 0xff && r != 0xad || strings.ContainsRune(overlayExtraCharacters, r)
}

// refusedTransformValues returns, in key order, the dotted keys of transform options whose values
// the API and CDN refuse beyond the schema (validateTransformOptions): a colour that is neither hex
// nor transparent, and overlay text with a character the overlay fonts can't draw. Values of
// other types are left to the schema.
func refusedTransformValues(options map[string]any) []string {
	refused := []string{}
	var walk func(value any, key string)
	walk = func(value any, key string) {
		switch value := value.(type) {
		case map[string]any:
			for _, name := range slices.Sorted(maps.Keys(value)) {
				child := name
				if key != "" {
					child = key + "." + name
				}
				walk(value[name], child)
			}
		case []any:
			for index, item := range value {
				walk(item, key+"."+strconv.Itoa(index))
			}
		case string:
			parts := strings.Split(key, ".")
			switch {
			case contract.IsTransformColourKey(key):
				if value != "transparent" && !transformHexColour.MatchString(value) {
					refused = append(refused, key)
				}
			case len(parts) == 3 && parts[0] == "overlays" && parts[2] == "text":
				if strings.ContainsFunc(value, func(r rune) bool { return !drawableOverlayRune(r) }) {
					refused = append(refused, key)
				}
			}
		}
	}
	walk(options, "")
	return refused
}

// checkLensTransform refuses a lens's transform, sent at path, with a value refusedTransformValues
// names, as the API's lens schema does: validation/invalid-value at the option.
func checkLensTransform(definition map[string]any, path string) error {
	transform, isObject := definition["transform"].(map[string]any)
	if !isObject {
		return nil
	}
	if keys := refusedTransformValues(transform); len(keys) > 0 {
		key := keys[0]
		var value any = transform
		for _, part := range strings.Split(key, ".") {
			if index, err := strconv.Atoi(part); err == nil {
				value = value.([]any)[index]
			} else {
				value = value.(map[string]any)[part]
			}
		}
		return validation("validation/invalid-value", path+"."+key, value)
	}
	return nil
}

// ensureLenses saves each definition in order like the API: a new identifier is created, an
// unchanged definition returns the stored lens, and a changed one is updated in place.
func (m *MockServerClient) ensureLenses(body calmlens.JSON, now int64) (any, error) {
	definitions, isList := body["lenses"].([]any)
	if !isList {
		return nil, validation("validation/invalid-type", "lenses", field(body, "lenses"))
	}
	if len(definitions) == 0 {
		return nil, validation("validation/too-small", "lenses", definitions)
	}
	for index, value := range definitions {
		definition, ok := value.(map[string]any)
		if !ok {
			return nil, validation("validation/invalid-type", "lenses."+strconv.Itoa(index), value)
		}
		if err := checkLensTransform(definition, "lenses."+strconv.Itoa(index)+".transform"); err != nil {
			return nil, err
		}
	}
	result := []calmlens.JSON{}
	for _, value := range definitions {
		definition := value.(map[string]any)
		old := m.lenses[text(definition["identifier"])]
		if old == nil {
			result = append(result, m.saveNewLens(definition, now))
			continue
		}
		// Unlike an update, an ensure gives the whole definition: leaving active out means true.
		if _, sent := definition["active"]; !sent {
			definition = maps.Clone(definition)
			definition["active"] = true
		}
		result = append(result, m.changeLens(old, definition, now))
	}
	return calmlens.JSON{"lenses": result}, nil
}

// saveNewLens stores a lens from definition; like the API, it is active unless that says otherwise.
func (m *MockServerClient) saveNewLens(definition map[string]any, now int64) calmlens.JSON {
	lens := calmlens.JSON{"id": m.options.CreateID("lens"), "projectId": m.options.ProjectID, "description": nil, "active": true, "renderOnUpload": false, "createdAt": now, "updatedAt": now}
	for key, item := range definition {
		lens[key] = item
	}
	m.lenses[text(lens["identifier"])] = lens
	return lens
}

// changeLens returns old unchanged when changes leave its definition as it is, and otherwise
// stores it with changes applied.
func (m *MockServerClient) changeLens(old calmlens.JSON, changes map[string]any, now int64) calmlens.JSON {
	same := true
	for _, key := range lensFields {
		if item, ok := changes[key]; ok {
			a, _ := json.Marshal(old[key])
			b, _ := json.Marshal(item)
			same = same && bytes.Equal(a, b)
		}
	}
	if same {
		return old
	}
	lens := calmlens.JSON{}
	for key, item := range old {
		lens[key] = item
	}
	for _, key := range lensFields {
		if item, ok := changes[key]; ok {
			lens[key] = item
		}
	}
	lens["updatedAt"] = now
	m.lenses[text(lens["identifier"])] = lens
	return lens
}

// listLenses pages the project's lenses, newest first unless sort says otherwise.
func (m *MockServerClient) listLenses(q url.Values) (any, error) {
	size, err := intRange(q, "pageSize", defaultPageSize, 1, maxPageSize)
	if err != nil {
		return nil, err
	}
	ordering, err := cursorOrdering(q, sortRule{Field: "createdAt", Direction: sortDescending})
	if err != nil {
		return nil, err
	}
	items := []calmlens.JSON{}
	for _, lens := range m.lenses {
		items = append(items, lens)
	}
	return keysetPage(items, ordering, q.Get("cursor"), "lenses", size)
}

// createLens creates a lens whose identifier is new to the project, like the API.
func (m *MockServerClient) createLens(body calmlens.JSON, now int64) (any, error) {
	identifier, isText := body["identifier"].(string)
	if !isText {
		return nil, validation("validation/invalid-type", "identifier", field(body, "identifier"))
	}
	if identifier == "" {
		return nil, validation("validation/too-small", "identifier", identifier)
	}
	if err := checkLensTransform(body, "transform"); err != nil {
		return nil, err
	}
	if m.lenses[identifier] != nil {
		failure := fail(calmlens.CodeLensIdentifierTaken).(*apiError)
		failure.details = calmlens.JSON{"identifier": identifier}
		return nil, failure
	}
	return m.saveNewLens(body, now), nil
}

// lensRoute answers /lenses/:id: retrieve, update (any definition field but the identifier)
// and delete.
func (m *MockServerClient) lensRoute(method, id, suffix string, body calmlens.JSON, now int64) (any, error) {
	if suffix != "" || method != "GET" && method != "PATCH" && method != "DELETE" {
		return nil, errUnknownRoute
	}
	var lens calmlens.JSON
	for _, candidate := range m.lenses {
		if candidate["id"] == id {
			lens = candidate
		}
	}
	if lens == nil {
		return nil, fail(calmlens.CodeLensNotFound)
	}
	switch method {
	case "PATCH":
		if err := checkLensTransform(body, "transform"); err != nil {
			return nil, err
		}
		return m.changeLens(lens, body, now), nil
	case "DELETE":
		delete(m.lenses, text(lens["identifier"]))
		return calmlens.JSON{}, nil
	}
	return lens, nil
}

// createAsset handles POST .../assets. The X-CalmLens-Upload header picks the mode: absent is
// a JSON body (a URL, or plain text in content or part), "content" an upload form with the whole
// file and "part" an upload form with the first part of a multipart upload. Like the API, asset
// fields in the query are refused.
func (m *MockServerClient) createAsset(headers http.Header, body calmlens.JSON, q url.Values, raw []byte, now int64) (any, error) {
	if err := optionsInQuery(q); err != nil {
		return nil, err
	}
	mode := headers.Get("X-CalmLens-Upload")
	multipart := mode == "part"
	options := body
	mime := q.Get("contentType")
	isFinal := q.Get("isFinal") == "true"
	hasContent := mode == "content" || multipart
	// An upload form's query numbers, read as the API's schema reads them (z.coerce.number()): the
	// first part's number, the part's size and the file's declared total.
	firstPart, declaredTotal, declaredSize := int64(1), "", int64(-1)
	sum, totalSum, parallel := "", "", false
	if hasContent {
		read := map[string]int64{}
		for _, name := range []string{"partNumber", "sizeInBytes", "totalSizeInBytes"} {
			if q.Has(name) {
				n, err := coercedPositiveInt(name, q.Get(name))
				if err != nil {
					return nil, err
				}
				read[name] = n
			}
		}
		if n, ok := read["partNumber"]; ok && multipart {
			firstPart = n
		}
		if n, ok := read["sizeInBytes"]; ok {
			declaredSize = n
		}
		if n, ok := read["totalSizeInBytes"]; ok {
			declaredTotal = strconv.FormatInt(n, 10)
		}
		var err error
		if sum, err = sentSHA256(q, "sha256"); err != nil {
			return nil, err
		}
		if totalSum, err = sentSHA256(q, "totalSha256"); err != nil {
			return nil, err
		}
		parallel = q.Get("parallelParts") == "true"
	}
	if hasContent {
		text, file, err := readUploadForm(headers, raw)
		if err != nil {
			return nil, err
		}
		if options, err = formOptions(text); err != nil {
			return nil, err
		}
		raw = file
		if declaredSize >= 0 && declaredSize != int64(len(raw)) {
			return nil, fail(calmlens.CodeUploadPayloadInvalid)
		}
		if err := checkSHA256(sum, "part", raw); err != nil {
			return nil, err
		}
	} else if body["content"] != nil || body["part"] != nil {
		name := "content"
		if body["part"] != nil {
			name, multipart = "part", true
		}
		// Like the API's schema: content or a part is an object (the API's union reports any other
		// value at content), its plainText a string, with text other than whitespace in content, and
		// its type a string.
		text, isObject := body[name].(map[string]any)
		if !isObject {
			return nil, validation("validation/invalid-value", "content", body[name])
		}
		plainText, isText := text["plainText"].(string)
		textType, isType := text["type"].(string)
		if !multipart && text["type"] == nil {
			// The API defaults content's type to text/plain; a part needs one.
			textType, isType = "text/plain", true
		}
		switch {
		case !isText:
			return nil, validation("validation/invalid-type", name+".plainText", field(text, "plainText"))
		case !multipart && strings.TrimSpace(plainText) == "":
			return nil, validation("validation/invalid-format", "content.plainText", plainText)
		case !isType:
			return nil, validation("validation/invalid-type", name+".type", field(text, "type"))
		}
		options = calmlens.JSON{}
		for key, value := range body {
			if key != "content" && key != "part" && key != "sizeInBytes" && key != "totalSizeInBytes" {
				options[key] = value
			}
		}
		raw, mime, hasContent = []byte(plainText), textType, true
		if multipart {
			if partNumber, given := text["partNumber"]; given {
				number, err := coercedPositiveInt("part.partNumber", partNumber)
				if err != nil {
					return nil, err
				}
				firstPart = number
			}
			isFinal = text["isFinal"] == true
			if total, ok := body["totalSizeInBytes"].(float64); ok {
				declaredTotal = strconv.FormatFloat(total, 'f', -1, 64)
			}
		}
	}
	if err := m.assertValidMetadata(options["metadata"]); err != nil {
		return nil, err
	}
	if altText, ok := options["altText"]; ok && altText != nil {
		if _, isStr := altText.(string); !isStr {
			return nil, validation("validation/invalid-type", "altText", altText)
		}
	}
	if _, named := options["name"].(string); !named {
		return nil, validation("validation/invalid-type", "name", field(options, "name"))
	}
	// A multipart upload is checked against its declared total, when it gives one.
	uploadSize := int64(len(raw))
	if declared, err := strconv.ParseInt(declaredTotal, 10, 64); multipart && err == nil {
		uploadSize = declared
	}
	sent := options
	options, err := m.applyUploader(options, hasContent, mime, uploadSize)
	if err != nil {
		return nil, err
	}
	if policyID := text(options["policyId"]); policyID != "" && text(options["parentId"]) == "" {
		if _, err := m.findPolicy(policyID); err != nil {
			return nil, err
		}
	}
	if existing, err := m.findExistingAsset(options, multipart); err != nil || existing != nil {
		return existing, err
	}
	// Like the API, an upload names its type only to create an open bundle, which has no content.
	isBundle := false
	if kind, given := options["type"]; given {
		if kind != string(calmlens.AssetTypeBundle) {
			return nil, validation("validation/invalid-value", "type", kind)
		}
		if hasContent || options["url"] != nil {
			return nil, fail(calmlens.CodeUploadPayloadInvalid)
		}
		// Like the API (privatePostUploadAsset.ts), a bundle can't be a sub-asset of another.
		if text(options["parentId"]) != "" {
			return nil, fail(calmlens.CodeBundleNested)
		}
		isBundle = true
	}
	// A bundle's sub-assets are always queued: their bundle answers for them.
	isSubAsset := !isBundle && text(options["parentId"]) != ""
	if isSubAsset {
		if options, err = m.asBundleSubAsset(sent, options); err != nil {
			return nil, err
		}
	}
	if text(options["name"]) == "" {
		return nil, fail(calmlens.CodeUploadPayloadInvalid)
	}
	// A URL upload fetches the URL: a served URL's content is stored and typed by its content
	// type, as an upload of those bytes would be; an HTML page is a website, as any other URL.
	served, isServed := servedURL{}, false
	if options["url"] != nil {
		rawURL, isStr := options["url"].(string)
		if !isStr {
			return nil, validation("validation/invalid-type", "url", options["url"])
		}
		if err := validateRemoteURL(rawURL); err != nil {
			return nil, err
		}
		served, isServed = m.servedContent(rawURL)
	}
	fetched := isServed && contentAssetType(served.contentType) != string(calmlens.AssetTypeWebsite)
	if fetched {
		raw, mime, hasContent = served.content, served.contentType, true
	}
	// Like the API: content and a multipart upload's first part need a type CalmLens can moderate.
	if hasContent && !contract.AcceptedUploadMimeType(mime) {
		return nil, &apiError{code: calmlens.CodeUploadUnsupportedType, status: http.StatusUnsupportedMediaType, details: calmlens.JSON{"mimeType": mime, "source": "calmlens"}}
	}
	kind := contentAssetType(mime)
	switch {
	case isBundle:
		kind = string(calmlens.AssetTypeBundle)
	case isServed:
		kind = contentAssetType(served.contentType)
	case options["url"] != nil:
		kind = urlAssetType(text(options["url"]))
	}
	// Content sent in one request is held to the plan's limit for one request.
	if hasContent && !multipart {
		if err := uploadSizeError(kind, mime, int64(len(raw)), false); err != nil {
			return nil, err
		}
	}
	// wait=false queues the asset; a multipart upload saves the choice for its final part.
	queue := q.Get("wait") == "false" || isSubAsset
	open := multipart && !isFinal
	var total *int64
	partSize := int64(0)
	if multipart {
		// Like the API, later parts go to the part endpoint.
		if firstPart > 1 {
			return nil, fail(calmlens.CodeUploadUseUploadPart)
		}
		if declared := declaredTotal; declared != "" {
			size, err := strconv.ParseInt(declared, 10, 64)
			if err != nil {
				return nil, fail(calmlens.CodeUploadPayloadInvalid)
			}
			total = &size
		}
		// Like the API: a declared total is checked before anything is stored, then a single
		// final part as the whole upload, then the part itself.
		if total != nil {
			if err := uploadSizeError(kind, mime, *total, true); err != nil {
				return nil, err
			}
		}
		if !open {
			if err := totalSizeError(total, int64(len(raw)), true); err != nil {
				return nil, err
			}
			if err := uploadSizeError(kind, mime, int64(len(raw)), true); err != nil {
				return nil, err
			}
		}
		if err := partSizeError(len(raw), !open); err != nil {
			return nil, err
		}
		if err := totalSizeError(total, int64(len(raw)), !open); err != nil {
			return nil, err
		}
		if open && parallel {
			var err error
			if partSize, err = parallelStart(total, declaredSize, int64(len(raw))); err != nil {
				return nil, err
			}
		}
		if !open {
			if err := checkSHA256(totalSum, "file", raw); err != nil {
				return nil, err
			}
		}
	}
	if options["folder"] != nil && !isSubAsset {
		folderID, err := m.findFolderPath(asJSON(options["folder"]), now)
		if err != nil {
			return nil, err
		}
		options = maps.Clone(options)
		options["folderId"] = folderID
	} else if folder := text(options["folderId"]); folder != "" {
		if _, err := m.folder(folder); err != nil {
			return nil, err
		}
	}
	externalID, versionExternalID, err := m.resolveOverwriteExternalID(options)
	if err != nil {
		return nil, err
	}
	orNull := func(key string) any {
		if value, ok := options[key]; ok {
			return value
		}
		return nil
	}
	// Like the API, metadata and tags are lists, empty when none were given.
	orEmpty := func(key string) any {
		if value := orNull(key); value != nil {
			return value
		}
		return []any{}
	}
	processingOptions := orNull("processingOptions")
	if processingOptions == nil {
		processingOptions = calmlens.JSON{}
	}
	if asJSON(processingOptions)["retainContent"] == nil {
		asJSON(processingOptions)["retainContent"] = asJSON(m.projectSettings()["settings"])["retainContent"]
	}
	contentStatus := string(calmlens.ContentStatusTemporary)
	if keep, _ := asJSON(processingOptions)["retainContent"].(bool); keep {
		contentStatus = string(calmlens.ContentStatusStored)
	}
	visibility := orNull("visibility")
	if visibility == nil {
		visibility = string(calmlens.VisibilityPrivate)
	}
	externalURL := orNull("externalUrl")
	if options["url"] != nil {
		externalURL = options["url"]
	}
	used, err := m.usedContext(options["context"])
	if err != nil {
		return nil, err
	}
	var initialAltText any
	if rawAltText, ok := options["altText"].(string); ok {
		if trimmed := strings.TrimSpace(rawAltText); trimmed != "" {
			initialAltText = trimmed
		}
	}
	id := m.options.CreateID("asset")
	// Fields the API returns as null when they are not set.
	a := calmlens.JSON{
		"id": id, "projectId": m.options.ProjectID, "parentId": orNull("parentId"), "parentPages": []any{},
		"folderId": orNull("folderId"), "uploaderId": orNull("uploaderId"), "policyId": orNull("policyId"),
		"createdAt": now, "updatedAt": now, "name": options["name"],
		"externalId": externalID, "externalUrl": externalURL, "versionExternalId": versionExternalID,
		"trashedAt": nil, "previousAssetId": nil, "replacedByAssetId": nil,
		"type": kind, "metadata": cleanMetadata(options["metadata"]), "authorId": orNull("authorId"), "context": used, "tags": orEmpty("tags"),
		"autoTags": []any{}, "altText": initialAltText, "autoTaggingStatus": nil, "visibility": visibility, "bundle": nil,
	}
	if isBundle {
		a["bundle"] = calmlens.JSON{"status": string(calmlens.BundleStatusOpen), "expiresAt": now + bundleOpenMs}
	}
	// Written when the asset is decided (withAutoTags).
	if m.asksForAutoTagging(asJSON(processingOptions)) {
		a["autoTaggingStatus"] = string(calmlens.AutoTaggingStatusPending)
	}
	m.processingOptions[id] = asJSON(processingOptions)
	content := calmlens.JSON{
		"status": contentStatus, "removalReason": nil, "updatedAt": now, "safetyHold": nil,
		"format": nil, "extension": nil, "sizeInBytes": nil, "checksums": nil,
		// The mock decodes nothing, so the file's own details are unknown.
		"width": nil, "height": nil, "durationSeconds": nil, "pageCount": nil,
		"perceptualHash": nil, "perceptualHashQuality": nil, "metadata": nil, "extractedText": nil, "maskedText": nil,
		// Like the API, the rendered file and preview come with processing; the mock transcribes
		// nothing, so it makes no captions.
		"rendered": nil, "hls": nil, "captions": nil, "preview": nil,
	}
	uploadState := calmlens.JSON{"status": "completed", "updatedAt": now, "partsReceived": nil, "expiresAt": nil}
	// The mock never reads test inputs.
	classification := calmlens.JSON{"status": string(calmlens.ClassificationStatusProcessing), "failureReason": nil, "updatedAt": now, "completedAt": nil, "progress": nil,
		"testInput": false, "moderation": calmlens.JSON{"decision": nil, "history": []any{},
			// Like the API, moderation's findings are null until moderation decides.
			"decidedBy": nil, "flaggedCategories": []any{}, "masked": false, "automated": nil, "review": nil, "pendingReview": nil, "raw": nil,
			"regions": []any{}, "timeline": nil},
		// Like the API, a feature's result is null until it has run.
		"ocr": nil, "linkDetection": nil}
	if open {
		uploadState["status"] = "uploading"
		uploadState["partsReceived"] = 1
		uploadState["expiresAt"] = now + uploadExpiryMs
		classification["status"] = string(calmlens.ClassificationStatusQueued)
	}
	// An open bundle waits until it is completed.
	if isBundle {
		classification["status"] = string(calmlens.ClassificationStatusQueued)
	}
	a["content"], a["upload"], a["classification"] = content, uploadState, classification
	if !isBundle && (options["url"] == nil || fetched) {
		if mime != "" {
			content["format"] = mime
		}
		content["sizeInBytes"] = len(raw)
		m.ImageStorage.Content[id] = &StoredContent{Type: mime, Parts: map[int][]byte{1: raw}}
	}
	// Like the API (UploadAuthor.ts), the response reports the author's status as the upload
	// arrived: active for an author not seen before, and once a status's statusUntil passes. It is
	// never stored on the asset.
	var author calmlens.JSON
	withAuthor := func(response calmlens.JSON) calmlens.JSON {
		if author == nil {
			return response
		}
		copied := maps.Clone(response)
		copied["author"] = author
		return copied
	}
	if authorID := text(a["authorId"]); authorID != "" {
		author = m.uploadAuthor(authorID)
		m.touchAuthor(authorID, now)
	}
	if open {
		m.uploads[id] = &upload{queue: queue, totalSize: total, partSize: partSize, totalSHA256: totalSum, checksums: map[int]string{1: sum}, mime: mime}
		m.DatabaseStorage.Assets[id] = a
		return withAuthor(a), nil
	}
	if isBundle {
		m.DatabaseStorage.Assets[id] = a
		m.recordUploaded(a)
		return withAuthor(a), nil
	}
	var stored []byte
	if options["url"] == nil || fetched {
		stored = raw
		setRendering(a, false)
	}
	decision, err := m.decisionFor(a, TriggerUpload, queue, stored)
	if err != nil {
		return nil, err
	}
	m.decide(a, decision)
	m.DatabaseStorage.Assets[id] = a
	m.recordUploaded(a)
	m.recordProcessingEvents(a, decision)
	m.settleVersion(a)
	return withAuthor(a), nil
}

// bundleOpenMs is how long a bundle stays open for sub-assets (BUNDLE_OPEN_MS). The mock doesn't
// model expiry: its bundles stay open until they are completed.
const bundleOpenMs = 60 * 60 * 1000

// maxBundleSubAssets is how many sub-assets a bundle takes (MAX_BUNDLE_SUB_ASSETS).
const maxBundleSubAssets = 20

// asBundleSubAsset is an upload joining the open bundle its parentId names, as the API takes one
// (Bundles.ts, resolveBundleForSubAsset, and privatePostUploadAsset.ts): one of the project's bundles,
// still open, with room for another sub-asset; the fields the upload sent (sent) may not set its
// external ID, overwrite, returnExisting, folder, visibility or policy. The sub-asset takes the
// bundle's folder, visibility and policy, and its author unless it names its own.
func (m *MockServerClient) asBundleSubAsset(sent, options calmlens.JSON) (calmlens.JSON, error) {
	parentID := text(options["parentId"])
	bundle, err := m.asset(parentID)
	if err != nil {
		failure := fail(calmlens.CodeAssetNotFound).(*apiError)
		failure.details = calmlens.JSON{"assetId": parentID}
		return nil, failure
	}
	if err := m.openBundle(bundle); err != nil {
		return nil, err
	}
	if m.bundleSubAssets(parentID) >= maxBundleSubAssets {
		failure := fail(calmlens.CodeBundleTooManySubAssets).(*apiError)
		failure.details = calmlens.JSON{"limit": maxBundleSubAssets}
		return nil, failure
	}
	for _, name := range []string{"externalId", "overwrite", "returnExisting", "folderId", "folder", "visibility", "policyId"} {
		if value := sent[name]; value != nil && value != false {
			failure := fail(calmlens.CodeBundleSubAssetFieldNotAllowed).(*apiError)
			failure.details = calmlens.JSON{"field": name}
			return nil, failure
		}
	}
	subAsset := maps.Clone(options)
	subAsset["folderId"], subAsset["visibility"], subAsset["policyId"] = bundle["folderId"], bundle["visibility"], bundle["policyId"]
	if subAsset["authorId"] == nil {
		subAsset["authorId"] = bundle["authorId"]
	}
	return subAsset, nil
}

// openBundle is nil for a bundle that takes sub-assets, else the API's refusal: bundle/not-a-bundle,
// or bundle/closed with its status.
func (m *MockServerClient) openBundle(a calmlens.JSON) error {
	if a["type"] != string(calmlens.AssetTypeBundle) {
		return fail(calmlens.CodeBundleNotABundle)
	}
	if status := section(a, "bundle")["status"]; status != string(calmlens.BundleStatusOpen) {
		failure := fail(calmlens.CodeBundleClosed).(*apiError)
		failure.details = calmlens.JSON{"status": status}
		return failure
	}
	return nil
}

// bundleSubAssets counts the sub-assets uploaded into a bundle.
func (m *MockServerClient) bundleSubAssets(bundleID string) int {
	count := 0
	for _, a := range m.DatabaseStorage.Assets {
		if a["projectId"] == m.options.ProjectID && a["parentId"] == bundleID {
			count++
		}
	}
	return count
}

// completeBundle answers POST /assets/:id/complete as the API completes a bundle (Bundles.ts,
// completeBundle): one that is still open and has a sub-asset. It takes no more sub-assets and is
// processing until its decision; the mock decides it as any processing asset, with
// CompleteProcessing or Options.CompleteProcessing.
func (m *MockServerClient) completeBundle(a calmlens.JSON, now int64) error {
	if err := m.openBundle(a); err != nil {
		return err
	}
	if m.bundleSubAssets(text(a["id"])) == 0 {
		return fail(calmlens.CodeBundleEmpty)
	}
	bundle := maps.Clone(section(a, "bundle"))
	bundle["status"] = string(calmlens.BundleStatusCompleted)
	a["bundle"] = bundle
	classification := section(a, "classification")
	classification["status"] = string(calmlens.ClassificationStatusProcessing)
	classification["updatedAt"] = now
	a["updatedAt"] = now
	return nil
}

// uploadAuthor is the status an upload's response reports for its author (UploadAuthor.ts,
// statusOf), read before the upload records the author: active for an author not seen before or
// whose statusUntil has passed, else the stored status and statusUntil.
func (m *MockServerClient) uploadAuthor(authorID string) calmlens.JSON {
	author := m.DatabaseStorage.Authors[m.authorKey(authorID)]
	if author == nil {
		return calmlens.JSON{"status": string(calmlens.AuthorStatusActive), "statusUntil": nil}
	}
	if until, ok := asNumber(author["statusUntil"]); ok && until <= float64(m.options.Now()) {
		return calmlens.JSON{"status": string(calmlens.AuthorStatusActive), "statusUntil": nil}
	}
	return calmlens.JSON{"status": author["status"], "statusUntil": author["statusUntil"]}
}

// Like the API, the most of a reply's earlier posts CalmLens uses: the most recent 10 within
// 8,000 characters (Unicode code points), each read to at most 2,000.
const (
	contextUsedItems         = 10
	contextUsedCharacters    = 8000
	contextMaxItemCharacters = 2000
	// contextMaxDescription is the longest description, in UTF-16 units as the API counts it.
	contextMaxDescription = 1000
)

// usedContext is what the API keeps of a request's earlier posts: references to the project's own
// assets, only the ones CalmLens uses, with the references to assets the project doesn't have in
// missingItems, or null when nothing sent counts. A reference to an asset whose content isn't
// retained fails with context/content-not-retained, and, as the API's schema refuses it before
// any lookup, one that isn't an asset ID with validation/invalid-format at
// context.items.<index>.assetId.
func (m *MockServerClient) usedContext(value any) (any, error) {
	if value == nil {
		return nil, nil
	}
	data, err := json.Marshal(value)
	if err != nil {
		return nil, fail(calmlens.CodeUploadPayloadInvalid)
	}
	var context calmlens.ModerationContext
	if err = json.Unmarshal(data, &context); err != nil {
		return nil, fail(calmlens.CodeUploadPayloadInvalid)
	}
	description := strings.TrimSpace(context.Description)
	if description == "" && context.Description != "" {
		return nil, validation("validation/too-small", "context.description", context.Description)
	}
	if len(utf16.Encode([]rune(description))) > contextMaxDescription {
		return nil, validation("validation/too-big", "context.description", context.Description)
	}
	for i, item := range context.Items {
		if !assetIDPattern.MatchString(item.AssetID) {
			return nil, validation("validation/invalid-format", "context.items."+strconv.Itoa(i)+".assetId", item.AssetID)
		}
	}
	type found struct {
		assetID string
		length  int
	}
	var present []found
	missing := []any{}
	for _, item := range context.Items {
		a := m.DatabaseStorage.Assets[item.AssetID]
		if a == nil || a["projectId"] != m.options.ProjectID {
			missing = append(missing, calmlens.JSON{"assetId": item.AssetID})
			continue
		}
		if keep, _ := m.processingOptions[item.AssetID]["retainContent"].(bool); !keep {
			return nil, &apiError{code: calmlens.CodeContextContentNotRetained, status: http.StatusBadRequest, details: calmlens.JSON{"assetId": item.AssetID}}
		}
		present = append(present, found{item.AssetID, utf8.RuneCountInString(m.contextText(a))})
	}
	// Newest first; the newest post is always kept.
	start, characters := len(present), 0
	for start > 0 && len(present)-start < contextUsedItems {
		if start < len(present) && characters+present[start-1].length > contextUsedCharacters {
			break
		}
		start--
		characters += present[start].length
	}
	if start == len(present) && len(missing) == 0 && description == "" {
		return nil, nil
	}
	items := make([]any, 0, len(present)-start)
	for _, item := range present[start:] {
		items = append(items, calmlens.JSON{"assetId": item.assetID})
	}
	used := calmlens.JSON{"items": items}
	if description != "" {
		used["description"] = description
	}
	if len(missing) > 0 {
		used["missingItems"] = missing
	}
	return used, nil
}

// contextText is an earlier post's text, to the most CalmLens reads of one post: a text asset's
// own text or the text found in it, and empty once its content is gone.
func (m *MockServerClient) contextText(a calmlens.JSON) string {
	content := ""
	if data, ok := m.storedBytes(a); ok && text(a["type"]) == string(calmlens.AssetTypePlaintextDocument) {
		content = string(data)
	} else if extracted := asJSON(section(a, "content")["extractedText"]); text(extracted["type"]) == "string" {
		content = text(extracted["content"])
	}
	runes := []rune(strings.TrimSpace(content))
	if len(runes) > contextMaxItemCharacters {
		runes = runes[:contextMaxItemCharacters]
	}
	return string(runes)
}

// uploadLimit is the API's (plan's) size limit for an upload of kind with content type mime, sent
// in one request or in parts: audio and video up to 50 MiB in one request or 2 GiB in parts, PDFs
// up to 2,000 MiB and other documents up to 50 MiB however they are sent, images up to 10 MiB in
// one request or 20 MiB in parts, and other files up to 5,000 MiB.
func uploadLimit(kind, mime string, multipart bool) int64 {
	switch kind {
	case string(calmlens.AssetTypeAudio), string(calmlens.AssetTypeVideo):
		if multipart {
			return maxLongMediaUpload
		}
		return maxMediaUpload
	case string(calmlens.AssetTypeMultimediaDocument):
		if normalized, _, _ := strings.Cut(strings.ToLower(mime), ";"); strings.TrimSpace(normalized) == "application/pdf" {
			return maxPDFUpload
		}
		return maxOtherDocumentUpload
	case string(calmlens.AssetTypeImage):
		if multipart {
			return maxMultipartImage
		}
		return maxDirectImageUpload
	}
	return maxFileUpload
}

// uploadSizeError is the API's upload/too-large for an upload over its plan limit (uploadLimit).
func uploadSizeError(kind, mime string, size int64, multipart bool) error {
	if limit := uploadLimit(kind, mime, multipart); size > limit {
		return &apiError{code: calmlens.CodeUploadTooLarge, status: http.StatusRequestEntityTooLarge, details: calmlens.JSON{"limitBytes": limit, "source": "plan"}}
	}
	return nil
}

// partSizeError is the API's rule for a part: at least 5 MiB unless it is the last.
func partSizeError(size int, final bool) error {
	if !final && size < minMultipartPart {
		return fail(calmlens.CodeUploadPayloadInvalid)
	}
	return nil
}

// totalSizeError refuses parts that overshoot a declared total, or do not reach it at the end.
func totalSizeError(total *int64, received int64, final bool) error {
	if total != nil && (received > *total || final && received != *total) {
		return fail(calmlens.CodeUploadSizeMismatch)
	}
	return nil
}

// classifiesInBackground reports, like the API, whether an asset is always moderated in the
// background, even when the caller waits: audio, video, documents, websites and plain text over
// 4 MiB.
func classifiesInBackground(asset *calmlens.Asset) bool {
	switch asset.Type {
	case calmlens.AssetTypeAudio, calmlens.AssetTypeVideo, calmlens.AssetTypeMultimediaDocument, calmlens.AssetTypeWebsite:
		return true
	case calmlens.AssetTypePlaintextDocument:
		return asset.Content.SizeInBytes != nil && *asset.Content.SizeInBytes > 4*1024*1024
	}
	return false
}

// decisionFor asks Options.Moderate how to decide a, with its content: data when the caller
// has it, otherwise the stored parts in order (none once the content is removed). It returns
// the decision's error when the decision is invalid.
func (m *MockServerClient) decisionFor(a calmlens.JSON, trigger string, queued bool, data []byte) (*Decision, error) {
	if data == nil {
		if stored := m.ImageStorage.Content[text(a["id"])]; stored != nil && text(section(a, "content")["status"]) != string(calmlens.ContentStatusRemoved) {
			numbers := make([]int, 0, len(stored.Parts))
			for number := range stored.Parts {
				numbers = append(numbers, number)
			}
			slices.Sort(numbers)
			data = []byte{}
			for _, number := range numbers {
				data = append(data, stored.Parts[number]...)
			}
		}
	}
	asset, err := m.toAsset(a)
	if err != nil {
		return nil, err
	}
	// Like the API, an upload that is always moderated in the background is queued even when the
	// caller waits.
	background := trigger == TriggerUpload && classifiesInBackground(asset)
	input := ModerationInput{Asset: asset, Trigger: trigger, Queued: queued || background}
	if data != nil {
		input.Content.Bytes = slices.Clone(data)
		if text(a["type"]) == string(calmlens.AssetTypePlaintextDocument) {
			decoded := string(data)
			input.Content.Text = &decoded
		}
	}
	decision := m.options.Moderate(input)
	if decision == nil {
		decision = DefaultModerate(input)
	}
	return decision, decision.Err()
}

// decide applies a moderation decision to a processing asset, with its report; a pending
// decision leaves it processing. A decided image or text asset reports link detection unless its
// upload turned it off (QR codes only for an image, and for a text the links in its text, read as
// the API reads them, unless the decision supplies links), and a decided image reports OCR and person
// and face detection when its upload turned them on: the findings the decision supplies (WithOCR,
// WithLinkDetection, WithPersonDetection, WithFaceDetection), and no people or faces without
// them. Like the API, a face has its ageRange only when the upload asked for age estimation. An
// asset that asks for automatic tagging is then tagged (withAutoTags).
func (m *MockServerClient) decide(a calmlens.JSON, decision *Decision) {
	if decision.status == OutcomePending {
		return
	}
	m.decideWithFindings(a, decision)
	withAutoTags(a)
}

// decideWithFindings applies a decision that isn't pending, with the findings decide describes.
func (m *MockServerClient) decideWithFindings(a calmlens.JSON, decision *Decision) {
	// Read before the outcome removes content kept only for processing.
	image, hasImage := []byte(nil), false
	if text(a["type"]) == string(calmlens.AssetTypeImage) {
		image, hasImage = m.storedBytes(a)
	}
	written := ""
	if text(a["type"]) == string(calmlens.AssetTypePlaintextDocument) {
		content, _ := m.storedBytes(a)
		written = strings.ToValidUTF8(string(content), "\uFFFD")
	}
	reportedAt := m.options.Now()
	m.applyOutcome(a, decision.status, string(calmlens.ContentRemovalReasonPolicy), decision.report(reportedAt))
	classification := section(a, "classification")
	if decision.status != OutcomeFailed {
		m.moderatedAt[text(a["id"])] = reportedAt
	}
	isImage, isText := text(a["type"]) == string(calmlens.AssetTypeImage), text(a["type"]) == string(calmlens.AssetTypePlaintextDocument)
	if !(isImage || isText) || text(classification["status"]) != string(calmlens.ClassificationStatusCompleted) {
		return
	}
	features := asJSON(m.processingOptions[a["id"].(string)]["features"])
	if enabled, set := asJSON(features["linkDetection"])["enabled"].(bool); enabled || !set {
		found := calmlens.JSON{"qrCodes": []any{}, "links": []any{}}
		if decision.linkDetection != nil {
			found = cloneJSON(decision.linkDetection).(calmlens.JSON)
		}
		if isText {
			// Like the API, a text has no QR codes, and lists the links in its text unless the
			// decision supplies its own.
			found["qrCodes"] = []any{}
			if decision.linkDetection == nil {
				links := []any{}
				for _, url := range textLinks(written) {
					links = append(links, calmlens.JSON{"url": url, "source": string(calmlens.DetectedLinkSourceText)})
				}
				found["links"] = links
			}
		}
		found["status"] = string(calmlens.ResultEvaluated)
		classification["linkDetection"] = found
	}
	if !isImage {
		return
	}
	if hasImage {
		m.matchHashLists(a, image)
	}
	if enabled, _ := asJSON(features["ocr"])["enabled"].(bool); enabled {
		regions := []any{}
		if ocr := decision.ocr; ocr != nil {
			regions = cloneJSON(ocr.regions).([]any)
			if content := section(a, "content"); ocr.text != "" && content["status"] == string(calmlens.ContentStatusStored) {
				content["extractedText"] = calmlens.JSON{"type": "string", "content": ocr.text}
			}
		}
		classification["ocr"] = calmlens.JSON{"status": string(calmlens.ResultEvaluated), "textRegions": regions}
	}
	if enabled, _ := asJSON(features["personDetection"])["enabled"].(bool); enabled {
		classification["personDetection"] = calmlens.JSON{"status": string(calmlens.ResultEvaluated), "people": detections(decision.people)}
	}
	if enabled, _ := asJSON(features["faceDetection"])["enabled"].(bool); enabled {
		ages, _ := asJSON(features["faceDetection"])["ageEstimation"].(bool)
		faces := detections(decision.faces)
		for _, face := range faces {
			if !ages {
				delete(face.(map[string]any), "ageRange")
			}
		}
		result := calmlens.JSON{"status": string(calmlens.ResultEvaluated), "faces": faces}
		if rule, set := asJSON(features["faceDetection"])["require"].(map[string]any); set {
			maps.Copy(result, faceRequirementResult(rule, decision.faces))
		}
		classification["faceDetection"] = result
	}
}

// A face counts towards an upload's rule from this confidence and share of the image's width.
const (
	countedFaceConfidence = 0.9
	countedFaceWidth      = 0.1
)

// faceRequirementResult compares detected faces with an upload's rule, like the API's
// evaluateFaceRequirement.
func faceRequirementResult(rule calmlens.JSON, faces []any) calmlens.JSON {
	count := 0.0
	for _, face := range faces {
		found := asJSON(face)
		if number(found["confidence"]) >= countedFaceConfidence && number(asJSON(found["box"])["width"]) >= countedFaceWidth {
			count++
		}
	}
	unmet := calmlens.UnmetReason("")
	if minimum, set := rule["min"]; set && count < number(minimum) {
		unmet = calmlens.UnmetReasonTooFew
	} else if maximum, set := rule["max"]; set && count > number(maximum) {
		unmet = calmlens.UnmetReasonTooMany
	}
	if unmet == "" {
		return calmlens.JSON{"requirement": string(calmlens.RequirementMet)}
	}
	return calmlens.JSON{"requirement": string(calmlens.RequirementNotMet), "unmetReason": string(unmet)}
}

// requirementNotMet reports an asset that doesn't meet its upload's rule, which isn't delivered.
func requirementNotMet(a calmlens.JSON) bool {
	return asJSON(section(a, "classification")["faceDetection"])["requirement"] == string(calmlens.RequirementNotMet)
}

// addDecisionEvent records the event of an asset's decision, like the API's decisionEvent: an
// image short of its upload's rule is reported as that unless it is blocked or purged.
func (m *MockServerClient) addDecisionEvent(decision string, a calmlens.JSON, actor calmlens.Actor, facts []any) {
	// Like the event catalog: only allowing, limiting and an unmet rule are low severity.
	event, severity := "asset."+decision, calmlens.SeverityHigh
	if decision == OutcomeAllowed || decision == OutcomeLimited {
		severity = calmlens.SeverityLow
	}
	if requirementNotMet(a) && decision != OutcomeBlocked && decision != OutcomePurged {
		event, severity = string(calmlens.EventAssetRequirementNotMet), calmlens.SeverityLow
		facts = append([]any{
			calmlens.JSON{"key": string(calmlens.FactFeature), "value": "face-detection"},
			calmlens.JSON{"key": string(calmlens.FactUnmetReason), "value": asJSON(section(a, "classification")["faceDetection"])["unmetReason"]},
			calmlens.JSON{"key": string(calmlens.FactModerationStatus), "value": decision},
		}, facts...)
	}
	m.addEvent(event, string(severity), a, actor, facts)
}

// requestAutoTagging is the auto-tag batch operation, like the API's requestAutoTagging: an asset
// not described yet (its autoTaggingStatus isn't done and it has no automatic tags) asks for
// automatic tagging from now on (its processing options' features.autoTagging.enabled) and waits
// for it; one already decided is tagged at once, as withAutoTags tags an upload once it is
// decided, and one still being processed stays pending until then. A child asset, or one already
// described, is left as it is.
func (m *MockServerClient) requestAutoTagging(a calmlens.JSON, now int64) {
	if autoTags, _ := a["autoTags"].([]any); a["parentId"] != nil || a["autoTaggingStatus"] == string(calmlens.AutoTaggingStatusDone) || len(autoTags) > 0 {
		return
	}
	id := text(a["id"])
	options := maps.Clone(m.processingOptions[id])
	if options == nil {
		options = calmlens.JSON{}
	}
	features := maps.Clone(asJSON(options["features"]))
	if features == nil {
		features = calmlens.JSON{}
	}
	features["autoTagging"] = calmlens.JSON{"enabled": true}
	options["features"] = features
	m.processingOptions[id] = options
	a["autoTaggingStatus"] = string(calmlens.AutoTaggingStatusPending)
	if section(section(a, "classification"), "moderation")["decision"] != nil {
		withAutoTags(a)
	}
	a["updatedAt"] = now
}

// asksForAutoTagging is whether an upload asks for automatic tagging: by its own
// features.autoTagging.enabled, else the project's autoTaggingEnabled setting.
func (m *MockServerClient) asksForAutoTagging(processingOptions calmlens.JSON) bool {
	if own, set := asJSON(asJSON(processingOptions["features"])["autoTagging"])["enabled"].(bool); set {
		return own
	}
	enabled, _ := asJSON(m.projectSettings()["settings"])["autoTaggingEnabled"].(bool)
	return enabled
}

// withAutoTags tags a decided asset like the API's automatic tagging, at once instead of in a
// job: an asset waiting for it, which isn't extracted from another, gets the tags "mock" and its
// type and alt text ("A mock description of <name>", unless it has some) when it is allowed,
// limited or age-restricted, is a type tagging describes and keeps its content; otherwise its
// tagging is skipped.
func withAutoTags(a calmlens.JSON) {
	if a["autoTaggingStatus"] != string(calmlens.AutoTaggingStatusPending) || a["parentId"] != nil {
		return
	}
	kind := text(a["type"])
	decision := section(section(a, "classification"), "moderation")["decision"]
	taggable := slices.Contains([]string{
		string(calmlens.AssetTypeImage), string(calmlens.AssetTypeAudio), string(calmlens.AssetTypeVideo),
		string(calmlens.AssetTypePlaintextDocument), string(calmlens.AssetTypeMultimediaDocument),
	}, kind) &&
		(decision == OutcomeAllowed || decision == OutcomeLimited || decision == OutcomeAgeRestricted) &&
		section(a, "content")["status"] == string(calmlens.ContentStatusStored)
	if !taggable {
		a["autoTaggingStatus"] = string(calmlens.AutoTaggingStatusSkipped)
		return
	}
	a["autoTags"] = []any{"mock", kind}
	if a["altText"] == nil {
		a["altText"] = "A mock description of " + text(a["name"])
	}
	a["autoTaggingStatus"] = string(calmlens.AutoTaggingStatusDone)
}

// storedBytes is an asset's stored content, its parts in order, or false once it is removed.
func (m *MockServerClient) storedBytes(a calmlens.JSON) ([]byte, bool) {
	stored := m.ImageStorage.Content[text(a["id"])]
	if stored == nil || text(section(a, "content")["status"]) == string(calmlens.ContentStatusRemoved) {
		return nil, false
	}
	numbers := slices.Sorted(maps.Keys(stored.Parts))
	var data []byte
	for _, number := range numbers {
		data = append(data, stored.Parts[number]...)
	}
	return data, true
}

// Hash list matching, as the API's (HashList.ts).
const (
	// hashMatchMinQuality is the lowest hash quality that matches.
	hashMatchMinQuality = 50
	// hashMatchMaxDistance is the most bits apart a matching hash may be.
	hashMatchMaxDistance = 31
	// hashBlockMaxDistance is the most bits apart a match a block list blocks may be; it flags
	// looser ones.
	hashBlockMaxDistance = 16
	// maxRecordedHashMatches is the most matches an asset records.
	maxRecordedHashMatches = 10
)

// matchHashLists gives a decided image its hash and the project's hash list matches, as the API
// records them. The mock computes no PDQ hash: Content.PerceptualHash is the lowercase hex
// SHA-256 of the image's bytes, with quality 100, unless SetPerceptualHash declared one for those
// bytes. An entry matches a hash up to 31 bits away, so different images' SHA-256 stand-ins never
// match, and an entry taken from an image matches the same bytes at distance 0. Hashes below
// quality 50 never match. A match takes its list's action, except that a block list only flags
// matches more than 16 bits away; blocking matches come first, then the closest, then in the order
// the entries were added. A block raises an allowed, limited or age-restricted decision to
// blocked, with source hash-list, and a flag only records the match.
func (m *MockServerClient) matchHashLists(a calmlens.JSON, image []byte) {
	declared, ok := m.perceptualHashes[string(image)]
	if !ok {
		digest := sha256.Sum256(image)
		declared = declaredHash{hash: hex.EncodeToString(digest[:]), quality: 100}
	}
	content := section(a, "content")
	content["perceptualHash"], content["perceptualHashQuality"] = declared.hash, declared.quality
	type candidate struct {
		entry    calmlens.JSON
		distance int
		action   string
	}
	candidates := []candidate{}
	for _, entry := range m.DatabaseStorage.HashListEntries {
		list := m.DatabaseStorage.HashLists[text(entry["hashListId"])]
		quality, rated := entry["quality"].(float64)
		if entry["projectId"] != m.options.ProjectID || list == nil || declared.quality < hashMatchMinQuality || (rated && quality < hashMatchMinQuality) {
			continue
		}
		distance := hashDistance(declared.hash, text(entry["hash"]))
		if distance > hashMatchMaxDistance {
			continue
		}
		action := text(list["action"])
		if action == "block" && distance > hashBlockMaxDistance {
			action = "flag"
		}
		candidates = append(candidates, candidate{entry, distance, action})
	}
	slices.SortStableFunc(candidates, func(x, y candidate) int {
		return cmp.Or(
			cmp.Compare(boolOrder(x.action != "block"), boolOrder(y.action != "block")),
			cmp.Compare(x.distance, y.distance),
			cmp.Compare(number(x.entry["createdAt"]), number(y.entry["createdAt"])),
			cmp.Compare(m.entryOrder[text(x.entry["id"])], m.entryOrder[text(y.entry["id"])]),
		)
	})
	matches := []any{}
	blocked := false
	for _, match := range candidates {
		blocked = blocked || match.action == "block"
		matches = append(matches, calmlens.JSON{"source": "hash-list", "hashListId": match.entry["hashListId"], "hashListEntryId": match.entry["id"], "distance": match.distance, "action": match.action})
	}
	if len(matches) > maxRecordedHashMatches {
		matches = matches[:maxRecordedHashMatches]
	}
	if len(matches) == 0 {
		return
	}
	moderation := section(section(a, "classification"), "moderation")
	raw := calmlens.JSON{}
	for key, value := range asJSON(moderation["raw"]) {
		raw[key] = value
	}
	raw["hashMatches"] = matches
	moderation["raw"] = raw
	switch moderation["decision"] {
	case OutcomeAllowed, OutcomeLimited, OutcomeAgeRestricted:
		if blocked {
			automated := calmlens.JSON{}
			for key, value := range asJSON(moderation["automated"]) {
				automated[key] = value
			}
			automated["decision"], automated["source"] = OutcomeBlocked, "hash-list"
			moderation["decision"], moderation["automated"] = OutcomeBlocked, automated
		}
	}
}

// settle decides a processing asset and records the pipeline's events.
func (m *MockServerClient) settle(a calmlens.JSON, decision *Decision) {
	m.decide(a, decision)
	m.recordProcessingEvents(a, decision)
	m.settleVersion(a)
}

// moderateStored asks Options.Moderate how to decide a queued, processing asset and settles it.
// Bundles aggregate their children's decisions instead of moderating the empty bundle record.
func (m *MockServerClient) moderateStored(a calmlens.JSON, trigger string) error {
	var (
		decision *Decision
		err      error
	)
	if text(a["type"]) == string(calmlens.AssetTypeBundle) {
		decision, err = m.bundleDecision(a, trigger)
	} else {
		decision, err = m.decisionFor(a, trigger, true, nil)
	}
	if err != nil {
		return err
	}
	m.settle(a, decision)
	return nil
}

func (m *MockServerClient) bundleChildren(bundleID string) []calmlens.JSON {
	children := []calmlens.JSON{}
	for _, a := range m.DatabaseStorage.Assets {
		if a["projectId"] == m.options.ProjectID && text(a["parentId"]) == bundleID {
			children = append(children, a)
		}
	}
	slices.SortFunc(children, func(x, y calmlens.JSON) int {
		return cmp.Or(cmp.Compare(number(x["createdAt"]), number(y["createdAt"])), cmp.Compare(text(x["id"]), text(y["id"])))
	})
	return children
}

func (m *MockServerClient) completeBundleChildren(bundle calmlens.JSON) error {
	for _, child := range m.bundleChildren(text(bundle["id"])) {
		if text(section(child, "classification")["status"]) == string(calmlens.ClassificationStatusProcessing) &&
			text(section(child, "upload")["status"]) == string(calmlens.UploadStatusCompleted) {
			if err := m.moderateStored(child, TriggerComplete); err != nil {
				return err
			}
		}
	}
	return nil
}

func bundleOutcomeRank(status string) int {
	switch status {
	case OutcomePurged:
		return 6
	case OutcomeBlocked:
		return 5
	case OutcomeFailed:
		return 4
	case OutcomePending:
		return 3
	case OutcomeAgeRestricted:
		return 2
	case OutcomeLimited:
		return 1
	default:
		return 0
	}
}

func (m *MockServerClient) bundleDecision(bundle calmlens.JSON, trigger string) (*Decision, error) {
	children := m.bundleChildren(text(bundle["id"]))
	if len(children) == 0 {
		return m.decisionFor(bundle, trigger, true, nil)
	}
	winning := OutcomeAllowed
	childOutcomes := make([]string, len(children))
	for i, child := range children {
		cls := section(child, "classification")
		clsStatus := text(cls["status"])
		childOutcome := text(section(cls, "moderation")["decision"])
		effective := OutcomePending
		switch {
		case childOutcome == OutcomePurged:
			effective = OutcomePurged
		case childOutcome == OutcomeBlocked:
			effective = OutcomeBlocked
		case clsStatus == string(calmlens.ClassificationStatusFailed):
			effective = OutcomeFailed
		case clsStatus == string(calmlens.ClassificationStatusCompleted) && childOutcome != "" && childOutcome != OutcomePending:
			effective = childOutcome
		}
		childOutcomes[i] = effective
		if bundleOutcomeRank(effective) > bundleOutcomeRank(winning) {
			winning = effective
		}
	}
	if winning == OutcomePending || winning == OutcomeFailed {
		return NewDecision(winning), nil
	}
	decision := NewDecision(winning)
	if winning != OutcomeAllowed {
		flagScores := map[string]float64{}
		for i, child := range children {
			if childOutcomes[i] != winning {
				continue
			}
			mod := section(section(child, "classification"), "moderation")
			rawCats := asJSON(asJSON(mod["raw"])["categories"])
			if flagged, ok := mod["flaggedCategories"].([]any); ok {
				for _, rawCat := range flagged {
					cat := text(rawCat)
					score, ok := asNumber(asJSON(rawCats[cat])["score"])
					if !ok || score < 0.5 {
						score = 1.0
					}
					if score > flagScores[cat] {
						flagScores[cat] = score
					}
				}
			}
		}
		for _, cat := range mockCategories {
			if score, ok := flagScores[cat]; ok {
				decision.Flag(cat, score, nil)
			}
		}
	}
	bestRegions := map[string]calmlens.JSON{}
	for _, child := range children {
		regions, ok := section(section(child, "classification"), "moderation")["regions"].([]any)
		if !ok {
			continue
		}
		for _, rawRegion := range regions {
			entry := asJSON(rawRegion)
			reg := text(entry["region"])
			regStatus := text(entry["status"])
			if reg == "" || bundleOutcomeRank(regStatus) <= bundleOutcomeRank(winning) {
				continue
			}
			prev := bestRegions[reg]
			if prev == nil || bundleOutcomeRank(regStatus) > bundleOutcomeRank(text(prev["status"])) {
				bestRegions[reg] = entry
			}
		}
	}
	regionNames := slices.Sorted(maps.Keys(bestRegions))
	for _, reg := range regionNames {
		entry := bestRegions[reg]
		if cat := text(entry["category"]); cat != "" {
			decision.Region(reg, text(entry["status"]), text(entry["rule"]), cat)
		} else {
			decision.Region(reg, text(entry["status"]), text(entry["rule"]))
		}
	}
	uncertainCategories := map[string]bool{}
	hasUncertain := false
	hasSampled := false
	for _, child := range children {
		review := asJSON(section(section(child, "classification"), "moderation")["pendingReview"])
		if len(review) == 0 {
			continue
		}
		switch text(review["reason"]) {
		case PendingReviewUncertain:
			hasUncertain = true
			if rawCats, ok := review["uncertainCategories"].([]any); ok {
				for _, rawCat := range rawCats {
					if cat := text(rawCat); cat != "" {
						uncertainCategories[cat] = true
					}
				}
			}
		case PendingReviewSampled:
			hasSampled = true
		}
	}
	if hasUncertain {
		ordered := make([]string, 0, len(uncertainCategories))
		for _, cat := range mockCategories {
			if uncertainCategories[cat] {
				ordered = append(ordered, cat)
			}
		}
		decision.PendingReview(PendingReviewUncertain, ordered...)
	} else if hasSampled {
		decision.PendingReview(PendingReviewSampled)
	}
	return decision, decision.Err()
}

// validateRemoteURL rejects non-HTTP(S) URLs, embedded credentials, localhost names, and
// loopback, link-local, or private network IPs with 400 remote-url/invalid.
func validateRemoteURL(rawURL string) error {
	parsed, err := url.Parse(rawURL)
	if err != nil || !parsed.IsAbs() {
		return remoteURLInvalid()
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return remoteURLInvalid()
	}
	if parsed.User != nil {
		return remoteURLInvalid()
	}
	host := strings.ToLower(strings.TrimSuffix(parsed.Hostname(), "."))
	if host == "" || host == "localhost" || host == "localhost.localdomain" || strings.HasSuffix(host, ".localhost") {
		return remoteURLInvalid()
	}
	if addr, err := netip.ParseAddr(host); err == nil && isDisallowedRemoteAddr(addr) {
		return remoteURLInvalid()
	}
	return nil
}

func remoteURLInvalid() error {
	return &apiError{
		code:    calmlens.CodeRemoteURLInvalid,
		status:  http.StatusBadRequest,
		message: "Remote URLs must use HTTP or HTTPS and cannot target private networks, localhost names or URL credentials.",
	}
}

func isDisallowedRemoteAddr(addr netip.Addr) bool {
	addr = addr.Unmap()
	if addr.IsLoopback() || addr.IsLinkLocalUnicast() || addr.IsLinkLocalMulticast() ||
		addr.IsPrivate() || addr.IsUnspecified() || addr.IsMulticast() {
		return true
	}
	if addr.Is4() {
		b := addr.As4()
		switch {
		case b[0] == 0:
			return true
		case b[0] == 100 && b[1] >= 64 && b[1] <= 127:
			return true
		case b[0] == 192 && b[1] == 0:
			return true
		case b[0] == 198 && (b[1] == 18 || b[1] == 19):
			return true
		}
	}
	return false
}

// recordUploaded records asset.uploaded as the API does when an upload completes.
func (m *MockServerClient) recordUploaded(a calmlens.JSON) {
	m.addEvent(string(calmlens.EventAssetUploaded), string(calmlens.SeverityLow), a, mockAPIKeyActor(), []any{
		calmlens.JSON{"key": string(calmlens.FactAssetType), "value": a["type"]},
		assetNameFact(a),
		calmlens.JSON{"key": string(calmlens.FactFileFormat), "value": section(a, "content")["format"]},
	})
}

// recordProcessingEvents records what the pipeline records when it settles an asset: the
// decision's events, then a report made before the decision joining the queue.
func (m *MockServerClient) recordProcessingEvents(a calmlens.JSON, decision *Decision) {
	id := text(a["id"])
	report := m.earlyReports[id]
	if report == nil || decision.status == OutcomePending {
		m.recordDecisionEvents(a, decision)
		return
	}
	// The report's review stands in for any review the decision itself asks for. Failed
	// processing queues nothing; a report made after it waits for a retry's decision.
	delete(m.earlyReports, id)
	section(section(a, "classification"), "moderation")["pendingReview"] = nil
	m.recordDecisionEvents(a, decision)
	m.queueEarlyReport(a, report)
}

// queueEarlyReport queues the review of a report made before the decision, once the decision
// lands, like the API: under the report's ID, with reason reported and no uncertain categories,
// and with pendingReview requested when the report was made. Failed processing, a purge or
// content that is gone queues nothing and leaves pendingReview null; the report's own history entry and event stay.
func (m *MockServerClient) queueEarlyReport(a, report calmlens.JSON) {
	moderation := section(section(a, "classification"), "moderation")
	if moderation["decision"] == nil || contentPurged(a) || text(section(a, "content")["status"]) == string(calmlens.ContentStatusRemoved) {
		return
	}
	m.pendingReviews[text(a["id"])] = report
	moderation["pendingReview"] = calmlens.JSON{"requestedAt": report["createdAt"], "reason": string(calmlens.PendingReviewReasonReported), "uncertainCategories": []any{}}
	m.queueReport(a, report, m.options.Now())
}

// recordDecisionEvents records the events the pipeline records when it settles an asset:
// asset.classified and the automated asset.<status>, or asset.failed.
func (m *MockServerClient) recordDecisionEvents(a calmlens.JSON, decision *Decision) {
	switch decision.status {
	case OutcomePending:
		return
	case OutcomeFailed:
		reason := section(a, "classification")["failureReason"]
		if reason == nil {
			reason = string(calmlens.AssetFailureReasonProcessingError)
		}
		m.addEvent(string(calmlens.EventAssetFailed), string(calmlens.SeverityHigh), a, automatedActor, []any{
			assetNameFact(a),
			calmlens.JSON{"key": string(calmlens.FactAssetType), "value": a["type"]},
			calmlens.JSON{"key": string(calmlens.FactPreviousStatus), "value": string(calmlens.ClassificationStatusProcessing)},
			calmlens.JSON{"key": string(calmlens.FactFailureReason), "value": reason},
		})
		return
	}
	flagged := decision.flaggedCategories()
	// A hash list match can block what the decision allowed.
	moderation := section(section(a, "classification"), "moderation")
	if pending, waiting := moderation["pendingReview"].(map[string]any); waiting {
		review := m.pendingReviewOf(a)
		m.appendHistory(a, calmlens.JSON{
			"type": string(calmlens.AssetHistoryReviewRequested), "at": pending["requestedAt"], "actor": historyActor(automatedActor),
			"reviewId": review["id"], "reason": pending["reason"], "uncertainCategories": pending["uncertainCategories"],
		})
	}
	status := decision.status
	if decided, ok := moderation["decision"].(string); ok {
		status = decided
	}
	m.addEvent(string(calmlens.EventAssetClassified), string(calmlens.SeverityLow), a, automatedActor, []any{
		calmlens.JSON{"key": string(calmlens.FactFlaggedCategories), "value": flagged},
		calmlens.JSON{"key": string(calmlens.FactModerationStatus), "value": status},
		calmlens.JSON{"key": string(calmlens.FactAssetType), "value": a["type"]},
		assetNameFact(a),
	})
	m.addDecisionEvent(status, a, automatedActor, []any{
		calmlens.JSON{"key": string(calmlens.FactFlaggedCategories), "value": flagged},
		calmlens.JSON{"key": string(calmlens.FactAssetType), "value": a["type"]},
		assetNameFact(a),
	})
	// Like the API, the closest match is recorded after the decision.
	matches, _ := asJSON(moderation["raw"])["hashMatches"].([]any)
	if len(matches) == 0 {
		return
	}
	match := asJSON(matches[0])
	listID := text(match["hashListId"])
	m.addEvent(string(calmlens.EventAssetHashMatched), string(calmlens.SeverityHigh), a, automatedActor, []any{
		calmlens.JSON{"key": string(calmlens.FactHashListID), "value": listID},
		calmlens.JSON{"key": string(calmlens.FactHashListName), "value": text(m.DatabaseStorage.HashLists[listID]["name"]), "url": "https://calmlens.com/go/hash-list/" + url.PathEscape(listID)},
		calmlens.JSON{"key": string(calmlens.FactDistance), "value": match["distance"]},
		calmlens.JSON{"key": string(calmlens.FactMatchAction), "value": match["action"]},
		calmlens.JSON{"key": string(calmlens.FactAssetType), "value": a["type"]},
		assetNameFact(a),
	})
}

// assetNameFact is the asset-name fact linking to the asset's portal page.
func assetNameFact(a calmlens.JSON) calmlens.JSON {
	return calmlens.JSON{"key": string(calmlens.FactAssetName), "value": a["name"], "url": "https://calmlens.com/go/asset/" + text(a["id"])}
}

// asJSON returns value as a JSON object, or an empty one when it is not an object.
func asJSON(value any) calmlens.JSON {
	if object, ok := value.(map[string]any); ok {
		return object
	}
	return calmlens.JSON{}
}

// section returns the asset's nested processing, moderation or content object, adding an
// empty one to assets seeded without it.
func section(a calmlens.JSON, name string) calmlens.JSON {
	object, ok := a[name].(map[string]any)
	if !ok {
		object = calmlens.JSON{}
		a[name] = object
	}
	return object
}

// waveformSize is the size of the waveform the API makes as an audio asset's preview.
const waveformWidth, waveformHeight = 1200, 300

// browserSafeMediaFormats are audio and video formats browsers play as uploaded, so the API
// serves them as stored (Asset.ts).
var browserSafeMediaFormats = []string{"video/mp4", "audio/mpeg", "audio/aac", "audio/mp4", "audio/x-m4a", "audio/ogg"}

// spreadsheetMimeTypes are spreadsheets, which have no rendered file or preview (Asset.ts).
var spreadsheetMimeTypes = []string{
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	"application/vnd.ms-excel.sheet.macroenabled.12",
	"application/vnd.ms-excel",
	"application/vnd.oasis.opendocument.spreadsheet",
}

// normalizedMimeType lower-cases a MIME type and drops its parameters, as the API does.
func normalizedMimeType(mime string) string {
	return strings.TrimSpace(strings.ToLower(strings.Split(mime, ";")[0]))
}

// clearRendering removes an asset's rendered file and preview, which go with its content and
// are withheld while a safety hold is on.
func clearRendering(content calmlens.JSON) {
	content["rendered"], content["hls"], content["captions"], content["preview"] = nil, nil, nil, nil
}

// setRendering sets the rendered file and preview the API reports for an asset whose content
// is held (Asset.ts, getAssetRendered and getAssetPreview). Once uploaded, an image renders as
// itself with a preview that has no ThumbHash yet, and a PDF and browser-safe audio and video
// render as uploaded. Once processed, a website renders as its screenshot; a document or
// presentation as a PDF, with its first page as the preview; video and audio as a browser-safe
// file (MP4 or M4A unless browsers play the upload), audio with a waveform preview and video
// with no poster; and every preview has its ThumbHash. Text, spreadsheets and other files have
// neither. The mock decodes nothing, so sizes are unknown, audio has no peaks, and audio and
// video never get an adaptive stream.
func setRendering(a calmlens.JSON, processed bool) {
	content := section(a, "content")
	clearRendering(content)
	format := text(content["format"])
	mime := normalizedMimeType(format)
	kind := text(a["type"])
	browserSafe := contains(browserSafeMediaFormats, mime)
	preview := func(width, height any) calmlens.JSON {
		result := calmlens.JSON{"width": width, "height": height, "thumbhash": nil, "averageColor": nil}
		if processed {
			result["thumbhash"], result["averageColor"] = mockThumbHash, mockAverageColor
		}
		return result
	}
	rendered := func(kind calmlens.AssetRenderedKind, format string) calmlens.JSON {
		return calmlens.JSON{"kind": string(kind), "format": format, "width": nil, "height": nil}
	}
	rendersOnUpload := kind == string(calmlens.AssetTypeImage) || mime == "application/pdf" ||
		(kind == string(calmlens.AssetTypeVideo) || kind == string(calmlens.AssetTypeAudio)) && browserSafe
	if !processed && !rendersOnUpload {
		return
	}
	switch kind {
	case string(calmlens.AssetTypeImage):
		if format == "" {
			format = "image/png"
		}
		content["rendered"], content["preview"] = rendered(calmlens.AssetRenderedKindImage, format), preview(nil, nil)
	case string(calmlens.AssetTypeWebsite):
		content["rendered"], content["preview"] = rendered(calmlens.AssetRenderedKindImage, "image/png"), preview(nil, nil)
	case string(calmlens.AssetTypeMultimediaDocument):
		if contains(spreadsheetMimeTypes, mime) {
			return
		}
		content["rendered"] = rendered(calmlens.AssetRenderedKindPDF, "application/pdf")
		if processed {
			content["preview"] = preview(nil, nil)
		}
	case string(calmlens.AssetTypeVideo):
		if !browserSafe {
			format = "video/mp4"
		}
		content["rendered"] = rendered(calmlens.AssetRenderedKindVideo, format)
	case string(calmlens.AssetTypeAudio):
		if !browserSafe {
			format = "audio/mp4"
		}
		audio := rendered(calmlens.AssetRenderedKindAudio, format)
		if processed {
			audio["peaks"] = []any{}
			content["preview"] = preview(waveformWidth, waveformHeight)
		}
		content["rendered"] = audio
	}
}

// applyOutcome moves an asset to outcome like the pipeline: a decision finishes processing,
// OutcomePurged deletes the content (with purgeReason), and finished processing removes content
// kept only temporarily (retainContent off). A decided asset gets its rendered file
// and preview (with a ThumbHash for its placeholder), which go with its content and are withheld
// while a safety hold is on. A report's fields replace the moderation's.
func (m *MockServerClient) applyOutcome(a calmlens.JSON, outcome, purgeReason string, report calmlens.JSON) {
	now := m.options.Now()
	decided := outcome != OutcomePending && outcome != OutcomeFailed
	processing, moderation, content := section(a, "classification"), section(section(a, "classification"), "moderation"), section(a, "content")
	removed := text(content["status"]) == string(calmlens.ContentStatusRemoved)
	purge := outcome == OutcomePurged && !removed
	removeContent := purge || decided && text(content["status"]) == string(calmlens.ContentStatusTemporary)
	if !removed && !purge && content["safetyHold"] == nil {
		setRendering(a, decided)
	} else {
		clearRendering(content)
	}
	if removeContent {
		reason := string(calmlens.ContentRemovalReasonRetention)
		if purge {
			reason = purgeReason
		}
		m.removeContent(a, reason, now)
	}
	section(a, "upload")["status"] = "completed"
	section(a, "upload")["updatedAt"] = now
	processing["updatedAt"] = now
	processing["completedAt"] = nil
	processing["failureReason"] = nil
	moderation["decision"] = nil
	for key, value := range report {
		moderation[key] = value
	}
	switch {
	case decided:
		processing["status"] = string(calmlens.ClassificationStatusCompleted)
		moderation["decision"] = outcome
		processing["completedAt"] = now
	case outcome == OutcomeFailed:
		processing["status"] = string(calmlens.ClassificationStatusFailed)
		// The mock has no content checks, so a failure is always a processing error.
		processing["failureReason"] = string(calmlens.AssetFailureReasonProcessingError)
	default:
		processing["status"] = string(calmlens.ClassificationStatusProcessing)
	}
	a["updatedAt"] = now
}

// removeContent deletes the asset's stored bytes and marks its content removed for reason; the
// extracted text, file metadata, rendered file and preview go with it.
func (m *MockServerClient) removeContent(a calmlens.JSON, reason string, now int64) {
	delete(m.ImageStorage.Content, text(a["id"]))
	a["context"] = nil
	content := section(a, "content")
	if text(content["status"]) == string(calmlens.ContentStatusRemoved) {
		return
	}
	content["status"] = string(calmlens.ContentStatusRemoved)
	content["removalReason"] = reason
	content["updatedAt"] = now
	content["extractedText"] = nil
	content["maskedText"] = nil
	content["metadata"] = nil
	clearRendering(content)
}

// requestContentRemoval removes an asset's content on request, like the API: the record and
// report stay; stored content, extracted text, the rendered file and preview go. Content
// already removed keeps its reason, and an asset.content-removed event is recorded either way,
// with the batch-id fact when batchID is set.
func (m *MockServerClient) requestContentRemoval(a calmlens.JSON, now int64, batchID string) {
	content := section(a, "content")
	if text(content["status"]) == string(calmlens.ContentStatusRemoved) {
		delete(m.ImageStorage.Content, text(a["id"]))
		clearRendering(content)
	} else {
		m.removeContent(a, string(calmlens.ContentRemovalReasonRequested), now)
		a["updatedAt"] = now
	}
	m.appendHistory(a, calmlens.JSON{"type": string(calmlens.AssetHistoryContentRemoved), "at": now, "actor": historyActor(mockAPIKeyActor()), "reason": "requested"})
	m.recordLifecycleEvent(string(calmlens.EventAssetContentRemoved), a, mockAPIKeyActor(), batchID)
}

// assetIDPattern is the asset ID form the API's schema accepts.
var assetIDPattern = regexp.MustCompile(`^asset_[0-9A-Za-z]{20}$`)

const idAlphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

// newID returns a new ID like the API's: prefix, "_" and 20 base62 characters from a CSPRNG
// (bytes 248 to 255 are redrawn, so every character is equally likely).
func newID(prefix string) string {
	body := make([]byte, 0, 20)
	buf := make([]byte, 40)
	for len(body) < 20 {
		if _, err := rand.Read(buf); err != nil {
			panic(err)
		}
		for _, b := range buf {
			if b >= 248 {
				continue
			}
			body = append(body, idAlphabet[b%62])
			if len(body) == 20 {
				break
			}
		}
	}
	return prefix + "_" + string(body)
}

// assetUpdateKeys are the fields PATCH /assets/:id takes (PATCH_ASSET_BODY_SCHEMA, which is
// strict).
var assetUpdateKeys = []string{"name", "externalId", "externalUrl", "metadata", "tags", "autoTags", "altText", "visibility"}

// batchArguments is the argument each batch operation needs, like the API's schema
// (POST_ASSET_BATCH_OPERATION_BODY_SCHEMA); the others need none.
var batchArguments = map[calmlens.AssetBatchOperation]string{
	calmlens.AssetBatchOperationAddTags:        "tags",
	calmlens.AssetBatchOperationRemoveTags:     "tags",
	calmlens.AssetBatchOperationMove:           "folderId",
	calmlens.AssetBatchOperationSetVisibility:  "visibility",
	calmlens.AssetBatchOperationUpdateMetadata: "metadata",
}

// checkAssetIDs checks a body's assetIds: one to most asset IDs.
func checkAssetIDs(body calmlens.JSON, most int) ([]any, error) {
	ids, ok := body["assetIds"].([]any)
	if !ok {
		return nil, validation("validation/invalid-type", "assetIds", field(body, "assetIds"))
	}
	if len(ids) < 1 {
		return nil, validation("validation/too-small", "assetIds", ids)
	}
	if len(ids) > most {
		return nil, validation("validation/too-big", "assetIds", ids)
	}
	for index, id := range ids {
		value, isString := id.(string)
		if !isString {
			return nil, validation("validation/invalid-type", fmt.Sprintf("assetIds.%d", index), id)
		}
		if !assetIDPattern.MatchString(value) {
			return nil, validation("validation/invalid-format", fmt.Sprintf("assetIds.%d", index), value)
		}
	}
	return ids, nil
}

// folderIDPattern is the folder ID form the API's schema accepts.
var folderIDPattern = regexp.MustCompile(`^fldr_[0-9A-Za-z]{20}$`)

// maxBatchTag is the most characters a batch's tag may have once trimmed, plus one.
const maxBatchTag = 200

// checkBatchArguments checks a batch's tags, folderId and metadata as the API's schema does,
// when they are sent.
func checkBatchArguments(body calmlens.JSON) error {
	if raw, sent := body["tags"]; sent {
		tags, isList := raw.([]any)
		if !isList {
			return validation("validation/invalid-type", "tags", raw)
		}
		for index, tag := range tags {
			value, isText := tag.(string)
			if !isText {
				return validation("validation/invalid-type", fmt.Sprintf("tags.%d", index), tag)
			}
			if len(utf16.Encode([]rune(strings.TrimSpace(value)))) >= maxBatchTag {
				return validation("validation/invalid-value", fmt.Sprintf("tags.%d", index), value)
			}
		}
		if len(tags) == 0 {
			return validation("validation/too-small", "tags", raw)
		}
		if len(tags) > 50 {
			return validation("validation/too-big", "tags", raw)
		}
	}
	if raw, sent := body["folderId"]; sent && raw != nil {
		value, isText := raw.(string)
		if !isText {
			return validation("validation/invalid-type", "folderId", raw)
		}
		if !folderIDPattern.MatchString(value) {
			return validation("validation/invalid-format", "folderId", raw)
		}
	}
	if raw, sent := body["visibility"]; sent {
		value, isText := raw.(string)
		if !isText {
			return validation("validation/invalid-type", "visibility", raw)
		}
		if value != string(calmlens.VisibilityPublic) && value != string(calmlens.VisibilityPrivate) {
			return validation("validation/invalid-value", "visibility", raw)
		}
	}
	if raw, sent := body["metadata"]; sent {
		if raw == nil {
			return validation("validation/invalid-value", "metadata", raw)
		}
		if err := checkMetadata(raw); err != nil {
			return err
		}
		if len(normalizeMetadata(raw)) == 0 {
			return validation("validation/too-small", "metadata", raw)
		}
	}
	return nil
}

// batchAssets checks the batch like the API (1 to 500 asset IDs, a known operation with the one
// argument it needs, a move's folder in the project, and every asset in the project, only
// restore and delete-permanently finding one in the trash and both needing assets:trash for it, a
// child asset named to delete, delete-permanently or restore refused with
// asset/child-not-deletable and to move with asset/child-not-movable; each refuses the whole
// batch), then applies it at once, in request order, instead of in the background: delete trashes
// or deletes each asset as DELETE /assets/:id does, and delete-permanently deletes it for good as
// DELETE /assets/:id?permanent=true does; restore restores each trashed asset; auto-tag has each
// asset ask for automatic tagging (requestAutoTagging); remove-content removes the content like
// DELETE /assets/:id/content; add-tags, remove-tags, move and update-metadata edit each asset; and
// auto-tag and the edits record no event. Each event carries the batch's batch-id
// fact, and the response its batch_ ID. Mock assets carry no safety holds, so none is skipped.
func (m *MockServerClient) batchAssets(body calmlens.JSON, now int64) (any, error) {
	ids, err := checkAssetIDs(body, calmlens.AssetBatchMaxAssets)
	if err != nil {
		return nil, err
	}
	operation := calmlens.AssetBatchOperation(text(body["operation"]))
	switch operation {
	case calmlens.AssetBatchOperationDelete, calmlens.AssetBatchOperationDeletePermanently, calmlens.AssetBatchOperationRestore,
		calmlens.AssetBatchOperationRemoveContent, calmlens.AssetBatchOperationAddTags, calmlens.AssetBatchOperationRemoveTags,
		calmlens.AssetBatchOperationMove, calmlens.AssetBatchOperationSetVisibility, calmlens.AssetBatchOperationUpdateMetadata,
		calmlens.AssetBatchOperationAutoTag:
	default:
		return nil, validation("validation/invalid-value", "operation", field(body, "operation"))
	}
	if err := checkBatchArguments(body); err != nil {
		return nil, err
	}
	// Like the API's schema, each operation takes the one argument it needs and no other.
	needed := batchArguments[operation]
	if _, sent := body[needed]; needed != "" && !sent {
		return nil, validation("validation/invalid-value", needed, absent)
	}
	for _, name := range []string{"tags", "folderId", "visibility", "metadata"} {
		if value, sent := body[name]; sent && name != needed {
			return nil, validation("validation/invalid-value", name, value)
		}
	}
	if operation == calmlens.AssetBatchOperationUpdateMetadata {
		if err := m.assertValidMetadata(body["metadata"]); err != nil {
			return nil, err
		}
	}
	if folder, isText := body["folderId"].(string); isText && operation == calmlens.AssetBatchOperationMove {
		if _, err := m.folder(folder); err != nil {
			return nil, err
		}
	}
	var assets []calmlens.JSON
	seen := map[string]bool{}
	for _, id := range ids {
		if seen[id.(string)] {
			continue
		}
		seen[id.(string)] = true
		// Like the API, only restoring and deleting for good see assets in the trash, and both need
		// assets:trash: deleting for good bypasses the trash, so wherever the asset is.
		includeTrashed := operation == calmlens.AssetBatchOperationDeletePermanently || operation == calmlens.AssetBatchOperationRestore
		lookup := m.asset
		if includeTrashed {
			lookup = m.storedAsset
		}
		a, err := lookup(id.(string))
		if err != nil {
			return nil, err
		}
		if includeTrashed {
			if err := m.requireGrant("assets:trash", text(a["folderId"])); err != nil {
				return nil, err
			}
		}
		// A child is part of its parent's one decision: deleted and restored only with it.
		if (operation == calmlens.AssetBatchOperationDelete || includeTrashed) && a["parentId"] != nil {
			return nil, fail(calmlens.CodeAssetChildNotDeletable)
		}
		if operation == calmlens.AssetBatchOperationMove && a["parentId"] != nil {
			return nil, fail(calmlens.CodeAssetChildNotMovable)
		}
		assets = append(assets, a)
	}
	batchID := m.options.CreateID("batch")
	for _, a := range assets {
		switch operation {
		case calmlens.AssetBatchOperationDelete:
			m.deleteOrTrash(a, now, batchID, false)
		case calmlens.AssetBatchOperationDeletePermanently:
			m.deleteOrTrash(a, now, batchID, true)
		case calmlens.AssetBatchOperationAutoTag:
			m.requestAutoTagging(a, now)
		case calmlens.AssetBatchOperationRestore:
			// Like the API, an asset whose externalId a live asset holds stays in the trash.
			if a["trashedAt"] != nil && m.externalIDHolder(text(a["externalId"]), text(a["id"])) == nil {
				m.restoreTrashed(a, now, batchID)
			}
		case calmlens.AssetBatchOperationRemoveContent:
			m.requestContentRemoval(a, now, batchID)
		case calmlens.AssetBatchOperationMove:
			// Its children move with it.
			m.moveWithChildren(a, body["folderId"], now)
		default:
			if batchEdit(a, operation, body) {
				a["updatedAt"] = now
			}
		}
	}
	return calmlens.JSON{"batchId": batchID, "status": string(calmlens.BatchStatusQueued), "assetCount": len(assets)}, nil
}

// batchEdit applies a batch edit to an asset as the API does (editedValues) and reports whether it
// changed anything: tags added (after the asset's own, each once) or removed keep the asset's
// others, and metadata items are set by ID, a null value removing one.
func batchEdit(a calmlens.JSON, operation calmlens.AssetBatchOperation, body calmlens.JSON) bool {
	tags, _ := a["tags"].([]any)
	switch operation {
	case calmlens.AssetBatchOperationAddTags:
		added := slices.Clone(tags)
		for _, tag := range body["tags"].([]any) {
			if trimmed := strings.TrimSpace(text(tag)); !slices.Contains(added, any(trimmed)) {
				added = append(added, trimmed)
			}
		}
		if len(added) == len(tags) {
			return false
		}
		a["tags"] = added
	case calmlens.AssetBatchOperationRemoveTags:
		removing := map[string]bool{}
		for _, tag := range body["tags"].([]any) {
			removing[strings.TrimSpace(text(tag))] = true
		}
		kept := []any{}
		for _, tag := range tags {
			if !removing[text(tag)] {
				kept = append(kept, tag)
			}
		}
		if len(kept) == len(tags) {
			return false
		}
		a["tags"] = kept
	case calmlens.AssetBatchOperationSetVisibility:
		if a["visibility"] == body["visibility"] {
			return false
		}
		a["visibility"] = body["visibility"]
	case calmlens.AssetBatchOperationUpdateMetadata:
		existing, _ := a["metadata"].(map[string]any)
		updated := calmlens.JSON{}
		for k, v := range existing {
			updated[k] = v
		}
		for k, v := range normalizeMetadata(body["metadata"]) {
			if v == nil {
				delete(updated, k)
			} else {
				updated[k] = v
			}
		}
		if sameJSON(updated, existing) {
			return false
		}
		a["metadata"] = updated
	}
	return true
}

// deleteOrTrash deletes an asset like the API (deleteOrTrashAsset): into the project's trash,
// with its child assets, recording asset.trashed; or for good, with its child assets and stored
// content, recording asset.deleted with the asset as it was, when permanent (from the trash or
// not) or the project keeps no trash (trashRetentionDays 0). It returns the trashed asset, or nil
// once it is deleted for good.
func (m *MockServerClient) deleteOrTrash(a calmlens.JSON, now int64, batchID string, permanent bool) calmlens.JSON {
	if permanent || number(asJSON(m.projectSettings()["settings"])["trashRetentionDays"]) == 0 {
		m.recordLifecycleEvent(string(calmlens.EventAssetDeleted), a, mockAPIKeyActor(), batchID)
		m.deleteAssetTree(text(a["id"]))
		m.unlinkDeletedVersion(a, now)
		return nil
	}
	m.setTrashedAt(a, now, now)
	m.recordLifecycleEvent(string(calmlens.EventAssetTrashed), a, mockAPIKeyActor(), batchID)
	return a
}

// restoreTrashed brings a trashed asset back with its child assets, recording asset.restored.
func (m *MockServerClient) restoreTrashed(a calmlens.JSON, now int64, batchID string) {
	m.setTrashedAt(a, nil, now)
	m.recordLifecycleEvent(string(calmlens.EventAssetRestored), a, mockAPIKeyActor(), batchID)
}

// assetTree is the IDs of the asset and its descendants: its child assets, theirs, and so on.
func (m *MockServerClient) assetTree(a calmlens.JSON) map[any]bool {
	tree := map[any]bool{a["id"]: true}
	for added := true; added; {
		added = false
		for otherID, other := range m.DatabaseStorage.Assets {
			if parent := other["parentId"]; parent != nil && tree[parent] && !tree[otherID] {
				tree[otherID] = true
				added = true
			}
		}
	}
	return tree
}

// moveWithChildren files the asset and every asset extracted from it, at any depth, in folder.
func (m *MockServerClient) moveWithChildren(a calmlens.JSON, folder any, now int64) {
	for id := range m.assetTree(a) {
		if stored := m.DatabaseStorage.Assets[text(id)]; stored != nil {
			stored["folderId"], stored["updatedAt"] = folder, now
		}
	}
	a["folderId"], a["updatedAt"] = folder, now
}

// setTrashedAt sets trashedAt on the asset and its descendants, as the API's trash does.
func (m *MockServerClient) setTrashedAt(a calmlens.JSON, trashedAt any, now int64) {
	for id := range m.assetTree(a) {
		if stored := m.DatabaseStorage.Assets[text(id)]; stored != nil {
			stored["trashedAt"], stored["updatedAt"] = trashedAt, now
		}
	}
	a["trashedAt"], a["updatedAt"] = trashedAt, now
}

// unlinkDeletedVersion keeps a version chain whole when a version is deleted for good, as the API
// does: its newer version now replaces its older one.
func (m *MockServerClient) unlinkDeletedVersion(a calmlens.JSON, now int64) {
	if older := m.DatabaseStorage.Assets[text(a["previousAssetId"])]; older != nil {
		older["replacedByAssetId"], older["updatedAt"] = a["replacedByAssetId"], now
	}
	if newer := m.DatabaseStorage.Assets[text(a["replacedByAssetId"])]; newer != nil {
		newer["previousAssetId"], newer["updatedAt"] = a["previousAssetId"], now
	}
}

// findExistingAsset is the asset an upload with returnExisting returns instead of being stored, or
// nil when there is none.
func (m *MockServerClient) findExistingAsset(options calmlens.JSON, multipart bool) (any, error) {
	sent := options["returnExisting"]
	if sent == nil {
		return nil, nil
	}
	returnExisting, isBool := sent.(bool)
	if !isBool {
		return nil, validation("validation/invalid-type", "returnExisting", sent)
	}
	// A bundle's sub-asset is refused for it by asBundleSubAsset.
	if !returnExisting || text(options["parentId"]) != "" {
		return nil, nil
	}
	external := text(options["externalId"])
	if external == "" || options["overwrite"] == true || multipart || options["type"] == string(calmlens.AssetTypeBundle) {
		return nil, &apiError{
			code: calmlens.CodeValidationInvalidRequest, status: http.StatusBadRequest,
			message: "returnExisting needs an externalId, and one whole upload that isn't an overwrite", details: calmlens.JSON{"field": "returnExisting"},
		}
	}
	if existing := m.externalIDHolder(external, ""); existing != nil {
		return existing, nil
	}
	return nil, nil
}

// resolveOverwriteExternalID is the externalId and versionExternalId an upload is stored with, as
// the API resolves them: without overwrite, an external ID another asset holds is refused with
// asset/duplicate-external-id; with it, that external ID is only claimed, for settleVersion to
// take over once the upload is approved.
func (m *MockServerClient) resolveOverwriteExternalID(options calmlens.JSON) (externalID, versionExternalID any, err error) {
	overwrite, sent := options["overwrite"]
	if _, isBool := overwrite.(bool); sent && overwrite != nil && !isBool {
		return nil, nil, validation("validation/invalid-value", "overwrite", overwrite)
	}
	external := text(options["externalId"])
	if overwrite == true && external == "" {
		return nil, nil, &apiError{
			code: calmlens.CodeValidationInvalidRequest, status: http.StatusBadRequest,
			message: "overwrite needs the externalId of the asset to replace", details: calmlens.JSON{"field": "overwrite"},
		}
	}
	if external == "" {
		return options["externalId"], nil, nil
	}
	if other := m.externalIDHolder(external, ""); other != nil {
		if overwrite != true {
			return nil, nil, duplicateExternalID(other)
		}
		return nil, external, nil
	}
	return external, nil, nil
}

// settleVersion runs after every decision, like the API (settleAssetVersion): an overwrite upload
// still claiming its external ID takes it over once it is approved (allowed or limited, and not
// held for a person to decide). The earlier holder gives it up, keeping versionExternalId and
// recording replacedByAssetId and asset.replaced; the new asset records previousAssetId. A refused
// upload keeps waiting, so a reviewer who later allows it moves the external ID then.
func (m *MockServerClient) settleVersion(a calmlens.JSON) {
	external := text(a["versionExternalId"])
	claiming := external != "" && a["externalId"] == nil && a["previousAssetId"] == nil &&
		a["replacedByAssetId"] == nil && a["parentId"] == nil && a["trashedAt"] == nil
	moderation := section(section(a, "classification"), "moderation")
	decision := text(moderation["decision"])
	held := text(asJSON(moderation["pendingReview"])["reason"])
	approved := (decision == OutcomeAllowed || decision == OutcomeLimited) && held != "held" && held != "uncertain" && !requirementNotMet(a)
	if !claiming || !approved || text(section(a, "content")["status"]) == string(calmlens.ContentStatusRemoved) {
		return
	}
	now := m.options.Now()
	previous := m.externalIDHolder(external, text(a["id"]))
	if previous != nil {
		// Recorded first, so the event names the external ID the earlier version held.
		facts := append(lifecycleFacts(string(calmlens.EventAssetReplaced), previous, ""), calmlens.JSON{
			"key": string(calmlens.FactReplacedByAssetID), "value": a["id"], "url": "https://calmlens.com/go/asset/" + text(a["id"]),
		})
		m.addEvent(string(calmlens.EventAssetReplaced), string(calmlens.SeverityLow), previous, automatedActor, facts)
		previous["externalId"], previous["versionExternalId"], previous["replacedByAssetId"], previous["updatedAt"] = nil, external, a["id"], now
		a["previousAssetId"] = previous["id"]
	}
	a["externalId"], a["updatedAt"] = external, now
}

// rollbackVersion answers POST /assets/:id/rollback as the API makes an earlier version current
// again (rollbackAssetVersion): the versions after it leave the chain as standalone assets without
// an external ID, and it takes the external ID back. The current version is returned as it is.
func (m *MockServerClient) rollbackVersion(a calmlens.JSON, now int64) (calmlens.JSON, error) {
	if a["externalId"] != nil && a["replacedByAssetId"] == nil {
		return a, nil
	}
	external := text(a["versionExternalId"])
	notRestorable := func(reason string) error {
		failure := fail(calmlens.CodeAssetVersionNotRestorable).(*apiError)
		failure.details = calmlens.JSON{"reason": reason}
		return failure
	}
	if a["replacedByAssetId"] == nil || external == "" {
		return nil, notRestorable("not-a-version")
	}
	if text(section(a, "content")["status"]) == string(calmlens.ContentStatusRemoved) {
		return nil, notRestorable("content-removed")
	}
	moderation := section(section(a, "classification"), "moderation")
	decision := text(moderation["decision"])
	held := text(asJSON(moderation["pendingReview"])["reason"])
	if (decision != OutcomeAllowed && decision != OutcomeLimited) || held == "held" || held == "uncertain" || requirementNotMet(a) {
		return nil, notRestorable("not-approved")
	}
	seen := map[string]bool{text(a["id"]): true}
	for newer := m.DatabaseStorage.Assets[text(a["replacedByAssetId"])]; newer != nil && !seen[text(newer["id"])]; {
		seen[text(newer["id"])] = true
		next := m.DatabaseStorage.Assets[text(newer["replacedByAssetId"])]
		if newer["externalId"] == external && newer["trashedAt"] == nil {
			// Recorded first, so the event names the external ID the holder gave up.
			facts := append(lifecycleFacts(string(calmlens.EventAssetReplaced), newer, ""), calmlens.JSON{
				"key": string(calmlens.FactReplacedByAssetID), "value": a["id"], "url": "https://calmlens.com/go/asset/" + text(a["id"]),
			})
			m.addEvent(string(calmlens.EventAssetReplaced), string(calmlens.SeverityLow), newer, mockAPIKeyActor(), facts)
		}
		newer["externalId"], newer["versionExternalId"], newer["previousAssetId"], newer["replacedByAssetId"], newer["updatedAt"] = nil, nil, nil, nil, now
		newer = next
	}
	a["externalId"], a["versionExternalId"], a["replacedByAssetId"], a["updatedAt"] = external, nil, nil, now
	return a, nil
}

// listAssets lists the project's assets like the API (listedAssetCondition): the trash is left out
// unless trashed=true lists only it, and previous versions, replaced by a newer upload with their
// external ID, are never listed.
func (m *MockServerClient) listAssets(q url.Values) (any, error) {
	trashed := false
	if q.Has("trashed") {
		switch q.Get("trashed") {
		case "true":
			trashed = true
		case "false":
		default:
			return nil, validation("validation/invalid-type", "trashed", q.Get("trashed"))
		}
	}
	uploaderID, accept := q.Get("uploaderId"), q.Get("accept")
	// Like the API (trashListCondition): the trash lists only the folders where the key holds
	// assets:trash, and is refused when it holds it nowhere.
	if trashed && len(m.grants) > 0 && !slices.ContainsFunc(m.grants, func(g Grant) bool { return contains(g.Actions, "assets:trash") }) {
		failure := fail(calmlens.CodeAuthPermissionDenied).(*apiError)
		failure.details = calmlens.JSON{"permission": "assets:trash"}
		return nil, failure
	}
	return m.page(func(a calmlens.JSON) bool {
		return (a["trashedAt"] != nil) == trashed && a["replacedByAssetId"] == nil &&
			(!trashed || m.requireGrant("assets:trash", text(a["folderId"])) == nil) &&
			(uploaderID == "" || a["uploaderId"] == uploaderID) && acceptsAsset(accept, a)
	}, q, fmt.Sprintf("assets:%s:%t:%s:%s", q.Get("filter"), trashed, uploaderID, accept))
}

// acceptsAsset reports whether the asset's content is of a file type in accept, a comma-separated
// list; an empty one takes every asset.
func acceptsAsset(accept string, a calmlens.JSON) bool {
	return accept == "" || contract.MatchesAccept(accept, text(lookup(a, "content.format")))
}

// listVersions answers GET /assets/:id/versions like the API (listAssetVersions): newest first,
// from the version holding the external ID back through each one it replaced. cursor is the ID of
// the next, older version, as nextCursor gave it; an unknown one gives an empty page.
func (m *MockServerClient) listVersions(a calmlens.JSON, q url.Values) (any, error) {
	size, err := coercedIntRange(q, "pageSize", defaultPageSize, 1, 100)
	if err != nil {
		return nil, err
	}
	inProject := func(id any) calmlens.JSON {
		found := m.DatabaseStorage.Assets[text(id)]
		if id == nil || found == nil || found["projectId"] != m.options.ProjectID {
			return nil
		}
		return found
	}
	var next calmlens.JSON
	if cursor := q.Get("cursor"); cursor != "" {
		next = inProject(cursor)
	} else {
		next = a
		seen := map[any]bool{a["id"]: true}
		for newer := inProject(a["replacedByAssetId"]); newer != nil && !seen[newer["id"]]; newer = inProject(newer["replacedByAssetId"]) {
			seen[newer["id"]] = true
			next = newer
		}
	}
	items := []calmlens.JSON{}
	seen := map[any]bool{}
	for next != nil && len(items) < size && !seen[next["id"]] {
		seen[next["id"]] = true
		items = append(items, next)
		next = inProject(next["previousAssetId"])
	}
	var nextCursor any
	if next != nil && !seen[next["id"]] {
		nextCursor = next["id"]
	}
	return calmlens.JSON{"items": items, "nextCursor": nextCursor, "hasMore": nextCursor != nil}, nil
}

// deleteAssetTree deletes an asset, its stored child assets and their content.
func (m *MockServerClient) deleteAssetTree(id string) {
	deleting := map[string]bool{id: true}
	for added := true; added; {
		added = false
		for otherID, other := range m.DatabaseStorage.Assets {
			if parent := text(other["parentId"]); parent != "" && deleting[parent] && !deleting[otherID] {
				deleting[otherID] = true
				added = true
			}
		}
	}
	for deleted := range deleting {
		delete(m.ImageStorage.Content, deleted)
		delete(m.DatabaseStorage.Assets, deleted)
		delete(m.uploads, deleted)
		delete(m.pendingReviews, deleted)
		delete(m.earlyReports, deleted)
		delete(m.moderatedAt, deleted)
	}
}

func (m *MockServerClient) assetRoute(method, id, suffix string, body calmlens.JSON, q url.Values, raw []byte, now int64) (any, error) {
	if method == "GET" && suffix == "" && !assetIDPattern.MatchString(id) {
		return nil, validation("validation/invalid-format", "assetId", id)
	}
	// Like the API, the body's schema is checked before the asset is looked up.
	switch {
	case method == "PATCH" && suffix == "":
		// Like the API's strict schema: a field the asset can't be updated with is refused.
		if err := rejectUnknownKeys(body, "", assetUpdateKeys); err != nil {
			return nil, err
		}
		if err := m.assertValidMetadata(body["metadata"]); err != nil {
			return nil, err
		}
		if value, ok := body["name"]; ok && value == nil {
			return nil, validation("validation/invalid-type", "name", value)
		}
		if altText, ok := body["altText"]; ok && altText != nil {
			if _, isStr := altText.(string); !isStr {
				return nil, validation("validation/invalid-type", "altText", altText)
			}
		}
	}
	// GET /assets/:id: a trashed asset is asset/not-found unless includeTrashed=true, which needs
	// assets:trash in the asset's folder whether or not it is in the trash.
	includeTrashed := false
	if method == "GET" && suffix == "" && q.Has("includeTrashed") {
		switch q.Get("includeTrashed") {
		case "true":
			includeTrashed = true
		case "false":
		default:
			return nil, validation("validation/invalid-type", "includeTrashed", q.Get("includeTrashed"))
		}
	}
	// DELETE /assets/:id deletes for good at once with permanent=true, which also needs
	// assets:trash; without it an asset in the trash acts as deleted.
	permanent := false
	if method == "DELETE" && suffix == "" && q.Has("permanent") {
		switch q.Get("permanent") {
		case "true":
			permanent = true
		case "false":
		default:
			return nil, validation("validation/invalid-type", "permanent", q.Get("permanent"))
		}
	}
	// Only the trash's own operations see an asset in it: restoring, deleting it for good and
	// retrieving with includeTrashed.
	lookup := m.asset
	if includeTrashed || permanent || (method == "POST" && suffix == "restore") {
		lookup = m.storedAsset
	}
	a, err := lookup(id)
	if err != nil {
		return nil, err
	}
	switch {
	case method == "GET" && suffix == "":
		if includeTrashed {
			if err := m.requireGrant("assets:trash", text(a["folderId"])); err != nil {
				return nil, err
			}
		}
	case method == "DELETE" && suffix == "":
		// A child is part of its parent's one decision: deleted only with it.
		if a["parentId"] != nil {
			return nil, fail(calmlens.CodeAssetChildNotDeletable)
		}
		// Deleting for good bypasses the trash, so it needs the trash's permission even out of it.
		if permanent {
			if err := m.requireGrant("assets:trash", text(a["folderId"])); err != nil {
				return nil, err
			}
		}
		// Like the API: the asset in the trash, or null once it is deleted for good.
		trashed := m.deleteOrTrash(a, now, "", permanent)
		if trashed == nil {
			return calmlens.JSON{"asset": nil}, nil
		}
		return calmlens.JSON{"asset": trashed}, nil
	case method == "POST" && suffix == "restore":
		if err := m.requireGrant("assets:trash", text(a["folderId"])); err != nil {
			return nil, err
		}
		if a["trashedAt"] == nil {
			return nil, fail(calmlens.CodeAssetNotTrashed)
		}
		// Like the API: an asset whose externalId a live asset took while it was in the trash stays
		// there until that externalId is free again.
		if holder := m.externalIDHolder(text(a["externalId"]), id); holder != nil {
			failure := fail(calmlens.CodeAssetExternalIDTaken).(*apiError)
			failure.details = calmlens.JSON{"assetId": holder["id"]}
			return nil, failure
		}
		m.restoreTrashed(a, now, "")
	case method == "POST" && suffix == "rollback":
		return m.rollbackVersion(a, now)
	case method == "GET" && suffix == "versions":
		return m.listVersions(a, q)
	case method == "GET" && suffix == "parts":
		return m.listParts(a, id)
	case method == "PATCH" && suffix == "":
		// Like the API: an externalId stays unique in the project; null clears a field.
		if other := m.externalIDHolder(text(body["externalId"]), id); other != nil {
			return nil, duplicateExternalID(other)
		}
		for key, value := range body {
			if key == "metadata" {
				a["metadata"] = cleanMetadata(value)
			} else {
				a[key] = value
			}
		}
		// Like the API, null clears the automatic tags to an empty list.
		if value, ok := body["autoTags"]; ok && value == nil {
			a["autoTags"] = []any{}
		}
		a["updatedAt"] = now
	case method == "DELETE" && suffix == "content":
		m.requestContentRemoval(a, now, "")
	case method == "GET" && suffix == "children":
		return m.page(func(child calmlens.JSON) bool { return child["parentId"] == id }, q, "children:"+id)
	case method == "GET" && suffix == "similar":
		return findSimilar(q)
	case method == "POST" && suffix == "classify-features":
		result := section(a, "classification")
		features := asJSON(body["features"])
		if a["type"] != "image" || result["status"] != "completed" || len(features) == 0 {
			return nil, fail(calmlens.CodeValidationInvalidRequest)
		}
		if section(a, "content")["status"] != "stored" {
			return nil, fail(calmlens.CodeAssetContentUnavailable)
		}
		for key, field := range map[string]string{"faceDetection": "faces", "personDetection": "people"} {
			if asJSON(features[key])["enabled"] == true && asJSON(result[key])["status"] != "evaluated" {
				result[key] = calmlens.JSON{"status": "evaluated", field: []any{}}
			}
		}
	case method == "POST" && suffix == "retry":
		classification := section(a, "classification")
		if text(classification["status"]) != string(calmlens.ClassificationStatusFailed) || section(classification, "moderation")["decision"] != nil {
			return nil, fail(calmlens.CodeAssetNotRetryable)
		}
		if text(section(a, "content")["status"]) == string(calmlens.ContentStatusRemoved) {
			return nil, fail(calmlens.CodeAssetContentUnavailable)
		}
		// Like the API: back to processing, to be moderated again, with an asset.retried event.
		m.applyOutcome(a, OutcomePending, string(calmlens.ContentRemovalReasonPolicy), nil)
		m.recordLifecycleEvent(string(calmlens.EventAssetRetried), a, mockAPIKeyActor(), "")
		if err := m.moderateStored(a, TriggerRetry); err != nil {
			return nil, err
		}
	case method == "POST" && suffix == "move":
		// Like the API, a child asset stays in its parent's folder, moving only with it.
		if a["parentId"] != nil {
			return nil, fail(calmlens.CodeAssetChildNotMovable)
		}
		folderID, sent := body["folderId"]
		if body["folder"] == nil && !sent || body["folder"] != nil && text(folderID) != "" {
			return nil, &apiError{
				code: calmlens.CodeValidationInvalidRequest, status: http.StatusBadRequest,
				message: "Send either folderId or folder", details: calmlens.JSON{"field": "folderId"},
			}
		}
		if body["folder"] != nil {
			if err = checkUploadFolder(body); err != nil {
				return nil, err
			}
			if folderID, err = m.findFolderPath(asJSON(body["folder"]), now); err != nil {
				return nil, err
			}
		} else if folder := text(folderID); folder != "" {
			if _, err = m.folder(folder); err != nil {
				return nil, err
			}
		}
		m.moveWithChildren(a, folderID, now)
	case method == "POST" && suffix == "parts":
		if err := m.uploadPart(a, id, q, raw, now); err != nil {
			return nil, err
		}
	case method == "POST" && suffix == "complete":
		if err := m.completeBundle(a, now); err != nil {
			return nil, err
		}
	default:
		return nil, errUnknownRoute
	}
	return a, nil
}

// findSimilar answers GET /assets/{id}/similar for an asset that exists. The mock keeps no search
// index or perceptual hashes, so after checking the query it finds nothing and says so with status
// "unavailable", as the API does where similarity search isn't available.
func findSimilar(q url.Values) (any, error) {
	mode := calmlens.SimilarAssetsModeSimilar
	if q.Has("mode") {
		mode = calmlens.SimilarAssetsMode(q.Get("mode"))
		if mode != calmlens.SimilarAssetsModeSimilar && mode != calmlens.SimilarAssetsModeDuplicates {
			return nil, validation("validation/invalid-value", "mode", q.Get("mode"))
		}
	}
	if _, err := intRange(q, "pageSize", 10, 1, maxSimilarAssets); err != nil {
		return nil, err
	}
	return calmlens.JSON{"mode": mode, "items": []any{}, "status": calmlens.SimilarAssetsStatusUnavailable}, nil
}

// uploadPart continues a multipart upload in the API's order: the upload must be open, parts
// arrive in order (or in any order for one started with parallelParts), then image totals and the declared total are checked.
func (m *MockServerClient) uploadPart(a calmlens.JSON, id string, q url.Values, raw []byte, now int64) error {
	// The query's numbers, read as the API's schema reads them (z.coerce.number()).
	part := 0
	if q.Has("partNumber") {
		n, err := coercedPositiveInt("partNumber", q.Get("partNumber"))
		if err != nil {
			return err
		}
		part = int(n)
	}
	if q.Has("sizeInBytes") {
		n, err := coercedPositiveInt("sizeInBytes", q.Get("sizeInBytes"))
		if err != nil {
			return err
		}
		if n != int64(len(raw)) {
			return fail(calmlens.CodeUploadPayloadInvalid)
		}
	}
	state := m.uploads[id]
	stored := m.ImageStorage.Content[id]
	progress := section(a, "upload")
	if state == nil || stored == nil || progress["status"] != "uploading" {
		return fail(calmlens.CodeUploadNotOpen)
	}
	sum, err := sentSHA256(q, "sha256")
	if err != nil {
		return err
	}
	final := q.Get("isFinal") == "true"
	if state.partSize > 0 {
		repeated, last, err := state.checkParallelPart(stored, part, int64(len(raw)), sum)
		if err != nil || repeated {
			return err
		}
		final = last
	} else if expected := int(number(progress["partsReceived"])) + 1; part != expected || part > maxUploadParts {
		failure := fail(calmlens.CodeUploadPartInvalidNumber).(*apiError)
		failure.details = calmlens.JSON{"expectedPartNumber": expected, "receivedPartNumber": part}
		return failure
	}
	if err := checkSHA256(sum, "part", raw); err != nil {
		return err
	}
	size := int64(len(raw))
	for _, value := range stored.Parts {
		size += int64(len(value))
	}
	if err := uploadSizeError(text(a["type"]), state.mime, size, true); err != nil {
		return err
	}
	if err := totalSizeError(state.totalSize, size, final); err != nil {
		return err
	}
	if state.partSize == 0 {
		if err := partSizeError(len(raw), final); err != nil {
			return err
		}
	}
	stored.Parts[part] = raw
	state.checksums[part] = sum
	if final {
		if err := checkSHA256(state.totalSHA256, "file", stored.joined()); err != nil {
			// Like the API, a file that isn't the one declared is removed.
			delete(m.uploads, id)
			delete(m.ImageStorage.Content, id)
			delete(m.DatabaseStorage.Assets, id)
			return err
		}
	}
	section(a, "content")["sizeInBytes"] = size
	progress["updatedAt"] = now
	a["updatedAt"] = now
	if !final {
		progress["partsReceived"] = len(stored.Parts)
		return nil
	}
	// Like the API, a completed upload no longer counts parts.
	progress["partsReceived"], progress["expiresAt"] = nil, nil
	// Without wait, the choice saved when the upload started applies.
	queue := state.queue
	if override := q.Get("wait"); override != "" {
		queue = override == "false"
	}
	delete(m.uploads, id)
	m.applyOutcome(a, OutcomePending, string(calmlens.ContentRemovalReasonPolicy), nil)
	decision, err := m.decisionFor(a, TriggerUpload, queue, nil)
	if err != nil {
		return err
	}
	m.decide(a, decision)
	m.recordUploaded(a)
	m.recordProcessingEvents(a, decision)
	m.settleVersion(a)
	return nil
}

// listFolders lists one page of child folders, or searches names, with the ancestors of the
// listed and requested folders, like the API.
func (m *MockServerClient) listFolders(q url.Values) (any, error) {
	db := m.DatabaseStorage
	size, err := intRange(q, "pageSize", defaultPageSize, 1, maxFolderPageSize)
	if err != nil {
		return nil, err
	}
	// Like the API: a sort of one field, name (the default, ascending) or createdAt, then the ID
	// in the same direction. Names compare by code point, so case matters.
	ordering, err := sortOrder(q, []string{"name", "createdAt"}, 1, sortRule{Field: "name", Direction: sortAscending})
	if err != nil {
		return nil, err
	}
	search := strings.ToLower(strings.TrimSpace(q.Get("search")))
	folders := []calmlens.JSON{}
	for _, f := range db.Folders {
		if f["projectId"] == m.options.ProjectID && text(f["parentId"]) == q.Get("parentId") && strings.Contains(strings.ToLower(text(f["name"])), search) {
			folders = append(folders, f)
		}
	}
	scope, _ := json.Marshal([]any{q.Get("parentId"), search})
	result, err := keysetPage(folders, ordering, q.Get("cursor"), "folders:"+string(scope), size)
	if err != nil {
		return nil, err
	}
	page := result["items"].([]calmlens.JSON)
	ids := map[string]bool{}
	selected := []string{q.Get("parentId")}
	for _, f := range page {
		selected = append(selected, text(f["id"]))
	}
	for len(selected) > 0 {
		id := selected[len(selected)-1]
		selected = selected[:len(selected)-1]
		if id == "" || ids[id] {
			continue
		}
		ids[id] = true
		if f := db.Folders[id]; f != nil {
			selected = append(selected, text(f["parentId"]))
		}
	}
	ancestors := []calmlens.JSON{}
	for id := range ids {
		if f := db.Folders[id]; f != nil && f["projectId"] == m.options.ProjectID && !slices.ContainsFunc(page, func(item calmlens.JSON) bool { return text(item["id"]) == id }) {
			ancestors = append(ancestors, f)
		}
	}
	sort.Slice(ancestors, func(i, j int) bool { return text(ancestors[i]["id"]) < text(ancestors[j]["id"]) })
	result["ancestors"] = ancestors
	return result, nil
}

// folderName checks a folder name as the API's schema does: a string of 1 to 100 characters once
// trimmed, not "." or "..", with no slash. It returns the trimmed name.
func folderName(value any) (string, error) {
	name, isText := value.(string)
	if !isText {
		return "", validation("validation/invalid-type", "name", value)
	}
	name = strings.TrimSpace(name)
	switch {
	case name == "":
		return "", validation("validation/too-small", "name", name)
	case len(utf16.Encode([]rune(name))) > 100:
		return "", validation("validation/too-big", "name", name)
	case name == "." || name == "..":
		return "", validationVariant("validation/invalid-value", "name", "reserved", name, "")
	case strings.Contains(name, "/"):
		return "", validationVariant("validation/invalid-value", "name", "slash", name, "")
	}
	return name, nil
}

// maxFolderPathDepth is how deep a folder path given to an upload may go (MAX_FOLDER_PATH_DEPTH).
const maxFolderPathDepth = 10

// checkUploadFolder checks an upload's folder as the API's schema does: up to 10 folder names
// separated by slashes, sent instead of folderId.
func checkUploadFolder(options calmlens.JSON) error {
	if options["folder"] == nil {
		return nil
	}
	folder, isObject := options["folder"].(map[string]any)
	if !isObject {
		return validation("validation/invalid-type", "folder", options["folder"])
	}
	path, isText := folder["path"].(string)
	if !isText {
		return validation("validation/invalid-type", "folder.path", field(folder, "path"))
	}
	if create, sent := folder["createIfMissing"]; sent {
		if _, isBool := create.(bool); !isBool {
			return validation("validation/invalid-type", "folder.createIfMissing", create)
		}
	}
	names := strings.Split(path, "/")
	if len(names) > maxFolderPathDepth || slices.ContainsFunc(names, func(name string) bool {
		_, err := folderName(name)
		return err != nil
	}) {
		return validation("validation/invalid-value", "folder.path", path)
	}
	if text(options["folderId"]) != "" {
		failure := fail(calmlens.CodeValidationInvalidRequest).(*apiError)
		failure.message = "Send either folderId or folder"
		return failure
	}
	return nil
}

// findFolderPath is the ID of the folder at an upload's folder path from the root, made with those
// above it when createIfMissing says so.
func (m *MockServerClient) findFolderPath(folder calmlens.JSON, now int64) (string, error) {
	var parentID any
	for _, part := range strings.Split(text(folder["path"]), "/") {
		name := strings.TrimSpace(part)
		var found calmlens.JSON
		for _, candidate := range m.DatabaseStorage.Folders {
			if candidate["projectId"] == m.options.ProjectID && text(candidate["parentId"]) == text(parentID) && candidate["name"] == name {
				found = candidate
			}
		}
		if found == nil {
			if folder["createIfMissing"] != true {
				return "", fail(calmlens.CodeFolderNotFound)
			}
			created, err := m.createFolder(calmlens.JSON{"name": name, "parentId": parentID}, now)
			if err != nil {
				return "", err
			}
			found = asJSON(created)
		}
		parentID = text(found["id"])
	}
	return text(parentID), nil
}

// saneName checks a display name as the API's saneString schema does: a string, trimmed, of at
// least 1 and under 200 characters. It returns the trimmed name.
func saneName(path string, value any) (string, error) {
	name, isText := value.(string)
	if !isText {
		return "", validation("validation/invalid-type", path, value)
	}
	name = strings.TrimSpace(name)
	switch {
	case name == "":
		return "", validation("validation/invalid-value", path, name)
	case len(utf16.Encode([]rune(name))) >= 200:
		return "", validationVariant("validation/invalid-value", path, "too-long", name, "")
	}
	return name, nil
}

func (m *MockServerClient) createFolder(body calmlens.JSON, now int64) (any, error) {
	name, err := folderName(field(body, "name"))
	if err != nil {
		return nil, err
	}
	body["name"] = name
	if id := text(body["parentId"]); id != "" {
		if _, err := m.folder(id); err != nil {
			return nil, err
		}
	}
	if err := m.unique(body["name"], body["parentId"], nil); err != nil {
		return nil, err
	}
	folder := calmlens.JSON{"id": m.options.CreateID("fldr"), "projectId": m.options.ProjectID, "parentId": body["parentId"], "name": body["name"], "createdAt": now, "updatedAt": now}
	m.DatabaseStorage.Folders[text(folder["id"])] = folder
	return folder, nil
}

func (m *MockServerClient) folderRoute(method, id, suffix string, body calmlens.JSON, now int64) (any, error) {
	// Like the API, a rename's body is checked before the folder is looked up.
	if value, renamed := body["name"]; renamed && method == "PATCH" && suffix == "" {
		name, err := folderName(value)
		if err != nil {
			return nil, err
		}
		body["name"] = name
	}
	f, err := m.folder(id)
	if err != nil {
		return nil, err
	}
	switch {
	case method == "GET" && suffix == "":
	case method == "DELETE" && suffix == "":
		hasAssets, hasChildren := false, false
		for _, a := range m.DatabaseStorage.Assets {
			hasAssets = hasAssets || a["folderId"] == id
		}
		for _, other := range m.DatabaseStorage.Folders {
			hasChildren = hasChildren || other["parentId"] == id
		}
		if hasAssets || hasChildren {
			failure := fail(calmlens.CodeFolderNotEmpty).(*apiError)
			failure.details = calmlens.JSON{"hasAssets": hasAssets, "hasChildren": hasChildren}
			return nil, failure
		}
		delete(m.DatabaseStorage.Folders, id)
		return calmlens.JSON{}, nil
	case method == "POST" && suffix == "move":
		current := text(body["parentId"])
		seen := map[string]bool{id: true}
		for current != "" {
			if seen[current] {
				return nil, fail(calmlens.CodeFolderParentCycle)
			}
			seen[current] = true
			parent, err := m.folder(current)
			if err != nil {
				return nil, err
			}
			current = text(parent["parentId"])
		}
		if err = m.unique(f["name"], body["parentId"], id); err != nil {
			return nil, err
		}
		f["parentId"] = body["parentId"]
		f["updatedAt"] = now
	case method == "PATCH" && suffix == "":
		if name, ok := body["name"]; ok {
			if err = m.unique(name, f["parentId"], id); err != nil {
				return nil, err
			}
			f["name"] = name
		}
		f["updatedAt"] = now
	default:
		return nil, errUnknownRoute
	}
	return f, nil
}

// pageCursor is the position a page ends at, for the query (scope and sort) it belongs to.
type pageCursor struct {
	Scope  string `json:"scope"`
	Values []any  `json:"values"`
}

// page lists project assets accepted by include, applying the RSQL filter, sort and pagination
// from the query like the API. A cursor continues only the query (scope and sort) it came from.
func (m *MockServerClient) page(include func(calmlens.JSON) bool, q url.Values, scope string) (any, error) {
	// Like the API: the query schema (page size, sort) first, then the filter.
	size, err := intRange(q, "pageSize", defaultPageSize, 1, maxPageSize)
	if err != nil {
		return nil, err
	}
	ordering, err := cursorOrdering(q, sortRule{Field: "createdAt", Direction: sortDescending})
	if err != nil {
		return nil, err
	}
	var filter filterNode
	if expression := q.Get("filter"); expression != "" {
		if filter, err = parseFilter(expression); err != nil {
			return nil, fail(calmlens.CodeFilterInvalid)
		}
	}
	items := []calmlens.JSON{}
	for _, a := range m.DatabaseStorage.Assets {
		if a["projectId"] == m.options.ProjectID && include(a) && (filter == nil || filter.match(a)) {
			items = append(items, a)
		}
	}
	return keysetPage(items, ordering, q.Get("cursor"), scope, size)
}

// Sort directions of sortRule.
const (
	sortAscending  = "asc"
	sortDescending = "desc"
)

// sortRule is one field of a list's sort and its direction.
type sortRule struct {
	Field     string `json:"field"`
	Direction string `json:"direction"`
}

// sortPart is one field of a sort query value, as the API's sortQueryField reads it: a field
// name, descending when prefixed with "-".
var sortPart = regexp.MustCompile(`^-?[A-Za-z][A-Za-z0-9.]*$`)

// sortOrder reads a list's sort query value like the API: comma-separated fields from fields,
// each descending when prefixed with "-", none repeated and at most max, refused with
// validation/invalid-value at "sort". Without a sort, fallback applies. The id tie-breaker is
// added in the first field's direction.
func sortOrder(q url.Values, fields []string, max int, fallback sortRule) ([]sortRule, error) {
	ordering := []sortRule{}
	if q.Has("sort") {
		for _, part := range strings.Split(q.Get("sort"), ",") {
			part = strings.TrimSpace(part)
			field := strings.TrimPrefix(part, "-")
			if !sortPart.MatchString(part) || !contains(fields, field) {
				return nil, validation("validation/invalid-value", "sort", q.Get("sort"))
			}
			if slices.ContainsFunc(ordering, func(rule sortRule) bool { return rule.Field == field }) {
				return nil, validationVariant("validation/invalid-value", "sort", "duplicate", q.Get("sort"), field)
			}
			direction := sortAscending
			if strings.HasPrefix(part, "-") {
				direction = sortDescending
			}
			ordering = append(ordering, sortRule{Field: field, Direction: direction})
		}
		if len(ordering) > max {
			return nil, validationVariant("validation/invalid-value", "sort", "too-many", q.Get("sort"), "")
		}
	}
	if len(ordering) == 0 {
		ordering = append(ordering, fallback)
	}
	if !slices.ContainsFunc(ordering, func(rule sortRule) bool { return rule.Field == "id" }) {
		ordering = append(ordering, sortRule{Field: "id", Direction: ordering[0].Direction})
	}
	return ordering, nil
}

// cursorOrdering reads a cursor list's sort of at most two fields, createdAt and id, like the
// API; fallback applies without one.
func cursorOrdering(q url.Values, fallback sortRule) ([]sortRule, error) {
	return sortOrder(q, []string{"createdAt", "id"}, 2, fallback)
}

// compareValues orders two values numerically when both are numbers, otherwise as text.
func compareValues(left any, right string) int {
	if n, ok := asNumber(left); ok {
		if r, err := strconv.ParseFloat(right, 64); err == nil {
			switch {
			case n < r:
				return -1
			case n > r:
				return 1
			}
			return 0
		}
	}
	return strings.Compare(fmt.Sprint(left), right)
}

// keysetPage sorts items by the sort ordering (which ends with the id tie-breaker) and returns the page
// of up to size items after cursor, like the API's cursor lists. A cursor holds the ordering
// values of the last item it follows and continues only the query (scope and sort) it came
// from; id and name values are text, the others numbers.
func keysetPage(items []calmlens.JSON, ordering []sortRule, encoded, scope string, size int) (calmlens.JSON, error) {
	signature, _ := json.Marshal([]any{scope, ordering})
	compareItems := func(item calmlens.JSON, values []any) int {
		for i, order := range ordering {
			result := compareValues(lookup(item, order.Field), fmt.Sprint(values[i]))
			if result != 0 {
				if order.Direction == sortDescending {
					return -result
				}
				return result
			}
		}
		return 0
	}
	sort.SliceStable(items, func(i, j int) bool {
		values := make([]any, len(ordering))
		for k, order := range ordering {
			values[k] = lookup(items[j], order.Field)
		}
		return compareItems(items[i], values) < 0
	})
	if encoded != "" {
		raw, err := base64.StdEncoding.DecodeString(encoded)
		var cursor pageCursor
		if err != nil || json.Unmarshal(raw, &cursor) != nil || cursor.Scope != string(signature) || len(cursor.Values) != len(ordering) {
			return nil, fail(calmlens.CodeCursorInvalid)
		}
		for i, order := range ordering {
			if _, isText := cursor.Values[i].(string); isText != (order.Field == "id" || order.Field == "name") {
				return nil, fail(calmlens.CodeCursorInvalid)
			}
		}
		remaining := []calmlens.JSON{}
		for _, item := range items {
			if compareItems(item, cursor.Values) > 0 {
				remaining = append(remaining, item)
			}
		}
		items = remaining
	}
	end := min(size, len(items))
	var next any
	if end < len(items) {
		cursor := pageCursor{Scope: string(signature)}
		for _, order := range ordering {
			cursor.Values = append(cursor.Values, lookup(items[end-1], order.Field))
		}
		raw, _ := json.Marshal(cursor)
		next = base64.StdEncoding.EncodeToString(raw)
	}
	return calmlens.JSON{"items": items[:end], "nextCursor": next, "hasMore": end < len(items)}, nil
}

// maxSearchTokens is how many distinct query words the API searches for.
const maxSearchTokens = 8

// searchFields are the keyword fields the API searches, in the order it reports matches.
var searchFields = []string{"name", "id", "externalId", "tags", "autoTags", "altText", "type", "content.format", "content.extension", "classification.moderation.decision", "content.extractedText"}

// search runs keyword search as the API does: the trimmed, lowercased query is split on
// whitespace into at most 8 distinct words, and an asset matches when every word matches one of
// searchFields (name, tags, autoTags and altText at the start of a word, the others anywhere,
// as matchesField says); content.extractedText is the asset's retained text (searchableText).
// Results are ranked by the API's score for the whole query (exact ID, external ID or name
// first, then prefixes, then the start of a word of the name, tags or autoTags), then newest first.
// Semantic search is not simulated, so semanticStatus is "disabled".
func (m *MockServerClient) search(q url.Values) (any, error) {
	// Like the API's query schema: a trimmed query of 1 to 200 characters, 1 to 20 results.
	if !q.Has("query") {
		return nil, validation("validation/invalid-type", "query", absent)
	}
	queryText := strings.TrimSpace(q.Get("query"))
	if queryText == "" {
		return nil, validation("validation/too-small", "query", queryText)
	}
	if len([]rune(queryText)) > maxSearchQuery {
		return nil, validation("validation/too-big", "query", queryText)
	}
	limit, err := coercedIntRange(q, "pageSize", 10, 1, maxSearchPageSize)
	if err != nil {
		return nil, err
	}
	mode := "hybrid"
	if q.Has("mode") {
		mode = q.Get("mode")
		if mode != string(calmlens.SearchModeKeyword) && mode != string(calmlens.SearchModeSemantic) && mode != string(calmlens.SearchModeHybrid) {
			return nil, validation("validation/invalid-value", "mode", mode)
		}
	}
	uploaderID := q.Get("uploaderId")
	folderID := q.Get("folderId")
	accept := q.Get("accept")
	decision := ""
	if q.Has("decision") {
		decision = q.Get("decision")
		switch calmlens.ModerationStatus(decision) {
		case calmlens.ModerationStatusPending, calmlens.ModerationStatusAllowed, calmlens.ModerationStatusLimited,
			calmlens.ModerationStatusAgeRestricted, calmlens.ModerationStatusBlocked, calmlens.ModerationStatusPurged:
		default:
			return nil, validation("validation/invalid-value", "decision", decision)
		}
	}
	offset := 0
	if q.Has("cursor") {
		rawCursor := q.Get("cursor")
		if rawCursor == "" || len(rawCursor) > 2048 {
			return nil, fail(calmlens.CodeCursorInvalid)
		}
		decoded, ok := decodeAssetSearchCursor(rawCursor, queryText, mode, uploaderID, folderID, accept, decision)
		if !ok {
			return nil, fail(calmlens.CodeCursorInvalid)
		}
		offset = decoded
	}
	normalized := strings.ToLower(queryText)
	tokens := []string{}
	for _, word := range strings.Fields(normalized) {
		if len(tokens) < maxSearchTokens && !contains(tokens, word) {
			tokens = append(tokens, word)
		}
	}
	type match struct {
		asset  calmlens.JSON
		score  float64
		fields []string
	}
	matches := []match{}
	for _, a := range m.DatabaseStorage.Assets {
		if a["projectId"] != m.options.ProjectID || (uploaderID != "" && a["uploaderId"] != uploaderID) || !acceptsAsset(accept, a) {
			continue
		}
		if decision != "" {
			assetDecision := text(lookup(a, "classification.moderation.decision"))
			if assetDecision == "" {
				assetDecision = string(calmlens.ModerationStatusPending)
			}
			if assetDecision != decision {
				continue
			}
		}
		values := map[string]string{}
		for _, field := range searchFields {
			value := lookup(a, field)
			// The API searches an undecided asset's decision as "pending".
			if field == "classification.moderation.decision" && value == nil {
				value = "pending"
			}
			if field == "content.extractedText" {
				value = m.searchableText(a)
			}
			if field == "tags" || field == "autoTags" {
				tags := []string{}
				if list, ok := value.([]any); ok {
					for _, tag := range list {
						tags = append(tags, text(tag))
					}
				}
				value = strings.Join(tags, " ")
			}
			values[field] = strings.ToLower(text(value))
		}
		fields := []string{}
		for _, field := range searchFields {
			for _, token := range tokens {
				if matchesField(field, values[field], token) {
					fields = append(fields, field)
					break
				}
			}
		}
		matchesAll := true
		for _, token := range tokens {
			found := false
			for _, field := range searchFields {
				if matchesField(field, values[field], token) {
					found = true
					break
				}
			}
			matchesAll = matchesAll && found
		}
		if matchesAll {
			matches = append(matches, match{a, searchScore(values, normalized), fields})
		}
	}
	sort.SliceStable(matches, func(i, j int) bool {
		if matches[i].score != matches[j].score {
			return matches[i].score > matches[j].score
		}
		left, right := number(matches[i].asset["createdAt"]), number(matches[j].asset["createdAt"])
		if left != right {
			return left > right
		}
		return text(matches[i].asset["id"]) < text(matches[j].asset["id"])
	})
	if offset > len(matches) {
		offset = len(matches)
	}
	end := min(offset+limit, len(matches))
	items := []calmlens.JSON{}
	for _, found := range matches[offset:end] {
		items = append(items, calmlens.JSON{"asset": found.asset, "score": found.score, "matchedFields": found.fields})
	}
	hasMore := end < len(matches)
	var nextCursor any
	if hasMore {
		nextCursor = encodeAssetSearchCursor(end, queryText, mode, uploaderID, folderID, accept, decision)
	}
	return calmlens.JSON{"query": queryText, "items": items, "semanticStatus": "disabled", "nextCursor": nextCursor, "hasMore": hasMore}, nil
}

func nullableCursorString(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func encodeAssetSearchCursor(offset int, query, mode, uploaderID, folderID, accept, decision string) string {
	tuple := []any{
		offset,
		query,
		mode,
		nullableCursorString(uploaderID),
		nullableCursorString(folderID),
		nullableCursorString(accept),
	}
	if decision != "" {
		tuple = append(tuple, decision)
	}
	data, _ := json.Marshal(tuple)
	return base64.RawURLEncoding.EncodeToString(data)
}

func decodeAssetSearchCursor(token, query, mode, uploaderID, folderID, accept, decision string) (int, bool) {
	raw, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(token, "="))
	if err != nil {
		return 0, false
	}
	var tuple []any
	if err := json.Unmarshal(raw, &tuple); err != nil || (len(tuple) != 6 && len(tuple) != 7) {
		return 0, false
	}
	offsetFloat, ok := tuple[0].(float64)
	if !ok || offsetFloat < 1 || offsetFloat != math.Trunc(offsetFloat) || math.IsInf(offsetFloat, 0) {
		return 0, false
	}
	if tuple[1] != query || tuple[2] != mode {
		return 0, false
	}
	matchOptional := func(got any, want string) bool {
		if got == nil {
			return want == ""
		}
		s, isStr := got.(string)
		return isStr && s == want
	}
	var cursorDecision any
	if len(tuple) == 7 {
		cursorDecision = tuple[6]
	}
	if !matchOptional(tuple[3], uploaderID) || !matchOptional(tuple[4], folderID) || !matchOptional(tuple[5], accept) || !matchOptional(cursorDecision, decision) {
		return 0, false
	}
	return int(offsetFloat), true
}

// searchableText is the text keyword search matches as content.extractedText: a text asset's
// own words or the text found in it, while CalmLens stores its content, and empty otherwise.
func (m *MockServerClient) searchableText(a calmlens.JSON) string {
	content := section(a, "content")
	if text(content["status"]) != string(calmlens.ContentStatusStored) {
		return ""
	}
	if data, ok := m.storedBytes(a); ok && text(a["type"]) == string(calmlens.AssetTypePlaintextDocument) {
		return string(data)
	}
	if extracted := asJSON(content["extractedText"]); text(extracted["type"]) == "string" {
		return text(extracted["content"])
	}
	return ""
}

// searchScore is the API's keyword score of lowercased field values for the whole lowercased query.
func searchScore(values map[string]string, query string) float64 {
	id, externalID, name := values["id"], values["externalId"], values["name"]
	switch {
	case id == query:
		return 1000
	case externalID == query:
		return 950
	case name == query:
		return 900
	case strings.HasPrefix(id, query):
		return 800
	case strings.HasPrefix(externalID, query):
		return 750
	case strings.HasPrefix(name, query):
		return 700
	case startsWord(name, query):
		return 600
	case startsWord(values["tags"], query):
		return 500
	case startsWord(values["autoTags"], query):
		return 450
	}
	return 100
}

// wordSearchFields are the fields a search token matches only at the start of a word, like the
// API's (AssetSearch.ts).
var wordSearchFields = []string{"name", "tags", "autoTags", "altText"}

// startsWord reports whether token starts a word of value: at its start, or right after a space,
// -, _, ., / or ".
func startsWord(value, token string) bool {
	for offset := 0; offset <= len(value); {
		index := strings.Index(value[offset:], token)
		if index < 0 {
			return false
		}
		index += offset
		if index == 0 || strings.ContainsRune(` -_./"`, rune(value[index-1])) {
			return true
		}
		offset = index + 1
	}
	return false
}

// matchesField reports whether token matches a search field's lowercased value: at the start of
// a word of the wordSearchFields, anywhere in the others.
func matchesField(field, value, token string) bool {
	if contains(wordSearchFields, field) {
		return startsWord(value, token)
	}
	return strings.Contains(value, token)
}

func contains(values []string, value string) bool {
	for _, v := range values {
		if v == value {
			return true
		}
	}
	return false
}

// mockEmbedHTML is the page the mock serves at /embed, standing in for the CDN's embed page.
const mockEmbedHTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Embed</title></head><body></body></html>`

// serve answers a CDN request like the CDN (/assets/:projectId/:asset/:resource): original is
// the upload; rendered the image, PDF, video or audio file content.rendered describes; preview
// the still content.preview describes; and placeholder its ThumbHash as a PNG. The mock converts
// nothing: an upload stands in for its rendered file, an image for its own preview, and the
// placeholder PNG for a screenshot, page or waveform. Errors are JSON bodies with 400, 403 or 404;
// a private asset fetched without a grant or download permission is always 404 asset/not-found,
// including its placeholder and /info.
func (m *MockServerClient) serve(req *http.Request, parts, escaped []string, header http.Header) (int, []byte, string) {
	errorBody := func(status int, code calmlens.ErrorCode, message string, details ...calmlens.JSON) (int, []byte, string) {
		body := calmlens.JSON{"code": code, "message": message}
		if len(details) > 0 {
			body["details"] = details[0]
		}
		data, _ := json.Marshal(body)
		return status, data, "application/json"
	}
	noRenderedVersion := func() (int, []byte, string) {
		return errorBody(http.StatusNotFound, calmlens.CodeAssetNoRenderedVersion, "This asset has no such resource")
	}
	invalidTransform := func() (int, []byte, string) {
		return errorBody(http.StatusBadRequest, calmlens.CodeTransformInvalid, "Invalid transform selector")
	}
	resource := ""
	if len(parts) >= 4 {
		resource = parts[3]
	}
	var selectorPath []string
	if len(escaped) > 4 {
		selectorPath = escaped[4:]
	}
	// Like the CDN (serveAssetResource.ts), the selector after the resource (as sent, still
	// percent-encoded) is read; the original, the captions and the embed page take none. Beneath
	// /hls/ are the stream's playlists and segments, not a selector. The captions are served at
	// captions.vtt.
	if resource == "captions.vtt" {
		resource = string(calmlens.ResourceCaptions)
	}
	selectorText := strings.Join(selectorPath, "/")
	if resource == string(calmlens.ResourceHLS) {
		selectorText = ""
	}
	lens, transform, ok := contract.ParseTransformSelector(selectorText)
	hasSelector := lens != "" || transform != nil
	if !ok || (resource == string(calmlens.ResourceOriginal) || resource == string(calmlens.ResourceCaptions) || resource == string(calmlens.ResourceEmbed) || resource == string(calmlens.ResourceInfo)) && hasSelector {
		return invalidTransform()
	}
	if len(parts) < 4 || parts[0] != "assets" || parts[1] != m.options.ProjectID {
		return errorBody(http.StatusNotFound, calmlens.CodeAssetNotFound, "Asset not found")
	}
	// Like the CDN (CdnUtils.ts), the asset is "ext:" and its URL-encoded external ID, a grant
	// ("sig_…") or its ID.
	find := func(match func(calmlens.JSON) bool) calmlens.JSON {
		for _, a := range m.DatabaseStorage.Assets {
			if a["projectId"] == m.options.ProjectID && match(a) {
				return a
			}
		}
		return nil
	}
	var grant *assetgrant.Claims
	var asset calmlens.JSON
	switch raw := escaped[2]; {
	case strings.HasPrefix(raw, assetgrant.TokenPrefix):
		// Like the CDN, a key-signed grant that would outlive the longest a signed URL may last
		// (with a minute for clock skew) is refused before its signature is checked: the URL
		// carries its expiry.
		if expiresAt, ok := grantExpiry(raw); ok && expiresAt > m.options.Now()+(calmlens.MaxSignedURLExpiresIn+60)*1000 {
			return errorBody(http.StatusForbidden, calmlens.CodeSignedURLInvalid, fmt.Sprintf("The signed URL lasts longer than %d seconds (24 hours), the longest a signed URL may last. Sign it with a shorter expiresIn.", calmlens.MaxSignedURLExpiresIn), calmlens.JSON{"maxExpiresInSeconds": calmlens.MaxSignedURLExpiresIn})
		}
		// Like the CDN, a grant names the key that signed it; the mock knows only its own key.
		decoded, ok := assetgrant.Verify(raw, m.options.ProjectID, m.options.APIKey)
		if !ok {
			return errorBody(http.StatusForbidden, calmlens.CodeSignedURLInvalid, "The signed asset URL's grant is invalid")
		}
		if decoded.ExpiresAt <= m.options.Now() {
			return errorBody(http.StatusForbidden, calmlens.CodeSignedURLExpired, "The signed URL has expired")
		}
		grant = &decoded
		asset = find(func(a calmlens.JSON) bool {
			if decoded.ExternalID != "" {
				// Lookups by external ID skip the trash, as the API's do.
				return a["externalId"] == decoded.ExternalID && a["trashedAt"] == nil
			}
			return a["id"] == decoded.AssetID
		})
	case strings.HasPrefix(raw, externalIDPrefix):
		if external, err := url.PathUnescape(strings.TrimPrefix(raw, externalIDPrefix)); err == nil && external != "" {
			asset = find(func(a calmlens.JSON) bool { return a["externalId"] == external && a["trashedAt"] == nil })
		}
	default:
		asset = find(func(a calmlens.JSON) bool { return a["id"] == parts[2] })
	}
	// Like the CDN, a trashed asset isn't delivered, as if it were deleted, until it is restored.
	if asset == nil || asset["trashedAt"] != nil {
		return errorBody(http.StatusNotFound, calmlens.CodeAssetNotFound, "Asset not found")
	}
	// Like the CDN, a grant is honoured only while the key that signed it may share the asset. The
	// mock's default key carries no grants and stands for full access, as everywhere else in the mock.
	if grant != nil && len(m.grants) > 0 && !m.keyAllows(text(asset["folderId"]), m.options.APIKey, "assets:share") {
		return errorBody(http.StatusForbidden, calmlens.CodeSignedURLSignerCannotShare, "The API key that signed this URL can't share the asset")
	}
	// Like the CDN (isGrantScopeCovering): the original only with an original grant, a transform
	// grant only with matching normalized transform options on that resource, and under a lens's
	// grant only that lens's rendered and preview images, without overlays of the URL's own.
	if grant != nil && !grantCovers(grant.Scope, resource, lens, strings.Join(selectorPath, "/"), transform) {
		return errorBody(http.StatusForbidden, calmlens.CodeSignedURLNotGranted, "This signed asset URL doesn't grant this resource")
	}
	notAvailable := func() (int, []byte, string) {
		return errorBody(http.StatusForbidden, "asset/not-available", "Asset is not available")
	}
	// A grant authorises a private asset without the API key.
	canDownload := func() bool {
		return grant != nil || m.canDownload(text(asset["folderId"]), req.Header.Get("X-Api-Key"))
	}
	// Like the CDN (isAssetContentNotKept), removed content answers everyone as an unknown asset
	// does, before any access check and on every resource but /info, which reports it unavailable.
	if resource != string(calmlens.ResourceInfo) && text(section(asset, "content")["status"]) == string(calmlens.ContentStatusRemoved) {
		return errorBody(http.StatusNotFound, calmlens.CodeAssetNotFound, "Asset not found")
	}
	// Like the CDN, a private asset answers anyone without a grant or the project's API key as an
	// unknown asset does, whatever its state. Its placeholder requires download access.
	if text(asset["visibility"]) != string(calmlens.VisibilityPublic) && req.Header.Get("X-Api-Key") != m.options.APIKey && !canDownload() &&
		resource != string(calmlens.ResourceInfo) {
		return errorBody(http.StatusNotFound, calmlens.CodeAssetNotFound, "Asset not found")
	}
	if resource == string(calmlens.ResourceInfo) {
		return m.serveInfo(req, asset, canDownload(), header)
	}
	moderation := text(section(section(asset, "classification"), "moderation")["decision"])
	tag := "asset-" + text(asset["id"])
	content := section(asset, "content")
	rendered, preview := asJSON(content["rendered"]), asJSON(content["preview"])
	// Like the CDN, a safety hold refuses every resource.
	if content["safetyHold"] != nil {
		return notAvailable()
	}
	if resource == string(calmlens.ResourcePlaceholder) {
		if text(asset["visibility"]) != string(calmlens.VisibilityPublic) && !canDownload() {
			return errorBody(http.StatusNotFound, calmlens.CodeAssetNotFound, "Asset not found")
		}
		// Like the CDN, a public asset's placeholder stands in for it whatever its decision, a block
		// included; a private one needs access. It disappears with the content.
		thumbhash := text(preview["thumbhash"])
		if thumbhash == "" || moderation == string(calmlens.ModerationStatusPurged) {
			return notAvailable()
		}
		png, err := placeholderPNG(thumbhash)
		if err != nil {
			return notAvailable()
		}
		header.Set("Cache-Control", "public, no-cache")
		if text(asset["visibility"]) != string(calmlens.VisibilityPublic) {
			header.Set("Cache-Control", "private, no-store")
		}
		header.Set("Cache-Tag", tag)
		header.Set("ETag", strconv.Quote(thumbhash))
		return http.StatusOK, png, "image/png"
	}
	// Like the CDN, delivery checks come first and refuse everyone: content still uploading,
	// blocked or purged, failed processing, still being moderated while blockUnmoderatedAssets is
	// on, and an original with no bytes.
	stored := m.ImageStorage.Content[text(asset["id"])]
	if resource == string(calmlens.ResourceOriginal) && stored == nil || section(asset, "upload")["status"] == "uploading" ||
		moderation == string(calmlens.ModerationStatusBlocked) || moderation == string(calmlens.ModerationStatusPurged) ||
		text(section(asset, "classification")["status"]) == string(calmlens.ClassificationStatusFailed) || m.withheldUnmoderated(asset) || requirementNotMet(asset) {
		return notAvailable()
	}
	// Then the decision's regional outcomes for the viewer's region claim: a block refuses
	// everyone there, and an age restriction applies as the asset's own would.
	claims, valid := readViewerClaims(req.URL.Query())
	if !valid {
		return errorBody(http.StatusBadRequest, calmlens.CodeViewerClaimsInvalid, "Supply a viewerClaims object with an optional region and boolean ageConfirmed.")
	}
	moderation, regionRequired := m.regionalModeration(asset, moderation, claims)
	if regionRequired {
		return errorBody(http.StatusForbidden, "viewer/region-required", "A region claim is required")
	}
	if moderation == string(calmlens.ModerationStatusBlocked) || moderation == string(calmlens.ModerationStatusPurged) {
		return notAvailable()
	}
	// Then access: an age-restricted asset needs viewerClaims.ageConfirmed=true whatever the key,
	// and a private asset needs the download permission for its folder.
	if moderation == string(calmlens.ModerationStatusAgeRestricted) && claims["ageConfirmed"] != true {
		return errorBody(403, "viewer/age-confirmation-required", "Age confirmation required")
	}
	restricted := text(asset["visibility"]) != string(calmlens.VisibilityPublic)
	if restricted && !canDownload() {
		return errorBody(http.StatusForbidden, calmlens.CodeAuthPermissionDenied, "This API key needs assets:download permission for this asset's folder.")
	}
	// The embed page shows any asset that may be delivered, as its viewer for the asset's type or
	// a notice that the type has none.
	if resource == string(calmlens.ResourceEmbed) {
		header.Set("Cache-Control", "private, no-store")
		header.Set("Cache-Tag", tag)
		header.Set("X-Content-Type-Options", "nosniff")
		return http.StatusOK, []byte(mockEmbedHTML), "text/html; charset=utf-8"
	}
	// Then whether the asset has the resource (the mock prepares no HLS stream and makes no
	// captions), and whether it is a still image that takes a lens or transform: the preview always
	// is, the rendered file only when it is an image.
	renderedPlaintext := text(asset["type"]) == string(calmlens.AssetTypePlaintextDocument) && stored != nil
	if resource == string(calmlens.ResourceRendered) && content["rendered"] == nil && !renderedPlaintext || resource == string(calmlens.ResourcePreview) && content["preview"] == nil ||
		!contains([]string{string(calmlens.ResourceOriginal), string(calmlens.ResourceRendered), string(calmlens.ResourcePreview)}, resource) {
		return noRenderedVersion()
	}
	renderedImage := text(rendered["kind"]) == string(calmlens.AssetRenderedKindImage)
	still := resource == string(calmlens.ResourcePreview) || resource == string(calmlens.ResourceRendered) && renderedImage
	if !still && hasSelector {
		return invalidTransform()
	}
	// Then the options, checked against the transform schema once the asset may be served.
	if transform != nil {
		// Then, as the CDN's validateTransformOptions, the colours and overlay text it can't draw.
		unknownKeys, invalidKeys := contract.CheckTransformOptions(transform)
		if keys := append(append(unknownKeys, invalidKeys...), refusedTransformValues(transform)...); len(keys) > 0 {
			return errorBody(http.StatusBadRequest, calmlens.CodeTransformOptionsInvalid, "Invalid transform options: "+strings.Join(keys, ", "))
		}
	}
	// The bytes: the upload, which stands in for its own rendered file and an image's preview,
	// or the placeholder PNG for a still the mock doesn't make.
	servesUpload := resource == string(calmlens.ResourceOriginal) || resource == string(calmlens.ResourceRendered) && !renderedImage ||
		text(asset["type"]) == string(calmlens.AssetTypeImage)
	var data []byte
	var contentType string
	if servesUpload {
		if stored == nil {
			return notAvailable()
		}
		indices := []int{}
		for index := range stored.Parts {
			indices = append(indices, index)
		}
		sort.Ints(indices)
		for _, index := range indices {
			data = append(data, stored.Parts[index]...)
		}
		contentType = stored.Type
		if resource == string(calmlens.ResourceRendered) {
			if renderedPlaintext {
				mime := normalizedMimeType(stored.Type)
				if mime == "" {
					mime = "text/plain"
				}
				contentType = mime + "; charset=utf-8"
			} else {
				contentType = text(rendered["format"])
			}
		}
		if contentType == "" {
			contentType = defaultContentType
		}
	} else {
		thumbhash := text(preview["thumbhash"])
		if thumbhash == "" {
			thumbhash = mockThumbHash
		}
		png, err := placeholderPNG(thumbhash)
		if err != nil {
			return notAvailable()
		}
		data, contentType = png, "image/png"
	}
	access := "public"
	if restricted {
		access = "private"
	}
	maxAge := int64(86400)
	if grant != nil {
		maxAge = max(0, min(maxAge, (grant.ExpiresAt-m.options.Now())/1000))
	}
	switch {
	case req.URL.Query().Has("viewerClaims"):
		header.Set("Cache-Control", "private, no-store")
	case restricted && grant == nil:
		header.Set("Cache-Control", "private, no-cache")
	default:
		header.Set("Cache-Control", fmt.Sprintf("%s, max-age=%d, must-revalidate", access, maxAge))
	}
	if still || resource == string(calmlens.ResourceOriginal) && text(asset["type"]) == string(calmlens.AssetTypeImage) {
		header.Set("ETag", strconv.Quote(text(asset["id"])))
	}
	header.Set("Cache-Tag", tag)
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("Content-Security-Policy", cdnProtectionPolicy)
	if activeContentType(contentType) {
		header.Set("Content-Disposition", "attachment")
	}
	return http.StatusOK, data, contentType
}

// serveInfo answers /info like the CDN (AssetInfo.ts): the allowlisted fields and whether the
// viewer the claims describe can see the content, decided as the other resources decide it. A
// private asset's info needs a grant or an API key with assets:download.
func (m *MockServerClient) serveInfo(req *http.Request, asset calmlens.JSON, authorised bool, header http.Header) (int, []byte, string) {
	errorBody := func(status int, code calmlens.ErrorCode, message string) (int, []byte, string) {
		data, _ := json.Marshal(calmlens.JSON{"code": code, "message": message})
		return status, data, "application/json"
	}
	private := text(asset["visibility"]) != string(calmlens.VisibilityPublic)
	if private && !authorised {
		return errorBody(http.StatusNotFound, "asset/not-found", "Asset not found")
	}
	claims, valid := readViewerClaims(req.URL.Query())
	if !valid {
		return errorBody(http.StatusBadRequest, calmlens.CodeViewerClaimsInvalid, "Supply a viewerClaims object with an optional region and boolean ageConfirmed.")
	}
	content := section(asset, "content")
	classification := section(asset, "classification")
	moderation := text(section(classification, "moderation")["decision"])
	restricted := private || moderation == string(calmlens.ModerationStatusBlocked) || moderation == string(calmlens.ModerationStatusPurged)
	if restricted && !authorised {
		return errorBody(http.StatusForbidden, "asset/not-available", "Asset is not available")
	}
	availability := string(calmlens.AssetAvailabilityAvailable)
	regional, regionRequired := m.regionalModeration(asset, moderation, claims)
	switch {
	case content["safetyHold"] != nil, section(asset, "upload")["status"] == "uploading",
		moderation == string(calmlens.ModerationStatusBlocked), moderation == string(calmlens.ModerationStatusPurged),
		text(classification["status"]) == string(calmlens.ClassificationStatusFailed), text(content["status"]) == string(calmlens.ContentStatusRemoved),
		m.withheldUnmoderated(asset), requirementNotMet(asset), regionRequired,
		regional == string(calmlens.ModerationStatusBlocked), regional == string(calmlens.ModerationStatusPurged):
		availability = string(calmlens.AssetAvailabilityUnavailable)
	case regional == string(calmlens.ModerationStatusAgeRestricted) && claims["ageConfirmed"] != true:
		availability = string(calmlens.AssetAvailabilityAgeRestricted)
	}
	// One whose moderation failed waits for nothing.
	moderationPending := availability == string(calmlens.AssetAvailabilityUnavailable) &&
		section(asset, "upload")["status"] != "uploading" && content["safetyHold"] == nil && m.withheldUnmoderated(asset)
	info := calmlens.JSON{
		"id": asset["id"], "projectId": asset["projectId"], "type": asset["type"], "externalUrl": asset["externalUrl"],
		"content": calmlens.JSON{
			"format": content["format"], "width": content["width"], "height": content["height"],
			"durationSeconds": content["durationSeconds"], "pageCount": content["pageCount"],
			"rendered": content["rendered"], "preview": content["preview"], "hls": content["hls"],
			"captions": content["captions"],
		},
		"availability": availability, "moderationPending": moderationPending,
	}
	data, _ := json.Marshal(info)
	header.Set("Cache-Control", "public, no-cache")
	if restricted {
		header.Set("Cache-Control", "private, no-store")
	}
	header.Set("Cache-Tag", "asset-"+text(asset["id"]))
	return http.StatusOK, data, "application/json"
}

// withheldUnmoderated reports an asset still being moderated (queued or processing) while the
// project's blockUnmoderatedAssets is on, which the CDN withholds like AssetAvailability.ts.
func (m *MockServerClient) withheldUnmoderated(asset calmlens.JSON) bool {
	status := text(section(asset, "classification")["status"])
	return asJSON(m.projectSettings()["settings"])["blockUnmoderatedAssets"] == true &&
		(status == string(calmlens.ClassificationStatusQueued) || status == string(calmlens.ClassificationStatusProcessing))
}

// regionalRank orders moderation statuses from least to most strict.
var regionalRank = map[string]int{
	OutcomeAllowed: 0, OutcomeLimited: 1, OutcomeAgeRestricted: 2, OutcomeBlocked: 3, OutcomePurged: 4,
}

// regionalModeration is the asset's moderation status for the viewer the claims describe, like the
// CDN: the strictest regional outcome stricter than moderation for the claimed region, or else
// moderation. regionRequired reports an asset with such an outcome somewhere and no region claim.
func (m *MockServerClient) regionalModeration(asset calmlens.JSON, moderation string, claims map[string]any) (status string, regionRequired bool) {
	region := text(claims["region"])
	regions, _ := section(section(asset, "classification"), "moderation")["regions"].([]any)
	status = moderation
	stricter := false
	for _, value := range regions {
		entry := asJSON(value)
		jurisdiction, entryStatus := text(entry["region"]), text(entry["status"])
		if regionalRank[entryStatus] <= regionalRank[moderation] {
			continue
		}
		stricter = true
		if region != "" && jurisdiction == region && regionalRank[entryStatus] > regionalRank[status] {
			status = entryStatus
		}
	}
	return status, stricter && region == ""
}

// activeContentType reports content a browser could run as a document, which the CDN serves as
// a download.
func activeContentType(contentType string) bool {
	normalized := strings.TrimSpace(strings.ToLower(strings.Split(contentType, ";")[0]))
	switch normalized {
	case "image/svg+xml", "application/xhtml+xml", "text/html", "application/xml", "text/xml":
		return true
	}
	return strings.HasSuffix(normalized, "+xml")
}

// canDownload reports whether the API key may download content in folder.
func (m *MockServerClient) canDownload(folder, apiKey string) bool {
	return m.keyAllows(folder, apiKey, "assets:download")
}

// keyAllows reports whether the API key has action on folder: the mock's own key has the grants
// SetAPIKeyGrants (or CreateMockAPIKey) gave it.
func (m *MockServerClient) keyAllows(folder, apiKey, action string) bool {
	grants := m.grants
	if apiKey != m.options.APIKey {
		grants = keyGrants(apiKey)
	}
	for _, grant := range grants {
		if !contains(grant.Actions, action) {
			continue
		}
		if grant.FolderID == nil {
			return true
		}
		current := folder
		seen := map[string]bool{}
		for current != "" && !seen[current] {
			if current == *grant.FolderID {
				return true
			}
			if !grant.IncludeSubfolders {
				break
			}
			seen[current] = true
			f, err := m.folder(current)
			if err != nil {
				break
			}
			current = text(f["parentId"])
		}
	}
	return false
}

// ---- Authors --------------------------------------------------------------------------------
// Like the API (AuthorModel.ts): an upload naming an authorId creates or touches its author, and
// the author's strikes are their uploads whose current decision blocks or purges them. The mock
// counts strikes when it reads an author, from the uploads since the author's record began, so a
// deleted author's earlier uploads don't count again; lastStrikeAt is the latest such upload's
// updatedAt. The mock has no author rule, and a watched author's uploads aren't held.

// authorStatuses are the statuses an author can have (Author.ts, AUTHOR_STATUSES).
var authorStatuses = []string{
	string(calmlens.AuthorStatusActive), string(calmlens.AuthorStatusWatched),
	string(calmlens.AuthorStatusSuspended), string(calmlens.AuthorStatusBanned),
}

// authorUpdateKeys are the fields an author update takes (AUTHOR_UPDATE_BODY_SCHEMA, a strict
// schema).
var authorUpdateKeys = []string{"status", "statusUntil", "reason", "revision"}

// authorReasonMaxLength is the longest reason an author update takes
// (AUTHOR_STATUS_REASON_MAX_LENGTH), in UTF-16 code units as the API counts them.
const authorReasonMaxLength = 500

// generatedAuthorID matches generated email-code and guest author IDs (AuthorApi.ts).
var generatedAuthorID = regexp.MustCompile(`^athr_[A-Za-z0-9]+$`)

// authorKey is an author's DatabaseStorage.Authors key in the mock's project.
func (m *MockServerClient) authorKey(authorID string) string {
	return m.options.ProjectID + "/" + authorID
}

// touchAuthor records that an upload named authorID at seenAt: a new author record, or a later
// lastSeenAt.
func (m *MockServerClient) touchAuthor(authorID string, seenAt int64) {
	if author := m.DatabaseStorage.Authors[m.authorKey(authorID)]; author != nil {
		author["lastSeenAt"] = max(int64(number(author["lastSeenAt"])), seenAt)
		return
	}
	m.DatabaseStorage.Authors[m.authorKey(authorID)] = calmlens.JSON{
		"id": authorID, "projectId": m.options.ProjectID, "authorId": authorID,
		"status": string(calmlens.AuthorStatusActive), "statusUntil": nil, "statusReason": nil,
		"statusActor": nil, "statusChangedAt": nil, "createdAt": seenAt, "lastSeenAt": seenAt,
		"revision": int64(1),
	}
}

func (m *MockServerClient) findAuthor(authorID string) (calmlens.JSON, error) {
	author := m.DatabaseStorage.Authors[m.authorKey(authorID)]
	if author == nil {
		return nil, fail(calmlens.CodeAuthorNotFound)
	}
	return author, nil
}

// authorStrikes counts the strikes of every author of the project from its uploads, as the API
// keeps them: by author key, the count and the latest strike's time.
func (m *MockServerClient) authorStrikes() map[string][2]int64 {
	strikes := map[string][2]int64{}
	for _, a := range m.DatabaseStorage.Assets {
		authorID := text(a["authorId"])
		if authorID == "" || a["projectId"] != m.options.ProjectID || a["parentId"] != nil {
			continue
		}
		author := m.DatabaseStorage.Authors[m.authorKey(authorID)]
		decision := text(asJSON(section(a, "classification")["moderation"])["decision"])
		if author == nil || number(a["createdAt"]) < number(author["createdAt"]) || (decision != string(calmlens.ModerationDecisionBlocked) && decision != string(calmlens.ModerationDecisionPurged)) {
			continue
		}
		// A reviewer's reason alone, except a fake, is about the content rather than the author.
		review := asJSON(asJSON(section(a, "classification")["moderation"])["review"])
		if reason := text(review["reason"]); reason != "" && reason != string(calmlens.DecisionReasonFake) {
			if categories, _ := review["categories"].([]any); len(categories) == 0 {
				continue
			}
		}
		at := int64(number(a["createdAt"]))
		if updated, ok := asNumber(a["updatedAt"]); ok {
			at = int64(updated)
		}
		count := strikes[m.authorKey(authorID)]
		strikes[m.authorKey(authorID)] = [2]int64{count[0] + 1, max(count[1], at)}
	}
	return strikes
}

// toAuthor is the author as the API returns it, with strikes from authorStrikes: a status whose
// statusUntil has passed has ended.
func (m *MockServerClient) toAuthor(author calmlens.JSON, strikes map[string][2]int64) calmlens.JSON {
	counted := strikes[m.authorKey(text(author["authorId"]))]
	var lastStrikeAt any
	if counted[0] > 0 {
		lastStrikeAt = counted[1]
	}
	view := calmlens.JSON{
		"authorId": author["authorId"], "status": author["status"], "statusUntil": author["statusUntil"],
		"statusReason": author["statusReason"], "statusActor": author["statusActor"],
		"statusChangedAt": author["statusChangedAt"], "strikes": counted[0], "lastStrikeAt": lastStrikeAt,
		"firstSeenAt": author["createdAt"], "lastSeenAt": author["lastSeenAt"], "revision": author["revision"],
		"profile": m.authorProfile(text(author["authorId"])),
	}
	if until, ok := asNumber(author["statusUntil"]); ok && until <= float64(m.options.Now()) {
		view["status"] = string(calmlens.AuthorStatusActive)
		view["statusUntil"], view["statusReason"], view["statusActor"] = nil, nil, nil
		view["statusChangedAt"] = author["statusUntil"]
	}
	return view
}

func (m *MockServerClient) listAuthors(q url.Values) (any, error) {
	status := q.Get("status")
	if q.Has("status") && !contains(authorStatuses, status) {
		return nil, validation("validation/invalid-value", "status", status)
	}
	size, err := intRange(q, "pageSize", defaultPageSize, 1, maxPageSize)
	if err != nil {
		return nil, err
	}
	ordering, err := sortOrder(q, []string{"lastSeenAt", "createdAt", "strikes", "id"}, 2, sortRule{Field: "lastSeenAt", Direction: sortDescending})
	if err != nil {
		return nil, err
	}
	email := strings.ToLower(strings.TrimSpace(q.Get("email")))
	if q.Has("email") && !emailAddress.MatchString(email) {
		return nil, validation("validation/invalid-format", "email", email)
	}
	if utf16Length(email) > 320 {
		return nil, validation("validation/too-big", "email", email)
	}
	strikes := m.authorStrikes()
	items := []calmlens.JSON{}
	for _, author := range m.DatabaseStorage.Authors {
		if q.Has("email") && !m.authorMatchesEmail(text(author["authorId"]), email) {
			continue
		}
		if author["projectId"] == m.options.ProjectID && (!q.Has("status") || author["status"] == status) {
			// The page orders authors by their stored fields and counted strikes.
			item := maps.Clone(author)
			item["strikes"] = strikes[m.authorKey(text(author["authorId"]))][0]
			items = append(items, item)
		}
	}
	page, err := keysetPage(items, ordering, q.Get("cursor"), "authors:"+m.options.ProjectID+":"+status+":"+email, size)
	if err != nil {
		return nil, err
	}
	listed := page["items"].([]calmlens.JSON)
	views := make([]calmlens.JSON, len(listed))
	for i, author := range listed {
		views[i] = m.toAuthor(author, strikes)
	}
	page["items"] = views
	return page, nil
}

// authorMatchesEmail reports whether the author has a Discussions profile with email.
func (m *MockServerClient) authorMatchesEmail(authorID, email string) bool {
	profile, ok := m.authorProfile(authorID).(calmlens.JSON)
	return ok && profile["email"] == email
}

// updateAuthorProfile answers PATCH /authors/:authorId/profile: it sets an author's replyEmails. An
// author without a profile (one only uploads name) is author/not-found.
func (m *MockServerClient) updateAuthorProfile(authorID string, body calmlens.JSON) (any, error) {
	if err := rejectUnknownKeys(body, "", []string{"replyEmails"}); err != nil {
		return nil, err
	}
	replyEmails, ok := body["replyEmails"].(bool)
	if !ok {
		return nil, validation("validation/invalid-type", "replyEmails", field(body, "replyEmails"))
	}
	author, err := m.findAuthor(authorID)
	if err != nil {
		if generatedAuthorID.MatchString(authorID) {
			return nil, err
		}
		m.touchAuthor(authorID, m.options.Now())
		author, err = m.findAuthor(authorID)
		if err != nil {
			return nil, err
		}
	}
	if author["name"] == nil {
		return nil, fail(calmlens.CodeAuthorNotFound)
	}
	author["replyEmails"] = replyEmails
	return m.toAuthor(author, m.authorStrikes()), nil
}

func (m *MockServerClient) authorRoute(method, authorID string, body calmlens.JSON, now int64) (any, error) {
	switch method {
	case "GET":
		author, err := m.findAuthor(authorID)
		if err != nil {
			return nil, err
		}
		return m.toAuthor(author, m.authorStrikes()), nil
	case "PATCH":
		return m.updateAuthor(authorID, body)
	case "DELETE":
		return m.deleteAuthor(authorID, now)
	}
	return nil, errUnknownRoute
}

// listAuthorSignals answers GET /authors/:authorId/signals. The mock detects no bots or spam, so a
// known author has no signals.
func (m *MockServerClient) listAuthorSignals(authorID string, q url.Values) (any, error) {
	if _, err := coercedIntRange(q, "pageSize", 50, 1, 100); err != nil {
		return nil, err
	}
	if _, err := m.findAuthor(authorID); err != nil {
		return nil, err
	}
	return calmlens.JSON{"items": []any{}}, nil
}

// isInteger is whether a decoded JSON value is a whole number.
func isInteger(value any) bool {
	n, ok := value.(float64)
	return ok && n == math.Trunc(n) && !math.IsInf(n, 0)
}

// updateAuthor sets an author's status like the API (AuthorApi.ts): the body is checked first,
// then a revision other than the author's is author/changed, then statusUntil must be a future
// time for suspended, may be one for watched and is refused for active and banned. A change of
// status or statusUntil records author.status-changed.
func (m *MockServerClient) updateAuthor(authorID string, body calmlens.JSON) (any, error) {
	for _, key := range slices.Sorted(maps.Keys(body)) {
		if !contains(authorUpdateKeys, key) {
			return nil, unknownField("", key)
		}
	}
	status, _ := body["status"].(string)
	if !contains(authorStatuses, status) {
		return nil, validation("validation/invalid-value", "status", field(body, "status"))
	}
	if until := body["statusUntil"]; until != nil && !isInteger(until) {
		return nil, validation("validation/invalid-type", "statusUntil", until)
	}
	var reason any
	switch value := body["reason"].(type) {
	case nil:
	case string:
		trimmed := strings.TrimSpace(value)
		if len(utf16.Encode([]rune(trimmed))) > authorReasonMaxLength {
			return nil, validation("validation/too-big", "reason", value)
		}
		if trimmed != "" {
			reason = trimmed
		}
	default:
		return nil, validation("validation/invalid-type", "reason", value)
	}
	revision, hasRevision := body["revision"]
	if hasRevision && !isInteger(revision) {
		return nil, validation("validation/invalid-type", "revision", revision)
	}
	author, err := m.findAuthor(authorID)
	if err != nil {
		if generatedAuthorID.MatchString(authorID) {
			return nil, err
		}
		m.touchAuthor(authorID, m.options.Now())
		author, err = m.findAuthor(authorID)
		if err != nil {
			return nil, err
		}
	}
	if hasRevision && number(revision) != number(author["revision"]) {
		return nil, fail(calmlens.CodeAuthorChanged)
	}
	now := m.options.Now()
	var until any
	if value, ok := body["statusUntil"].(float64); ok {
		until = int64(value)
	}
	var invalidUntil bool
	switch status {
	case string(calmlens.AuthorStatusSuspended):
		invalidUntil = until == nil || until.(int64) <= now
	case string(calmlens.AuthorStatusWatched):
		invalidUntil = until != nil && until.(int64) <= now
	default:
		invalidUntil = until != nil
	}
	if invalidUntil {
		return nil, fail(calmlens.CodeAuthorStatusUntilInvalid)
	}
	strikes := m.authorStrikes()
	previous := m.toAuthor(author, strikes)["status"]
	storedUntil, hadUntil := asNumber(author["statusUntil"])
	changed := previous != status || hadUntil != (until != nil) || (until != nil && storedUntil != float64(until.(int64)))
	actor := mockAPIKeyActor()
	author["status"], author["statusUntil"], author["statusReason"] = status, until, reason
	author["statusActor"] = calmlens.JSON{"type": actor.Type, "id": actor.ID}
	author["statusChangedAt"] = now
	rev := int64(number(author["revision"])) + 1
	author["revision"] = rev
	view := m.toAuthor(author, strikes)
	if changed {
		m.events = append(m.events, calmlens.JSON{
			"id": m.options.CreateID("evt"), "projectId": m.options.ProjectID, "actor": calmlens.JSON{"type": actor.Type, "id": actor.ID},
			"type": string(calmlens.EventAuthorStatusChanged), "severity": string(calmlens.SeverityHigh), "title": string(calmlens.EventAuthorStatusChanged),
			"description": nil,
			"resource":    calmlens.JSON{"kind": string(calmlens.EventResourceKindAuthor), "id": author["authorId"], "sequence": rev},
			"createdAt":   now,
			"facts": []any{
				calmlens.JSON{"key": string(calmlens.FactAuthorID), "value": author["authorId"]},
				calmlens.JSON{"key": string(calmlens.FactStatus), "value": status},
				calmlens.JSON{"key": string(calmlens.FactPreviousStatus), "value": previous},
				calmlens.JSON{"key": string(calmlens.FactStatusUntil), "value": until},
				calmlens.JSON{"key": string(calmlens.FactReason), "value": reason},
				calmlens.JSON{"key": string(calmlens.FactStrikes), "value": view["strikes"]},
				calmlens.JSON{"key": string(calmlens.FactRevision), "value": rev},
			},
		})
	}
	return view, nil
}

// ---- Hash lists -----------------------------------------------------------------------------
// Lists and entries live in DatabaseStorage. Uploads aren't matched against them.

var pdqHash = regexp.MustCompile(`^[0-9a-f]{64}$`)

// newestFirst sorts items by createdAt, then ID, newest first, like the API.
func newestFirst(items []calmlens.JSON) {
	sort.Slice(items, func(i, j int) bool {
		if order := cmp.Compare(number(items[i]["createdAt"]), number(items[j]["createdAt"])); order != 0 {
			return order > 0
		}
		return text(items[i]["id"]) > text(items[j]["id"])
	})
}

// listHashLists pages the project's hash lists, newest first unless sort says otherwise.
func (m *MockServerClient) listHashLists(q url.Values) (any, error) {
	size, err := intRange(q, "pageSize", defaultPageSize, 1, maxPageSize)
	if err != nil {
		return nil, err
	}
	ordering, err := cursorOrdering(q, sortRule{Field: "createdAt", Direction: sortDescending})
	if err != nil {
		return nil, err
	}
	items := []calmlens.JSON{}
	for _, list := range m.DatabaseStorage.HashLists {
		if list["projectId"] == m.options.ProjectID {
			items = append(items, list)
		}
	}
	return keysetPage(items, ordering, q.Get("cursor"), "hash-lists", size)
}

func validHashListAction(value any) bool {
	return value == string(calmlens.HashListActionFlag) || value == string(calmlens.HashListActionBlock)
}

func (m *MockServerClient) createHashList(body calmlens.JSON, now int64) (any, error) {
	name, err := saneName("name", field(body, "name"))
	if err != nil {
		return nil, err
	}
	if !validHashListAction(body["action"]) {
		return nil, validation("validation/invalid-value", "action", field(body, "action"))
	}
	var description any
	if value, ok := body["description"].(string); ok {
		description = value
	}
	list := calmlens.JSON{"id": m.options.CreateID("hl"), "projectId": m.options.ProjectID, "name": name, "description": description, "action": body["action"], "createdAt": now, "updatedAt": now}
	m.DatabaseStorage.HashLists[text(list["id"])] = list
	return list, nil
}

func (m *MockServerClient) hashListRoute(method, id, suffix string, body calmlens.JSON, q url.Values, now int64) (any, error) {
	list := m.DatabaseStorage.HashLists[id]
	if list == nil || list["projectId"] != m.options.ProjectID {
		return nil, fail(calmlens.CodeHashListNotFound)
	}
	switch {
	case method == "GET" && suffix == "":
	case method == "PATCH" && suffix == "":
		if value, ok := body["name"]; ok {
			name, err := saneName("name", value)
			if err != nil {
				return nil, err
			}
			list["name"] = name
		}
		if action, ok := body["action"]; ok && !validHashListAction(action) {
			return nil, validation("validation/invalid-value", "action", action)
		}
		if description, ok := body["description"]; ok {
			list["description"] = description
		}
		if validHashListAction(body["action"]) {
			list["action"] = body["action"]
		}
		list["updatedAt"] = now
	case method == "DELETE" && suffix == "":
		delete(m.DatabaseStorage.HashLists, id)
		for entryID, entry := range m.DatabaseStorage.HashListEntries {
			if entry["hashListId"] == id {
				delete(m.DatabaseStorage.HashListEntries, entryID)
			}
		}
		return calmlens.JSON{}, nil
	case method == "GET" && suffix == "entries":
		return m.listHashListEntries(id, q)
	case method == "POST" && suffix == "entries":
		return m.addHashListEntry(id, body, now)
	case method == "DELETE" && strings.HasPrefix(suffix, "entries/") && !strings.Contains(suffix[len("entries/"):], "/"):
		entryID := suffix[len("entries/"):]
		entry := m.DatabaseStorage.HashListEntries[entryID]
		if entry == nil || entry["hashListId"] != id || entry["projectId"] != m.options.ProjectID {
			return nil, fail(calmlens.CodeHashListEntryNotFound)
		}
		delete(m.DatabaseStorage.HashListEntries, entryID)
		return calmlens.JSON{}, nil
	default:
		return nil, errUnknownRoute
	}
	return list, nil
}

// listHashListEntries pages a list's entries, newest first unless sort says otherwise.
func (m *MockServerClient) listHashListEntries(id string, q url.Values) (any, error) {
	size, err := intRange(q, "pageSize", defaultPageSize, 1, maxPageSize)
	if err != nil {
		return nil, err
	}
	ordering, err := cursorOrdering(q, sortRule{Field: "createdAt", Direction: sortDescending})
	if err != nil {
		return nil, err
	}
	entries := []calmlens.JSON{}
	for _, entry := range m.DatabaseStorage.HashListEntries {
		if entry["hashListId"] == id {
			entries = append(entries, entry)
		}
	}
	return keysetPage(entries, ordering, q.Get("cursor"), "hash-list-entries:"+id, size)
}

// addHashListEntry adds a hash, or an image asset's perceptual hash, answering 201 for a new
// entry and 200 with the existing entry when the hash is already listed.
func (m *MockServerClient) addHashListEntry(id string, body calmlens.JSON, now int64) (any, error) {
	hash, hasHash := body["hash"].(string)
	assetID, hasAsset := body["assetId"].(string)
	if hasHash == hasAsset {
		return nil, fail(calmlens.CodeUploadPayloadInvalid)
	}
	hash = strings.ToLower(strings.TrimSpace(hash))
	var quality any
	if value, ok := body["quality"].(float64); ok {
		quality = value
	}
	var source any
	if hasAsset {
		a, err := m.asset(assetID)
		if err != nil {
			return nil, err
		}
		content := section(a, "content")
		if text(content["perceptualHash"]) == "" {
			return nil, fail(calmlens.CodeHashListAssetNotHashed)
		}
		hash, quality, source = text(content["perceptualHash"]), content["perceptualHashQuality"], assetID
	}
	if !pdqHash.MatchString(hash) {
		return nil, fail(calmlens.CodeUploadPayloadInvalid)
	}
	for _, entry := range m.DatabaseStorage.HashListEntries {
		if entry["hashListId"] == id && entry["hash"] == hash {
			return entry, nil
		}
	}
	var label any
	if value, ok := body["label"].(string); ok {
		label = value
	}
	entry := calmlens.JSON{"id": m.options.CreateID("hle"), "projectId": m.options.ProjectID, "hashListId": id, "hash": hash, "quality": quality, "label": label, "assetId": source, "createdAt": now}
	m.DatabaseStorage.HashListEntries[text(entry["id"])] = entry
	m.entryOrder[text(entry["id"])] = len(m.entryOrder) + 1
	m.status = http.StatusCreated
	return entry, nil
}

// boolOrder sorts false before true.
func boolOrder(value bool) int {
	if value {
		return 1
	}
	return 0
}

// grantExpiry is the expiry, in Unix milliseconds, a key-signed grant token carries in its payload
// (`<version>.<key ID>.<expiry seconds, base 36>.<flags>.<asset>` before its MAC), read without
// checking its signature.
func grantExpiry(token string) (int64, bool) {
	data, err := base64.RawURLEncoding.DecodeString(strings.TrimPrefix(token, assetgrant.TokenPrefix))
	const macBytes = 16 // the grant's truncated HMAC-SHA256
	if err != nil || len(data) <= macBytes {
		return 0, false
	}
	parts := strings.SplitN(string(data[:len(data)-macBytes]), ".", 5)
	if len(parts) != 5 {
		return 0, false
	}
	seconds, err := strconv.ParseInt(parts[2], 36, 64)
	return seconds * 1000, err == nil
}

// grantCovers reports whether a grant's scope serves the resource and selector asked for, as the
// CDN decides: ScopeOriginal serves everything, ScopeAll everything but the original, a transform
// grant only that resource with matching normalized transform options, and a lens's scope only that
// lens's rendered and preview images, with no overlays of the URL's own; info stays readable.
func grantCovers(scope assetgrant.Scope, resource, lens, selectorString string, options map[string]any) bool {
	switch scope {
	case assetgrant.ScopeOriginal:
		return true
	case assetgrant.ScopeAll:
		return resource != string(calmlens.ResourceOriginal)
	}
	if resource == string(calmlens.ResourceInfo) {
		return true
	}
	if hash, ok := scope.Transform(); ok {
		return resource != string(calmlens.ResourceOriginal) &&
			assetgrant.SignedTransformSelector(selectorString) != "" &&
			assetgrant.TransformHash(resource, selectorString) == hash
	}
	scoped, _ := scope.Lens()
	_, overlays := options["overlays"]
	return (resource == string(calmlens.ResourceRendered) || resource == string(calmlens.ResourcePreview)) && lens == scoped && !overlays
}
