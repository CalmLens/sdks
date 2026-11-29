---
"@calmlens/sdk-go": patch
"@calmlens/sdk-rust": patch
"@calmlens/sdk-ruby": patch
"@calmlens/sdk-java": patch
---

The attempt hook (`OnAttempt`, `on_attempt`, `on_request`, `RequestListener`) and the logger now name a text classify call's requests `text.classify`, the name the mock's request failures take, instead of `assets.classify`.
