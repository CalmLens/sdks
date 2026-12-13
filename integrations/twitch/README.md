# CalmLens for Twitch

A self-hosted bot that moderates Twitch chat with [CalmLens](https://calmlens.com). It reads each
channel's chat over EventSub, checks every message against your CalmLens project's policy with the
messages before it as context, and deletes the ones your policy removes through Twitch's moderation
API. It can also time out or ban repeat offenders, and decide messages AutoMod holds.

Full guide: https://calmlens.com/docs/integrations/twitch

## Run it

1. Create an application at https://dev.twitch.tv/console with the redirect URL
   `http://localhost:3000/callback`, and make the bot's Twitch account a moderator of each channel
   (`/mod <bot>` in the channel's chat).
2. Copy `.env.example` to `.env` and fill it in.
3. Sign in as the bot account once: `docker compose run --rm --service-ports authorize`, then open
   the link it prints. (Without Docker: `bun install && bun run authorize`.)
4. Start the bot: `docker compose up -d` (without Docker: `bun run start`).

The bot keeps its rotating Twitch tokens in `TWITCH_TOKEN_FILE` (the `tokens` volume in Docker).
Set `CALMLENS_DRY_RUN=true` to watch what it would do in the logs before it acts.

## Develop

```sh
bun install
bun run check
bun run test
```
