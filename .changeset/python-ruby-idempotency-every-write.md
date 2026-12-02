---
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
---

Every write honours an idempotency key: the Python and Ruby mocks now replay a keyed request's first response, marked `Idempotent-Replayed`, for every POST, PUT, PATCH and DELETE, and refuse the same key on a different request with `idempotency/key-reused`, as CalmLens does; before, only uploads, decisions, review requests and hash list entries did. A write with a key is retried like a read. When `ensure_lenses` sends more than 100 new lenses, each request carries its own key, `<key>:chunk-<n>`, so the key can be at most 240 characters.

Ruby: the unused `CalmLens::CancelledError` and `CalmLens::SdkErrorCodes::CANCELLED` are removed; nothing raised them.
