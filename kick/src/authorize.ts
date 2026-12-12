import { optional, required } from "@calmlens/chat-kit";
import { authorize, TokenFile } from "@calmlens/live-chat";
import { SCOPES } from "./config.ts";

// Signs the bot account in once and saves its tokens to KICK_TOKEN_FILE.
const env = process.env;
const authUrl = optional(env, "KICK_AUTH_URL") ?? "https://id.kick.com/oauth/";
const file = new TokenFile(optional(env, "KICK_TOKEN_FILE") ?? ".data/kick-tokens.json");
const { scope } = await authorize({
  client: {
    tokenUrl: new URL("token", authUrl).toString(),
    clientId: required(env, "KICK_CLIENT_ID"),
    clientSecret: required(env, "KICK_CLIENT_SECRET"),
  },
  authorizeUrl: new URL("authorize", authUrl).toString(),
  scopes: SCOPES,
  pkce: true,
  port: Number(optional(env, "AUTHORIZE_PORT") ?? 3001),
  hostname: optional(env, "AUTHORIZE_HOST") ?? "127.0.0.1",
  file,
});
process.stdout.write(`Saved the bot's tokens to ${file.path} (scopes: ${scope ?? "unknown"}).\n`);
