// Replays the shared SDK contract fixtures that packages/sdk-contract/generate.ts writes to
// sdks/go/testdata (format in packages/sdk-contract/README.md): webhook parsing,
// transform options, mock behaviour scenarios, the server SDK surface and rejections.
// Each fixture case is its own test.
import { describe, expect, it, test } from "bun:test";
import { Buffer } from "node:buffer";
import {
  checkTransformOptions,
  isAcceptedUploadMimeType,
  parseTransformSelector,
  serializeTransform,
} from "../src/client/CalmLensUtils";
import * as server from "../src/server";
import { CalmLensError, parseWebhookEvent } from "../src/server";
import * as testing from "../src/testing";
import { createMockApiKey, MockCalmLensServerClient } from "../src/testing";
import { textLinks } from "../src/testing/MockTextLinks";
import { type MockValidationVariant, mockValidationMessage } from "../src/testing/MockValidation";
import { eventPages, expectErrorKind, testdata } from "./testdata";

describe("webhook parsing", () => {
  const { parsing } = testdata("webhooks.json") as {
    parsing: {
      body: string;
      secret: string;
      timestamp: string;
      signature: string;
      now: number;
      expectedType: string;
      expectedFactKey: string;
    }[];
  };
  for (const fixture of parsing) {
    it(`parses a ${fixture.expectedType} event with its ${fixture.expectedFactKey} fact`, async () => {
      const parsed = await parseWebhookEvent({
        ...fixture,
        payload: fixture.body,
        now: fixture.now * 1000,
      });
      expect(parsed).toEqual(JSON.parse(fixture.body));
      expect(parsed.type).toBe(fixture.expectedType);
      expect(parsed.facts?.[0]?.key).toBe(fixture.expectedFactKey);
    });
  }
});

describe("transform options", () => {
  const { cases }: { cases: { options: Record<string, unknown>; selector: string }[] } =
    testdata("transform-options.json");
  for (const { options, selector } of cases) {
    test(`serializes ${JSON.stringify(options)} to ${selector}`, () => {
      expect(serializeTransform(options)).toBe(selector);
    });
    test(`the mock CDN reads ${selector} back`, () => {
      const { options: parsed } = parseTransformSelector(selector);
      expect(serializeTransform(parsed!)).toBe(selector);
    });
  }
  test("the mock CDN reads list items into a list, in index order", () => {
    expect(
      parseTransformSelector("overlays.0.asset=a,overlays.1.color=FFF,overlays.1.text=Hi").options,
    ).toEqual({ overlays: [{ asset: "a" }, { color: "#fff", text: "Hi" }] });
  });
  for (const selector of [
    "overlays.1.asset=a",
    "overlays.0.asset=a,overlays.2.asset=b",
    "overlays.00.asset=a",
    "overlays.0.asset=a,overlays.name=b",
    "overlays.0=a",
    "0.asset=a",
  ]) {
    test(`the mock CDN refuses ${selector}`, () => {
      expect(() => parseTransformSelector(selector)).toThrow("Invalid transform selector");
    });
  }
  const {
    invalid,
  }: {
    invalid: { options: Record<string, unknown>; unknownKeys: string[]; invalidKeys: string[] }[];
  } = testdata("transform-options.json");
  for (const { options, unknownKeys, invalidKeys } of invalid) {
    test(`sends ${JSON.stringify(options)}, leaving the keys it names to the CDN`, () => {
      const client = new server.CalmLensServerClient({ apiKey: "key", projectId: "project-1" });
      const url = client.cdn.getAssetUrl({
        assetId: "asset-1",
        resource: "rendered",
        transform: options as never,
      });
      expect(url).toBe(
        `https://cdn.calmlens.com/v1/assets/project-1/asset-1/rendered/${serializeTransform(options as never)}`,
      );
      // The mock CDN's check, which refuses them with transform-options/invalid as the CDN does.
      expect(checkTransformOptions(options)).toEqual({ unknownKeys, invalidKeys });
    });
  }
});

describe("upload MIME types", () => {
  const { refused }: { refused: string[] } = testdata("upload-mime-types.json");
  for (const type of refused) {
    test(`sends an upload of ${type} and raises the API's refusal`, async () => {
      const sent: string[] = [];
      const client = new server.CalmLensServerClient({
        apiKey: "key",
        projectId: "project-1",
        maxRetries: 0,
        fetch: async (input) => {
          sent.push(String(input));
          return Response.json(
            {
              code: "upload/unsupported-type",
              message: "Unsupported type",
              details: { mimeType: type, source: "calmlens" },
            },
            { status: 415 },
          );
        },
      });
      await expect(
        client.assets.create({ name: "x", content: { base64: "aGVsbG8=", type } }),
      ).rejects.toMatchObject({ code: "upload/unsupported-type", status: 415 });
      expect(sent).toHaveLength(1);
      // The mock API's check, which refuses it as the API does.
      expect(isAcceptedUploadMimeType(type)).toBe(false);
    });
  }
});

// ---- Links in text --------------------------------------------------------------------------
// The links the mock lists for a text asset, which the API's own link detection found in each text
// (packages/sdk-contract/mockTextLinks.ts).
describe("text-links.json", () => {
  const { cases }: { cases: { text: string; links: string[] }[] } = testdata("text-links.json");
  for (const { text, links } of cases) {
    it(JSON.stringify(text), () => expect(textLinks(text)).toEqual(links));
  }
});

