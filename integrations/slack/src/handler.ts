import type { ChatImage, Moderator, Verdict } from "@calmlens/chat-kit";
import type { SlackConfig } from "./config.ts";
import { type SlackApi, SlackApiError, type SlackFile } from "./SlackApi.ts";
import { plainText } from "./text.ts";

/** The parts of a posted message the bot reads. */
export interface SlackMessage {
  ts: string;
  subtype?: string;
  user?: string;
  bot_id?: string;
  text?: string;
  thread_ts?: string;
  edited?: { ts: string };
  files?: SlackFile[];
}

/** Slack's `message` event: a new message, or a change to one in `message`. */
export interface SlackMessageEvent extends SlackMessage {
  type: "message";
  channel: string;
  message?: SlackMessage;
  previous_message?: SlackMessage;
}

/** What the bot did about a message it removed. */
export interface Removal {
  /** The message's timestamp, its ID within its channel. */
  ts: string;
  verdict: Verdict;
  channelId: string;
  /** The thread the message was in, by its first message's timestamp, or null. */
  threadId: string | null;
  authorId: string | null;
  messageUrl: string;
}

/** A decision CalmLens made after the bot had handled its message, such as a reviewer's. */
export interface LaterDecision {
  channelId: string;
  ts: string;
  threadTs: string | null;
  authorId: string | null;
  assetId: string;
  decision: string;
  /** Whether the message had images, whose files go with it. */
  hasImages: boolean;
}

/** The admin whose token deletes messages is no longer a workspace admin. */
export class NotAdminError extends Error {
  constructor() {
    super("The person who connected Slack is no longer a workspace admin");
    this.name = "NotAdminError";
  }
}

/** Messages people write. Others, such as "joined the channel", have subtypes of their own. */
const WRITTEN = new Set<string | undefined>([
  undefined,
  "file_share",
  "thread_broadcast",
  "me_message",
]);

/** A message's ID within its workspace: timestamps are unique within a channel only. */
export const messageKey = (channel: string, ts: string): string => `${channel}:${ts}`;

/** Whether an event is a message, or a change to one, that the handler may have to check. */
export const isWrittenMessage = (event: SlackMessageEvent): boolean =>
  event.subtype === "message_changed" || (!event.bot_id && WRITTEN.has(event.subtype));

/** Refusals of one deletion, rather than of the bot's access. */
const UNDELETABLE = new Set([
  "cant_delete_message",
  "channel_not_found",
  "compliance_exports_prevent_deletion",
]);
const UNDELETABLE_FILE = new Set(["cant_delete_file", "delete_not_allowed"]);

/** How long an answer about who is an admin is reused. */
const ADMIN_TTL_MS = 10 * 60_000;

const describe = (verdict: Verdict): string => {
  if (verdict.reason === "author") return `its author is ${verdict.author?.status} in CalmLens`;
  if (verdict.reason === "failure") return "CalmLens couldn't check it";
  return `CalmLens decided ${verdict.decision}`;
};

/**
 * Handles one workspace's `message` events: checks each new or edited message, deletes one that
 * must go with its image files, and reports to the log channel. `applyDecision` does the same for
 * a decision that comes later, and says whether it removed the message.
 */
