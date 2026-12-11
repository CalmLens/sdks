// The kitchen sink's server: the only place the CalmLens API key is used. Each `/api/*` route is
// one SDK call (or a few) behind a page of the app; the page only ever receives IDs, URLs that are
// safe to hand to a browser (public, signed) and the results.
//
// The handler takes a web `Request` and returns a `Response` (or undefined for paths it doesn't
// serve), so it runs in Vite's dev and preview servers here and in any framework that speaks
// Fetch (Hono, Next.js route handlers, Bun.serve…).

import {
  type Asset,
  type AuthorSignal,
  CalmLensError,
  CalmLensServerClient,
  type CreatePolicyOptions,
  type Site,
  type SubmitAssetOptions,
} from "calmlens/server";
import {
  generateMediaTestCode,
  generateTestTextCode,
  paintTestImage,
  type TestInputSignal,
} from "calmlens/test-inputs";
import {
  buildPdf,
  buildSpeech,
  buildVideo,
  hasFfmpeg,
  hasSpeech,
  readSamplePhoto,
  SAMPLE_PHOTOS,
  type SamplePhoto,
} from "./samples";
import { createWebhookReceiver } from "./webhooks";

/** The site the app finds or creates, and the keys of the uploaders it ensures on it. */
export const SITE_NAME = "Kitchen sink";
export const UPLOADER_KEYS = {
  anyone: "kitchen-sink-anyone",
  token: "kitchen-sink-token",
  avatars: "kitchen-sink-avatars",
} as const;
export type UploaderKind = keyof typeof UPLOADER_KEYS;
export const LENSES = {
  thumbnail: "kitchen-thumbnail",
  avatar: "kitchen-avatar",
  watermark: "kitchen-watermark",
} as const;

/** The app's readers, for single sign-on into Comments. Synthetic, like everything here. */
export const READERS = [
  { id: "reader-ada", name: "Ada Fernsby", email: "ada@readers.example" },
  { id: "reader-sam", name: "Sam Okafor", email: "sam@readers.example" },
] as const;
export type Reader = (typeof READERS)[number];
const READER_COOKIE = "kitchen_sink_reader";

export type ModerationKind = "text" | "image" | "video" | "audio" | "document" | "website";

export interface KitchenSinkOptions {
  apiKey?: string;
  projectId?: string;
  /** The API's base URL, such as `http://localhost:6110/v1`; the hosted API by default. */
  apiUrl?: string;
  /** The CDN's base URL, such as `http://localhost:6130/v1`; the hosted CDN by default. */
  cdnUrl?: string;
  /** Where the app's pages load from; the site lists it as an origin. */
  origin: string;
  /** The project's test input key, for test inputs CalmLens decides as their scenario says. */
  testInputKey?: string;
  /** The secret `calmlens listen` (or a webhook connector) signs deliveries with. */
  webhookSecret?: string;
}

/** What the page needs to know: never the API key. */
export interface KitchenSinkConfig {
  projectId: string;
  siteId: string;
  apiUrl?: string;
  cdnUrl?: string;
  uploaders: Record<UploaderKind, string>;
  lenses: typeof LENSES;
  testInputs: boolean;
  media: { video: boolean; speech: boolean };
  webhooks: boolean;
}

/** An asset as the pages show it: its moderation, content, tags and version links. */
export interface AssetSummary {
  id: string;
  name: string;
  type: Asset["type"];
  externalId: string | null;
  visibility: Asset["visibility"];
  status: Asset["classification"]["status"];
  failureReason: string | null;
  decision: string | null;
  decidedBy: string | null;
  flaggedCategories: string[];
  pendingReview: string | null;
  testInput: boolean;
  content: Asset["content"]["status"];
  tags: string[];
  autoTags: string[];
  altText: string | null;
  trashedAt: number | null;
  versionExternalId: string | null;
  previousAssetId: string | null;
  replacedByAssetId: string | null;
  history: { type: string; at: number }[];
  createdAt: number;
}

