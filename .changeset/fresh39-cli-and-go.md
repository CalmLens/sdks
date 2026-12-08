---
"@calmlens/sdk": patch
"@calmlens/sdk-go": patch
---

- `calmlens listen --secret` now reports that it is signing with `--secret` rather than `CALMLENS_WEBHOOK_SECRET`.
- Go `CDN.GetAssetInfo` now emits `Options.OnAttempt` telemetry with status, request ID, `ServerTiming`, and `ClientOverhead`, matching `CDN.Serve`.
- Updated Go `DetectedLink` and `DetectedLinkSourceText` comments to note that link detection also extracts links from plain-text assets.
