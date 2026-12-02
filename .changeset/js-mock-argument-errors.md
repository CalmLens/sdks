---
"@calmlens/sdk": patch
---

`createMockApiKey` throws `sdk/invalid-argument`, naming the grant, for a grant the API doesn't accept, such as an unknown action. `MockCalmLensServerClient` and `MockCalmLensAppClient` keep `maxRetries` at 0 when it is passed as `undefined`.
