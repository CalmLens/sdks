---
"@calmlens/sdk": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-php": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-swift": minor
---

Rename bundle parts to sub-assets. Pass `subAssets` to `createBundle` (`SubAssets` in Go, `sub_assets` in Python, Ruby and Rust) and use the corresponding `BundleSubAsset` types. Update error handling from `bundle/too-many-parts` to `bundle/too-many-sub-assets` and from `bundle/part-field-not-allowed` to `bundle/sub-asset-field-not-allowed`. Multipart uploads still use parts.
