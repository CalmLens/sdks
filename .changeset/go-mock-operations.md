---
"@calmlens/sdk-go": minor
---

Add `calmlenstest.Operations()`, which lists the operation names `RequestFailure.Operation` accepts, such as `assets.uploadPart` for the parts an upload is split into. The client's `OnAttempt` hook reports those part requests under the calling method, such as `assets.classify`.
