---
"@calmlens/sdk-go": minor
"@calmlens/sdk-rust": minor
---

Every request attempt now reports the time CalmLens spent on it, read from the `Server-Timing` header (its total, phases and whether it was a cold start), and the rest of the attempt's time, spent outside CalmLens. In Go, `calmlens.Attempt` and `*calmlens.Error` have `ServerTiming` (a `*calmlens.ServerTiming` with `Total`, `Phases` and `Cold`) and `ClientOverhead` (a `*time.Duration`); in Rust, `AttemptEvent` has `server_timing` (an `Option<ServerTiming>` with `total`, `phases` and `cold`) and `client_overhead`, `Error` has `server_timing()` and `client_overhead()`, and `ServerTiming::parse` reads a header value. Attempt logs show the server time, its largest phases and the client overhead. Both are nil/`None` for timeouts, connection failures and mock clients.
