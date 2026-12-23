# CalmLens for Slack

A Slack app that checks each new or edited message, and its images, in the channels it's in, and
deletes the ones your CalmLens policy blocks. CalmLens can run it for you: connect Slack on your
project's Integrations page. This package is the same app to run on your own server, in one workspace.

## How it works

1. Slack posts `message` events to `/slack/events`. The app verifies Slack's signature, answers at
   once and checks the message afterwards.
2. Text and images go to CalmLens as one asset, with:
   - `authorId`, the Slack user ID;
   - `externalId` `slack:<workspace ID>:<channel ID>:<message ts>` and the message's link;
   - the channel's or thread's recent messages as context.
3. A message whose decision you remove is deleted, with its image files.
4. With `SLACK_LOG_CHANNEL_ID` set, it reports removals and messages waiting for review there.

Slack lets a bot delete only its own messages, so the app deletes with the token of a **workspace
admin or owner** who installs it. If that person stops being an admin, install it again as another.

## Set up

1. Create an app at <https://api.slack.com/apps> **From a manifest**, using `manifest.json` with your
   server's address in `request_url`.
2. Install it to your workspace as an admin or owner. Copy the **Signing Secret**, the **Bot User
   OAuth Token** and the **User OAuth Token** into `.env` (see `.env.example`).
3. Run it from the repository root:

   ```bash
   docker build -f integrations/slack/Dockerfile -t calmlens-slack .
   docker run -d --restart unless-stopped -p 3000:3000 --env-file integrations/slack/.env calmlens-slack
   ```

4. Invite the app to each channel it should check, and to the log channel: `/invite @CalmLens`.

## Develop

```bash
bun install
bun run check
bun run test
```
