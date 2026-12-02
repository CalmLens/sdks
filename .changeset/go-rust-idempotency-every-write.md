---
"@calmlens/sdk-go": minor
"@calmlens/sdk-rust": minor
---

Every write honours an idempotency key: the Go and Rust mocks now replay a keyed request's first response, marked `Idempotent-Replayed`, for every POST, PUT, PATCH and DELETE, and refuse the same key on a different request with `idempotency/key-reused`, as CalmLens does; before, only uploads, decisions, review requests and hash list entries did. Rust's `RequestOptions::idempotency_key` is now sent with every write, not only POSTs, and a write with a key is retried like a read. When `EnsureLenses` (Go) or `ensure_lenses` (Rust) sends more than 100 new lenses, each request carries its own key, `<key>:chunk-<n>`, so the key can be at most 240 characters.
