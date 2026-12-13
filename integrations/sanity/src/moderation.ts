import type { Asset } from "calmlens";
import { CalmLensError, type CalmLensServerClient } from "calmlens/server";
import { type ContentOptions, type DocumentPart, documentParts } from "./content.js";
import { type Outcome, outcomeOf } from "./decisions.js";
import { HOLD_TYPE, type HoldDocument, holdDocumentId } from "./hold.js";
import type { SanityApi, SanityDocument } from "./sanityApi.js";

export interface ModerationOptions extends ContentOptions {
  /** Whether age-restricted content is published. Default `hold`: Sanity has no age check. */
  ageRestricted: "show" | "hold";
  /** What happens when CalmLens can't be reached: `hold` (the default) or `show` unmoderated. */
  onError: "show" | "hold";
  /** Whether images are moderated too. Default true. */
  images: boolean;
}

export const defaultModerationOptions: ModerationOptions = {
  ageRestricted: "hold",
  onError: "hold",
  images: true,
};

export interface Logger {
  info(message: string): void;
  error(message: string): void;
}

const PREFIX = "sanity";
const DRAFT = "drafts.";

/** The external ID of one part of a document: `sanity/<dataset>/<document ID>/<fingerprint>`. */
export const externalIdFor = (dataset: string, documentId: string, part: DocumentPart) =>
  [PREFIX, dataset, documentId, part.fingerprint].join("/");

export const parseExternalId = (externalId: string | null | undefined) => {
  const parts = externalId?.split("/");
  if (parts?.length !== 4 || parts[0] !== PREFIX) return null;
  const [, dataset, documentId, fingerprint] = parts as [string, string, string, string];
  if (!dataset || !documentId || !fingerprint) return null;
  return { dataset, documentId, fingerprint };
};

export type ModerationResult = "held" | "released" | "none";

/** System fields Sanity sets itself, left out when a published document is copied to a draft. */
const withoutSystemFields = ({ _rev, _updatedAt, _createdAt, ...document }: SanityDocument) =>
  document as SanityDocument;

/**
 * Moderates published Sanity documents: their text and images. A document with anything CalmLens
 * doesn't allow (or hasn't decided yet) is unpublished, its content kept as a draft, and a hold
 * record is written for the Studio. Later decisions unpublish a document CalmLens blocks, or
 * publish a held draft again once CalmLens allows everything in it.
 */
export class SanityModerator {
  readonly options: ModerationOptions;

  constructor(
    readonly sanity: SanityApi,
    readonly client: CalmLensServerClient,
    options: Partial<ModerationOptions> = {},
    readonly log: Logger = { info: () => {}, error: (message) => console.error(message) },
  ) {
    this.options = { ...defaultModerationOptions, ...options };
  }

