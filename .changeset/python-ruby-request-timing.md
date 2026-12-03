---
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
---

Every request attempt now reports the time CalmLens spent on it, read from the `Server-Timing` header (its total, phases and whether it was a cold start), and the rest of the attempt's time, spent outside CalmLens. In Python, `RequestAttempt` and `CalmLensError` have `server_timing` (a `ServerTiming` with `total_ms`, `phases` and `cold`) and `client_overhead_ms`; in Ruby, `on_request:` events have `server_timing:` and `client_overhead_ms:`, and `CalmLens::Error` has `server_timing` (a `CalmLens::ServerTiming`) and `client_overhead_ms`. Attempt log lines show the server time, its largest phases and the client overhead. Both are `None`/`nil` for timeouts, connection failures and mock clients.
