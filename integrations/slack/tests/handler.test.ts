import { describe, expect, test } from "bun:test";
import { Moderator } from "@calmlens/chat-kit";
import {
  createMockApiKey,
  InMemoryMockDatabaseStorage,
  MockCalmLensServerClient,
} from "calmlens/testing";
import {
  createMessageHandler,
  NotAdminError,
  type Removal,
  type SlackMessageEvent,
} from "../src/handler.ts";
import { SlackApi } from "../src/SlackApi.ts";

const TS = "1700000000.000100";

interface Call {
  method: string;
  token: string | null;
  params: Record<string, string>;
}

const setup = ({
  channelIds = [] as string[],
  exemptAdmins = false,
  admins = ["UADMIN"],
  answers = {} as Record<string, unknown>,
} = {}) => {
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
          return parts.some((part) => part.classification.moderation.decision === "blocked")
            ? "blocked"
            : "allowed";
        }
        const text = content.text ?? new TextDecoder().decode(content.bytes ?? new Uint8Array());
        return text.includes("forbidden") ? "blocked" : "allowed";
      },
    },
  });
  const calls: Call[] = [];
  const downloads: string[] = [];
  const slack = new SlackApi({
    botToken: "xoxb-bot",
    userToken: "xoxp-admin",
    fetch: (async (input: string, init: RequestInit = {}) => {
      const url = new URL(input);
      if (url.hostname === "files.slack.com") {
        downloads.push(url.pathname);
        return new Response("forbidden", { headers: { "content-type": "image/png" } });
      }
      const method = url.pathname.replace("/api/", "");
      const params = Object.fromEntries(new URLSearchParams(String(init.body)));
      const token = new Headers(init.headers).get("authorization");
      calls.push({ method, token, params });
      if (method in answers) return Response.json(answers[method]);
      if (method === "auth.test") {
        return Response.json({ ok: true, url: "https://acme.slack.com/", user_id: "UADMIN" });
      }
      if (method === "users.info") {
        return Response.json({ ok: true, user: { is_admin: admins.includes(params.user ?? "") } });
      }
      return Response.json({ ok: true });
    }) as typeof fetch,
  });
  const removals: Removal[] = [];
  const handle = createMessageHandler({
    config: { channelIds: new Set(channelIds), exemptAdmins, logChannelId: "CLOG" },
    teamId: "T1",
    moderator: new Moderator({
      client: calmlens,
      externalIdPrefix: "slack:",
      settings: {
        timeoutMs: 5_000,
        failureMode: "open",
        removeDecisions: new Set(["blocked"]),
        contextMessages: 5,
        moderateImages: true,
      },
    }),
    slack,
    log: { warn: () => {}, error: () => {} },
    onRemoved: (removal) => {
      removals.push(removal);
    },
  });
  const called = (method: string) => calls.filter((call) => call.method === method);
  return { calmlens, calls, called, downloads, removals, handle };
};

const posted = (overrides: Partial<SlackMessageEvent> = {}): SlackMessageEvent => ({
  type: "message",
  channel: "C1",
  user: "U1",
  text: "hello",
  ts: TS,
  ...overrides,
});

const later = {
  channelId: "C1",
  ts: TS,
  threadTs: null,
  authorId: "U1",
  assetId: "ast_1",
  hasImages: false,
};