// ---- Shared mock behaviour scenarios ------------------------------------------------------
// packages/sdk-contract/mockScenarios.ts writes them and every SDK's offline mock replays them.
// The format (operations, `$ref`/`$concat`/`$withoutSuffix`/`$base64Repeat` values, `repeat`, and the `result`,
// `sameAs`, `error` and `cdn` expectations) is described in packages/sdk-contract/README.md
// under "Mock behaviour scenarios".
type ScenarioStep = {
  operation: string;
  args?: Record<string, unknown>;
  requestOptions?: Record<string, unknown>;
  save?: string;
  repeat?: number;
  expect?: {
    result?: Record<string, unknown>;
    sameAs?: string;
    httpStatus?: number;
    error?: {
      code: string;
      status: number | null;
      details?: Record<string, unknown>;
      retryAfter?: number;
    };
    cdn?: {
      status: number;
      code?: string;
      body?: string;
      bodyPrefixBase64?: string;
      headers?: Record<string, unknown>;
      headersPresent?: string[];
    };
  };
};
/** A decision as the builder makes it: a status, or a status with `flag` and `notEvaluated` calls. */
type DecisionSpec =
  | string
  | {
      status: string;
      flags?: { category: string; score: number; qualifiers?: Record<string, number> }[];
      notEvaluated?: string[];
      regions?: { region: string; status: string; rule: string; category?: string }[];
      pendingReview?: { reason: string; uncertainCategories?: string[] };
      ocr?: { text: string | null; textRegions?: unknown[] };
      linkDetection?: { qrCodes?: unknown[]; links?: unknown[] };
      personDetection?: { people: unknown[] };
      faceDetection?: { faces: unknown[] };
    };
type Scenario = {
  name: string;
  mock: {
    moderate?: {
      queued?: DecisionSpec;
      analyzed?: DecisionSpec;
      byName?: Record<string, DecisionSpec>;
    };
    apiKeyGrants?: unknown[];
    maxRetries?: number;
    defaultProject?: true;
    completeProcessing?: true;
  };
  steps: ScenarioStep[];
};
const { scenarios }: { scenarios: Scenario[] } = testdata("mock-scenarios.json");

/** Follows a dotted path: numeric segments index arrays, `length` is an array's length. */
const at = (value: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((current, segment) => {
    if (Array.isArray(current))
      return segment === "length" ? current.length : current[Number(segment)];
    return current && typeof current === "object"
      ? (current as Record<string, unknown>)[segment]
      : undefined;
  }, value);

const isMarker = (value: unknown, key: string): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value) && key in value;

/** Resolves `$ref`, `$concat`, `$withoutSuffix` and `$base64Repeat` values (see the README). */
const resolveRefs = (value: unknown, saved: Record<string, unknown>): unknown => {
  if (isMarker(value, "$ref")) {
    // `<save>` alone is the whole saved result.
    const [name, ...path] = String(value.$ref).split(".");
    return path.length ? at(saved[name!], path.join(".")) : saved[name!];
  }
  if (isMarker(value, "$concat")) {
    return (value.$concat as unknown[]).map((part) => String(resolveRefs(part, saved))).join("");
  }
  if (isMarker(value, "$withoutSuffix")) {
    const { value: marked, suffix } = value.$withoutSuffix as { value: unknown; suffix: string };
    const text = String(resolveRefs(marked, saved));
    return text.endsWith(suffix) ? text.slice(0, -suffix.length) : text;
  }
  if (isMarker(value, "$base64Repeat")) {
    const { text, count } = value.$base64Repeat as { text: string; count: number };
    return Buffer.from(text.repeat(count), "utf8").toString("base64");
  }
  if (Array.isArray(value)) return value.map((item) => resolveRefs(item, saved));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, resolveRefs(item, saved)]),
    );
  }
  return value;
};

/** Builds `spec` with the decision builder, in the order the fixture lists its calls. */
const buildDecision = (spec: DecisionSpec) => {
  if (typeof spec === "string") return testing.mockDecision(spec as never);
  const decision = testing.mockDecision(spec.status as never);
  for (const { category, score, qualifiers } of spec.flags ?? []) {
    decision.flag(category as never, score, qualifiers);
  }
  for (const category of spec.notEvaluated ?? []) decision.notEvaluated(category as never);
  for (const { region, status, rule, category } of spec.regions ?? []) {
    decision.region(region as never, status as never, rule, category as never);
  }
  if (spec.pendingReview) {
    const { reason, uncertainCategories } = spec.pendingReview;
    decision.pendingReview(reason as never, uncertainCategories as never);
  }
  if (spec.ocr) decision.withOcr(spec.ocr.text, spec.ocr.textRegions as never);
  if (spec.linkDetection) {
    decision.withLinkDetection(
      spec.linkDetection.qrCodes as never,
      spec.linkDetection.links as never,
    );
  }
  if (spec.personDetection) decision.withPersonDetection(spec.personDetection.people as never);
  if (spec.faceDetection) decision.withFaceDetection(spec.faceDetection.faces as never);
  return decision;
};

/** What a `cdn.serve` step returns: the response's status, error code, bytes and headers. */
type ServedResponse = { status: number; code?: string; bytes: Uint8Array; headers: Headers };

const collect = async (items: AsyncIterable<unknown>) => {
  const all: unknown[] = [];
  for await (const item of items) all.push(item);
  return all;
};

