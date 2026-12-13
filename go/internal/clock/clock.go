// Package clock lets calmlenstest replace a client's clock and sleep, so mock waits take no real
// time, and sign upload and commenter tokens at a fixed time.
// It is internal: only packages of this module can use it.
package clock

import (
	"context"
	"time"
)

// Set replaces client's clock and sleep; the calmlens package installs it.
var Set func(client any, now func() time.Time, sleep func(context.Context, time.Duration) error)

// SignUploadToken signs an upload token (options is a calmlens.SignUploadTokenOptions) at now
// with nonce, returning a *calmlens.SignedUploadToken; the calmlens package installs it.
var SignUploadToken func(apiKey string, options any, now time.Time, nonce string) (any, error)

// SignCommenterToken signs a commenter token (options is a calmlens.SignCommenterTokenOptions)
// at now, returning a *calmlens.SignedCommenterToken; the calmlens package installs it.
var SignCommenterToken func(apiKey, projectID string, options any, now time.Time) (any, error)

// SignAssetURL signs an asset URL (options is a calmlens.SignAssetURLOptions) with apiKey at now,
// for the client project projectID and CDN cdnBaseURL, returning a *calmlens.SignedAssetURL; the
// calmlens package installs it.
var SignAssetURL func(apiKey, cdnBaseURL, projectID string, options any, now time.Time) (any, error)
