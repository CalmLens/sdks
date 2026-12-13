// Calmnews's server: the only place the CalmLens API key is used. It stands in for a news site's
// own backend: a pretend sign-in for the site's readers, and a commenter token for the signed-in
// reader, which the comments widget exchanges to sign them in to CalmLens Comments.
//
// The handler takes a web `Request` and returns a `Response` (or undefined for paths it doesn't
// serve), so it runs in Vite's dev and preview servers here and in any framework that speaks
// Fetch (Hono, Next.js route handlers, Bun.serve…).

import { CalmLensServerClient } from "calmlens/server";
import { generateTestTextCode } from "calmlens/test-inputs";

/** The site's readers. A real site has its own accounts; these are synthetic. */
export const READERS = [
  { id: "reader-ada", name: "Ada Fernsby", email: "ada@readers.example" },
  { id: "reader-sam", name: "Sam Okafor", email: "sam@readers.example" },
] as const;
export type Reader = (typeof READERS)[number];

const READER_COOKIE = "calmnews_reader";

export interface NewsApiOptions {
  apiKey?: string;
  projectId?: string;
  /** The API's base URL, such as `http://localhost:6110/v1`; the hosted API by default. */
  apiUrl?: string;
  /** Where the site's pages load from; the project must list it as an origin. */
  siteOrigin?: string;
  /** The project's test input key, to offer a test code that CalmLens always refuses. */
  testInputKey?: string;
}

/** What the page needs to know: never the API key. */
export interface NewsConfig {
  projectId: string;
  apiUrl?: string;
}

const json = (body: unknown, init: ResponseInit = {}) =>
  Response.json(body, { ...init, headers: { "cache-control": "no-store", ...init.headers } });

const readerFrom = (request: Request): Reader | undefined => {
  const cookie = request.headers.get("cookie") ?? "";
  const id = cookie.match(new RegExp(`(?:^|;\\s*)${READER_COOKIE}=([^;]+)`))?.[1];
  return READERS.find((reader) => reader.id === id);
};

const readerCookie = (value: string, maxAge: number) =>
  `${READER_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

/** Register the local web origin once on the example project. */
const configureOrigin = async (client: CalmLensServerClient, origin: string) => {
  const current = await client.projects.getPlatformSettings();
  if (!current.origins.includes(origin)) {
    await client.projects.updatePlatformSettings({
      origins: [...current.origins, origin],
      revision: current.revision,
    });
  }
};

/** Returns the request handler for `/api/*`. */
export const createNewsApi = (options: NewsApiOptions) => {
  const { apiKey, projectId } = options;
  const client =
    apiKey && projectId
      ? new CalmLensServerClient({
          apiKey,
          projectId,
          ...(options.apiUrl ? { baseUrl: options.apiUrl } : {}),
        })
      : undefined;
  let setup: Promise<void> | undefined;

  return async (request: Request): Promise<Response | undefined> => {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return undefined;
    const route = `${request.method} ${pathname}`;

    if (route === "GET /api/session") {
      return json({ reader: readerFrom(request) ?? null, readers: READERS });
    }
    if (route === "POST /api/sign-in") {
      // Pretend sign-in: pick a reader. A real site checks a password or its identity provider.
      const { readerId } = (await request.json().catch(() => ({}))) as { readerId?: string };
      const reader = READERS.find((item) => item.id === readerId);
      if (!reader) return json({ code: "reader/not-found" }, { status: 404 });
      return json({ reader }, { headers: { "set-cookie": readerCookie(reader.id, 60 * 60 * 24) } });
    }
    if (route === "POST /api/sign-out") {
      return json({ reader: null }, { headers: { "set-cookie": readerCookie("", 0) } });
    }

    if (!client || !projectId) {
      return json(
        { code: "config/missing", message: "Set CALMLENS_API_KEY and CALMLENS_PROJECT_ID." },
        { status: 503 },
      );
    }
    if (route === "GET /api/config") {
      if (options.siteOrigin) {
        setup ??= configureOrigin(client, options.siteOrigin).catch((error) => {
          setup = undefined;
          throw error;
        });
        await setup;
      }
      const config: NewsConfig = {
        projectId,
        ...(options.apiUrl ? { apiUrl: options.apiUrl } : {}),
      };
      return json(config);
    }
    if (route === "POST /api/commenter-token") {
      // Signed out: no token, so the widget offers its email sign-in instead.
      const reader = readerFrom(request);
      if (!reader) return json({ token: null });
      // Signed locally with the API key; the token lasts ten minutes, long enough to exchange.
      const { token } = await client.commenterTokens.sign({
        user: { id: reader.id, name: reader.name, email: reader.email },
      });
      return json({ token });
    }
    if (route === "GET /api/test-code") {
      if (!options.testInputKey) return json({ code: "test-code/unavailable" }, { status: 404 });
      return json({ text: await generateTestTextCode("harassment", options.testInputKey) });
    }
    return json({ code: "not-found" }, { status: 404 });
  };
};