const runScenarioStep = async (
  client: MockCalmLensServerClient,
  operation: string,
  args: Record<string, unknown>,
  moderateCalls: unknown[],
  requestOptions?: Record<string, unknown>,
): Promise<unknown> => {
  /** The failure options `mock.failNext` and `mock.failRequests` pass on. */
  const failureOptions = () => ({
    ...(args.operation !== undefined && { operation: args.operation as never }),
    ...(args.times !== undefined && { times: args.times as number }),
    ...(args.details !== undefined && { details: args.details as Record<string, unknown> }),
    ...(args.retryAfter !== undefined && { retryAfter: args.retryAfter as number }),
  });
  switch (operation) {
    case "mock.completeProcessing":
      return JSON.parse(
        JSON.stringify(
          await client.completeProcessing(
            args.assetId as string,
            args.decision === undefined ? undefined : buildDecision(args.decision as DecisionSpec),
          ),
        ),
      );
    case "mock.moderateCalls":
      return moderateCalls;
    case "mock.buildDecision":
      buildDecision(args as DecisionSpec);
      return null;
    case "mock.requests":
      return client.calls.map(({ method, path, query, status }) => ({
        method,
        path,
        query,
        status: status ?? null,
      }));
    case "mock.clearRequests":
      client.clearCalls();
      return null;
    case "mock.decide":
      return client.decide(args.assetId as string, args.outcome as never);
    case "mock.enqueueEvent":
      return client.enqueueEvent(args as never);
    case "mock.grant":
      client.setApiKeyGrants(args.grants as never);
      return null;
    case "mock.failNext":
      client.failNextRequest(args.failure as never, failureOptions());
      return null;
    case "mock.failRequests":
      client.failRequests(args.failure as never, failureOptions());
      return null;
    case "mock.clearFailures":
      client.clearFailures();
      return null;
    case "mock.serveUrl": {
      const { base64, type } = args.content as { base64: string; type: string };
      client.serveUrl(args.url as string, {
        content: new Uint8Array(Buffer.from(base64, "base64")),
        type,
      });
      return null;
    }
    case "mock.receiveUploaderUpload": {
      // A browser's upload through the preset: the app client sends it to the mock's API.
      const { base64, type } = args.content as { base64: string; type: string };
      const app = new testing.MockCalmLensAppClient({
        uploaderId: args.uploaderId as string,
        mockOptions: { server: client },
      });
      const upload = {
        name: args.name as string,
        content: { data: new Uint8Array(Buffer.from(base64, "base64")), type },
      };
      const uploaded =
        args.wait === false ? await app.assets.create(upload) : await app.assets.classify(upload);
      return JSON.parse(JSON.stringify(await client.assets.retrieve({ assetId: uploaded.id })));
    }
    case "cdn.getAssetInfo": {
      const { url, ...options } = args as { url: string };
      return JSON.parse(JSON.stringify(await client.cdn.getAssetInfo(url, options)));
    }
    case "mock.fetchCdn":
    case "cdn.serve": {
      const response =
        operation === "cdn.serve"
          ? await client.cdn.serve(args as never)
          : await client.fetchCdn(args.url as string);
      const bytes = new Uint8Array(await response.arrayBuffer());
      const code = response.headers.get("content-type")?.startsWith("application/json")
        ? (JSON.parse(new TextDecoder().decode(bytes)) as { code?: string }).code
        : undefined;
      return { status: response.status, code, bytes, headers: response.headers };
    }
    // The event is the helper's only argument, not an options object.
    case "events.retrieveAsset":
      return JSON.parse(
        JSON.stringify(
          await client.events.retrieveAsset(args.event as { assetId?: string | null }),
        ),
      );
    // Iterating events yields every page in order, as every SDK's event iterator does.
    case "events.pages":
    case "events.iterate":
      return JSON.parse(
        JSON.stringify(
          await collect(eventPages(client.events.list(args), (args as { cursor?: string }).cursor)),
        ),
      );
  }
  // `assets.create` calls client.assets.create; `ensureLens` calls client.ensureLens.
  const path = operation.split(".");
  const owner = path
    .slice(0, -1)
    .reduce<any>((target, key) => target[key], client as unknown as Record<string, unknown>);
  // Iterating a list (`assets.iterate` iterates `assets.list`) yields its items in order.
  const name = path.at(-1)!.replace(/^iterate/, "list");
  const method = owner[name] as (options: unknown, requestOptions?: unknown) => unknown;
  if (path.at(-1)!.startsWith("iterate"))
    return JSON.parse(
      JSON.stringify(
        await collect(method.call(owner, args, requestOptions) as AsyncIterable<unknown>),
      ),
    );
  return JSON.parse(JSON.stringify((await method.call(owner, args, requestOptions)) ?? null));
};

const checkCdnExpectation = (
  result: ServedResponse,
  expected: NonNullable<NonNullable<ScenarioStep["expect"]>["cdn"]>,
  saved: Record<string, unknown>,
  label: string,
) => {
  const { status, code, bytes, headers } = result;
  const want = resolveRefs(expected, saved) as typeof expected;
  expect(
    {
      status,
      ...(want.code !== undefined ? { code } : {}),
      ...(want.body !== undefined ? { body: new TextDecoder().decode(bytes) } : {}),
      // Header names are case-insensitive: Headers.get matches any case.
      ...(want.headers !== undefined
        ? {
            headers: Object.fromEntries(
              Object.keys(want.headers).map((name) => [name, headers.get(name)]),
            ),
          }
        : {}),
    },
    label,
  ).toEqual({
    status: want.status,
    ...(want.code !== undefined ? { code: want.code } : {}),
    ...(want.body !== undefined ? { body: want.body } : {}),
    ...(want.headers !== undefined ? { headers: want.headers } : {}),
  });
  for (const name of want.headersPresent ?? []) {
    expect(headers.get(name), `${label}: ${name} header`).not.toBeNull();
  }
  if (want.bodyPrefixBase64 !== undefined) {
    const prefix = Buffer.from(want.bodyPrefixBase64, "base64");
    expect(Buffer.from(bytes.subarray(0, prefix.byteLength)), `${label}: body prefix`).toEqual(
      prefix,
    );
  }
};

// Multipart scenarios hash multiple 5 MiB parts; allow for slower shared CI runners.
describe("mock validation messages", () => {
  const {
    cases,
  }: {
    cases: {
      operation: string;
      path: string;
      code: string;
      value?: unknown;
      key?: string;
      variant?: MockValidationVariant;
      message: string;
    }[];
  } = testdata("mock-validation.json");
  for (const { operation, path, code, value, key, variant, message } of cases) {
    test(`${operation} ${path || "(request)"} ${code} ${variant ?? ""} ${JSON.stringify(value)}`, () => {
      expect(mockValidationMessage(operation, path, code, value, key, variant)).toBe(message);
    });
  }
});

