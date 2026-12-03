---
"@calmlens/sdk": patch
"@calmlens/sdk-python": patch
"@calmlens/sdk-ruby": patch
"@calmlens/sdk-rust": patch
"@calmlens/sdk-java": patch
"@calmlens/sdk-go": patch
"@calmlens/sdk-php": patch
---

An asset that failed because its text is over the free upload limit has the failure reason `free-upload-text-limit`, which replaces `free-uploads-exhausted`. Rust's `AssetFailureReason::FreeUploadTextLimit`, Go's `AssetFailureReasonFreeUploadTextLimit`, Java's `AssetFailureReason.FREE_UPLOAD_TEXT_LIMIT` and PHP's `AssetClassification::FAILURE_REASON_FREE_UPLOAD_TEXT_LIMIT` replace the old names.
