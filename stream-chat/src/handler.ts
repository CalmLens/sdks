import { gunzipSync } from "node:zlib";
import {
  Background,
  type ChatImage,
  type ChatMessage,
  constantTimeEqual,
  hmacSha256Hex,
  type Moderator,
  type Verdict,
} from "@calmlens/chat-kit";
import type { StreamConfig } from "./config.ts";
import type { StreamApi } from "./StreamApi.ts";

/** The parts of a Stream message the integration reads. */
export interface StreamMessage {
  id?: string;
  text?: string;
  type?: string;
  parent_id?: string;
  user?: { id?: string };
  attachments?: {
    type?: string;
    image_url?: string;
    asset_url?: string;
    thumb_url?: string;
    title?: string;
    fallback?: string;
  }[];
}

interface HookBody {
  message?: StreamMessage;
  user?: { id?: string };
  channel?: { cid?: string };
}

interface WebhookBody {
  type?: string;
  cid?: string;
  message?: StreamMessage;
  user?: { id?: string };
}

/** After-send checks wait longer than the hook can: nobody is waiting on them. */
const WEBHOOK_TIMEOUT_MS = 15_000;

/** Turns a Stream message into the chat message CalmLens moderates. */
export const toChatMessage = (
  message: StreamMessage,
  cid: string,
  userId: string,
  { edited = false } = {},
): ChatMessage => ({
  // The hook runs before Stream saves the message, so a client that sets no ID gives none.
  id: message.id || `unsaved-${crypto.randomUUID()}`,
  conversationId: message.parent_id ? `${cid}/${message.parent_id}` : cid,
  authorId: userId,
  text: message.text ?? "",
  images: (message.attachments ?? []).flatMap((attachment, index): ChatImage[] => {
    const url = attachment.image_url ?? attachment.thumb_url;
    if (attachment.type !== "image" || !url) return [];
    return [{ id: String(index), name: attachment.title || attachment.fallback || "image", url }];
  }),
  edited,
});

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

/** What a delivered message carries for apps to read: CalmLens's decision, as a custom field. */
const annotation = (verdict: Verdict) => ({
  calmlens: {
    decision: verdict.decision,
    pendingReview: verdict.pendingReview,
    assetIds: verdict.assetIds,
  },
});

export interface Handler {
  fetch: (request: Request) => Promise<Response>;
  /** Resolves once the webhook work started so far has finished. */
  idle: () => Promise<void>;
}

export const createHandler = ({
  config,
  moderator,
  stream,
  log = console,
}: {
  config: Pick<StreamConfig, "apiSecret" | "blockedText" | "flagUserId" | "flagDecisions">;
  moderator: Moderator;
  stream: Pick<StreamApi, "flagMessage" | "deleteMessage">;
  log?: Pick<Console, "warn" | "error">;
}): Handler => {
  const background = new Background(log);

  /** Reads and verifies a signed Stream request, or answers why not. */
  const readSigned = async <T>(request: Request): Promise<T | Response> => {
    let body = new Uint8Array(await request.arrayBuffer());
    if (request.headers.get("content-encoding")?.toLowerCase() === "gzip") {
      body = new Uint8Array(gunzipSync(body));
    }
    // Stream signs the uncompressed body.
    const signature = request.headers.get("x-signature") ?? "";
    if (!constantTimeEqual(signature, hmacSha256Hex(config.apiSecret, body))) {
      return json({ error: "invalid signature" }, 401);
    }
    try {
      return JSON.parse(new TextDecoder().decode(body)) as T;
    } catch {
      return json({ error: "invalid JSON" }, 400);
    }
  };

  const flagIfNeeded = async (verdict: Verdict, message: ChatMessage) => {
    if (!config.flagUserId || verdict.action !== "deliver" || message.id.startsWith("unsaved-")) {
      return;
    }
    const decision = verdict.decision;
    const flagged =
      verdict.pendingReview || (decision !== null && config.flagDecisions.has(decision as never));
    if (!flagged) return;
    await stream.flagMessage({
      messageId: message.id,
      authorId: message.authorId,
      userId: config.flagUserId,
      reason: verdict.pendingReview ? "CalmLens review pending" : `CalmLens: ${decision}`,
      custom: annotation(verdict).calmlens,
    });
  };

  const logFailure = (verdict: Verdict, messageId: string) => {
    if (verdict.reason === "failure") {
      log.warn(
        `CalmLens couldn't check message ${messageId}; failing ${verdict.action === "deliver" ? "open" : "closed"}`,
        verdict.error,
      );
    }
  };

  /** Before Message Send: Stream waits for the answer before saving the message. */
  const beforeMessageSend = async (request: Request): Promise<Response> => {
    const body = await readSigned<HookBody>(request);
    if (body instanceof Response) return body;
    const message = body.message;
    const cid = body.channel?.cid;
    const userId = body.user?.id ?? message?.user?.id;
    if (!message || !cid || !userId) return json({});

    const chatMessage = toChatMessage(message, cid, userId);
    const verdict = await moderator.moderate(chatMessage);
    logFailure(verdict, chatMessage.id);
    if (verdict.action === "remove") {
      // An error message is shown only to its sender, and never delivered.
      return json({ message: { type: "error", text: config.blockedText, ...annotation(verdict) } });
    }
    return json(verdict.decision === null ? {} : { message: annotation(verdict) });
  };

  /**
   * After a message is saved: `message.new` flags messages the hook let through for review and
   * checks any it didn't decide (such as one sent while the hook timed out); `message.updated`
   * checks edits, which the hook never sees. A message that must go is deleted.
   */
  const afterSend = async (event: WebhookBody) => {
    const message = event.message;
    const cid = event.cid;
    const userId = message?.user?.id ?? event.user?.id;
    if (
      !message?.id ||
      !cid ||
      !userId ||
      (message.type && message.type !== "regular" && message.type !== "reply")
    ) {
      return;
    }
    const chatMessage = toChatMessage(message, cid, userId, {
      edited: event.type === "message.updated",
    });
    const verdict = await moderator.moderate(chatMessage, { timeoutMs: WEBHOOK_TIMEOUT_MS });
    logFailure(verdict, message.id);
    if (verdict.action === "remove") {
      await stream.deleteMessage(message.id);
      return;
    }
    await flagIfNeeded(verdict, chatMessage);
  };

  const webhook = async (request: Request): Promise<Response> => {
    const event = await readSigned<WebhookBody>(request);
    if (event instanceof Response) return event;
    if (event.type === "message.new" || event.type === "message.updated") {
      // Answer at once: Stream doesn't wait on webhooks.
      background.run(`Couldn't act on Stream message ${event.message?.id}`, () => afterSend(event));
    }
    return json({});
  };

  return {
    fetch: async (request) => {
      const { pathname } = new URL(request.url);
      if (request.method === "GET" && pathname === "/health") return json({ ok: true });
      if (request.method !== "POST") return json({ error: "not found" }, 404);
      if (pathname === "/stream/before-message-send") return beforeMessageSend(request);
      if (pathname === "/stream/webhook") return webhook(request);
      return json({ error: "not found" }, 404);
    },
    idle: () => background.idle(),
  };
};