describe("shared mock scenarios", () => {
  for (const scenario of scenarios) {
    it(scenario.name, async () => {
      const { moderate } = scenario.mock;
      // Records what `moderate` was given, and answers by name, then by queue mode for uploads.
      const moderateCalls: unknown[] = [];
      const client = new MockCalmLensServerClient({
        apiKey: createMockApiKey((scenario.mock.apiKeyGrants ?? []) as never),
        ...(!scenario.mock.defaultProject && { projectId: "project-1" }),
        ...(scenario.mock.maxRetries !== undefined && { maxRetries: scenario.mock.maxRetries }),
        mockOptions: {
          ...(scenario.mock.completeProcessing && { completeProcessing: true }),
          ...(moderate && {
            moderate: (input: Parameters<testing.MockModerate>[0]) => {
              const { asset, content, trigger, queued } = input;
              moderateCalls.push({
                trigger,
                queued,
                assetId: asset.id,
                name: asset.name,
                text: content.text,
                bytesBase64: content.bytes && Buffer.from(content.bytes).toString("base64"),
              });
              const spec =
                moderate.byName?.[asset.name] ??
                (trigger === "upload" ? (queued ? moderate.queued : moderate.analyzed) : undefined);
              // Otherwise the mock's default: queued work stays pending until completeProcessing.
              if (spec !== undefined) return buildDecision(spec);
              return queued && trigger !== "complete" ? "pending" : "allowed";
            },
          }),
        },
      });
      const saved: Record<string, unknown> = {};
      for (const [index, step] of scenario.steps.entries()) {
        for (let run = 0; run < (step.repeat ?? 1); run++) {
          const label = `step ${index + 1}${step.repeat ? ` run ${run + 1}` : ""} (${step.operation})`;
          const args = resolveRefs(step.args ?? {}, saved) as Record<string, unknown>;
          const sent = client.calls.length;
          let result: unknown;
          let error: unknown;
          try {
            const requestOptions =
              step.requestOptions &&
              (resolveRefs(step.requestOptions, saved) as Record<string, unknown>);
            result = await runScenarioStep(
              client,
              step.operation,
              args,
              moderateCalls,
              requestOptions,
            );
          } catch (caught) {
            error = caught;
          }
          if (step.expect?.error) {
            expect(error, label).toBeInstanceOf(CalmLensError);
            const { code, status, details, retryAfter, kind, message } = error as CalmLensError;
            const {
              details: wantDetails,
              retryAfter: wantRetryAfter,
              kind: wantKind,
              ...want
            } = step.expect.error;
            // The message is compared where the fixture gives one, such as a validation error's:
            // the API's message, after the prefix every CalmLensError message has.
            expect(
              {
                code,
                status: status ?? null,
                kind,
                ...("message" in want && { message: message.replace(/^\[calmlens\] /, "") }),
              },
              label,
            ).toEqual({
              ...want,
              kind: wantKind ?? kind,
            });
            if (typeof wantKind === "string") expectErrorKind(error, wantKind, server, label);
            if (wantRetryAfter !== undefined) {
              expect(retryAfter, `${label}: retryAfter`).toBe(wantRetryAfter);
            }
            // `details` lists only the keys to compare, and objects in them (such as each of a
            // validation error's `issues`) only the fields to compare.
            for (const [key, value] of Object.entries(wantDetails ?? {})) {
              const wanted = resolveRefs(value, saved);
              if (wanted !== null && typeof wanted === "object") {
                expect(details?.[key], `${label}: details.${key}`).toMatchObject(wanted);
              } else {
                expect(details?.[key], `${label}: details.${key}`).toEqual(wanted);
              }
            }
            continue;
          }
          if (error) throw error;
          if (step.expect?.httpStatus !== undefined) {
            // The status of the last response the in-memory API sent during the step, so retries
            // and polls are judged by their final attempt.
            const calls = client.calls.slice(sent);
            expect(calls.at(-1)?.status, `${label}: HTTP status`).toBe(step.expect.httpStatus);
          }
          if (step.expect?.cdn) {
            checkCdnExpectation(result as ServedResponse, step.expect.cdn, saved, label);
          }
          if (step.expect?.sameAs !== undefined) {
            expect(step.expect.sameAs in saved, `${label}: saved ${step.expect.sameAs}`).toBe(true);
            expect(result, `${label}: same as ${step.expect.sameAs}`).toEqual(
              saved[step.expect.sameAs],
            );
          }
          for (const [path, raw] of Object.entries(step.expect?.result ?? {})) {
            const actual = at(result, path);
            if (isMarker(raw, "$contains")) {
              expect(actual, `${label}: ${path}`).toContainEqual(resolveRefs(raw.$contains, saved));
            } else if (isMarker(raw, "$queryJson")) {
              const query = new URL(actual as string).searchParams;
              for (const [name, value] of Object.entries(
                raw.$queryJson as Record<string, unknown>,
              )) {
                const param = query.get(name);
                expect(param, `${label}: ${path} ?${name}`).not.toBeNull();
                expect(JSON.parse(param!), `${label}: ${path} ?${name}`).toEqual(value);
              }
            } else if (isMarker(raw, "$id")) {
              expect(actual, `${label}: ${path}`).toMatch(
                new RegExp(`^${raw.$id}_[0-9A-Za-z]{20}$`),
              );
            } else {
              expect(actual, `${label}: ${path}`).toEqual(resolveRefs(raw, saved));
            }
          }
          if (step.save) saved[step.save] = result;
        }
      }
    }, 30_000);
  }
});
// ---- End of shared mock scenarios -----------------------------------------------------------

interface Capability {
  id: string;
  kind: string;
  value?: string;
  path?: string;
  names: { javascript: string };
  /** Languages the capability cannot apply to, with the reason. */
  notApplicable?: { javascript?: string };
}
const surface: {
  capabilities: Capability[];
  errorResponse: {
    operation: string;
    options: object;
    status: number;
    headers: Record<string, string>;
    body: unknown;
    expected: {
      code: string;
      status: number;
      requestId: string;
      traceId: string;
      retryAfterSeconds: number;
    };
  };
  retryable: {
    code: string;
    status: number | null;
    retryable: boolean;
    local: boolean;
    kind: string;
  }[];
  errorKinds: { id: string; parent: string | null; names: { javascript: string } }[];
} = testdata("surface.json");

// Server entry exports, and `testing.*` for `@calmlens/sdk/testing`.
const modules = { ...server, testing };

const resolve = (root: unknown, path: string): unknown =>
  path.split(".").reduce<any>((value, key) => (value == null ? undefined : value[key]), root);

const refuse = async (): Promise<Response> => {
  throw new Error("sent a request");
};
const client = new server.CalmLensServerClient({
  apiKey: "key",
  projectId: "project-1",
  fetch: refuse,
  cdnFetch: refuse,
  maxRetries: 0,
});

