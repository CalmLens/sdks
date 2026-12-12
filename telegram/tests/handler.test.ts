import { describe, expect, test } from "bun:test";
import { Moderator } from "@calmlens/chat-kit";
import {
  createMockApiKey,
  InMemoryMockDatabaseStorage,
  MockCalmLensServerClient,
} from "calmlens/testing";
import { createUpdateHandler, type TelegramMessage, type TelegramUpdate } from "../src/handler.ts";
import { Poller } from "../src/Poller.ts";
import { TelegramApi } from "../src/TelegramApi.ts";

const TOKEN = "123:secret";
const NOW = 1_800_000_000_000;

interface Call {
  method: string;
  params: any;
}

/** A Bot API that records each call and answers from `answers`, else `{ ok: true }`. */
const botApi = (answers: Record<string, unknown[]> = {}) => {
  const calls: Call[] = [];
  const downloads: string[] = [];
  const fetch = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    if (url.pathname.startsWith(`/file/bot${TOKEN}/`)) {
      downloads.push(url.pathname);
      return new Response("forbidden picture");
    }
    const method = url.pathname.split("/").at(-1) ?? "";
    calls.push({ method, params: JSON.parse(String(init.body)) });
    const answer = answers[method]?.shift() ?? { ok: true, result: true };
    return Response.json(answer);
  }) as typeof globalThis.fetch;
  const sleeps: number[] = [];
  const api = new TelegramApi({
    token: TOKEN,
    fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  return { api, calls, downloads, sleeps };
};

const setup = ({ restrictSeconds = 0, answers = {} as Record<string, unknown[]> } = {}) => {
  const databaseStorage = new InMemoryMockDatabaseStorage();
  const calmlens = new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    mockOptions: {
      databaseStorage,
      completeProcessing: true,
      moderate: async ({ asset, content }) => {
        if (asset.type === "bundle") {
          const parts = (await databaseStorage.listAssets(asset.projectId)).filter(
            (part) => part.parentId === asset.id,
          );
          if (parts.some((part) => part.classification.moderation.decision === null)) {
            return "pending";
          }
          return parts.some((part) => part.classification.moderation.decision === "blocked")
            ? "blocked"
            : "allowed";
        }
        const text = content.text ?? new TextDecoder().decode(content.bytes ?? new Uint8Array());
        return text.includes("forbidden") ? "blocked" : "allowed";
      },
    },
  });
  const telegram = botApi(answers);
  const handle = createUpdateHandler({
    config: {
      restrictSeconds,
      logChatId: "-100999",
      chatIds: new Set(),
      exemptUserIds: new Set(["42"]),
    },
    moderator: new Moderator({
      client: calmlens,
      externalIdPrefix: "telegram:",
      settings: {
        timeoutMs: 5_000,
        failureMode: "open",
        removeDecisions: new Set(["blocked"]),
        contextMessages: 5,
        moderateImages: true,
      },
    }),
    telegram: telegram.api,
    log: { warn: () => {}, error: () => {} },
    now: () => NOW,
  });
  return { calmlens, telegram, handle };
};

const message = (overrides: Partial<TelegramMessage> = {}): TelegramMessage => ({
  message_id: 5,
  chat: { id: -1001, type: "supergroup" },
  from: { id: 7 },
  text: "hello",
  ...overrides,
});

const update = (overrides: Partial<TelegramMessage> = {}): TelegramUpdate => ({
  update_id: 1,
  message: message(overrides),
});