export const createMessageHandler = ({
  config,
  teamId,
  moderator,
  slack,
  log = console,
  now = Date.now,
  onRemoved,
  onRefused,
}: {
  config: Pick<SlackConfig, "channelIds" | "exemptAdmins" | "logChannelId">;
  teamId: string;
  moderator: Moderator;
  slack: Pick<
    SlackApi,
    | "deleteMessage"
    | "deleteFile"
    | "postMessage"
    | "isAdmin"
    | "whoDeletes"
    | "getFile"
    | "getMessageFiles"
    | "readFile"
  >;
  log?: Pick<Console, "warn" | "error">;
  now?: () => number;
  /** Called once a message is removed, such as to record it. */
  onRemoved?: (removal: Removal) => Promise<void> | void;
  /** Called when Slack doesn't let the admin delete a message that must go. */
  onRefused?: (removal: Removal) => Promise<void> | void;
}) => {
  let deleter: ReturnType<typeof slack.whoDeletes> | undefined;
  const whoDeletes = () => {
    deleter ??= slack.whoDeletes().catch((error) => {
      deleter = undefined;
      throw error;
    });
    return deleter;
  };

  const admins = new Map<string, { value: boolean; until: number }>();
  const isAdmin = async (user: string) => {
    const known = admins.get(user);
    if (known && known.until > now()) return known.value;
    const value = await slack.isAdmin(user);
    if (admins.size >= 10_000) admins.clear();
    admins.set(user, { value, until: now() + ADMIN_TTL_MS });
    return value;
  };

  const urlOf = async (channel: string, ts: string, threadTs: string | null) => {
    const { workspaceUrl } = await whoDeletes();
    const url = new URL(`archives/${channel}/p${ts.replace(".", "")}`, workspaceUrl);
    if (threadTs) {
      url.searchParams.set("thread_ts", threadTs);
      url.searchParams.set("cid", channel);
    }
    return url.toString();
  };

  const report = async (text: string) => {
    if (config.logChannelId) await slack.postMessage(config.logChannelId, text);
  };

  /** Deletes a message, then its files. Says when Slack doesn't let the admin delete it. */
  const remove = async (channel: string, ts: string, fileIds: readonly string[]) => {
    try {
      const deleted = await slack.deleteMessage(channel, ts);
      for (const id of fileIds) {
        await slack.deleteFile(id).catch((error) => {
          if (!(error instanceof SlackApiError && UNDELETABLE_FILE.has(error.code))) throw error;
          log.warn(`Slack didn't let CalmLens delete file ${id}`, error);
        });
      }
      return deleted ? "deleted" : "gone";
    } catch (error) {
      if (!(error instanceof SlackApiError && UNDELETABLE.has(error.code))) throw error;
      // Someone who stopped being an admin can delete nobody's messages: every one would fail.
      const { userId } = await whoDeletes();
      if (!(await slack.isAdmin(userId))) throw new NotAdminError();
      return "refused";
    }
  };

  const finish = async (
    result: "deleted" | "gone" | "refused",
    removal: Removal,
  ): Promise<void> => {
    const by = removal.authorId ? ` by <@${removal.authorId}>` : "";
    const about = `${by} in <#${removal.channelId}>`;
    const assets = `CalmLens assets: ${removal.verdict.assetIds.join(", ") || "none"}`;
    if (result === "refused") {
      await onRefused?.(removal);
      await report(
        `Slack didn't let CalmLens remove a message${about}: ${describe(removal.verdict)}. Remove it by hand: ${removal.messageUrl} (${assets})`,
      );
      return;
    }
    await onRemoved?.(removal);
    await report(`Removed a message${about}: ${describe(removal.verdict)}. ${assets}`);
  };

  const imagesOf = async (files: readonly SlackFile[]): Promise<ChatImage[]> => {
    const details = await Promise.all(
      files.map((file) =>
        file.file_access === "check_file_info" ? slack.getFile(file.id) : Promise.resolve(file),
      ),
    );
    return details.flatMap((file) => {
      const url = file.url_private;
      if (!url || file.is_external || !file.mimetype?.startsWith("image/")) return [];
      return [
        {
          id: file.id,
          name: file.name || "image",
          sizeInBytes: file.size,
          load: (signal: AbortSignal) => slack.readFile(url, signal),
        },
      ];
    });
  };

  const moderate = async (channel: string, message: SlackMessage, edited: boolean) => {
    const author = message.user;
    // Apps' messages, this one's reports included, aren't moderated.
    if (!author || message.bot_id || !WRITTEN.has(message.subtype)) return;
    if (config.channelIds.size > 0 && !config.channelIds.has(channel)) return;
    if (config.exemptAdmins && (await isAdmin(author))) return;

    // A thread's first message carries its own timestamp as the thread's.
    const threadTs =
      message.thread_ts && message.thread_ts !== message.ts ? message.thread_ts : null;
    const messageUrl = await urlOf(channel, message.ts, threadTs);
    const images = await imagesOf(message.files ?? []);
    const verdict = await moderator.moderate({
      id: `${teamId}:${messageKey(channel, message.ts)}`,
      conversationId: threadTs ? `${channel}:${threadTs}` : channel,
      authorId: author,
      text: plainText(message.text ?? ""),
      images,
      url: messageUrl,
      edited,
    });
    if (verdict.reason === "failure") {
      log.warn(`CalmLens couldn't check Slack message ${message.ts}`, verdict.error);
    }

    if (verdict.action === "remove") {
      const result = await remove(
        channel,
        message.ts,
        images.map((image) => image.id),
      );
      await finish(result, {
        ts: message.ts,
        verdict,
        channelId: channel,
        threadId: threadTs,
        authorId: author,
        messageUrl,
      });
    } else if (verdict.pendingReview) {
      await report(
        `A message by <@${author}> in <#${channel}> is waiting for review in CalmLens: ${messageUrl}`,
      );
    }
  };

  const applyDecision = async (later: LaterDecision): Promise<boolean> => {
    if (!moderator.removes(later.decision)) return false;
    // Asked first: a deleted message no longer names its files.
    const files = later.hasImages
      ? await slack.getMessageFiles(later.channelId, later.ts, later.threadTs)
      : [];
    const result = await remove(
      later.channelId,
      later.ts,
      files.filter((file) => file.mimetype?.startsWith("image/")).map((file) => file.id),
    );
    // One already gone was removed when it was posted, or by someone else.
    if (result === "gone") return false;
    await finish(result, {
      ts: later.ts,
      verdict: {
        action: "remove",
        reason: "decision",
        decision: later.decision,
        pendingReview: false,
        author: null,
        assetIds: [later.assetId],
      },
      channelId: later.channelId,
      threadId: later.threadTs,
      authorId: later.authorId,
      messageUrl: await urlOf(later.channelId, later.ts, later.threadTs),
    });
    return result === "deleted";
  };

  const handle = async (event: SlackMessageEvent): Promise<void> => {
    if (event.subtype === "message_changed") {
      const { message, previous_message: previous } = event;
      // Slack also sends changes when it adds link previews or replies; only edits change content.
      if (message?.edited && message.edited.ts !== previous?.edited?.ts) {
        await moderate(event.channel, message, true);
      }
      return;
    }
    await moderate(event.channel, event, false);
  };
  return Object.assign(handle, { applyDecision });
};
