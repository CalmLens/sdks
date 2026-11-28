---
"@calmlens/sdk-ruby": patch
---

Events no longer carry a copy of their asset: webhook deliveries, `events.list` and `CalmLens.to_webhook_event_payload` keep `asset_id`, `asset_sequence` and `facts`, and drop `asset`. To read an event's asset as it is now, call `client.events.retrieve_asset(event)`, which returns `nil` for an event that isn't about an asset. Every asset has a new `event_sequence`: the `asset_sequence` of its latest event when it was read, or 0 before its first. An event with a higher `asset_sequence` happened after the state you retrieved. `CalmLens::Event::Asset` and its nested classes are removed. This is a breaking change.

`CalmLens::MockServerClient` gives every asset it returns its current `event_sequence`, and `enqueue_event` no longer attaches an asset to the event. The mock's `asset/duplicate-external-id` error now carries `details['assetId']`, the asset that already holds the external ID, on upload and on update, as the API's does.
