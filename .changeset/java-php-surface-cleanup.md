---
"@calmlens/sdk-java": patch
"@calmlens/sdk-php": patch
---

Java drops the unused `OffPlatformLinks` model and `OffPlatformLinksParams` params, which no method took or returned. PHP adds `ServerClient::DEFAULT_CONNECT_TIMEOUT`, and its `UploadPart` type no longer requires `type`, which only an upload's first part sends.
