---
"@calmlens/sdk-java": minor
---

A reply's context items are now the earlier posts' assets, `ModerationContextItemParams.of(assetId)`, instead of their text and author: moderate each post as it arrives and reference the earlier ones by asset ID. CalmLens reads each referenced post's text and author from its asset, and a post whose content has been removed no longer counts. `ModerationContextItem` returns `getAssetId()` in place of `getText()` and `getAuthorId()`. The client sends the references as given, and CalmLens picks the ones it uses, so `ModerationContextParams.selectItems`, `USED_ITEMS` and `USED_CHARACTERS` are removed. A reference to an asset the project doesn't have fails with `ErrorCodes.CONTEXT_ASSET_NOT_FOUND` (`context/asset-not-found`), naming it in the `assetId` detail. `MockCalmLensServerClient` reads referenced posts from its own assets in the same way. This is a breaking change.
