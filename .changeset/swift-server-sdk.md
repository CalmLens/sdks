---
"@calmlens/sdk-swift": minor
---

Swift server SDK. The Swift package adds `CalmLensServer`, a server client (`CalmLensServerClient`) for Vapor, Hummingbird and other server-side Swift apps on Linux and macOS. It covers every API resource with typed models, and also handles:

- Retries, timeouts and deadlines
- Pagination (`assets.iterate` and the other iterators)
- Uploads in parts
- Typed errors (`CalmLensError` with its `kind`)
- Signed upload and commenter tokens
- Signed CDN URLs
- Webhook verification (`Webhooks.parseEvent`)

`CalmLensTesting` adds `MockServerClient`, an offline in-memory API for tests.
