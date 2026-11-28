---
"@calmlens/sdk-java": patch
---

`client.assets().retrieveByExternalId(externalId)` retrieves the project's asset with that external ID, such as the one an `asset/duplicate-external-id` error names in its `assetId` detail.

`client.assets().requestReview(assetId, params)` sends an asset to the project's human review queue, for example when one of your users reports it, with an optional note from `AssetRequestReviewParams.builder().setNote(note)`. It returns an `AssetReviewRequest`: a new review whose reason is the new `PendingReviewReason.REPORTED` (HTTP 201), or the review already waiting for the asset (HTTP 200). It throws `ErrorCodes.ASSET_NOT_REVIEWABLE` (`asset/not-reviewable`), whose `reason` detail is `child-asset`, `not-moderated` or `content-unavailable`, and `asset/held`. Both methods are on `client.async()` too.

`RequestOptions.Builder.setDeadline(Duration)` bounds a whole call: every attempt, the waits between retries (`Retry-After` included) and `assets().waitForDecision`'s polling. Once it passes, the call throws `TimeoutException` (`sdk/timeout`) and makes no further attempt, and a retry whose wait would reach it isn't made, so the last error is thrown instead. A list's deadline covers each page, and a client from `withRequestOptions` starts it again with each call. A call's idempotency key is now sent with every request, so `assets().decide`, `hashLists().addEntry` and `assets().requestReview` are retried safely with one.

`MockCalmLensServerClient`:

- implements `assets().retrieveByExternalId` and `assets().requestReview` as the API does. A report queues a pending review, sets the asset's `pendingReview` and records `asset.review-requested` with its `review-id` and `note` facts.
- gives its API key the ID `MockCalmLensServerClient.MOCK_API_KEY_ID`, so events' actor IDs and reviews' `decidedBy` IDs are set as in production.
- `FailureOptions.times(n)` makes `failNextRequest` fail the next `n` requests. `failRequests(failure, options)` fails every matching request until `clearFailures()`.
- `serveUrl(url, content, type)` makes a URL upload of that URL store the content and take its type from the content type, such as an image for `image/png`.
- matches image uploads against hash list entries by their exact bytes. A match takes its list's action, and a block match blocks the image with source `hash-list`. Images now get a `perceptualHash`, so `hashLists().addEntry` with `setAssetId` works in the mock.
- serves a public asset's placeholder whatever its decision, blocked included, as the CDN does.
- replays `Idempotency-Key` for decisions, hash list entries and review requests, as for uploads, and ignores it on endpoints the API doesn't run idempotently.
