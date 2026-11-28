---
"@calmlens/sdk-php": patch
---

Events no longer carry a copy of their asset: webhook deliveries, `events->list` and `Webhooks::toPayload` keep `assetId`, `assetSequence` and `facts`, and drop `asset`. To read an event's asset as it is now, call `$client->events->retrieveAsset($event)`, which returns `null` for an event that isn't about an asset. Every asset has a new `eventSequence`: the `assetSequence` of its latest event when it was read, or 0 before its first. An event with a higher `assetSequence` happened after the state you retrieved. `EventAsset` and its nested classes (`EventAssetUpload`, `EventAssetClassification`, `EventAssetModeration` and `EventAssetContent`) are removed. This is a breaking change.

`MockServerClient` gives every asset it returns its current `eventSequence`, and `enqueueEvent` no longer attaches an asset to the event. The mock's `asset/duplicate-external-id` error now carries `details['assetId']`, the asset that already holds the external ID, on upload and on update, as the API's does.
