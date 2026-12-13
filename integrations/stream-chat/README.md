# CalmLens for Stream Chat

Moderates [Stream Chat](https://getstream.io/chat/) messages with [CalmLens](https://calmlens.com) before anyone else sees them. A small service you host answers Stream's **Before Message Send** hook: CalmLens checks each message's text and image attachments, and a message your policy blocks is bounced back to its sender instead of being delivered.

It also takes Stream's ordinary webhook, to check edits (which the hook never sees), to remove a message the hook ran out of time on, and to flag borderline messages for Stream's review queue.

## How it works

| Stream sends              | When                      | The service                                                                                                                                                                                                                                                                                                             |
| ------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before Message Send hook  | Before a message is saved | Checks the text and image attachments within `CALMLENS_TIMEOUT_MS`. A message whose decision is in `CALMLENS_REMOVE_DECISIONS` is returned as an `error` message, which only its sender sees, with `STREAM_BLOCKED_TEXT`. Others are delivered with a `calmlens` custom field: `{ decision, pendingReview, assetIds }`. |
| `message.new` webhook     | After a message is saved  | Reuses the hook's decision (no second check) and flags the message when its decision is in `STREAM_FLAG_DECISIONS` or a CalmLens reviewer must look at it. A message the hook didn't decide in time is checked now and deleted if it must go.                                                                           |
| `message.updated` webhook | After an edit             | Checks the edited message and deletes it if it must go.                                                                                                                                                                                                                                                                 |

Each message is sent with:

- `authorId`: the Stream user ID, so CalmLens [author records and rules](https://calmlens.com/docs/guides/authors) count strikes. A message from an author CalmLens has suspended or banned is refused whatever it says.
- `context`: the channel's (or the thread's) last `CALMLENS_CONTEXT_MESSAGES` delivered messages, so a reply is read in its [conversation](https://calmlens.com/docs/guides/threaded-moderation). The service keeps them in memory, so context restarts empty after a restart and isn't shared between instances.
- `externalId`: `stream:<message id>`, so you can find the message's assets in CalmLens.

## Timeouts and failures

Stream waits 1.5 seconds for the hook by default (up to 5 with `before_message_send_hook_attempt_timeout_ms`) and **delivers the message if the hook fails or answers late**. The service therefore answers within `CALMLENS_TIMEOUT_MS` (1,200 ms by default), whatever happens:

- `CALMLENS_FAILURE_MODE=open` (the default) delivers a message CalmLens couldn't check in time. The `message.new` webhook then checks it and deletes it if it must go.
- `CALMLENS_FAILURE_MODE=closed` bounces it to its sender instead.

Raising Stream's timeout gives image checks more time: set `CALMLENS_TIMEOUT_MS` about 300 ms below it.

## Run it

You need a CalmLens API key that can upload assets, with its project ID, and your Stream app's key and secret.

```bash
# From the root of this repository
cp stream-chat/.env.example stream-chat/.env   # then fill it in
docker build -f integrations/stream-chat/Dockerfile -t calmlens-stream-chat .
docker run --env-file integrations/stream-chat/.env -p 3000:3000 calmlens-stream-chat
```

Or run it with [Bun](https://bun.sh): `cd integrations/stream-chat && bun install && bun --env-file=.env src/server.ts`.

Serve it over HTTPS at a public URL, then point Stream at it with a server-side Stream SDK:

```ts
await streamClient.updateAppSettings({
  before_message_send_hook_url: "https://calmlens-stream.example.com/stream/before-message-send",
  webhook_url: "https://calmlens-stream.example.com/stream/webhook",
});
```

Stream signs both with your API secret, which the service checks. `GET /health` answers when it's running.

## Settings

| Variable                                  | Default                         |                                                                                                                                       |
| ----------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `CALMLENS_API_KEY`, `CALMLENS_PROJECT_ID` | Required                        | The CalmLens API key and its project.                                                                                                 |
| `STREAM_API_KEY`, `STREAM_API_SECRET`     | Required                        | The Stream app's key and secret.                                                                                                      |
| `CALMLENS_TIMEOUT_MS`                     | `1200`                          | How long the hook may take, from 100 to 4,700.                                                                                        |
| `CALMLENS_FAILURE_MODE`                   | `open`                          | `open` delivers, `closed` bounces a message CalmLens couldn't check in time.                                                          |
| `CALMLENS_REMOVE_DECISIONS`               | `age-restricted,blocked,purged` | Decisions that keep a message out. A chat can't show content only to age-checked members, so age-restricted messages are refused too. |
| `CALMLENS_CONTEXT_MESSAGES`               | `5`                             | Earlier messages sent as context, 0 to 20. With 0 the service keeps no text in CalmLens.                                              |
| `CALMLENS_MODERATE_IMAGES`                | `true`                          | Check image attachments as well as text.                                                                                              |
| `CALMLENS_UPLOADER_ID`                    | None                            | An [uploader](https://calmlens.com/docs/guides/uploaders) whose moderation policy and folder apply.                                   |
| `STREAM_BLOCKED_TEXT`                     | A short explanation             | What the sender sees instead of their message.                                                                                        |
| `STREAM_FLAG_USER_ID`                     | None                            | The Stream user, such as a moderator account, who flags messages. Without it nothing is flagged.                                      |
| `STREAM_FLAG_DECISIONS`                   | `limited`                       | Delivered messages flagged for review. A pending CalmLens review always flags.                                                        |
| `PORT`                                    | `3000`                          |                                                                                                                                       |

## Limits

- Stream runs the hook only for new messages, and its docs don't say whether it runs for messages your own server sends; edits are checked after they're shown.
- The hook can't flag a message, since it isn't saved yet: flags are raised from the `message.new` webhook, which needs `STREAM_FLAG_USER_ID`.
- Only image attachments are checked. Files, video and links in attachments are not.

## Development

```bash
cd integrations/stream-chat && bun install && bun run check && bun run test
```
