---
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
---

Signed asset URLs are signed locally with the API key, with no request: Python's `cdn.sign_asset_url` stays synchronous on `AsyncCalmLensServerClient`, and Ruby's `cdn.sign_asset_url` sends nothing. The CDN serves a signed URL while its key is active and may share the asset. The test helpers `calmlens.testing.sign_asset_url` and `CalmLens::MockServerClient.sign_asset_url` sign at a fixed time, for exact test URLs.

Project settings can be changed field by field with `project_settings.patch`, a JSON merge patch (Python's `PublicProjectSettingsPatch` with `RemoteUrlRulePatch`). Updating a policy sends its settings as a merge patch that changes only the categories and fields it names.

Listing events takes `since`, a time in milliseconds to read events from instead of a cursor.

Waiting for a decision has CalmLens hold each request open until the decision is made, up to 30 seconds per request, instead of checking at intervals, so a decision is returned as soon as it is made. `assets.retrieve` takes `wait_for="decision"` and `wait_timeout` (Ruby's `wait_for: 'decision'` and `wait_timeout:`) to ask for that wait.

An asset's moderation history replaces its manual reviews: each entry says whether the asset was moderated, sent for review, reported, decided or had its content removed, with when, by whom and the details of that step. Deciding an asset takes the reviewer's categories (Python's `ModerationCategory` values), requesting a review takes a reporter ID, and each report sends the new `asset.reported` event.

An asset's context lists the earlier posts sent that the project doesn't have in `missing_items`, instead of failing the upload, and refuses a reference to a post whose content isn't retained with `context/content-not-retained`, which replaces `context/asset-not-found`.

Spam is a moderation category.

Text classified without a name is named after its external ID, or `text` without one.

An upload's timeout carries the upload's `idempotencyKey` and `externalId` in its details, so you can repeat the write safely or look the asset up.

Test inputs: an instance's qualifiers are optional, an uncertain instance scores at the policy threshold, generating a compact test code (Python's `generate_compact_test_code`, Ruby's `TestInputs.generate_compact_code`) returns a 23-character code for short fields such as usernames, and a test image can declare the links it shows (`links` in its detections, `TEST_LINKS` and the `link` preset).

The mocks simulate a browser upload through an upload preset arriving (`receive_preset_upload`), checking upload tokens as CalmLens does, and their signed URLs need a key that may share the asset.
