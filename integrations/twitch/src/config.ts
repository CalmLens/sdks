import { oneOf, optional, required, SettingsError } from "@calmlens/chat-kit";
import { type LiveSettings, readLiveSettings } from "@calmlens/live-chat";

/**
 * What the bot does with messages Twitch's AutoMod holds for review:
 * - `off`: nothing; the channel's moderators decide;
 * - `deny`: denies the ones CalmLens removes and leaves the rest to the moderators;
 * - `decide`: denies the ones CalmLens removes and allows the rest.
 */
export type AutoModMode = "off" | "deny" | "decide";

export interface TwitchConfig extends LiveSettings {
  clientId: string;
  clientSecret: string;
  /** The bot account's first refresh token; later ones are kept in the token file. */
  refreshToken: string | undefined;
  tokenFile: string;
  /** The channels to moderate, by login name. The bot account must moderate each one. */
  channels: string[];
  autoMod: AutoModMode;
  eventSubUrl: string;
  helixUrl: string;
  authUrl: string;
}

export const readConfig = (env: Record<string, string | undefined>): TwitchConfig => {
  const channels = required(env, "TWITCH_CHANNELS")
    .split(",")
    .map((channel) => channel.trim().toLowerCase().replace(/^#/, ""))
    .filter(Boolean);
  if (channels.length === 0) throw new SettingsError("TWITCH_CHANNELS", "names no channel");
  return {
    ...readLiveSettings(env),
    clientId: required(env, "TWITCH_CLIENT_ID"),
    clientSecret: required(env, "TWITCH_CLIENT_SECRET"),
    refreshToken: optional(env, "TWITCH_REFRESH_TOKEN"),
    tokenFile: optional(env, "TWITCH_TOKEN_FILE") ?? ".data/twitch-tokens.json",
    channels,
    autoMod: oneOf(env, "TWITCH_AUTOMOD", ["off", "deny", "decide"], "off"),
    eventSubUrl: optional(env, "TWITCH_EVENTSUB_URL") ?? "wss://eventsub.wss.twitch.tv/ws",
    helixUrl: optional(env, "TWITCH_HELIX_URL") ?? "https://api.twitch.tv/helix/",
    authUrl: optional(env, "TWITCH_AUTH_URL") ?? "https://id.twitch.tv/oauth2/",
  };
};

/** The scopes the bot account grants: reading chat, AutoMod, deleting messages and bans. */
export const SCOPES = [
  "user:read:chat",
  "user:bot",
  "moderator:manage:chat_messages",
  "moderator:manage:banned_users",
  "moderator:manage:automod",
] as const;