const raisedError = async () => {
  const { operation, options, status, headers, body } = surface.errorResponse;
  const failing = new server.CalmLensServerClient({
    apiKey: "key",
    projectId: "project-1",
    fetch: async () => Response.json(body, { status, headers }),
    maxRetries: 0,
  });
  const [resource, method] = operation.split(".") as [string, string];
  return await (failing as any)[resource][method](options).then(
    () => {
      throw new Error(`${operation} did not fail`);
    },
    (error: server.CalmLensError) => error,
  );
};

/** The status a mock option gives an upload: `moderate` answering `blocked`. */
const mockOutcome = async (option: string) => {
  const mock = new testing.MockCalmLensServerClient({
    apiKey: testing.createMockApiKey(),
    projectId: "project-1",
    mockOptions: { [option]: () => "blocked" },
  });
  const asset = await mock.assets.classify({
    name: "note.txt",
    content: { plainText: "hello", type: "text/plain" },
  });
  return asset.classification.moderation.decision ?? "";
};

const present = async (capability: Capability): Promise<boolean> => {
  const name = capability.names.javascript;
  switch (capability.kind) {
    case "method":
      return typeof resolve(client, name) === "function";
    case "function":
    case "mock-client":
    case "mock-function":
      return typeof resolve(modules, name) === "function";
    case "constant":
      return resolve(modules, name) === capability.value;
    case "error-field": {
      const error = await raisedError();
      const { expected } = surface.errorResponse;
      const want = {
        "errors.code": expected.code,
        "errors.status": expected.status,
        "errors.requestId": expected.requestId,
        "errors.traceId": expected.traceId,
        "errors.retryAfter": expected.retryAfterSeconds,
      }[capability.id];
      return error instanceof server.CalmLensError && resolve(error, name) === want;
    }
    case "cdn-resource":
      return client.cdn
        .getAssetUrl({ assetId: "asset-1", resource: name as never })
        .endsWith(`/asset-1/${capability.path}`);
    case "cdn-option":
      return name === "externalId"
        ? client.cdn.getAssetUrl({ externalId: "a/b" }).endsWith("/ext:a%2Fb/rendered")
        : client.cdn
            .getAssetUrl({ assetId: "asset-1", [name]: { ageConfirmed: true } })
            .endsWith("?viewerClaims=%7B%22ageConfirmed%22%3Atrue%7D");
    case "mock-method": {
      const mock = new testing.MockCalmLensServerClient({
        apiKey: testing.createMockApiKey(),
        projectId: "project-1",
      });
      return typeof resolve(mock, name) === "function";
    }
    case "mock-option":
      return (await mockOutcome(name.replace(/^mockOptions\./, ""))) === "blocked";
    default:
      throw new Error(`Unknown capability kind ${capability.kind}`);
  }
};

describe("SDK surface", () => {
  for (const capability of surface.capabilities) {
    const reason = capability.notApplicable?.javascript;
    if (reason) {
      test.skip(`${capability.id} (not applicable: ${reason})`, () => {});
      continue;
    }
    test(`offers ${capability.id} as ${capability.names.javascript}`, async () => {
      expect(await present(capability)).toBe(true);
    });
  }
});

/**
 * Public members of the server client that no `method` capability names, with the reason each
 * is kept. Anything else public must be an API capability, so a dropped endpoint can't linger.
 */
const NOT_CAPABILITIES: Record<string, string> = {
  toJSON: "serializes the client without its API key, for JSON.stringify",
};

describe("stale public methods", () => {
  test("every public method of the client and its resources is a capability", () => {
    const named = new Set(
      surface.capabilities
        .filter((capability) => capability.kind === "method")
        .map((capability) => capability.names.javascript),
    );
    const prototype = Object.getPrototypeOf(client) as object;
    const publicMethods: string[] = [];
    // The class's own members, not inherited ones; # members aren't keys at all.
    for (const key of Object.getOwnPropertyNames(prototype)) {
      if (key === "constructor" || key.startsWith("_")) continue;
      const descriptor = Object.getOwnPropertyDescriptor(prototype, key)!;
      if (typeof descriptor.value === "function") publicMethods.push(key);
      else if (descriptor.get) {
        // A getter is a resource: each of its methods is public too.
        const resource = (client as unknown as Record<string, unknown>)[key];
        if (!resource || typeof resource !== "object") {
          publicMethods.push(key);
          continue;
        }
        for (const [name, member] of Object.entries(resource)) {
          if (typeof member === "function" && !name.startsWith("_")) {
            publicMethods.push(`${key}.${name}`);
          }
        }
      }
    }
    expect(publicMethods.length).toBeGreaterThan(40);
    expect(publicMethods.filter((name) => !named.has(name) && !(name in NOT_CAPABILITIES))).toEqual(
      [],
    );
  });
});

describe("retryable errors", () => {
  for (const { code, status, retryable, local, kind } of surface.retryable) {
    test(`${code}${status === null ? "" : ` (HTTP ${status})`} is ${retryable ? "" : "not "}retryable`, () => {
      const error = new CalmLensError(code, status === null ? {} : { status });
      expect(error.isRetryable()).toBe(retryable);
      expect(error.isLocal()).toBe(local);
      expectErrorKind(error, kind, server, code);
    });
  }
});

describe("error kinds", () => {
  for (const { id, parent, names } of surface.errorKinds) {
    test(`${id} is ${names.javascript}${parent ? `, a kind of ${parent}` : ""}`, () => {
      const KindClass = (server as Record<string, unknown>)[names.javascript] as {
        kind: string;
        prototype: object;
      };
      expect(typeof KindClass).toBe("function");
      expect(KindClass.kind).toBe(id);
      const parentName = surface.errorKinds.find((kind) => kind.id === parent)?.names.javascript;
      expect(Object.getPrototypeOf(KindClass.prototype)).toBe(
        parentName
          ? ((server as Record<string, unknown>)[parentName] as { prototype: object }).prototype
          : Error.prototype,
      );
    });
  }
});

