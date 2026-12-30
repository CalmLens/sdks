import {
  Background,
  type ChatMessage,
  constantTimeEqual,
  hmacSha256Hex,
  type Moderator,
  penaltyUntil,
  webhookBody,
} from "@calmlens/chat-kit";
import type { SendbirdConfig } from "./config.ts";
import type { ChannelType, SendbirdApi } from "./SendbirdApi.ts";

/** The parts of a Sendbird webhook the integration reads. */
export interface SendbirdEvent {
  category?: string;
  type?: string;
  sender?: { user_id?: string };
  parent_message_id?: number | string | null;
  channel?: { channel_url?: string };
  payload?: {
    message_id?: number | string;
    message?: string;
    url?: string;
    filename?: string;
    content_type?: string;
    size?: number;
  };
}

const CATEGORIES: Record<string, { channelType: ChannelType; edited: boolean }> = {
  "group_channel:message_send": { channelType: "group_channels", edited: false },
  "group_channel:message_update": { channelType: "group_channels", edited: true },
  "open_channel:message_send": { channelType: "open_channels", edited: false },
  "open_channel:message_update": { channelType: "open_channels", edited: true },
};

/** How many delivered webhooks to remember, so a retried one is acted on once. */
const SEEN_LIMIT = 10_000;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export interface Handler {
  fetch: (request: Request) => Promise<Response>;
  /** Resolves once the work started so far has finished. */
  idle: () => Promise<void>;
}

export const createHandler = ({
  config,
  moderator,
  sendbird,
  log = console,
  now = Date.now,
}: {
  config: Pick<SendbirdConfig, "apiToken" | "muteSeconds">;
  moderator: Moderator;
  sendbird: Pick<SendbirdApi, "deleteMessage" | "muteUser" | "readFile">;
  log?: Pick<Console, "warn" | "error">;
  now?: () => number;
}): Handler => {
  const background = new Background(log);
  const seen = new Set<string>();

  const moderate = async (event: SendbirdEvent, kind: (typeof CATEGORIES)[string]) => {
    const userId = event.sender?.user_id;
    const channelUrl = event.channel?.channel_url;
    const messageId = event.payload?.message_id;
    if (!userId || !channelUrl || messageId === undefined) return;

    const payload = event.payload ?? {};
    const fileUrl = payload.url;
    const isImage = event.type === "FILE" && fileUrl && payload.content_type?.startsWith("image/");
    const message: ChatMessage = {
      id: String(messageId),
      conversationId: event.parent_message_id
        ? `${channelUrl}/${event.parent_message_id}`
        : channelUrl,
      authorId: userId,
      text: event.type === "MESG" ? (payload.message ?? "") : "",
      images: isImage
        ? [
            {
              id: "file",
              name: payload.filename || "image",
              sizeInBytes: payload.size,
              load: (signal) => sendbird.readFile(fileUrl, signal),
            },
          ]
        : [],
      edited: kind.edited,
    };

    const verdict = await moderator.moderate(message);
    if (verdict.reason === "failure") {
      log.warn(`CalmLens couldn't check Sendbird message ${message.id}`, verdict.error);
    }
    if (verdict.action !== "remove") return;

    await sendbird.deleteMessage(kind.channelType, channelUrl, messageId);
    const until = penaltyUntil(verdict, config.muteSeconds * 1000, now());
    if (until !== null) {
      await sendbird.muteUser(kind.channelType, channelUrl, {
        userId,
        seconds: until === "permanent" ? -1 : Math.max(1, Math.ceil((until - now()) / 1000)),
        description:
          verdict.reason === "author"
            ? `CalmLens: author ${verdict.author?.status}`
            : `CalmLens: message ${verdict.decision}`,
      });
    }
  };

  const webhook = async (request: Request): Promise<Response> => {
    const raw = await webhookBody(request);
    if (raw instanceof Response) return raw;
    const signature = request.headers.get("x-sendbird-signature") ?? "";
    if (!constantTimeEqual(signature, hmacSha256Hex(config.apiToken, raw))) {
      return json({ error: "invalid signature" }, 401);
    }
    let event: SendbirdEvent;
    try {
      event = JSON.parse(new TextDecoder().decode(raw)) as SendbirdEvent;
    } catch {
      return json({ error: "invalid JSON" }, 400);
    }
    const kind = event.category ? CATEGORIES[event.category] : undefined;
    if (kind) {
      // Sendbird sends a webhook again when it gets no answer in time: act on it once.
      const key = `${event.category}:${event.channel?.channel_url}:${event.payload?.message_id}:${kind.edited ? JSON.stringify(event.payload) : ""}`;
      if (!seen.has(key)) {
        seen.add(key);
        if (seen.size > SEEN_LIMIT) seen.delete(seen.values().next().value as string);
        // Answer at once, as Sendbird asks, and moderate afterwards.
        background.run(`Couldn't act on Sendbird message ${event.payload?.message_id}`, () =>
          moderate(event, kind),
        );
      }
    }
    return json({});
  };

  return {
    fetch: async (request) => {
      const { pathname } = new URL(request.url);
      if (request.method === "GET" && pathname === "/health") return json({ ok: true });
      if (request.method === "POST" && pathname === "/sendbird/webhook") return webhook(request);
      return json({ error: "not found" }, 404);
    },
    idle: () => background.idle(),
  };
};
