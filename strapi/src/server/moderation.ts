import { createHash } from "node:crypto";
import type { Asset } from "calmlens";
import { CalmLensError, type CalmLensServerClient } from "calmlens/server";
import type { CalmLensPluginConfig } from "./config";
import { type Outcome, outcomeOf } from "./decisions";
import { type Attributes, extractText } from "./text";

/** The parts of a Strapi 5 document service this plugin calls. */
export interface DocumentService {
  findOne(params: {
    documentId: string;
    locale?: string;
    status?: "draft" | "published";
    populate?: unknown;
  }): Promise<Record<string, unknown> | null>;
  publish(params: { documentId: string; locale?: string }): Promise<unknown>;
  unpublish(params: { documentId: string; locale?: string }): Promise<unknown>;
  delete(params: { documentId: string; locale?: string }): Promise<unknown>;
}

export interface DocumentMiddlewareContext {
  uid: string;
  action: string;
  params: {
    documentId?: string;
    locale?: string;
    status?: "draft" | "published";
    data?: Record<string, unknown>;
    [key: string]: unknown;
  };
}

export type DocumentMiddleware = (
  context: DocumentMiddlewareContext,
  next: () => Promise<unknown>,
) => Promise<unknown>;

/** The parts of the Strapi instance this plugin uses. */
export interface StrapiLike {
  contentType(
    uid: string,
  ): { attributes: Attributes; options?: { draftAndPublish?: boolean } } | undefined;
  components: Record<string, { attributes: Attributes } | undefined>;
  documents: ((uid: string) => DocumentService) & { use(middleware: DocumentMiddleware): unknown };
  log: { info(message: string): void; warn(message: string): void; error(message: string): void };
}

/** Builds the error Strapi returns to the client, such as `@strapi/utils`' `ValidationError`. */
export type RejectError = (message: string, details: Record<string, unknown>) => Error;

/** Who the content is about, for the external ID that links a CalmLens asset back to it. */
export interface EntryRef {
  uid: string;
  documentId: string;
  /** The locale, or "" for a content type without internationalisation. */
  locale: string;
}

const PREFIX = "strapi";

/** A short, stable fingerprint of moderated text, so a decision only applies to the text it saw. */
export const contentHash = (text: string): string =>
  createHash("sha256").update(text).digest("hex").slice(0, 32);

/**
 * The asset's external ID: one per version of an entry's text, so an edit is moderated on its own
 * and a later decision about older text never touches newer text.
 */
export const externalIdFor = (entry: EntryRef, hash: string): string =>
  [PREFIX, entry.uid, entry.documentId, entry.locale, hash].join("/");

export const parseExternalId = (
  externalId: string | null | undefined,
): (EntryRef & { hash: string }) | null => {
  const parts = externalId?.split("/");
  if (parts?.length !== 5 || parts[0] !== PREFIX) return null;
  const [, uid, documentId, locale, hash] = parts as [string, string, string, string, string];
  if (!uid || !documentId || !hash) return null;
  return { uid, documentId, locale, hash };
};

/** A populate parameter that loads every component and dynamic zone, nested ones too. */
export const populateFor = (strapi: StrapiLike, attributes: Attributes, depth = 0): unknown => {
  if (depth > 5) return undefined;
  const populate: Record<string, unknown> = {};
  for (const [name, attribute] of Object.entries(attributes)) {
    if (attribute.type === "component" && attribute.component) {
      const nested = strapi.components[attribute.component];
      const inner = nested && populateFor(strapi, nested.attributes, depth + 1);
      populate[name] = inner ? { populate: inner } : true;
    } else if (attribute.type === "dynamiczone") {
      const on: Record<string, unknown> = {};
      for (const uid of attribute.components ?? []) {
        const nested = strapi.components[uid];
        const inner = nested && populateFor(strapi, nested.attributes, depth + 1);
        on[uid] = inner ? { populate: inner } : true;
      }
      populate[name] = { on };
    }
  }
  return Object.keys(populate).length ? populate : undefined;
};

const localeOf = (locale: string) => (locale ? locale : undefined);

export interface Verdict {
  outcome: Outcome;
  /** The asset that holds the decision, or null when there was no text or CalmLens failed. */
  asset: Asset | null;
}

/**
 * Moderates configured Strapi content types with CalmLens: text when it's published (or, for
 * types without Draft & Publish, saved), and later decisions that CalmLens webhooks report.
 */
