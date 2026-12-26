package calmlens

import (
	"calmlens.com/go/calmlens/internal/assetgrant"
	"calmlens.com/go/calmlens/internal/clock"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync/atomic"
	"time"
)

// CDNService builds asset URLs, signs private assets' URLs, reads an asset URL's display info
// and fetches CDN content.
//
// Every asset has one URL, {CDNBaseURL}/assets/{projectId}/{asset}, and each resource is a path
// beneath it (ResourceRendered, ResourcePreview and so on). The asset segment is the asset ID or
// "ext:" and the URL-encoded external ID for a public asset, or a signed grant for a private one:
// use SignAssetURL if the asset is private, GetAssetURL otherwise, and add viewer claims to either.
type CDNService struct{ c *ServerClient }

// DefaultSignedURLExpiresIn is the lifetime in seconds SignAssetURL signs for when ExpiresIn is zero:
// 15 minutes.
const DefaultSignedURLExpiresIn = 15 * 60

// MaxSignedURLExpiresIn is the longest signed URL lifetime in seconds the CDN accepts: 24 hours.
// SignAssetURL signs any longer lifetime as asked, and the CDN refuses the URL.
const MaxSignedURLExpiresIn = 24 * 60 * 60

// externalIDSegmentPrefix starts the asset segment that names an asset by its external ID.
const externalIDSegmentPrefix = "ext:"

// assetURLOf is the asset URL of u, without its query: an asset URL (…/assets/{projectId}/{asset})
// as it is, and a resource URL beneath one, such as a URL signed for ResourceOriginal, cut back to
// the asset URL its resources are paths beneath.
func assetURLOf(u string) string {
	path := strings.TrimRight(strings.SplitN(u, "?", 2)[0], "/")
	parts := strings.Split(path, "/")
	assets := -1
	for i := len(parts) - 1; i >= 0; i-- {
		if parts[i] == "assets" {
			assets = i
			break
		}
	}
	if assets >= 3 && len(parts) > assets+3 {
		return strings.Join(parts[:assets+3], "/")
	}
	return path
}

// cdnResourcePaths are where each known resource is served beneath an asset URL. The adaptive
// stream is its HLS master playlist; its media playlists and segments are the other files beneath
// hls/. Any other resource is served at its own name (cdnResourcePath).
var cdnResourcePaths = map[CDNResource]string{
	ResourceOriginal:    "original",
	ResourceRendered:    "rendered",
	ResourcePreview:     "preview",
	ResourcePlaceholder: "placeholder",
	ResourceHLS:         "hls/index.m3u8",
	ResourceDASH:        "dash/manifest.mpd",
	ResourceCaptions:    "captions.vtt",
	ResourceEmbed:       "embed",
	ResourceInfo:        "info",
}

// CDNAssetURLOptions names an asset and one of its resources. Name the asset by exactly one of
// AssetID and ExternalID (the external ID it was uploaded with); ProjectID defaults to the
// client's project.
//
// Resource is one of the Resource constants, ResourceRendered when empty; any other name is sent
// as one path segment for the CDN to answer. The CDN applies a Lens, Transform or
// TransformOptions to ResourceRendered and ResourcePreview, in one pass, with transform options
// replacing the lens's same-named options. Supply Transform (options such as "format=png,width=1024") or
// TransformOptions (ImageTransformOptions, or any value that encodes as a JSON object with the
// same option names; one with no options is rejected), not both.
//
// ViewerClaims are appended as the viewerClaims query, leaving out the defaults: a Region only
// when set, AgeConfirmed only when true. The CDN requires AgeConfirmed before it serves an asset
// whose moderation status is age-restricted, even with a signed URL or an API key.
type CDNAssetURLOptions struct {
	ProjectID        string
	AssetID          string
	ExternalID       string
	Resource         CDNResource
	Lens             string
	Transform        string
	TransformOptions any
	ViewerClaims     *ViewerClaims
}

// CDNServeOptions fetches CDN content with an optional method and extra headers (such as
// Range). The resource defaults to ResourceRendered, as for GetAssetURL.
type CDNServeOptions struct {
	CDNAssetURLOptions
	Method string
	Params `json:"-"`
}

