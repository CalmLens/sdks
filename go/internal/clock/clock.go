// Package clock lets calmlenstest replace a client's clock and sleep, so mock waits take no real
// time, and sign client tokens and asset URLs at a fixed time.
// It is internal: only packages of this module can use it.
package clock

import (
	"context"
	"time"
)

// Set replaces client's clock and sleep; the calmlens package installs it.
var Set func(client any, now func() time.Time, sleep func(context.Context, time.Duration) error)

// SignClientToken signs a client token (options is a calmlens.SignClientTokenOptions) at now
// with nonce, returning a *calmlens.SignedClientToken; the calmlens package installs it.
var SignClientToken func(apiKey, projectID string, options any, now time.Time, nonce string) (any, error)

// SignAssetURL signs an asset URL (options is a calmlens.SignAssetURLOptions) with apiKey at now,
// for the client project projectID and CDN cdnBaseURL, returning a *calmlens.SignedAssetURL; the
// calmlens package installs it.
var SignAssetURL func(apiKey, cdnBaseURL, projectID string, options any, now time.Time) (any, error)