export class Moderator {
  constructor(
    readonly strapi: StrapiLike,
    readonly client: CalmLensServerClient,
    readonly config: CalmLensPluginConfig,
    readonly reject: RejectError,
  ) {}

  isModerated(uid: string): boolean {
    return Object.hasOwn(this.config.contentTypes, uid);
  }

  #model(uid: string) {
    const model = this.strapi.contentType(uid);
    if (!model) throw new Error(`calmlens: unknown content type ${uid}`);
    return model;
  }

  hasDraftAndPublish(uid: string): boolean {
    return this.#model(uid).options?.draftAndPublish === true;
  }

  /** The text CalmLens reads from an entry's data. */
  textOf(uid: string, data: Record<string, unknown>): string {
    return extractText(this.#model(uid).attributes, data, {
      fields: this.config.contentTypes[uid]?.fields,
      components: (component) => this.strapi.components[component]?.attributes,
    });
  }

  /** Loads a version of an entry with its components and dynamic zones. */
  load(entry: EntryRef, status?: "draft" | "published") {
    return this.strapi.documents(entry.uid).findOne({
      documentId: entry.documentId,
      locale: localeOf(entry.locale),
      ...(status ? { status } : {}),
      populate: populateFor(this.strapi, this.#model(entry.uid).attributes),
    });
  }

  /**
   * CalmLens's decision on `text`. Text it has already decided for this entry (the same
   * text published again, or a reviewer's decision on it) is not sent again. Without an entry,
   * for one not yet created, the asset gets its external ID once `attach` names the entry.
   */
  async moderate(uid: string, text: string, entry: EntryRef | null): Promise<Verdict> {
    if (!text.trim()) return { outcome: "show", asset: null };
    const hash = contentHash(text);
    const externalId = entry ? externalIdFor(entry, hash) : undefined;
    try {
      let asset = externalId ? await this.#existing(externalId) : null;
      asset ??= await this.client.text.classify({
        text,
        name: entry ? `${uid} ${entry.documentId}` : uid,
        ...(externalId ? { externalId } : {}),
        metadata: [{ id: "strapi.contentType", value: uid }],
      });
      return { outcome: outcomeOf(asset, this.config), asset };
    } catch (error) {
      if (
        CalmLensError.isCalmLensError(error) &&
        error.code === "asset/duplicate-external-id" &&
        externalId
      ) {
        // Another request classified the same text at the same moment.
        const asset = await this.#existing(externalId);
        if (asset) return { outcome: outcomeOf(asset, this.config), asset };
      }
      this.strapi.log.error(`calmlens: couldn't moderate ${uid}: ${(error as Error).message}`);
      return { outcome: this.config.onError, asset: null };
    }
  }

  async #existing(externalId: string): Promise<Asset | null> {
    try {
      return await this.client.assets.retrieveByExternalId({ externalId });
    } catch (error) {
      if (CalmLensError.isCalmLensError(error) && error.code === "asset/not-found") return null;
      throw error;
    }
  }

  /** Gives an asset classified before its entry existed the entry's external ID. */
  async attach(verdict: Verdict, entry: EntryRef, text: string): Promise<void> {
    if (!verdict.asset) return;
    try {
      await this.client.assets.update({
        assetId: verdict.asset.id,
        externalId: externalIdFor(entry, contentHash(text)),
      });
    } catch (error) {
      // Only later decisions need it; the entry itself is already moderated.
      this.strapi.log.warn(
        `calmlens: couldn't link ${verdict.asset.id} to ${entry.uid} ${entry.documentId}: ${(error as Error).message}`,
      );
    }
  }

  /** The document service middleware that moderates content before Strapi saves or publishes it. */
  middleware(): DocumentMiddleware {
    return async (context, next) => {
      const { uid, action, params } = context;
      if (!this.isModerated(uid)) return next();
      if (this.hasDraftAndPublish(uid)) {
        if (action === "publish") return this.#publish(context, next);
        if ((action === "create" || action === "update") && params.status === "published")
          return this.#saveThenPublish(context, next);
        return next();
      }
      if (action === "create" || action === "update") return this.#save(context, next);
      return next();
    };
  }

  /** Publishing a draft: CalmLens must allow the draft's text, or the publish is refused. */
  async #publish(context: DocumentMiddlewareContext, next: () => Promise<unknown>) {
    const { uid, params } = context;
    if (!params.documentId) return next();
    const entry = { uid, documentId: params.documentId, locale: params.locale ?? "" };
    const draft = await this.load(entry, "draft");
    if (!draft) return next();
    const verdict = await this.moderate(uid, this.textOf(uid, draft), entry);
    if (verdict.outcome !== "show")
      throw this.reject(
        verdict.outcome === "pending"
          ? "CalmLens is still moderating this content. Publish it again shortly."
          : "CalmLens held this content, so it wasn't published.",
        { calmlens: { outcome: verdict.outcome, assetId: verdict.asset?.id ?? null } },
      );
    return next();
  }

  /**
   * Creating or updating straight to published, as the Content API does with `status=published`:
   * the entry is saved as a draft, then published only if CalmLens allows it. Held content stays a
   * draft for a reviewer, and the client gets the draft back.
   */
  async #saveThenPublish(context: DocumentMiddlewareContext, next: () => Promise<unknown>) {
    const { uid, params } = context;
    params.status = undefined;
    const saved = (await next()) as Record<string, unknown> | null;
    const documentId = saved?.documentId;
    if (typeof documentId !== "string") return saved;
    const locale = typeof saved?.locale === "string" ? saved.locale : (params.locale ?? "");
    // Publishing runs this middleware's publish check, which moderates the saved draft.
    try {
      await this.strapi.documents(uid).publish({ documentId, locale: localeOf(locale) });
    } catch (error) {
      if (!(error as { details?: { calmlens?: unknown } }).details?.calmlens) throw error;
      return saved;
    }
    return (
      (await this.strapi
        .documents(uid)
        .findOne({ documentId, locale: localeOf(locale), status: "published" })) ?? saved
    );
  }

  /** Saving a type without Draft & Publish: content CalmLens doesn't allow is refused. */
  async #save(context: DocumentMiddlewareContext, next: () => Promise<unknown>) {
    const { uid, action, params } = context;
    const data = params.data ?? {};
    let entry: EntryRef | null = null;
    let full = data;
    if (action === "update" && params.documentId) {
      entry = { uid, documentId: params.documentId, locale: params.locale ?? "" };
      const current = await this.load(entry);
      full = { ...(current ?? {}), ...data };
    }
    const text = this.textOf(uid, full);
    const verdict = await this.moderate(uid, text, entry);
    if (verdict.outcome !== "show")
      throw this.reject("CalmLens held this content, so it wasn't saved.", {
        calmlens: { outcome: verdict.outcome, assetId: verdict.asset?.id ?? null },
      });
    const saved = (await next()) as Record<string, unknown> | null;
    if (!entry && typeof saved?.documentId === "string") {
      const locale = typeof saved.locale === "string" ? saved.locale : (params.locale ?? "");
      await this.attach(verdict, { uid, documentId: saved.documentId, locale }, text);
    }
    return saved;
  }

  /**
   * Applies an asset's current decision to the entry it moderated, when the entry still has the
   * text CalmLens decided: a held entry is unpublished (or, without Draft & Publish and with
   * `deleteBlocked`, deleted), and one a reviewer later allows is published. Returns what it did.
   */
  async apply(asset: Asset): Promise<"published" | "unpublished" | "deleted" | "none"> {
    const ref = parseExternalId(asset.externalId);
    if (!ref || !this.isModerated(ref.uid) || !this.strapi.contentType(ref.uid)) return "none";
    const outcome = outcomeOf(asset, this.config);
    if (outcome === "pending") return "none";
    const documents = this.strapi.documents(ref.uid);
    const locale = localeOf(ref.locale);
    const matches = (data: Record<string, unknown> | null) =>
      !!data && contentHash(this.textOf(ref.uid, data)) === ref.hash;

    if (!this.hasDraftAndPublish(ref.uid)) {
      if (outcome === "show" || !this.config.deleteBlocked) {
        if (outcome === "hold")
          this.strapi.log.warn(
            `calmlens: ${ref.uid} ${ref.documentId} was blocked after it was saved; set deleteBlocked to remove such entries`,
          );
        return "none";
      }
      if (!matches(await this.load(ref))) return "none";
      await documents.delete({ documentId: ref.documentId, locale });
      return "deleted";
    }

    const published = await this.load(ref, "published");
    if (outcome === "hold") {
      if (!matches(published)) return "none";
      await documents.unpublish({ documentId: ref.documentId, locale });
      return "unpublished";
    }
    // Allowed now: publish the draft CalmLens held, unless that text is already published.
    if (matches(published) || !matches(await this.load(ref, "draft"))) return "none";
    await documents.publish({ documentId: ref.documentId, locale });
    return "published";
  }
}