describe("rejections", () => {
  const rejections: {
    name: string;
    operation: string;
    options: object;
    error: string;
    kind: string;
  }[] = testdata("rejections.json");
  for (const { name, operation, options, error, kind } of rejections) {
    test(name, async () => {
      let sent = 0;
      const counting = async () => {
        sent++;
        return Response.json({});
      };
      const capturing = new server.CalmLensServerClient({
        apiKey: "key",
        projectId: "project-1",
        fetch: counting,
        cdnFetch: counting,
        maxRetries: 0,
      });
      const [resource, method] = operation.split(".") as [string, string];
      const failure = await (capturing as any)[resource][method](options).then(
        () => undefined,
        (raised: server.CalmLensError) => raised,
      );
      expect({
        code: failure?.code,
        local: failure?.isLocal(),
        status: failure?.status,
        requestId: failure?.requestId,
        sent,
      }).toEqual({ code: error, local: true, status: undefined, requestId: undefined, sent: 0 });
      expectErrorKind(failure, kind, server, name);
    });
  }
});

// ---------------------------------------------------------------------------------------------
// Upload tokens and webhook receivers: testdata/upload-tokens.json and webhooks.json, written by
// packages/sdk-contract/tokensAndWebhooks.ts (format in packages/sdk-contract/README.md).

const { decodeUploadToken, verifyUploadTokenSignature } = await import(
  "../src/contract/UploadToken.js"
);
const { sha256Hex } = await import("../src/contract/CryptoUtils.js");

interface TokenOptions {
  uploaderId: string;
  externalId?: string;
  expiresIn?: number;
}
const uploadTokens: {
  signing: {
    name: string;
    apiKey: string;
    options: TokenOptions;
    now: number;
    nonce: string;
    expected: {
      token: string;
      expiresAt: number;
      claims: Record<string, unknown>;
      body: string;
      signingSecret: string;
      signature: string;
    };
  }[];
  rejections: { name: string; apiKey: string; options: TokenOptions; error: string }[];
  verification: { name: string; token: string; apiKey: string; decodesAndVerifies: boolean }[];
} = testdata("upload-tokens.json");

describe("upload token signing", () => {
  for (const { name, apiKey, options, now, nonce, expected } of uploadTokens.signing) {
    test(`signs exactly: ${name}`, async () => {
      expect(await testing.signUploadToken(apiKey, options, { now, nonce })).toEqual({
        token: expected.token,
        expiresAt: expected.expiresAt,
      });
    });

    test(`signs with the client's clock and a fresh nonce: ${name}`, async () => {
      const client = new server.CalmLensServerClient({ apiKey, projectId: "project-1" });
      const before = Date.now();
      const { token, expiresAt } = await client.uploadTokens.sign(options);
      const decoded = decodeUploadToken(token);
      const lifetime = expected.expiresAt - now;
      expect(decoded?.claims).toEqual({ ...expected.claims, e: expiresAt, n: decoded?.claims.n });
      expect(decoded?.claims.n).not.toBe(nonce);
      expect(expiresAt - before).toBeGreaterThanOrEqual(lifetime);
      expect(expiresAt - Date.now()).toBeLessThanOrEqual(lifetime);
      expect(
        await verifyUploadTokenSignature(decoded!.body, decoded!.signature, expected.signingSecret),
      ).toBe(true);
    });
  }

  for (const { name, apiKey, options, error } of uploadTokens.rejections) {
    test(`refuses ${name}`, async () => {
      const client = new server.CalmLensServerClient({ apiKey, projectId: "project-1" });
      const code = (promise: Promise<unknown>) =>
        promise.then(
          () => "signed",
          (failure: CalmLensError) => failure.code,
        );
      expect(await code(client.uploadTokens.sign(options))).toBe(error);
      expect(await code(testing.signUploadToken(apiKey, options, { now: 0, nonce: "n" }))).toBe(
        error,
      );
    });
  }

  for (const { name, token, apiKey, decodesAndVerifies } of uploadTokens.verification) {
    test(`${decodesAndVerifies ? "decodes and verifies" : "fails to decode or verify"}: ${name}`, async () => {
      const decoded = decodeUploadToken(token);
      const verified =
        !!decoded &&
        (await verifyUploadTokenSignature(
          decoded.body,
          decoded.signature,
          await sha256Hex(apiKey),
        ));
      expect(verified).toBe(decodesAndVerifies);
    });
  }
});

const commenterTokens: {
  signing: {
    name: string;
    apiKey: string;
    options: server.SignCommenterTokenOptions & { projectId: string };
    now: number;
    expected: { token: string; expiresAt: number };
  }[];
  rejections: {
    name: string;
    apiKey: string;
    options: server.SignCommenterTokenOptions & { projectId: string };
    error: string;
  }[];
} = testdata("commenter-tokens.json");

describe("commenter token signing", () => {
  for (const { name, apiKey, options, now, expected } of commenterTokens.signing) {
    test(`signs exactly: ${name}`, async () => {
      expect(await testing.signCommenterToken(apiKey, options, { now })).toEqual({
        token: expected.token,
        expiresAt: expected.expiresAt,
      });
    });

    test(`signs through the server client: ${name}`, async () => {
      const client = new server.CalmLensServerClient({ apiKey, projectId: options.projectId });
      const before = Date.now();
      const { expiresAt } = await client.commenterTokens.sign({
        user: options.user,
        expiresInSeconds: options.expiresInSeconds,
      });
      const lifetime = expected.expiresAt - now;
      expect(expiresAt - before).toBeGreaterThanOrEqual(lifetime);
      expect(expiresAt - Date.now()).toBeLessThanOrEqual(lifetime);
    });
  }

  for (const { name, apiKey, options, error } of commenterTokens.rejections) {
    test(`refuses ${name}`, async () => {
      const client = new server.CalmLensServerClient({ apiKey, projectId: options.projectId });
      const code = (promise: Promise<unknown>) =>
        promise.then(
          () => "signed",
          (failure: CalmLensError) => failure.code,
        );
      expect(
        await code(
          client.commenterTokens.sign({
            user: options.user,
            expiresInSeconds: options.expiresInSeconds,
          }),
        ),
      ).toBe(error);
      expect(await code(testing.signCommenterToken(apiKey, options, { now: 0 }))).toBe(error);
    });
  }

  const user = { id: "user-1", name: "Priya" };
  const signed = (options: server.SignCommenterTokenOptions & { projectId: string }) =>
    testing.signCommenterToken("clsk_test_key", options, { now: 0 }).then(
      ({ expiresAt }) => expiresAt,
      (failure: CalmLensError) => failure.code,
    );

  test("refuses a lifetime over an hour rather than shortening it", async () => {
    expect(await signed({ projectId: "proj_1", user, expiresInSeconds: 3600 })).toBe(3_600_000);
    expect(await signed({ projectId: "proj_1", user, expiresInSeconds: 3601 })).toBe(
      "sdk/invalid-argument",
    );
    expect(await signed({ projectId: "proj_1", user, expiresInSeconds: 7200 })).toBe(
      "sdk/invalid-argument",
    );
  });

  test("refuses an email that isn't an email address", async () => {
    for (const email of [
      "priya",
      "priya@",
      "@example.com",
      "pri ya@example.com",
      "a@b@c",
      `${"a".repeat(310)}@example.com`,
    ])
      expect(await signed({ projectId: "proj_1", user: { ...user, email } })).toBe(
        "sdk/invalid-argument",
      );
    expect(
      await signed({ projectId: "proj_1", user: { ...user, email: "priya@example.com" } }),
    ).toBe(600_000);
  });
});

