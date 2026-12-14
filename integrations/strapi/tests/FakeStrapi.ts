import {
  createMockApiKey,
  createWebhookHeaders,
  MockCalmLensServerClient,
  toWebhookEventPayload,
} from "calmlens/testing";
import type { CalmLensPluginConfig } from "../src/server/config";
import { defaultConfig } from "../src/server/config";
import type {
  DocumentMiddleware,
  DocumentMiddlewareContext,
  DocumentService,
  StrapiLike,
} from "../src/server/moderation";
import { Moderator } from "../src/server/moderation";
import type { Attributes } from "../src/server/text";
import { UNPARSED_BODY } from "../src/server/webhook";

type Doc = Record<string, unknown>;

/** Strapi's `ValidationError`, as `@strapi/utils` builds it. */
export class FakeValidationError extends Error {
  override name = "ValidationError";
  constructor(
    message: string,
    readonly details: Record<string, unknown>,
  ) {
    super(message);
  }
}

/**
 * An in-memory Strapi 5 document service: a draft and a published version per document and
 * locale for Draft & Publish types, one version otherwise, with document service middlewares
 * wrapping every call as Strapi wraps them.
 */
export class FakeStrapi implements StrapiLike {
  readonly middlewares: DocumentMiddleware[] = [];
  /** `<uid>/<documentId>/<locale>/<draft|published>` → data. */
  readonly rows = new Map<string, Doc>();
  readonly log = { info: () => {}, warn: () => {}, error: () => {} };
  #next = 1;

  constructor(
    readonly models: Record<
      string,
      { attributes: Attributes; options?: { draftAndPublish?: boolean } }
    >,
    readonly components: Record<string, { attributes: Attributes }> = {},
  ) {}

  contentType(uid: string) {
    return this.models[uid];
  }

  #key(uid: string, documentId: string, locale: string | undefined, status: string) {
    return [uid, documentId, locale ?? "", status].join("/");
  }

  #dp(uid: string) {
    return this.models[uid]?.options?.draftAndPublish === true;
  }

  row(uid: string, documentId: string, status: "draft" | "published", locale?: string) {
    return this.rows.get(this.#key(uid, documentId, locale, this.#dp(uid) ? status : "draft"));
  }

  #run(context: DocumentMiddlewareContext, last: () => Promise<unknown>): Promise<unknown> {
    const call = (index: number): Promise<unknown> =>
      index < this.middlewares.length
        ? this.middlewares[index]!(context, () => call(index + 1))
        : last();
    return call(0);
  }

  readonly documents = Object.assign(
    (
      uid: string,
    ): DocumentService & {
      create(params: { data: Doc; locale?: string; status?: "published" }): Promise<Doc>;
      update(params: {
        documentId: string;
        data: Doc;
        locale?: string;
        status?: "published";
      }): Promise<Doc>;
    } => {
      const dp = this.#dp(uid);
      const action = (
        name: string,
        params: DocumentMiddlewareContext["params"],
        last: () => Promise<unknown>,
      ) => this.#run({ uid, action: name, params }, last);
      const publishNow = (documentId: string, locale?: string) => {
        const draft = this.rows.get(this.#key(uid, documentId, locale, "draft"));
        if (!draft) throw new Error("no draft");
        const published = { ...draft, publishedAt: "now" };
        this.rows.set(this.#key(uid, documentId, locale, "published"), published);
        return published;
      };
      return {
        findOne: (params) =>
          action(
            "findOne",
            { ...params },
            async () =>
              this.row(uid, params.documentId, params.status ?? "draft", params.locale) ?? null,
          ) as Promise<Doc | null>,
        create: (input) => {
          const params = { ...input };
          return action("create", params, async () => {
            const documentId = `doc${this.#next++}`;
            const draft = {
              ...params.data,
              documentId,
              locale: params.locale ?? "",
              publishedAt: null,
            };
            this.rows.set(this.#key(uid, documentId, params.locale, "draft"), draft);
            return dp && params.status === "published"
              ? publishNow(documentId, params.locale)
              : draft;
          }) as Promise<Doc>;
        },
        update: (input) => {
          const params = { ...input };
          return action("update", params, async () => {
            const key = this.#key(uid, params.documentId, params.locale, "draft");
            const draft = { ...this.rows.get(key), ...params.data };
            this.rows.set(key, draft);
            return dp && params.status === "published"
              ? publishNow(params.documentId, params.locale)
              : draft;
          }) as Promise<Doc>;
        },
        publish: (params) =>
          action("publish", { ...params }, async () => {
            if (!dp) throw new Error("no Draft & Publish");
            return publishNow(params.documentId, params.locale);
          }),
        unpublish: (params) =>
          action("unpublish", { ...params }, async () => {
            if (!dp) throw new Error("no Draft & Publish");
            this.rows.delete(this.#key(uid, params.documentId, params.locale, "published"));
          }),
        delete: (params) =>
          action("delete", { ...params }, async () => {
            for (const status of ["draft", "published"])
              this.rows.delete(this.#key(uid, params.documentId, params.locale, status));
          }),
      };
    },
    {
      use: (middleware: DocumentMiddleware) => {
        this.middlewares.push(middleware);
      },
    },
  );
}

export const WEBHOOK_SECRET = "whsec_test";

/** A CalmLens mock: text with "forbidden" is blocked, with "mature" age-restricted, the rest allowed. */
export const createClient = () =>
  new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    mockOptions: {
      completeProcessing: true,
      moderate: ({ content }) => {
        const text = content.text ?? new TextDecoder().decode(content.bytes ?? new Uint8Array());
        if (text.includes("mature")) return "age-restricted";
        return text.includes("forbidden") ? "blocked" : "allowed";
      },
    },
  });

export const ARTICLE = "api::article.article";
export const COMMENT = "api::comment.comment";

export const setup = (config: Partial<CalmLensPluginConfig> = {}) => {
  const strapi = new FakeStrapi(
    {
      [ARTICLE]: {
        attributes: {
          title: { type: "string" },
          slug: { type: "uid" },
          body: { type: "blocks" },
          seo: { type: "component", component: "shared.seo" },
        },
        options: { draftAndPublish: true },
      },
      [COMMENT]: { attributes: { body: { type: "text" } } },
    },
    { "shared.seo": { attributes: { metaDescription: { type: "text" } } } },
  );
  const client = createClient();
  const moderator = new Moderator(
    strapi,
    client,
    {
      ...defaultConfig,
      apiKey: "unused",
      projectId: "project-1",
      webhookSecret: WEBHOOK_SECRET,
      contentTypes: { [ARTICLE]: {}, [COMMENT]: {} },
      ...config,
    },
    (message, details) => new FakeValidationError(message, details),
  );
  strapi.documents.use(moderator.middleware());
  return { strapi, client, moderator };
};

/** The latest event in the mock's feed as a signed webhook request, raw body included. */
export const latestEventRequest = async (
  client: MockCalmLensServerClient,
  secret = WEBHOOK_SECRET,
) => {
  let event: Awaited<ReturnType<typeof client.events.list>>["items"][number] | undefined;
  for await (const item of client.events.list({ since: 0 })) event = item;
  if (!event) throw new Error("no events");
  const raw = JSON.stringify(toWebhookEventPayload(event));
  const headers = await createWebhookHeaders({ secret, payload: raw, deliveryId: event.id });
  return { headers, body: { ...JSON.parse(raw), [UNPARSED_BODY]: raw }, event };
};

export const blocks = (text: string) => [{ type: "paragraph", children: [{ type: "text", text }] }];
