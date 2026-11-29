---
"@calmlens/sdk-php": minor
---

`$client->assets->retrieveByExternalId(['externalId' => ...])` retrieves the project's asset with that external ID, such as the one an `asset/duplicate-external-id` error names in `details['assetId']`.

`$client->assets->requestReview(['assetId' => ..., 'note' => ...])` sends an asset to the project's human review queue, for example when one of your users reports it; `note` is optional. It returns a `CalmLens\Model\AssetReviewRequest`: a new review with the reason `reported` (HTTP 201), or the review already waiting for the asset (HTTP 200), which `getLastResponse()->status` tells apart. It throws `asset/not-reviewable`, whose `details['reason']` is `child-asset`, `not-moderated` or `content-unavailable`, and `asset/held`. An asset's `pendingReview->reason` can now be `reported`.

The new `deadlineMs` request option bounds a whole call in milliseconds: every attempt, the waits between retries (`Retry-After` included) and `assets->waitForDecision()`'s checks. Once it passes, the call throws `sdk/timeout` and makes no further attempt, and a retry whose wait would reach it isn't made, so the last error is thrown instead. A list call's deadline covers each page.

`CalmLens\Testing\MockServerClient`:

- implements `assets->retrieveByExternalId()` and `assets->requestReview()` as the API does. A report queues a pending review, sets the asset's `pendingReview` and records `asset.review-requested` with its `review-id` and `note` facts.
- gives its API key the ID `MockServerClient::API_KEY_ID`, so events' `actor['id']` and reviews' `decidedBy['id']` are set as in production.
- `failNextRequest($failure, times: 3)` fails the next `times` requests. `failRequests($failure, ...)` fails every matching request until `clearFailures()`.
- `serveUrl($url, $content, $type)` makes a URL upload of that URL store the content and take its type from the content type, such as an image for `image/png`.
- matches image uploads against hash list entries by their exact bytes. A match takes its list's action, and a block match blocks the image with the `source` `hash-list`. Images now get a `content.perceptualHash`, so `hashLists->addEntry(['hashListId' => ..., 'assetId' => ...])` works in the mock.
- serves a public asset's placeholder whatever its decision, blocked included, as the CDN does.
- replays `Idempotency-Key` for decisions, hash list entries and review requests, as for uploads, and ignores it on endpoints the API doesn't run idempotently.
