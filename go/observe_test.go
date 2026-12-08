package calmlens

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"
)

// replies answers each request with the next status and body, recording the requests.
func replies(sent *[]*http.Request, answers ...string) HTTPDoer {
	return doerFunc(func(r *http.Request) (*http.Response, error) {
		*sent = append(*sent, r)
		status, body, _ := strings.Cut(answers[min(len(*sent), len(answers))-1], " ")
		code := map[string]int{"200": 200, "204": 204, "404": 404, "503": 503}[status]
		return &http.Response{StatusCode: code, Header: http.Header{"X-Request-Id": {"req_" + status}, "Content-Type": {"application/json"}}, Body: io.NopCloser(strings.NewReader(body)), Request: r}, nil
	})
}

func TestEnvironmentSuppliesTheCredentialsAndBaseURL(t *testing.T) {
	t.Setenv("CALMLENS_API_KEY", "env-key")
	t.Setenv("CALMLENS_PROJECT_ID", "env-project")
	t.Setenv("CALMLENS_BASE_URL", "https://api.example.test/v1")
	var sent []*http.Request
	c, err := NewServerClient(Options{HTTPClient: replies(&sent, `200 {"id":"a"}`)})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "a"}); err != nil {
		t.Fatal(err)
	}
	if got := sent[0]; got.Header.Get("X-Api-Key") != "env-key" || got.URL.String() != "https://api.example.test/v1/assets/a" {
		t.Fatal(got.URL, got.Header.Get("X-Api-Key"))
	}
	// Options win over the environment, and IgnoreEnvironment reads none of it.
	if c, err = NewServerClient(Options{APIKey: "key", HTTPClient: replies(&sent, `200 {"id":"a"}`)}); err != nil || c.options.APIKey != "key" || c.options.ProjectID != "env-project" {
		t.Fatal(err)
	}
	if _, err = NewServerClient(Options{IgnoreEnvironment: true}); !errors.Is(err, ErrConfiguration) {
		t.Fatal(err)
	}
	t.Setenv("CALMLENS_LOG", "loud")
	if _, err = NewServerClient(Options{}); CodeOf(err) != CodeSDKInvalidConfig {
		t.Fatal("an unknown CALMLENS_LOG was accepted", err)
	}
}

func TestAppInfoJoinsTheUserAgent(t *testing.T) {
	var sent []*http.Request
	c, err := NewServerClient(Options{APIKey: "key", ProjectID: "p", IgnoreEnvironment: true, AppInfo: &AppInfo{Name: "Photos", Version: "2.1", URL: "https://photos.example"}, HTTPClient: replies(&sent, `200 {"id":"a"}`)})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = c.Folders.Retrieve(context.Background(), FolderIDOptions{FolderID: "f"}); err != nil {
		t.Fatal(err)
	}
	if got := sent[0].Header.Get("User-Agent"); got != userAgent+" Photos/2.1 (https://photos.example)" {
		t.Fatal(got)
	}
	if _, err = NewServerClient(Options{APIKey: "key", ProjectID: "p", AppInfo: &AppInfo{Name: "Two words"}}); CodeOf(err) != CodeSDKInvalidConfig {
		t.Fatal(err)
	}
}

func TestEachAttemptIsReportedAndLoggedWithoutSecrets(t *testing.T) {
	var sent []*http.Request
	var attempts []Attempt
	var logs bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&logs, &slog.HandlerOptions{Level: slog.LevelDebug}))
	c, err := NewServerClient(Options{APIKey: "secret-key", ProjectID: "p", IgnoreEnvironment: true, Logger: logger, OnAttempt: func(a Attempt) { attempts = append(attempts, a) }, HTTPClient: replies(&sent, `503 busy`, `200 {"id":"a","name":"private name"}`)})
	if err != nil {
		t.Fatal(err)
	}
	c.sleep = func(context.Context, time.Duration) error { return nil }
	if _, err = c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "a"}); err != nil {
		t.Fatal(err)
	}
	if len(attempts) != 2 || attempts[0].Operation != "assets.retrieve" || attempts[0].Method != "GET" || attempts[0].Path != "/v1/assets/a" ||
		attempts[0].Attempt != 1 || attempts[0].Status != 503 || attempts[0].Delay <= 0 || !attempts[0].WillRetry || CodeOf(attempts[0].Err) != CodeSDKHTTPError ||
		attempts[1].Attempt != 2 || attempts[1].Status != 200 || attempts[1].RequestID != "req_200" || attempts[1].Delay != 0 || attempts[1].WillRetry || attempts[1].Err != nil {
		t.Fatalf("%+v", attempts)
	}
	text := logs.String()
	if !strings.Contains(text, "operation=assets.retrieve") || !strings.Contains(text, "retry_in=") || strings.Contains(text, "secret-key") || strings.Contains(text, "private name") {
		t.Fatal(text)
	}
}

