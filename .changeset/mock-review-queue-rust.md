---
"@calmlens/sdk-rust": patch
---

In `calmlens::testing`, `assets().decide` now settles a review the asset is waiting for, as the API does for a decision made with an API key: `classification.moderation.pending_review` becomes `None`. A decision matching the asset's current status settles the waiting review and leaves the decision as it is, and is refused with `asset/decision-unchanged` only when no review is waiting. A context reference that isn't an asset ID is refused with `validation/invalid-request` (`validation/invalid-format` at `context.items.<index>.assetId`), as the API does, instead of `context/asset-not-found`.
