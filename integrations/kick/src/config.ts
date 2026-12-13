import { integer, optional, required, SettingsError } from "@calmlens/chat-kit";
import { type LiveSettings, readLiveSettings } from "@calmlens/live-chat";

export interface KickConfig extends LiveSettings {
  clientId: string;
  clientSecret: string;
  /** The bot account's first refresh token; later ones are kept in the token file. */
  refreshToken: string | undefined;
  tokenFile: string;
  /** The channels to moderate, by slug. The bot account must moderate each one. */
  channels: string[];
  /** The port Kick's webhooks reach, behind your HTTPS proxy or tunnel. */
  port: number;
  /** The path of the webhook URL set in the Kick app's settings. */
  webhookPath: string;
  apiUrl: string;
  authUrl: string;
}

export const readConfig = (env: Record<string, string | undefined>): KickConfig => {
  const channels = required(env, "KICK_CHANNELS")
    .split(",")
    .map((channel) => channel.trim().toLowerCase())
    .filter(Boolean);
  if (channels.length === 0) throw new SettingsError("KICK_CHANNELS", "names no channel");
  if (channels.length > 50) throw new SettingsError("KICK_CHANNELS", "names more than 50 channels");
  return {
    ...readLiveSettings(env),
    clientId: required(env, "KICK_CLIENT_ID"),
    clientSecret: required(env, "KICK_CLIENT_SECRET"),
    refreshToken: optional(env, "KICK_REFRESH_TOKEN"),
    tokenFile: optional(env, "KICK_TOKEN_FILE") ?? ".data/kick-tokens.json",
    channels,
    port: integer(env, "PORT", 3000, { min: 1, max: 65_535 }),
    webhookPath: optional(env, "KICK_WEBHOOK_PATH") ?? "/kick/webhook",
    apiUrl: optional(env, "KICK_API_URL") ?? "https://api.kick.com/public/v1/",
    authUrl: optional(env, "KICK_AUTH_URL") ?? "https://id.kick.com/oauth/",
  };
};

/** The bot account's scopes: who it is, deleting messages and bans. */
export const SCOPES = ["user:read", "moderation:chat_message:manage", "moderation:ban"] as const;
