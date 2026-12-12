# CalmLens for Kick

A self-hosted bot that moderates Kick chat with [CalmLens](https://calmlens.com). Kick sends each
chat message to the bot's webhook; the bot checks its signature, checks the message against your
CalmLens project's policy with the messages before it as context, and deletes the ones your policy
removes through Kick's public API. It can also time out or ban repeat offenders.

Full guide: https://calmlens.com/docs/integrations/kick

## Run it

1. Create an app at https://kick.com/settings/developer with the redirect URL
   `http://localhost:3001/callback`, enable webhooks and set the webhook URL to
   `https://<your bot's host>/kick/webhook`. Make the bot's Kick account a moderator of each
   channel.
2. Copy `.env.example` to `.env` and fill it in.
3. Sign in as the bot account once: `docker compose run --rm --service-ports authorize`, then open
   the link it prints. (Without Docker: `bun install && bun run authorize`.)
4. Start the bot: `docker compose up -d` (without Docker: `bun run start`), behind HTTPS. It
   subscribes the app's webhook to each channel's chat when it starts.

Set `CALMLENS_DRY_RUN=true` to watch what it would do in the logs before it acts.

## Develop

```sh
bun install
bun run check
bun run test
```
