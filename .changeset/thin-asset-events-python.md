---
"@calmlens/sdk-python": patch
---

Events no longer carry a copy of their asset: webhook deliveries, `events.list` and `to_webhook_event_payload` keep `asset_id`, `asset_sequence` and `facts`, and drop `asset`. To read an event's asset as it is now, call `client.events.retrieve_asset(event)`, which returns `None` for an event that isn't about an asset. Every asset has a new `event_sequence`: the `asset_sequence` of its latest event when it was read, or 0 before its first. An event with a higher `asset_sequence` happened after the state you retrieved. The `EventAsset` type and its `EventAssetUpload`, `EventAssetClassification`, `EventAssetModeration` and `EventAssetContent` parts are removed. This is a breaking change.

`MockCalmLensServerClient.enqueue_event` no longer attaches the asset to the event; the event takes the asset's next `asset_sequence`. The mock's `asset/duplicate-external-id` error now carries `details["assetId"]`, the asset that already holds the external ID, as the API's does.
