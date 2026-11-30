---
"@calmlens/sdk-php": minor
---

A reply's `context['items']` are now the earlier posts' assets, `['assetId' => ...]`, instead of their text and author: moderate each post as it arrives and reference the earlier ones by asset ID. CalmLens reads each referenced post's text and author from its asset, and a post whose content has been removed no longer counts. Assets' context items return `assetId` in place of `text` and `authorId`. The SDK sends the references as given, and CalmLens picks the ones it uses, so `CalmLens\ModerationContext` (`select`, `USED_ITEMS` and `USED_CHARACTERS`) is removed. A reference to an asset the project doesn't have fails with `ErrorCodes::CONTEXT_ASSET_NOT_FOUND` (`context/asset-not-found`), naming it in `details['assetId']`. `MockServerClient` reads referenced posts from its own assets in the same way. This is a breaking change.
