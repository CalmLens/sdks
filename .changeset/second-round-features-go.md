---
"@calmlens/sdk-go": patch
---

`client.Assets.RetrieveByExternalID(ctx, calmlens.RetrieveAssetByExternalIDOptions{ExternalID})` retrieves the project's asset with that external ID, such as the one an `asset/duplicate-external-id` error names in `Details["assetId"]`.

`client.Assets.RequestReview(ctx, calmlens.RequestAssetReviewOptions{AssetID, Note})` sends an asset to the project's human review queue, for example when one of your users reports it. It returns a `*calmlens.AssetReviewRequest`: a new review with the reason `calmlens.PendingReviewReasonReported` (HTTP 201), or the review already waiting for the asset (HTTP 200). It returns `asset/not-reviewable` (`calmlens.CodeAssetNotReviewable`), whose `Details["reason"]` is `child-asset`, `not-moderated` or `content-unavailable`, and `asset/held`.

The new `Params.Deadline` bounds a whole call: every attempt, the waits between retries (`Retry-After` included) and `Assets.WaitForDecision`'s checks. Once it passes, the call returns `sdk/timeout` and makes no further attempt, and a retry whose wait would reach it isn't made, so the last error is returned instead. A context deadline now bounds retries and `WaitForDecision` the same way.

`calmlenstest.MockServerClient`:

- implements `Assets.RetrieveByExternalID` and `Assets.RequestReview` as the API does. A report queues a pending review, sets the asset's `PendingReview` and records `asset.review-requested` with its `review-id` and `note` facts.
- gives its API key the ID `calmlenstest.MockAPIKeyID`, so events' `Actor.ID` and reviews' `DecidedBy.ID` are set as in production.
- `RequestFailure.Times` fails the next `Times` requests. `FailRequests` fails every matching request until `ClearFailures`.
- `ServeURL(url, content, contentType)` makes a URL upload of that URL store the content and take its type from the content type, such as an image for `image/png`.
- matches image uploads against hash list entries by their exact bytes. A match takes its list's action, and a block match blocks the image with source `hash-list`. Images now get a `Content.PerceptualHash`, so `HashLists.AddEntry` with `AssetID` works in the mock.
- serves a public asset's placeholder whatever its decision, blocked included, as the CDN does.
- replays `Idempotency-Key` for decisions, hash list entries and review requests, as for uploads, and ignores it on endpoints the API doesn't run idempotently.
