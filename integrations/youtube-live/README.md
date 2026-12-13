# CalmLens for YouTube Live

A self-hosted bot that moderates YouTube live chat with [CalmLens](https://calmlens.com). It
reads a live chat through the YouTube Live Streaming API, checks every message (and Super Chat
comment) against your CalmLens project's policy with the messages before it as context, and
deletes the ones your policy removes. It can also time out or ban repeat offenders.

YouTube's API quota is tight (10,000 units a day by default; a poll costs 5, a deletion 20 and a
ban 200), so the bot spaces its polls to last the hours of live chat you plan for each day, keeps
a reserve for deleting and banning, and remembers what it spent across restarts.

Full guide: https://calmlens.com/docs/integrations/youtube-live

## Run it

1. In Google Cloud, enable the YouTube Data API v3 and create an OAuth client of type
   "Desktop app". Make the bot's Google account a moderator of the channel (or sign in as the
   channel itself).
2. Copy `.env.example` to `.env` and fill it in.
3. Sign in as the bot account once: `docker compose run --rm --service-ports authorize`, then
   open the link it prints. (Without Docker: `bun install && bun run authorize`.)
4. Start the bot: `docker compose up -d` (without Docker: `bun run start`).

Set `CALMLENS_DRY_RUN=true` to watch what it would do in the logs before it acts.

## Develop

```sh
bun install
bun run check
bun run test
```
