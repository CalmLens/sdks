---
"@calmlens/sdk-python": minor
---

Events name what they are about in one `resource`: `Event.resource` and `WebhookEventPayload.resource` are an `EventResource`, or `None` for an event about no resource, with `kind` (`asset`, `member` or `api-key`; webhook parsing accepts kinds added later, and the `EventResourceKind` type lists the known ones), `id` (an asset ID, a membership ID such as `mem_…` or an API key ID) and `sequence`, which increases with each event about that resource. They replace `asset_id` and `asset_sequence`, and `to_webhook_event_payload` writes `resource` in their place. `is_newer_asset_event(event, last_sequence)` is now `is_newer_event(event, last_sequence)`: true for an event about no resource, when `last_sequence` is `None`, or when the event's `resource.sequence` is higher. `client.events.retrieve_asset(event)` retrieves the asset only for a resource of kind `asset`, and returns `None` otherwise. `Asset.event_sequence` is now `Asset.sequence`, the `resource.sequence` of the asset's latest event. This is a breaking change.

`MockCalmLensServerClient` gives its events a `resource` of kind `asset` with the asset's next sequence, or `None` for `enqueue_event` without an `asset_id`, and every asset it returns its current `sequence`. The `asset_id` filter of `events.list` matches events whose resource is that asset.
