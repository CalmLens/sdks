---
"@calmlens/sdk": minor
---

Every write honours an idempotency key. The `calmlens/testing` mock now replays a keyed request's first response, marked `Idempotent-Replayed`, for every POST, PUT, PATCH and DELETE, and refuses the same key on a different request with `idempotency/key-reused`, as CalmLens does. Before, only uploads, decisions, review requests and hash list entries did. A write with an `idempotencyKey` request option is retried like a read. When `ensureLenses` sends more than 100 new lenses, each request carries its own key, `<key>:chunk-<n>`, so the key can be at most 240 characters.

`generateMediaTestCode` and `MEDIA_TEST_SIGNALS` are now exported from `calmlens/test-inputs`, next to the other test input helpers; `calmlens/testing` still exports them. `MockDatabaseStorage` now requires its folder methods (`createFolder`, `updateFolder`, `getFolder`, `listFolders` and `deleteFolder`), so `client.databaseStorage.getFolder(id)` type-checks under `strict`.