export const summarize = (asset: Asset): AssetSummary => {
  const moderation = asset.classification.moderation;
  return {
    id: asset.id,
    name: asset.name,
    type: asset.type,
    externalId: asset.externalId ?? null,
    visibility: asset.visibility,
    status: asset.classification.status,
    failureReason: asset.classification.failureReason ?? null,
    decision: moderation.decision ?? null,
    decidedBy: moderation.decidedBy ?? null,
    flaggedCategories: [...(moderation.flaggedCategories ?? [])],
    pendingReview: moderation.pendingReview?.reason ?? null,
    testInput: asset.classification.testInput ?? false,
    content: asset.content.status,
    tags: [...asset.tags],
    autoTags: [...asset.autoTags],
    altText: asset.altText,
    trashedAt: asset.trashedAt ?? null,
    versionExternalId: asset.versionExternalId ?? null,
    previousAssetId: asset.previousAssetId ?? null,
    replacedByAssetId: asset.replacedByAssetId ?? null,
    history: (moderation.history ?? []).map((entry) => ({ type: entry.type, at: entry.at })),
    createdAt: asset.createdAt,
  };
};

const json = (body: unknown, init: ResponseInit = {}) =>
  Response.json(body, { ...init, headers: { "cache-control": "no-store", ...init.headers } });

/** A CalmLens error, passed to the page with its code so it can show what went wrong. */
const errorResponse = (error: unknown) => {
  if (error instanceof CalmLensError) {
    return json(
      { code: error.code, message: error.message, details: error.details ?? null },
      { status: error.status && error.status >= 400 ? error.status : 502 },
    );
  }
  throw error;
};

const readerFrom = (request: Request): Reader | undefined => {
  const cookie = request.headers.get("cookie") ?? "";
  const id = cookie.match(new RegExp(`(?:^|;\\s*)${READER_COOKIE}=([^;]+)`))?.[1];
  return READERS.find((reader) => reader.id === id);
};
const readerCookie = (value: string, maxAge: number) =>
  `${READER_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

/** Clean text, and the harassment scenario CalmLens blocks under every built-in policy. */
const CLEAN_TEXT = "Lovely walk by the lake this morning. The ducks were out in force!";
const BLOCKED_SIGNAL: TestInputSignal = "harassment";

/** The built-in presets a policy can copy. */
type PresetId = NonNullable<Extract<CreatePolicyOptions, { presetId: unknown }>["presetId"]>;

/**
 * Finds the app's site, or creates it, with the app's origin, Comments (single sign-on, email
 * codes, reactions and commenter pictures) and an invisible human check.
 */
const ensureSite = async (client: CalmLensServerClient, origin: string): Promise<Site> => {
  for await (const site of client.sites.list()) {
    if (site.name !== SITE_NAME) continue;
    if (site.origins.includes(origin)) return site;
    return client.sites.update({
      siteId: site.id,
      origins: [...site.origins, origin],
      revision: site.revision,
    });
  }
  return client.sites.create({
    name: SITE_NAME,
    origins: [origin],
    humanCheck: "invisible",
    comments: {
      signIn: { sso: true, email: true },
      reactions: true,
      avatarUploads: true,
    },
  });
};

interface Setup {
  site: Site;
  uploaders: Record<UploaderKind, string>;
}

/** Ensures the site, its three uploaders and the app's lenses; safe to run on every start. */
const ensureSetup = async (client: CalmLensServerClient, origin: string): Promise<Setup> => {
  const site = await ensureSite(client, origin);
  const { uploaders } = await client.uploaders.ensure({
    uploaders: [
      {
        // Anyone on the site's origins may upload images, without a token, after the human check.
        key: UPLOADER_KEYS.anyone,
        siteId: site.id,
        name: "Kitchen sink: anyone",
        access: "anyone",
        allowedContentTypes: ["image/*"],
        maxSizeInBytes: 10 * 1024 * 1024,
        visibility: "public",
        revealDecision: true,
        processingOptions: { retainContent: true, features: { autoTagging: { enabled: true } } },
        dailyUploadLimit: 200,
      },
      {
        // Uploads need a token the server signs; images, video and audio, with new versions.
        key: UPLOADER_KEYS.token,
        siteId: site.id,
        name: "Kitchen sink: signed-in",
        access: "token",
        allowedContentTypes: ["image/*", "video/*", "audio/*"],
        maxSizeInBytes: 50 * 1024 * 1024,
        visibility: "public",
        revealDecision: true,
        allowOverwrite: true,
        processingOptions: { retainContent: true, features: { autoTagging: { enabled: true } } },
      },
      {
        // Profile pictures: public images, one token per upload, shown through the avatar lens.
        key: UPLOADER_KEYS.avatars,
        siteId: site.id,
        name: "Kitchen sink: avatars",
        access: "token",
        allowedContentTypes: ["image/*"],
        maxSizeInBytes: 5 * 1024 * 1024,
        visibility: "public",
        revealDecision: true,
        allowOverwrite: true,
        processingOptions: { retainContent: true },
      },
    ],
  });
  const ids = Object.fromEntries(
    (Object.keys(UPLOADER_KEYS) as UploaderKind[]).map((kind) => {
      const uploader = uploaders.find((item) => item.key === UPLOADER_KEYS[kind]);
      if (!uploader) throw new Error(`Uploader ${UPLOADER_KEYS[kind]} wasn't ensured.`);
      return [kind, uploader.id];
    }),
  ) as Record<UploaderKind, string>;
  await client.ensureLenses({
    lenses: [
      {
        identifier: LENSES.thumbnail,
        name: "Kitchen sink thumbnail",
        type: "image",
        transform: { fit: "cover", width: 320, height: 240, format: "auto", quality: "auto" },
      },
      {
        identifier: LENSES.avatar,
        name: "Kitchen sink avatar",
        type: "image",
        transform: { fit: "cover", width: 256, height: 256, gravity: "face", format: "auto" },
      },
      {
        identifier: LENSES.watermark,
        name: "Kitchen sink watermark",
        type: "image",
        transform: {
          width: 800,
          format: "auto",
          overlays: [
            {
              text: "Kitchen sink",
              font: "sans",
              bold: true,
              size: 36,
              color: "#ffffff",
              gravity: "bottom-right",
              x: 24,
              y: 24,
              opacity: 0.8,
            },
          ],
        },
      },
    ],
  });
  // Automatic tags and alt text are a project setting as well as an uploader feature.
  const { revision, settings } = await client.projectSettings.get();
  if (!settings.autoTaggingEnabled) {
    await client.projectSettings
      .patch({ revision, settings: { autoTaggingEnabled: true } })
      .catch((error: unknown) => console.warn("Couldn't turn on automatic tagging:", error));
  }
  return { site, uploaders: ids };
};

