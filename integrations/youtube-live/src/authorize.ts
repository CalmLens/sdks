import { optional, required } from "@calmlens/chat-kit";
import { authorize, TokenFile } from "@calmlens/live-chat";
import { SCOPES } from "./config.ts";

// Signs the bot's Google account in once and saves its tokens to YOUTUBE_TOKEN_FILE.
const env = process.env;
const file = new TokenFile(optional(env, "YOUTUBE_TOKEN_FILE") ?? ".data/youtube-tokens.json");
const { scope } = await authorize({
  client: {
    tokenUrl: optional(env, "YOUTUBE_TOKEN_URL") ?? "https://oauth2.googleapis.com/token",
    clientId: required(env, "YOUTUBE_CLIENT_ID"),
    clientSecret: required(env, "YOUTUBE_CLIENT_SECRET"),
  },
  authorizeUrl: optional(env, "YOUTUBE_AUTH_URL") ?? "https://accounts.google.com/o/oauth2/v2/auth",
  scopes: SCOPES,
  // A refresh token comes only with offline access, and again only when consent is asked.
  params: { access_type: "offline", prompt: "consent" },
  pkce: true,
  port: Number(optional(env, "AUTHORIZE_PORT") ?? 3000),
  hostname: optional(env, "AUTHORIZE_HOST") ?? "127.0.0.1",
  file,
});
process.stdout.write(`Saved the bot's tokens to ${file.path} (scopes: ${scope ?? "unknown"}).\n`);
