import { MOCK_HOOKS, type MockHooks } from "../client/CalmLensConnection";
import { invalidArgument, invalidConfig } from "../client/CalmLensError";
import CalmLensServerClient from "../client/CalmLensServerClient";
import { sleep } from "../client/CalmLensTransport";
import type { Asset, CalmLensServerClientOptions } from "../client/CalmLensTypes";
import { randomUuid, validateServerClientOptions } from "../client/CalmLensUtils";
import { DEFAULT_DATA_REGION } from "../contract/DataRegion.js";
import type { TypedEvent } from "../contract/Event.js";
import { type IdPrefix, newAssetId, newId } from "../contract/Ids.js";
import type { PermissionGrant } from "../contract/Permissions.js";
import { createMockApiKey, getMockApiKeyGrants } from "./MockApiKey";
import {
  createMonotonicClock,
  type MockAppSession,
  MockCalmLensApi,
  type MockCalmLensCall,
  type MockCalmLensOperation,
  type MockEndpoints,
  type MockEventInput,
  type MockFailureOptions,
  type MockRequestFailure,
  type MockReviewDecision,
  type MockServedUrl,
} from "./MockCalmLensApi";
import {
  defaultModerate,
  type MockAssetOutcome,
  type MockDecision,
  type MockModerate,
} from "./MockDecision";
import {
  InMemoryMockDatabaseStorage,
  InMemoryMockImageStorage,
  type MockDatabaseStorage,
  type MockImageStorage,
} from "./MockStorage";

export type {
  MockCalmLensCall,
  MockCalmLensOperation,
  MockEventInput,
  MockFailureOptions,
  MockRequestFailure,
  MockReviewDecision,
  MockServedUrl,
} from "./MockCalmLensApi";

export interface MockCalmLensServerClientOptions
  extends Omit<CalmLensServerClientOptions, "apiKey" | "projectId"> {
  /** A key from `createMockApiKey`, whose grants the mock API enforces. Never read from the environment. */
  apiKey: string;
  /** Defaults to `project-1`. */
  projectId?: string;
  mockOptions?: {
    /** Use normal timer delays for polling and retry backoff, including under fake timers. */
    useTimers?: boolean;
    databaseStorage?: MockDatabaseStorage;
    imageStorage?: MockImageStorage;
    /**
     * Returns a new ID for an object of the kind `prefix` names (`asset`, `fldr`, `hl`, `hle`,
     * `lens`, `evt` or `rev`). The default is like the API's: the prefix, `_` and 20 random
     * base62 characters, such as `asset_e5Gm2Rk8XqT3wLp9VbN4`.
     */
    createId?: (prefix: IdPrefix) => string;
    /**
     * The clock, in epoch milliseconds. The default is the system clock, moved on by at least a
     * millisecond per reading, so assets created in a row have increasing `createdAt` values and
     * orderings by `createdAt` don't depend on IDs.
     */
    now?: () => number;
    /**
     * Decides each asset the mock moderates, from the stored asset, its content (bytes, and the
     * text of a plain-text upload) and why it is moderated (`upload`, `retry` or
     * `complete`). Return a status or a `mockDecision(...)`, whose report fills the asset's
     * categories and policy. Without it, queued uploads and retries stay `pending` until
     * `completeProcessing`, and everything else is `allowed`.
     */
    moderate?: MockModerate;
    /**
     * `true`: queued uploads and retries finish processing before the mock answers the next
     * request, as `completeProcessing` would finish them, so `waitForDecision` and polling see their
     * decision without a call to `completeProcessing`. The upload itself still answers
     * `processing`.
     */
    completeProcessing?: boolean;
  };
}

/** The project a mock uses without a `projectId`. */
export const MOCK_PROJECT_ID = "project-1";

const apis = new WeakMap<object, MockCalmLensApi>();

/** The in-memory API a mock server client runs against, for `MockCalmLensAppClient`. */
export const getMockApi = (client: MockCalmLensServerClient): MockCalmLensApi => {
  const api = apis.get(client);
  if (!api) throw invalidConfig("mockOptions.server must be a MockCalmLensServerClient");
  return api;
};

/**
 * Options that make a real client send its requests to `api`: waits only move the mock's clock,
 * multipart size checks are the in-memory API's, and nothing is retried unless the options say so.
 */
export const mockClientOptions = (
  api: MockCalmLensApi,
  endpoints: () => MockEndpoints,
  session?: MockAppSession,
) => {
  const { useTimers } = api;
  const fetch = api.createFetch(endpoints, session);
  const hooks: MockHooks = {
    sleep: useTimers
      ? sleep
      : async (ms, signal) => {
          // Yield, so other tasks (such as a `decide`) run, then move the clock on instead of waiting.
          await sleep(0, signal);
          api.waitedMs += ms;
        },
    now: useTimers ? () => Date.now() : () => api.waitedMs,
    uploadTokenTime: () => ({ now: api.now(), nonce: randomUuid() }),
    defaultCdnBaseUrl: "mock://calmlens/v1",
  };
  return { fetch, uploadFetch: fetch, cdnFetch: fetch, [MOCK_HOOKS]: hooks };
};

