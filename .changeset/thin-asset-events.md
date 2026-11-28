---
"@calmlens/sdk": patch
---

Events no longer carry a copy of their asset: webhook deliveries, `events.list` and `toWebhookEventPayload` keep `assetId`, `assetSequence` and `facts`, and drop `asset`. To read an event's asset as it is now, call `client.events.retrieveAsset(event)`, which resolves to `null` for an event that isn't about an asset. Every asset has a new `eventSequence`: the `assetSequence` of its latest event when it was read, or 0 before its first. An event with a higher `assetSequence` happened after the state you retrieved. The `EventAsset` type is removed. This is a breaking change.
