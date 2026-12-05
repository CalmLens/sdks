import { describe, expect, test } from "bun:test";
import { CalmLensAppClient } from "../src/app";
import { getClientOverheadMs, parseServerTiming } from "../src/client/CalmLensServerTiming";
import { CalmLensError, CalmLensServerClient, type RequestAttempt } from "../src/server";
import { createMockApiKey, MockCalmLensServerClient } from "../src/testing";
import { testdata } from "./testdata";

interface Fixture {
  parse: { name: string; header: string | null; expected: unknown }[];
  overhead: { durationMs: number; header: string | null; clientOverheadMs: number | null }[];
}
const fixture: Fixture = testdata("server-timing.json");

const HEADER = 'total;dur=380.5;desc="1", db;dur=120.5;desc="4", moderation;dur=210;desc="1"';
const TIMING = { totalMs: 380.5, phases: { db: 120.5, moderation: 210 }, cold: false };
const FOLDER = { id: "fldr_1", name: "Folder", parentId: null, createdAt: 1, updatedAt: 1 };

describe("Server-Timing contract (testdata/server-timing.json)", () => {
  for (const { name, header, expected } of fixture.parse) {
    test(`parses: ${name}`, () => {
      expect(parseServerTiming(header)).toEqual(expected as never);
    });
  }
  for (const { durationMs, header, clientOverheadMs } of fixture.overhead) {
    test(`client overhead of ${durationMs} ms with ${JSON.stringify(header)}`, () => {
      expect(getClientOverheadMs(durationMs, parseServerTiming(header))).toBe(clientOverheadMs);
    });
  }
});

/** A server client whose attempts and log lines are recorded. */
const serverClient = (
  respond: (signal: AbortSignal) => Response | Promise<Response>,
  options: Record<string, unknown> = {},
) => {
  const attempts: RequestAttempt[] = [];
  const lines: string[] = [];
  const client = new CalmLensServerClient({
    apiKey: "sk_test_timing",
    projectId: "project-1",
    fetch: (async (_input: RequestInfo | URL, init?: RequestInit) =>
      respond(init!.signal!)) as typeof fetch,
    onAttempt: (attempt) => attempts.push(attempt),
    logLevel: "debug",
    logger: { debug: (line) => lines.push(line), info: (line) => lines.push(line) },
    ...options,
  } as never);
  return { client, attempts, lines };
};

