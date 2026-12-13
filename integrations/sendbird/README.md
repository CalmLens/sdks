# CalmLens for Sendbird

Moderates [Sendbird Chat](https://sendbird.com/) messages with [CalmLens](https://calmlens.com). A small service you host receives Sendbird's message webhooks, checks each message's text and image files with CalmLens, and deletes the ones your policy blocks, optionally muting their author.

Sendbird documents no hook that holds a message until an outside service decides, so messages are checked **just after they're delivered**: members can see a message for the second or two its check takes. If you send messages from your own backend, you can check them before sending instead, with the [CalmLens SDK](https://calmlens.com/docs/guides/moderate-comments).

## How it works

Sendbird sends `group_channel:message_send`, `open_channel:message_send` and the matching `message_update` webhooks. For each, the service answers at once, as Sendbird asks, then:

1. checks the message's text, or its file when the file is an image, sending
   - `authorId`: the Sendbird user ID, so CalmLens [author records and rules](https://calmlens.com/docs/guides/authors) count strikes,
   - `context`: the channel's (or the thread's) last `CALMLENS_CONTEXT_MESSAGES` delivered messages, kept in memory, so a reply is read in its [conversation](https://calmlens.com/docs/guides/threaded-moderation),
   - `externalId`: `sendbird:<application ID>:<message ID>`;
2. deletes the message, with its file, when its decision is in `CALMLENS_REMOVE_DECISIONS`, or when CalmLens has suspended or banned its author;
3. with `SENDBIRD_MUTE_SECONDS` set, mutes the author in that channel: for that long after a removed message, until the end of a CalmLens suspension, or permanently for a CalmLens ban.

A check that fails or runs past `CALMLENS_TIMEOUT_MS` leaves the message (`CALMLENS_FAILURE_MODE=open`, the default) or deletes it (`closed`). Edits are checked like new messages.

## Run it

You need a CalmLens API key that can upload assets, with its project ID, and your Sendbird application ID and **master** API token: Sendbird signs webhooks with it, and secondary tokens can't check them.

```bash
# From the root of this repository
cp sendbird/.env.example sendbird/.env   # then fill it in
docker build -f integrations/sendbird/Dockerfile -t calmlens-sendbird .
docker run --env-file integrations/sendbird/.env -p 3000:3000 calmlens-sendbird
```

Or run it with [Bun](https://bun.sh): `cd integrations/sendbird && bun install && bun --env-file=.env src/server.ts`.

Serve it over HTTPS at a public URL. In the Sendbird dashboard, under **Settings > Chat > Webhooks**, set the URL to `https://<your host>/sendbird/webhook` and turn on the `message_send` and `message_update` events for group and open channels. `GET /health` answers when it's running.

## Settings

| Variable                                        | Default                                        |                                                                                                                                     |
| ----------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `CALMLENS_API_KEY`, `CALMLENS_PROJECT_ID`       | Required                                       | The CalmLens API key and its project.                                                                                               |
| `SENDBIRD_APPLICATION_ID`, `SENDBIRD_API_TOKEN` | Required                                       | The application and its master API token.                                                                                           |
| `SENDBIRD_MUTE_SECONDS`                         | `0`                                            | Mute the author of a removed message for this long. 0 doesn't mute.                                                                 |
| `SENDBIRD_API_BASE_URL`                         | `https://api-<application ID>.sendbird.com/v3` |                                                                                                                                     |
| `CALMLENS_TIMEOUT_MS`                           | `15000`                                        | How long one message's check may take, from 100 to 60,000.                                                                          |
| `CALMLENS_FAILURE_MODE`                         | `open`                                         | `open` leaves, `closed` deletes a message CalmLens couldn't check.                                                                  |
| `CALMLENS_REMOVE_DECISIONS`                     | `age-restricted,blocked,purged`                | Decisions that delete a message. A chat can't show content only to age-checked members, so age-restricted messages are deleted too. |
| `CALMLENS_CONTEXT_MESSAGES`                     | `5`                                            | Earlier messages sent as context, 0 to 20. With 0 the service keeps no text in CalmLens.                                            |
| `CALMLENS_MODERATE_IMAGES`                      | `true`                                         | Check image files as well as text.                                                                                                  |
| `CALMLENS_UPLOADER_ID`                          | None                                           | An [uploader](https://calmlens.com/docs/guides/uploaders) whose moderation policy and folder apply.                                 |
| `PORT`                                          | `3000`                                         |                                                                                                                                     |

## Limits

- Messages are checked after delivery, as above. Sendbird's own profanity filter and image moderation, if you use them, still run first.
- Context is kept in memory, so it restarts empty after a restart and isn't shared between instances.
- Files other than images, such as video and documents, aren't checked.

## Development

```bash
cd integrations/sendbird && bun install && bun run check && bun run test
```
