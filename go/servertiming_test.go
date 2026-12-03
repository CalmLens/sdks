package calmlens

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"math"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
)

// serverTimingFixture is testdata/server-timing.json (packages/sdk-contract/serverTiming.ts).
type serverTimingFixture struct {
	Parse []struct {
		Name     string  `json:"name"`
		Header   *string `json:"header"`
		Expected *struct {
			TotalMs float64            `json:"totalMs"`
			Phases  map[string]float64 `json:"phases"`
			Cold    bool               `json:"cold"`
		} `json:"expected"`
	} `json:"parse"`
	Overhead []struct {
		DurationMs       float64  `json:"durationMs"`
		Header           *string  `json:"header"`
		ClientOverheadMs *float64 `json:"clientOverheadMs"`
	} `json:"overhead"`
}

func readServerTimingFixture(t *testing.T) serverTimingFixture {
	t.Helper()
	data, err := os.ReadFile("testdata/server-timing.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixture serverTimingFixture
	if err = json.Unmarshal(data, &fixture); err != nil {
		t.Fatal(err)
	}
	return fixture
}

func millis(ms float64) time.Duration {
	return time.Duration(math.Round(ms * float64(time.Millisecond)))
}

func TestServerTimingParsesTheSharedFixture(t *testing.T) {
	fixture := readServerTimingFixture(t)
	for _, test := range fixture.Parse {
		t.Run(test.Name, func(t *testing.T) {
			got := parseServerTiming(strings.Join(headerValues(test.Header), ","))
			if test.Expected == nil {
				if got != nil {
					t.Fatalf("parsed %+v, want nil", got)
				}
				return
			}
			if got == nil || got.Total != millis(test.Expected.TotalMs) || got.Cold != test.Expected.Cold || len(got.Phases) != len(test.Expected.Phases) {
				t.Fatalf("parsed %+v, want %+v", got, test.Expected)
			}
			for name, ms := range test.Expected.Phases {
				if duration, ok := got.Phases[name]; !ok || duration != millis(ms) {
					t.Fatalf("phase %q is %v, want %vms", name, duration, ms)
				}
			}
		})
	}
	for _, test := range fixture.Overhead {
		got := clientOverhead(millis(test.DurationMs), parseServerTiming(strings.Join(headerValues(test.Header), ",")))
		if (got == nil) != (test.ClientOverheadMs == nil) || (got != nil && *got != millis(*test.ClientOverheadMs)) {
			t.Fatalf("overhead for %v ms and %v is %v, want %v", test.DurationMs, test.Header, got, test.ClientOverheadMs)
		}
	}
}

func headerValues(header *string) []string {
	if header == nil {
		return nil
	}
	return []string{*header}
}

// timed answers with status and body and the given Server-Timing header values.
func timed(status int, body string, serverTiming ...string) HTTPDoer {
	return doerFunc(func(r *http.Request) (*http.Response, error) {
		header := http.Header{"X-Request-Id": {"req_timed"}, "Content-Type": {"application/json"}, "Server-Timing": serverTiming}
		return &http.Response{StatusCode: status, Header: header, Body: io.NopCloser(strings.NewReader(body)), Request: r}, nil
	})
}

func TestAttemptsAndErrorsCarryTheServerTiming(t *testing.T) {
	var attempts []Attempt
	var logs bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&logs, &slog.HandlerOptions{Level: slog.LevelDebug}))
	// A response may split the metrics over several Server-Timing headers.
	doer := timed(200, `{"id":"a"}`, `total;dur=380.5;desc="1", db;dur=120;desc="4"`, `moderation;dur=210, cold;dur=0`)
	c, err := NewServerClient(Options{APIKey: "key", ProjectID: "p", IgnoreEnvironment: true, Logger: logger, OnAttempt: func(a Attempt) { attempts = append(attempts, a) }, HTTPClient: doer})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "a"}); err != nil {
		t.Fatal(err)
	}
	timing := attempts[0].ServerTiming
	if timing == nil || timing.Total != millis(380.5) || !timing.Cold || len(timing.Phases) != 2 || timing.Phases["db"] != 120*time.Millisecond || timing.Phases["moderation"] != 210*time.Millisecond {
		t.Fatalf("%+v", timing)
	}
	if overhead := attempts[0].ClientOverhead; overhead == nil || *overhead != max(attempts[0].Duration-timing.Total, 0) {
		t.Fatalf("overhead %v for duration %v", overhead, attempts[0].Duration)
	}
	if text := logs.String(); !strings.Contains(text, "server.total=380.5ms") || !strings.Contains(text, "server.moderation=210ms") || !strings.Contains(text, "client_overhead=") {
		t.Fatal(text)
	}

	c, err = NewServerClient(Options{APIKey: "key", ProjectID: "p", IgnoreEnvironment: true, HTTPClient: timed(404, `{"code":"asset/not-found","message":"No asset"}`, "total;dur=12")})
	if err != nil {
		t.Fatal(err)
	}
	_, err = c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "missing"})
	apiErr, ok := err.(*Error)
	if !ok || apiErr.ServerTiming == nil || apiErr.ServerTiming.Total != 12*time.Millisecond || apiErr.ClientOverhead == nil {
		t.Fatalf("%#v", err)
	}
}

func TestAttemptsWithoutAResponseOrHeaderHaveNoServerTiming(t *testing.T) {
	var attempts []Attempt
	c, err := NewServerClient(Options{APIKey: "key", ProjectID: "p", IgnoreEnvironment: true, MaxRetries: Ptr(0), Timeout: 20 * time.Millisecond, OnAttempt: func(a Attempt) { attempts = append(attempts, a) },
		HTTPClient: doerFunc(func(r *http.Request) (*http.Response, error) {
			<-r.Context().Done()
			return nil, r.Context().Err()
		})})
	if err != nil {
		t.Fatal(err)
	}
	_, err = c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "a"})
	apiErr, ok := err.(*Error)
	if !ok || apiErr.Code != CodeSDKTimeout || apiErr.ServerTiming != nil || apiErr.ClientOverhead != nil || attempts[0].ServerTiming != nil || attempts[0].ClientOverhead != nil {
		t.Fatalf("%#v %+v", err, attempts)
	}
	attempts = nil
	c, err = NewServerClient(Options{APIKey: "key", ProjectID: "p", IgnoreEnvironment: true, OnAttempt: func(a Attempt) { attempts = append(attempts, a) }, HTTPClient: timed(200, `{"id":"a"}`, "db;dur=4")})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = c.Assets.Retrieve(context.Background(), RetrieveAssetOptions{AssetID: "a"}); err != nil || attempts[0].Status != 200 || attempts[0].ServerTiming != nil || attempts[0].ClientOverhead != nil {
		t.Fatalf("%v %+v", err, attempts)
	}
}
