---
"@calmlens/sdk-java": minor
"@calmlens/sdk-php": minor
---

Every write honours an idempotency key: the Java and PHP mocks now replay a keyed request's first response, marked `Idempotent-Replayed`, for every POST, PUT, PATCH and DELETE, and refuse the same key on a different request with `idempotency/key-reused`, as CalmLens does; before, only uploads, decisions, review requests and hash list entries did. A write with a key is retried like a read. `ensureLenses` sends each of several requests with its own key, `<key>:chunk-<n>`, so its key can be at most 240 characters when it sends more than 100 new lenses.