func TestUploadAttemptsAreReportedUnderTheMethodCalled(t *testing.T) {
	var sent []*http.Request
	var operations []string
	asset := `200 {"id":"a","upload":{"status":"completed"},"classification":{"status":"completed","moderation":{"decision":"allowed"}}}`
	c, err := NewServerClient(Options{APIKey: "key", ProjectID: "p", IgnoreEnvironment: true, OnAttempt: func(a Attempt) { operations = append(operations, a.Operation) }, HTTPClient: replies(&sent, asset)})
	if err != nil {
		t.Fatal(err)
	}
	text := "hello"
	if _, err = c.Text.Classify(context.Background(), ClassifyTextOptions{Text: text}); err != nil {
		t.Fatal(err)
	}
	if _, err = c.Assets.Classify(context.Background(), SubmitAssetOptions{Name: "a.txt", Content: &Content{Type: "text/plain", PlainText: &text}}); err != nil {
		t.Fatal(err)
	}
	if _, err = c.Assets.Create(context.Background(), SubmitAssetOptions{Name: "a.txt", Content: &Content{Type: "text/plain", PlainText: &text}}); err != nil {
		t.Fatal(err)
	}
	// The names the mock's FailNextRequest takes for the same calls.
	if strings.Join(operations, ",") != "text.classify,assets.classify,assets.create" {
		t.Fatal(operations)
	}
}

func TestMaxRetryDelayCapsTheWait(t *testing.T) {
	var sent []*http.Request
	doer := doerFunc(func(r *http.Request) (*http.Response, error) {
		sent = append(sent, r)
		return &http.Response{StatusCode: 503, Header: http.Header{"Retry-After": {"10"}}, Body: io.NopCloser(strings.NewReader("busy")), Request: r}, nil
	})
	c, err := NewServerClient(Options{APIKey: "key", ProjectID: "p", IgnoreEnvironment: true, MaxRetryDelay: time.Second, HTTPClient: doer})
	if err != nil {
		t.Fatal(err)
	}
	// A Retry-After over MaxRetryDelay fails the call instead of waiting.
	if _, err = c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "a"}); !errors.Is(err, ErrServer) || len(sent) != 1 {
		t.Fatal(err, len(sent))
	}
	if delay := c.backoff(10); delay > time.Second {
		t.Fatal(delay)
	}
}

func TestRequestSendsARouteTheSDKHasNoMethodFor(t *testing.T) {
	var sent []*http.Request
	c, err := NewServerClient(Options{APIKey: "key", ProjectID: "p", IgnoreEnvironment: true, HTTPClient: replies(&sent, `200 {"future":1}`, `204 `, `404 {"code":"asset/not-found","message":"No"}`)})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	response, err := c.Request(ctx, RequestOptions{Method: "post", Path: "/projects/p/future", Query: url.Values{"a": {"1"}}, Body: JSON{"b": 2}, Params: Params{Headers: http.Header{"X-Trace": {"t"}}}})
	var decoded struct{ Future int }
	if err != nil || response.Decode(&decoded) != nil || decoded.Future != 1 || response.LastResponse == nil || response.LastResponse.RequestID != "req_200" {
		t.Fatal(response, err)
	}
	if got := sent[0]; got.Method != "POST" || got.URL.RequestURI() != "/v1/projects/p/future?a=1" || got.Header.Get("X-Api-Key") != "key" || got.Header.Get("X-Trace") != "t" {
		t.Fatal(got.Method, got.URL, got.Header)
	}
	if response, err = c.Request(ctx, RequestOptions{Method: "DELETE", Path: "/projects/p/future/1"}); err != nil || len(response.Body) != 0 || response.LastResponse.StatusCode != 204 {
		t.Fatal(response, err)
	}
	if _, err = c.Request(ctx, RequestOptions{Method: "GET", Path: "/projects/p/assets/x"}); !errors.Is(err, ErrNotFound) || CodeOf(err) != CodeAssetNotFound {
		t.Fatal(err)
	}
	for _, path := range []string{"projects/p", "//evil.example/x", "/a?b=1"} {
		if _, err = c.Request(ctx, RequestOptions{Method: "GET", Path: path}); !errors.Is(err, ErrInvalidArgument) {
			t.Fatal(path, err)
		}
	}
	if len(sent) != 3 {
		t.Fatal("refused paths were sent", len(sent))
	}
}

