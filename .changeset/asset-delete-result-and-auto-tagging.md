---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

Breaking: `assets.delete` returns `{ asset }`, the asset in the trash with its `trashedAt`, or no asset once it is deleted for good, instead of nothing. Update code that relies on it returning nothing.

Assets have `autoTaggingStatus`: `pending`, `done`, `skipped` or `failed` when the asset asks for automatic tagging, otherwise null.

Every mock takes a `completeProcessing` option (`complete_processing` in Python, Ruby and Rust, `CompleteProcessing` in Go), which finishes queued uploads before it answers the next request. Uploads that ask for automatic tagging get fake tags and alt text once they are allowed. Mock sites accept `http://localhost:*` and `http://127.0.0.1:*` for any local port, and web-view app origins such as `capacitor://localhost`.