// SignAssetURLOptions signs a private asset's URL. Name the asset by exactly one of AssetID and
// ExternalID; ProjectID defaults to the client's project. ExpiresIn is the lifetime in whole
// seconds, at least 1 (0 for DefaultSignedURLExpiresIn); the CDN accepts up to MaxSignedURLExpiresIn. Resource is the
// resource the URL is signed for (ResourceRendered when empty), and it ends in it: only a URL
// signed for ResourceOriginal serves the exact upload, and any other serves every other resource
// beneath its grant. With a Lens (only with ResourceRendered, ResourcePreview, ResourceHLS or
// ResourceDASH, else CodeSDKInvalidArgument), the grant serves only that lens's rendered and
// preview files and its stream, with its overlays drawn: not the clean image, another lens or the original.
//
// Transform, TransformOptions and ViewerClaims aren't part of the grant: they are appended to the
// signed URL exactly as GetAssetURL appends them (see CDNAssetURLOptions), and can be changed later
// without signing again.
type SignAssetURLOptions struct {
	ProjectID        string
	AssetID          string
	ExternalID       string
	ExpiresIn        int
	Resource         CDNResource
	Lens             string
	Transform        string
	TransformOptions any
	ViewerClaims     *ViewerClaims
}

// SignedAssetURL is a signed resource URL beneath an asset URL and its expiry in unix
// milliseconds, the whole second the grant carries.
type SignedAssetURL struct {
	URL       string `json:"url"`
	ExpiresAt int64  `json:"expiresAt"`
}

// GetAssetInfoOptions are the viewer claims to read an asset URL's info for. Nil ViewerClaims
// keeps the claims the URL carries.
type GetAssetInfoOptions struct {
	ViewerClaims *ViewerClaims
	Params       `json:"-"`
}

// AssetAvailability is whether a viewer can see an asset's content.
type AssetAvailability string

// AssetInfo availabilities.
const (
	// AssetAvailabilityAvailable means the viewer can see the content now.
	AssetAvailabilityAvailable AssetAvailability = "available"
	// AssetAvailabilityAgeRestricted means the content needs the viewer's age confirmed
	// (ViewerClaims.AgeConfirmed).
	AssetAvailabilityAgeRestricted AssetAvailability = "age-restricted"
	// AssetAvailabilityUnavailable means the viewer can't see the content: it is held, blocked in
	// the viewer's region, not yet moderated or removed.
	AssetAvailabilityUnavailable AssetAvailability = "unavailable"
)

// AssetInfo is an asset's display info, the CDN's info resource: the public asset fields a
// viewer needs, with the same names as on Asset, and whether this viewer can see it now. It never
// holds moderation results, metadata, names, tags or extracted text.
type AssetInfo struct {
	responseJSON
	ID        string `json:"id"`
	ProjectID string `json:"projectId"`
	// Type is one of the AssetType constants.
	Type string `json:"type"`
	// ExternalURL is a website's page, which a viewer links to.
	ExternalURL *string          `json:"externalUrl"`
	Content     AssetInfoContent `json:"content"`
	// Availability is one of the AssetAvailability constants, for the request's viewer claims.
	// The CDN's resources refuse exactly what it refuses.
	Availability AssetAvailability `json:"availability"`
	// ModerationPending is whether the content is unavailable only until its moderation finishes.
	// Its blurred placeholder is served meanwhile.
	ModerationPending bool `json:"moderationPending"`
	APIResource
}

// AssetInfoContent is the part of AssetContent that AssetInfo carries.
type AssetInfoContent struct {
	responseJSON
	// Format is the MIME type of the content; it tells a spreadsheet from other documents.
	Format          *string        `json:"format"`
	Width           *int           `json:"width"`
	Height          *int           `json:"height"`
	DurationSeconds *float64       `json:"durationSeconds"`
	PageCount       *int           `json:"pageCount"`
	Rendered        *AssetRendered `json:"rendered"`
	Preview         *AssetPreview  `json:"preview"`
	HLS             *AssetHls      `json:"hls"`
	Captions        *AssetCaptions `json:"captions"`
}

