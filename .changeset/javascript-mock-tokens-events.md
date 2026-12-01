---
"@calmlens/sdk": patch
---

`events.list` refuses `types` that aren't an array of event types with `sdk/invalid-argument` before sending, as the other SDKs do. `MockCalmLensAppClient` lets a token signed with `uploadTokens.sign` upload one asset, as CalmLens does: another upload with it fails with `upload-token/used`, and an upload that fails leaves it unused.
