---
"@calmlens/sdk-go": minor
---

Events no longer carry a copy of their asset: webhook deliveries, `Events.List` and `ToWebhookEventPayload` keep `AssetID`, `AssetSequence` and `Facts`, and drop `Asset`. To read an event's asset as it is now, call `client.Events.RetrieveAsset(ctx, event)`, which returns nil for an event that isn't about an asset. Every `Asset` has a new `EventSequence`: the `AssetSequence` of its latest event when it was read, or 0 before its first. An event with a higher `AssetSequence` happened after the state you retrieved. The `EventAsset` type and its `EventAssetUpload`, `EventAssetClassification`, `EventAssetModeration` and `EventAssetContent` parts are removed. This is a breaking change.

In `calmlenstest`, `EnqueueEvent` no longer attaches the asset to the event; the event takes the asset's next `AssetSequence`. The mock's `asset/duplicate-external-id` error now carries `Details["assetId"]`, the asset that already holds the external ID, as the API's does.