// assetSegment is the asset segment of an asset URL: the path-encoded asset ID, or "ext:" and the
// URL-encoded external ID. Exactly one of them must be given.
func assetSegment(assetID, externalID string) (string, error) {
	switch {
	case assetID != "" && externalID != "", assetID == "" && externalID == "":
		return "", invalid(CodeSDKInvalidArgument, "Pass either AssetID or ExternalID")
	case assetID != "":
		return segment(assetID)
	}
	return externalIDSegmentPrefix + component(externalID), nil
}

// viewerClaimsQuery is the "?viewerClaims=" query of a URL with these claims, or "" for the
// defaults: no region and no age confirmation are left out, so default URLs stay cacheable.
func viewerClaimsQuery(claims *ViewerClaims) (string, error) {
	if claims == nil {
		return "", nil
	}
	sent := struct {
		Region       string `json:"region,omitempty"`
		AgeConfirmed bool   `json:"ageConfirmed,omitempty"`
	}{claims.Region, claims.AgeConfirmed != nil && *claims.AgeConfirmed}
	if sent.Region == "" && !sent.AgeConfirmed {
		return "", nil
	}
	data, err := json.Marshal(sent)
	if err != nil {
		return "", argumentError("Could not encode the viewer claims", err)
	}
	return "?" + url.Values{"viewerClaims": {string(data)}}.Encode(), nil
}

// assetLocation is what follows an asset URL: a resource, its selector and the viewer claims.
type assetLocation struct {
	resource         CDNResource
	lens, transform  string
	transformOptions any
	claims           *ViewerClaims
}

// orRendered is the resource, ResourceRendered when empty.
func orRendered(resource CDNResource) CDNResource {
	if resource == "" {
		return ResourceRendered
	}
	return resource
}

// cdnResourcePath is where resource is served beneath an asset URL: a known resource's path, and any
// other name as one path segment, so the CDN answers a resource this SDK doesn't know yet.
func cdnResourcePath(resource CDNResource) (string, error) {
	if path, ok := cdnResourcePaths[resource]; ok {
		return path, nil
	}
	path, err := segment(string(resource))
	if err != nil {
		return "", invalid(CodeSDKInvalidArgument, "Resource must be a resource name, not empty, \".\" or \"..\"")
	}
	return path, nil
}

// append adds the location to an asset URL, public or signed: the resource (ResourceRendered
// when empty), its selector and the viewer claims.
func (l assetLocation) append(assetURL string) (string, error) {
	path, err := cdnResourcePath(orRendered(l.resource))
	if err != nil {
		return "", err
	}
	transform, _, err := transformSelector(l.transform, l.transformOptions)
	if err != nil {
		return "", err
	}
	var selector []string
	if l.lens != "" {
		lens, err := normalizeLens(l.lens)
		if err != nil {
			return "", err
		}
		lens, err = segment(lens)
		if err != nil {
			return "", err
		}
		if l.resource == ResourceHLS || l.resource == ResourceDASH {
			// A lens's stream has files of its own, so its name comes before the playlist or manifest.
			path = strings.Replace(path, "/", "/@"+lens+"/", 1)
		} else {
			selector = append(selector, "@"+lens)
		}
	}
	endpoint := assetURL + "/" + path
	if l.transformOptions != nil {
		// Serialized options are already path-safe: unreserved characters, escapes, "=", "," and ".".
		selector = append(selector, transform)
	} else if transform != "" {
		selector = append(selector, transformPath(transform))
	}
	if len(selector) > 0 {
		endpoint += "/" + strings.Join(selector, ",")
	}
	query, err := viewerClaimsQuery(l.claims)
	if err != nil {
		return "", err
	}
	return endpoint + query, nil
}

// projectSegment is the path-encoded project, the client's when projectID is empty.
func (s *CDNService) projectSegment(projectID string) (string, error) {
	if projectID == "" {
		projectID = s.c.options.ProjectID
	}
	return segment(projectID)
}

