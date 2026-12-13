import { Moderator } from "@calmlens/chat-kit";
import { createMockApiKey, MockCalmLensServerClient } from "calmlens/testing";
import type { Log } from "./LiveModerator.ts";
import type { EnforcementSettings } from "./Settings.ts";

/** Text containing this word is blocked by `mockCalmLens`, and `"purge me"` purged. */
export const BLOCKED_WORD = "forbidden";

/** A mock CalmLens that blocks text containing `BLOCKED_WORD` and allows the rest. */
export const mockCalmLens = () =>
  new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    mockOptions: {
      moderate: ({ content }) => {
        const text = content.text ?? "";
        if (text.includes("purge me")) return "purged";
        if (text.includes(BLOCKED_WORD)) return "blocked";
        return "allowed";
      },
    },
  });

export const testModerator = (
  client: ConstructorParameters<typeof Moderator>[0]["client"],
  prefix: string,
  overrides: Partial<ConstructorParameters<typeof Moderator>[0]["settings"]> = {},
) =>
  new Moderator({
    client,
    externalIdPrefix: prefix,
    settings: {
      timeoutMs: 2_000,
      failureMode: "open",
      removeDecisions: new Set(["blocked", "purged", "age-restricted"]),
      contextMessages: 5,
      moderateImages: false,
      ...overrides,
    },
  });

export const enforcementSettings = (
  overrides: Partial<EnforcementSettings> = {},
): EnforcementSettings => ({
  timeoutDecisions: new Set(),
  timeoutSeconds: 600,
  banDecisions: new Set(),
  strikesToTimeout: 0,
  strikesToBan: 0,
  strikeWindowMinutes: 60,
  enforceAuthorStatus: false,
  moderateModerators: false,
  dryRun: false,
  ...overrides,
});

/** A log that keeps its lines, for tests. */
export const memoryLog = () => {
  const lines: { level: string; message: string; details?: Record<string, unknown> }[] = [];
  const log: Log = {
    info: (message, details) => lines.push({ level: "info", message, details }),
    warn: (message, details) => lines.push({ level: "warn", message, details }),
    error: (message, details) => lines.push({ level: "error", message, details }),
  };
  return { log, lines };
};

/** A recorded HTTP request, with its JSON or form body parsed. */
export interface RecordedRequest {
  method: string;
  url: URL;
  headers: Headers;
  body: unknown;
}

/**
 * A fake `fetch` for a platform's HTTP API: each request is recorded and answered by `respond`,
 * which returns a Response (or a body to send as JSON with 200).
 */
export const fakeFetch = (
  respond: (request: RecordedRequest) => Response | unknown | Promise<Response | unknown>,
) => {
  const requests: RecordedRequest[] = [];
  const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    const raw = init.body;
    let body: unknown;
    if (raw instanceof URLSearchParams) body = Object.fromEntries(raw);
    else if (typeof raw === "string")
      body = headers.get("Content-Type")?.includes("json") ? JSON.parse(raw) : raw;
    const request: RecordedRequest = {
      method: init.method ?? "GET",
      url: new URL(input instanceof Request ? input.url : input),
      headers,
      body,
    };
    requests.push(request);
    const answer = await respond(request);
    return answer instanceof Response ? answer : Response.json(answer ?? {});
  }) as typeof fetch;
  return { fetch: fetchImpl, requests };
};
