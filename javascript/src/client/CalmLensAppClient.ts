import { decodeClientToken } from "../contract/ClientToken.js";
import {
  HUMAN_CHECK_REQUIRED_ERROR_CODE,
  HUMAN_PASS_HEADER,
  type HumanCheckMode,
} from "../contract/HumanCheck";
import type { SiteTheme, SiteThemeFont } from "../contract/SiteTheme";
import {
  clearResumableRecord,
  loadResumableRecord,
  type ResumableUploadOptions,
  saveResumableRecord,
  uploadFingerprint,
} from "../ui/ResumableUpload";
import { buildAssetUrl } from "./CalmLensCdn";
import {
  CalmLensConnection,
  expectUploadedAsset,
  prepareSubmitAssetOptions,
  resolveConnectionOptions,
  splitsIntoParts,
  validateCallOptions,
} from "./CalmLensConnection";
import { CalmLensError, invalidArgument, invalidConfig } from "./CalmLensError";
import { APP_OPTION_KEYS } from "./CalmLensOptionKeys";
import type {
  CalmLensAppClientOptions,
  CdnAssetUrlOptions,
  RequestOptions,
  RetrieveUploadedAssetOptions,
  UploadAssetPartOptions,
  UploadedAsset,
  UploaderSubmitAssetOptions,
  WaitForAssetDecisionOptions,
} from "./CalmLensTypes";
import {
  anySignal,
  checkOptionKeys,
  DEFAULT_CDN_BASE_URL,
  encodePathSegment,
  pollForDecision,
  validateAppClientOptions,
} from "./CalmLensUtils";

const inspectSymbol = Symbol.for("nodejs.util.inspect.custom");

/**
 * Passes from sites' human checks, by API base URL and uploader, sent with new uploads until they
 * expire. Shared by every client in the page, since apps often make one client per upload and a
 * pass covers the visitor, not the client.
 */
const humanPasses = new Map<string, { pass: string; expiresAt: number }>();
/** Human checks running, by the same key, so uploads refused together share one check. */
const humanChecks = new Map<string, Promise<void>>();
/**
 * Project IDs discovered for each uploader (by API base URL and uploader ID), so fresh clients
 * created without `projectId` still find the pass stored under that project.
 */
const uploaderProjects = new Map<string, string>();

/** What a site's human check needs: its mode, the action it runs for, and optional project ID. */
type HumanCheckRequired = { mode: "invisible" | "always"; action: string; projectId?: string };

/** `options`, once `checkOptionKeys` finds only keys `operation` takes. */
const checked = <T>(operation: string, options: T): T => {
  checkOptionKeys(options, operation, APP_OPTION_KEYS);
  return options;
};

/**
 * The CalmLens client for browsers and React Native apps. It uploads through an uploader,
 * with an upload token from your server when the uploader requires one, and never holds an API
 * key. It can upload (`assets.create`, `assets.classify`, `assets.uploadPart`) and check its own
 * uploads (`assets.retrieve`). Every method throws `CalmLensError` on failure.
 */
export default class CalmLensAppClient {
  readonly #uploaderId: string;
  readonly #token: CalmLensAppClientOptions["token"];
  readonly #getToken: CalmLensAppClientOptions["getToken"];
  /** The token each upload started with, for its parts and status checks. */
  readonly #uploadTokens = new Map<string, string>();
  readonly #connection: CalmLensConnection;
  #projectId: string | undefined;
  readonly #cdnBaseUrl: string;
  readonly #humanCheck: CalmLensAppClientOptions["humanCheck"];
  readonly #resumable: ResumableUploadOptions | undefined;

  constructor(options: CalmLensAppClientOptions) {
    validateAppClientOptions(options);
    const { token, getToken, uploaderId, projectId, cdnBaseUrl, humanCheck, resumable, ...rest } =
      options;
    this.#humanCheck = humanCheck;
    this.#resumable = resumable;
    this.#uploaderId = uploaderId;
    this.#token = token;
    this.#getToken = getToken;
    this.#projectId = projectId;
    this.#cdnBaseUrl = (cdnBaseUrl ?? DEFAULT_CDN_BASE_URL).replace(/\/+$/, "");
    this.#connection = new CalmLensConnection(resolveConnectionOptions(rest));
  }

  /** Keeps tokens out of `console.log`, `util.inspect` and `JSON.stringify`. */
  [inspectSymbol](): string {
    return `CalmLensAppClient { uploaderId: ${JSON.stringify(this.#uploaderId)}, baseUrl: ${JSON.stringify(this.#connection.options.baseUrl)} }`;
  }

