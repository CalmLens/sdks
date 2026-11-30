---
"@calmlens/sdk-php": minor
---

Events name what they are about in one `resource` field, which replaces `assetId` and `assetSequence`: a `CalmLens\Model\EventResource` with its `kind` (`EventResource::KIND_ASSET`, `KIND_MEMBER` or `KIND_API_KEY`), its `id` (an asset ID, a membership ID such as `mem_…`, or an API key ID) and its `sequence`, or `null` for an event about no resource. Webhook deliveries, `events->list` and `Webhooks::toPayload` use it, and `Webhooks::parseEvent` accepts resource kinds the SDK doesn't list yet. An asset's `eventSequence` is renamed `sequence`: the `resource->sequence` of its latest event when it was read. `Webhooks::isNewerAssetEvent` is renamed `Webhooks::isNewerEvent($event, $lastSequence)`, which is true for an event about no resource, a `null` `$lastSequence` or a higher `resource->sequence`. `events->retrieveAsset($event)` retrieves the asset only when the event's `resource` is an asset, and returns `null` otherwise. This is a breaking change.

`MockServerClient::enqueueEvent` still takes `assetId`: the event gets a `resource` of kind `asset` with the asset's next sequence, or a `null` `resource` without one. The `assetId` filter of `events->list` matches the event's `resource` ID.
