---
"@calmlens/sdk": minor
---

Every request attempt now reports `serverTiming` (the time CalmLens spent on the request, with its phases, from the `Server-Timing` header) and `clientOverheadMs` (the rest of the attempt's time, spent outside CalmLens), in `onAttempt`, on `CalmLensError` for the final attempt and in debug logs. Both are `null` for timeouts, connection failures and mock clients. New `calmlens ping` command times round trips to the API's health check, without an API key.