func TestRequestKeepsANonJSONBodyUnparsed(t *testing.T) {
	doer := doerFunc(func(r *http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"text/plain"}, "X-Request-Id": {"req_ok"}}, Body: io.NopCloser(strings.NewReader("OK")), Request: r}, nil
	})
	c, err := NewServerClient(Options{APIKey: "key", ProjectID: "p", IgnoreEnvironment: true, HTTPClient: doer})
	if err != nil {
		t.Fatal(err)
	}
	response, err := c.Request(context.Background(), RequestOptions{Method: "GET", Path: "/health-check"})
	if err != nil || string(response.Body) != "OK" || response.LastResponse.StatusCode != 200 {
		t.Fatal(response, err)
	}
	// Decoding is the caller's choice, and a body that isn't JSON fails there.
	var decoded any
	if err = response.Decode(&decoded); CodeOf(err) != CodeSDKInvalidResponse || err.(*Error).RequestID != "req_ok" {
		t.Fatal(err)
	}
	// Operations that expect JSON still refuse it.
	if _, err = c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "a"}); CodeOf(err) != CodeSDKInvalidResponse {
		t.Fatal(err)
	}
}

func TestErrorsRecordTheRequestAndLogWithoutTheirBody(t *testing.T) {
	var sent []*http.Request
	c, err := NewServerClient(Options{APIKey: "key", ProjectID: "p", IgnoreEnvironment: true, MaxRetries: Ptr(0), HTTPClient: replies(&sent, `503 <html>proxy</html>`)})
	if err != nil {
		t.Fatal(err)
	}
	_, err = c.Folders.Retrieve(context.Background(), FolderIDOptions{FolderID: "f"})
	var failure *Error
	if !errors.As(err, &failure) || failure.Method != "GET" || failure.Path != "/v1/folders/f" || failure.Attempts != 1 || failure.Body != "<html>proxy</html>" || failure.Kind() != ErrServer {
		t.Fatalf("%#v", failure)
	}
	var logs bytes.Buffer
	slog.New(slog.NewTextHandler(&logs, nil)).Error("failed", "err", failure)
	if !strings.Contains(logs.String(), "err.status=503") || strings.Contains(logs.String(), "proxy") {
		t.Fatal(logs.String())
	}
}

func TestCDNGetAssetInfoReportsOnAttempt(t *testing.T) {
	var attempts []Attempt
	infoBody := `{"id":"asset_1","projectId":"proj_1","type":"image","content":{"format":"image/png","width":4,"height":3},"availability":"available"}`
	for _, tc := range []struct {
		name     string
		status   int
		body     string
		wantErr  bool
		wantCode ErrorCode
	}{
		{name: "ok", status: 200, body: infoBody},
		{name: "forbidden", status: 403, body: `{"code":"asset/not-available","message":"Blocked"}`, wantErr: true, wantCode: CodeAssetNotAvailable},
	} {
		attempts = nil
		doer := doerFunc(func(r *http.Request) (*http.Response, error) {
			return &http.Response{
				StatusCode: tc.status,
				Header: http.Header{
					"Content-Type":  {"application/json"},
					"X-Request-Id":  {"req_" + tc.name},
					"Server-Timing": {"total;dur=12.5,edge;dur=2.5"},
				},
				Body:    io.NopCloser(strings.NewReader(tc.body)),
				Request: r,
			}, nil
		})
		c, err := NewServerClient(Options{
			APIKey:            "key",
			ProjectID:         "proj_1",
			IgnoreEnvironment: true,
			HTTPClient:        doer,
			OnAttempt:         func(a Attempt) { attempts = append(attempts, a) },
		})
		if err != nil {
			t.Fatal(err)
		}
		_, err = c.CDN.GetAssetInfo(context.Background(), "https://cdn.example.test/v1/assets/proj_1/asset_1", GetAssetInfoOptions{})
		if (err != nil) != tc.wantErr {
			t.Fatalf("%s: err=%v, wantErr=%v", tc.name, err, tc.wantErr)
		}
		if tc.wantCode != "" && CodeOf(err) != tc.wantCode {
			t.Fatalf("%s: CodeOf(err)=%q, want %q", tc.name, CodeOf(err), tc.wantCode)
		}
		if len(attempts) != 1 {
			t.Fatalf("%s: got %d attempts, want 1", tc.name, len(attempts))
		}
		got := attempts[0]
		if got.Operation != "cdn.getAssetInfo" || got.Method != "GET" || got.Path != "/v1/assets/proj_1/asset_1/info" ||
			got.Attempt != 1 || got.Status != tc.status || got.RequestID != "req_"+tc.name ||
			got.ServerTiming == nil || got.ServerTiming.Total != 12500*time.Microsecond || got.ClientOverhead == nil || *got.ClientOverhead < 0 {
			t.Fatalf("%s: unexpected attempt %+v", tc.name, got)
		}
		if (got.Err != nil) != tc.wantErr {
			t.Fatalf("%s: attempt Err=%v, wantErr=%v", tc.name, got.Err, tc.wantErr)
		}
	}
}
