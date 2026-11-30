---
"@calmlens/sdk": minor
---

Events name what they are about in one `resource`: `{ kind, id, sequence }`, or `null` for an event about no resource. `kind` is `"asset"`, `"member"` (a project membership, whose `id` is a membership ID such as `mem_…`) or `"api-key"`, and kinds added after your SDK version parse too. `sequence` increases with each event about that resource. It replaces `assetId` and `assetSequence`. `isNewerAssetEvent(event, lastSequence)` is now `isNewerEvent(event, lastSequence)`: `true` for an event about no resource, when `lastSequence` is `null` or `undefined`, or when `event.resource.sequence` is higher. `client.events.retrieveAsset(event)` retrieves the asset only for a resource of kind `asset`. An asset's `eventSequence` is now `sequence`, the `resource.sequence` of its latest event. This is a breaking change.

In `calmlens/testing`, `enqueueEvent({ assetId })` gives the event a `resource` with that asset's next `sequence`, and `resource: null` without one. `calmlens listen` forwards each resource's events in `resource.sequence` order. The `EventResource` and `EventResourceKind` types are exported.
