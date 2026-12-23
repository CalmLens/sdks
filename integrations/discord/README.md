# CalmLens for Discord

A Discord bot that moderates your server's messages and images with [CalmLens](https://calmlens.com). It reads each new or edited message, checks its text and image attachments, deletes the ones your policy blocks, and can time out their author and report to a log channel. You host it yourself.

Discord has no hook that holds a message for an outside check (AutoMod only runs Discord's own rules), so the bot checks messages **just after they're posted**: members can see a message for the second or two its check takes. Keep AutoMod on for anything you want stopped before it appears.

## How it works

For every message in a server the bot can read, except those from bots, webhooks and members with an exempt role, the bot:

1. checks the text and image attachments with CalmLens, sending
   - `authorId`: the Discord user ID, so CalmLens [author records and rules](https://calmlens.com/docs/guides/authors) count strikes,
   - `context`: the channel's (or thread's) last `CALMLENS_CONTEXT_MESSAGES` delivered messages, kept in memory, so a reply is read in its [conversation](https://calmlens.com/docs/guides/threaded-moderation),
   - `externalId` `discord:<message ID>` and the message's link, which reviewers see in CalmLens;
2. deletes the message when its decision is in `CALMLENS_REMOVE_DECISIONS`, or when CalmLens has suspended or banned its author;
3. unless `DISCORD_TIMEOUT_SECONDS` is 0, times the author out: for that long (10 minutes by default) after a removed message, until the end of a CalmLens suspension, or for Discord's longest timeout (28 days) for a CalmLens ban;
4. with `DISCORD_LOG_CHANNEL_ID` set, posts what it removed, and messages waiting for review in CalmLens, to that channel.

A message that mentions more than `DISCORD_MENTION_LIMIT` different people and roles is deleted without a check. With `DISCORD_CHECK_NAMES=true`, each member's display name is checked too when they post (one text check per name, repeated after a restart), and their messages are deleted while it breaks your policy.

Edits are checked like new messages. A check that fails or runs past `CALMLENS_TIMEOUT_MS` leaves the message (`CALMLENS_FAILURE_MODE=open`, the default) or deletes it (`closed`).

## Set up the bot

1. In the [Discord Developer Portal](https://discord.com/developers/applications), create an application, add a bot, and copy its token.
2. Under **Bot**, turn on the **Message Content Intent**. Discord asks verified bots (in 100 or more servers) to apply for it.
3. Invite the bot with the `bot` scope and the **View Channels**, **Read Message History**, **Manage Messages** and **Send Messages** permissions, plus **Moderate Members** unless you turn timeouts off. Its role must be above the roles of members it times out.

## Run it

```bash
# From the root of this repository
cp discord/.env.example discord/.env   # then fill it in
docker build -f integrations/discord/Dockerfile -t calmlens-discord .
docker run -d --restart unless-stopped --env-file integrations/discord/.env calmlens-discord
```

Or run it with [Bun](https://bun.sh): `cd integrations/discord && bun install && bun --env-file=.env src/server.ts`. The bot connects out to Discord, so it needs no public URL. Run one copy per bot token.

## Settings

| Variable                                  | Default                         |                                                                                                                                                                  |
| ----------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CALMLENS_API_KEY`, `CALMLENS_PROJECT_ID` | Required                        | The CalmLens API key and its project.                                                                                                                            |
| `DISCORD_TOKEN`                           | Required                        | The bot's token.                                                                                                                                                 |
| `DISCORD_TIMEOUT_SECONDS`                 | `600`                           | Time out the author of a removed message for this long, up to 28 days. 0 turns it off.                                                                           |
| `DISCORD_MENTION_LIMIT`                   | `20`                            | How many different people and roles a message may mention, up to 100. 0 sets no limit.                                                                           |
| `DISCORD_CHECK_NAMES`                     | `false`                         | Whether to check members' display names when they post.                                                                                                          |
| `DISCORD_LOG_CHANNEL_ID`                  | None                            | A channel for the bot's reports.                                                                                                                                 |
| `DISCORD_GUILD_IDS`                       | All                             | Comma-separated server IDs to moderate.                                                                                                                          |
| `DISCORD_CHANNEL_IDS`                     | All                             | Comma-separated channel IDs to moderate, with the threads in them.                                                                                               |
| `DISCORD_EXEMPT_ROLE_IDS`                 | None                            | Comma-separated role IDs, such as your moderators', whose messages aren't checked.                                                                               |
| `CALMLENS_TIMEOUT_MS`                     | `15000`                         | How long one message's check may take, from 100 to 60,000.                                                                                                       |
| `CALMLENS_FAILURE_MODE`                   | `open`                          | `open` leaves, `closed` deletes a message CalmLens couldn't check.                                                                                               |
| `CALMLENS_REMOVE_DECISIONS`               | `age-restricted,blocked,purged` | Decisions that delete a message. Discord can mark channels age-restricted, but the bot can't tell who's age-checked, so age-restricted messages are deleted too. |
| `CALMLENS_CONTEXT_MESSAGES`               | `5`                             | Earlier messages sent as context, 0 to 20. With 0 the bot keeps no text in CalmLens.                                                                             |
| `CALMLENS_MODERATE_IMAGES`                | `true`                          | Check image attachments as well as text.                                                                                                                         |
| `CALMLENS_UPLOADER_ID`                    | None                            | An [uploader](https://calmlens.com/docs/guides/uploaders) whose moderation policy and folder apply.                                                              |

## Limits

- Messages are checked after they're posted, as above.
- Only image attachments are checked: not embeds, stickers, files, voice or video.
- Context is kept in memory, so it restarts empty after a restart.
- One process serves every shard; very large bots may want sharding across processes, which this bot doesn't do.

## Development

```bash
cd integrations/discord && bun install && bun run check && bun run test
```
