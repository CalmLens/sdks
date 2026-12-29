import type { AssetInfo } from "../contract/AssetInfo.js";
import type { Folder } from "../contract/Folder.js";
import { stringifyJsonCanonical } from "../contract/JsonUtils.js";
import { type DeliveryResource, deliveryState } from "./AssetStatus";
import {
  buildAssetUrl,
  getAssetInfo,
  signAssetUrlWithApiKey,
  signTransformedUrl,
} from "./CalmLensCdn";
import { signClientTokenWithApiKey } from "./CalmLensClientTokens";
import {
  CalmLensConnection,
  expectAsset,
  getMockHooks,
  MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH,
  newIdempotencyKey,
  prepareSubmitAssetOptions,
  resolveConnectionOptions,
  splitsIntoParts,
  validateCallOptions,
} from "./CalmLensConnection";
import { CalmLensError, invalidArgument, invalidConfig, SDK_ERROR_CODES } from "./CalmLensError";
import { readEnv } from "./CalmLensLogging";
import { NULLABLE_OPTION_KEYS, SERVER_OPTION_KEYS } from "./CalmLensOptionKeys";
import {
  type CalmLensRawResult,
  type CalmLensResponse,
  type CursorPageData,
  type ListPromise,
  listPages,
} from "./CalmLensPagination";
import type { TransportRequest } from "./CalmLensTransport";
import type {
  AddHashListEntryOptions,
  Asset,
  AssetChildrenPage,
  AssetPage,
  AssetReviewRequest,
  AssetSearchQuery,
  AssetSearchResponse,
  AssetTimelinePage,
  AssetVersionsPage,
  AssignPolicyOptions,
  Author,
  AuthorExport,
  AuthorIdOptions,
  AuthorPage,
  AuthorSignalList,
  BatchAssetsOptions,
  BatchAssetsResponse,
  CalmLensServerClientOptions,
  CdnAssetUrlOptions,
  CdnServeOptions,
  ClassifyFeaturesOptions,
  ClassifyTextOptions,
  CompleteBundleOptions,
  CreateBundleAssetOptions,
  CreateBundleOptions,
  CreateCustomDomainOptions,
  CreateDiscussionThreadOptions,
  CreateFolderOptions,
  CreateHashListOptions,
  CreateLensOptions,
  CreateMetadataFieldOptions,
  CreatePolicyOptions,
  CreateSharedPageOptions,
  CreateUploaderOptions,
  CustomDomain,
  CustomDomainIdOptions,
  CustomDomainPage,
  DecideAssetOptions,
  DecideDiscussionPostOptions,
  DeleteAssetOptions,
  DeleteAssetResult,
  DeleteMetadataFieldOptions,
  DiscussionImportResult,
  DiscussionPost,
  DiscussionPostIdOptions,
  DiscussionPostPage,
  DiscussionThread,
  DiscussionThreadIdOptions,
  DiscussionThreadPage,
  EnsureLensesOptions,
  EnsureLensOptions,
  EnsureMetadataFieldsOptions,
  EnsureUploadersOptions,
  EnsureUploadersResponse,
  EventsPage,
  FindSimilarAssetsOptions,
  FolderIdOptions,
  FolderPage,
  GetAssetInfoOptions,
  HashList,
  HashListEntry,
  HashListEntryIdOptions,
  HashListEntryPage,
  HashListIdOptions,
  HashListPage,
  ImportDiscussionsOptions,
  Lens,
  LensIdOptions,
  LensPage,
  ListAssetChildrenOptions,
  ListAssetsOptions,
  ListAssetTimelineOptions,
  ListAssetVersionsOptions,
  ListAuthorSignalsOptions,
  ListAuthorsOptions,
  ListCustomDomainsOptions,
  ListDiscussionPostsOptions,
  ListDiscussionThreadsOptions,
  ListEventsOptions,
  ListFoldersOptions,
  ListHashListEntriesOptions,
  ListHashListsOptions,
  ListLensesOptions,
  ListPoliciesOptions,
  ListSharedPagesOptions,
  ListUploadersOptions,
  MetadataField,
  MetadataFieldIdOptions,
  MetadataFieldsResource,
  MoveAssetOptions,
  MoveFolderOptions,
  Policy,
  PolicyIdOptions,
  PolicyPage,
  ProjectSettingsResource,
  ProjectUsage,
  RemoveAssetContentOptions,
  ReplaceProjectSettingsOptions,
  RequestAssetReviewOptions,
  RequestOptions,
  ResetPolicyOptions,
  RestoreAssetOptions,
  RetrieveAssetByExternalIdOptions,
  RetrieveAssetOptions,
  RetrieveProjectUsageOptions,
  RetryAssetOptions,
  RollbackAssetOptions,
  SetPolicyAutomaticUpdatesOptions,
  SharedPage,
  SharedPageIdOptions,
  SharedPagePage,
  SignAssetUrlOptions,
  SignClientTokenOptions,
  SignedAssetUrl,
  SignedClientToken,
  SimilarAssets,
  SubmitAssetOptions,
  UpdateAssetOptions,
  UpdateAuthorOptions,
  UpdateAuthorProfileOptions,
  UpdateCustomDomainOptions,
  UpdateDiscussionPostOptions,
  UpdateDiscussionThreadOptions,
  UpdateFolderOptions,
  UpdateHashListOptions,
  UpdateLensOptions,
  UpdateMetadataFieldOptions,
  UpdatePolicyOptions,
  UpdateProjectSettingsOptions,
  UpdateSharedPageOptions,
  UpdateUploaderOptions,
  UpgradePolicyOptions,
  UploadAssetPartOptions,
  Uploader,
  UploaderIdOptions,
  UploaderPage,
  VerifyWebhookSignatureOptions,
  WaitForAssetDecisionOptions,
} from "./CalmLensTypes";
import {
  anySignal,
  checkOptionKeys,
  DECISION_WAIT_MAX_SECONDS,
  DEFAULT_CDN_BASE_URL,
  encodePathSegment,
  pollForDecision,
  stringifyQuery,
  toTextAssetOptions,
  validateServerClientOptions,
} from "./CalmLensUtils";
import { isBrowserRuntime, isReactNativeRuntime } from "./CalmLensVersion";
import { verifyWebhookSignature } from "./CalmLensWebhooks";
import { type CdnResponse, parseServedAssetInfo } from "./ServedAssetInfo";

/** Option keys allowed on each lens object passed to `lenses.ensure`. */
const ENSURE_LENS_ITEM_KEYS = [
  "active",
  "description",
  "identifier",
  "name",
  "renderOnUpload",
  "transform",
  "type",
] as const;

/** The most lens definitions lenses.ensure() sends in one request. */
export const ENSURE_LENSES_MAX_PER_REQUEST = 100;

const getEnsureLensCacheKey = (options: EnsureLensOptions): string =>
  stringifyJsonCanonical({
    identifier: options.identifier,
    name: options.name,
    description: options.description ?? null,
    type: options.type,
    active: options.active ?? true,
    // Left out, the lens keeps the setting it has.
    renderOnUpload: options.renderOnUpload ?? null,
    transform: options.transform ?? null,
  });

const requireId = (value: unknown, name: string): string => encodePathSegment(value, name);

/** Whether upload options create an open bundle (`type: "bundle"`), which has no content. */
const isBundleCreation = (options: SubmitAssetOptions): options is CreateBundleAssetOptions =>
  !!options && typeof options === "object" && (options as { type?: unknown }).type === "bundle";

/**
 * Fills in what the options leave out from the environment: `CALMLENS_API_KEY`,
 * `CALMLENS_PROJECT_ID` and `CALMLENS_BASE_URL`, in runtimes that have one.
 */
const withEnvironmentDefaults = (
  options: CalmLensServerClientOptions,
): CalmLensServerClientOptions => {
  // Mock clients never read the environment, so tests behave the same everywhere.
  if (!options || typeof options !== "object" || getMockHooks(options)) return options;
  const apiKey = options.apiKey ?? readEnv("CALMLENS_API_KEY");
  const projectId = options.projectId ?? readEnv("CALMLENS_PROJECT_ID");
  const baseUrl = options.baseUrl ?? readEnv("CALMLENS_BASE_URL");
  return {
    ...options,
    ...(apiKey !== undefined && { apiKey }),
    ...(projectId !== undefined && { projectId }),
    ...(baseUrl !== undefined && { baseUrl }),
  };
};

/**
 * `options`, once `checkOptionKeys` finds only keys `operation` takes, without the options given as
 * `null` that the API refuses as `null`: those are left out, as if omitted.
 */
const checked = <T>(operation: string, options: T): T => {
  checkOptionKeys(options, operation, SERVER_OPTION_KEYS);
  if (!options || typeof options !== "object" || Array.isArray(options)) return options;
  const nullable = NULLABLE_OPTION_KEYS[operation] ?? [];
  return Object.fromEntries(
    Object.entries(options).filter(([key, value]) => value !== null || nullable.includes(key)),
  ) as T;
};

type ServerClientSettings = Omit<CalmLensServerClientOptions, "apiKey" | "baseUrl"> & {
  projectId: string;
  baseUrl: string;
  cdnBaseUrl: string;
};

interface LensCache {
  readonly ensuredLenses: Map<string, Lens>;
  readonly pendingEnsureLenses: Map<string, Promise<void>>;
}

const inspectSymbol = Symbol.for("nodejs.util.inspect.custom");

const writableCdnResponse = (
  response: Response,
  metadata: Pick<Response, "url" | "redirected" | "type"> = response,
): CdnResponse => {
  // Opaque, network-error and upgrade responses cannot be reconstructed by Fetch.
  const writable = response.status < 200 ? response : new Response(response.body, response);
  const { url, redirected, type } = metadata;
  return Object.defineProperties(writable, {
    url: { value: url },
    redirected: { value: redirected },
    type: { value: type },
    getAssetInfo: {
      value(this: Response) {
        return parseServedAssetInfo(this.headers.get("X-CalmLens-Asset-Info"));
      },
    },
    clone: {
      value(this: Response) {
        return writableCdnResponse(Response.prototype.clone.call(this), { url, redirected, type });
      },
    },
  }) as CdnResponse;
};