// GetAssetURL builds an asset's CDN URL without sending a request: the URL of Resource
// (ResourceRendered when empty) beneath the asset URL, with its lens or transform and the viewer
// claims, ready to fetch. Use it for public assets; private ones need SignAssetURL. Viewer claims
// are assertions from your app; CalmLens doesn't verify them.
func (s *CDNService) GetAssetURL(options CDNAssetURLOptions) (string, error) {
	project, err := s.projectSegment(options.ProjectID)
	if err != nil {
		return "", err
	}
	asset, err := assetSegment(options.AssetID, options.ExternalID)
	if err != nil {
		return "", err
	}
	location := assetLocation{options.Resource, options.Lens, options.Transform, options.TransformOptions, options.ViewerClaims}
	return location.append(s.c.options.CDNBaseURL + "/assets/" + project + "/" + asset)
}

// SignAssetURL signs a private asset's URL on your server with the client's API key, without
// sending a request, so browsers and apps can load it without an API key until it expires. It is
// signed for Resource (ResourceRendered when empty) and ends in it; only a URL signed for
// ResourceOriginal serves the exact upload. The CDN serves it while the key is active, belongs to
// the URL's project and may share the asset (assets:share on its folder); revoking the key stops
// every URL it signed.
func (s *CDNService) SignAssetURL(options SignAssetURLOptions) (*SignedAssetURL, error) {
	return signAssetURL(s.c.options.APIKey, s.c.options.CDNBaseURL, s.c.options.ProjectID, options, s.c.now())
}

func init() {
	clock.SignAssetURL = func(apiKey, cdnBaseURL, projectID string, options any, now time.Time) (any, error) {
		return signAssetURL(apiKey, cdnBaseURL, projectID, options.(SignAssetURLOptions), now)
	}
}

// signAssetURL signs at now for the client project clientProjectID, after SignAssetURL's checks.
func signAssetURL(apiKey, cdnBaseURL, clientProjectID string, options SignAssetURLOptions, now time.Time) (*SignedAssetURL, error) {
	if options.ExpiresIn < 0 {
		return nil, invalid(CodeSDKInvalidArgument, "ExpiresIn must be a whole number of seconds, at least 1 (0 for the default)")
	}
	if _, err := assetSegment(options.AssetID, options.ExternalID); err != nil {
		return nil, err
	}
	resource := orRendered(options.Resource)
	normalizedLens := ""
	if options.Lens != "" {
		var err error
		normalizedLens, err = normalizeLens(options.Lens)
		if err != nil {
			return nil, err
		}
		if resource != ResourceRendered && resource != ResourcePreview && resource != ResourceHLS && resource != ResourceDASH {
			return nil, invalid(CodeSDKInvalidArgument, "A URL signed for a lens serves only its rendered or preview file, or its stream")
		}
	}
	location := assetLocation{options.Resource, normalizedLens, options.Transform, options.TransformOptions, options.ViewerClaims}
	resourcePath, err := location.append("")
	if err != nil {
		return nil, err
	}
	pathWithoutQuery, _, _ := strings.Cut(resourcePath, "?")
	resPath, _ := cdnResourcePath(resource)
	selector := ""
	if after, ok := strings.CutPrefix(pathWithoutQuery, "/"+resPath); ok {
		selector = strings.TrimPrefix(after, "/")
	}
	hasTransform := options.Transform != "" || options.TransformOptions != nil
	scope := assetgrant.ScopeAll
	switch {
	case normalizedLens != "":
		scope = assetgrant.LensScope(normalizedLens)
	case resource == ResourceOriginal:
		scope = assetgrant.ScopeOriginal
	case hasTransform && selector != "" && assetgrant.SignedTransformSelector(selector) != "":
		scope = assetgrant.TransformScope(assetgrant.TransformHash(string(resource), selector))
	}
	projectID := options.ProjectID
	if projectID == "" {
		projectID = clientProjectID
	}
	project, err := segment(projectID)
	if err != nil {
		return nil, err
	}
	expiresIn := options.ExpiresIn
	if expiresIn == 0 {
		expiresIn = DefaultSignedURLExpiresIn
	}
	expiresAt := assetgrant.ExpirySeconds(now.UnixMilli()+int64(expiresIn)*1000) * 1000
	token := assetgrant.Sign(assetgrant.Claims{
		ProjectID: projectID, AssetID: options.AssetID, ExternalID: options.ExternalID,
		Scope: scope, ExpiresAt: expiresAt,
	}, apiKey)
	signed, err := location.append(cdnBaseURL + "/assets/" + project + "/" + token)
	if err != nil {
		return nil, err
	}
	if options.Transform != "" || options.TransformOptions != nil {
		signed = signTransformedURL(signed, project, projectID, apiKey)
	}
	return &SignedAssetURL{URL: signed, ExpiresAt: expiresAt}, nil
}

