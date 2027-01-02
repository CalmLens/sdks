import {
  CLIENT_TOKEN_DEFAULT_TTL_SECONDS,
  CLIENT_TOKEN_MAX_TTL_SECONDS,
  type ClientTokenClaims,
  clientTokenKeyPrefix,
  parseClientTokenAccept,
  signClientToken,
} from "../contract/ClientToken.js";
import { invalidArgument } from "./CalmLensError";
import type {
  SignClientTokenOptions,
  SignClientTokenThreadOptions,
  SignClientTokenUploadOptions,
  SignedClientToken,
} from "./CalmLensTypes";
import { encodePathSegment } from "./CalmLensUtils";

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

const optionalText = (value: unknown, name: string): string | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw invalidArgument(`${name} must be a string`);
  return value;
};

const isEmailAddress = (value: string): boolean =>
  value.length <= 320 && /^[^\s@]+@[^\s@]+$/u.test(value);

const isText = (value: unknown, maxLength: number): value is string =>
  typeof value === "string" && value.trim() !== "" && value.length <= maxLength;

/** The claims of a page pass, checked as the API checks them. */
const signedThreadClaims = (
  thread: SignClientTokenThreadOptions,
): NonNullable<ClientTokenClaims["t"]> => {
  if (!isPlainObject(thread)) throw invalidArgument("thread must be an options object");
  const { key, namespace, origin } = thread;
  if (!isText(key, 256)) throw invalidArgument("thread.key must be 1 to 256 characters");
  if (namespace !== undefined && !isText(namespace, 64))
    throw invalidArgument("thread.namespace must be 1 to 64 characters");
  if (typeof origin !== "string" || !URL.canParse(origin) || new URL(origin).origin !== origin)
    throw invalidArgument(
      "thread.origin must be an origin such as https://example.com, with no path",
    );
  return { k: key, ...(namespace === undefined ? {} : { n: namespace }), o: origin };
};

/** The claims for what an upload token fixes for its asset, checked as the API checks them. */
const fixedUploadClaims = (upload: SignClientTokenUploadOptions) => {
  const { name, visibility, processingOptions, maxSizeInBytes, allowedContentTypes } = upload;
  const { metadata, tags, policyId } = upload;
  if (name !== undefined && !isText(name, 1024))
    throw invalidArgument("upload.name must be 1 to 1,024 characters");
  if (visibility !== undefined && visibility !== "public" && visibility !== "private")
    throw invalidArgument("upload.visibility must be public or private");
  if (processingOptions !== undefined && !isPlainObject(processingOptions))
    throw invalidArgument("upload.processingOptions must be an object");
  if (maxSizeInBytes !== undefined && !(Number.isSafeInteger(maxSizeInBytes) && maxSizeInBytes > 0))
    throw invalidArgument("upload.maxSizeInBytes must be a positive whole number");
  if (
    allowedContentTypes !== undefined &&
    !(Array.isArray(allowedContentTypes) && parseClientTokenAccept(allowedContentTypes.join(",")))
  ) {
    throw invalidArgument(
      "upload.allowedContentTypes must be 1 to 20 file types such as image, video/mp4 or .pdf",
    );
  }
  if (
    metadata !== undefined &&
    !(
      isPlainObject(metadata) &&
      Object.keys(metadata).length <= 100 &&
      new TextEncoder().encode(JSON.stringify(metadata)).length <= 8192
    )
  ) {
    throw invalidArgument("upload.metadata must have at most 100 fields and 8,192 bytes as JSON");
  }
  if (
    tags !== undefined &&
    !(Array.isArray(tags) && tags.length <= 100 && tags.every((tag) => isText(tag, 256)))
  ) {
    throw invalidArgument("upload.tags must be at most 100 tags of 1 to 256 characters");
  }
  if (policyId !== undefined && !isText(policyId, 64))
    throw invalidArgument("upload.policyId must be 1 to 64 characters");
  return {
    ...(name === undefined ? {} : { l: name }),
    ...(visibility === undefined ? {} : { v: visibility }),
    ...(processingOptions === undefined ? {} : { o: processingOptions }),
    ...(maxSizeInBytes === undefined ? {} : { s: maxSizeInBytes }),
    ...(allowedContentTypes === undefined ? {} : { c: allowedContentTypes.join(",") }),
    ...(metadata === undefined ? {} : { m: metadata }),
    ...(tags === undefined ? {} : { g: tags }),
    ...(policyId === undefined ? {} : { y: policyId }),
  };
};

/**
 * Signs a `clct_…` client token locally with `apiKey` (no network request). Shared by
 * `CalmLensServerClient.clientTokens.sign`, `MockCalmLensServerClient.clientTokens.sign`, and
 * `calmlens/testing`'s `signClientToken`.
 */