/**
 * The CalmLens API client for your server, authenticated with a project API key. Create one per
 * project and reuse it; it holds no connections. Every method takes one options object, then
 * optional `RequestOptions` for that call, and throws `CalmLensError` on failure. Options left
 * out of the constructor come from `CALMLENS_API_KEY`, `CALMLENS_PROJECT_ID`, `CALMLENS_BASE_URL`
 * and `CALMLENS_LOG`. Browsers and apps upload with `CalmLensAppClient` instead.
 */
export default class CalmLensServerClient {
  readonly #apiKey: string;
  readonly #settings: ServerClientSettings;
  readonly #lenses: LensCache;
  readonly #connection: CalmLensConnection;

  /**
   * Verifies that a webhook delivery came from CalmLens: checks the `v1=` HMAC-SHA256 in
   * `x-calmlens-signature` over `"<x-calmlens-timestamp>.<raw body>"` and rejects timestamps
   * more than `toleranceSeconds` (default 300) from now, which stops replayed deliveries.
   * Also exported as `verifyWebhookSignature`; `parseWebhookEvent` verifies and parses.
   *
   * @example
   * ```ts
   * const payload = await request.text();
   * const isValid = await CalmLensServerClient.verifyWebhookSignature({
   *   payload,
   *   headers: request.headers,
   *   secret: process.env.CALMLENS_WEBHOOK_SECRET!,
   * });
   * ```
   */
  static async verifyWebhookSignature(options: VerifyWebhookSignatureOptions): Promise<boolean> {
    return verifyWebhookSignature(options);
  }

