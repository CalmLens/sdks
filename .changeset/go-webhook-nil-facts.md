---
"@calmlens/sdk-go": patch
---

- `ToWebhookEventPayload` now normalizes nil `Event.Facts` to `[]` instead of `null`, so payloads built from Go `Event` structs verify cleanly with `ParseWebhookEvent` and `VerifyWebhookRequest`.
- Updated the `PolicySettings.CategorySettings` comment to reflect all nine categories.
