---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

A test input can ask for a human review: `review` with a `reason` of `sampled` or `uncertain` puts the asset in the review queue with that reason, whatever its decision, so you can test an allowed asset that waits for review. A new preset, `pendingReview` (named in each SDK's style), is an allowed input waiting as a sampled review. Go adds `TestInput.Review` (`TestReview`, `TestReviewSampled`, `TestReviewUncertain`), Rust `TestInput::review` (`TestReview`, `TestReviewReason`), Java a `review` component with `withReview` (`TestInput.Review`, `TestInput.ReviewReason`), and Python `SignedTestReview`.
