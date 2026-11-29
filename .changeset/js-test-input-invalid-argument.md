---
"@calmlens/sdk": patch
---

`paintTestImage`, `generateTestTextCode` and `generateMediaTestCode` reject an invalid scenario, signal or key with an `sdk/invalid-argument` `CalmLensError`; for an invalid scenario, `details.path` names the offending field.
