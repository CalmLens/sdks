---
"@calmlens/sdk-java": minor
"@calmlens/sdk-php": minor
---

Every request attempt now reports the time CalmLens spent on it, read from the `Server-Timing` header (its total, phases and whether it was a cold start), and the rest of the attempt's time, spent outside CalmLens. In Java, `RequestEvent` and `CalmLensException` have `getServerTiming()` and `getClientOverheadMs()`; in PHP, `onAttempt` events have `serverTiming` and `clientOverheadMs`, and `CalmLensException` has `serverTiming()` and `clientOverheadMs()`. Attempt log lines show the server time, its largest phases and the client overhead. Both are empty for timeouts, connection failures and mock clients.
