---
"@calmlens/sdk-php": patch
---

`onAttempt` and the logger now name `text->classify` and `assets->classify` requests `text.classify` and `assets.classify`, the names `MockServerClient::failNextRequest` takes, instead of `assets.create`. A call with under a millisecond of its `deadlineMs` left now throws `sdk/timeout` instead of `sdk/invalid-argument`.