/** Returns the request handler for `/api/*`. */
export const createKitchenSinkApi = (options: KitchenSinkOptions) => {
  const { apiKey, projectId, testInputKey } = options;
  const client =
    apiKey && projectId
      ? new CalmLensServerClient({
          apiKey,
          projectId,
          ...(options.apiUrl ? { baseUrl: options.apiUrl } : {}),
          ...(options.cdnUrl ? { cdnBaseUrl: options.cdnUrl } : {}),
        })
      : undefined;
  const webhooks = createWebhookReceiver(options.webhookSecret);
  let setup: Promise<Setup> | undefined;
  const resolveSetup = (calmlens: CalmLensServerClient) => {
    setup ??= ensureSetup(calmlens, options.origin);
    // A failed setup is tried again on the next request.
    setup.catch(() => {
      setup = undefined;
    });
    return setup;
  };

  /** Test inputs need the project's test input key; without it the "blocked" samples can't run. */
  const requireTestKey = () => {
    if (!testInputKey) throw new MissingTestKey();
    return testInputKey;
  };

  /** The upload options for one sample of `kind`, clean or a blocked test input. */
  const moderationSample = async (
    kind: ModerationKind,
    blocked: boolean,
  ): Promise<SubmitAssetOptions> => {
    const tag = blocked ? "blocked" : "clean";
    const common = {
      tags: ["kitchen-sink", `sample-${kind}`],
      processingOptions: { retainContent: true },
    } satisfies Partial<SubmitAssetOptions>;
    switch (kind) {
      case "text": {
        const text = blocked
          ? await generateTestTextCode(BLOCKED_SIGNAL, requireTestKey())
          : CLEAN_TEXT;
        return { ...common, name: `Text (${tag})`, content: { plainText: text } };
      }
      case "image": {
        const png = blocked
          ? (await paintTestImage(BLOCKED_SIGNAL, requireTestKey())).png
          : await readSamplePhoto("lake");
        return {
          ...common,
          name: blocked ? "Test image (blocked)" : "Mountain lake",
          content: { uint8Array: png, type: blocked ? "image/png" : "image/webp" },
          visibility: "public",
        };
      }
      case "video": {
        if (!hasFfmpeg()) throw new MissingTool("ffmpeg");
        const still = blocked
          ? (await paintTestImage(BLOCKED_SIGNAL, requireTestKey())).png
          : undefined;
        return {
          ...common,
          name: `Video (${tag})`,
          content: { uint8Array: await buildVideo(still), type: "video/mp4" },
          visibility: "public",
        };
      }
      case "audio": {
        if (!hasSpeech()) throw new MissingTool("say and ffmpeg");
        const phrase = blocked
          ? await generateMediaTestCode(BLOCKED_SIGNAL, requireTestKey())
          : "Good morning. This is a short, friendly voice note from the kitchen sink example.";
        return {
          ...common,
          name: `Voice note (${tag})`,
          content: { uint8Array: await buildSpeech(phrase), type: "audio/mp4" },
          visibility: "public",
        };
      }
      case "document": {
        const lines = blocked
          ? [await generateTestTextCode(BLOCKED_SIGNAL, requireTestKey())]
          : ["Kitchen sink newsletter", "", CLEAN_TEXT];
        return {
          ...common,
          name: `Document (${tag}).pdf`,
          content: { uint8Array: buildPdf(lines), type: "application/pdf" },
        };
      }
      case "website":
        // A public page CalmLens fetches and moderates with its text, images and links.
        return { ...common, name: "example.com", url: "https://example.com/" };
    }
  };

  /** Sample photos uploaded once, by external ID, for the delivery, search and hash list pages. */
  const ensureSamplePhoto = async (calmlens: CalmLensServerClient, photo: SamplePhoto) => {
    const externalId = `kitchen-sink-photo-${photo}`;
    try {
      return await calmlens.assets.retrieveByExternalId({ externalId });
    } catch (error) {
      if (!(error instanceof CalmLensError && error.code === "asset/not-found")) throw error;
    }
    return calmlens.assets.create({
      name: SAMPLE_PHOTOS[photo].name,
      externalId,
      content: { uint8Array: await readSamplePhoto(photo), type: "image/webp" },
      visibility: "public",
      tags: ["kitchen-sink", "sample-photo"],
      processingOptions: { retainContent: true, features: { autoTagging: { enabled: true } } },
    });
  };

  const routes: [
    string,
    RegExp,
    (
      match: RegExpMatchArray,
      request: Request,
      calmlens: CalmLensServerClient,
    ) => Promise<Response>,
  ][] = [];
  const route = (
    method: string,
    pattern: string,
    handler: (
      match: RegExpMatchArray,
      request: Request,
      calmlens: CalmLensServerClient,
    ) => Promise<Response>,
  ) => {
    routes.push([method, new RegExp(`^${pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`), handler]);
  };
  const body = async <T>(request: Request) => (await request.json().catch(() => ({}))) as T;
  const param = (match: RegExpMatchArray, name: string) =>
    decodeURIComponent(match.groups?.[name] ?? "");

  // ---- Setup
  route("GET", "/api/config", async (_match, _request, calmlens) => {
    const { site, uploaders } = await resolveSetup(calmlens);
    const config: KitchenSinkConfig = {
      projectId: projectId as string,
      siteId: site.id,
      ...(options.apiUrl ? { apiUrl: options.apiUrl } : {}),
      ...(options.cdnUrl ? { cdnUrl: options.cdnUrl } : {}),
      uploaders,
      lenses: LENSES,
      testInputs: Boolean(testInputKey),
      media: { video: hasFfmpeg(), speech: hasSpeech() },
      webhooks: Boolean(options.webhookSecret),
    };
    return json(config);
  });

  // ---- Moderation: server uploads of every type, and waiting for their decisions
  route("POST", "/api/moderate", async (_match, request, calmlens) => {
    const { kind, blocked } = await body<{ kind: ModerationKind; blocked?: boolean }>(request);
    // Queued at once; the page waits for the decision with GET /api/assets/:id.
    const asset = await calmlens.assets.create(await moderationSample(kind, Boolean(blocked)));
    return json(summarize(asset));
  });
  route("GET", "/api/assets/:assetId", async (match, request, calmlens) => {
    const wait = new URL(request.url).searchParams.get("wait") === "1";
    const asset = await calmlens.assets.retrieve({
      assetId: param(match, "assetId"),
      ...(wait ? { waitFor: "decision" as const, waitTimeout: 20 } : {}),
    });
    return json(summarize(asset));
  });
  route("GET", "/api/assets", async (_match, request, calmlens) => {
    const query = new URL(request.url).searchParams;
    const page = await calmlens.assets.list({
      pageSize: 20,
      trashed: query.get("trashed") === "1",
      ...(query.get("filter") ? { filter: query.get("filter") as string } : {}),
    });
    return json({ items: page.items.map(summarize) });
  });

  // ---- Policies and presets
  route("GET", "/api/policies", async (_match, _request, calmlens) => {
    const [assigned, policies] = await Promise.all([
      calmlens.policies.retrieveAssigned(),
      calmlens.policies.list({ pageSize: 50 }),
    ]);
    const shape = (policy: (typeof policies.items)[number]) => ({
      id: policy.id,
      name: policy.name,
      preset: policy.preset
        ? { id: policy.preset.id, mode: policy.preset.mode, version: policy.preset.version }
        : null,
    });
    return json({ assigned: shape(assigned), policies: policies.items.map(shape) });
  });
  route("POST", "/api/policies/assign", async (_match, request, calmlens) => {
    const { policyId } = await body<{ policyId: string }>(request);
    await calmlens.policies.assign({ policyId });
    return json({ ok: true });
  });
  route("POST", "/api/policies/copy", async (_match, request, calmlens) => {
    // A copy of a built-in preset, which the organisation can then edit.
    const { presetId, name } = await body<{ presetId: PresetId; name: string }>(request);
    const policy = await calmlens.policies.create({ presetId, name: `Kitchen sink ${name}` });
    return json({ id: policy.id, name: policy.name });
  });

  // ---- Review queue: reports and reviewer decisions (appeals aren't released yet)
  route("POST", "/api/assets/:assetId/report", async (match, request, calmlens) => {
    const { note, reporterId } = await body<{ note?: string; reporterId?: string }>(request);
    const review = await calmlens.assets.requestReview({
      assetId: param(match, "assetId"),
      note: note || "Reported from the kitchen sink",
      reporterId: reporterId || "reader-ada",
    });
    return json(review);
  });
  route("POST", "/api/assets/:assetId/decide", async (match, request, calmlens) => {
    const { decision, note } = await body<{ decision: "allowed" | "blocked"; note?: string }>(
      request,
    );
    const asset = await calmlens.assets.decide({
      assetId: param(match, "assetId"),
      decision,
      note: note || `Decided ${decision} in the kitchen sink`,
    });
    return json(summarize(asset));
  });

  // ---- Events: the events feed, and webhook deliveries from `calmlens listen`
  route("GET", "/api/events", async (_match, request, calmlens) => {
    const cursor = new URL(request.url).searchParams.get("cursor");
    const page = await calmlens.events.list(
      cursor ? { cursor, pageSize: 50 } : { since: Date.now() - 60 * 60 * 1000, pageSize: 50 },
    );
    return json({
      nextCursor: page.nextCursor,
      items: page.items.map((event) => ({
        id: event.id,
        type: event.type,
        title: event.title,
        resource: event.resource,
        createdAt: event.createdAt,
      })),
    });
  });
  route("GET", "/api/webhooks", async () => json(webhooks.log));

  // ---- Uploaders: tokens for the signed-in uploader and the avatar uploader, and the site
  route("POST", "/api/upload-token", async (_match, request, calmlens) => {
    const { kind, externalId } = await body<{ kind: UploaderKind; externalId?: string }>(request);
    if (kind === "anyone") return json({ code: "upload-token/not-needed" }, { status: 400 });
    const { uploaders } = await resolveSetup(calmlens);
    // Signed locally with the API key: single-use and valid for ten minutes.
    const { token } = await calmlens.uploadTokens.sign({
      uploaderId: uploaders[kind],
      ...(externalId ? { externalId } : {}),
    });
    return json({ token });
  });
  // ---- Media picker: a read-only token for this site's picker, images only, for ten minutes.
  // A real CMS checks that the person is a signed-in editor first.
  route("POST", "/api/picker-token", async (_match, _request, calmlens) => {
    const { site } = await resolveSetup(calmlens);
    const { token } = await calmlens.sites.createPickerToken({
      siteId: site.id,
      expiresInSeconds: 600,
      accept: "image/*",
    });
    return json({ token });
  });
  route("GET", "/api/site", async (_match, _request, calmlens) => {
    const { site } = await resolveSetup(calmlens);
    const [current, uploaders, assets] = await Promise.all([
      calmlens.sites.retrieve({ siteId: site.id }),
      calmlens.sites.listUploaders({ siteId: site.id }),
      calmlens.sites.listAssets({ siteId: site.id, pageSize: 12 }),
    ]);
    return json({
      site: current,
      uploaders: uploaders.items.map((item) => ({
        id: item.id,
        key: item.key,
        name: item.name,
        access: item.access,
        visibility: item.visibility,
      })),
      assets: assets.items.map(summarize),
    });
  });
  route("POST", "/api/site", async (_match, request, calmlens) => {
    // Changes the site's human check or comment theme, sending the revision last read.
    const change = await body<{ humanCheck?: Site["humanCheck"]; theme?: Partial<Site["theme"]> }>(
      request,
    );
    const { site } = await resolveSetup(calmlens);
    const current = await calmlens.sites.retrieve({ siteId: site.id });
    const updated = await calmlens.sites.update({
      siteId: site.id,
      revision: current.revision,
      ...(change.humanCheck ? { humanCheck: change.humanCheck } : {}),
      ...(change.theme ? { theme: change.theme } : {}),
    });
    return json(updated);
  });

  // ---- Delivery: sample photos, signed transforms, overlays, lenses, stills and clips
  route("POST", "/api/samples/photo", async (_match, request, calmlens) => {
    const { photo } = await body<{ photo: SamplePhoto }>(request);
    return json(summarize(await ensureSamplePhoto(calmlens, photo)));
  });
  route("GET", "/api/delivery/:assetId", async (match, _request, calmlens) => {
    const assetId = param(match, "assetId");
    const asset = await calmlens.assets.retrieve({ assetId });
    const { cdn } = calmlens;
    const urls: Record<string, string> = {
      rendered: cdn.getAssetUrl({ assetId }),
      info: cdn.getAssetUrl({ assetId, resource: "info" }),
      placeholder: cdn.getAssetUrl({ assetId, resource: "placeholder" }),
      thumbnail: cdn.getAssetUrl({ assetId, lens: LENSES.thumbnail }),
      watermark: cdn.getAssetUrl({ assetId, lens: LENSES.watermark }),
    };
    if (asset.type === "image") {
      // Direct transforms beyond the standard widths need a signature from the server.
      urls.automatic = await cdn.signTransformUrl({
        assetId,
        transform: { width: 480, format: "auto", quality: "auto" },
      });
      urls.overlay = await cdn.signTransformUrl({
        assetId,
        transform: {
          width: 480,
          format: "auto",
          overlays: [
            {
              text: "© Kitchen sink",
              font: "serif",
              size: 22,
              color: "#ffffff",
              background: "#00000080",
              gravity: "top-left",
              x: 12,
              y: 12,
            },
          ],
        },
      });
      urls.blurred = await cdn.signTransformUrl({
        assetId,
        transform: { width: 480, blur: 18, format: "auto" },
      });
    }
    if (asset.type === "video") {
      // A still from one second in, and a two-second excerpt, both signed transforms.
      urls.still = await cdn.signTransformUrl({
        assetId,
        resource: "preview",
        transform: "time=1,width=480",
      });
      urls.clip = cdn.getAssetUrl({ assetId, resource: "clip" });
      urls.clipSigned = await cdn.signTransformUrl({
        assetId,
        resource: "clip",
        transform: "duration=2,time=1",
      });
    }
    // A private grant to the same asset, for up to fifteen minutes.
    const signed = await cdn.signAssetUrl({ assetId, expiresIn: 900 });
    urls.signed = signed.url;
    return json({ asset: summarize(asset), urls, signedExpiresAt: signed.expiresAt });
  });

  // ---- Versions by external ID, the trash and restoring
  route("POST", "/api/versions", async (_match, request, calmlens) => {
    const { externalId, photo } = await body<{ externalId: string; photo: SamplePhoto }>(request);
    // `overwrite` makes this a new version of whatever the external ID serves, once approved.
    const asset = await calmlens.assets.create({
      name: `Profile picture (${SAMPLE_PHOTOS[photo].name})`,
      externalId,
      overwrite: true,
      content: { uint8Array: await readSamplePhoto(photo), type: "image/webp" },
      visibility: "public",
      tags: ["kitchen-sink", "versions"],
    });
    return json(summarize(asset));
  });
  route("GET", "/api/versions/:assetId", async (match, _request, calmlens) => {
    const page = await calmlens.assets.listVersions({ assetId: param(match, "assetId") });
    return json({ items: page.items.map(summarize) });
  });
  route("GET", "/api/external/:externalId", async (match, _request, calmlens) =>
    json(
      summarize(
        await calmlens.assets.retrieveByExternalId({ externalId: param(match, "externalId") }),
      ),
    ),
  );
  route("DELETE", "/api/assets/:assetId", async (match, _request, calmlens) => {
    await calmlens.assets.delete({ assetId: param(match, "assetId") });
    return json({ ok: true });
  });
  route("POST", "/api/assets/:assetId/restore", async (match, _request, calmlens) =>
    json(summarize(await calmlens.assets.restore({ assetId: param(match, "assetId") }))),
  );
  route("DELETE", "/api/assets/:assetId/content", async (match, _request, calmlens) =>
    json(summarize(await calmlens.assets.removeContent({ assetId: param(match, "assetId") }))),
  );

  // ---- Automatic tags, alt text and search
  route("GET", "/api/search", async (_match, request, calmlens) => {
    const query = new URL(request.url).searchParams;
    const mode = (query.get("mode") ?? "keyword") as "keyword" | "semantic" | "hybrid";
    const result = await calmlens.assets.search({
      query: query.get("q") ?? "",
      mode,
      pageSize: 10,
    });
    return json({
      items: result.items.map((item) => ({
        score: item.score,
        matchedFields: item.matchedFields,
        asset: { id: item.asset.id, name: item.asset.name, type: item.asset.type },
      })),
    });
  });
  route("POST", "/api/assets/:assetId/alt-text", async (match, request, calmlens) => {
    const { altText, tags } = await body<{ altText?: string | null; tags?: string[] }>(request);
    const asset = await calmlens.assets.update({
      assetId: param(match, "assetId"),
      ...(altText !== undefined ? { altText } : {}),
      ...(tags ? { tags } : {}),
    });
    return json(summarize(asset));
  });

  // ---- Hash lists
  route("GET", "/api/hash-lists", async (_match, _request, calmlens) => {
    const lists = await calmlens.hashLists.list({ pageSize: 20 });
    const withEntries = await Promise.all(
      lists.items.map(async (list) => ({
        id: list.id,
        name: list.name,
        action: list.action,
        entries: (
          await calmlens.hashLists.listEntries({ hashListId: list.id, pageSize: 20 })
        ).items.map((entry) => ({ id: entry.id, hash: entry.hash, label: entry.label })),
      })),
    );
    return json({ items: withEntries });
  });
  route("POST", "/api/hash-lists/block-kitten", async (_match, _request, calmlens) => {
    // Adds the kitten photo's perceptual hash to a block list; later uploads of it are blocked.
    const kitten = await ensureSamplePhoto(calmlens, "kitten");
    let list = (await calmlens.hashLists.list({ pageSize: 100 })).items.find(
      (item) => item.name === "Kitchen sink: removed images",
    );
    list ??= await calmlens.hashLists.create({
      name: "Kitchen sink: removed images",
      action: "block",
      description: "Images removed in the kitchen sink example",
    });
    const entry = await calmlens.hashLists.addEntry({
      hashListId: list.id,
      assetId: kitten.id,
      label: "Kitten sample",
    });
    return json({ hashListId: list.id, entry });
  });
  route("POST", "/api/hash-lists/upload-kitten", async (_match, _request, calmlens) => {
    // The same photo again, without an external ID: a block list match blocks it.
    const asset = await calmlens.assets.create({
      name: "Kitten (again)",
      content: { uint8Array: await readSamplePhoto("kitten"), type: "image/webp" },
      tags: ["kitchen-sink", "hash-list"],
    });
    return json(summarize(asset));
  });
  route("DELETE", "/api/hash-list-entries/:entryId", async (match, _request, calmlens) => {
    await calmlens.hashLists.removeEntry({ entryId: param(match, "entryId") });
    return json({ ok: true });
  });

  // ---- Lenses
  route("GET", "/api/lenses", async (_match, _request, calmlens) => {
    const page = await calmlens.lenses.list({ pageSize: 50 });
    return json({
      items: page.items.map((lens) => ({
        id: lens.id,
        identifier: lens.identifier,
        name: lens.name,
        type: lens.type,
        active: lens.active,
        transform: lens.transform,
      })),
    });
  });

  // ---- Comments: reader sign-in, commenter tokens and the comments on the site
  route("GET", "/api/comment-test-code", async () =>
    // A comment CalmLens always refuses, for showing a refused comment without abuse.
    json({ text: await generateTestTextCode(BLOCKED_SIGNAL, requireTestKey()) }),
  );
  route("GET", "/api/session", async (_match, request) =>
    json({ reader: readerFrom(request) ?? null, readers: READERS }),
  );
  route("POST", "/api/sign-in", async (_match, request) => {
    // Pretend sign-in: pick a reader. A real app checks a password or its identity provider.
    const { readerId } = await body<{ readerId?: string }>(request);
    const reader = READERS.find((item) => item.id === readerId);
    if (!reader) return json({ code: "reader/not-found" }, { status: 404 });
    return json({ reader }, { headers: { "set-cookie": readerCookie(reader.id, 60 * 60 * 24) } });
  });
  route("POST", "/api/sign-out", async () =>
    json({ reader: null }, { headers: { "set-cookie": readerCookie("", 0) } }),
  );
  route("POST", "/api/commenter-token", async (_match, request, calmlens) => {
    // Signed out: no token, so the widget offers its email sign-in instead.
    const reader = readerFrom(request);
    if (!reader) return json({ token: null });
    const { site } = await resolveSetup(calmlens);
    const { token } = await calmlens.commenterTokens.sign({
      siteId: site.id,
      user: { id: reader.id, name: reader.name, email: reader.email },
    });
    return json({ token });
  });
  route("GET", "/api/comments", async (_match, _request, calmlens) => {
    const { site } = await resolveSetup(calmlens);
    const page = await calmlens.comments.list({ siteId: site.id, pageSize: 25 });
    return json({ items: page.items });
  });
  route("PATCH", "/api/comments/:commentId", async (match, request, calmlens) => {
    const change = await body<{ status?: "published" | "removed"; featured?: boolean }>(request);
    return json(
      await calmlens.comments.update({ commentId: param(match, "commentId"), ...change }),
    );
  });

  // ---- Authors: status, strikes, bans and signals
  route("GET", "/api/authors", async (_match, _request, calmlens) => {
    const { site } = await resolveSetup(calmlens);
    const page = await calmlens.sites.listAuthors({ siteId: site.id, pageSize: 25 });
    return json({ items: page.items });
  });
  route("PATCH", "/api/authors/:authorId", async (match, request, calmlens) => {
    const change = await body<{
      status: "active" | "watched" | "suspended" | "banned";
      statusUntil?: number | null;
      reason?: string;
    }>(request);
    return json(await calmlens.authors.update({ authorId: param(match, "authorId"), ...change }));
  });
  route("GET", "/api/authors/:authorId/signals", async (match, _request, calmlens) => {
    const signals: AuthorSignal[] = [
      ...(await calmlens.authors.listSignals({ authorId: param(match, "authorId") })).items,
    ];
    return json({ items: signals });
  });

  // ---- Readers: the authors who signed in to comment, with their pictures, export and deletion
  // (data subject requests)
  route("GET", "/api/readers", async (_match, _request, calmlens) => {
    const { site } = await resolveSetup(calmlens);
    const page = await calmlens.authors.list({ siteId: site.id, pageSize: 25 });
    return json({
      items: page.items.flatMap((author) =>
        author.profile
          ? [
              {
                id: author.authorId,
                name: author.profile.name,
                hasAvatar: author.profile.avatar !== null,
              },
            ]
          : [],
      ),
    });
  });
  route("GET", "/api/authors/:authorId/export", async (match, _request, calmlens) =>
    json(await calmlens.authors.export({ authorId: param(match, "authorId") })),
  );
  route("DELETE", "/api/authors/:authorId/avatar", async (match, _request, calmlens) => {
    await calmlens.authors.deleteAvatar({ authorId: param(match, "authorId") });
    return json({ ok: true });
  });
  route("DELETE", "/api/authors/:authorId", async (match, _request, calmlens) => {
    await calmlens.authors.delete({ authorId: param(match, "authorId") });
    return json({ ok: true });
  });

  return async (request: Request): Promise<Response | undefined> => {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return undefined;
    // Webhook deliveries are verified with their own secret, not the API key.
    if (request.method === "POST" && pathname === "/api/webhooks/calmlens") {
      return webhooks.receive(request);
    }
    if (!client) {
      return json(
        { code: "config/missing", message: "Set CALMLENS_API_KEY and CALMLENS_PROJECT_ID." },
        { status: 503 },
      );
    }
    for (const [method, pattern, handler] of routes) {
      const match = pathname.match(pattern);
      if (method !== request.method || !match) continue;
      try {
        return await handler(match, request, client);
      } catch (error) {
        if (error instanceof MissingTestKey) {
          return json(
            {
              code: "test-inputs/unavailable",
              message: "Set CALMLENS_TEST_INPUT_KEY for test inputs.",
            },
            { status: 409 },
          );
        }
        if (error instanceof MissingTool) {
          return json(
            {
              code: "samples/tool-missing",
              message: `This sample needs ${error.message} on the server.`,
            },
            { status: 409 },
          );
        }
        return errorResponse(error);
      }
    }
    return json({ code: "not-found" }, { status: 404 });
  };
};

class MissingTestKey extends Error {}
class MissingTool extends Error {}
