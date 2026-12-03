---
"@calmlens/sdk": patch
"@calmlens/sdk-go": patch
---

JavaScript: an asset viewer whose image fails to load now shows the unavailable notice when refreshing returns the same signed URL, instead of waiting. Go: the mock's CDN serves URLs signed with its default key, which stands for full access.
