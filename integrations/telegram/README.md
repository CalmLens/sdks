# CalmLens for Telegram

A Telegram bot that moderates your groups' messages and images with [CalmLens](https://calmlens.com). It reads each new or edited group message, checks its text, caption and images, deletes the ones your policy blocks, and can restrict their author and report to a log chat. You host it yourself.

Telegram lets bots act only on messages already sent, so the bot checks messages **just after they're posted**: members can see a message for the second or two its check takes.

## How it works

For every message in a group or supergroup the bot reads, except those from bots, anonymous admins and users in `TELEGRAM_EXEMPT_USER_IDS`, the bot:

1. checks the text or caption, and the photo or image file, with CalmLens, sending
   - `authorId`: the Telegram user ID (or `chat:<id>` for a post on behalf of a channel), so CalmLens [author records and rules](https://calmlens.com/docs/guides/authors) count strikes,
   - `context`: the group's (or forum topic's) last `CALMLENS_CONTEXT_MESSAGES` delivered messages, kept in memory, so a reply is read in its [conversation](https://calmlens.com/docs/guides/threaded-moderation),
   - `externalId`: `telegram:<chat ID>:<message ID>`;
2. deletes the message when its decision is in `CALMLENS_REMOVE_DECISIONS`, or when CalmLens has suspended or banned its author;
3. with `TELEGRAM_RESTRICT_SECONDS` set, stops the author sending anything in a supergroup: for that long after a removed message, until the end of a CalmLens suspension, or permanently for a CalmLens ban;
4. with `TELEGRAM_LOG_CHAT_ID` set, reports each removal to that chat.

Images are downloaded by the bot and uploaded to CalmLens, since Telegram's file links contain the bot's token. Telegram lets bots download files up to 20 MB; larger ones aren't checked. A check that fails or runs past `CALMLENS_TIMEOUT_MS` leaves the message (`CALMLENS_FAILURE_MODE=open`, the default) or deletes it (`closed`).

## Set up the bot

1. Create a bot with [@BotFather](https://t.me/BotFather) and copy its token.
2. Add it to your group as an **admin** with the **Delete messages** right, plus **Ban users** if you restrict authors. Admin bots receive every message; otherwise turn off privacy mode with `/setprivacy` in BotFather and add the bot again.
3. Restricting authors needs a supergroup: Telegram turns a group into one when you change settings such as making its history visible.

## Run it

```bash
# From the root of this repository
cp telegram/.env.example telegram/.env   # then fill it in
docker build -f integrations/telegram/Dockerfile -t calmlens-telegram .
docker run -d --restart unless-stopped --env-file integrations/telegram/.env calmlens-telegram
```

Or run it with [Bun](https://bun.sh): `cd integrations/telegram && bun install && bun --env-file=.env src/server.ts`. The bot reads updates with long polling, so it needs no public URL, and it removes any webhook set for the token. Run one copy per bot token.

## Settings

| Variable                                  | Default                         |                                                                                                                                      |
| ----------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `CALMLENS_API_KEY`, `CALMLENS_PROJECT_ID` | Required                        | The CalmLens API key and its project.                                                                                                |
| `TELEGRAM_BOT_TOKEN`                      | Required                        | The bot's token.                                                                                                                     |
| `TELEGRAM_RESTRICT_SECONDS`               | `0`                             | Restrict the author of a removed message for this long, up to 366 days. 0 doesn't.                                                   |
| `TELEGRAM_LOG_CHAT_ID`                    | None                            | A chat for the bot's reports. The bot must be able to post there.                                                                    |
| `TELEGRAM_CHAT_IDS`                       | All                             | Comma-separated chat IDs to moderate.                                                                                                |
| `TELEGRAM_EXEMPT_USER_IDS`                | None                            | Comma-separated user IDs, such as your moderators', whose messages aren't checked.                                                   |
| `CALMLENS_TIMEOUT_MS`                     | `15000`                         | How long one message's check may take, from 100 to 60,000.                                                                           |
| `CALMLENS_FAILURE_MODE`                   | `open`                          | `open` leaves, `closed` deletes a message CalmLens couldn't check.                                                                   |
| `CALMLENS_REMOVE_DECISIONS`               | `age-restricted,blocked,purged` | Decisions that delete a message. A group can't show content only to age-checked members, so age-restricted messages are deleted too. |
| `CALMLENS_CONTEXT_MESSAGES`               | `5`                             | Earlier messages sent as context, 0 to 20. With 0 the bot keeps no text in CalmLens.                                                 |
| `CALMLENS_MODERATE_IMAGES`                | `true`                          | Check photos and image files as well as text.                                                                                        |
| `CALMLENS_UPLOADER_ID`                    | None                            | An [uploader](https://calmlens.com/docs/guides/uploaders) whose moderation policy and folder apply.                                  |

## Limits

- Messages are checked after they're posted, as above. Telegram lets bots delete messages for 48 hours.
- Stickers, video, voice and non-image files aren't checked.
- Updates are confirmed to Telegram as soon as they're read, so a message being checked when the bot stops isn't checked again. Context is kept in memory and restarts empty.

## Development

```bash
cd integrations/telegram && bun install && bun run check && bun run test
```
