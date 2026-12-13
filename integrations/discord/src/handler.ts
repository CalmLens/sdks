import { type ChatMessage, type Moderator, penaltyUntil, type Verdict } from "@calmlens/chat-kit";
import { type DiscordConfig, MAX_TIMEOUT_SECONDS } from "./config.ts";
import type { DiscordApi } from "./DiscordApi.ts";

/** The parts of a gateway message the bot reads: MESSAGE_CREATE and MESSAGE_UPDATE's data. */
export interface GatewayMessage {
  id: string;
  channel_id: string;
  guild_id?: string;
  content?: string;
  edited_timestamp?: string | null;
  webhook_id?: string;
  author?: { id: string; bot?: boolean };
  member?: { roles?: string[] };
  attachments?: { id: string; filename: string; url: string; content_type?: string }[];
}

export interface DispatchPayload {
  t: string | null;
  d: unknown;
}

/** Discord's thread channel types: announcement, public and private threads. */
const THREAD_TYPES = new Set([10, 11, 12]);

/** What the bot did about a message it removed. */
export interface Removal {
  message: GatewayMessage;
  verdict: Verdict;
  /** The thread the message was in, when it was in one. */
  threadId: string | null;
  /** The channel the message was in: the thread's channel for a thread's message. */
  channelId: string;
  /** When the author's timeout ends, or null when they weren't timed out. */
  timedOutUntil: Date | null;
}

const describe = (verdict: Verdict): string => {
  if (verdict.reason === "author") return `its author is ${verdict.author?.status} in CalmLens`;
  if (verdict.reason === "failure") return "CalmLens couldn't check it";
  return `CalmLens decided ${verdict.decision}`;
};

/**
 * Handles gateway dispatches: checks each new or edited server message, deletes one that must
 * go, times out its author when that's on, and reports to the log channel.
 */
export const createDispatchHandler = ({
  config,
  moderator,
  discord,
  log = console,
  now = Date.now,
  onRemoved,
}: {
  config: Pick<
    DiscordConfig,
    "timeoutSeconds" | "logChannelId" | "guildIds" | "exemptRoleIds" | "channelIds"
  >;
  moderator: Moderator;
  discord: Pick<DiscordApi, "deleteMessage" | "timeOut" | "postMessage" | "getChannel">;
  log?: Pick<Console, "warn" | "error">;
  now?: () => number;
  /** Called once a message is removed (and its author timed out), such as to record it. */
  onRemoved?: (removal: Removal) => Promise<void> | void;
}) => {
  // Each thread's channel, so a channel's threads are moderated with it. Threads never move.
  const threadParents = new Map<string, string | null>();
  const parentOf = async (channelId: string): Promise<string | null> => {
    if (!threadParents.has(channelId)) {
      const channel = await discord.getChannel(channelId);
      if (threadParents.size >= 10_000) threadParents.clear();
      threadParents.set(channelId, THREAD_TYPES.has(channel.type) ? channel.parentId : null);
    }
    return threadParents.get(channelId) ?? null;
  };

  const moderate = async (message: GatewayMessage, edited: boolean) => {
    const guildId = message.guild_id;
    const author = message.author;
    // Direct messages, bots (this one included) and webhooks aren't moderated.
    if (!guildId || !author || author.bot || message.webhook_id) return;
    if (config.guildIds.size > 0 && !config.guildIds.has(guildId)) return;
    if (message.member?.roles?.some((role) => config.exemptRoleIds.has(role))) return;
    // A thread's messages are moderated with its channel's. Looking that up takes a request per
    // channel, made only when channels are chosen or removals are reported.
    let threadId: string | null = null;
    let channelId = message.channel_id;
    if (config.channelIds.size > 0 || onRemoved) {
      const parent = await parentOf(message.channel_id);
      if (parent !== null) [threadId, channelId] = [message.channel_id, parent];
    }
    if (config.channelIds.size > 0 && !config.channelIds.has(channelId)) return;

    const chatMessage: ChatMessage = {
      id: message.id,
      // A thread is a channel of its own, so its messages are their own conversation.
      conversationId: message.channel_id,
      authorId: author.id,
      text: message.content ?? "",
      images: (message.attachments ?? [])
        .filter((attachment) => attachment.content_type?.startsWith("image/"))
        .map((attachment) => ({
          id: attachment.id,
          name: attachment.filename,
          url: attachment.url,
        })),
      url: `https://discord.com/channels/${guildId}/${message.channel_id}/${message.id}`,
      edited,
    };
    const verdict = await moderator.moderate(chatMessage);
    if (verdict.reason === "failure") {
      log.warn(`CalmLens couldn't check Discord message ${message.id}`, verdict.error);
    }

    if (verdict.action === "remove") {
      const reason = `CalmLens: ${describe(verdict)}`;
      await discord.deleteMessage(message.channel_id, message.id, reason);
      const until = penaltyUntil(verdict, config.timeoutSeconds * 1000, now());
      let timedOut = "";
      let timedOutUntil: Date | null = null;
      if (until !== null) {
        // A ban, or a suspension past Discord's limit, gets the longest timeout Discord allows.
        const latest = now() + MAX_TIMEOUT_SECONDS * 1000;
        const end = new Date(until === "permanent" ? latest : Math.min(until, latest));
        await discord.timeOut(guildId, author.id, end, reason);
        timedOut = ` and timed out until ${end.toISOString()}`;
        timedOutUntil = end;
      }
      await onRemoved?.({ message, verdict, threadId, channelId, timedOutUntil });
      await report(
        `Removed a message by <@${author.id}> in <#${message.channel_id}>${timedOut}: ${describe(verdict)}. CalmLens assets: ${verdict.assetIds.join(", ") || "none"}`,
      );
    } else if (verdict.pendingReview) {
      await report(
        `A message by <@${author.id}> in <#${message.channel_id}> is waiting for review in CalmLens: ${chatMessage.url}`,
      );
    }
  };

  const report = async (content: string) => {
    if (config.logChannelId) await discord.postMessage(config.logChannelId, content);
  };

  return async (payload: DispatchPayload): Promise<void> => {
    if (payload.t === "MESSAGE_CREATE") {
      await moderate(payload.d as GatewayMessage, false);
    } else if (payload.t === "MESSAGE_UPDATE") {
      const message = payload.d as GatewayMessage;
      // Discord also sends updates when it adds link previews; only edits change the content.
      if (message.edited_timestamp && message.content !== undefined) await moderate(message, true);
    } else if (payload.t === "CHANNEL_DELETE" || payload.t === "THREAD_DELETE") {
      moderator.forget((payload.d as { id: string }).id);
    }
  };
};