// SignTransformURL signs a transform locally with your API key. You can change format
// and dpr (1, 2 or 3) without signing again. Sign on your server while the key is active.
func (s *CDNService) SignTransformURL(options CDNAssetURLOptions) (string, error) {
	u, err := s.GetAssetURL(options)
	if err != nil {
		return "", err
	}
	projectID := options.ProjectID
	if projectID == "" {
		projectID = s.c.options.ProjectID
	}
	project, err := segment(projectID)
	if err != nil {
		return "", err
	}
	return signTransformedURL(u, project, projectID, s.c.options.APIKey), nil
}

// signTransformedURL appends the signature of u's transform (the asset segment, resource and
// filtered selector after /assets/{project}/) to its query; a URL without a selector is
// returned as it is.
func signTransformedURL(u, project, projectID, apiKey string) string {
	path, query, _ := strings.Cut(u, "?")
	prefix := "/assets/" + project + "/"
	at := strings.Index(path, prefix)
	if at < 0 {
		return u
	}
	parts := strings.Split(path[at+len(prefix):], "/")
	if len(parts) < 3 {
		return u
	}
	signature := assetgrant.SignTransform(apiKey, projectID, parts[0], parts[1], strings.Join(parts[2:], "/"))
	param := assetgrant.TransformSignatureParam + "=" + signature
	if query == "" {
		return path + "?" + param
	}
	return path + "?" + query + "&" + param
}

