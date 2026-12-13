import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SettingsError } from "@calmlens/chat-kit";
import {
  ApiClient,
  authorize,
  HttpError,
  OAuthTokens,
  ReauthorizationRequired,
  readLiveSettings,
  Strikes,
  TokenFile,
} from "../src/index.ts";
import { fakeFetch } from "../src/testing.ts";

const tempFile = async () => {
  const dir = await mkdtemp(join(tmpdir(), "live-chat-"));
  return {
    file: new TokenFile(join(dir, "nested", "token.json")),
    cleanup: () => rm(dir, { recursive: true }),
  };
};

const client = { tokenUrl: "https://id.test/token", clientId: "client", clientSecret: "secret" };

describe("OAuthTokens", () => {
  test("refreshes with the stored refresh token and keeps the rotated one, readable only by its user", async () => {
    const { file, cleanup } = await tempFile();
    try {
      await file.write({ accessToken: null, refreshToken: "stored", expiresAt: null });
      const { fetch, requests } = fakeFetch(() => ({
        access_token: "access-1",
        refresh_token: "rotated",
        expires_in: 3600,
      }));
      const tokens = new OAuthTokens({ client, file, refreshToken: "from-env", fetch });

      expect(await tokens.accessToken()).toBe("access-1");
      expect(await tokens.accessToken()).toBe("access-1");
      expect(requests).toHaveLength(1);
      expect(requests[0]?.body).toMatchObject({
        grant_type: "refresh_token",
        refresh_token: "stored",
        client_id: "client",
        client_secret: "secret",
      });
      expect((await file.read())?.refreshToken).toBe("rotated");
      expect((await stat(file.path)).mode & 0o777).toBe(0o600);
    } finally {
      await cleanup();
    }
  });

  test("a refused refresh asks for authorization again", async () => {
    const { fetch } = fakeFetch(
      () => new Response('{"message":"Invalid refresh token"}', { status: 400 }),
    );
    const tokens = new OAuthTokens({ client, refreshToken: "revoked", fetch });
    await expect(tokens.accessToken()).rejects.toBeInstanceOf(ReauthorizationRequired);
    await expect(new OAuthTokens({ client, fetch }).accessToken()).rejects.toBeInstanceOf(
      ReauthorizationRequired,
    );
  });
});

describe("ApiClient", () => {
  const tokens = () => {
    let current = "old";
    return {
      accessToken: async () => current,
      refresh: async () => {
        current = "new";
        return current;
      },
    };
  };

  test("refreshes a refused token and sends the request again", async () => {
    const { fetch, requests } = fakeFetch((request) =>
      request.headers.get("Authorization") === "Bearer old"
        ? new Response("", { status: 401 })
        : { ok: true },
    );
    const api = new ApiClient({
      baseUrl: "https://api.test",
      tokens: tokens(),
      headers: { "Client-Id": "c" },
      fetch,
    });

    expect(
      await api.request("POST", "/things", {
        query: { a: "1", b: undefined, id: [2, 3] },
        body: { x: 1 },
      }),
    ).toEqual({ ok: true });
    expect(requests.map((request) => request.headers.get("Authorization"))).toEqual([
      "Bearer old",
      "Bearer new",
    ]);
    expect(requests[1]?.url.search).toBe("?a=1&id=2&id=3");
    expect(requests[1]?.headers.get("Client-Id")).toBe("c");
    expect(requests[1]?.body).toEqual({ x: 1 });
  });

  test("waits out a rate limit and retries, then fails with the status once retries run out", async () => {
    const waits: number[] = [];
    let calls = 0;
    const { fetch } = fakeFetch(() =>
      ++calls === 1 ? new Response("", { status: 429, headers: { "Retry-After": "3" } }) : null,
    );
    const api = new ApiClient({
      baseUrl: "https://api.test",
      tokens: tokens(),
      fetch,
      sleep: async (ms) => void waits.push(ms),
    });
    expect(await api.request("DELETE", "/x")).toEqual({});
    expect(waits).toEqual([3000]);

    const limited = fakeFetch(() => new Response("slow down", { status: 429 }));
    const failing = new ApiClient({
      baseUrl: "https://api.test",
      tokens: tokens(),
      fetch: limited.fetch,
      sleep: async () => {},
      maxRetries: 1,
    });
    const error = await failing.request("GET", "/x").catch((caught) => caught);
    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).status).toBe(429);
    expect(limited.requests).toHaveLength(2);
  });
});