/**
 * The real `CalmLensServerClient`, answered by an in-memory CalmLens API and CDN instead of the
 * network: every method runs the real client's code, and the in-memory API answers its requests
 * with the API's statuses, bodies, error bodies and headers. Mock helpers decide assets, add
 * events, change the API key's grants, fail requests and list the requests sent.
 */
export class MockCalmLensServerClient extends CalmLensServerClient {
  readonly databaseStorage: MockDatabaseStorage;
  readonly imageStorage: MockImageStorage;
  readonly #api: MockCalmLensApi;
  readonly #fetch: typeof fetch;
  readonly #fetchApi: (url: string, init?: RequestInit) => Promise<Response>;
  readonly #projectId: string;

  /**
   * Accepts the same options as `CalmLensServerClient` (validated the same way), plus
   * `mockOptions`. `maxRetries` defaults to 0, so a failed request fails once; retry backoff and
   * `assets.waitForDecision` take no real time.
   */
  constructor(input: MockCalmLensServerClientOptions) {
    const options = { ...input, projectId: input.projectId ?? MOCK_PROJECT_ID };
    validateServerClientOptions(options);
    const { mockOptions = {}, ...clientOptions } = options;
    const api = new MockCalmLensApi({
      projectId: options.projectId,
      apiKey: options.apiKey,
      grants: getMockApiKeyGrants(options.apiKey),
      databaseStorage: mockOptions.databaseStorage ?? new InMemoryMockDatabaseStorage(),
      imageStorage: mockOptions.imageStorage ?? new InMemoryMockImageStorage(),
      createId:
        mockOptions.createId ??
        ((prefix) => (prefix === "asset" ? newAssetId(DEFAULT_DATA_REGION) : newId(prefix))),
      now: mockOptions.now ?? createMonotonicClock(),
      moderate: mockOptions.moderate ?? defaultModerate,
    });
    api.useTimers = mockOptions.useTimers ?? false;
    api.completesProcessing = mockOptions.completeProcessing ?? false;
    let endpoints: MockEndpoints | undefined;
    super({
      ...clientOptions,
      maxRetries: clientOptions.maxRetries ?? 0,
      dangerouslyAllowBrowser: true,
      ...mockClientOptions(api, () => endpoints!),
    } as CalmLensServerClientOptions);
    const { baseUrl, cdnBaseUrl } = this.toJSON();
    endpoints = { baseUrl, cdnBaseUrl };
    this.#api = api;
    this.#fetch = api.createFetch(() => endpoints!);
    const browser: MockAppSession = { uploader: {}, uploads: new Set(), configuredOnly: true };
    this.#fetchApi = (url, init) => api.fetchApi(url, init, endpoints!, browser);
    this.#projectId = options.projectId;
    this.databaseStorage = api.databaseStorage;
    this.imageStorage = api.imageStorage;
    apis.set(this, api);
  }

