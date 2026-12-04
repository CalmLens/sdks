---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

`requestReview` accepts a report on an asset whose moderation hasn't finished, including one still uploading or whose processing failed, as the API now does. The first report answers with a new review and records `asset.reported`; further reports before the decision return the same review. The review joins the queue, with `pendingReview` and `asset.review-requested`, once the decision lands. The mocks behave the same way, and `asset/not-reviewable` no longer has a `not-moderated` reason.