export const signClientTokenWithApiKey = async (
  apiKey: string,
  options: SignClientTokenOptions & { projectId: string },
  { now = Date.now(), nonce = crypto.randomUUID() }: { now?: number; nonce?: string } = {},
): Promise<SignedClientToken> => {
  if (!options || typeof options !== "object") throw invalidArgument("Options are required");
  const {
    projectId,
    read,
    upload,
    author,
    thread,
    expiresIn = CLIENT_TOKEN_DEFAULT_TTL_SECONDS,
  } = options;
  const { update, delete: canDelete, skipHumanCheck } = options;
  if (typeof projectId !== "string" || !projectId) throw invalidArgument("projectId is required");
  if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > CLIENT_TOKEN_MAX_TTL_SECONDS) {
    throw invalidArgument(
      `expiresIn must be a whole number of seconds, 1 to ${CLIENT_TOKEN_MAX_TTL_SECONDS}`,
    );
  }
  if (skipHumanCheck !== undefined && typeof skipHumanCheck !== "boolean") {
    throw invalidArgument("skipHumanCheck must be a boolean");
  }

  let readClaims: ClientTokenClaims["r"];
  if (read !== undefined && read !== false) {
    if (read === true) {
      readClaims = {};
    } else if (typeof read === "object" && read !== null && !Array.isArray(read)) {
      if (read.folderId !== undefined) encodePathSegment(read.folderId, "Folder ID");
      if (
        read.accept !== undefined &&
        (typeof read.accept !== "string" || !parseClientTokenAccept(read.accept))
      ) {
        throw invalidArgument(
          "read.accept must be comma-separated file types such as image, video/mp4 or .pdf",
        );
      }
      if (read.includeUnavailable !== undefined && typeof read.includeUnavailable !== "boolean") {
        throw invalidArgument("read.includeUnavailable must be a boolean");
      }
      readClaims = {
        ...(read.folderId !== undefined ? { f: read.folderId } : {}),
        ...(read.accept !== undefined ? { t: read.accept } : {}),
        ...(read.includeUnavailable ? { s: true } : {}),
      };
    } else {
      throw invalidArgument("read must be true or an options object");
    }
  }

  for (const [name, value] of Object.entries({ update, delete: canDelete })) {
    if (value !== undefined && typeof value !== "boolean") {
      throw invalidArgument(`${name} must be a boolean`);
    }
    if (value && !readClaims)
      throw invalidArgument(`${name} needs read, which sets the files it reaches`);
  }

  let uploadClaims: ClientTokenClaims["u"];
  if (upload !== undefined) {
    if (!upload || typeof upload !== "object" || Array.isArray(upload)) {
      throw invalidArgument("upload must be an options object");
    }
    encodePathSegment(upload.uploaderId, "Uploader ID");
    if (upload.singleUse !== undefined && typeof upload.singleUse !== "boolean") {
      throw invalidArgument("upload.singleUse must be a boolean");
    }
    if (
      upload.externalId !== undefined &&
      (typeof upload.externalId !== "string" || !upload.externalId)
    ) {
      throw invalidArgument("upload.externalId must be a non-empty string");
    }
    if (
      upload.parentId !== undefined &&
      (typeof upload.parentId !== "string" || !upload.parentId)
    ) {
      throw invalidArgument("upload.parentId must be a non-empty string");
    }
    uploadClaims = {
      u: upload.uploaderId,
      ...(upload.singleUse === false ? {} : { n: nonce }),
      ...(upload.externalId === undefined ? {} : { x: upload.externalId }),
      ...(upload.parentId === undefined ? {} : { p: upload.parentId }),
      ...fixedUploadClaims(upload),
    };
  }

  let authorClaims: ClientTokenClaims["a"];
  if (author !== undefined) {
    if (!author || typeof author !== "object" || Array.isArray(author)) {
      throw invalidArgument("author must be an options object");
    }
    if (typeof author.id !== "string" || !author.id || author.id.length > 256) {
      throw invalidArgument("author.id must be a string of 1 to 256 characters");
    }
    if (author.name !== undefined && typeof author.name !== "string") {
      throw invalidArgument("author.name must be a string");
    }
    const avatarUrl = optionalText(author.avatarUrl, "author.avatarUrl");
    const email = optionalText(author.email, "author.email");
    if (email !== undefined && !isEmailAddress(email)) {
      throw invalidArgument("author.email must be an email address");
    }
    let verified: boolean | string[] | undefined;
    if (author.verified !== undefined) {
      if (typeof author.verified === "boolean") {
        verified = author.verified;
      } else if (
        Array.isArray(author.verified) &&
        author.verified.length >= 1 &&
        author.verified.length <= 50 &&
        author.verified.every(
          (key) => typeof key === "string" && key.length >= 1 && key.length <= 256,
        )
      ) {
        verified = author.verified;
      } else {
        throw invalidArgument(
          "author.verified must be a boolean or an array of 1 to 50 non-empty thread keys",
        );
      }
    }
    if (author.ageConfirmed !== undefined && typeof author.ageConfirmed !== "boolean") {
      throw invalidArgument("author.ageConfirmed must be a boolean");
    }
    authorClaims = {
      u: author.id,
      ...(author.name === undefined ? {} : { n: author.name }),
      ...(avatarUrl === undefined ? {} : { a: avatarUrl }),
      ...(email === undefined ? {} : { m: email }),
      ...(verified === undefined ? {} : { v: verified }),
      ...(author.ageConfirmed ? { g: true } : {}),
    };
  }

  const threadClaims = thread === undefined ? undefined : signedThreadClaims(thread);

  if (!readClaims && !uploadClaims && !authorClaims && !threadClaims) {
    throw invalidArgument("Pass at least one capability: read, upload, author, or thread");
  }

  const expiresAt = now + expiresIn * 1000;
  const token = await signClientToken(
    {
      v: 1,
      p: projectId,
      k: clientTokenKeyPrefix(apiKey),
      e: expiresAt,
      ...(readClaims !== undefined ? { r: readClaims } : {}),
      ...(uploadClaims !== undefined ? { u: uploadClaims } : {}),
      ...(authorClaims !== undefined ? { a: authorClaims } : {}),
      ...(threadClaims !== undefined ? { t: threadClaims } : {}),
      ...(skipHumanCheck ? { h: true } : {}),
      ...(update ? { w: true } : {}),
      ...(canDelete ? { d: true } : {}),
    },
    apiKey,
  );
  return { token, expiresAt };
};
