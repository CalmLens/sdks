---
"@calmlens/sdk-python": minor
---

A reply's `context["items"]` are now the earlier posts' assets, `{"asset_id": ...}`, instead of their text and author: moderate each post as it arrives and reference the earlier ones by asset ID. CalmLens reads each referenced post's text and author from its asset, and a post whose content has been removed no longer counts. `ModerationContextItem` has `asset_id` in place of `text` and `author_id`. The SDK sends the references as given, and CalmLens picks the ones it uses, so `select_moderation_context_items`, `MODERATION_CONTEXT_USED_ITEMS` and `MODERATION_CONTEXT_USED_CHARACTERS` are removed. A reference to an asset the project doesn't have raises `context/asset-not-found`, naming it in `details["assetId"]`. In `calmlens.testing`, the mock reads referenced posts from its own assets in the same way. This is a breaking change.
