import { optional, required } from "@calmlens/chat-kit";
import { authorize, TokenFile } from "@calmlens/live-chat";
import { SCOPES } from "./config.ts";

// Signs the bot account in once and saves its tokens to TWITCH_TOKEN_FILE.
const env = process.env;
const authUrl = optional(env, "TWITCH_AUTH_URL") ?? "https://id.twitch.tv/oauth2/";
const file = new TokenFile(optional(env, "TWITCH_TOKEN_FILE") ?? ".data/twitch-tokens.json");
const { scope } = await authorize({
  client: {
    tokenUrl: new URL("token", authUrl).toString(),
    clientId: required(env, "TWITCH_CLIENT_ID"),
    clientSecret: required(env, "TWITCH_CLIENT_SECRET"),
  },
  authorizeUrl: new URL("authorize", authUrl).toString(),
  scopes: SCOPES,
  // Twitch otherwise signs in whoever is signed in to twitch.tv, without asking.
  params: { force_verify: "true" },
  port: Number(optional(env, "AUTHORIZE_PORT") ?? 3000),
  hostname: optional(env, "AUTHORIZE_HOST") ?? "127.0.0.1",
  file,
});
process.stdout.write(`Saved the bot's tokens to ${file.path} (scopes: ${scope ?? "unknown"}).\n`);
