---
"calmlens": minor
---

Four preview widgets, for React, Vue, Svelte, web components, SwiftUI, Jetpack Compose and React Native:

- `CalmLensChat` shows a conversation and message box on your own chat service, with held, covered and refused messages, voice messages, reactions and notes handled.
- `createThreadChat` runs `CalmLensChat` on a private thread: it signs the reader in, loads and pages the messages, sends new ones and follows live updates.
- `CalmLensReportDialog` asks what's wrong with a post, message or person.
- `CalmLensPhotoEditor` lets people add, remove and reorder profile photos.
- `CalmLensReviewQueue` lets your reviewers decide waiting content in your own admin pages.

`chatItemState`, `editorPhotoStatus` and `reviewQueueItem` turn a moderation decision or an asset into what those widgets show. The composer has a new `submitOnEnter` option.

The offline mock reads earlier posts from shared storage when it moderates a reply.
