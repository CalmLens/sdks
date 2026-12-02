---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

Mock decisions can set regional outcomes with `region(region, status, rule, category)` (`Region` in Go), reported in `classification.moderation.regions` as the API reports them. The mock CDN applies them for the viewer's region claim in the jurisdictions the project serves, as the CDN does: a region where the asset is blocked or purged returns `403` with `asset/not-available`, one where it is age-restricted needs `ageConfirmed`, and an asset whose outcome depends on the region needs a region claim (`viewer/region-required`). Display info reports the same availability.