describe("Slack bot", () => {
  test("deletes a blocked message as the admin and reports it as the bot, leaving allowed ones", async () => {
    const { handle, calmlens, called, removals } = setup();
    await handle(posted({ ts: "1700000000.000001" }));
    expect(called("chat.delete")).toEqual([]);

    await handle(posted({ text: "forbidden", thread_ts: "1699999999.000001" }));
    expect(called("chat.delete")).toEqual([
      {
        method: "chat.delete",
        token: "Bearer xoxp-admin",
        params: { channel: "C1", ts: TS },
      },
    ]);
    expect(called("chat.postMessage").map(({ token, params }) => [token, params.channel])).toEqual([
      ["Bearer xoxb-bot", "CLOG"],
    ]);
    const messageUrl =
      "https://acme.slack.com/archives/C1/p1700000000000100?thread_ts=1699999999.000001&cid=C1";
    expect(removals).toMatchObject([
      { channelId: "C1", threadId: "1699999999.000001", authorId: "U1", messageUrl },
    ]);
    const asset = await calmlens.assets.retrieveByExternalId({ externalId: `slack:T1:C1:${TS}` });
    expect(asset.externalUrl).toBe(messageUrl);
  });

  test("reads Slack's markup as people see it", async () => {
    const { handle, calmlens } = setup();
    await handle(
      posted({
        text: "<@U2|sam> see <https://example.com/a?b=1&amp;c=2|the docs> in <#C9|general> &lt;3 <https://example.com>",
      }),
    );
    expect(calmlens.callsTo("text.classify")[0]?.body).toMatchObject({
      content: {
        plainText:
          "@sam see the docs (https://example.com/a?b=1&c=2) in #general <3 https://example.com",
      },
    });
  });

  test("checks Slack's images with the bot's token and deletes their files with the message", async () => {
    const { handle, called, downloads } = setup();
    await handle(
      posted({
        subtype: "file_share",
        text: "",
        files: [
          {
            id: "F1",
            name: "a.png",
            mimetype: "image/png",
            url_private: "https://files.slack.com/files-pri/T1-F1/a.png",
          },
          {
            id: "F2",
            name: "b.png",
            mimetype: "image/png",
            is_external: true,
            url_private: "https://files.slack.com.evil.example/b.png",
          },
          {
            id: "F3",
            name: "notes.txt",
            mimetype: "text/plain",
            url_private: "https://files.slack.com/files-pri/T1-F3/notes.txt",
          },
        ],
      }),
    );
    expect(downloads).toEqual(["/files-pri/T1-F1/a.png"]);
    expect(called("chat.delete")).toHaveLength(1);
    expect(called("files.delete").map(({ token, params }) => [token, params.file])).toEqual([
      ["Bearer xoxp-admin", "F1"],
    ]);
  });

  test("never sends its token outside Slack", async () => {
    const requests: string[] = [];
    const slack = new SlackApi({
      botToken: "xoxb-bot",
      userToken: "xoxp-admin",
      fetch: (async (input: string) => {
        requests.push(input);
        return new Response("x");
      }) as unknown as typeof fetch,
    });
    for (const url of ["https://files.slack.com.evil.example/a", "http://files.slack.com/a"]) {
      await expect(slack.readFile(url, new AbortController().signal)).rejects.toThrow(
        "Not a Slack file",
      );
    }
    expect(requests).toEqual([]);
  });

  test("checks edits but not link previews", async () => {
    const { handle, calmlens, called } = setup();
    const message = { ts: TS, user: "U1", text: "forbidden", edited: { ts: "1700000001.000000" } };
    const changed = (previous: Partial<typeof message>) =>
      posted({
        subtype: "message_changed",
        user: undefined,
        message,
        previous_message: { ts: TS, ...previous },
      });
    await handle(changed({ edited: message.edited }));
    expect(calmlens.calls).toHaveLength(0);

    await handle(changed({ text: "hello" }));
    expect(calmlens.callsTo("text.classify")[0]?.body).toMatchObject({ overwrite: true });
    expect(called("chat.delete")[0]?.params.ts).toBe(TS);
  });

  test("ignores apps, notices, other channels and, when chosen, admins", async () => {
    const { handle, calmlens } = setup({ channelIds: ["C1"], exemptAdmins: true });
    await handle(posted({ text: "forbidden", bot_id: "B1" }));
    await handle(posted({ text: "forbidden", subtype: "channel_topic" }));
    await handle(posted({ text: "forbidden", channel: "C2" }));
    await handle(posted({ text: "forbidden", user: "UADMIN" }));
    expect(calmlens.calls).toHaveLength(0);

    await handle(posted({ text: "forbidden" }));
    expect(calmlens.callsTo("text.classify")).toHaveLength(1);
  });

  test("reports a message Slack won't delete without counting it as removed", async () => {
    const { handle, called, removals } = setup({
      answers: { "chat.delete": { ok: false, error: "cant_delete_message" } },
    });
    await handle(posted({ text: "forbidden" }));
    expect(removals).toEqual([]);
    expect(called("chat.postMessage")[0]?.params.text).toContain("/archives/C1/p1700000000000100");
  });

  test("fails when the person whose token deletes is no longer an admin", async () => {
    const { handle } = setup({
      admins: [],
      answers: { "chat.delete": { ok: false, error: "cant_delete_message" } },
    });
    await expect(handle(posted({ text: "forbidden" }))).rejects.toBeInstanceOf(NotAdminError);
  });

  test("a later decision deletes the message and its images, once", async () => {
    const { handle, calmlens, called, removals } = setup({
      answers: {
        "conversations.replies": {
          ok: true,
          messages: [
            { ts: "1699999999.000001", files: [{ id: "F0", mimetype: "image/png" }] },
            { ts: TS, files: [{ id: "F1", mimetype: "image/png" }] },
          ],
        },
      },
    });
    expect(await handle.applyDecision({ ...later, decision: "allowed" })).toBe(false);
    expect(called("chat.delete")).toEqual([]);

    expect(await handle.applyDecision({ ...later, hasImages: true, decision: "blocked" })).toBe(
      true,
    );
    expect(called("chat.delete")[0]?.params).toEqual({ channel: "C1", ts: TS });
    expect(called("files.delete").map(({ params }) => params.file)).toEqual(["F1"]);
    expect(removals.map((removal) => removal.verdict.assetIds)).toEqual([["ast_1"]]);
    expect(calmlens.calls).toHaveLength(0);
  });

  test("a later decision does nothing more about a message already gone", async () => {
    const { handle, called, removals } = setup({
      answers: { "chat.delete": { ok: false, error: "message_not_found" } },
    });
    expect(await handle.applyDecision({ ...later, decision: "blocked" })).toBe(false);
    expect(called("chat.postMessage")).toEqual([]);
    expect(removals).toEqual([]);
  });
});
