---
"@calmlens/sdk-java": minor
"@calmlens/sdk-php": minor
---

Signed asset URLs are signed locally with the API key, with no request: Java's `cdn().signAssetUrl` and PHP's `$client->cdn->signAssetUrl` no longer take request options. The CDN serves a signed URL while its key is active and may share the asset. The test helpers `MockCalmLensServerClient.signAssetUrl` and `MockServerClient::signAssetUrl` sign at a fixed time, for exact test URLs.

Project settings can be changed field by field: Java's `projectSettings().patch` takes `ProjectSettingsPatchParams`, and PHP's `$client->projectSettings->patch` sends only the settings you name, where `null` returns a setting to its default. Updating a policy changes only the categories and fields it names (Java's `PolicySettingsPatchParams`; PHP's `settings` in `$client->policies->update`).

Listing events takes `since`, a time in milliseconds to read events from instead of a cursor (Java's `EventListParams.Builder.setSince`).

Waiting for a decision has CalmLens hold each request open until the decision is made, up to 30 seconds per request, instead of checking at intervals, so a decision is returned as soon as it is made. Retrieving an asset can ask for that wait: Java's `AssetRetrieveParams` with `setWaitFor(AssetWaitFor.DECISION)` and `setWaitTimeout`, and PHP's `waitFor` and `waitTimeout` in `$client->assets->retrieve`.

An asset's moderation `history` replaces its manual reviews: each entry's type says whether the asset was moderated, sent for review, reported, decided or had its content removed, with when, by whom and the details of that step (Java's `AssetHistoryEntry`, PHP's `AssetHistoryEntry`). Deciding an asset takes the reviewer's `categories`, requesting a review takes a `reporterId`, and each report sends the new `asset.reported` event.

An asset's context lists the earlier posts sent that the project doesn't have in its missing items (Java's `getMissingItems()`, PHP's `missingItems`), instead of failing the upload. CalmLens now uses the most recent 10 earlier posts within 8,000 characters, and refuses a reference to a post whose content isn't retained with `context/content-not-retained`, which replaces `context/asset-not-found`.

Spam is a moderation category (Java's `ModerationCategory.SPAM`, PHP's `Category::SPAM`).

Text classified without a name is named after its external ID, or `text` without one.

An error from a request sent with an `Idempotency-Key` carries that key (Java's `CalmLensException.getIdempotencyKey()`, PHP's `CalmLensException::idempotencyKey()`), and an upload's error carries the upload's key and its external ID (`getExternalId()`, `externalId()`), so after a timeout you can repeat the write safely or look the asset up.

Test inputs: an instance's qualifiers are optional, an uncertain instance scores at the policy threshold, generating a compact test code (`generateCompactTestCode`) returns a 23-character code for short fields such as usernames, and a test image can declare the links it shows (Java's `Detections.withLinks` and `TestInputs.LINK`; PHP's `'links' => true` detection and the `link` preset).

The mocks simulate a browser upload through an upload preset arriving (`receiveBrowserUpload`), checking upload tokens as CalmLens does.
