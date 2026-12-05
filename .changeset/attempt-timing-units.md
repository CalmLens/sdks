---
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-php": minor
---

Every time an attempt hook reports now uses one unit. Python's `RequestAttempt` and Ruby's `on_request` event have `delay_ms` and `duration_ms` in milliseconds, like `client_overhead_ms` and `server_timing.total_ms` (previously `delay` and `duration` in seconds). PHP's `onAttempt` array has `durationMs` (previously `duration`). Java reports every time as a `java.time.Duration`, like `RequestEvent.getDuration()`: `ServerTiming.getTotal()` and `getPhases()` (previously `getTotalMs()` and milliseconds), and `getClientOverhead()` on `RequestEvent` and `CalmLensException` (previously `getClientOverheadMs()`).
