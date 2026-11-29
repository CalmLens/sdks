---
"@calmlens/sdk-rust": minor
---

`client.assets().retrieve_by_external_id(RetrieveByExternalId::new(external_id))` retrieves the project's asset with that external ID, such as the one an `asset/duplicate-external-id` error names in `details["assetId"]`.

`client.assets().request_review(RequestAssetReview::new(asset_id).note(note))` sends an asset to the project's human review queue, for example when one of your users reports it. It returns an `AssetReviewRequest`: a new review with the reason `PendingReviewReason::Reported` (HTTP 201), or the review already waiting for the asset (HTTP 200). It fails with `asset/not-reviewable`, whose `details["reason"]` is `child-asset`, `not-moderated` or `content-unavailable`, and with `asset/held`. `PendingReviewReason` gains `Reported`, and the `AssetReviewRequestStatus` type is new.

`RequestOptions::deadline(duration)` bounds each whole call made through a `with_options` handle: every attempt, the waits between retries (`Retry-After` included), a multipart upload's parts and `wait_for_decision`'s checks. Once it passes, the call fails with `sdk/timeout` and makes no further attempt, and a retry whose wait would reach it isn't made, so the last error is returned instead. A zero deadline fails with `sdk/invalid-argument`.

With the `tracing` feature, failed attempts are logged at `DEBUG` instead of `INFO` when an `on_attempt` hook is set, so an application that logs from its hook doesn't log failures twice. Without a hook they stay at `INFO`.

In `calmlens::testing`:

- `MockFailureOptions::operation` takes the client method as you call it, such as `assets().create`, `assets().upload_part`, `cdn().serve` or `ensure_lenses`, instead of the JavaScript SDK's names such as `assets.create`, which now fail with `sdk/invalid-argument`. This is a breaking change.
- `MockFailureOptions::times(n)` fails the next `n` matching requests. `MockServerClient::fail_requests(failure, options)` fails every matching request until `clear_failures()`.
- `MockServerClient::serve_url(url, MockServedUrl::new(content, content_type))` makes a URL upload of that URL store the content and take its type from the content type, such as an image for `image/png`.
- The in-memory mock implements `assets().retrieve_by_external_id` and `assets().request_review` as the API does. A report queues a pending review, sets the asset's `pending_review` and records `asset.review-requested` with its `review-id` and `note` facts.
- Its API key has the ID `MOCK_API_KEY_ID`, so events' `actor.id` and reviews' `decided_by.id` are set as in production.
- It matches image uploads against hash list entries by their exact bytes. A match takes its list's action, and a block match blocks the image with `source: "hash-list"`. Images now get a `content.perceptual_hash`, so `hash_lists().add_entry` with an `asset_id` works in the mock.
- It serves a public asset's placeholder whatever its decision, blocked included, as the CDN does.
- It replays `Idempotency-Key` for decisions, hash list entries and review requests, as for uploads, and ignores it on endpoints the API doesn't run idempotently.