// Signed asset URLs: testdata/signed-asset-urls.json, written by
// packages/sdk-contract/signedAssetUrls.ts (format in packages/sdk-contract/README.md).

const { apiKeyAssetGrantMac, decodeApiKeyAssetGrantPayload, signTransform } = await import(
  "../src/contract/AssetUrlSigning.js"
);

/** A URL without its transform signature, and the signature (the last `s` query parameter). */
const splitTransformSignature = (url: string) => {
  const match = /[?&]s=([\w-]+)$/.exec(url);
  return match ? { url: url.slice(0, match.index), signature: match[1] } : { url };
};

type SignOptions = Parameters<typeof testing.signAssetUrl>[2] & { projectId?: string };
const signedAssetUrls: {
  tokenPrefix: string;
  signing: {
    name: string;
    apiKey: string;
    cdnBaseUrl: string;
    clientProjectId: string;
    now: number;
    options: SignOptions;
    expected: {
      url: string;
      expiresAt: number;
      token: string;
      signingSecret: string;
      payload: string;
    };
  }[];
  transformSigning: {
    name: string;
    apiKey: string;
    cdnBaseUrl: string;
    clientProjectId: string;
    options: SignOptions;
    expected: { url: string };
  }[];
  rejections: { name: string; options: SignOptions; error: string }[];
} = testdata("signed-asset-urls.json");

/** The payload and MAC a token carries. */
const readGrantToken = (token: string, prefix: string) => {
  const bytes = Buffer.from(token.slice(prefix.length), "base64url");
  return {
    payload: new TextDecoder().decode(bytes.subarray(0, bytes.length - 16)),
    mac: new Uint8Array(bytes.subarray(bytes.length - 16)),
  };
};

describe("asset URL signing", () => {
  const { tokenPrefix } = signedAssetUrls;
  for (const {
    name,
    apiKey,
    cdnBaseUrl,
    clientProjectId,
    now,
    options,
    expected,
  } of signedAssetUrls.signing) {
    test(`signs exactly: ${name}`, async () => {
      const { projectId = clientProjectId, ...signOptions } = options;
      expect(
        await testing.signAssetUrl(apiKey, { cdnBaseUrl, projectId }, signOptions, { now }),
      ).toEqual({ url: expected.url, expiresAt: expected.expiresAt });
    });

    test(`signs with the client's clock and no request: ${name}`, async () => {
      const client = new server.CalmLensServerClient({
        apiKey,
        projectId: clientProjectId,
        cdnBaseUrl,
        fetch: () => Promise.reject(new Error("signing sent a request")),
      });
      const before = Date.now();
      const signed = await client.cdn.signAssetUrl(options);
      const { expiresAt } = signed;
      // The transform's signature covers the grant, which the live clock changes: checked below.
      const { url, signature } = splitTransformSignature(signed.url);
      const [head, tail] = splitTransformSignature(expected.url).url.split(expected.token);
      expect(url.startsWith(head!)).toBe(true);
      expect(url.endsWith(tail!)).toBe(true);
      const token = url.slice(head!.length, url.length - tail!.length);
      const { payload, mac } = readGrantToken(token, tokenPrefix);
      const { expiresAt: signedExpiry, ...claims } = decodeApiKeyAssetGrantPayload(payload)!;
      const { expiresAt: _expected, ...expectedClaims } = decodeApiKeyAssetGrantPayload(
        expected.payload,
      )!;
      expect(claims).toEqual(expectedClaims);
      expect(signedExpiry).toBe(expiresAt);
      const lifetime = expected.expiresAt - now;
      expect(expiresAt - before).toBeGreaterThanOrEqual(lifetime - 1000);
      expect(expiresAt - Date.now()).toBeLessThanOrEqual(lifetime + 1000);
      const projectId = options.projectId ?? clientProjectId;
      expect(mac).toEqual(await apiKeyAssetGrantMac(expected.signingSecret, projectId, payload));
      const [resource = "", ...selector] = url
        .split("?")[0]!
        .slice(head!.length + token.length + 1)
        .split("/");
      expect(signature).toBe(
        options.transform === undefined
          ? undefined
          : await signTransform(
              { projectId, assetSegment: token, resource, selector: selector.join("/") },
              apiKey,
            ),
      );
    });
  }

  for (const {
    name,
    apiKey,
    cdnBaseUrl,
    clientProjectId,
    options,
    expected,
  } of signedAssetUrls.transformSigning) {
    test(`signs a transform exactly: ${name}`, async () => {
      const client = new server.CalmLensServerClient({
        apiKey,
        projectId: clientProjectId,
        cdnBaseUrl,
        fetch: () => Promise.reject(new Error("signing sent a request")),
      });
      expect(await client.cdn.signTransformUrl(options)).toBe(expected.url);
    });
  }

  for (const { name, options, error } of signedAssetUrls.rejections) {
    test(`refuses ${name}`, async () => {
      const apiKey = signedAssetUrls.signing[0]!.apiKey;
      const client = new server.CalmLensServerClient({ apiKey, projectId: "project-1" });
      const code = (promise: Promise<unknown>) =>
        promise.then(
          () => "signed",
          (failure: CalmLensError) => failure.code,
        );
      expect(await code(client.cdn.signAssetUrl(options))).toBe(error);
      expect(
        await code(
          testing.signAssetUrl(
            apiKey,
            { cdnBaseUrl: "https://cdn.example", projectId: "p" },
            options,
            {
              now: 0,
            },
          ),
        ),
      ).toBe(error);
    });
  }
});

