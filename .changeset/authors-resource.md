---
"@calmlens/sdk": patch
"@calmlens/sdk-python": patch
"@calmlens/sdk-ruby": patch
"@calmlens/sdk-rust": patch
"@calmlens/sdk-java": patch
"@calmlens/sdk-go": patch
"@calmlens/sdk-php": patch
---

- Every server SDK has an `authors` resource: list a project's authors with their strikes and status, retrieve one by the `authorId` your uploads name, watch, suspend, ban or reinstate them with `update` (send `revision` to refuse the update if the author changed since you read it), and delete an author's record.
- The in-memory mocks keep authors too: an upload naming an `authorId` records its author, its blocked or purged uploads count as strikes, and a status change records an `author.status-changed` event.