describe("authorize", () => {
  test("exchanges the callback's code with the PKCE verifier and saves the tokens", async () => {
    const { file, cleanup } = await tempFile();
    try {
      const { fetch, requests } = fakeFetch(() => ({
        access_token: "a",
        refresh_token: "r",
        expires_in: 60,
        scope: ["chat:read"],
      }));
      let shown = "";
      const port = 40_000 + Math.floor(Math.random() * 10_000);
      const done = authorize({
        client,
        authorizeUrl: "https://id.test/authorize",
        scopes: ["chat:read", "ban"],
        params: { access_type: "offline" },
        pkce: true,
        port,
        file,
        fetch,
        show: (url) => {
          shown = url;
        },
      });
      const link = new URL(shown);
      expect(link.searchParams.get("scope")).toBe("chat:read ban");
      expect(link.searchParams.get("access_type")).toBe("offline");
      expect(link.searchParams.get("redirect_uri")).toBe(`http://localhost:${port}/callback`);

      const wrongState = await globalThis.fetch(
        `http://127.0.0.1:${port}/callback?code=c&state=nope`,
      );
      expect(wrongState.status).toBe(400);
      const callback = await globalThis.fetch(
        `http://127.0.0.1:${port}/callback?code=the-code&state=${link.searchParams.get("state")}`,
      );
      expect(callback.status).toBe(200);
      expect(await done).toEqual({ scope: "chat:read" });

      const exchange = requests[0]?.body as Record<string, string>;
      expect(exchange).toMatchObject({ grant_type: "authorization_code", code: "the-code" });
      const challenge = createHash("sha256")
        .update(exchange.code_verifier ?? "")
        .digest("base64url");
      expect(link.searchParams.get("code_challenge")).toBe(challenge);
      expect(JSON.parse(await readFile(file.path, "utf8"))).toMatchObject({
        accessToken: "a",
        refreshToken: "r",
      });
    } finally {
      await cleanup();
    }
  });
});

describe("Strikes", () => {
  test("counts an author's strikes within the window only", () => {
    const strikes = new Strikes(60_000);
    expect(strikes.add("a", 0)).toBe(1);
    expect(strikes.add("a", 30_000)).toBe(2);
    expect(strikes.add("b", 30_000)).toBe(1);
    expect(strikes.add("a", 70_000)).toBe(2);
    expect(strikes.count("a", 200_000)).toBe(0);
  });
});

describe("readLiveSettings", () => {
  const env = { CALMLENS_API_KEY: "k", CALMLENS_PROJECT_ID: "p" };

  test("reads enforcement thresholds and never moderates images", () => {
    const settings = readLiveSettings({
      ...env,
      CALMLENS_TIMEOUT_DECISIONS: "blocked",
      CALMLENS_STRIKES_TO_BAN: "3",
      CALMLENS_FAILURE_MODE: "closed",
      CALMLENS_MODERATE_IMAGES: "true",
    });
    expect([...settings.enforcement.timeoutDecisions]).toEqual(["blocked"]);
    expect(settings.enforcement.strikesToBan).toBe(3);
    expect(settings.moderation.failureMode).toBe("closed");
    expect(settings.moderation.moderateImages).toBe(false);
  });

  test("names the variable that is invalid", () => {
    const error = (() => {
      try {
        readLiveSettings({ ...env, CALMLENS_STRIKES_TO_TIMEOUT: "-1" });
      } catch (caught) {
        return caught;
      }
    })();
    expect(error).toBeInstanceOf(SettingsError);
    expect((error as SettingsError).variable).toBe("CALMLENS_STRIKES_TO_TIMEOUT");
  });
});