// GetAssetInfo fetches the display info of an asset URL, public or signed ({url}/info): its
// type, size, rendered file, preview and stream, and whether the viewer its claims describe can
// see it. The claims are options.ViewerClaims, else those the URL carries. It sends no API key,
// as a browser would. A refusal returns *Error with the CDN's code, such as signed-url/expired or
// asset/not-available.
func (s *CDNService) GetAssetInfo(ctx context.Context, assetURL string, options GetAssetInfoOptions) (*AssetInfo, error) {
	ctx, paramsErr := withCall(ctx, "cdn.getAssetInfo", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	parsed, err := url.Parse(assetURL)
	if err != nil || !parsed.IsAbs() || parsed.Host == "" {
		return nil, invalid(CodeSDKInvalidArgument, "The URL must be an absolute asset URL")
	}
	base, rawQuery, _ := strings.Cut(strings.SplitN(assetURL, "#", 2)[0], "?")
	claims := options.ViewerClaims
	if claims == nil && rawQuery != "" {
		values, err := url.ParseQuery(rawQuery)
		if err != nil {
			return nil, argumentError("The asset URL's query is invalid", err)
		}
		if raw := values.Get("viewerClaims"); values.Has("viewerClaims") {
			claims = &ViewerClaims{}
			if err := json.Unmarshal([]byte(raw), claims); err != nil {
				return nil, argumentError("The asset URL's viewerClaims are not valid JSON", err)
			}
		}
	}
	query, err := viewerClaimsQuery(claims)
	if err != nil {
		return nil, err
	}
	remaining, bounded := s.c.remaining(ctx)
	if bounded && remaining <= 0 {
		return nil, deadlinePassed()
	}
	ctx, cancel := context.WithTimeout(ctx, attemptTimeout(s.c.timeout(ctx), remaining, bounded))
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, assetURLOf(base)+"/info"+query, nil)
	if err != nil {
		return nil, argumentError("Could not build the CDN request", err)
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", s.c.userAgent)
	req.Header.Set("X-CalmLens-Client", clientHeader)
	record := Attempt{Operation: operationOf(ctx), Method: http.MethodGet, Path: req.URL.EscapedPath(), Attempt: 1}
	started := time.Now()
	res, err := s.c.http.Do(req)
	record.Duration = time.Since(started)
	if res != nil {
		record.Status, record.RequestID = res.StatusCode, res.Header.Get("X-Request-Id")
		record.ServerTiming = parseServerTiming(strings.Join(res.Header.Values("Server-Timing"), ","))
	}
	record.ClientOverhead = clientOverhead(record.Duration, record.ServerTiming)
	if err != nil {
		record.Err = transportError(err)
		s.c.observe(ctx, record, true)
		return nil, record.Err
	}
	defer res.Body.Close()
	if isRedirect(res) {
		record.Err = redirectError(res)
		s.c.observe(ctx, record, true)
		return nil, record.Err
	}
	data, err := readLimited(res, s.c.options.MaxResponseBytes)
	if err != nil {
		record.Err = err
		s.c.observe(ctx, record, true)
		return nil, err
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		record.Err = responseError(res, data, s.c.now())
		s.c.observe(ctx, record, true)
		return nil, record.Err
	}
	var info AssetInfo
	if err = json.Unmarshal(data, &info); err != nil || info.ID == "" || info.ProjectID == "" || info.Type == "" ||
		info.Availability != AssetAvailabilityAvailable && info.Availability != AssetAvailabilityAgeRestricted && info.Availability != AssetAvailabilityUnavailable {
		record.Err = &Error{Code: CodeSDKInvalidResponse, Message: "The CDN returned no asset info", Status: res.StatusCode, RequestID: res.Header.Get("X-Request-Id"), Header: res.Header, Cause: err}
		s.c.observe(ctx, record, true)
		return nil, record.Err
	}
	s.c.observe(ctx, record, true)
	return &info, nil
}

// Serve fetches CDN content with the client's API key and returns a streaming response, including
// non-2xx statuses. The resource defaults to ResourceRendered. The body is streamed: the caller
// must close it. Options.Timeout bounds each attempt only until the response headers arrive, so
// long downloads are not cut off; pass a context with a deadline to bound the whole download. GET
// and HEAD requests are retried like API reads (429, 500, 502, 503, 504 and transport failures,
// honouring Retry-After); when retries run out, the last response is returned. A redirect is
// never followed: it fails with sdk/http-error and its status.
func (s *CDNService) Serve(ctx context.Context, options CDNServeOptions) (*CDNResponse, error) {
	ctx, paramsErr := withCall(ctx, "cdn.serve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	endpoint, err := s.GetAssetURL(options.CDNAssetURLOptions)
	if err != nil {
		return nil, err
	}
	method := options.Method
	if method == "" {
		method = "GET"
	}
	retryable := method == http.MethodGet || method == http.MethodHead
	maxRetries := s.c.maxRetries
	if params := paramsOf(ctx); params.MaxRetries != nil {
		maxRetries = *params.MaxRetries
	}
	// The path as sent, without the query, for OnAttempt and the logger.
	requestPath := endpoint
	if parsed, parseErr := url.Parse(endpoint); parseErr == nil {
		requestPath = parsed.EscapedPath()
	}
	for attempt := 0; ; attempt++ {
		canRetry := retryable && attempt < maxRetries
		if remaining, bounded := s.c.remaining(ctx); bounded && remaining <= 0 {
			return nil, deadlinePassed()
		}
		record := Attempt{Operation: operationOf(ctx), Method: method, Path: requestPath, Attempt: attempt + 1}
		started := time.Now()
		response, err := s.attempt(ctx, method, endpoint, nil)
		record.Duration, record.Err = time.Since(started), err
		if response != nil {
			record.Status, record.RequestID = response.StatusCode, response.Header.Get("X-Request-Id")
			record.ServerTiming = parseServerTiming(strings.Join(response.Header.Values("Server-Timing"), ","))
		}
		record.ClientOverhead = clientOverhead(record.Duration, record.ServerTiming)
		// retryAfter reports this attempt as retried after delay, then waits it out.
		retryAfter := func(delay time.Duration) error {
			record.Delay, record.WillRetry = delay, true
			s.c.observe(ctx, record, false)
			if waitErr := s.c.sleep(ctx, delay); waitErr != nil {
				return transportError(waitErr)
			}
			return nil
		}
		if err != nil {
			sdkErr, ok := err.(*Error)
			delay := s.c.backoff(attempt)
			if !ok || !canRetry || !sdkErr.Retryable() || ctx.Err() != nil || !s.c.inTime(ctx, delay) {
				s.c.observe(ctx, record, true)
				return nil, err
			}
			if waitErr := retryAfter(delay); waitErr != nil {
				return nil, waitErr
			}
			continue
		}
		if isRedirect(response) {
			response.Body.Close()
			record.Err = redirectError(response)
			s.c.observe(ctx, record, true)
			return nil, record.Err
		}
		if response.StatusCode >= 200 && response.StatusCode < 300 || !canRetry {
			s.c.observe(ctx, record, true)
			return &CDNResponse{Response: response}, nil
		}
		failure := &Error{Status: response.StatusCode, RetryAfter: parseRetryAfter(response.Header.Get("Retry-After"), s.c.now())}
		delay, wait := s.c.retryDelay(failure, attempt)
		if !failure.Retryable() || !wait || !s.c.inTime(ctx, delay) {
			s.c.observe(ctx, record, true)
			return &CDNResponse{Response: response}, nil
		}
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 64<<10))
		response.Body.Close()
		if waitErr := retryAfter(delay); waitErr != nil {
			return nil, waitErr
		}
	}
}