  toJSON(): { uploaderId: string; baseUrl: string } {
    return { uploaderId: this.#uploaderId, baseUrl: this.#connection.options.baseUrl };
  }

  private uploaderProjectKey(): string {
    return `${this.#connection.options.baseUrl} ${this.#uploaderId}`;
  }

  private resolvedProjectId(override?: string): string | undefined {
    return (
      override ??
      this.#projectId ??
      (typeof this.#token === "string" ? decodeClientToken(this.#token)?.claims.p : undefined) ??
      uploaderProjects.get(this.uploaderProjectKey())
    );
  }

  /**
   * The theme of the project, for browser components to look like the site: its colours,
   * corner radius and colour scheme, with its font when it has one, and `humanCheck`, how the site
   * checks visitors before they upload (`off` when it doesn't).
   */
  async getTheme(requestOptions?: RequestOptions): Promise<{
    projectId?: string;
    theme: SiteTheme;
    font: SiteThemeFont;
    humanCheck: HumanCheckMode;
  }> {
    const projectId = this.resolvedProjectId();
    const path = projectId
      ? `/projects/${encodeURIComponent(projectId)}/theme`
      : this.#uploaderId
        ? `/uploaders/${encodeURIComponent(this.#uploaderId)}/theme`
        : undefined;
    if (!path) {
      throw invalidConfig(
        "uploaderId or projectId (or a static clct_ token) is required to read the theme",
      );
    }
    const connection = this.#connection.forCall("projects.theme", requestOptions);
    const result = await connection.json<{
      projectId?: string;
      theme: SiteTheme;
      font: SiteThemeFont;
      humanCheck: HumanCheckMode;
    }>("GET", path);
    if (result.projectId && this.#uploaderId) {
      this.#projectId ??= result.projectId;
      uploaderProjects.set(this.uploaderProjectKey(), result.projectId);
    }
    return result;
  }

  private get uploadsPath(): string {
    return `/uploaders/${encodeURIComponent(this.#uploaderId)}/assets`;
  }

  /** A fresh token for a new upload, when the client has one. */
  private async newUploadToken(): Promise<string | undefined> {
    const source = this.#getToken ?? this.#token;
    const token = typeof source === "function" ? await source() : source;
    if (token !== undefined && (typeof token !== "string" || !token)) {
      throw invalidConfig("token must return a non-empty string");
    }
    return token;
  }

  /** The `Authorization` header for an upload this client started. */
  private authHeaders(assetId: string): Record<string, string> {
    const token = this.#uploadTokens.get(assetId);
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  private passKeyFor(projectId?: string): string {
    return `${this.#connection.options.baseUrl} ${this.resolvedProjectId(projectId) ?? this.#uploaderId}`;
  }

  /** The header carrying the human pass, while it lasts. */
  private passHeaders(): Record<string, string> {
    const pass = humanPasses.get(this.passKeyFor());
    return pass && pass.expiresAt > Date.now() ? { [HUMAN_PASS_HEADER]: pass.pass } : {};
  }

  /**
   * Starts an upload with `start`; when the site asks for its human check first, runs it through
   * `humanCheck`, exchanges the token for a pass (`POST /projects/:projectId/human-check`) and
   * starts again with the pass. A check that fails or doesn't finish rejects with the
   * `human-check/required` refusal, its failure as the `cause`.
   */
  private async withHumanPass<T>(
    requestOptions: RequestOptions | undefined,
    start: (passHeaders: Record<string, string>) => Promise<T>,
  ): Promise<T> {
    try {
      return await start(this.passHeaders());
    } catch (error) {
      if (
        !this.#humanCheck ||
        !(error instanceof CalmLensError) ||
        error.code !== HUMAN_CHECK_REQUIRED_ERROR_CODE
      ) {
        throw error;
      }
      const required = error.details as HumanCheckRequired;
      await this.runHumanCheck(required, requestOptions, error);
      const pass = humanPasses.get(this.passKeyFor(required.projectId));
      return start(pass && pass.expiresAt > Date.now() ? { [HUMAN_PASS_HEADER]: pass.pass } : {});
    }
  }

  /**
   * Runs the site's human check now, before the uploads that need it, so they start at once
   * instead of being refused first: `getTheme` says the site's `humanCheck` mode, and `upload` is
   * the action.
   */
  async passHumanCheck(
    required: HumanCheckRequired,
    requestOptions?: RequestOptions,
  ): Promise<void> {
    const pass = humanPasses.get(this.passKeyFor(required.projectId));
    if (!this.#humanCheck || (pass && pass.expiresAt > Date.now() + 60_000)) return;
    await this.runHumanCheck(required, requestOptions);
  }

  /** Runs the check once for every client of the project, and keeps the pass. */
  private async runHumanCheck(
    required: HumanCheckRequired,
    requestOptions: RequestOptions | undefined,
    refusal?: CalmLensError,
  ): Promise<void> {
    const projectId = this.resolvedProjectId(required.projectId);
    if (!projectId) {
      throw invalidConfig("projectId is required for human check");
    }
    this.#projectId ??= projectId;
    uploaderProjects.set(this.uploaderProjectKey(), projectId);
    const key = this.passKeyFor(projectId);
    const humanCheck = this.#humanCheck;
    if (!humanCheck) return;
    let running = humanChecks.get(key);
    if (!running) {
      running = (async () => {
        let token: string;
        try {
          token = await humanCheck(required);
        } catch (cause) {
          if (cause instanceof CalmLensError) throw cause;
          throw new CalmLensError(HUMAN_CHECK_REQUIRED_ERROR_CODE, {
            message: "The human check didn't finish",
            status: refusal?.status ?? 403,
            details: required,
            requestId: refusal?.requestId,
            traceId: refusal?.traceId,
            cause,
          });
        }
        const connection = this.#connection.forCall("projects.humanCheck", requestOptions);
        humanPasses.set(
          key,
          await connection.json<{ pass: string; expiresAt: number }>(
            "POST",
            `/projects/${encodeURIComponent(projectId)}/human-check`,
            {
              headers: token ? { "x-turnstile-token": token } : {},
              body: { action: required.action },
            },
          ),
        );
      })().finally(() => humanChecks.delete(key));
      humanChecks.set(key, running);
    }
    await running;
  }

  /** Uploads with a new token, kept for the upload's parts and status checks. */
  private async submit(
    operation: string,
    options: UploaderSubmitAssetOptions,
    wait: boolean,
    requestOptions: RequestOptions | undefined,
  ): Promise<UploadedAsset> {
    const connection = this.#connection.forCall(operation, requestOptions);
    if (!options || typeof options !== "object") {
      throw invalidArgument("Upload options are required");
    }
    if (!("content" in options) && !("part" in options)) {
      throw invalidArgument("Uploads through an uploader need content or a part");
    }
    // A Blob or File becomes `{ data, type }`, with a File's name as the default.
    const prepared = prepareSubmitAssetOptions(options, {
      partSizeBytes: connection.partSizeBytes,
    });
    const token = await this.newUploadToken();
    if ("content" in prepared && splitsIntoParts(prepared.content, connection.partSizeBytes)) {
      const dataField =
        "data" in prepared.content ? (prepared.content as { data?: unknown }).data : undefined;
      const fileLike =
        typeof dataField === "object" && dataField !== null
          ? (dataField as { size?: unknown; name?: unknown; lastModified?: unknown })
          : undefined;
      const fileForFingerprint =
        fileLike && typeof fileLike.size === "number"
          ? {
              name: typeof fileLike.name === "string" ? fileLike.name : (prepared.name ?? ""),
              type: prepared.content.type || "",
              size: fileLike.size,
              lastModified: typeof fileLike.lastModified === "number" ? fileLike.lastModified : 0,
            }
          : undefined;
      const fingerprint =
        this.#resumable !== false && fileForFingerprint
          ? uploadFingerprint(this.#uploaderId, fileForFingerprint)
          : undefined;
      const saved = fingerprint ? loadResumableRecord(this.#resumable, fingerprint) : undefined;
      const matchingSaved =
        saved &&
        fileForFingerprint &&
        saved.totalSize === fileForFingerprint.size &&
        saved.partSizeBytes === connection.partSizeBytes
          ? saved
          : undefined;
      // The token that started the upload authorizes its later parts.
      const data = await this.withHumanPass(requestOptions, (passHeaders) =>
        connection.submitInParts(this.uploadsPath, prepared, wait, {
          authHeaders: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...passHeaders },
          partPath: (assetId) => `${this.uploadsPath}/${encodeURIComponent(assetId)}/parts`,
          onStarted: (assetId) => {
            const effectiveToken =
              matchingSaved && assetId === matchingSaved.assetId
                ? (matchingSaved.token ?? token)
                : token;
            if (effectiveToken) this.#uploadTokens.set(assetId, effectiveToken);
          },
          ...(matchingSaved
            ? {
                resumeFrom: {
                  assetId: matchingSaved.assetId,
                  idempotencyKey: matchingSaved.idempotencyKey,
                  authHeaders: {
                    ...(matchingSaved.token
                      ? { Authorization: `Bearer ${matchingSaved.token}` }
                      : token
                        ? { Authorization: `Bearer ${token}` }
                        : {}),
                    ...passHeaders,
                  },
                },
              }
            : {}),
          ...(fingerprint && fileForFingerprint
            ? {
                onSessionCreated: (session) => {
                  saveResumableRecord(this.#resumable, fingerprint, {
                    ...session,
                    ...(token ? { token } : {}),
                    totalSize: fileForFingerprint.size,
                  });
                },
                onResumeFailed: () => {
                  clearResumableRecord(this.#resumable, fingerprint);
                },
                onCompleted: () => {
                  clearResumableRecord(this.#resumable, fingerprint);
                },
              }
            : {}),
          retrieve: async (assetId, read, authHeadersOverride) =>
            expectUploadedAsset(
              await read.json<unknown>(
                "GET",
                `${this.uploadsPath}/${encodePathSegment(assetId, "Asset ID")}`,
                { headers: authHeadersOverride ?? this.authHeaders(assetId) },
              ),
            ),
        }),
      );
      return expectUploadedAsset(data);
    }
    const data = await this.withHumanPass(requestOptions, (passHeaders) =>
      connection.submitUpload(
        this.uploadsPath,
        prepared as Exclude<typeof prepared, { url: string }>,
        wait,
        { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...passHeaders },
      ),
    );
    const uploaded = expectUploadedAsset(data);
    if (token) this.#uploadTokens.set(uploaded.id, token);
    return uploaded;
  }

  /** Public asset URLs, built without a request. */
  get cdn() {
    return {
      /**
       * Builds a public asset's CDN URL: the URL of `resource` (`rendered` unless one is given),
       * with its lens or transform and the viewer claims. Private assets need a URL your
       * server signs with `cdn.signAssetUrl`. The project is the client's `projectId` unless the
       * call names one.
       */
      getAssetUrl: (urlOptions: CdnAssetUrlOptions): string => {
        const { projectId, ...options } = checked("cdn.getAssetUrl", urlOptions);
        const project = projectId ?? this.#projectId;
        if (project === undefined) {
          throw invalidArgument("Pass projectId, here or in the client's options");
        }
        return buildAssetUrl(this.#cdnBaseUrl, project, options as CdnAssetUrlOptions);
      },
    };
  }

  /** Uploads through the client's uploader and checks those uploads. */
  get assets() {
    return {
      /** Uploads a file and returns without waiting for its decision. */
      create: async (
        options: UploaderSubmitAssetOptions,
        requestOptions?: RequestOptions,
      ): Promise<UploadedAsset> =>
        this.submit("assets.create", checked("assets.create", options), false, requestOptions),

      /** Uploads a file and waits for its moderation decision. */
      classify: async (
        options: UploaderSubmitAssetOptions,
        requestOptions?: RequestOptions,
      ): Promise<UploadedAsset> =>
        this.submit("assets.classify", checked("assets.classify", options), true, requestOptions),

      /**
       * Uploads the next part of a multipart upload this client started. The upload's wait
       * mode, chosen when it started, applies when the final part arrives.
       */
      uploadPart: async (
        partOptions: UploadAssetPartOptions,
        requestOptions?: RequestOptions,
      ): Promise<UploadedAsset> => {
        const { assetId, ...options } = checked("assets.uploadPart", partOptions);
        const encodedAssetId = encodePathSegment(assetId, "Asset ID");
        const connection = this.#connection.forCall("assets.uploadPart", requestOptions);
        const data = await connection.uploadPart(
          `${this.uploadsPath}/${encodedAssetId}/parts`,
          options,
          this.authHeaders(assetId),
        );
        return expectUploadedAsset(data);
      },

      /** Polls this upload until processing completes or fails. The uploader controls decision visibility. */
      waitForDecision: async (
        waitOptions: WaitForAssetDecisionOptions,
        requestOptions?: RequestOptions,
      ): Promise<UploadedAsset> => {
        const { assetId, ...options } = checked("assets.waitForDecision", waitOptions);
        const path = `${this.uploadsPath}/${encodePathSegment(assetId, "Asset ID")}`;
        validateCallOptions(requestOptions);
        const signals = [options.signal, requestOptions?.signal].filter(
          (signal): signal is AbortSignal => signal !== undefined,
        );
        const signal = signals.length > 1 ? anySignal(signals) : signals[0];
        const connection = this.#connection.forCall("assets.waitForDecision", {
          ...requestOptions,
          ...(signal && { signal }),
        });
        return pollForDecision(
          async () =>
            expectUploadedAsset(
              await connection.json("GET", path, { headers: this.authHeaders(assetId) }),
            ),
          { ...options, deadlineAt: connection.call.deadlineAt },
          connection.sleep,
          connection.now,
        );
      },

      /** Checks an upload this client made. `classification.moderation.decision` is present when the uploader reveals decisions. */
      retrieve: async (
        options: RetrieveUploadedAssetOptions,
        requestOptions?: RequestOptions,
      ): Promise<UploadedAsset> => {
        const { assetId } = checked("assets.retrieve", options);
        const encodedAssetId = encodePathSegment(assetId, "Asset ID");
        const connection = this.#connection.forCall("assets.retrieve", requestOptions);
        const data = await connection.json<unknown>(
          "GET",
          `${this.uploadsPath}/${encodedAssetId}`,
          { headers: this.authHeaders(assetId) },
        );
        return expectUploadedAsset(data);
      },
    };
  }
}
