---
"@calmlens/sdk-go": minor
---

Events name what they are about in one `Resource`: `Event.Resource` is a `*calmlens.EventResource`, nil for an event about no resource, with `Kind` (`calmlens.EventResourceKindAsset`, `EventResourceKindMember` or `EventResourceKindAPIKey`; a kind added after your SDK version parses too), `ID` (an asset ID, a membership ID such as `mem_…` or an API key ID) and `Sequence`, which increases with each event about that resource. It replaces `AssetID` and `AssetSequence`. `calmlens.IsNewerAssetEvent(event, lastSequence)` is now `calmlens.IsNewerEvent(event, lastSequence)`: true for an event about no resource, when `lastSequence` is 0, or when the event's `Resource.Sequence` is higher. `client.Events.RetrieveAsset(ctx, event)` retrieves the asset only for a resource of kind asset. `Asset.EventSequence` is now `Asset.Sequence`, the `Resource.Sequence` of the asset's latest event. This is a breaking change.

In `calmlenstest`, `EnqueueEvent` gives an event with a `Resource` that resource's next `Sequence`, and leaves one without a `Resource` about no resource. Every asset the mock returns has its current `Sequence`.