  constructor(clientOptions: CalmLensServerClientOptions = {}, lenses?: LensCache) {
    const options = withEnvironmentDefaults(clientOptions);
    validateServerClientOptions(options);
    if ((isBrowserRuntime() || isReactNativeRuntime()) && !options.dangerouslyAllowBrowser) {
      throw invalidConfig(
        "CalmLensServerClient is running in a browser or app, where anyone could read the API key. Call CalmLens from your server, upload from the browser or app with CalmLensAppClient, or set dangerouslyAllowBrowser: true for trusted internal tools.",
      );
    }
    const { apiKey, projectId, ...rest } = options as Required<
      Pick<CalmLensServerClientOptions, "apiKey" | "projectId">
    > &
      CalmLensServerClientOptions;
    this.#apiKey = apiKey;
    this.#settings = {
      projectId,
      ...resolveConnectionOptions(rest),
      cdnBaseUrl: (
        rest.cdnBaseUrl ??
        getMockHooks(rest)?.defaultCdnBaseUrl ??
        DEFAULT_CDN_BASE_URL
      ).replace(/\/+$/, ""),
    };
    this.#lenses = lenses ?? { ensuredLenses: new Map(), pendingEnsureLenses: new Map() };
    this.#connection = new CalmLensConnection(this.#settings, apiKey, {
      readEnvironment: !getMockHooks(options),
    });
  }

  /** Keeps the API key out of `console.log`, `util.inspect` and `JSON.stringify`. */
  [inspectSymbol](): string {
    const { projectId, baseUrl } = this.#settings;
    return `CalmLensServerClient { projectId: ${JSON.stringify(projectId)}, baseUrl: ${JSON.stringify(baseUrl)} }`;
  }

  toJSON(): { projectId: string; baseUrl: string; cdnBaseUrl: string } {
    const { projectId, baseUrl, cdnBaseUrl } = this.#settings;
    return { projectId, baseUrl, cdnBaseUrl };
  }

  get #projectPath() {
    return `/projects/${encodeURIComponent(this.#settings.projectId)}`;
  }

  /** Sends one of `operation`'s requests with its request options. */
  async #send<T>(
    operation: string,
    requestOptions: RequestOptions | undefined,
    method: TransportRequest["method"],
    path: string,
    options: {
      query?: Record<string, unknown>;
      body?: unknown;
      holdMs?: number;
      textBodies?: boolean;
    } = {},
  ): Promise<CalmLensResponse<T>> {
    // Policies belong to the organisation, so their paths don't say which project an account key
    // means. A project's own key has only one.
    const callOptions = /^\/policies(?:[/?]|$)/.test(path)
      ? {
          ...requestOptions,
          headers: { "X-CalmLens-Project": this.#settings.projectId, ...requestOptions?.headers },
        }
      : requestOptions;
    return this.#connection
      .forCall(operation, callOptions)
      .json<CalmLensResponse<T>>(method, path, options);
  }

  /**
   * Sends any API request with the client's API key, retries, deadlines and error handling, for
   * endpoints or fields this SDK version doesn't cover yet. `path` is relative to the base URL,
   * such as `/assets/asset_123`; `query` and `body` are sent as they are, without the option
   * check the other methods make. GET, HEAD and requests with an `idempotencyKey` are retried.
   * Resolves with the parsed JSON body and its `lastResponse` (`undefined` for an empty body). A
   * successful response whose Content-Type isn't JSON, such as `text/plain`, resolves as its text:
   * a string, without `lastResponse`. Pass `string` as `T` for such an endpoint.
   */
  async request<T = unknown>(
    method: TransportRequest["method"],
    path: string,
    {
      query,
      body,
      headers,
    }: {
      query?: Record<string, unknown>;
      body?: unknown;
      headers?: Record<string, string>;
    } = {},
    requestOptions?: RequestOptions,
  ): Promise<CalmLensRawResult<T>> {
    const methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"];
    if (typeof method !== "string" || !methods.includes(method)) {
      throw invalidArgument(`method must be one of ${methods.join(", ")}`);
    }
    if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) {
      throw invalidArgument('path must start with "/", such as "/assets/asset_123"');
    }
    const { headers: callHeaders, ...rest } = requestOptions ?? {};
    return this.#send<T>(
      // Raw requests have no client method name.
      undefined as unknown as string,
      { ...rest, ...((callHeaders || headers) && { headers: { ...callHeaders, ...headers } }) },
      method,
      path,
      { query, body, textBodies: true },
    ) as Promise<CalmLensRawResult<T>>;
  }

  /**
   * A list call: each page sends `options`, checked as `operation` takes them, with the cursor of
   * the page it fetches.
   */
  #paginate<Options extends { cursor?: string | null }, Page extends CursorPageData<unknown>>(
    operation: string,
    options: Options,
    requestOptions: RequestOptions | undefined,
    send: (options: Options) => Promise<Page>,
  ): ListPromise<Page> {
    const first = (options as { cursor?: unknown } | null | undefined)?.cursor;
    return listPages(
      async (cursor) => {
        const valid = checked(operation, options);
        if (cursor === first) return send(valid);
        // A later page continues from its cursor: the feed's `since` only starts the first.
        const { since: _since, ...rest } = valid as Options & { since?: unknown };
        return send({ ...rest, cursor } as Options);
      },
      // The events feed reports more events waiting with an empty page and `hasMore`.
      { cursor: typeof first === "string" ? first : undefined, feed: operation === "events.list" },
    );
  }

  async #submitAsset(
    operation: string,
    options: SubmitAssetOptions,
    wait: boolean,
    requestOptions: RequestOptions | undefined,
  ): Promise<CalmLensResponse<Asset>> {
    try {
      return await this.#submitAssetRequest(operation, options, wait, requestOptions);
    } catch (error) {
      // An upload's error names its external ID, so a caller can look up whether it landed.
      const { externalId } = (options ?? {}) as { externalId?: unknown };
      if (typeof externalId === "string" && externalId && CalmLensError.isCalmLensError(error))
        Object.assign(error, { externalId });
      throw error;
    }
  }

  async #submitAssetRequest(
    operation: string,
    options: SubmitAssetOptions,
    wait: boolean,
    requestOptions: RequestOptions | undefined,
  ): Promise<CalmLensResponse<Asset>> {
    const connection = this.#connection.forCall(operation, requestOptions);
    const uploadsPath = `${this.#projectPath}/assets`;
    if (isBundleCreation(options)) {
      // A bundle has no content of its own: its sub-assets are uploaded next, with its ID as parentId.
      const { idempotencyKey, ...fields } = options;
      return expectAsset(
        await connection.json<unknown>("POST", uploadsPath, {
          query: { wait },
          body: fields,
          idempotencyKey: idempotencyKey ?? requestOptions?.idempotencyKey ?? newIdempotencyKey(),
        }),
      );
    }
    const body = prepareSubmitAssetOptions(options, {
      partSizeBytes: connection.partSizeBytes,
    });
    if ("content" in body && splitsIntoParts(body.content, connection.partSizeBytes)) {
      return expectAsset(
        await connection.submitInParts(uploadsPath, body, wait, {
          partPath: (assetId) => `/assets/${encodeURIComponent(assetId)}/parts`,
          resumes: true,
          partsTogether: true,
          retrieve: (assetId, read) =>
            read.json("GET", `/assets/${requireId(assetId, "Asset ID")}`),
        }),
      );
    }
    if ("content" in body || "part" in body) {
      return expectAsset(await connection.submitUpload(uploadsPath, body, wait));
    }
    const { idempotencyKey, ...fields } = body;
    const data = await connection.json<unknown>("POST", uploadsPath, {
      query: { wait },
      body: fields,
      idempotencyKey: idempotencyKey ?? requestOptions?.idempotencyKey ?? newIdempotencyKey(),
    });
    return expectAsset(data);
  }

  get cdn() {
    return {
      /**
       * Builds an asset's CDN URL without a request: the URL of `resource` (`rendered` unless one
       * is given) beneath the asset URL, with its lens or transform and the viewer claims, ready to
       * fetch. Use it for public assets; private ones need `cdn.signAssetUrl`. Viewer claims are
       * assertions from your app; CalmLens doesn't verify them.
       */
      getAssetUrl: (urlOptions: CdnAssetUrlOptions): string => {
        const { projectId, ...options } = checked("cdn.getAssetUrl", urlOptions);
        return buildAssetUrl(
          this.#settings.cdnBaseUrl,
          projectId ?? this.#settings.projectId,
          options as CdnAssetUrlOptions,
        );
      },

      /**
       * Signs a transform locally with your API key. You can change format and dpr (1, 2 or 3)
       * without signing again. The signature works while the key is active. Sign on your server.
       */
      signTransformUrl: async (urlOptions: CdnAssetUrlOptions): Promise<string> => {
        const { projectId, ...options } = checked("cdn.signTransformUrl", urlOptions);
        const project = projectId ?? this.#settings.projectId;
        return signTransformedUrl(
          buildAssetUrl(this.#settings.cdnBaseUrl, project, options as CdnAssetUrlOptions),
          project,
          this.#apiKey,
        );
      },

      /**
       * Signs a private asset's URL on your server, so browsers and apps can load it without an API
       * key until it expires. Signing happens locally with your API key: it makes no request, and
       * the CDN serves the URL only while the key is active and may share the asset (`assets:share`).
       * It is signed for `resource` (`rendered` unless one is given) and ends in it; only a URL
       * signed for `original` serves the exact uploaded file, and any other serves every other
       * resource beneath its grant. Lenses, transforms and viewer claims are appended as
       * `getAssetUrl` appends them and aren't part of the signature.
       */
      signAssetUrl: async (signOptions: SignAssetUrlOptions): Promise<SignedAssetUrl> => {
        const { projectId, ...options } = checked("cdn.signAssetUrl", signOptions);
        return signAssetUrlWithApiKey(
          this.#apiKey,
          {
            cdnBaseUrl: this.#settings.cdnBaseUrl,
            projectId: projectId ?? this.#settings.projectId,
          },
          options as SignAssetUrlOptions,
          { now: this.#connection.hooks?.uploadTokenTime().now },
        );
      },

      /**
       * The display info of an asset URL, public or signed (`{url}/info`): its type, size,
       * rendered file, preview and stream, and whether the viewer its claims describe can see it.
       * A server can pass it to `CalmLensAsset` as `info`, so the first render is the real
       * element.
       */
      getAssetInfo: (url: string, options: Omit<GetAssetInfoOptions, "fetch"> = {}) =>
        getAssetInfo(url, { ...options, fetch: this.#settings.cdnFetch }) as Promise<AssetInfo>,

      /**
       * Fetches asset content or a preview from the CDN with the client's API key, and returns
       * a `Response` with writable headers as soon as headers arrive, so the body streams.
       * Non-2xx responses are returned, not thrown; `timeoutMs` covers only the wait for headers.
       */
      serve: async (
        options: CdnServeOptions,
        requestOptions?: RequestOptions,
      ): Promise<CdnResponse> => {
        const { init, ...urlOptions } = checked("cdn.serve", options);
        const connection = this.#connection.forCall("cdn.serve", requestOptions);
        if (requestOptions?.extraBody)
          throw invalidArgument("cdn.serve sends no body: extraBody can't apply");
        const url = this.cdn.getAssetUrl(urlOptions as CdnAssetUrlOptions);
        const extraQuery = requestOptions?.extraQuery && stringifyQuery(requestOptions.extraQuery);
        const method = (init?.method?.toUpperCase() ?? "GET") as TransportRequest["method"];
        const { response } = await connection.transport.send(
          {
            ...connection.callRequest(),
            method,
            url: extraQuery ? `${url}${url.includes("?") ? "&" : "?"}${extraQuery}` : url,
            headers: requestOptions?.headers,
            init,
            timeoutMs: connection.timeoutMs,
            deadline: "headers",
            fetch: this.#settings.cdnFetch,
          },
          { allowHttpErrors: true },
        );
        return writableCdnResponse(response);
      },
    };
  }

  get text() {
    return {
      /**
       * Moderates text and waits for the decision. Sends `text` as `text/plain` content named
       * after its `externalId` (else `text`) unless you pass `name`.
       */
      classify: async (
        options: ClassifyTextOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> =>
        this.#submitAsset(
          "text.classify",
          toTextAssetOptions(checked("text.classify", options)),
          true,
          requestOptions,
        ),
    };
  }

  /** Assets: uploads, moderation and management. */
  get assets() {
    return this.#buildAssets();
  }

  /**
   * Signs unified `clct_…` client tokens on your server for browser and native widgets (`read`,
   * `upload`, `author`). Signing happens locally with your API key: it makes no network request.
   */
  get clientTokens() {
    return {
      /**
       * Signs a client token (`clct_…`) scoped to `read`, `upload`, and/or `author` for this
       * project. Pass `token` to `<CalmLensMediaPicker>`, `<CalmLensUploader>`,
       * `<CalmLensComments>`, or `CalmLensAppClient`.
       */
      sign: async (options: SignClientTokenOptions): Promise<SignedClientToken> =>
        signClientTokenWithApiKey(
          this.#apiKey,
          {
            ...checked("clientTokens.sign", options),
            projectId: this.#settings.projectId,
          },
          this.#connection.hooks?.uploadTokenTime(),
        ),
    };
  }

  #buildAssets() {
    return {
      /** Searches accessible assets by keyword or a natural-language description. */
      search: async (
        options: Partial<AssetSearchQuery> & { query: string },
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<AssetSearchResponse>> =>
        this.#send("assets.search", requestOptions, "GET", `${this.#projectPath}/assets/search`, {
          query: checked("assets.search", options),
        }),

      /**
       * Lists the project's assets, with an optional filter and sort. Await it for one page, or
       * `for await` over it for every matching asset, fetching pages as needed.
       */
      list: (
        options: ListAssetsOptions = {},
        requestOptions?: RequestOptions,
      ): ListPromise<AssetPage> =>
        this.#paginate("assets.list", options, requestOptions, (query) =>
          this.#send("assets.list", requestOptions, "GET", `${this.#projectPath}/assets`, {
            query,
          }),
        ),

      /** Retrieves an asset with its status and classification results. */
      retrieve: async (
        options: RetrieveAssetOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        const { assetId, waitTimeoutMs, ...rest } = checked("assets.retrieve", options);
        if (
          waitTimeoutMs !== undefined &&
          (!Number.isInteger(waitTimeoutMs) ||
            waitTimeoutMs < 1000 ||
            waitTimeoutMs > DECISION_WAIT_MAX_SECONDS * 1000 ||
            waitTimeoutMs % 1000 !== 0)
        )
          throw invalidArgument("Use waitTimeoutMs in whole seconds from 1000 to 30000 ms.");
        const query = {
          ...rest,
          ...(waitTimeoutMs !== undefined && { waitTimeout: waitTimeoutMs / 1000 }),
        };
        const path = `/assets/${requireId(assetId, "Asset ID")}`;
        // A request that waits for the decision may be held that long: its timeout covers it.
        const holdMs = query.waitFor ? (query.waitTimeout ?? DECISION_WAIT_MAX_SECONDS) * 1000 : 0;
        return this.#send("assets.retrieve", requestOptions, "GET", path, { query, holdMs });
      },

      /**
       * Retrieves the project's asset that has this `externalId`, such as the one an
       * `asset/duplicate-external-id` error names. Rejects with `asset/not-found` when no asset
       * has it.
       */
      retrieveByExternalId: async (
        options: RetrieveAssetByExternalIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        const { externalId } = checked("assets.retrieveByExternalId", options);
        return this.#send(
          "assets.retrieveByExternalId",
          requestOptions,
          "GET",
          `${this.#projectPath}/assets/by-external-id/${requireId(externalId, "External ID")}`,
        );
      },

      /** Updates an asset's editable fields. */
      update: async (
        options: UpdateAssetOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        const { assetId, ...body } = checked("assets.update", options);
        return this.#send(
          "assets.update",
          requestOptions,
          "PATCH",
          `/assets/${requireId(assetId, "Asset ID")}`,
          { body },
        );
      },

      /**
       * Lists the assets extracted from a website or multimedia document. Await it for one page,
       * or `for await` over it for every child.
       */
      listChildren: (
        options: ListAssetChildrenOptions,
        requestOptions?: RequestOptions,
      ): ListPromise<AssetChildrenPage> =>
        // Untyped callers may leave the options out; the asset ID check then refuses the call.
        this.#paginate(
          "assets.listChildren",
          options ?? ({} as ListAssetChildrenOptions),
          requestOptions,
          ({ assetId, ...query }) =>
            this.#send(
              "assets.listChildren",
              requestOptions,
              "GET",
              `/assets/${requireId(assetId, "Asset ID")}/children`,
              { query },
            ),
        ),

      /**
       * Finds the project's assets most like this one: by what they show or say (`similar`, from
       * the search index), or near-identical images (`duplicates`, by perceptual hash). `status`
       * says why a list is empty: `indexing`, `not-supported` or `unavailable`.
       */
      findSimilar: async (
        options: FindSimilarAssetsOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<SimilarAssets>> => {
        const { assetId, ...query } = checked(
          "assets.findSimilar",
          options ?? ({} as FindSimilarAssetsOptions),
        );
        return this.#send(
          "assets.findSimilar",
          requestOptions,
          "GET",
          `/assets/${requireId(assetId, "Asset ID")}/similar`,
          { query },
        );
      },

      /**
       * Lists the versions of an asset uploaded with the same `externalId` and `overwrite: true`,
       * newest first: the current version, then each earlier one it replaced. Name any version of
       * the chain. Await it for one page, or `for await` over it for every version.
       */
      listVersions: (
        options: ListAssetVersionsOptions,
        requestOptions?: RequestOptions,
      ): ListPromise<AssetVersionsPage> =>
        this.#paginate(
          "assets.listVersions",
          options ?? ({} as ListAssetVersionsOptions),
          requestOptions,
          ({ assetId, ...query }) =>
            this.#send(
              "assets.listVersions",
              requestOptions,
              "GET",
              `/assets/${requireId(assetId, "Asset ID")}/versions`,
              { query },
            ),
        ),

      /**
       * Lists an audio or video asset's findings timeline, in time order. Await it for one page,
       * or `for await` over it for every segment.
       * `classification.moderation.timeline.segmentCount` says how many segments there are.
       */
      listTimeline: (
        options: ListAssetTimelineOptions,
        requestOptions?: RequestOptions,
      ): ListPromise<AssetTimelinePage> =>
        this.#paginate("assets.listTimeline", options, requestOptions, ({ assetId, ...query }) =>
          this.#send(
            "assets.listTimeline",
            requestOptions,
            "GET",
            `/assets/${requireId(assetId, "Asset ID")}/timeline`,
            { query },
          ),
        ),

      /**
       * Uploads an asset and returns without waiting for its decision (`wait=false`), with
       * `classification.status` `queued`. Retried safely with an `Idempotency-Key`.
       */
      create: async (
        options: SubmitAssetOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> =>
        this.#submitAsset(
          "assets.create",
          checked("assets.create", options),
          false,
          requestOptions,
        ),

      /** Queue a replacement. The previous version keeps its external ID until approval. */
      createVersion: async (
        options: SubmitAssetOptions & { externalId: string; overwrite?: never },
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        requireId(options?.externalId, "External ID");
        return this.#submitAsset(
          "assets.create",
          checked("assets.create", { ...options, overwrite: true }),
          false,
          requestOptions,
        );
      },

      /**
       * Uploads an asset and waits for its moderation decision. Documents, websites, audio, video
       * and files over 20 MiB sent in parts still finish in the background and return `pending`.
       * Retried safely with an `Idempotency-Key`.
       */
      classify: async (
        options: SubmitAssetOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> =>
        this.#submitAsset(
          "assets.classify",
          checked("assets.classify", options),
          true,
          requestOptions,
        ),

      /**
       * Uploads the next part of a multipart upload. Whether the final part waits for the
       * decision was chosen when the upload started; pass `wait` to override it.
       */
      uploadPart: async (
        partOptions: UploadAssetPartOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        const { assetId, ...options } = checked("assets.uploadPart", partOptions);
        const encodedAssetId = requireId(assetId, "Asset ID");
        const connection = this.#connection.forCall("assets.uploadPart", requestOptions);
        return expectAsset(await connection.uploadPart(`/assets/${encodedAssetId}/parts`, options));
      },

      /**
       * Moves an asset into a folder, by its ID or its path (`folder: { path: "users/123" }`, with
       * `createIfMissing` to make it), or to the project root with `folderId: null`.
       */
      move: async (
        options: MoveAssetOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        const { assetId, folderId, folder } = checked("assets.move", options);
        return this.#send(
          "assets.move",
          requestOptions,
          "POST",
          `/assets/${requireId(assetId, "Asset ID")}/move`,
          {
            body: folder ? { folder } : { folderId },
          },
        );
      },

      /** Adds missing person and face detection results to a stored image. */
      classifyFeatures: async (
        options: ClassifyFeaturesOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        const { assetId, features } = checked("assets.classifyFeatures", options);
        return this.#send(
          "assets.classifyFeatures",
          requestOptions,
          "POST",
          `/assets/${requireId(assetId, "Asset ID")}/classify-features`,
          { body: { features } },
        );
      },

      /**
       * Processes an asset that failed (classification status `failed`) again. It returns to
       * `processing` and is
       * moderated like a new upload; its content must still be stored.
       */
      retry: async (
        options: RetryAssetOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        const { assetId } = checked("assets.retry", options);
        return this.#send(
          "assets.retry",
          requestOptions,
          "POST",
          `/assets/${requireId(assetId, "Asset ID")}/retry`,
        );
      },

      /**
       * Completes an open bundle: it takes no more sub-assets, and CalmLens moderates its sub-assets
       * together and gives the bundle one decision. Returns the bundle, still `pending`: wait for
       * its decision with `waitForDecision` or its decision event. Refused with `bundle/empty`
       * before any sub-asset is uploaded, and `bundle/closed` once completed or expired.
       */
      completeBundle: async (
        options: CompleteBundleOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        const { assetId } = checked("assets.completeBundle", options);
        return this.#send(
          "assets.completeBundle",
          requestOptions,
          "POST",
          `/assets/${requireId(assetId, "Asset ID")}/complete`,
        );
      },

      /**
       * Creates a bundle, uploads `subAssets` in order and completes it,
       * so CalmLens moderates the sub-assets together and gives the bundle one decision. Returns the
       * completed bundle, still `pending`; its sub-assets are its children (`listChildren`). A failed
       * step throws, leaving the bundle open until it expires an hour after it was created. With
       * an `idempotencyKey`, each step sends a key derived from it, so the whole call can be
       * retried safely.
       */
      createBundle: async (
        options: CreateBundleOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        if (!options || typeof options !== "object") throw invalidArgument("Options are required");
        const { subAssets, idempotencyKey, ...fields } = options;
        if (!Array.isArray(subAssets) || subAssets.length === 0)
          throw invalidArgument("subAssets must list at least one sub-asset");
        const key = idempotencyKey ?? requestOptions?.idempotencyKey;
        const step = (suffix: string): RequestOptions => ({
          ...requestOptions,
          ...(key !== undefined && { idempotencyKey: `${key}:${suffix}` }),
        });
        const bundle = await this.#submitAsset(
          "assets.create",
          checked("assets.create", { ...fields, type: "bundle" } as SubmitAssetOptions),
          false,
          step("bundle"),
        );
        for (const [index, subAsset] of subAssets.entries()) {
          await this.#submitAsset(
            "assets.create",
            checked("assets.create", { ...subAsset, parentId: bundle.id } as SubmitAssetOptions),
            false,
            step(`part-${index + 1}`),
          );
        }
        return this.#send(
          "assets.completeBundle",
          step("complete"),
          "POST",
          `/assets/${requireId(bundle.id, "Asset ID")}/complete`,
        );
      },

      /**
       * Records a reviewer's decision, replacing the policy's: the asset's moderation status
       * becomes `decision`, the note joins its review history and the matching `asset.<status>`
       * event is sent. An asset still pending moderation can only be blocked or purged. Purging
       * needs `confirmPurge: true` and permanently deletes the stored content.
       */
      decide: async (
        options: DecideAssetOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        const { assetId, ...body } = checked("assets.decide", options);
        return this.#send(
          "assets.decide",
          requestOptions,
          "POST",
          `/assets/${requireId(assetId, "Asset ID")}/decisions`,
          { body },
        );
      },

      /**
       * Sends an asset to the project's human review queue, such as when one of your app's users
       * reports it, with an optional `note` reviewers see. It doesn't change how the asset is
       * delivered: a reviewer's decision does. Resolves with the review: a new one (HTTP 201,
       * reason `reported`, sending `asset.review-requested`), or the one already waiting for the
       * asset (HTTP 200), unchanged. An asset still uploading or processing takes the report, and
       * its review joins the queue once the decision lands. Rejects with `asset/not-reviewable`
       * (`details.reason`: `child-asset` or `content-unavailable`) and `asset/held`. Retried safely
       * with an `idempotencyKey` request option.
       */
      requestReview: async (
        options: RequestAssetReviewOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<AssetReviewRequest>> => {
        const { assetId, ...body } = checked("assets.requestReview", options);
        return this.#send(
          "assets.requestReview",
          requestOptions,
          "POST",
          `/assets/${requireId(assetId, "Asset ID")}/review-requests`,
          { body },
        );
      },

      /**
       * Waits until an asset is settled, its `classification.status` `completed` (with its
       * decision in `classification.moderation.decision`) or `failed`, and returns that asset,
       * checking every few seconds. A `queued` or `processing` asset is still waiting, even when a
       * reviewer has already decided it. Rejects with `sdk/timeout` if it is not settled within
       * `timeoutMs` (default 60000). Webhooks report decisions without polling.
       */
      waitForDecision: async (
        waitOptions: WaitForAssetDecisionOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        const { assetId, ...options } = checked("assets.waitForDecision", waitOptions);
        requireId(assetId, "Asset ID");
        validateCallOptions(requestOptions);
        const signals = [options.signal, requestOptions?.signal].filter(
          (signal): signal is AbortSignal => signal !== undefined,
        );
        const signal = signals.length > 1 ? anySignal(signals) : signals[0];
        // Each check is an assets.retrieve with these request options, all within one deadline.
        const connection = this.#connection.forCall("assets.waitForDecision", {
          ...requestOptions,
          ...(signal && { signal }),
        });
        return pollForDecision<CalmLensResponse<Asset>>(
          (waitTimeout) =>
            connection.json("GET", `/assets/${requireId(assetId, "Asset ID")}`, {
              ...(waitTimeout !== undefined && {
                query: { waitFor: "decision", waitTimeout },
                holdMs: waitTimeout * 1000,
              }),
            }),
          { ...options, deadlineAt: connection.call.deadlineAt },
          connection.sleep,
          connection.now,
        );
      },

      /** Wait for one prepared resource, independently of a viewer's access to it. */
      waitForDelivery: async (
        waitOptions: WaitForAssetDecisionOptions & { resource: DeliveryResource },
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        const {
          assetId,
          resource,
          timeoutMs = 60_000,
          signal,
        } = checked("assets.waitForDelivery", waitOptions);
        const path = `/assets/${requireId(assetId, "Asset ID")}`;
        if (!["rendered", "preview", "hls"].includes(resource))
          throw invalidArgument("Choose rendered, preview or hls");
        if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1)
          throw invalidArgument("timeoutMs must be a positive integer");
        validateCallOptions(requestOptions);
        const abort =
          signal && requestOptions?.signal
            ? anySignal([signal, requestOptions.signal])
            : (signal ?? requestOptions?.signal);
        const connection = this.#connection.forCall("assets.waitForDelivery", {
          ...requestOptions,
          signal: abort,
          deadlineMs: Math.min(timeoutMs, requestOptions?.deadlineMs ?? timeoutMs),
        });
        let delay = 500;
        for (;;) {
          const asset = await connection.json<CalmLensResponse<Asset>>("GET", path, {});
          const state = deliveryState(asset, resource);
          if (state === "ready") return asset;
          const details = {
            assetId,
            resource,
            classificationStatus: asset.classification.status,
            moderationDecision: asset.classification.moderation.decision,
          };
          if (state === "unavailable")
            throw new CalmLensError("asset/content-unavailable", {
              message: `The ${resource} resource is unavailable for this asset.`,
              details,
            });
          const remaining = connection.call.deadlineAt! - connection.now();
          if (remaining <= 0)
            throw new CalmLensError(SDK_ERROR_CODES.TIMEOUT, {
              message: `Timed out waiting for ${resource}.`,
              details,
            });
          await connection.sleep(Math.min(delay, remaining), abort);
          if (abort?.aborted)
            throw new CalmLensError(SDK_ERROR_CODES.CANCELLED, { message: "Request cancelled" });
          if (connection.now() >= connection.call.deadlineAt!)
            throw new CalmLensError(SDK_ERROR_CODES.TIMEOUT, {
              message: `Timed out waiting for ${resource}.`,
              details,
            });
          delay = Math.min(delay * 1.5, 2000);
        }
      },

      /**
       * Removes an asset's stored content (source, preview and retained extracted text) while
       * keeping the asset record, metadata and classification results. The returned asset has
       * `content.status` set to `removed` and `content.removalReason` to `requested`; the CDN no longer serves it.
       */
      removeContent: async (
        options: RemoveAssetContentOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        const { assetId } = checked("assets.removeContent", options);
        return this.#send(
          "assets.removeContent",
          requestOptions,
          "DELETE",
          `/assets/${requireId(assetId, "Asset ID")}/content`,
        );
      },

      /**
       * Deletes an asset with its child assets. It goes into the project's trash for
       * `trashRetentionDays` (30 by default), where it is no longer delivered or listed but can be
       * restored with `assets.restore`, and is then deleted for good. An asset in the trash acts
       * as deleted: deleting it again rejects with `asset/not-found`. `permanent: true` deletes the
       * asset for good at once, from the trash or not, and needs the `assets:trash` permission too;
       * in a project whose `trashRetentionDays` is 0, every deletion is for good. An asset
       * extracted from another (one with a `parentId`) fails with `asset/child-not-deletable`:
       * delete its parent instead. Returns `{ asset }`: the asset in the trash, with its
       * `trashedAt`, or `null` once it is deleted for good.
       */
      delete: async (
        options: DeleteAssetOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<DeleteAssetResult>> => {
        const { assetId, ...query } = checked("assets.delete", options);
        return this.#send(
          "assets.delete",
          requestOptions,
          "DELETE",
          `/assets/${requireId(assetId, "Asset ID")}`,
          { query },
        );
      },

      /**
       * Restores an asset from the project's trash, with its child assets: it is delivered and
       * listed again. Needs the `assets:trash` permission. Rejects with `asset/not-trashed` for an
       * asset that isn't in the trash.
       */
      restore: async (
        options: RestoreAssetOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        const { assetId } = checked("assets.restore", options);
        return this.#send(
          "assets.restore",
          requestOptions,
          "POST",
          `/assets/${requireId(assetId, "Asset ID")}/restore`,
        );
      },

      /**
       * Makes an earlier version of an asset current again: it takes back the `externalId`, and
       * the versions uploaded after it leave the chain as standalone assets. The current version
       * resolves as it is. Rejects with `asset/version-not-restorable` (its `details.reason` says
       * why) for an asset that was never a version, had its content removed or isn't approved for
       * everyone. A version in the trash is `asset/not-found`: restore it first.
       */
      rollback: async (
        options: RollbackAssetOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset>> => {
        const { assetId } = checked("assets.rollback", options);
        return this.#send(
          "assets.rollback",
          requestOptions,
          "POST",
          `/assets/${requireId(assetId, "Asset ID")}/rollback`,
        );
      },

      /**
       * Runs one operation on up to 500 assets: `delete` (into the trash, or for good),
       * `restore`, `remove-content`, `add-tags` or `remove-tags` (with `tags`), `move` (with
       * `folderId`) or `update-metadata` (with `metadata`). Every asset must exist in the project
       * and the key needs `assets:delete` (or `assets:update` to tag, move or edit metadata) for
       * its folder, and `delete` and `restore` can't name an asset extracted from another
       * (`asset/child-not-deletable`), or nothing is queued. Resolves with
       * `{ batchId, status: "queued", assetCount }` once queued; the work runs in the background
       * and records `asset.trashed`, `asset.deleted`, `asset.restored` or `asset.content-removed`
       * for each asset it deletes, restores or empties, with a `batch-id` fact naming `batchId`.
       * Assets under a safety hold are skipped. Retried only with an `idempotencyKey` request
       * option.
       */
      batch: async (
        options: BatchAssetsOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<BatchAssetsResponse>> => {
        const { assetIds, ...body } = checked("assets.batch", options);
        if (!Array.isArray(assetIds) || assetIds.some((assetId) => typeof assetId !== "string")) {
          throw invalidArgument("assetIds must be an array of asset IDs");
        }
        return this.#send(
          "assets.batch",
          requestOptions,
          "POST",
          `${this.#projectPath}/assets/batch`,
          {
            body: { assetIds, ...body },
          },
        );
      },
    };
  }

  get events() {
    return {
      /**
       * Lists project events after a cursor, oldest first. Call without `cursor` to get a cursor
       * for "now", then poll with each response's `nextCursor`. `since` (milliseconds since the
       * epoch; `0` for every event kept, 90 days) starts from that time instead, and its pages
       * continue with their `nextCursor`; it can't be sent with `cursor`. Webhook deliveries carry each
       * event's same fields as a flat JSON body. `types` and `assetId` narrow the feed to some
       * event types or one asset's events; a cursor belongs to the filters it was issued with, so
       * pass the same ones with each `cursor`. `for await` over it yields every event waiting
       * after `cursor`; save the last page's `nextCursor` to resume later.
       */
      list: (
        options: ListEventsOptions = {},
        requestOptions?: RequestOptions,
      ): ListPromise<EventsPage> =>
        this.#paginate("events.list", options, requestOptions, ({ types, ...query }) => {
          if (
            types != null &&
            (!Array.isArray(types) || types.some((type) => typeof type !== "string"))
          )
            throw invalidArgument("types must be an array of event types");
          return this.#send("events.list", requestOptions, "GET", `${this.#projectPath}/events`, {
            // The API takes the types as one comma-separated value.
            query: { ...query, types: types?.length ? types.join(",") : undefined },
          });
        }),

      /**
       * Retrieves the asset an event is about, as it is now, such as one from `events.list` or a
       * parsed webhook delivery; events carry only the asset's ID, in `resource`. Resolves to
       * `null` for an event that isn't about an asset, and rejects with `asset/not-found` once the
       * asset is deleted. The asset's `sequence` orders it against events: an event with a higher
       * `resource.sequence` happened after this state, one with an equal or lower one is reflected
       * in it.
       */
      retrieveAsset: async (
        event: { readonly resource?: { readonly kind: string; readonly id: string } | null },
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Asset> | null> =>
        event.resource?.kind === "asset"
          ? this.assets.retrieve({ assetId: event.resource.id }, requestOptions)
          : null,
    };
  }

  get folders() {
    return {
      /**
       * Lists the child folders of `parentId` (or the project root), sorted by name unless
       * `sort` says otherwise. Await it for one page, or `for await` over it for every folder;
       * fetch a branch when it is opened.
       */
      list: (
        options: ListFoldersOptions = {},
        requestOptions?: RequestOptions,
      ): ListPromise<FolderPage> =>
        this.#paginate("folders.list", options, requestOptions, (query) =>
          this.#send("folders.list", requestOptions, "GET", `${this.#projectPath}/folders`, {
            query,
          }),
        ),

      retrieve: async (
        options: FolderIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Folder>> => {
        const { folderId } = checked("folders.retrieve", options);
        return this.#send(
          "folders.retrieve",
          requestOptions,
          "GET",
          `/folders/${requireId(folderId, "Folder ID")}`,
        );
      },

      /** Creates a folder at the project root or inside `parentId`. */
      create: async (
        options: CreateFolderOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Folder>> =>
        this.#send("folders.create", requestOptions, "POST", `${this.#projectPath}/folders`, {
          body: checked("folders.create", options),
        }),

      update: async (
        options: UpdateFolderOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Folder>> => {
        const { folderId, ...body } = checked("folders.update", options);
        return this.#send(
          "folders.update",
          requestOptions,
          "PATCH",
          `/folders/${requireId(folderId, "Folder ID")}`,
          { body },
        );
      },

      /** Deletes an empty folder; throws `folder/not-empty` otherwise. */
      delete: async (options: FolderIdOptions, requestOptions?: RequestOptions): Promise<void> => {
        const { folderId } = checked("folders.delete", options);
        await this.#send(
          "folders.delete",
          requestOptions,
          "DELETE",
          `/folders/${requireId(folderId, "Folder ID")}`,
        );
      },

      /** Moves a folder under `parentId`, or to the project root with `parentId: null`. */
      move: async (
        options: MoveFolderOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Folder>> => {
        const { folderId, parentId } = checked("folders.move", options);
        return this.#send(
          "folders.move",
          requestOptions,
          "POST",
          `/folders/${requireId(folderId, "Folder ID")}/move`,
          {
            body: { parentId },
          },
        );
      },
    };
  }

  /**
   * The project's shared settings (origins, native access, default folder, human check, discussions,
   * theme, human review, author rules and signals). Changes send the `revision` read with them.
   */
  get projects() {
    return {
      retrieveSettings: async (
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<ProjectSettingsResource>> =>
        this.#send(
          "projects.retrieveSettings",
          requestOptions,
          "GET",
          `${this.#projectPath}/settings`,
        ),

      /**
       * Gets the project's usage totals and daily counts for the current billing period (`month`,
       * default) or the past year (`year`).
       */
      retrieveUsage: async (
        options: RetrieveProjectUsageOptions = {},
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<ProjectUsage>> => {
        const query = checked("projects.retrieveUsage", options);
        return this.#send(
          "projects.retrieveUsage",
          requestOptions,
          "GET",
          `${this.#projectPath}/usage`,
          { query },
        );
      },

      replaceSettings: async (
        options: ReplaceProjectSettingsOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<ProjectSettingsResource>> =>
        this.#send(
          "projects.replaceSettings",
          requestOptions,
          "PUT",
          `${this.#projectPath}/settings`,
          {
            body: checked("projects.replaceSettings", options),
          },
        ),

      /**
       * Changes some settings and keeps the rest: `settings` is a JSON Merge Patch, where objects
       * merge member by member, arrays are replaced whole and `null` returns a setting to its
       * default.
       */
      updateSettings: async (
        options: UpdateProjectSettingsOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<ProjectSettingsResource>> =>
        this.#send(
          "projects.updateSettings",
          requestOptions,
          "PATCH",
          `${this.#projectPath}/settings`,
          {
            body: checked("projects.updateSettings", options),
          },
        ),
    };
  }

  /** Discussion imports for this project. */
  get discussions() {
    return {
      /**
       * Imports up to 1,000 discussion posts from another system, parents before their replies.
       * Posts imported before are skipped, so a failed import can be sent again.
       */
      import: async (
        options: ImportDiscussionsOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<DiscussionImportResult>> => {
        const body = checked("discussions.import", options);
        return this.#send(
          "discussions.import",
          requestOptions,
          "POST",
          `${this.#projectPath}/discussion-imports`,
          { body },
        );
      },
    };
  }

  /**
   * Custom domains are hostnames of your own, such as `images.example.com`, that serve the
   * project's assets in place of the CalmLens CDN's. Add the returned `dnsRecord` at your DNS
   * provider; the domain becomes `active` once it points at CalmLens and its certificate is issued.
   */
  get domains() {
    const domainPath = (domainId: unknown) => `/domains/${requireId(domainId, "Custom domain ID")}`;
    return {
      /** Lists the project's custom domains, newest first. */
      list: (
        options: ListCustomDomainsOptions = {},
        requestOptions?: RequestOptions,
      ): ListPromise<CustomDomainPage> =>
        this.#paginate("domains.list", options, requestOptions, (query) =>
          this.#send("domains.list", requestOptions, "GET", `${this.#projectPath}/domains`, {
            query,
          }),
        ),

      /** Adds a domain of your own to serve the project's assets from. */
      create: async (
        options: CreateCustomDomainOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<CustomDomain>> =>
        this.#send("domains.create", requestOptions, "POST", `${this.#projectPath}/domains`, {
          body: checked("domains.create", options),
        }),

      /** Gets a custom domain with its current status. */
      retrieve: async (
        options: CustomDomainIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<CustomDomain>> => {
        const { domainId } = checked("domains.retrieve", options);
        return this.#send("domains.retrieve", requestOptions, "GET", domainPath(domainId));
      },

      /** Changes whether it serves Cloudinary-style paths. */
      update: async (
        options: UpdateCustomDomainOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<CustomDomain>> => {
        const { domainId, ...body } = checked("domains.update", options);
        return this.#send("domains.update", requestOptions, "PATCH", domainPath(domainId), {
          body,
        });
      },

      /** Stops serving assets from a domain and removes its certificate. The assets stay. */
      delete: async (
        options: CustomDomainIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<void> => {
        const { domainId } = checked("domains.delete", options);
        await this.#send("domains.delete", requestOptions, "DELETE", domainPath(domainId));
      },
    };
  }

  /**
   * Shared pages show folders and chosen assets to people without an account, collect files from
   * them, or both. They show only content that passed moderation. Send the returned `url` to people,
   * and delete the page to take it down.
   */
  get sharedPages() {
    const pagePath = (sharedPageId: unknown) =>
      `/shared-pages/${requireId(sharedPageId, "Shared page ID")}`;
    return {
      /** Lists the project's shared pages, newest first. */
      list: (
        options: ListSharedPagesOptions = {},
        requestOptions?: RequestOptions,
      ): ListPromise<SharedPagePage> =>
        this.#paginate("sharedPages.list", options, requestOptions, (query) =>
          this.#send(
            "sharedPages.list",
            requestOptions,
            "GET",
            `${this.#projectPath}/shared-pages`,
            {
              query,
            },
          ),
        ),

      /** Creates a page with `sections`, `collect` or both. It opens for seven days unless `expiresAt` is set. */
      create: async (
        options: CreateSharedPageOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<SharedPage>> =>
        this.#send(
          "sharedPages.create",
          requestOptions,
          "POST",
          `${this.#projectPath}/shared-pages`,
          {
            body: checked("sharedPages.create", options),
          },
        ),

      /** Gets a shared page with its current status. */
      retrieve: async (
        options: SharedPageIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<SharedPage>> => {
        const { sharedPageId } = checked("sharedPages.retrieve", options);
        return this.#send("sharedPages.retrieve", requestOptions, "GET", pagePath(sharedPageId));
      },

      /** Changes only what the options hold. The page's URL stays the same unless its `slug` changes. */
      update: async (
        options: UpdateSharedPageOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<SharedPage>> => {
        const { sharedPageId, ...body } = checked("sharedPages.update", options);
        return this.#send("sharedPages.update", requestOptions, "PATCH", pagePath(sharedPageId), {
          body,
        });
      },

      /** Takes a page down: it and its files no longer open. The assets stay. */
      delete: async (
        options: SharedPageIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<void> => {
        const { sharedPageId } = checked("sharedPages.delete", options);
        await this.#send("sharedPages.delete", requestOptions, "DELETE", pagePath(sharedPageId));
      },
    };
  }

  /** A project's discussion threads: one per page or topic, found by its `key`. */
  get threads() {
    const threadPath = (threadId: unknown) => `/threads/${requireId(threadId, "Thread ID")}`;
    return {
      /** Lists a project's threads, newest first. */
      list: (
        options: ListDiscussionThreadsOptions = {},
        requestOptions?: RequestOptions,
      ): ListPromise<DiscussionThreadPage> =>
        this.#paginate("threads.list", options, requestOptions, ({ keys, ...query }) => {
          if (keys != null && (!Array.isArray(keys) || keys.some((k) => typeof k !== "string"))) {
            throw invalidArgument("keys must be an array of thread keys");
          }
          return this.#send("threads.list", requestOptions, "GET", `${this.#projectPath}/threads`, {
            query: {
              ...query,
              ...(keys?.length ? { keys: keys.join(",") } : {}),
            },
          });
        }),

      /**
       * Creates a thread before anyone posts in it, such as a `private` one for its `members`. A
       * public thread doesn't need this: its first post creates it.
       */
      create: async (
        options: CreateDiscussionThreadOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<DiscussionThread>> =>
        this.#send("threads.create", requestOptions, "POST", `${this.#projectPath}/threads`, {
          body: checked("threads.create", options),
        }),

      retrieve: async (
        options: DiscussionThreadIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<DiscussionThread>> => {
        const { threadId } = checked("threads.retrieve", options);
        return this.#send("threads.retrieve", requestOptions, "GET", threadPath(threadId));
      },

      /**
       * Closes or reopens a thread, or changes its pre-moderation, title or URL, or a private
       * thread's `members`.
       */
      update: async (
        options: UpdateDiscussionThreadOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<DiscussionThread>> => {
        const { threadId, ...body } = checked("threads.update", options);
        return this.#send("threads.update", requestOptions, "PATCH", threadPath(threadId), {
          body,
        });
      },

      /**
       * Deletes a thread for good, with its posts, their likes and their uploads. Nobody can read it
       * or post in it once this resolves; what it held is deleted in the background soon after.
       */
      delete: async (
        options: DiscussionThreadIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<void> => {
        const { threadId } = checked("threads.delete", options);
        await this.#send("threads.delete", requestOptions, "DELETE", threadPath(threadId));
      },
    };
  }

  /** A project's discussion posts, in any status, for moderators. */
  get posts() {
    const postPath = (postId: unknown) => `/posts/${requireId(postId, "Post ID")}`;
    return {
      /** Lists a project's posts, newest first. */
      list: (
        options: ListDiscussionPostsOptions = {},
        requestOptions?: RequestOptions,
      ): ListPromise<DiscussionPostPage> =>
        this.#paginate("posts.list", options, requestOptions, (query) =>
          this.#send("posts.list", requestOptions, "GET", `${this.#projectPath}/posts`, {
            query,
          }),
        ),

      retrieve: async (
        options: DiscussionPostIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<DiscussionPost>> => {
        const { postId } = checked("posts.retrieve", options);
        return this.#send("posts.retrieve", requestOptions, "GET", postPath(postId));
      },

      /** Features a post, or stops featuring it. */
      update: async (
        options: UpdateDiscussionPostOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<DiscussionPost>> => {
        const { postId, ...body } = checked("posts.update", options);
        return this.#send("posts.update", requestOptions, "PATCH", postPath(postId), {
          body,
        });
      },

      /**
       * Takes a post down, limits it or brings it back, by recording a reviewer's decision on its
       * asset as `assets.decide` does. The post's `status` follows the decision.
       */
      decide: async (
        options: DecideDiscussionPostOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<DiscussionPost>> => {
        const { postId, ...body } = checked("posts.decide", options);
        return this.#send("posts.decide", requestOptions, "POST", `${postPath(postId)}/decisions`, {
          body,
        });
      },
    };
  }

  /**
   * Authors are the project's record of each `authorId` its uploads name: when CalmLens first and
   * last saw them, their strikes (uploads whose current decision blocks or purges them) and a
   * status. Refuse new content from `suspended` and `banned` authors in your app; a `watched`
   * author's uploads are held for review. A reader of hosted Comments is an author too, with a
   * `profile`: their display name, picture and reply-email setting.
   */
  get authors() {
    const authorPath = (authorId: unknown) =>
      `${this.#projectPath}/authors/${requireId(authorId, "Author ID")}`;
    return {
      /** Lists the project's authors, most recently seen first unless `sort` says otherwise. */
      list: (
        options: ListAuthorsOptions = {},
        requestOptions?: RequestOptions,
      ): ListPromise<AuthorPage> =>
        this.#paginate("authors.list", options, requestOptions, (query) =>
          this.#send("authors.list", requestOptions, "GET", `${this.#projectPath}/authors`, {
            query,
          }),
        ),

      retrieve: async (
        options: AuthorIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Author>> => {
        const { authorId } = checked("authors.retrieve", options);
        return this.#send("authors.retrieve", requestOptions, "GET", authorPath(authorId));
      },

      /**
       * Watches, suspends, bans or reinstates an author. Their later uploads follow the new status;
       * uploads already decided don't change.
       */
      update: async (
        options: UpdateAuthorOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Author>> => {
        const { authorId, ...body } = checked("authors.update", options);
        return this.#send("authors.update", requestOptions, "PATCH", authorPath(authorId), {
          body,
        });
      },

      /**
       * Lists the bot and spam signals CalmLens recorded on the author, newest first: posting
       * faster than a person could, or the same content again and again, with what each did.
       */
      listSignals: async (
        options: ListAuthorSignalsOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<AuthorSignalList>> => {
        const { authorId, ...query } = checked("authors.listSignals", options);
        return this.#send(
          "authors.listSignals",
          requestOptions,
          "GET",
          `${authorPath(authorId)}/signals`,
          { query },
        );
      },
      /**
       * Deletes the author's record and strikes. Their assets stay. A reader of hosted Comments is
       * erased: their profile, picture and likes go, and their comments read as deleted.
       */
      delete: async (options: AuthorIdOptions, requestOptions?: RequestOptions): Promise<void> => {
        const { authorId } = checked("authors.delete", options);
        await this.#send("authors.delete", requestOptions, "DELETE", authorPath(authorId));
      },

      /**
       * Everything CalmLens holds about the author: their record and profile, and a reader's
       * comments and likes, such as for a data access request.
       */
      export: async (
        options: AuthorIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<AuthorExport>> => {
        const { authorId } = checked("authors.export", options);
        return this.#send(
          "authors.export",
          requestOptions,
          "GET",
          `${authorPath(authorId)}/export`,
        );
      },

      /**
       * Removes a reader's profile picture, so readers see their initial. A picture from your
       * sign-in token comes back only when the token brings a new `avatarUrl`.
       */
      deleteAvatar: async (
        options: AuthorIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Author>> => {
        const { authorId } = checked("authors.deleteAvatar", options);
        return this.#send(
          "authors.deleteAvatar",
          requestOptions,
          "DELETE",
          `${authorPath(authorId)}/avatar`,
        );
      },

      /**
       * Turns a reader's reply emails on or off, such as from your site's own notification
       * settings. Turn them on only with the reader's consent. Only readers of hosted Comments have
       * a profile.
       */
      updateProfile: async (
        options: UpdateAuthorProfileOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Author>> => {
        const { authorId, ...body } = checked("authors.updateProfile", options);
        return this.#send(
          "authors.updateProfile",
          requestOptions,
          "PATCH",
          `${authorPath(authorId)}/profile`,
          { body },
        );
      },

      /**
       * Signs a reader of hosted Comments out everywhere, such as when they sign out of your site
       * or their account is suspended: every comments session they hold ends at once, and they can
       * sign in again. An author who isn't a reader has no sessions, so nothing changes.
       */
      endSessions: async (
        options: AuthorIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<void> => {
        const { authorId } = checked("authors.endSessions", options);
        await this.#send(
          "authors.endSessions",
          requestOptions,
          "DELETE",
          `${authorPath(authorId)}/sessions`,
        );
      },
    };
  }

  /**
   * Hash lists hold PDQ hashes of images the project never wants again. Image uploads are
   * compared with every list: `flag` lists record matches, `block` lists also block close ones.
   */
  get hashLists() {
    return {
      /** Lists the project's hash lists, newest first unless `sort` says otherwise. */
      list: (
        options: ListHashListsOptions = {},
        requestOptions?: RequestOptions,
      ): ListPromise<HashListPage> =>
        this.#paginate("hashLists.list", options, requestOptions, (query) =>
          this.#send("hashLists.list", requestOptions, "GET", `${this.#projectPath}/hash-lists`, {
            query,
          }),
        ),

      retrieve: async (
        options: HashListIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<HashList>> => {
        const { hashListId } = checked("hashLists.retrieve", options);
        return this.#send(
          "hashLists.retrieve",
          requestOptions,
          "GET",
          `/hash-lists/${requireId(hashListId, "Hash list ID")}`,
        );
      },

      create: async (
        options: CreateHashListOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<HashList>> =>
        this.#send("hashLists.create", requestOptions, "POST", `${this.#projectPath}/hash-lists`, {
          body: checked("hashLists.create", options),
        }),

      /** Renames a list or changes its action; the new action applies to later uploads. */
      update: async (
        options: UpdateHashListOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<HashList>> => {
        const { hashListId, ...body } = checked("hashLists.update", options);
        return this.#send(
          "hashLists.update",
          requestOptions,
          "PATCH",
          `/hash-lists/${requireId(hashListId, "Hash list ID")}`,
          {
            body,
          },
        );
      },

      /** Deletes the list and every entry in it. */
      delete: async (
        options: HashListIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<void> => {
        const { hashListId } = checked("hashLists.delete", options);
        await this.#send(
          "hashLists.delete",
          requestOptions,
          "DELETE",
          `/hash-lists/${requireId(hashListId, "Hash list ID")}`,
        );
      },

      /** Lists a list's entries, newest first unless `sort` says otherwise. */
      listEntries: (
        options: ListHashListEntriesOptions,
        requestOptions?: RequestOptions,
      ): ListPromise<HashListEntryPage> =>
        this.#paginate(
          "hashLists.listEntries",
          options,
          requestOptions,
          ({ hashListId, ...query }) =>
            this.#send(
              "hashLists.listEntries",
              requestOptions,
              "GET",
              `/hash-lists/${requireId(hashListId, "Hash list ID")}/entries`,
              {
                query,
              },
            ),
        ),

      /** Adds a hash, or an image asset's hash; a hash already in the list returns its entry. */
      addEntry: async (
        options: AddHashListEntryOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<HashListEntry>> => {
        const { hashListId, ...body } = checked("hashLists.addEntry", options);
        return this.#send(
          "hashLists.addEntry",
          requestOptions,
          "POST",
          `/hash-lists/${requireId(hashListId, "Hash list ID")}/entries`,
          { body },
        );
      },

      removeEntry: async (
        options: HashListEntryIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<void> => {
        const { hashListId, entryId } = checked("hashLists.removeEntry", options);
        await this.#send(
          "hashLists.removeEntry",
          requestOptions,
          "DELETE",
          `/hash-lists/${requireId(hashListId, "Hash list ID")}/entries/${requireId(entryId, "Hash list entry ID")}`,
        );
      },
    };
  }

  /**
   * Moderation policies belong to the organisation and its projects share them. Every change sends
   * the policy's `revision`, so a policy changed since is refused. Through a project's key you can
   * change only policies no other project uses.
   */
  get policies() {
    const policyPath = (policyId: string) => `/policies/${requireId(policyId, "Policy ID")}`;
    return {
      /** Lists the organisation's policies, oldest first unless `sort` says otherwise. */
      list: (
        options: ListPoliciesOptions = {},
        requestOptions?: RequestOptions,
      ): ListPromise<PolicyPage> =>
        this.#paginate("policies.list", options, requestOptions, (query) =>
          this.#send("policies.list", requestOptions, "GET", "/policies", { query }),
        ),

      retrieve: async (
        options: PolicyIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Policy>> =>
        this.#send(
          "policies.retrieve",
          requestOptions,
          "GET",
          policyPath(checked("policies.retrieve", options).policyId),
        ),

      /** Creates a policy from `settings`, or a copy of a built-in preset with `presetId`. */
      create: async (
        options: CreatePolicyOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Policy>> =>
        this.#send("policies.create", requestOptions, "POST", "/policies", {
          body: checked("policies.create", options),
        }),

      /** Changes the name, description or settings; later moderation uses them. */
      update: async (
        options: UpdatePolicyOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Policy>> => {
        const { policyId, ...body } = checked("policies.update", options);
        return this.#send("policies.update", requestOptions, "PATCH", policyPath(policyId), {
          body,
        });
      },

      /** Restores the settings of the preset release a `pinned` or `copy` policy is pinned to. */
      reset: async (
        options: ResetPolicyOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Policy>> => {
        const { policyId, ...body } = checked("policies.reset", options);
        return this.#send(
          "policies.reset",
          requestOptions,
          "POST",
          `${policyPath(policyId)}/reset`,
          { body },
        );
      },

      /** Moves an unchanged `pinned` or `copy` policy to the latest release of its preset. */
      upgrade: async (
        options: UpgradePolicyOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Policy>> => {
        const { policyId, ...body } = checked("policies.upgrade", options);
        return this.#send(
          "policies.upgrade",
          requestOptions,
          "POST",
          `${policyPath(policyId)}/upgrade`,
          { body },
        );
      },

      /** Switches automatic updates on (`live`) or off (`pinned`) for the organisation's own preset policy. */
      setAutomaticUpdates: async (
        options: SetPolicyAutomaticUpdatesOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Policy>> => {
        const { policyId, ...body } = checked("policies.setAutomaticUpdates", options);
        return this.#send(
          "policies.setAutomaticUpdates",
          requestOptions,
          "PUT",
          `${policyPath(policyId)}/automatic-updates`,
          { body },
        );
      },

      /** Deletes a policy that no project or uploader uses. */
      delete: async (options: PolicyIdOptions, requestOptions?: RequestOptions): Promise<void> => {
        await this.#send(
          "policies.delete",
          requestOptions,
          "DELETE",
          policyPath(checked("policies.delete", options).policyId),
        );
      },

      /** The policy the project moderates with. */
      retrieveAssigned: async (
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Policy>> =>
        this.#send(
          "policies.retrieveAssigned",
          requestOptions,
          "GET",
          `${this.#projectPath}/policy`,
        ),

      /** Chooses the policy the project moderates with. */
      assign: async (
        options: AssignPolicyOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Policy>> =>
        this.#send("policies.assign", requestOptions, "PUT", `${this.#projectPath}/policy`, {
          body: checked("policies.assign", options),
        }),
    };
  }

  /**
   * The project's uploaders define the rules for browser and app uploads. `ensure` creates or
   * replaces uploaders by key, for deploys that declare them in code; send each uploader's
   * `revision` to refuse a change made since you read it.
   */
  get uploaders() {
    return {
      /**
       * Lists the project's uploaders, oldest first unless `sort` says otherwise.
       */
      list: (
        options: ListUploadersOptions = {},
        requestOptions?: RequestOptions,
      ): ListPromise<UploaderPage> =>
        this.#paginate("uploaders.list", options, requestOptions, (query) =>
          this.#send("uploaders.list", requestOptions, "GET", `${this.#projectPath}/uploaders`, {
            query,
          }),
        ),

      /** Retrieves an uploader by ID. */
      retrieve: async (
        options: UploaderIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Uploader>> => {
        const { uploaderId } = checked("uploaders.retrieve", options);
        return this.#send(
          "uploaders.retrieve",
          requestOptions,
          "GET",
          `/uploaders/${requireId(uploaderId, "Uploader ID")}`,
        );
      },

      /** Creates a new uploader in the project. The `key` must be unique within the project. */
      create: async (
        options: CreateUploaderOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Uploader>> =>
        this.#send("uploaders.create", requestOptions, "POST", `${this.#projectPath}/uploaders`, {
          body: checked("uploaders.create", options),
        }),

      /** Updates an existing uploader. Send `revision` to guard against concurrent edits. */
      update: async (
        options: UpdateUploaderOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Uploader>> => {
        const { uploaderId, ...body } = checked("uploaders.update", options);
        return this.#send(
          "uploaders.update",
          requestOptions,
          "PATCH",
          `/uploaders/${requireId(uploaderId, "Uploader ID")}`,
          { body },
        );
      },

      /**
       * Creates each uploader, or replaces it with the definition sent, by key. Every uploader is
       * checked before any is saved. Returns the stored uploaders in the order sent.
       */
      ensure: async (
        options: EnsureUploadersOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<EnsureUploadersResponse>> =>
        this.#send("uploaders.ensure", requestOptions, "PUT", `${this.#projectPath}/uploaders`, {
          body: checked("uploaders.ensure", options),
        }),

      /** Deletes an uploader; assets already uploaded through it stay. */
      delete: async (
        options: UploaderIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<void> => {
        const { uploaderId } = checked("uploaders.delete", options);
        await this.#send(
          "uploaders.delete",
          requestOptions,
          "DELETE",
          `/uploaders/${requireId(uploaderId, "Uploader ID")}`,
        );
      },
    };
  }

  /**
   * The project's metadata fields. They share the project settings' `revision`; `ensure` creates
   * or replaces fields by ID and keeps the others.
   */
  get metadataFields() {
    return {
      list: async (
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<MetadataFieldsResource>> =>
        this.#send(
          "metadataFields.list",
          requestOptions,
          "GET",
          `${this.#projectPath}/metadata-fields`,
        ),

      retrieve: async (
        options: MetadataFieldIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<MetadataField>> => {
        const { fieldId } = checked("metadataFields.retrieve", options);
        return this.#send(
          "metadataFields.retrieve",
          requestOptions,
          "GET",
          `${this.#projectPath}/metadata-fields/${requireId(fieldId, "Metadata field ID")}`,
        );
      },

      create: async (
        options: CreateMetadataFieldOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<MetadataField>> =>
        this.#send(
          "metadataFields.create",
          requestOptions,
          "POST",
          `${this.#projectPath}/metadata-fields`,
          {
            body: checked("metadataFields.create", options),
          },
        ),

      update: async (
        options: UpdateMetadataFieldOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<MetadataField>> => {
        const { fieldId, ...body } = checked("metadataFields.update", options);
        return this.#send(
          "metadataFields.update",
          requestOptions,
          "PATCH",
          `${this.#projectPath}/metadata-fields/${requireId(fieldId, "Metadata field ID")}`,
          {
            body,
          },
        );
      },

      ensure: async (
        options: EnsureMetadataFieldsOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<MetadataFieldsResource>> =>
        this.#send(
          "metadataFields.ensure",
          requestOptions,
          "PUT",
          `${this.#projectPath}/metadata-fields`,
          {
            body: checked("metadataFields.ensure", options),
          },
        ),

      /** Deletes a field definition; assets keep their values. */
      delete: async (
        options: DeleteMetadataFieldOptions,
        requestOptions?: RequestOptions,
      ): Promise<void> => {
        const { fieldId, ...query } = checked("metadataFields.delete", options);
        await this.#send(
          "metadataFields.delete",
          requestOptions,
          "DELETE",
          `${this.#projectPath}/metadata-fields/${requireId(fieldId, "Metadata field ID")}`,
          { query },
        );
      },
    };
  }

  /**
   * The project's lenses: named image transforms the CDN applies at `/@<identifier>`. The CDN
   * serves files made with each lens's current definition. `lenses.ensure` creates or changes
   * lenses by identifier, for applications that declare theirs in code.
   */
  get lenses() {
    const lensPath = (lensId: string) => `/lenses/${requireId(lensId, "Lens ID")}`;
    // A lens changed here no longer has the definition `lenses.ensure` cached for it.
    const forget = (matches: (lens: Lens) => boolean) => {
      for (const [cacheKey, lens] of this.#lenses.ensuredLenses)
        if (matches(lens)) this.#lenses.ensuredLenses.delete(cacheKey);
    };
    return {
      /** Lists the project's lenses, newest first unless `sort` says otherwise. */
      list: (
        options: ListLensesOptions = {},
        requestOptions?: RequestOptions,
      ): ListPromise<LensPage> =>
        this.#paginate("lenses.list", options, requestOptions, (query) =>
          this.#send("lenses.list", requestOptions, "GET", `${this.#projectPath}/lenses`, {
            query,
          }),
        ),

      /** Creates a lens; its identifier must be new to the project. */
      create: async (
        options: CreateLensOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Lens>> => {
        const lens = await this.#send<Lens>(
          "lenses.create",
          requestOptions,
          "POST",
          `${this.#projectPath}/lenses`,
          {
            body: checked("lenses.create", options),
          },
        );
        forget((cached) => cached.identifier === lens.identifier);
        return lens;
      },

      retrieve: async (
        options: LensIdOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Lens>> =>
        this.#send(
          "lenses.retrieve",
          requestOptions,
          "GET",
          lensPath(checked("lenses.retrieve", options).lensId),
        ),

      /** Changes a lens's name, description, type, transform or whether the CDN serves it. */
      update: async (
        options: UpdateLensOptions,
        requestOptions?: RequestOptions,
      ): Promise<CalmLensResponse<Lens>> => {
        const { lensId, ...body } = checked("lenses.update", options);
        const lens = await this.#send<Lens>(
          "lenses.update",
          requestOptions,
          "PATCH",
          lensPath(lensId),
          { body },
        );
        forget((cached) => cached.id === lens.id);
        return lens;
      },

      /**
       * Creates or updates named lenses. New definitions are sent in one API request, or in
       * consecutive requests of at most {@link ENSURE_LENSES_MAX_PER_REQUEST} definitions, in
       * order; identical definitions are returned from the client's lens cache once seen.
       */
      ensure: async (
        options: EnsureLensesOptions,
        requestOptions?: RequestOptions,
      ): Promise<Lens[]> => {
        validateCallOptions(requestOptions);
        const { lenses } = checked("lenses.ensure", options);
        if (!Array.isArray(lenses) || lenses.length === 0) {
          throw invalidArgument("At least one lens is required");
        }
        if (lenses.some((option) => !option?.identifier)) {
          throw invalidArgument("Lens identifier is required");
        }
        for (const lens of lenses) {
          checkOptionKeys(lens, "lenses.ensure", { "lenses.ensure": ENSURE_LENS_ITEM_KEYS });
        }
        const { ensuredLenses, pendingEnsureLenses } = this.#lenses;

        const missingOptions: EnsureLensOptions[] = [];
        const missingKeys = new Set<string>();
        for (const option of lenses) {
          const cacheKey = getEnsureLensCacheKey(option);
          if (!ensuredLenses.has(cacheKey) && !missingKeys.has(cacheKey)) {
            missingKeys.add(cacheKey);
            missingOptions.push(option);
          }
        }

        if (missingOptions.length > 0) {
          const batchCacheKey = JSON.stringify([...missingKeys].sort());
          let pending = pendingEnsureLenses.get(batchCacheKey);
          if (!pending) {
            // A call that joins one already sending shares its request, and its request options.
            pending = this.#submitEnsureLenses(missingOptions, requestOptions);
            pendingEnsureLenses.set(batchCacheKey, pending);
            void pending.then(
              () => pendingEnsureLenses.delete(batchCacheKey),
              () => pendingEnsureLenses.delete(batchCacheKey),
            );
          }
          await pending;
        }

        return lenses.map((option) => {
          const lens = ensuredLenses.get(getEnsureLensCacheKey(option));
          if (!lens) {
            // Another call replaced this definition with a newer version while we waited.
            throw new CalmLensError(SDK_ERROR_CODES.INVALID_RESPONSE, {
              message: `CalmLens did not return lens "${option.identifier}"`,
            });
          }
          return lens;
        });
      },

      /** Deletes a lens; URLs that select it stop being served. */
      delete: async (options: LensIdOptions, requestOptions?: RequestOptions): Promise<void> => {
        const { lensId } = checked("lenses.delete", options);
        await this.#send("lenses.delete", requestOptions, "DELETE", lensPath(lensId));
        forget((cached) => cached.id === lensId);
      },
    };
  }

  async #submitEnsureLenses(
    options: EnsureLensOptions[],
    requestOptions: RequestOptions | undefined,
  ): Promise<void> {
    // Chunks are sent in order; each chunk is cached before the next is sent. When there are
    // several, each sends its own key, `<key>:chunk-<n>`, as a key belongs to one request.
    const key = requestOptions?.idempotencyKey;
    const chunked = options.length > ENSURE_LENSES_MAX_PER_REQUEST;
    if (chunked && (key?.length ?? 0) > MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH) {
      throw invalidArgument(
        `idempotencyKey can be at most ${MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH} characters for lenses sent in several requests`,
      );
    }
    for (let start = 0; start < options.length; start += ENSURE_LENSES_MAX_PER_REQUEST) {
      const chunk = start / ENSURE_LENSES_MAX_PER_REQUEST + 1;
      await this.#submitEnsureLensesChunk(
        options.slice(start, start + ENSURE_LENSES_MAX_PER_REQUEST),
        key && chunked
          ? { ...requestOptions, idempotencyKey: `${key}:chunk-${chunk}` }
          : requestOptions,
      );
    }
  }

  async #submitEnsureLensesChunk(
    options: EnsureLensOptions[],
    requestOptions: RequestOptions | undefined,
  ): Promise<void> {
    const result = await this.#send<{ lenses?: Lens[] }>(
      "lenses.ensure",
      requestOptions,
      "PUT",
      `${this.#projectPath}/lenses`,
      { body: { lenses: options } },
    );
    const returned = Array.isArray(result?.lenses) ? result.lenses : [];
    if (returned.length !== options.length) {
      throw new CalmLensError(SDK_ERROR_CODES.INVALID_RESPONSE, {
        message: `Expected ${options.length} lenses but CalmLens returned ${returned.length}`,
      });
    }
    const { ensuredLenses } = this.#lenses;
    for (const [index, lens] of returned.entries()) {
      const optionsForLens = options[index]!;
      if (lens?.identifier !== optionsForLens.identifier) {
        throw new CalmLensError(SDK_ERROR_CODES.INVALID_RESPONSE, {
          message: `Expected lens "${optionsForLens.identifier}" at position ${index}`,
        });
      }
      for (const [cacheKey, cachedLens] of ensuredLenses) {
        if (cachedLens.identifier === optionsForLens.identifier) {
          ensuredLenses.delete(cacheKey);
        }
      }
      ensuredLenses.set(getEnsureLensCacheKey(optionsForLens), lens);
    }
  }
}
