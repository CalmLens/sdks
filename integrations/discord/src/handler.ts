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
  author?: { id: string; bot?: boolean; username?: string; global_name?: string | null };
  member?: { roles?: string[]; nick?: string | null };
  /** The people and roles the message mentions. */
  mentions?: { id: string }[];
  mention_roles?: string[];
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
  /** CalmLens's verdict on the message or its author's name; null for one over the mention limit. */
  verdict: Verdict | null;
  /** The thread the message was in, when it was in one. */
  threadId: string | null;
  /** The channel the message was in: the thread's channel for a thread's message. */
  channelId: string;
  /** When the author's timeout ends, or null when they weren't timed out. */
  timedOutUntil: Date | null;
}

/** A decision CalmLens made after the bot had handled its message, such as a reviewer's. */
export interface LaterDecision {
  guildId: string;
  /** The channel or thread the message is in. */
  channelId: string;
  messageId: string;
  /** Null when the asset names no author, who then isn't timed out. */
  authorId: string | null;
  assetId: string;
  decision: string;
}

const describe = (verdict: Verdict): string => {
  if (verdict.reason === "author") return `its author is ${verdict.author?.status} in CalmLens`;
  if (verdict.reason === "failure") return "CalmLens couldn't check it";
  return `CalmLens decided ${verdict.decision}`;
};

/** What Discord's audit log says about a removal. */
const auditReason = (why: string) => `CalmLens: ${why}`;

/** How many different people and roles a message mentions. */
const countMentions = (message: GatewayMessage): number =>
  new Set(message.mentions?.map(({ id }) => id)).size + new Set(message.mention_roles).size;

/** The name a server shows for a message's author. */
const displayName = ({ author, member }: GatewayMessage): string =>
  (member?.nick || author?.global_name || author?.username || "").trim();

/** How many members' names to remember the decision for. */
const NAME_LIMIT = 10_000;

/**
 * Handles gateway dispatches: checks each new or edited server message (and its author's display
 * name, when that's on), deletes one that must go or mentions too many people, times out its author when that's on, and reports to the log channel. `applyDecision` does
 * the same for a decision that comes later, and says whether it removed the message.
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
    | "timeoutSeconds"
    | "logChannelId"
    | "guildIds"
    | "exemptRoleIds"
    | "channelIds"
    | "mentionLimit"
    | "checkNames"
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

  // The last decided name of each member, so a name is checked once and not with every message.
  const names = new Map<string, { name: string; verdict: Verdict }>();
  /** The verdict that removes messages posted under the author's display name, if it breaks the policy. */
  const checkName = async (
    message: GatewayMessage,
    guildId: string,
    authorId: string,
  ): Promise<Verdict | null> => {
    const name = displayName(message);
    if (!config.checkNames || !name) return null;
    const id = `name:${guildId}:${authorId}`;
    let verdict = names.get(id)?.name === name ? names.get(id)?.verdict : undefined;
    if (!verdict) {
      // One asset per member: a new name replaces the last.
      verdict = await moderator.moderate({
        id,
        conversationId: id,
        authorId,
        text: name,
        images: [],
        edited: true,
      });
      // A name isn't part of a conversation, and the next one is read on its own.
      moderator.forget(id);
      // A name that couldn't be checked is tried again with the next message.
      if (verdict.reason !== "failure") {
        if (names.size >= NAME_LIMIT) names.clear();
        names.set(id, { name, verdict });
      }
    }
    // The author's status is applied with the message's own check.
    return verdict.action === "remove" && verdict.reason === "decision" ? verdict : null;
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

    const place = { threadId, channelId };
    // Counted before CalmLens is asked, so a mention raid costs no checks.
    if (config.mentionLimit > 0 && countMentions(message) > config.mentionLimit) {
      const why = `it mentions more than ${config.mentionLimit} people and roles`;
      await discord.deleteMessage(message.channel_id, message.id, auditReason(why));
      await finishRemoval(message, guildId, null, place, why);
      return;
    }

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
    const [verdict, nameVerdict] = await Promise.all([
      moderator.moderate(chatMessage),
      checkName(message, guildId, author.id),
    ]);
    if (verdict.reason === "failure") {
      log.warn(`CalmLens couldn't check Discord message ${message.id}`, verdict.error);
    }

    if (verdict.action === "remove") {
      const why = describe(verdict);
      await discord.deleteMessage(message.channel_id, message.id, auditReason(why));
      await finishRemoval(message, guildId, verdict, place, why);
    } else if (nameVerdict) {
      const why = `its author's display name was ${nameVerdict.decision} by CalmLens`;
      await discord.deleteMessage(message.channel_id, message.id, auditReason(why));
      await finishRemoval(message, guildId, nameVerdict, place, why);
    } else if (verdict.pendingReview) {
      await report(
        `A message by <@${author.id}> in <#${message.channel_id}> is waiting for review in CalmLens: ${chatMessage.url}`,
      );
    }
  };

  /** Times out a deleted message's author when that's on, then records and reports the removal. */
  const finishRemoval = async (
    message: GatewayMessage,
    guildId: string,
    verdict: Verdict | null,
    place: Pick<Removal, "threadId" | "channelId">,
    why: string,
  ) => {
    const authorId = message.author?.id;
    const timeoutMs = config.timeoutSeconds * 1000;
    const until = verdict
      ? penaltyUntil(verdict, timeoutMs, now())
      : timeoutMs > 0
        ? now() + timeoutMs
        : null;
    let outcome = "";
    let timedOutUntil: Date | null = null;
    if (until !== null && authorId) {
      // A ban, or a suspension past Discord's limit, gets the longest timeout Discord allows.
      const latest = now() + MAX_TIMEOUT_SECONDS * 1000;
      const end = new Date(until === "permanent" ? latest : Math.min(until, latest));
      const result = await discord.timeOut(guildId, authorId, end, auditReason(why));
      if (result === "timed-out") {
        outcome = ` and timed out until ${end.toISOString()}`;
        timedOutUntil = end;
      } else if (result === "refused") {
        outcome = " (Discord didn't let the bot time them out)";
      }
    }
    await onRemoved?.({ message, verdict, ...place, timedOutUntil });
    const by = authorId ? ` by <@${authorId}>` : "";
    await report(
      `Removed a message${by} in <#${message.channel_id}>${outcome}: ${why}. CalmLens assets: ${verdict?.assetIds.join(", ") || "none"}`,
    );
  };

  const applyDecision = async (later: LaterDecision): Promise<boolean> => {
    if (!moderator.removes(later.decision)) return false;
    const verdict: Verdict = {
      action: "remove",
      reason: "decision",
      decision: later.decision,
      pendingReview: false,
      author: null,
      assetIds: [later.assetId],
    };
    const why = describe(verdict);
    // One already gone was removed when it was posted, or by someone else.
    if (!(await discord.deleteMessage(later.channelId, later.messageId, auditReason(why)))) {
      return false;
    }
    const parent = await parentOf(later.channelId);
    await finishRemoval(
      {
        id: later.messageId,
        channel_id: later.channelId,
        guild_id: later.guildId,
        ...(later.authorId && { author: { id: later.authorId } }),
      },
      later.guildId,
      verdict,
      parent === null
        ? { threadId: null, channelId: later.channelId }
        : { threadId: later.channelId, channelId: parent },
      why,
    );
    return true;
  };

  const report = async (content: string) => {
    if (config.logChannelId) await discord.postMessage(config.logChannelId, content);
  };

  const dispatch = async (payload: DispatchPayload): Promise<void> => {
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
  return Object.assign(dispatch, { applyDecision });
};
