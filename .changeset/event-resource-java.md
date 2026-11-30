---
"@calmlens/sdk-java": minor
---

Events name what they are about in one `resource`: `Event.getResource()` and `WebhookEventPayload.getResource()` return an `Optional<EventResource>`, empty for an event about no resource, with `getKind()` (`EventResourceKind.ASSET`, `MEMBER` or `API_KEY`; a kind this SDK version doesn't know is `UNKNOWN`), `getId()` (an asset ID, a membership ID such as `mem_…` or an API key ID) and `getSequence()`, which increases with each event about that resource. They replace `getAssetId()` and `getAssetSequence()`. `CalmLensServerClient.isNewerAssetEvent(event, lastSequence)` is now `CalmLensServerClient.isNewerEvent(event, lastSequence)`: true for an event about no resource, when `lastSequence` is null, or when the event's `resource.sequence` is higher. `client.events().retrieveAsset(event)` retrieves the asset only for a resource of kind `asset`. `Asset.getEventSequence()` is now `Asset.getSequence()`, the `resource.sequence` of the asset's latest event. This is a breaking change.

`MockCalmLensServerClient` gives its events a `resource` of kind `asset` with the asset's next sequence, or none for `enqueueEvent` without an asset ID, and every asset it returns its current `sequence`.
