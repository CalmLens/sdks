// Replays testdata/app-cases.json (packages/sdk-contract/appCases.ts) through the app clients:
// `CalmLensAppClient` for uploader cases, and the comments widget's API with its human check for
// comments cases. The Java and Swift app clients replay the same cases.
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { CalmLensAppClient, CalmLensError } from "../src/app";
import { CommentsApi, CommentsApiError, humanCheckRequired } from "../src/ui/comments/Api";
import { testdata } from "./testdata";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Content =
  | { bytesBase64: string }
  | { fill: { byte: number; length: number } }
  | { text: string };

interface Exchange {
  request: {
    method: string;
    path: string;
    query?: [string, string][];
    headers?: Record<string, Json>;
    json?: Json;
    form?: { options: Json; fileContentType: string; fileLength: number; fileSha256: string };
    raw?: { length: number; sha256: string };
    empty?: true;
  };
  response:
    | { status: number; body?: Json; headers?: Record<string, string> }
    | { transportError: true };
}

interface AppCase {
  name: string;
  client: "uploader" | "comments";
  options: Record<string, Json>;
  steps: {
    call: string;
    args?: Record<string, Json>;
    expect: { result: Json } | { error: { code: string; status: number | null } };
  }[];
  exchanges: Exchange[];
  humanChecks?: { mode: string; action: string }[];
}

const fixture = testdata("app-cases.json") as {
  baseUrl: string;
  cdnBaseUrl: string;
  cases: AppCase[];
};

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const bytesOf = (content: Content): Uint8Array => {
  if ("bytesBase64" in content) return new Uint8Array(Buffer.from(content.bytesBase64, "base64"));
  if ("text" in content) return new TextEncoder().encode(content.text);
  return new Uint8Array(content.fill.length).fill(content.fill.byte);
};

/** The `options` and `file` parts of an upload form. */
const readForm = (body: Uint8Array, contentType: string) => {
  const boundary = /boundary=([^;\s]+)/.exec(contentType)?.[1];
  if (!boundary) throw new Error("The form has no boundary");
  const text = Buffer.from(body).toString("latin1");
  const parts = text.split(`--${boundary}`).slice(1, -1);
  return parts.map((part) => {
    const split = part.indexOf("\r\n\r\n");
    const headers = part.slice(2, split);
    const content = Buffer.from(part.slice(split + 4, part.length - 2), "latin1");
    return { headers, content: new Uint8Array(content) };
  });
};

/** Checks one header against the fixture's matcher; `$uuid` labels must map to one key each. */
const checkHeader = (
  name: string,
  actual: string | null,
  want: Json,
  labels: Map<string, string>,
) => {
  if (want && typeof want === "object" && !Array.isArray(want)) {
    if ("$absent" in want) return expect(actual, name).toBeNull();
    if ("$regex" in want)
      return expect(actual ?? "", name).toMatch(new RegExp(want.$regex as string));
    if ("$uuid" in want) {
      const suffix = (want.suffix as string | undefined) ?? "";
      expect(actual, name).not.toBeNull();
      expect(actual!.endsWith(suffix), `${name} ends with ${suffix}`).toBe(true);
      const key = actual!.slice(0, actual!.length - suffix.length);
      const label = want.$uuid as string;
      const known = labels.get(label);
      if (known === undefined) {
        expect([...labels.values()], `${name}: ${label} is a new key`).not.toContain(key);
        labels.set(label, key);
      } else expect(key, `${name}: ${label} is the same key`).toBe(known);
      return;
    }
  }
  expect(actual, name).toBe(want as string);
};

const sortPairs = (pairs: [string, string][]) =>
  [...pairs].sort((a, b) => `${a[0]}=${a[1]}`.localeCompare(`${b[0]}=${b[1]}`));

