---
"@calmlens/sdk-go": minor
---

A reply's `Context.Items` are now the earlier posts' assets, `calmlens.ModerationContextItem{AssetID: question.ID}`, instead of their `Text` and `AuthorID`: moderate each post as it arrives and reference the earlier ones by asset ID. CalmLens reads each referenced post's text and author from its asset, and a post whose content has been removed no longer counts. The SDK sends the references as given, and CalmLens picks the ones it uses, so `calmlens.SelectModerationContextItems`, `ModerationContextUsedItems` and `ModerationContextUsedCharacters` are removed. A reference to an asset the project doesn't have fails with `calmlens.CodeContextAssetNotFound`, naming it in `Details["assetId"]`. In `calmlenstest`, the mock reads referenced posts from its own assets in the same way. This is a breaking change.
