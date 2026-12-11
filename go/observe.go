package calmlens

import (
	"context"
	"log/slog"
	"os"
	"strings"
	"time"
)

// AppInfo names your application in the User-Agent header, as " name/version (url)" after the
// SDK's own name. Version and URL are optional.
type AppInfo struct {
	Name    string
	Version string
	URL     string
}

// userAgent is the User-Agent suffix for info, or "" without it.
func (info *AppInfo) userAgent() (string, error) {
	if info == nil {
		return "", nil
	}
	for _, value := range []string{info.Name, info.Version, info.URL} {
		for _, char := range value {
			if char < 0x20 || char > 0x7e || strings.ContainsRune("()", char) {
				return "", invalid(CodeSDKInvalidConfig, "AppInfo can only hold printable ASCII without parentheses")
			}
		}
	}
	if strings.TrimSpace(info.Name) == "" || strings.ContainsAny(info.Name+info.Version, " /") {
		return "", invalid(CodeSDKInvalidConfig, "AppInfo.Name is required, and Name and Version can't hold spaces or slashes")
	}
	agent := " " + info.Name
	if info.Version != "" {
		agent += "/" + info.Version
	}
	if info.URL != "" {
		agent += " (" + info.URL + ")"
	}
	return agent, nil
}

// environmentLogger is the logger CALMLENS_LOG asks for: "info" or "debug" logs to standard
// error, and "" none.
func environmentLogger(level string) (*slog.Logger, error) {
	var minimum slog.Level
	switch strings.ToLower(strings.TrimSpace(level)) {
	case "":
		return nil, nil
	case "info":
		minimum = slog.LevelInfo
	case "debug":
		minimum = slog.LevelDebug
	default:
		return nil, invalid(CodeSDKInvalidConfig, `CALMLENS_LOG must be "info" or "debug"`)
	}
	return slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: minimum})), nil
}

// Attempt describes one attempt of an API or CDN.Serve request, for Options.OnAttempt. It never holds the API
// key, bodies or query parameters.
type Attempt struct {
	// Operation is the method that sent the request, named as in the API reference, such as
	// "assets.retrieve", or empty for ServerClient.Request.
	Operation string
	// Method and Path are the request's, such as "GET" and "/v1/assets/asset_1": the URL path as
	// sent, without the query.
	Method, Path string
	// Attempt counts from 1; a retry is attempt 2 or later.
	Attempt int
	// WillRetry reports whether another attempt follows, after Delay.
	WillRetry bool
	// Delay is the wait before the retry that follows, or 0 when none does.
	Delay time.Duration
	// Status is the response's HTTP status, or 0 when none arrived.
	Status int
	// RequestID is the response's X-Request-Id, or empty.
	RequestID string
	// Duration is how long the attempt took.
	Duration time.Duration
	// ServerTiming is the time the API reports spending on the request, from its Server-Timing
	// header, or nil when no response arrived or the header was missing or malformed. A
	// calmlenstest mock reports a server time as the API does.
	ServerTiming *ServerTiming
	// ClientOverhead is Duration minus ServerTiming.Total, never negative: the time spent outside
	// CalmLens, on the network, TLS, sending the body and this machine. It is nil when
	// ServerTiming is.
	ClientOverhead *time.Duration
	// Err is the attempt's error, or nil when it succeeded.
	Err error
}

type operationKey struct{}

// withCall carries a call's operation name and Params to the requests it sends.
func withCall(ctx context.Context, operation string, params Params) (context.Context, error) {
	ctx, err := withParams(ctx, params)
	if err != nil {
		return ctx, err
	}
	return context.WithValue(ctx, operationKey{}, operation), nil
}

// asOperation sends a call's requests as another method's, such as an upload's later parts as
// assets.uploadPart, so OnAttempt, logs and the mock name them as they name that method.
func asOperation(ctx context.Context, operation string) context.Context {
	return context.WithValue(ctx, operationKey{}, operation)
}

// operationOf is the name of the method a request belongs to.
func operationOf(ctx context.Context) string {
	operation, _ := ctx.Value(operationKey{}).(string)
	return operation
}

// observe reports an attempt to Options.OnAttempt and the logger.
func (c *ServerClient) observe(ctx context.Context, attempt Attempt, final bool) {
	if c.options.OnAttempt != nil {
		c.options.OnAttempt(attempt)
	}
	if c.logger == nil {
		return
	}
	attrs := []slog.Attr{
		slog.String("operation", attempt.Operation), slog.String("method", attempt.Method),
		slog.String("path", attempt.Path), slog.Int("attempt", attempt.Attempt),
		slog.Int("status", attempt.Status), slog.String("request_id", attempt.RequestID),
		slog.Duration("duration", attempt.Duration),
	}
	if timing := attempt.ServerTiming; timing != nil {
		server := []any{slog.Duration("total", timing.Total)}
		for _, name := range largestPhases(timing, 3) {
			server = append(server, slog.Duration(name, timing.Phases[name]))
		}
		if timing.Cold {
			server = append(server, slog.Bool("cold", true))
		}
		attrs = append(attrs, slog.Group("server", server...), slog.Duration("client_overhead", *attempt.ClientOverhead))
	}
	if attempt.Err != nil {
		attrs = append(attrs, slog.String("code", string(CodeOf(attempt.Err))))
	}
	if !final {
		c.logger.LogAttrs(ctx, slog.LevelDebug, "calmlens request will be retried", append(attrs, slog.Duration("retry_in", attempt.Delay))...)
		return
	}
	level, message := slog.LevelInfo, "calmlens request"
	if attempt.Err != nil {
		level, message = slog.LevelWarn, "calmlens request failed"
	}
	c.logger.LogAttrs(ctx, level, message, attrs...)
}