/** A fetch that answers each request with the next exchange, after checking it. */
const scripted = (appCase: AppCase) => {
  let index = 0;
  const labels = new Map<string, string>();
  // A mismatch thrown from fetch reads as a transport failure, which the client may retry: the
  // first one is kept and reported as the case's failure.
  let mismatch: unknown;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      return await answer(new Request(input, init));
    } catch (error) {
      mismatch ??= error;
      throw error;
    }
  }) as typeof fetch;
  const answer = async (request: Request) => {
    const exchange = appCase.exchanges[index++];
    if (!exchange)
      throw new Error(
        `${appCase.name}: request ${index} wasn't expected: ${request.method} ${request.url}`,
      );
    const url = new URL(request.url);
    const want = exchange.request;
    expect(`${request.method} ${url.origin}${url.pathname}`).toBe(
      `${want.method} ${new URL(fixture.baseUrl).origin}${want.path}`,
    );
    if (want.query)
      expect(sortPairs([...url.searchParams] as [string, string][])).toEqual(sortPairs(want.query));
    for (const [name, value] of Object.entries(want.headers ?? {}))
      checkHeader(name, request.headers.get(name), value, labels);
    const body = new Uint8Array(await request.arrayBuffer());
    if (want.empty) expect(body.byteLength).toBe(0);
    if (want.json !== undefined)
      expect(JSON.parse(new TextDecoder().decode(body))).toEqual(want.json);
    if (want.raw) expect({ length: body.byteLength, sha256: sha256(body) }).toEqual(want.raw);
    if (want.form) {
      const [options, file, ...rest] = readForm(body, request.headers.get("content-type") ?? "");
      expect(rest).toHaveLength(0);
      expect(options!.headers).toContain('name="options"');
      expect(JSON.parse(new TextDecoder().decode(options!.content))).toEqual(want.form.options);
      expect(file!.headers).toContain('name="file"');
      expect(file!.headers).toContain(`Content-Type: ${want.form.fileContentType}`);
      expect({ length: file!.content.byteLength, sha256: sha256(file!.content) }).toEqual({
        length: want.form.fileLength,
        sha256: want.form.fileSha256,
      });
    }
    if ("transportError" in exchange.response) throw new TypeError("fetch failed");
    const { status, body: responseBody, headers } = exchange.response;
    return new Response(responseBody === undefined ? null : JSON.stringify(responseBody), {
      status,
      headers: { "content-type": "application/json", ...headers },
    });
  };
  return {
    fetchImpl,
    mismatch: () => mismatch,
    done: () =>
      expect(index, `${appCase.name}: every exchange happened`).toBe(appCase.exchanges.length),
  };
};

const projectAsset = (asset: Awaited<ReturnType<CalmLensAppClient["assets"]["create"]>>) => ({
  id: asset.id,
  uploadStatus: asset.upload.status,
  classificationStatus: asset.classification.status,
  decision: asset.classification.moderation?.decision ?? null,
});

const uploadOptions = (args: Record<string, Json>) => {
  const content = args.content as Content;
  if ("text" in content) return { name: args.name as string, content: { plainText: content.text } };
  return {
    name: args.name as string,
    content: { uint8Array: bytesOf(content), type: args.contentType as string },
  };
};

const runUploader = async (
  appCase: AppCase,
  fetchImpl: typeof fetch,
  checks: { mode: string; action: string }[],
) => {
  const { uploaderId, uploadToken, humanCheckToken, projectId, partSizeBytes } = appCase.options;
  const client = new CalmLensAppClient({
    uploaderId: uploaderId as string,
    ...(uploadToken ? { token: uploadToken as string } : {}),
    ...(projectId ? { projectId: projectId as string } : {}),
    ...(partSizeBytes ? { partSizeBytes: partSizeBytes as number } : {}),
    ...(humanCheckToken
      ? {
          humanCheck: async (required: { mode: string; action: string }) => {
            checks.push({ mode: required.mode, action: required.action });
            return humanCheckToken as string;
          },
        }
      : {}),
    baseUrl: fixture.baseUrl,
    cdnBaseUrl: fixture.cdnBaseUrl,
    fetch: fetchImpl,
    retryBaseDelayMs: 0,
  } as ConstructorParameters<typeof CalmLensAppClient>[0]);
  return async (call: string, args: Record<string, Json> = {}): Promise<Json> => {
    switch (call) {
      case "create":
        return projectAsset(await client.assets.create(uploadOptions(args) as never));
      case "classify":
        return projectAsset(await client.assets.classify(uploadOptions(args) as never));
      case "retrieve":
        return projectAsset(await client.assets.retrieve({ assetId: args.assetId as string }));
      case "getTheme":
        return (await client.getTheme()).theme as unknown as Json;
      case "getAssetUrl":
        return { url: client.cdn.getAssetUrl(args as never) };
      default:
        throw new Error(`Unknown uploader call ${call}`);
    }
  };
};

