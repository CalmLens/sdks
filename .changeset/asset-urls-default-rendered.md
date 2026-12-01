---
"@calmlens/sdk": patch
"@calmlens/sdk-python": patch
"@calmlens/sdk-ruby": patch
"@calmlens/sdk-rust": patch
"@calmlens/sdk-java": patch
"@calmlens/sdk-go": patch
"@calmlens/sdk-php": patch
---

Asset URLs default to the `rendered` resource: `getAssetUrl` and `signAssetUrl` (and each SDK's equivalents) return a URL ending in `/rendered` when no resource is given, so it loads as it is, and sign it for `rendered`. A lens or transform given without a resource applies to the rendered file instead of being refused.