type HeaderMap = Record<string, string | string[]>;
interface SignedDelivery {
  name: string;
  body: string;
  secret: string;
  timestamp: string;
  signature: string;
  now: number;
}
const receiver: {
  signatures: { secret: string; timestamp: string; body: string; signature: string }[];
  verification: (SignedDelivery & { toleranceSeconds?: number; valid: boolean })[];
  payloads: { event: unknown; payload: unknown }[];
  headerCases: {
    name: string;
    headers: HeaderMap;
    body: string;
    secret: string;
    now: number;
    valid: boolean;
  }[];
  parseErrors: (SignedDelivery & { error: string })[];
  parsed: (SignedDelivery & { expected: unknown; isTest: boolean })[];
  testFacts: { name: string; event: server.WebhookEventPayload; isTest: boolean }[];
  roundTrips: {
    name: string;
    event: unknown;
    payload: unknown;
    body: string;
    secret: string;
    deliveryId: string;
    timestampSeconds: number;
    headers: Record<string, string>;
    isTest: boolean;
  }[];
  resourceSequences: {
    name: string;
    event: server.WebhookEventPayload;
    lastSequence: number | null;
    newer: boolean;
  }[];
  factLookups: { name: string; event: server.WebhookEventPayload; key: string; value: unknown }[];
  factObjects: {
    name: string;
    event: server.WebhookEventPayload;
    facts: Record<string, unknown>;
  }[];
} = testdata("webhooks.json");

/** The header containers a JavaScript receiver gets: Node's plain object and a fetch `Headers`. */
const headerContainers = (headers: HeaderMap) => {
  const fetchHeaders = new Headers();
  for (const [name, value] of Object.entries(headers)) {
    for (const item of [value].flat()) fetchHeaders.append(name, item);
  }
  return { record: headers, Headers: fetchHeaders };
};

describe("webhook receivers", () => {
  for (const { secret, timestamp, body, signature } of receiver.signatures) {
    test(`signs ${body.slice(0, 24)} at ${timestamp}`, async () => {
      expect(await testing.createWebhookSignatureHeader(secret, timestamp, body)).toBe(signature);
    });
  }

  for (const { name, body, toleranceSeconds, now, valid, ...rest } of receiver.verification) {
    test(`${valid ? "accepts" : "refuses"} ${name}`, async () => {
      expect(
        await server.verifyWebhookSignature({
          ...rest,
          payload: body,
          toleranceSeconds,
          now: now * 1000,
        }),
      ).toBe(valid);
    });
  }

  for (const { event, payload } of receiver.payloads) {
    test(`converts ${(event as { type: string }).type} to its delivery body`, () => {
      expect(testing.toWebhookEventPayload(event as never)).toEqual(payload as never);
    });
  }

  for (const { name, headers, body, secret, now, valid } of receiver.headerCases) {
    for (const [container, value] of Object.entries(headerContainers(headers))) {
      test(`${valid ? "accepts" : "refuses"} ${name} (${container})`, async () => {
        expect(
          await server.verifyWebhookSignature({
            payload: body,
            headers: value,
            secret,
            now: now * 1000,
          }),
        ).toBe(valid);
      });
    }
  }

  for (const { name, body, now, error, ...rest } of receiver.parseErrors) {
    test(`fails to parse ${name} with ${error}`, async () => {
      const code = await parseWebhookEvent({ ...rest, payload: body, now: now * 1000 }).then(
        () => "parsed",
        (failure: CalmLensError) => failure.code,
      );
      expect(code).toBe(error);
    });
  }

  for (const { name, body, now, expected, isTest, ...rest } of receiver.parsed) {
    test(`parses ${name}`, async () => {
      const event = await parseWebhookEvent({ ...rest, payload: body, now: now * 1000 });
      expect(event).toEqual(expected as never);
      expect(server.isTestWebhookEvent(event)).toBe(isTest);
    });
  }

  for (const { name, event, isTest } of receiver.testFacts) {
    test(`${isTest ? "recognises" : "does not take"} ${name} ${isTest ? "as" : "for"} a test send`, () => {
      expect(server.isTestWebhookEvent(event)).toBe(isTest);
    });
  }

  for (const { name, event, key, value } of receiver.factLookups) {
    test(`reads ${name} with getEventFact`, () => {
      expect(server.getEventFact(event as never, key as never) ?? null).toEqual(value);
    });
  }
  for (const { name, event, facts } of receiver.factObjects) {
    test(`reads ${name} with getEventFacts`, () => {
      expect(server.getEventFacts(event as never)).toEqual(facts);
    });
  }

  for (const { name, event, lastSequence, newer } of receiver.resourceSequences) {
    test(`${newer ? "applies" : "drops"} ${name}`, () => {
      expect(server.isNewerEvent(event, lastSequence)).toBe(newer);
    });
  }

  for (const roundTrip of receiver.roundTrips) {
    test(`delivers and receives ${roundTrip.name}`, async () => {
      const { event, payload, body, secret, deliveryId, timestampSeconds, headers } = roundTrip;
      expect(testing.toWebhookEventPayload(event as never)).toEqual(payload as never);
      expect(JSON.stringify(payload)).toBe(body);
      expect(
        await testing.createWebhookHeaders({ secret, body, deliveryId, timestampSeconds }),
      ).toEqual(headers);
      const received = await parseWebhookEvent({
        payload: body,
        headers,
        secret,
        now: timestampSeconds * 1000,
      });
      expect(received).toEqual(payload as never);
      expect(server.isTestWebhookEvent(received)).toBe(roundTrip.isTest);
    });
  }
});