const runComments = (
  appCase: AppCase,
  fetchImpl: typeof fetch,
  checks: { mode: string; action: string }[],
) => {
  const { projectId, session, humanCheckToken } = appCase.options;
  const api = new CommentsApi({
    projectId: projectId as string,
    namespace: appCase.options.namespace as string | undefined,
    baseUrl: fixture.baseUrl,
    fetch: (url, init) => fetchImpl(url, init),
  });
  api.session = (session as string | undefined) ?? undefined;
  const reader = (author: { authorId: string; name: string }) => ({
    authorId: author.authorId,
    name: author.name,
    signedIn: !!api.session,
  });
  return async (call: string, args: Record<string, Json> = {}): Promise<Json> => {
    switch (call) {
      case "signIn": {
        const signedIn = await api.signInWithToken(args.token as string);
        api.session = signedIn.session;
        return reader(signedIn.author);
      }
      case "list": {
        const page = await api.listComments({
          thread: args.thread as string,
          ...(args.sort ? { sort: args.sort as never } : {}),
          ...(args.cursor ? { cursor: args.cursor as string } : {}),
          ...(args.parentId ? { parentId: args.parentId as string } : {}),
        });
        return {
          threadStatus: page.thread.status,
          postIds: page.posts.map((post) => post.id),
          replyIds: Object.fromEntries(
            page.posts
              .filter((post) => post.replies?.length)
              .map((post) => [post.id, post.replies!.map((reply) => reply.id)]),
          ),
          nextCursor: page.nextCursor,
        };
      }
      case "post": {
        const body = {
          thread: { key: args.thread as string },
          ...(args.parentId ? { parentId: args.parentId as string } : {}),
          body: args.body as string,
        };
        // The widget's flow: a refusal that asks for the check runs it, gets a pass and posts again.
        const posted = await api.postComment(body).catch(async (error) => {
          const required = humanCheckRequired(error);
          if (!required || !humanCheckToken) throw error;
          checks.push({ mode: required.mode, action: required.action });
          await api.createHumanPass(humanCheckToken as string);
          return api.postComment(body);
        });
        return { id: posted.id, status: posted.status };
      }
      case "edit": {
        const edited = await api.editComment(args.commentId as string, args.body as string);
        return { id: edited.id, status: edited.status };
      }
      case "delete":
        await api.deleteComment(args.commentId as string);
        return null;
      case "setLiked":
        return {
          likes: (await api.setLike(args.commentId as string, args.liked as boolean)).likes,
        };
      case "report":
        await api.reportComment(args.commentId as string, args.reason as string | undefined);
        return null;
      case "count": {
        const threads = args.threads as string[];
        const counts = await api.countComments(threads);
        return Object.fromEntries(threads.map((key) => [key, counts[key] ?? 0]));
      }
      case "me":
        return reader(await api.getMe());
      case "deleteMe":
        await api.deleteMe();
        api.session = undefined;
        return { signedIn: false };
      case "signOut":
        await api.endSession();
        api.session = undefined;
        return { signedIn: false };
      default:
        throw new Error(`Unknown comments call ${call}`);
    }
  };
};

describe("app client cases", () => {
  for (const appCase of fixture.cases) {
    test(appCase.name, async () => {
      const { fetchImpl, mismatch, done } = scripted(appCase);
      const checks: { mode: string; action: string }[] = [];
      const run =
        appCase.client === "uploader"
          ? await runUploader(appCase, fetchImpl, checks)
          : runComments(appCase, fetchImpl, checks);
      for (const step of appCase.steps) {
        if ("result" in step.expect) {
          const result = await run(step.call, step.args).catch((error: unknown) => {
            throw mismatch() ?? error;
          });
          expect(result).toEqual(step.expect.result);
        } else {
          const error = await run(step.call, step.args).then(
            () => undefined,
            (thrown: unknown) => thrown,
          );
          if (mismatch()) throw mismatch();
          expect(error instanceof CalmLensError || error instanceof CommentsApiError).toBe(true);
          const { code, status } = error as CalmLensError;
          expect({ code, status: status ?? null }).toEqual(step.expect.error);
        }
      }
      if (mismatch()) throw mismatch();
      expect(checks).toEqual(appCase.humanChecks ?? []);
      done();
    });
  }
});