  /** Keeps the API key out of `console.log` and `util.inspect`. */
  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return `MockCalmLensServerClient { projectId: ${JSON.stringify(this.#projectId)} }`;
  }

  /**
   * Every request sent to the mock's API and CDN, oldest first, by this client and the
   * `MockCalmLensAppClient`s that use it, each with the client method that sent it.
   */
  get calls(): MockCalmLensCall[] {
    return this.#api.calls.map(({ call }) => call);
  }

  /**
   * Requests `operation` sends, oldest first. A request several methods send matches each of
   * them: `callsTo("assets.waitForDecision")` lists the `assets.retrieve` requests it polls
   * with. A text upload is `text.classify`'s request and a file or URL upload `assets.classify`'s.
   */
  callsTo(operation: MockCalmLensOperation): MockCalmLensCall[] {
    return this.#api.calls
      .filter(({ operations }) => operations.includes(operation))
      .map(({ call }) => call);
  }

  /**
   * Fetches a URL of the mock's CDN as a browser would, without the API key: a signed asset URL
   * from `cdn.signAssetUrl`, or a public one from `cdn.getAssetUrl`.
   * The request is recorded like any other.
   */
  fetchCdn(url: string, init?: RequestInit): Promise<Response> {
    return this.#fetch(url, init);
  }

  /**
   * Fetches an API URL as an app or browser would, without the API key: what `createThreadChat`
   * calls for a private thread's members, and uploads through the project's uploaders with a
   * client token. Pass it as `createThreadChat`'s `fetch`, or put a small HTTP server in front of
   * it for an end-to-end test.
   *
   * The URL's path is read under this client's `baseUrl`, `/v1` by default, whatever its origin,
   * so a server can pass on the path it received. Preflight requests are answered, every response
   * allows the origin that asked, and the project's `origins` aren't checked. There is no live
   * connection: use `live: false` and call `reload()` to see new messages. The request is
   * recorded like any other.
   */
  fetchApi(url: string, init?: RequestInit): Promise<Response> {
    return this.#fetchApi(url, init);
  }

  /** Forgets the requests recorded so far, so `calls` lists only later ones. */
  clearCalls(): void {
    this.#api.calls.length = 0;
  }

  /**
   * Makes the next request (or the next one `operation` sends) fail instead of reaching the
   * in-memory API, or the next `times` of them. Each queued failure fails that many requests, so
   * a retry takes it again until it is used up, then the next queued failure or the API. A
   * request takes the oldest queued failure that matches it. An API error code answers with that
   * error and its HTTP status, with `details` and a `Retry-After` of `retryAfter` seconds when
   * given.
   */
  failNextRequest(
    failure: MockRequestFailure = "transport-error",
    options: MockFailureOptions = {},
  ): void {
    this.#api.failNextRequest(failure, options);
  }

  /**
   * Makes every request (or every one `operation` sends) fail as `failNextRequest` would, until
   * `clearFailures`. Queued after other failures, it fails the requests they don't.
   */
  failRequests(
    failure: MockRequestFailure = "transport-error",
    options: Omit<MockFailureOptions, "times"> = {},
  ): void {
    if (options && "times" in options) {
      throw invalidArgument("failRequests fails every request: use failNextRequest for times");
    }
    this.#api.failNextRequest(failure, { ...options, times: Number.POSITIVE_INFINITY });
  }

  /** Drops every failure `failNextRequest` and `failRequests` queued. */
  clearFailures(): void {
    this.#api.clearFailures();
  }

  /**
   * Makes `url` answer with `content` (bytes, or text as UTF-8) and `type` when a URL upload
   * fetches it. The upload then stores that content and is typed by `type`, as an upload of the
   * bytes would be: `image/png` is an image, and `text/html` a website. A URL not served this way
   * is typed by its path's extension, and has no content.
   */
  serveUrl(url: string, content: MockServedUrl): void {
    this.#api.serveUrl(url, content);
  }

  /**
   * Makes the mock hash an image upload of exactly `content` (bytes, or text as UTF-8) as `hash`, a
   * PDQ hash of 64 hexadecimal characters, with `quality` (0 to 100, default 100), instead of the
   * SHA-256 of its bytes. Hash list entries match hashes up to 31 bits away, as in CalmLens, so a
   * test can make a resized or recompressed copy a near match of a listed image: declare the
   * copy's hash a few bits from the entry's.
   */
  setPerceptualHash(content: Uint8Array | ArrayBuffer | string, hash: string, quality = 100): void {
    this.#api.setPerceptualHash(content, hash, quality);
  }

  /**
   * Changes the grants of the mock's API key, as editing the key in the portal would: later
   * requests, such as `cdn.serve`, use them. The key itself stays the same, so idempotency keys
   * it used still replay.
   */
  setApiKeyGrants(grants: PermissionGrant[]): void {
    this.#api.grants = getMockApiKeyGrants(createMockApiKey(grants));
  }

  /**
   * Adds an event to the feed `events.list` reads, as if CalmLens had recorded it. Returns the
   * stored event; pass it to `toWebhookEventPayload` to build a matching webhook body.
   */
  enqueueEvent(input: MockEventInput): Promise<TypedEvent> {
    return this.#api.enqueueEvent(input);
  }

  /**
   * Applies a reviewer's decision to a stored asset, as the portal or API would: the moderation
   * status changes (`purged` also removes the content, with reason `requested` and an
   * `asset.content-removed` event), the decision joins the asset's `history`, and an `asset.<decision>`
   * event whose `actor` is a `user` joins the events feed. When the asset's review waits in the
   * queue (`pendingReview`), the reviewer settles it as the queue does: a decision the asset
   * already has (or one it can't take yet) only records the review, with no `asset.<decision>`
   * event, and either way `asset.review-completed` follows. Rejects with `asset/not-found` for an
   * unknown asset. It sends no request.
   */
  decide(assetId: string, decision: MockReviewDecision): Promise<Asset> {
    return this.#api.decide(assetId, decision);
  }

  /**
   * Finishes processing a pending asset as the moderation pipeline would: with `decision`, or
   * else what `mockOptions.moderate` returns for the `complete` trigger (`allowed` by default).
   * The asset gets the decision's report, and `asset.classified` and the automated
   * `asset.<status>` (or `asset.failed`) join the events feed. No review is recorded, so the
   * asset can still be moderated again. Rejects with `asset/not-found` for an unknown asset and
   * `sdk/invalid-argument` for one that isn't processing. It sends no request.
   */
  completeProcessing(assetId: string, decision?: MockAssetOutcome | MockDecision): Promise<Asset> {
    return this.#api.completeProcessing(assetId, decision);
  }
}
