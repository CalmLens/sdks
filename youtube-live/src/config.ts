import { integer, optional, required } from "@calmlens/chat-kit";
import { type LiveSettings, readLiveSettings } from "@calmlens/live-chat";

export interface YouTubeConfig extends LiveSettings {
  clientId: string;
  clientSecret: string;
  /** The bot account's first refresh token; later ones are kept in the token file. */
  refreshToken: string | undefined;
  tokenFile: string;
  /** Where the quota spent today is kept, next to the tokens. */
  quotaFile: string;
  /**
   * The live video whose chat to moderate. Without one, the bot follows the signed-in channel's
   * own live broadcast, which needs it signed in as that channel.
   */
  videoId: string | undefined;
  /** The project's daily YouTube Data API quota, in units. */
  dailyQuota: number;
  /** Units kept for deleting (20 each) and banning or timing out (200 each). */
  actionReserve: number;
  /** Hours of live chat a day the quota must last. */
  streamHours: number;
  /** The shortest time between polls, in seconds. */
  minPollSeconds: number;
  /** How often to look for a live chat while there is none, in seconds. */
  idleCheckSeconds: number;
  apiUrl: string;
  authUrl: string;
  tokenUrl: string;
}

export const readConfig = (env: Record<string, string | undefined>): YouTubeConfig => {
  const tokenFile = optional(env, "YOUTUBE_TOKEN_FILE") ?? ".data/youtube-tokens.json";
  return {
    ...readLiveSettings(env),
    clientId: required(env, "YOUTUBE_CLIENT_ID"),
    clientSecret: required(env, "YOUTUBE_CLIENT_SECRET"),
    refreshToken: optional(env, "YOUTUBE_REFRESH_TOKEN"),
    tokenFile,
    quotaFile:
      optional(env, "YOUTUBE_QUOTA_FILE") ?? tokenFile.replace(/[^/]*$/, "youtube-quota.json"),
    videoId: optional(env, "YOUTUBE_VIDEO_ID"),
    dailyQuota: integer(env, "YOUTUBE_DAILY_QUOTA", 10_000, { min: 500, max: 100_000_000 }),
    actionReserve: integer(env, "YOUTUBE_ACTION_RESERVE", 2_000, { min: 0, max: 100_000_000 }),
    streamHours: integer(env, "YOUTUBE_STREAM_HOURS", 4, { min: 1, max: 24 }),
    minPollSeconds: integer(env, "YOUTUBE_MIN_POLL_SECONDS", 2, { min: 1, max: 600 }),
    idleCheckSeconds: integer(env, "YOUTUBE_IDLE_CHECK_SECONDS", 300, { min: 30, max: 86_400 }),
    apiUrl: optional(env, "YOUTUBE_API_URL") ?? "https://youtube.googleapis.com/youtube/v3/",
    authUrl: optional(env, "YOUTUBE_AUTH_URL") ?? "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: optional(env, "YOUTUBE_TOKEN_URL") ?? "https://oauth2.googleapis.com/token",
  };
};

/** Reading and moderating live chat (`youtube.force-ssl` covers deleting and banning). */
export const SCOPES = ["https://www.googleapis.com/auth/youtube.force-ssl"] as const;
