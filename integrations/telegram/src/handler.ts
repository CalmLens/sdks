import {
  type ChatImage,
  type ChatMessage,
  type Moderator,
  penaltyUntil,
  type Verdict,
} from "@calmlens/chat-kit";
import type { TelegramConfig } from "./config.ts";
import { MAX_DOWNLOAD_BYTES, type TelegramApi } from "./TelegramApi.ts";

/** The parts of a Telegram message the bot reads. */
export interface TelegramMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: { id: number; is_bot?: boolean };
  sender_chat?: { id: number };
  text?: string;
  caption?: string;
  message_thread_id?: number;
  is_topic_message?: boolean;
  photo?: { file_id: string; file_unique_id: string; file_size?: number }[];
  document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  edited_message?: TelegramMessage;
}

/** Everything a restricted member can't do: send anything at all. */
const NO_PERMISSIONS = {
  can_send_messages: false,
  can_send_audios: false,
  can_send_documents: false,
  can_send_photos: false,
  can_send_videos: false,
  can_send_video_notes: false,
  can_send_voice_notes: false,
  can_send_polls: false,
  can_send_other_messages: false,
  can_add_web_page_previews: false,
};

const describe = (verdict: Verdict): string => {
  if (verdict.reason === "author") return `its author is ${verdict.author?.status} in CalmLens`;
  if (verdict.reason === "failure") return "CalmLens couldn't check it";
  return `CalmLens decided ${verdict.decision}`;
};

const images = (message: TelegramMessage, telegram: Pick<TelegramApi, "readFile">): ChatImage[] => {
  // Telegram sends each photo in several sizes, smallest first: check the largest it can download.
  const photo = message.photo?.filter((size) => (size.file_size ?? 0) <= MAX_DOWNLOAD_BYTES).at(-1);
  const document = message.document;
  const imageDocument =
    document?.mime_type?.startsWith("image/") && (document.file_size ?? 0) <= MAX_DOWNLOAD_BYTES
      ? document
      : undefined;
  return [
    ...(photo
      ? [
          {
            id: "photo",
            name: "photo.jpg",
            sizeInBytes: photo.file_size,
            load: (signal: AbortSignal) => telegram.readFile(photo.file_id, "image/jpeg", signal),
          },
        ]
      : []),
    ...(imageDocument
      ? [
          {
            id: "document",
            name: imageDocument.file_name || "image",
            sizeInBytes: imageDocument.file_size,
            load: (signal: AbortSignal) =>
              telegram.readFile(
                imageDocument.file_id,
                imageDocument.mime_type ?? "application/octet-stream",
                signal,
              ),
          },
        ]
      : []),
  ];
};

/**
 * Handles updates: checks each group message and edit, deletes one that must go, restricts its
 * author when that's on, and reports to the log chat.
 */
export const createUpdateHandler = ({
  config,
  moderator,
  telegram,
  log = console,
  now = Date.now,
}: {
  config: Pick<TelegramConfig, "restrictSeconds" | "logChatId" | "chatIds" | "exemptUserIds">;
  moderator: Moderator;
  telegram: Pick<TelegramApi, "call" | "readFile">;
  log?: Pick<Console, "warn" | "error">;
  now?: () => number;
}) => {
  const moderate = async (message: TelegramMessage, edited: boolean) => {
    const chat = message.chat;
    if (chat.type !== "group" && chat.type !== "supergroup") return;
    if (config.chatIds.size > 0 && !config.chatIds.has(String(chat.id))) return;
    // An anonymous group admin posts as the group itself.
    if (message.sender_chat?.id === chat.id) return;
    const userId = message.from?.id;
    if (userId === undefined || message.from?.is_bot) return;
    if (config.exemptUserIds.has(String(userId))) return;
    // A post on behalf of a channel belongs to that channel.
    const authorId = message.sender_chat ? `chat:${message.sender_chat.id}` : String(userId);

    const chatMessage: ChatMessage = {
      // Message IDs are numbered per chat.
      id: `${chat.id}:${message.message_id}`,
      conversationId: message.is_topic_message
        ? `${chat.id}/${message.message_thread_id}`
        : String(chat.id),
      authorId,
      text: message.text ?? message.caption ?? "",
      images: images(message, telegram),
      edited,
    };
    const verdict = await moderator.moderate(chatMessage);
    if (verdict.reason === "failure") {
      log.warn(`CalmLens couldn't check Telegram message ${chatMessage.id}`, verdict.error);
    }
    if (verdict.action !== "remove") return;

    await telegram.call("deleteMessage", { chat_id: chat.id, message_id: message.message_id });
    let restricted = "";
    const until = penaltyUntil(verdict, config.restrictSeconds * 1000, now());
    // Restricting needs a supergroup, and a channel can't be restricted.
    if (until !== null && chat.type === "supergroup" && !message.sender_chat) {
      await telegram.call("restrictChatMember", {
        chat_id: chat.id,
        user_id: userId,
        permissions: NO_PERMISSIONS,
        // 0 restricts permanently.
        until_date: until === "permanent" ? 0 : Math.ceil(until / 1000),
      });
      restricted =
        until === "permanent"
          ? " and restricted them"
          : ` and restricted them until ${new Date(until).toISOString()}`;
    }
    if (config.logChatId) {
      await telegram.call("sendMessage", {
        chat_id: config.logChatId,
        text: `Removed message ${message.message_id} by user ${userId} in chat ${chat.id}${restricted}: ${describe(verdict)}. CalmLens assets: ${verdict.assetIds.join(", ") || "none"}`,
      });
    }
  };

  return async (update: TelegramUpdate): Promise<void> => {
    if (update.message) await moderate(update.message, false);
    else if (update.edited_message) await moderate(update.edited_message, true);
  };
};
