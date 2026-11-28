---
"@calmlens/sdk-ruby": patch
---

`client.assets.retrieve_by_external_id(external_id)` retrieves the project's asset with that external ID, such as the one an `asset/duplicate-external-id` error names in `details['assetId']`.

`client.assets.request_review(asset_id, note:)` sends an asset to the project's human review queue, for example when one of your users reports it; `note:` is optional. It returns a `CalmLens::AssetReviewRequest`: a new review with the reason `reported` (HTTP 201), or the review already waiting for the asset (HTTP 200), which `last_response.status` tells apart. It raises `asset/not-reviewable`, whose `details['reason']` is `child-asset`, `not-moderated` or `content-unavailable`, and `asset/held`. An asset's `pending_review.reason` can now be `reported`.

The new `deadline_ms` request option bounds a whole call in milliseconds: every attempt, the waits between retries (`Retry-After` included) and `assets.wait_for_decision`'s checks. Once it passes, the call raises `sdk/timeout` and makes no further attempt, and a retry whose wait would reach it isn't made, so the last error is raised instead. A list call's deadline covers each page.

`CalmLens::MockServerClient`:

- implements `assets.retrieve_by_external_id` and `assets.request_review` as the API does. A report queues a pending review, sets the asset's `pending_review` and records `asset.review-requested` with its `review-id` and `note` facts.
- gives its API key the ID `CalmLens::MockServerClient::API_KEY_ID`, so events' `actor.id` and reviews' `decided_by.id` are set as in production.
- `fail_next_request(failure, times:)` fails the next `times` requests. `fail_requests(failure, ...)` fails every matching request until `clear_failures`.
- `serve_url(url, content:, type:)` makes a URL upload of that URL store the content and take its type from the content type, such as an image for `image/png`.
- matches image uploads against hash list entries by their exact bytes. A match takes its list's action, and a block match blocks the image with the `source` `hash-list`. Images now get a `content.perceptual_hash`, so `hash_lists.add_entry(list_id, asset_id:)` works in the mock.
- serves a public asset's placeholder whatever its decision, blocked included, as the CDN does.
- replays `Idempotency-Key` for decisions, hash list entries and review requests, as for uploads, and ignores it on endpoints the API doesn't run idempotently.
