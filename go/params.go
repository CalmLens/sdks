package calmlens

import (
	"context"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// Params are the per-call options every method's options embed, such as
//
//	client.Folders.Retrieve(ctx, calmlens.FolderIDOptions{FolderID: id, Params: calmlens.Params{Timeout: 5 * time.Second}})
//
// Zero fields keep the client's settings.
type Params struct {
	// Headers are added to each request of the call. They can't replace the headers the SDK
	// sets itself (X-Api-Key, User-Agent, X-CalmLens-Client, Accept, Content-Type and Idempotency-Key).
	Headers http.Header
	// ExtraQuery holds query parameters this SDK doesn't declare, such as one added to the API
	// after it; they are added to each request's query.
	ExtraQuery url.Values
	// ExtraBody holds body fields this SDK doesn't declare. They are added to the JSON body, and
	// never replace a field the SDK sends. A request without a JSON body, such as a GET or an
	// upload of file content, refuses them.
	ExtraBody map[string]any
	// Timeout replaces Options.Timeout, or Options.UploadTimeout for binary uploads, for each
	// attempt of the call. Negative values are rejected.
	Timeout time.Duration
	// Deadline bounds the whole call from when it starts: every attempt, the waits between
	// retries (Retry-After included) and WaitForDecision's checks. Once it passes the call returns
	// sdk/timeout and makes no further attempt; a retry whose wait would reach it isn't made, and
	// the last attempt's error is returned. Each page of a list is a call of its own. A deadline
	// on ctx bounds the call the same way, and the earlier of the two applies. Negative values
	// are rejected.
	Deadline time.Duration
	// MaxRetries replaces Options.MaxRetries for the call. Use Ptr(0) to disable retries;
	// negative values are rejected.
	MaxRetries *int
	// IdempotencyKey is sent as the Idempotency-Key header, which makes a POST, PUT, PATCH or
	// DELETE safe to retry; the API runs a repeated key once. Uploads generate one when it is
	// empty, and calling again with the same key resumes a split upload.
	IdempotencyKey string
}

type paramsKey struct{}

// withParams carries a call's Params to the requests it sends.
func withParams(ctx context.Context, params Params) (context.Context, error) {
	if params.Timeout < 0 || params.Deadline < 0 || params.MaxRetries != nil && *params.MaxRetries < 0 {
		return ctx, invalid(CodeSDKInvalidArgument, "Params.Timeout, Params.Deadline and Params.MaxRetries cannot be negative")
	}
	if params.Deadline > 0 {
		// A call made within another keeps the earlier deadline.
		ctx = context.WithValue(ctx, deadlineKey{}, &callDeadline{after: params.Deadline, outer: deadlineOf(ctx)})
	}
	return context.WithValue(ctx, paramsKey{}, &params), nil
}

type deadlineKey struct{}

// callDeadline is a call's Params.Deadline. It starts when the call first reads it, on the
// client's clock, which calmlenstest's mock moves only by its waits.
type callDeadline struct {
	after time.Duration
	once  sync.Once
	at    time.Time
	outer *callDeadline
}

func deadlineOf(ctx context.Context) *callDeadline {
	deadline, _ := ctx.Value(deadlineKey{}).(*callDeadline)
	return deadline
}

// remaining is how long the call ctx belongs to has before its Params.Deadline or ctx's own
// deadline, whichever comes first; bounded is false when it has neither.
func (c *ServerClient) remaining(ctx context.Context) (remaining time.Duration, bounded bool) {
	for deadline := deadlineOf(ctx); deadline != nil; deadline = deadline.outer {
		deadline.once.Do(func() { deadline.at = c.now().Add(deadline.after) })
		if left := deadline.at.Sub(c.now()); !bounded || left < remaining {
			remaining, bounded = left, true
		}
	}
	if at, ok := ctx.Deadline(); ok {
		if left := time.Until(at); !bounded || left < remaining {
			remaining, bounded = left, true
		}
	}
	return remaining, bounded
}

// deadlinePassed is the error a call returns when its deadline passes before an attempt.
func deadlinePassed() error {
	return &Error{Code: CodeSDKTimeout, Message: "The call's deadline passed", Cause: context.DeadlineExceeded}
}

// attemptTimeout is timeout (zero for none) cut to the call's remaining time.
func attemptTimeout(timeout, remaining time.Duration, bounded bool) time.Duration {
	if bounded && (timeout <= 0 || remaining < timeout) {
		return remaining
	}
	return timeout
}

// inTime reports whether a retry after delay would start before the call's deadline.
func (c *ServerClient) inTime(ctx context.Context, delay time.Duration) bool {
	remaining, bounded := c.remaining(ctx)
	return !bounded || delay < remaining
}

// paramsOf returns the Params of the call ctx belongs to.
func paramsOf(ctx context.Context) *Params {
	if params, ok := ctx.Value(paramsKey{}).(*Params); ok {
		return params
	}
	return &Params{}
}

// APIResponse is the HTTP response a model was decoded from.
type APIResponse struct {
	// StatusCode is the HTTP status, such as 200.
	StatusCode int
	// Header holds the response headers.
	Header http.Header
	// RequestID is the X-Request-Id header; include it when contacting support.
	RequestID string
	// IdempotencyKey is the Idempotency-Key the request was sent with, or empty.
	IdempotencyKey string
}

// APIResource is embedded in every model a method returns, as stripe-go's resources do.
type APIResource struct {
	// LastResponse is the response the model came from, or nil for a model listed inside another
	// one, built in code or returned by calmlenstest without a request.
	LastResponse *APIResponse `json:"-"`
}

func (r *APIResource) setLastResponse(response *APIResponse) { r.LastResponse = response }

type lastResponseSetter interface{ setLastResponse(*APIResponse) }

// timeout is the call's Params.Timeout, or Options.Timeout.
func (c *ServerClient) timeout(ctx context.Context) time.Duration {
	if params := paramsOf(ctx); params.Timeout > 0 {
		return params.Timeout
	}
	return c.options.Timeout
}

// withoutIdempotencyKey keeps a call's Params for a method that sends several requests, each
// with its own idempotency key, or none.
func withoutIdempotencyKey(ctx context.Context) context.Context {
	params := *paramsOf(ctx)
	params.IdempotencyKey = ""
	return context.WithValue(ctx, paramsKey{}, &params)
}

// RequestOptions describe a request ServerClient.Request sends.
type RequestOptions struct {
	// Method is the HTTP method, such as "GET" or "POST".
	Method string
	// Path is the API path after the base URL, starting with "/", such as
	// "/projects/<project ID>/assets". The SDK sends it as given.
	Path string
	// Query holds the query parameters.
	Query url.Values
	// Body, when not nil, is encoded as the JSON body.
	Body   any
	Params `json:"-"`
}

// RawResponse is a response ServerClient.Request received.
type RawResponse struct {
	APIResource
	// Body is the response body as received, unparsed: JSON for most API routes, but any other
	// content (such as GET /health-check's plain-text "OK") is kept as it is.
	Body []byte
}

// Decode decodes the JSON body into out, with numbers as json.Number where out holds any. A body
// that is not JSON fails with sdk/invalid-response.
func (r *RawResponse) Decode(out any) error {
	if err := decodeJSON(r.Body, out); err != nil {
		failure := &Error{Code: CodeSDKInvalidResponse, Message: "Invalid JSON response", Cause: err}
		if r.LastResponse != nil {
			failure.Status, failure.RequestID, failure.Header = r.LastResponse.StatusCode, r.LastResponse.RequestID, r.LastResponse.Header
		}
		return failure
	}
	return nil
}

// Request sends an API request this SDK has no method for, such as a route added to the API after
// it, with the client's API key, user agent, retries (for GET, HEAD and requests with an
// IdempotencyKey), Params, logging and errors. A non-2xx answer returns a *Error.
func (c *ServerClient) Request(ctx context.Context, options RequestOptions) (*RawResponse, error) {
	ctx, err := withCall(ctx, "", options.Params)
	if err != nil {
		return nil, err
	}
	if options.Method == "" || strings.ContainsAny(options.Method, " \t\r\n") {
		return nil, invalid(CodeSDKInvalidArgument, "Method is required")
	}
	if !strings.HasPrefix(options.Path, "/") || strings.HasPrefix(options.Path, "//") || strings.ContainsAny(options.Path, "?#") {
		return nil, invalid(CodeSDKInvalidArgument, `Path must start with "/" and hold no query or fragment`)
	}
	var result RawResponse
	if err = c.send(ctx, call{method: strings.ToUpper(options.Method), path: options.Path, params: options.Query, body: options.Body}, &result); err != nil {
		return nil, err
	}
	return &result, nil
}
