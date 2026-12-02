---
"@calmlens/sdk": patch
"@calmlens/sdk-python": patch
"@calmlens/sdk-ruby": patch
"@calmlens/sdk-rust": patch
"@calmlens/sdk-java": patch
"@calmlens/sdk-go": patch
"@calmlens/sdk-php": patch
---

The mock CDN withholds an asset that is still being moderated (queued or processing) while the project's `blockUnmoderatedAssets` setting is on, as the CDN does: its content returns `403` with `asset/not-available`, and its display info reports it unavailable. With the setting off, it is served before its decision.