  async #existing(externalId: string): Promise<Asset | null> {
    try {
      return await this.client.assets.retrieveByExternalId({ externalId });
    } catch (error) {
      if (CalmLensError.isCalmLensError(error) && error.code === "asset/not-found") return null;
      throw error;
    }
  }

  async #imageUrls(parts: DocumentPart[]) {
    const ids = parts.filter((part) => part.kind === "image").map((part) => part.value);
    const assets = await this.sanity.getDocuments(ids);
    return new Map(
      [...assets].map(([id, asset]) => [id, typeof asset.url === "string" ? asset.url : null]),
    );
  }

  /** CalmLens's outcome for one part of a document, reusing a decision it already has for it. */
  async #moderatePart(
    document: SanityDocument,
    documentId: string,
    part: DocumentPart,
    imageUrls: Map<string, string | null>,
  ): Promise<Outcome> {
    const externalId = externalIdFor(this.sanity.dataset, documentId, part);
    const title = typeof document.title === "string" ? document.title : documentId;
    const name = `${document._type} ${title}`.slice(0, 200);
    const metadata = [{ id: "sanity.document", value: documentId }];
    try {
      const existing = await this.#existing(externalId);
      if (existing) return outcomeOf(existing, this.options);
      if (part.kind === "text")
        return outcomeOf(
          await this.client.text.classify({ text: part.value, name, externalId, metadata }),
          this.options,
        );
      const url = imageUrls.get(part.value);
      if (!url) throw new Error(`image asset ${part.value} not found`);
      return outcomeOf(
        await this.client.assets.classify({ url, name, externalId, metadata }),
        this.options,
      );
    } catch (error) {
      if (CalmLensError.isCalmLensError(error) && error.code === "asset/duplicate-external-id") {
        const asset = await this.#existing(externalId);
        if (asset) return outcomeOf(asset, this.options);
      }
      this.log.error(
        `calmlens-sanity: couldn't moderate ${documentId}: ${(error as Error).message}`,
      );
      return this.options.onError;
    }
  }

  #parts(document: SanityDocument) {
    return documentParts(document, this.options);
  }

  /** Whether CalmLens allows everything in the document. */
  async #allows(document: SanityDocument, documentId: string): Promise<boolean> {
    const parts = this.#parts(document);
    const imageUrls = await this.#imageUrls(parts);
    const outcomes = await Promise.all(
      parts.map((part) => this.#moderatePart(document, documentId, part, imageUrls)),
    );
    return outcomes.every((outcome) => outcome === "show");
  }

  async #documents(documentId: string) {
    const documents = await this.sanity.getDocuments([
      documentId,
      `${DRAFT}${documentId}`,
      holdDocumentId(documentId),
    ]);
    return {
      published: documents.get(documentId),
      draft: documents.get(`${DRAFT}${documentId}`),
      hold: documents.get(holdDocumentId(documentId)),
    };
  }

  /**
   * Unpublishes a document in one transaction: its content becomes the draft (an existing draft,
   * with newer edits, is kept), the published version is deleted, and the hold is recorded.
   */
  async #hold(published: SanityDocument) {
    const hold: HoldDocument = {
      _id: holdDocumentId(published._id),
      _type: HOLD_TYPE,
      documentId: published._id,
      heldAt: new Date().toISOString(),
    };
    await this.sanity.mutate([
      { createIfNotExists: { ...withoutSystemFields(published), _id: `${DRAFT}${published._id}` } },
      { delete: { id: published._id } },
      { createOrReplace: hold },
    ]);
    this.log.info(`calmlens-sanity: unpublished ${published._id}`);
  }

  /** Moderates a document that was just published or changed while published. */
  async moderateDocument(documentId: string): Promise<ModerationResult> {
    if (documentId.startsWith(DRAFT) || documentId.startsWith("versions.")) return "none";
    const { published, hold } = await this.#documents(documentId);
    if (!published) return "none";
    if (await this.#allows(published, documentId)) {
      // An editor published a held document again, changed so that CalmLens allows it.
      if (hold) await this.sanity.mutate([{ delete: { id: hold._id } }]);
      return "none";
    }
    await this.#hold(published);
    return "held";
  }

  /**
   * Applies an asset's current decision to the document it's about, while the document still has
   * the text or image CalmLens decided: a published document CalmLens now blocks is unpublished,
   * and a held draft is published again once CalmLens allows everything in it.
   */
  async apply(asset: Asset): Promise<ModerationResult> {
    const ref = parseExternalId(asset.externalId);
    if (!ref || ref.dataset !== this.sanity.dataset) return "none";
    const outcome = outcomeOf(asset, this.options);
    if (outcome === "pending") return "none";
    const { published, draft, hold } = await this.#documents(ref.documentId);
    const has = (document: SanityDocument | undefined): document is SanityDocument =>
      !!document && this.#parts(document).some((part) => part.fingerprint === ref.fingerprint);
    if (outcome === "hold" && has(published)) {
      await this.#hold(published);
      return "held";
    }
    if (
      outcome === "show" &&
      hold &&
      !published &&
      has(draft) &&
      (await this.#allows(draft, ref.documentId))
    ) {
      await this.sanity.actions([
        {
          actionType: "sanity.action.document.publish",
          publishedId: ref.documentId,
          versionId: draft._id,
          ...(draft._rev ? { ifVersionRevisionId: draft._rev } : {}),
        },
      ]);
      await this.sanity.mutate([{ delete: { id: hold._id } }]);
      this.log.info(`calmlens-sanity: published ${ref.documentId} again`);
      return "released";
    }
    return "none";
  }
}