// attempt sends one CDN request. Options.Timeout ends when the response headers arrive.
func (s *CDNService) attempt(ctx context.Context, method, endpoint string, headers http.Header) (*http.Response, error) {
	ctx, cancel := context.WithCancel(ctx)
	var timedOut atomic.Bool
	remaining, bounded := s.c.remaining(ctx)
	timer := time.AfterFunc(attemptTimeout(s.c.timeout(ctx), remaining, bounded), func() {
		timedOut.Store(true)
		cancel()
	})
	req, err := http.NewRequestWithContext(ctx, method, endpoint, nil)
	if err != nil {
		timer.Stop()
		cancel()
		return nil, argumentError("Could not build the CDN request", err)
	}
	req.Header = headers.Clone()
	if req.Header == nil {
		req.Header = http.Header{}
	}
	for key, values := range paramsOf(ctx).Headers {
		if req.Header.Get(key) == "" {
			req.Header[http.CanonicalHeaderKey(key)] = append([]string(nil), values...)
		}
	}
	req.Header.Set("X-Api-Key", s.c.options.APIKey)
	req.Header.Set("User-Agent", s.c.userAgent)
	req.Header.Set("X-CalmLens-Client", clientHeader)
	response, err := s.c.http.Do(req)
	if !timer.Stop() && timedOut.Load() {
		cancel()
		if response != nil {
			response.Body.Close()
		}
		return nil, &Error{Code: CodeSDKTimeout, Message: "CDN request timed out", Cause: context.DeadlineExceeded}
	}
	if err != nil {
		cancel()
		return nil, transportError(err)
	}
	response.Body = &cancelOnClose{ReadCloser: response.Body, cancel: cancel}
	return response, nil
}

// cancelOnClose releases a CDN request's context once its body is closed.
type cancelOnClose struct {
	io.ReadCloser
	cancel context.CancelFunc
}

func (b *cancelOnClose) Close() error {
	err := b.ReadCloser.Close()
	b.cancel()
	return err
}

func normalizeLens(lens string) (string, error) {
	trimmed := strings.TrimPrefix(lens, "@")
	if trimmed == "" {
		return "", invalid(CodeSDKInvalidArgument, "A lens must be a non-empty string")
	}
	return trimmed, nil
}
