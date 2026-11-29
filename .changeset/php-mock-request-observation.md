---
"@calmlens/sdk-php": patch
---

`MockServerClient` takes `logger` and `onAttempt`, passed to its client, so tests can check the request log offline with the real operation names.
