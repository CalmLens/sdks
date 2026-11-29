---
"@calmlens/sdk-java": minor
---

Events no longer carry a copy of their asset: webhook deliveries, `events().list` and `CalmLensServerClient.toWebhookEventPayload` keep `getAssetId()`, `getAssetSequence()` and `getFacts()`, and `Event.getAsset()` and `WebhookEventPayload.getAsset()` are removed, with the `EventAsset`, `EventAssetUpload`, `EventAssetClassification`, `EventAssetModeration` and `EventAssetContent` models. To read an event's asset as it is now, call `client.events().retrieveAsset(event)` with an `Event` or a `WebhookEventPayload` (also on `client.async()`), which returns an empty `Optional`, without a request, for an event that isn't about an asset. Every asset has a new `getEventSequence()`: the `assetSequence` of its latest event when it was read, or 0 before its first. An event with a higher `assetSequence` happened after the state you retrieved. This is a breaking change.

`MockCalmLensServerClient` gives every asset it returns its current `eventSequence`, its events carry no asset state, and its `asset/duplicate-external-id` error now carries `details.assetId`, the asset that already holds the external ID, as the API's does.
