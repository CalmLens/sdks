---
"@calmlens/sdk-ruby": minor
---

Events name what they are about in one `resource`: `CalmLens::Event#resource` is a `CalmLens::Event::Resource`, or `nil` for an event about no resource, with `kind` (`asset`, `member` or `api-key`; webhook parsing accepts kinds added later), `id` (an asset ID, a membership ID such as `mem_…` or an API key ID) and `sequence`, which increases with each event about that resource. It replaces `asset_id` and `asset_sequence`, and webhook bodies and `CalmLens.to_webhook_event_payload` carry `resource` in place of `assetId` and `assetSequence`. `CalmLens.newer_asset_event?(event, last_sequence)` is now `CalmLens.newer_event?(event, last_sequence)`: true for an event about no resource, when `last_sequence` is `nil`, or when the event's `resource.sequence` is higher. `client.events.retrieve_asset(event)` retrieves the asset only for a resource of kind `asset`, and returns `nil` otherwise. `Asset#event_sequence` is now `Asset#sequence`, the `resource.sequence` of the asset's latest event. This is a breaking change.

`CalmLens::MockServerClient` gives its events a `resource` of kind `asset` with the asset's next sequence, or `nil` for `enqueue_event` without an `asset_id`, and every asset it returns its current `sequence`. `enqueue_event` no longer takes an `asset:`.