describe("request timing on attempts and errors", () => {
  test("an attempt whose response has Server-Timing gets the parsed timing and the rest as overhead", async () => {
    // The response takes at least 30 ms to arrive, of which the server reports 2.5 ms.
    const { client, attempts } = serverClient(async () => {
      await Bun.sleep(30);
      return Response.json(FOLDER, {
        headers: { "server-timing": 'cold, total;dur=2.5, db;dur=1.5;desc="2"' },
      });
    });
    await client.folders.retrieve({ folderId: "fldr_1" });
    expect(attempts).toHaveLength(1);
    const [attempt] = attempts;
    expect(attempt!.serverTiming).toEqual({ totalMs: 2.5, phases: { db: 1.5 }, cold: true });
    expect(attempt!.durationMs).toBeGreaterThanOrEqual(29);
    expect(attempt!.clientOverheadMs).toBe(attempt!.durationMs - 2.5);
  });

  test("an attempt without Server-Timing has null timing", async () => {
    const { client, attempts } = serverClient(() => Response.json(FOLDER));
    await client.folders.retrieve({ folderId: "fldr_1" });
    expect(
      attempts.map(({ serverTiming, clientOverheadMs }) => ({ serverTiming, clientOverheadMs })),
    ).toEqual([{ serverTiming: null, clientOverheadMs: null }]);
  });

  test("an API error carries its final attempt's timing", async () => {
    const { client, attempts } = serverClient(() =>
      Response.json(
        { code: "folder/not-found", message: "No such folder" },
        { status: 404, headers: { "server-timing": HEADER, "x-request-id": "req_404" } },
      ),
    );
    const error = await client.folders.retrieve({ folderId: "fldr_1" }).catch((caught) => caught);
    expect(error).toBeInstanceOf(CalmLensError);
    expect({
      code: error.code,
      requestId: error.requestId,
      serverTiming: error.serverTiming,
      clientOverheadMs: error.clientOverheadMs,
    }).toEqual({
      code: "folder/not-found",
      requestId: "req_404",
      serverTiming: TIMING,
      clientOverheadMs: attempts.at(-1)!.clientOverheadMs,
    });
    expect(error.clientOverheadMs).toBeNumber();
  });

  test("a timeout has null timing on the attempt and the error", async () => {
    const { client, attempts } = serverClient(
      (signal) =>
        new Promise<Response>((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason)),
        ),
      { timeoutMs: 10, maxRetries: 0 },
    );
    const error = await client.folders.retrieve({ folderId: "fldr_1" }).catch((caught) => caught);
    expect({
      code: error.code,
      serverTiming: error.serverTiming,
      clientOverheadMs: error.clientOverheadMs,
    }).toEqual({ code: "sdk/timeout", serverTiming: null, clientOverheadMs: null });
    expect(
      attempts.map(({ errorCode, serverTiming, clientOverheadMs }) => ({
        errorCode,
        serverTiming,
        clientOverheadMs,
      })),
    ).toEqual([{ errorCode: "sdk/timeout", serverTiming: null, clientOverheadMs: null }]);
  });

  test("the debug line gives the server's total and its largest phases", async () => {
    const { client, lines } = serverClient(() =>
      Response.json(FOLDER, {
        headers: {
          "server-timing":
            "total;dur=500, db;dur=1, moderation;dur=300, upload-body;dur=120, kv;dur=40",
        },
      }),
    );
    await client.folders.retrieve({ folderId: "fldr_1" });
    expect(lines).toHaveLength(1);
    // The three largest phases are named; a smaller fourth isn't.
    for (const phase of ["moderation", "upload-body", "kv"]) expect(lines[0]).toContain(phase);
    expect(lines[0]).not.toContain(" db ");
    expect(lines[0]).not.toContain("sk_test_timing");
  });

  test("the app client's attempts get timing too", async () => {
    const attempts: RequestAttempt[] = [];
    const client = new CalmLensAppClient({
      uploadPresetId: "preset_4Lk8Qw2Xm9Rt5Vb3Nc7P",
      fetch: (async () =>
        Response.json(
          { id: "asset-1", name: "a.png", createdAt: 1, upload: { status: "completed" } },
          { headers: { "server-timing": HEADER } },
        )) as unknown as typeof fetch,
      onAttempt: (attempt) => attempts.push(attempt),
    });
    await client.assets.retrieve({ assetId: "asset-1" }).catch(() => undefined);
    expect(attempts.map(({ serverTiming }) => serverTiming)).toEqual([TIMING]);
  });

  test("the mock's API answers carry server timing like live ones, and its network failures none", async () => {
    const attempts: RequestAttempt[] = [];
    const mock = new MockCalmLensServerClient({
      apiKey: createMockApiKey(),
      onAttempt: (attempt) => attempts.push(attempt),
    });
    await mock.text.classify({ text: "Hello" });
    const error = await mock.folders
      .retrieve({ folderId: "fldr_missing" })
      .catch((caught) => caught);
    expect(error.code).toBe("folder/not-found");
    mock.failNextRequest("transport-error");
    const failed = await mock.assets.list().catch((caught) => caught);
    expect(failed.code).toBe("sdk/transport-error");
    // Without useTimers no time passes in the mock, so the server's total is 0 ms.
    const timed = { serverTiming: { totalMs: 0, phases: {}, cold: false }, clientOverheadMs: 0 };
    expect(
      [...attempts, error, failed].map(({ operation, serverTiming, clientOverheadMs }) => ({
        operation,
        serverTiming,
        clientOverheadMs,
      })),
    ).toEqual([
      { operation: "text.classify", ...timed },
      { operation: "folders.retrieve", ...timed },
      { operation: "assets.list", serverTiming: null, clientOverheadMs: null },
      { operation: undefined, ...timed },
      { operation: undefined, serverTiming: null, clientOverheadMs: null },
    ]);
  });
});
