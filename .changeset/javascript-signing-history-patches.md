---
"@calmlens/sdk": minor
---

- `cdn.signAssetUrl` signs asset URLs locally with the client's API key, without a request. The CDN serves a signed URL while the key is active and has the Share assets permission for the asset's folder. The result has no `lastResponse`, and `signAssetUrl` from `calmlens/testing` signs with a fixed clock.
- `projectSettings.patch` changes only the settings you send, as a JSON merge patch. `policies.update` takes its `settings` as a merge patch too.
- `assets.retrieve` takes `waitFor: "decision"` and `waitTimeout` to wait for an asset's decision, and `assets.waitForDecision` uses them, so it answers as soon as the decision is made. A request waiting this way isn't cut off by `timeoutMs`.
- `events.list` takes `since` to start the feed at a time.
- `classification.moderation.history` (`AssetHistoryEntry`) replaces `manualReviews`. It lists the automated decision, joining the review queue, reports, reviewer decisions and content removal. `assets.requestReview` takes `reporterId`, and a report joining a waiting review resolves with that review and the report's own note.
- An upload's `context` lists posts the project has no asset for in `missingItems`, and fails with `context/content-not-retained` (replacing `context/asset-not-found`) for a post whose content isn't retained.
- `text.classify` names a text asset after its `externalId` when it has one and no `name` is given.
- `CalmLensError` has `idempotencyKey` and `externalId` from the failed call, to retry it or look the asset up.
- `generateCompactTestCode` in `calmlens/test-inputs` builds a short test code for fields too short for a full one. A test input instance's `qualifiers` are optional, `uncertain: true` makes a borderline instance, and the `link` preset paints an image with links.
- The `spam` category is included in policy settings and results.
