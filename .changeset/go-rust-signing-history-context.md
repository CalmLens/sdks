---
"@calmlens/sdk-go": minor
"@calmlens/sdk-rust": minor
---

Signed asset URLs are signed locally with the API key, with no request: Go's `CDN.SignAssetURL` no longer takes a context or request options, and its `SignedAssetURL` is the `URL` and `ExpiresAt`; Rust's `cdn().sign_asset_url` is no longer async. The CDN serves a signed URL while its key is active and may share the asset. The test helpers `calmlenstest.SignAssetURL` and `testing::sign_asset_url` sign at a fixed time, for exact test URLs.

Project settings can be changed field by field: Go's `ProjectSettings.Patch` takes a `ProjectSettingsPatch` whose fields are `Patch` values, and Rust's `project_settings().patch` takes a `PatchProjectSettings` with a `ProjectSettingsPatch` (with `HumanReviewPatch` and `RemoteUrlRulePatch`). Updating a policy takes a `PolicySettingsPatch` that changes only the categories and fields it names (Go's `UpdatePolicyOptions.Settings`, Rust's `UpdatePolicy::settings` with `PolicySettingsPatch::category`).

Listing events takes `Since`, a time in milliseconds to read events from instead of a cursor (Rust's `ListEvents::since`).

Waiting for a decision has CalmLens hold each request open until the decision is made, up to 30 seconds per request, instead of checking at intervals, so a decision is returned as soon as it is made. Retrieving an asset takes options whose wait-for and wait-timeout ask for that wait: Go's `RetrieveAssetOptions` with `WaitFor` and `WaitTimeout`, and Rust's `RetrieveAsset` with `wait_for(AssetWaitFor::Decision)` and `wait_timeout`.

An asset's moderation `History` replaces its manual reviews: each entry's type says whether the asset was moderated, sent for review, reported, decided or had its content removed, with when, by whom and the details of that step (Go's `AssetHistoryEntry`, Rust's `AssetHistoryEntry` with `AssetHistoryEntryType`, `AssetHistoryReason` and `AssetHistoryActor`). Deciding an asset takes the reviewer's categories (`Categories`, `DecideAsset::categories`), requesting a review takes a reporter ID (`ReporterID`, `RequestAssetReview::reporter_id`), and each report sends the new `asset.reported` event.

An asset's `Context` lists the earlier posts sent that the project doesn't have in its missing items (`MissingItems`, `missing_items`), instead of failing the upload. CalmLens now uses the most recent 10 earlier posts within 8,000 characters, and refuses a reference to a post whose content isn't retained with `context/content-not-retained`, which replaces `context/asset-not-found`.

Spam is a moderation category (Go's `CategorySpam`, Rust's `ClassificationCategory::Spam`).

Text classified without a name is named after its external ID, or `text` without one.

An error from a request sent with an `Idempotency-Key` carries that key (Go's `Error.IdempotencyKey`, Rust's `Error::idempotency_key`), and an upload's error carries the upload's key, also when one of its parts failed, and its external ID (`Error.ExternalID`, `Error::external_id`), so after a timeout you can repeat the write safely or look the asset up.

Test inputs: an instance's qualifiers are optional, an uncertain instance scores at the policy threshold, generating a compact test code (`GenerateCompactTestCode`, `generate_compact_test_code`) returns a 23-character code for short fields such as usernames, and a test image can declare the links it shows (`Detections.Links` and the `Link` preset; Rust's `TestDetections::links` and `TestInputPreset::Link`).

The mocks simulate a browser upload through an upload preset arriving (Go's `ReceivePresetUpload`, Rust's `MockServerClient::receive_preset_upload`), checking upload tokens as CalmLens does.
