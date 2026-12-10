import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { createMockApiKey, signCommenterToken } from "calmlens/testing";
import { createNewsApi } from "../server/api";

const apiKey = createMockApiKey([
  { actions: ["comments:write"], folderId: null, includeSubfolders: true },
]);
const siteId = "site_00000000000000000001";
const origin = "http://localhost:6415";

const api = (options: { withKey?: boolean } = {}) =>
  createNewsApi({
    ...(options.withKey === false ? {} : { apiKey, projectId: "proj_00000000000000000001" }),
    siteId,
    siteOrigin: origin,
  });

const request = (path: string, init: RequestInit = {}) => new Request(`${origin}${path}`, init);

const signedInCookie = async (handle: ReturnType<typeof api>, readerId: string) => {
  const response = await handle(
    request("/api/sign-in", { method: "POST", body: JSON.stringify({ readerId }) }),
  );
  expect(response?.status).toBe(200);
  return response!.headers.getSetCookie()[0]!.split(";")[0]!;
};

afterEach(() => setSystemTime());

describe("news server", () => {
  test("signs a commenter token for the signed-in reader with the site's ID", async () => {
    const now = Date.UTC(2026, 11, 10, 12);
    setSystemTime(now);
    const handle = api();
    const cookie = await signedInCookie(handle, "reader-sam");
    const response = await handle(
      request("/api/commenter-token", { method: "POST", headers: { cookie } }),
    );
    expect(response?.status).toBe(200);
    const { token } = (await response!.json()) as { token: string };
    const expected = await signCommenterToken(
      apiKey,
      {
        siteId,
        user: { id: "reader-sam", name: "Sam Okafor", email: "sam@readers.example" },
      },
      { now },
    );
    expect(token).toBe(expected.token);
  });

  test("gives no commenter token when nobody is signed in to the site", async () => {
    const handle = api();
    const signedOut = await handle(request("/api/commenter-token", { method: "POST" }));
    expect(await signedOut!.json()).toEqual({ token: null });

    // A cookie naming a reader the site doesn't have signs nobody in.
    const forged = await handle(
      request("/api/commenter-token", {
        method: "POST",
        headers: { cookie: "calmnews_reader=reader-mallory" },
      }),
    );
    expect(await forged!.json()).toEqual({ token: null });
  });

  test("signing out clears the reader, so the next token request gets none", async () => {
    const handle = api();
    await signedInCookie(handle, "reader-ada");
    const signOut = await handle(request("/api/sign-out", { method: "POST" }));
    const cleared = signOut!.headers.getSetCookie()[0]!;
    expect(cleared).toContain("calmnews_reader=;");
    expect(cleared).toContain("Max-Age=0");
    const session = await handle(
      request("/api/session", { headers: { cookie: cleared.split(";")[0]! } }),
    );
    expect(((await session!.json()) as { reader: unknown }).reader).toBeNull();
  });

  test("refuses to sign in a reader the site doesn't have", async () => {
    const response = await api()(
      request("/api/sign-in", { method: "POST", body: JSON.stringify({ readerId: "nobody" }) }),
    );
    expect(response?.status).toBe(404);
    expect(((await response!.json()) as { code: string }).code).toBe("reader/not-found");
    expect(response!.headers.getSetCookie()).toEqual([]);
  });

  test("tells the page the site ID and never the API key", async () => {
    const response = await api()(request("/api/config"));
    const text = await response!.text();
    expect(JSON.parse(text)).toEqual({ siteId });
    expect(text).not.toContain(apiKey);
  });

  test("answers config/missing without credentials", async () => {
    const response = await api({ withKey: false })(request("/api/config"));
    expect(response?.status).toBe(503);
    expect(((await response!.json()) as { code: string }).code).toBe("config/missing");
  });

  test("leaves paths outside /api to the page", async () => {
    expect(await api()(request("/articles/larkfield-library-opens-late"))).toBeUndefined();
  });
});

describe("browser bundle", () => {
  test("never contains the API key", async () => {
    const sentinel = `${apiKey}-bundle-sentinel`;
    const outDir = `${import.meta.dir}/../node_modules/.cache/bundle-test`;
    const build = Bun.spawnSync(
      [
        "bun",
        "x",
        "--bun",
        "vite",
        "build",
        "--outDir",
        outDir,
        "--emptyOutDir",
        "--logLevel",
        "error",
      ],
      {
        cwd: `${import.meta.dir}/..`,
        env: { ...process.env, CALMLENS_API_KEY: sentinel, CALMLENS_PROJECT_ID: "proj_x" },
      },
    );
    expect(build.exitCode).toBe(0);
    const files = [...new Bun.Glob("**/*").scanSync(outDir)];
    expect(files).toContain("index.html");
    for (const file of files) {
      expect(await Bun.file(`${outDir}/${file}`).text()).not.toContain(apiKey);
    }
  }, 60_000);
});
