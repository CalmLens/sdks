import "./esm-EXxDXn3p.js";
import "./index.browser-CuPFTM1E.js";
import { t as lazySchema } from "./LazySchema-DaupBqqA.js";
import * as zod from "zod";
// packages/shared/src/AssetModerationDecision.ts
/**
* What moderation decided for an asset, which also decides how it is delivered: served to anyone
* with access (`allowed`), served the same way but marked for reduced reach (`limited`), only to
* requests that confirm the viewer's age with `ageConfirmed`, signed URLs and server keys included
* (`age-restricted`), not served (`blocked`), or not served with its stored content deleted
* (`purged`).
*/
const ASSET_MODERATION_DECISION_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum([
	"allowed",
	"limited",
	"age-restricted",
	"blocked",
	"purged"
]));
// packages/shared/src/Asset.ts
const ASSET_CLASSIFICATION_STATUS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum([
	"queued",
	"processing",
	"completed",
	"failed"
]));
/**
* The moderation decision in force, which also decides delivery: `pending` until classification
* decides, then a reviewer's decision when there is one, else the policy's.
*/
const ASSET_MODERATION_STATUS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(["pending", ...ASSET_MODERATION_DECISION_SCHEMA.options]));
/** Why an asset's processing failed. */
const ASSET_FAILURE_REASON_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum([
	"file-too-large",
	"duration-limit",
	"resolution-limit",
	"unsupported-format",
	"undecodable-content",
	"multiple-tracks",
	"type-mismatch",
	"free-upload-text-limit",
	"media-limit",
	"uploads-paused",
	"too-many-items",
	"website-unavailable",
	"bundle-expired",
	"processing-error"
]));
const ASSET_TYPE_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum([
	"image",
	"video",
	"audio",
	"plaintext-document",
	"multimedia-document",
	"website",
	"file",
	"bundle"
]));
/**
* How long a bundle stays open for sub-assets after it is created. One not completed by then expires:
* its sub-assets are deleted and it fails with `bundle-expired`.
*/
const BUNDLE_OPEN_MS = 36e5;
/** The most sub-assets one bundle takes. */
const MAX_BUNDLE_SUB_ASSETS = 20;
/** Spreadsheets: their sheets' text and embedded images are moderated, without page renders. */
const SPREADSHEET_MIME_TYPES = [
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	"application/vnd.ms-excel.sheet.macroenabled.12",
	"application/vnd.ms-excel",
	"application/vnd.oasis.opendocument.spreadsheet"
];
/** Presentations: their slides' text and a render of each slide are moderated. */
const PRESENTATION_MIME_TYPES = [
	"application/vnd.openxmlformats-officedocument.presentationml.presentation",
	"application/vnd.ms-powerpoint.presentation.macroenabled.12",
	"application/vnd.ms-powerpoint",
	"application/vnd.oasis.opendocument.presentation"
];
[...SPREADSHEET_MIME_TYPES, ...PRESENTATION_MIME_TYPES];
export { BUNDLE_OPEN_MS as a, ASSET_TYPE_SCHEMA as i, ASSET_FAILURE_REASON_SCHEMA as n, MAX_BUNDLE_SUB_ASSETS as o, ASSET_MODERATION_STATUS_SCHEMA as r, ASSET_MODERATION_DECISION_SCHEMA as s, ASSET_CLASSIFICATION_STATUS_SCHEMA as t };
