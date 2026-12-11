---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

- Upload presets are now uploaders, and each belongs to a site: the `uploadPresets` resource is `uploaders`, and `uploadPresetId` is `uploaderId` on assets, upload options and upload tokens. Sites hold the origins uploads are accepted from. API key grants use `uploaders:read` and `uploaders:write`.
