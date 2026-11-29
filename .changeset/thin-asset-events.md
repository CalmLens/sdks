---
"@calmlens/sdk": minor
---

Events no longer carry a copy of their asset: webhook deliveries, `events.list` and `toWebhookEventPayload` keep `assetId`, `assetSequence` and `facts`, and drop `asset`. To read an event's asset as it is now, call `client.events.retrieveAsset(event)`, which resolves to `null` for an event that isn't about an asset. Every asset has a new `eventSequence`: the `assetSequence` of its latest event when it was read, or 0 before its first. An event with a higher `assetSequence` happened after the state you retrieved. The `EventAsset` type is removed. This is a breaking change.

`MockCalmLensAppClient` now throws `sdk/invalid-argument` for a `mockOptions.preset` key that an upload preset definition doesn't take, such as the earlier `requireToken`, `maxFileSizeInBytes`, `showDecisions` or a top-level `retainContent`, and names each such key, instead of ignoring it. The mock's `asset/duplicate-external-id` error now carries `details.assetId`, the asset that already holds the external ID, as the API's does.