describe("Telegram bot", () => {
  test("deletes a blocked message and reports it, leaving allowed ones", async () => {
    const { handle, telegram, calmlens } = setup();
    await handle(update({ message_id: 4 }));
    await handle(update({ text: "forbidden" }));

    expect(telegram.calls.map((call) => call.method)).toEqual(["deleteMessage", "sendMessage"]);
    expect(telegram.calls[0]?.params).toEqual({ chat_id: -1001, message_id: 5 });
    expect(telegram.calls[1]?.params.chat_id).toBe("-100999");
    expect(calmlens.callsTo("text.classify")[1]?.body).toMatchObject({
      authorId: "7",
      externalId: "telegram:-1001:5",
    });
  });

  test("restricts the author when restrictions are on", async () => {
    const { handle, telegram } = setup({ restrictSeconds: 3_600 });
    await handle(update({ text: "forbidden" }));

    const restrict = telegram.calls.find((call) => call.method === "restrictChatMember");
    expect(restrict?.params).toMatchObject({
      chat_id: -1001,
      user_id: 7,
      permissions: { can_send_messages: false },
      until_date: NOW / 1000 + 3_600,
    });
  });

  test("downloads the largest photo and uploads its bytes, never a URL with the token", async () => {
    const { handle, telegram, calmlens } = setup({
      answers: { getFile: [{ ok: true, result: { file_path: "photos/file_9.jpg" } }] },
    });
    await handle(
      update({
        text: undefined,
        caption: "look",
        photo: [
          { file_id: "small", file_unique_id: "s", file_size: 1_000 },
          { file_id: "large", file_unique_id: "l", file_size: 90_000 },
        ],
      }),
    );

    expect(telegram.calls.find((call) => call.method === "getFile")?.params).toEqual({
      file_id: "large",
    });
    expect(telegram.downloads).toEqual([`/file/bot${TOKEN}/photos/file_9.jpg`]);
    expect(JSON.stringify(calmlens.calls.map((call) => call.body))).not.toContain(TOKEN);
    expect(telegram.calls.some((call) => call.method === "deleteMessage")).toBe(true);
  });

  test("ignores private chats, bots, anonymous admins and exempt users", async () => {
    const { handle, calmlens } = setup();
    await handle(update({ text: "forbidden", chat: { id: 7, type: "private" } }));
    await handle(update({ text: "forbidden", from: { id: 8, is_bot: true } }));
    await handle(update({ text: "forbidden", sender_chat: { id: -1001 } }));
    await handle(update({ text: "forbidden", from: { id: 42 } }));
    expect(calmlens.calls).toHaveLength(0);
  });

  test("checks edits as new versions and keeps forum topics apart", async () => {
    const { handle, calmlens } = setup();
    await handle(update({ message_id: 1, is_topic_message: true, message_thread_id: 3 }));
    await handle({
      update_id: 2,
      edited_message: message({ message_id: 1, is_topic_message: true, message_thread_id: 3 }),
    });
    await handle(update({ message_id: 2, is_topic_message: true, message_thread_id: 4 }));

    const bodies = calmlens.callsTo("text.classify").map((call) => call.body as any);
    expect(bodies[1]).toMatchObject({ overwrite: true });
    // Topic 4 starts its own conversation.
    expect(bodies[2].context).toBeUndefined();
  });

  test("waits out flood control and tries again once", async () => {
    const { handle, telegram } = setup({
      answers: {
        deleteMessage: [
          {
            ok: false,
            error_code: 429,
            description: "Too Many Requests",
            parameters: { retry_after: 3 },
          },
        ],
      },
    });
    await handle(update({ text: "forbidden" }));
    expect(telegram.sleeps).toEqual([3000]);
    expect(telegram.calls.filter((call) => call.method === "deleteMessage")).toHaveLength(2);
  });
});

describe("Poller", () => {
  test("hands over each update once, asking for the next offset", async () => {
    const telegram = botApi({
      getUpdates: [
        { ok: true, result: [{ update_id: 10 }, { update_id: 11 }] },
        { ok: true, result: [] },
      ],
    });
    const received: number[] = [];
    const poller = new Poller(telegram.api, (update) => received.push(update.update_id));
    await poller.pollOnce();
    await poller.pollOnce();

    expect(received).toEqual([10, 11]);
    expect(telegram.calls[0]?.params.offset).toBeUndefined();
    expect(telegram.calls[1]?.params).toMatchObject({
      offset: 12,
      allowed_updates: ["message", "edited_message"],
    });
  });
});
