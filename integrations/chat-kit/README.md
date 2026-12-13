# @calmlens/chat-kit

The moderation core the CalmLens chat integrations share (`stream-chat`, `sendbird`, `discord`, `telegram` and the live-stream ones). It isn't published: each integration depends on it as `file:../chat-kit`, and their Dockerfiles copy it in.

- `Moderator` checks a chat message's text and images with CalmLens in one call, within a timeout: it sends the author's ID, the conversation's earlier delivered messages as context (kept in memory), and an external ID, reuses the decision of a message checked before, and returns a `Verdict`: deliver or remove, and why (the decision, the author's CalmLens status, a failure, or nothing to check).
- `readModerationSettings` reads the shared `CALMLENS_*` environment variables.
- `penaltyUntil` says how long to mute or time out the author of a removed message.
- `Background` runs work after answering a platform, and `hmacSha256Hex` and `constantTimeEqual` check webhook signatures.

TypeScript source only, run by Bun. After changing it, run `bun install` in each integration to copy it in again.

```bash
cd integrations/chat-kit && bun install && bun run check && bun run test
```
