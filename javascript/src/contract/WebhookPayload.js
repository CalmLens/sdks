import { n as metaStore } from "./esm-EXxDXn3p.js";
import { i as docPropertyInfo, n as saneStringField, r as updatedAtField, t as createdAtField } from "./ZodUtils-CvOgVkQa.js";
import { t as lazySchema } from "./LazySchema-DaupBqqA.js";
import { i as ASSET_TYPE_SCHEMA, n as ASSET_FAILURE_REASON_SCHEMA, r as ASSET_MODERATION_STATUS_SCHEMA, s as ASSET_MODERATION_DECISION_SCHEMA, t as ASSET_CLASSIFICATION_STATUS_SCHEMA } from "./Asset-CjJTv2xK.js";
import { n as idField, o as primaryIdField, t as EXAMPLE_IDS } from "./Ids-BYMLe2_A.js";
import { t as msg } from "./Messages-CAx0COI8.js";
import { t as JURISDICTION_SCHEMA } from "./Jurisdiction-DkJIou_e.js";
import { t as CLASSIFICATION_CATEGORIES } from "./ModerationCategories-fyy3rwQt.js";
import { t as hmacSha256Hex } from "./CryptoUtils-BLCa-oZe.js";
import { t as ACCESS_ROLE_SCHEMA } from "./Permissions-DC3EHCqQ.js";
import * as zod from "zod";
// packages/shared/src/Actor.ts
/**
* Who did something: a `user` (a person in the portal, or an assistant's key acting for the person
* who approved it), an `api-key` of its own, `automated` moderation, or CalmLens itself (`system`).
*/
const ACTOR_TYPES = [
	"user",
	"api-key",
	"automated",
	"system"
];
const ACTOR_TYPE_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(ACTOR_TYPES));
const ACTOR_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	type: ACTOR_TYPE_SCHEMA,
	id: zod.string().nullable().describe("The user's or API key's ID. `null` for `automated` and `system`, and when the ID was not recorded.")
}).strict().meta(metaStore([docPropertyInfo({
	description: "Who did it: a `user` (or an assistant acting for one), an `api-key`, `automated` moderation or CalmLens itself (`system`).",
	namedType: "Actor"
})])));
// packages/shared/src/HashList.ts
/**
* What a match does: `flag` reports it on the asset and in an event without changing the
* decision, `block` also blocks close matches.
*/
const HASH_LIST_ACTION_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(["flag", "block"]));
// packages/shared/src/LinkSafety.ts
/**
* Link safety (preview, `ENABLE_LINK_SAFETY`): where the links in an asset lead. It is its own
* signal with its own policy section. It never changes a moderation category's score, because
* categories describe the supplied content, not the pages it links to.
*/
/**
* What a link's destination is: `safe` when every reputation check passed, `adult` or `gambling`
* from its domain's content categories, `phishing` or `malware` from a threat list or the domain's
* security risks, and `unresolved` when a short link or redirect chain could not be followed or a
* check failed. Every URL on a link's way counts, so the worst of them is the link's verdict.
*/
const LINK_SAFETY_VERDICTS = [
	"safe",
	"adult",
	"gambling",
	"phishing",
	"malware",
	"unresolved"
];
const LINK_SAFETY_VERDICT_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(LINK_SAFETY_VERDICTS));
/** Readable verdict names, shared by the portal, event messages and docs. */
const LINK_SAFETY_VERDICT_LABELS = {
	safe: msg("Safe"),
	adult: msg("Adult site"),
	gambling: msg("Gambling site"),
	phishing: msg("Phishing"),
	malware: msg("Malware"),
	unresolved: msg("Unresolved")
};
// packages/shared/src/ProcessingFeatures.ts
/** Why an image doesn't meet the rule its upload set. */
const UNMET_REQUIREMENT_REASONS = [
	"too-few",
	"too-many",
	"not-evaluated"
];
const UNMET_REQUIREMENT_REASON_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(UNMET_REQUIREMENT_REASONS));
// packages/shared/src/AssetHistory.ts
/**
* Why a reviewer restricted an asset when no category says it: grounds a site's own rules cover,
* such as a fake review. Kept only for a restricting decision.
*/
const DECISION_REASONS = [
	"fake",
	"off-topic",
	"duplicate",
	"misleading",
	"legal",
	"other"
];
const DECISION_REASON_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(DECISION_REASONS));
// packages/shared/src/ModerationContext.ts
const MODERATION_AUTHOR_ID_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.string().min(1).max(256).meta(metaStore([docPropertyInfo({
	description: `Your identifier for who wrote the content, up to 256 characters. CalmLens only compares it with the author IDs in \`context\`, to tell which posts share a speaker, so any stable opaque value works. See [Threaded moderation](/docs/guides/threaded-moderation).`,
	placeholder: "user-123"
})])));
// packages/shared/src/Author.ts
/**
* Authors: a project's record of each `authorId` it sees — from uploads, or from readers who sign
* in to participate in Discussions. CalmLens keeps when the author was first and last seen, their
* strikes (their uploads whose current decision blocks or purges them) and a status that changes
* how their new uploads are handled, never how they are decided: categories and policy actions
* still come from the content alone.
*
* - `active`: nothing changes.
* - `watched`: their new uploads are held for human review, like a sampled upload.
* - `suspended`: until `statusUntil`; the project's app should refuse their new content.
* - `banned`: until a member reinstates them; the project's app should refuse their new content.
*
* When a project uses hosted Discussions, an author who signs in also gets a `profile` (their
* display name, picture, email address if given, reply-email setting, and published post count).
* Authors that only your uploads name have `profile: null`.
*/
const AUTHOR_STATUSES = [
	"active",
	"watched",
	"suspended",
	"banned"
];
const AUTHOR_STATUS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(AUTHOR_STATUSES));
/**
* Bot and spam signals: patterns in how an author posts, read from their uploads after each is
* decided. A signal never changes an upload's decision; it only changes how the author is handled,
* by giving them a strike (which the author rule counts) or watching them, so their next uploads are
* held for review.
*
* - `velocity`: the author, or the visitor address their comments come from, posted more uploads in
*   the window than a person plausibly could.
* - `repetition`: the same or near-identical text or image again and again, from the author or, with
*   `acrossAuthors`, from any authors in the project.
*/
const AUTHOR_SIGNAL_KINDS = ["velocity", "repetition"];
const AUTHOR_SIGNAL_KIND_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(AUTHOR_SIGNAL_KINDS));
/** What a recorded signal did: `none` when the author was already watched, suspended or banned. */
const AUTHOR_SIGNAL_OUTCOMES = [
	"strike",
	"watch",
	"none"
];
// packages/shared/src/HumanReview.ts
/**
* Automated outcomes that can be sampled. Purged content is deleted as soon as it is decided, for
* safety and legal reasons, so there is never anything left to review.
*/
const HUMAN_REVIEW_SAMPLED_OUTCOME_SCHEMA = /* @__PURE__ */ lazySchema(() => ASSET_MODERATION_DECISION_SCHEMA.exclude(["purged"]));
/**
* Why an asset joined the queue: drawn by the random sample, routed because its decision was
* uncertain, or reported by the project's app (`POST /assets/:assetId/review-requests`). An asset
* drawn by the sample is `sampled` even when it is also uncertain, so the random sample stays
* representative.
*/
const HUMAN_REVIEW_REASON_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum([
	"sampled",
	"uncertain",
	"reported",
	"held",
	"policy"
]));
const HUMAN_REVIEW_UNCERTAIN_CATEGORIES_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.array(zod.enum(CLASSIFICATION_CATEGORIES)));
// packages/shared/src/ApiKey.ts
/**
* The roles a key holds. Keys take their access by what they're for (`API_KEY_PRESETS`), never
* Editor, which decides reviews; a key that needs exactly that holds custom grants.
*/
const API_KEY_ROLE_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum([
	"admin",
	"configurator",
	"viewer",
	"custom"
]));
// packages/shared/src/Connection.ts
/**
* The platforms CalmLens hosts an integration for (docs/hosted-bots.md). Each slug is also the
* integration's (`sdks/integrations/<slug>`, `/docs/integrations/<slug>`, `<SLUG>_INTEGRATION_READY`).
*/
const CONNECTION_PLATFORMS = [
	"discord",
	"slack",
	"twitch",
	"youtube-live",
	"kick",
	"telegram",
	"sanity",
	"contentful",
	"ghost",
	"sendbird",
	"cloudinary"
];
const CONNECTION_PLATFORM_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(CONNECTION_PLATFORMS));
/** Why a connection needs attention. */
const CONNECTION_STATUS_REASONS = [
	"bot-removed",
	"missing-permissions",
	"token-revoked",
	"api-key-revoked"
];
const CONNECTION_STATUS_REASON_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(CONNECTION_STATUS_REASONS));
zod.enum(["hold", "show"]).default("hold");
zod.string().trim().min(1).max(500).refine((value) => {
	try {
		const parsed = new URL(value);
		return parsed.protocol === "https:" || parsed.protocol === "http:";
	} catch {
		return false;
	}
}, "Must be an http or https URL");
// packages/shared/src/ConnectorType.ts
/** Where a connector delivers events. Kept apart from `Connector.ts`, which the event catalog can't import. */
const CONNECTOR_TYPE_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum([
	"in-app",
	"webhook",
	"slack",
	"discord",
	"email"
]));
// packages/shared/src/ProjectAccess.ts
const PROJECT_MEMBER_ROLE_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum([...ACCESS_ROLE_SCHEMA.options, "reviewer"]));
// packages/shared/src/EventCatalog.ts
const EVENT_SEVERITY_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(["low", "high"]));
msg("Assets"), msg("Moderation"), msg("Usage"), msg("Team"), msg("API keys"), msg("Alerts and webhooks"), msg("Integrations");
const ASSET_TYPE_LABELS = {
	image: msg("Image"),
	video: msg("Video"),
	audio: msg("Audio"),
	"plaintext-document": msg("Plaintext document"),
	"multimedia-document": msg("Multimedia document"),
	website: msg("Website"),
	file: msg("File"),
	bundle: msg("Bundle")
};
const MODERATION_STATUS_LABELS = {
	pending: msg("Pending"),
	allowed: msg("Allowed"),
	limited: msg("Limited"),
	"age-restricted": msg("Age restricted"),
	blocked: msg("Blocked"),
	purged: msg("Purged")
};
const PROCESSING_STATUS_LABELS = {
	queued: msg("Queued"),
	processing: msg("Processing"),
	completed: msg("Completed"),
	failed: msg("Failed")
};
/** Readable names for why an asset's processing failed, shared with the portal. */
const ASSET_FAILURE_REASON_LABELS = {
	"file-too-large": msg("File too large"),
	"duration-limit": msg("Too long"),
	"resolution-limit": msg("Resolution too high"),
	"unsupported-format": msg("Unsupported format"),
	"undecodable-content": msg("Can't be decoded"),
	"multiple-tracks": msg("Multiple tracks"),
	"type-mismatch": msg("Doesn't match asset type"),
	"free-upload-text-limit": msg("Free upload text limit"),
	"media-limit": msg("Daily media limit"),
	"uploads-paused": msg("Uploads paused"),
	"too-many-items": msg("Too many parts"),
	"website-unavailable": msg("Website unavailable"),
	"bundle-expired": msg("Bundle expired"),
	"processing-error": msg("Processing error")
};
const CATEGORY_LABELS = {
	sexual: msg("Sexual"),
	violence: msg("Violence"),
	"self-harm": msg("Self harm"),
	harassment: msg("Harassment"),
	hate: msg("Hate"),
	"personal-information": msg("Personal information"),
	profanity: msg("Profanity"),
	spam: msg("Spam"),
	"ai-safety": msg("AI Safety"),
	"criminal-activity": msg("Criminal activity")
};
/** Project roles as the portal names them. */
const PROJECT_ROLE_LABELS = {
	admin: msg("Administrator"),
	configurator: msg("Configurator"),
	editor: msg("Editor"),
	viewer: msg("Viewer"),
	custom: msg("Custom"),
	reviewer: msg("Reviewer")
};
/** A fact's definition. Its schema is built on first use (`lazySchema`), as the catalog's are. */
const field = (schema, info) => ({
	...info,
	schema: /* @__PURE__ */ lazySchema(() => schema().meta(metaStore([docPropertyInfo({ description: info.description })])))
});
const dataSchemaFromFields = (fields, description) => zod.object(Object.fromEntries(Object.entries(fields).map(([key, definition]) => [key, definition.schema]))).meta(metaStore([docPropertyInfo({ description })]));
const assetNameField = field(() => zod.string().nullish(), {
	label: msg("Asset"),
	description: "The asset's name when the event was created.",
	display: "text"
});
const assetTypeField = field(() => ASSET_TYPE_SCHEMA.nullish(), {
	label: msg("Asset type"),
	description: "The asset's type, such as `image` or `video`.",
	display: "enum",
	valueLabels: ASSET_TYPE_LABELS
});
/** Set on assets CalmLens extracts from an upload, such as the text and images of a document. */
const parentAssetField = field(() => zod.string().optional(), {
	label: msg("Parent asset"),
	description: "ID of the uploaded asset this one was extracted from, such as the text or an image of a document, as in the asset's `parentId`. Absent for uploaded assets.",
	display: "code"
});
/** Set on `asset.replaced`: the newer upload that took over the asset's external ID. */
const replacedByAssetField = field(() => idField("asset"), {
	label: msg("Replaced by"),
	description: "ID of the newer version that took over the asset's external ID, as in the asset's `replacedByAssetId`.",
	display: "code"
});
const reviewerNameField = field(() => zod.string().nullish(), {
	label: msg("Reviewer"),
	description: "Display name of the member who made the decision, or the API key's name, when known. `null` for a member without a name.",
	display: "text",
	names: "actor"
});
/** The categories a reviewer said the asset breaks (`categories` in `decide-asset`). */
const reviewerCategoriesField = field(() => zod.array(zod.enum(CLASSIFICATION_CATEGORIES)).optional(), {
	label: msg("Reviewer's categories"),
	description: "The categories the reviewer said the asset breaks, when they picked any. Absent for automated decisions.",
	display: "list",
	valueLabels: CATEGORY_LABELS
});
/** The reasons a reviewer can give, as people read them. */
const DECISION_REASON_LABELS = {
	fake: msg("Fake"),
	"off-topic": msg("Off-topic"),
	duplicate: msg("Duplicate content"),
	misleading: msg("Misleading"),
	legal: msg("Legal request"),
	other: msg("Other")
};
/** Why a reviewer restricted the asset (`reason` in `decide-asset`). */
const decisionReasonField = field(() => DECISION_REASON_SCHEMA.optional(), {
	label: msg("Reason"),
	description: "Why the reviewer restricted the asset, such as `fake` or `off-topic`, when they gave a reason. Absent otherwise.",
	display: "enum",
	valueLabels: DECISION_REASON_LABELS
});
const flaggedCategoriesSchema = /* @__PURE__ */ lazySchema(() => zod.array(zod.enum(CLASSIFICATION_CATEGORIES)));
/** Set on the events of an asset batch operation (`POST /assets/batch`). */
const batchIdField = field(() => idField("batch").optional(), {
	label: msg("Batch ID"),
	description: "ID of the batch operation that caused the event, as `batchId` in the batch response. Absent when the asset was changed on its own.",
	display: "code",
	hidden: true
});
const eventFactKey = (key) => key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const defineEventType = (definition) => ({
	...definition,
	factInfo: Object.entries(definition.fields).map(([key, info]) => ({
		key: eventFactKey(key),
		...info
	})),
	values: /* @__PURE__ */ lazySchema(() => dataSchemaFromFields(definition.fields, `Data for \`${definition.id}\` events.`))
});
const ASSET_UPLOADED = defineEventType({
	id: "asset.uploaded",
	name: msg("Asset uploaded"),
	description: msg("A new asset was uploaded to the project."),
	category: "assets",
	severity: "low",
	notify: false,
	permission: "assets:read",
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		fileFormat: field(() => zod.string().nullish(), {
			label: msg("File format"),
			description: "The uploaded file's format, such as `jpg`.",
			display: "code"
		})
	},
	example: {
		assetName: "beach.jpg",
		assetType: "image",
		fileFormat: "jpg"
	}
});
const FLAGGED_CATEGORIES_INFO = {
	label: msg("Categories"),
	description: "The parent policy categories whose findings decided the status, or none when nothing was acted on. Inspect the asset's classification results for qualifier detail.",
	display: "list",
	valueLabels: CATEGORY_LABELS
};
const ASSET_CLASSIFIED = defineEventType({
	id: "asset.classified",
	name: msg("Asset classified"),
	description: msg("Classification finished for the asset, including the moderation decision it produced."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "assets:read",
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		parentAsset: parentAssetField,
		flaggedCategories: field(() => flaggedCategoriesSchema, FLAGGED_CATEGORIES_INFO),
		moderationStatus: field(() => ASSET_MODERATION_STATUS_SCHEMA, {
			label: msg("Moderation status"),
			description: "The asset's status once classification finished: `allowed`, `limited`, `age-restricted`, `blocked` or `purged`. Usually the status the policy decided; when a reviewer decided the asset while it was being processed, their decision stands and this is their status.",
			display: "enum",
			valueLabels: MODERATION_STATUS_LABELS
		}),
		automatedStatus: field(() => ASSET_MODERATION_DECISION_SCHEMA.optional(), {
			label: msg("Automated status"),
			description: "Present only when a reviewer decided the asset while it was being processed: the status the policy decided, which was not applied. The report and scores are still stored with the asset.",
			display: "enum",
			valueLabels: MODERATION_STATUS_LABELS
		})
	},
	example: {
		assetName: "beach.jpg",
		assetType: "image",
		flaggedCategories: ["sexual"],
		moderationStatus: "age-restricted"
	}
});
const ASSET_REGION_RESTRICTED = defineEventType({
	id: "asset.region-restricted",
	name: msg("Asset region restricted"),
	description: msg("An asset has a stricter delivery decision in a jurisdiction served by the project."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "assets:read",
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		parentAsset: parentAssetField,
		region: field(() => JURISDICTION_SCHEMA.exclude(["global"]), {
			label: msg("Region"),
			description: "Jurisdiction whose mandatory rule raises the delivery action.",
			display: "code"
		}),
		rule: field(() => zod.string(), {
			label: msg("Rule"),
			description: "Stable mandatory rule key.",
			display: "code"
		}),
		status: field(() => ASSET_MODERATION_DECISION_SCHEMA.exclude(["allowed"]), {
			label: msg("Status"),
			description: "The asset's status for viewers in the region: `limited`, `age-restricted`, `blocked` or `purged`.",
			display: "enum",
			valueLabels: MODERATION_STATUS_LABELS
		})
	},
	example: {
		assetName: "photo.jpg",
		assetType: "image",
		region: "GB",
		rule: "gb-adult-content",
		status: "age-restricted"
	}
});
/** What an event that reports a moderation decision says about it and who made it. */
const MODERATION_OUTCOME_FIELDS = {
	assetName: assetNameField,
	assetType: assetTypeField,
	parentAsset: parentAssetField,
	flaggedCategories: field(() => flaggedCategoriesSchema.optional(), FLAGGED_CATEGORIES_INFO),
	reviewerName: reviewerNameField,
	reviewerCategories: reviewerCategoriesField,
	reason: decisionReasonField,
	note: field(() => zod.string().nullish(), {
		label: msg("Note"),
		description: "The reviewer's note, or `null`.",
		display: "text"
	}),
	childAsset: field(() => zod.string().optional(), {
		label: msg("Child asset"),
		description: "Present when a reviewer's decision on one of this asset's child assets changed this asset's status: the ID of that child. The event's `actor` is that reviewer.",
		display: "code"
	}),
	childStatus: field(() => ASSET_MODERATION_DECISION_SCHEMA.optional(), {
		label: msg("Child status"),
		description: "Present with `child-asset`: the status the reviewer gave that child, such as `blocked`.",
		display: "enum",
		valueLabels: MODERATION_STATUS_LABELS
	})
};
/**
* One event per moderation status, emitted whenever automated moderation or a reviewer sets it. The
* event's `actor` says who decided: `automated` moderation, a `user` (a reviewer in the portal, or
* an assistant acting for one) or an `api-key` through the API.
*/
const defineModerationOutcome = (outcome) => defineEventType({
	...outcome,
	category: "moderation",
	permission: "assets:read",
	fields: MODERATION_OUTCOME_FIELDS,
	example: {
		assetName: "beach.jpg",
		assetType: "image",
		flaggedCategories: outcome.id === "asset.allowed" ? [] : ["sexual"]
	}
});
const ASSET_ALLOWED = defineModerationOutcome({
	id: "asset.allowed",
	name: msg("Asset allowed"),
	description: msg("The asset was allowed and is delivered normally."),
	severity: "low",
	notify: false
});
const ASSET_LIMITED = defineModerationOutcome({
	id: "asset.limited",
	name: msg("Asset limited"),
	description: msg("The asset was limited: it is delivered normally, but marked so your app can reduce its reach, such as keeping it out of recommendations, trending and notifications, ranking it lower or collapsing it."),
	severity: "low",
	notify: false
});
const ASSET_AGE_RESTRICTED = defineModerationOutcome({
	id: "asset.age-restricted",
	name: msg("Asset age-restricted"),
	description: msg("The asset was age-restricted: it is not served from its plain URL, only with `viewerClaims.ageConfirmed: true` and any required private-asset access, so your app decides who sees it."),
	severity: "high",
	notify: true
});
const ASSET_BLOCKED = defineModerationOutcome({
	id: "asset.blocked",
	name: msg("Asset blocked"),
	description: msg("The asset was blocked and is no longer delivered. Its content is kept."),
	severity: "high",
	notify: true
});
const ASSET_PURGED = defineModerationOutcome({
	id: "asset.purged",
	name: msg("Asset purged"),
	description: msg("The asset was purged: it is no longer delivered and its stored content was deleted."),
	severity: "high",
	notify: true
});
const ASSET_REQUIREMENT_NOT_MET = defineEventType({
	id: "asset.requirement-not-met",
	name: msg("Asset requirement not met"),
	description: msg("The image doesn't meet the rule its upload set, such as showing exactly one face, so it isn't delivered. Sent in place of the allowed, limited or age-restricted event."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "assets:read",
	enabled: true,
	fields: {
		...MODERATION_OUTCOME_FIELDS,
		feature: field(() => zod.enum(["face-detection"]), {
			label: msg("Feature"),
			description: "The processing feature whose rule the image doesn't meet: `face-detection`.",
			display: "enum",
			valueLabels: { "face-detection": msg("Face detection") }
		}),
		unmetReason: field(() => UNMET_REQUIREMENT_REASON_SCHEMA, {
			label: msg("Reason"),
			description: "Why, as in the result's `unmetReason`: `too-few` or `too-many` faces, or `not-evaluated` when detection couldn't run.",
			display: "enum",
			valueLabels: {
				"too-few": msg("Too few"),
				"too-many": msg("Too many"),
				"not-evaluated": msg("Couldn't be checked")
			}
		}),
		moderationStatus: field(() => ASSET_MODERATION_DECISION_SCHEMA, {
			label: msg("Moderation status"),
			description: "The asset's moderation decision, which the rule doesn't change: `allowed`, `limited` or `age-restricted`.",
			display: "enum",
			valueLabels: MODERATION_STATUS_LABELS
		})
	},
	example: {
		assetName: "team.jpg",
		assetType: "image",
		flaggedCategories: [],
		feature: "face-detection",
		unmetReason: "too-many",
		moderationStatus: "allowed"
	}
});
const ASSET_FAILED = defineEventType({
	id: "asset.failed",
	name: msg("Asset failed"),
	description: msg("The asset could not be processed and its processing status is `failed`."),
	category: "assets",
	severity: "high",
	notify: true,
	permission: "assets:read",
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		parentAsset: parentAssetField,
		previousStatus: field(() => ASSET_CLASSIFICATION_STATUS_SCHEMA.nullish(), {
			label: msg("Previous status"),
			description: "The asset's processing status before it failed, such as `processing`.",
			display: "enum",
			valueLabels: PROCESSING_STATUS_LABELS
		}),
		failureReason: field(() => ASSET_FAILURE_REASON_SCHEMA, {
			label: msg("Reason"),
			description: "Why processing failed, as in the asset's `classification.failureReason`, such as `duration-limit`.",
			display: "enum",
			valueLabels: ASSET_FAILURE_REASON_LABELS
		})
	},
	example: {
		assetName: "clip.mp4",
		assetType: "video",
		previousStatus: "processing",
		failureReason: "duration-limit"
	}
});
const ASSET_MEDIA_READY = defineEventType({
	id: "asset.media-ready",
	name: msg("Media ready"),
	description: msg("An audio or video asset's browser-safe file and preview are ready."),
	category: "assets",
	severity: "low",
	notify: false,
	permission: "assets:read",
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField
	},
	example: {
		assetName: "clip.mp4",
		assetType: "video"
	}
});
const ASSET_TAGGED = defineEventType({
	id: "asset.tagged",
	name: msg("Tags and alt text ready"),
	description: msg("Automatic tagging described the asset: its `autoTags` and, when it had none, its `altText` are set."),
	category: "assets",
	severity: "low",
	notify: false,
	permission: "assets:read",
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField
	},
	example: {
		assetName: "beach.jpg",
		assetType: "image"
	}
});
const ASSET_PROGRESS_UPDATED = defineEventType({
	id: "asset.progress-updated",
	name: msg("Processing progress"),
	description: msg("Long audio or video analysed in sections finished more of them. Sent every tenth of its sections or 30 seconds, whichever comes first, while it is processing."),
	category: "assets",
	severity: "low",
	notify: false,
	permission: "assets:read",
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		completedSections: field(() => zod.number().int().nonnegative(), {
			label: msg("Sections done"),
			description: "Sections analysed so far, as in the asset's `classification.progress.completedSections`.",
			display: "number"
		}),
		totalSections: field(() => zod.number().int().positive(), {
			label: msg("Sections"),
			description: "Sections the media is analysed in, as in `classification.progress.totalSections`.",
			display: "number"
		})
	},
	example: {
		assetName: "lecture.mp4",
		assetType: "video",
		completedSections: 13,
		totalSections: 63
	}
});
const USAGE_FREE_UPLOADS_EXHAUSTED = defineEventType({
	id: "usage.free-uploads-exhausted",
	name: msg("Free uploads used"),
	description: msg("The project's organisation used its free upload allowance; new uploads are blocked until billing is set up."),
	category: "usage",
	severity: "high",
	notify: true,
	permission: "assets:read",
	fields: {
		limit: field(() => zod.number().int(), {
			label: msg("Limit"),
			description: "Number of free uploads in the allowance.",
			display: "number"
		}),
		used: field(() => zod.number().int(), {
			label: msg("Used"),
			description: "Number of free uploads used.",
			display: "number"
		}),
		organisationId: field(() => idField("org"), {
			label: msg("Organisation ID"),
			description: "ID of the organisation whose allowance was used.",
			display: "code",
			hidden: true,
			inAppOnly: true
		})
	},
	example: {
		limit: 100,
		used: 100,
		organisationId: EXAMPLE_IDS.org
	}
});
const MEMBER_ROLE_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(PROJECT_MEMBER_ROLE_SCHEMA.options));
const PROJECT_MEMBER_JOINED = defineEventType({
	id: "project.member-joined",
	name: msg("Member joined"),
	description: msg("Someone accepted an invitation and joined the project."),
	category: "team",
	severity: "low",
	notify: true,
	permission: "members:read",
	resource: "member",
	fields: {
		memberUserId: field(() => idField("user"), {
			label: msg("Member ID"),
			description: "User ID of the new member.",
			display: "code",
			hidden: true
		}),
		memberName: field(() => zod.string().nullish(), {
			label: msg("Member"),
			description: "The new member's name or email.",
			display: "text",
			inAppOnly: true,
			names: "member"
		}),
		role: field(() => MEMBER_ROLE_SCHEMA, {
			label: msg("Role"),
			description: "The member's role: `admin`, `configurator`, `editor`, `viewer` or `custom`.",
			display: "enum",
			valueLabels: PROJECT_ROLE_LABELS
		})
	},
	example: {
		memberUserId: "user_7Tq2Wm9Lk4Xr8Vb3Np6C",
		memberName: "alex@example.com",
		role: "editor"
	}
});
const CONNECTOR_DISABLED = defineEventType({
	id: "connector.disabled",
	name: msg("Alert or webhook turned off"),
	description: msg("Deliveries to an alert or webhook kept failing, so it was turned off."),
	category: "connectors",
	severity: "high",
	notify: true,
	permission: "connectors:read",
	fields: {
		connectorId: field(() => idField("conn"), {
			label: msg("Integration ID"),
			description: "ID of the alert or webhook that was turned off.",
			display: "code",
			hidden: true
		}),
		connectorName: field(() => zod.string(), {
			label: msg("Integration"),
			description: "The alert's or webhook's name.",
			display: "text"
		}),
		connectorType: field(() => CONNECTOR_TYPE_SCHEMA, {
			label: msg("Integration type"),
			description: "Where it sends events, such as `webhook`, `slack`, `discord` or `email`.",
			display: "enum",
			valueLabels: {
				"in-app": msg("In app"),
				webhook: msg("Webhook"),
				slack: msg("Slack"),
				discord: msg("Discord"),
				email: msg("Email")
			}
		}),
		consecutiveFailures: field(() => zod.number().int(), {
			label: msg("Failures in a row"),
			description: "Number of deliveries in a row that failed after their retries.",
			display: "number"
		}),
		lastError: field(() => zod.string().nullish(), {
			label: msg("Last error"),
			description: "Summary of the most recent failure, or `null`.",
			display: "text",
			inAppOnly: true
		})
	},
	example: {
		connectorId: EXAMPLE_IDS.conn,
		connectorName: "Moderation alerts",
		connectorType: "webhook",
		consecutiveFailures: 10,
		lastError: "HTTP 500 Internal Server Error"
	}
});
const CONNECTION_PLATFORM_LABELS = {
	discord: msg("Discord"),
	slack: msg("Slack"),
	twitch: msg("Twitch"),
	"youtube-live": msg("YouTube Live"),
	kick: msg("Kick"),
	telegram: msg("Telegram"),
	sanity: msg("Sanity"),
	contentful: msg("Contentful"),
	ghost: msg("Ghost"),
	sendbird: msg("Sendbird"),
	cloudinary: msg("Cloudinary")
};
/** The facts every connection event carries. */
const connectionFields = {
	connectionId: field(() => idField("cnx"), {
		label: msg("Connection ID"),
		description: "ID of the connection.",
		display: "code",
		hidden: true
	}),
	platform: field(() => CONNECTION_PLATFORM_SCHEMA, {
		label: msg("Platform"),
		description: "The platform, such as `discord`.",
		display: "enum",
		valueLabels: CONNECTION_PLATFORM_LABELS
	}),
	connectionName: field(() => zod.string(), {
		label: msg("Connected to"),
		description: "The server or channel's name on the platform.",
		display: "text"
	})
};
const connectionExample = {
	connectionId: EXAMPLE_IDS.cnx,
	platform: "discord",
	connectionName: "Example community"
};
const CONNECTION_CONNECTED = defineEventType({
	id: "connection.connected",
	name: msg("Integration connected"),
	description: msg("CalmLens was connected to a server, workspace or channel, for alerts or to moderate it."),
	category: "integrations",
	severity: "low",
	notify: true,
	permission: "connectors:read",
	enabled: true,
	fields: connectionFields,
	example: connectionExample
});
const CONNECTION_DISCONNECTED_REASON_LABELS = {
	disconnected: msg("Disconnected"),
	"bot-removed": msg("Bot removed"),
	"missing-permissions": msg("Missing permissions"),
	"token-revoked": msg("Access revoked"),
	"api-key-revoked": msg("API key revoked")
};
const CONNECTION_DISCONNECTED = defineEventType({
	id: "connection.disconnected",
	name: msg("Integration disconnected"),
	description: msg("CalmLens stopped working in a server, workspace or channel: someone disconnected it, removed the bot or revoked its access."),
	category: "integrations",
	severity: "high",
	notify: true,
	permission: "connectors:read",
	enabled: true,
	fields: {
		...connectionFields,
		reason: field(() => zod.union([zod.literal("disconnected"), CONNECTION_STATUS_REASON_SCHEMA]), {
			label: msg("Reason"),
			description: "Why: `disconnected` (from the portal), `bot-removed`, `missing-permissions`, `token-revoked` or `api-key-revoked`.",
			display: "enum",
			valueLabels: CONNECTION_DISCONNECTED_REASON_LABELS
		})
	},
	example: {
		...connectionExample,
		reason: "bot-removed"
	}
});
const CONNECTION_ACTIONS = [
	"message-deleted",
	"member-timed-out",
	"content-held",
	"content-released"
];
const CONNECTION_ACTION_TAKEN = defineEventType({
	id: "connection.action-taken",
	name: msg("Integration took action"),
	description: msg("CalmLens's integration acted on content your policy doesn't allow, such as removing a message or holding published content."),
	category: "integrations",
	severity: "low",
	notify: false,
	permission: "connectors:read",
	enabled: true,
	fields: {
		...connectionFields,
		actions: field(() => zod.array(zod.enum(CONNECTION_ACTIONS)), {
			label: msg("Actions"),
			description: "What the integration did: `message-deleted`, `member-timed-out`, `content-held` or `content-released`.",
			display: "list",
			valueLabels: {
				"message-deleted": msg("Message deleted"),
				"member-timed-out": msg("Member timed out"),
				"content-held": msg("Content held"),
				"content-released": msg("Content released")
			}
		}),
		channelId: field(() => zod.string(), {
			label: msg("Channel ID"),
			description: "The platform's ID for the channel the message was posted in.",
			display: "code"
		}),
		threadId: field(() => zod.string().nullable(), {
			label: msg("Thread ID"),
			description: "The platform's ID for the thread, or `null` when the message wasn't in one.",
			display: "code"
		}),
		authorId: field(() => zod.string(), {
			label: msg("Author ID"),
			description: "The platform's ID for the message's author, also its CalmLens author ID.",
			display: "code"
		}),
		messageUrl: field(() => zod.string().nullable(), {
			label: msg("Message link"),
			description: "A link to where the message was, or `null` when the platform has none.",
			display: "text",
			hidden: true
		}),
		timedOutUntil: field(() => zod.number().int().nullable(), {
			label: msg("Timed out until"),
			description: "When the author's timeout ends, in milliseconds since the Unix epoch, or `null` when they weren't timed out.",
			display: "date"
		})
	},
	example: {
		...connectionExample,
		actions: ["message-deleted", "member-timed-out"],
		channelId: "1150000000000000001",
		threadId: null,
		authorId: "1150000000000000002",
		messageUrl: "https://discord.com/channels/1150000000000000000/1150000000000000001/1150000000000000003",
		timedOutUntil: 17672256e5
	}
});
/** Project roles a member can hold; reviewers only exist while the human review beta is on. */
const memberUserIdField = field(() => zod.string(), {
	label: msg("Member ID"),
	description: "User ID of the member.",
	display: "code",
	hidden: true
});
const memberNameField = field(() => zod.string().nullish(), {
	label: msg("Member"),
	description: "The member's name or email.",
	display: "text",
	inAppOnly: true,
	names: "member"
});
const ASSET_DELETED = defineEventType({
	id: "asset.deleted",
	name: msg("Asset deleted"),
	description: msg("An asset was deleted from the project, with its stored content."),
	category: "assets",
	severity: "low",
	notify: false,
	permission: "assets:read",
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		batchId: batchIdField
	},
	example: {
		assetName: "beach.jpg",
		assetType: "image"
	}
});
const ASSET_CONTENT_REMOVED = defineEventType({
	id: "asset.content-removed",
	name: msg("Content removed"),
	description: msg("An asset's stored content was removed on request. The asset and its classification results remain."),
	category: "assets",
	severity: "low",
	notify: false,
	permission: "assets:read",
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		batchId: batchIdField
	},
	example: {
		assetName: "beach.jpg",
		assetType: "image"
	}
});
const ASSET_TRASHED = defineEventType({
	id: "asset.trashed",
	name: msg("Asset trashed"),
	description: msg("An asset was deleted into the project's trash. It is no longer delivered or listed, and is deleted for good when the project's trash retention passes, unless it is restored first."),
	category: "assets",
	severity: "low",
	notify: false,
	permission: "assets:read",
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		batchId: batchIdField
	},
	example: {
		assetName: "beach.jpg",
		assetType: "image"
	}
});
const ASSET_RESTORED = defineEventType({
	id: "asset.restored",
	name: msg("Asset restored"),
	description: msg("An asset was restored from the trash and is delivered and listed again."),
	category: "assets",
	severity: "low",
	notify: false,
	permission: "assets:read",
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		batchId: batchIdField
	},
	example: {
		assetName: "beach.jpg",
		assetType: "image"
	}
});
const ASSET_REPLACED = defineEventType({
	id: "asset.replaced",
	name: msg("Asset replaced"),
	description: msg("A newer upload with the asset's external ID was approved and took over that external ID. The asset stays as a previous version, with its own ID and URLs."),
	category: "assets",
	severity: "low",
	notify: false,
	permission: "assets:read",
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		replacedByAssetId: replacedByAssetField,
		externalId: field(() => zod.string().optional(), {
			label: msg("External ID"),
			description: "The external ID the newer upload took over. Absent when the asset had none.",
			display: "code"
		})
	},
	example: {
		assetName: "beach.jpg",
		assetType: "image",
		replacedByAssetId: EXAMPLE_IDS.asset,
		externalId: "beach-1"
	}
});
const ASSET_RETRIED = defineEventType({
	id: "asset.retried",
	name: msg("Asset retried"),
	description: msg("A failed asset was queued for processing again."),
	category: "assets",
	severity: "low",
	notify: false,
	permission: "assets:read",
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField
	},
	example: {
		assetName: "beach.jpg",
		assetType: "image"
	}
});
const ASSET_REVIEW_REQUESTED = defineEventType({
	id: "asset.review-requested",
	name: msg("Review requested"),
	description: msg("An asset was added to the human review queue."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "reviews:read",
	enabled: true,
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		parentAsset: parentAssetField,
		reviewId: field(() => idField("rev"), {
			label: msg("Review"),
			description: "The review's ID, which the `asset.review-completed` event for its decision carries too.",
			display: "code"
		}),
		automatedStatus: field(() => HUMAN_REVIEW_SAMPLED_OUTCOME_SCHEMA, {
			label: msg("Automated status"),
			description: "The asset's status when it was queued: `allowed`, `limited`, `age-restricted` or `blocked`. For a reported asset this is its current status, which may be a reviewer's or an API key's decision.",
			display: "enum",
			valueLabels: MODERATION_STATUS_LABELS
		}),
		reviewReason: field(() => HUMAN_REVIEW_REASON_SCHEMA, {
			label: msg("Reason"),
			description: "Why the asset was queued: `sampled` by the project's random sample, `uncertain` because a category's policy score was close to the threshold or evidence could not be assessed, `policy` because the policy sends such content for review, or `reported` by the project's app. An asset the sample draws is `sampled` even when it is also uncertain.",
			display: "enum",
			valueLabels: {
				sampled: msg("Sampled"),
				uncertain: msg("Uncertain"),
				reported: msg("Reported"),
				policy: msg("Policy")
			}
		}),
		uncertainCategories: field(() => HUMAN_REVIEW_UNCERTAIN_CATEGORIES_SCHEMA, {
			label: msg("Uncertain categories"),
			description: "The parent policy categories whose decision was uncertain under the project's review settings, or none.",
			display: "list",
			valueLabels: CATEGORY_LABELS
		})
	},
	example: {
		assetName: "beach.jpg",
		assetType: "image",
		reviewId: EXAMPLE_IDS.rev,
		automatedStatus: "allowed",
		reviewReason: "reported",
		uncertainCategories: []
	}
});
const ASSET_REPORTED = defineEventType({
	id: "asset.reported",
	name: msg("Asset reported"),
	description: msg("The project's app reported an asset for human review. Every report is sent, including those made while a review is already waiting."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "reviews:read",
	enabled: true,
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		reviewId: field(() => idField("rev"), {
			label: msg("Review"),
			description: "The queued review the report joined: the one it queued, or the one already waiting.",
			display: "code"
		}),
		note: field(() => zod.string().nullable(), {
			label: msg("Note"),
			description: "The report's note: the app's reason or the reporter's words, or `null`.",
			display: "text"
		}),
		reporterId: field(() => zod.string().nullable(), {
			label: msg("Reporter"),
			description: "The app's identifier for who reported it (`reporterId`), or `null`.",
			display: "code"
		})
	},
	example: {
		assetName: "beach.jpg",
		assetType: "image",
		reviewId: EXAMPLE_IDS.rev,
		note: "Reported by a member as harassment",
		reporterId: "member-881"
	}
});
const ASSET_REVIEW_COMPLETED = defineEventType({
	id: "asset.review-completed",
	name: msg("Review completed"),
	description: msg("A reviewer completed a queued review, whether confirming or changing the asset's decision."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "reviews:read",
	enabled: true,
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		parentAsset: parentAssetField,
		reviewId: field(() => idField("rev"), {
			label: msg("Review"),
			description: "The completed review's ID.",
			display: "code"
		}),
		decision: field(() => ASSET_MODERATION_DECISION_SCHEMA, {
			label: msg("Decision"),
			description: "The reviewer's decision.",
			display: "enum",
			valueLabels: MODERATION_STATUS_LABELS
		}),
		appliedToAsset: field(() => zod.boolean(), {
			label: msg("Applied to asset"),
			description: "Whether the review changed the asset's decision.",
			display: "text"
		}),
		reviewerName: reviewerNameField,
		reviewerCategories: reviewerCategoriesField,
		reason: decisionReasonField,
		note: field(() => zod.string().nullable(), {
			label: msg("Note"),
			description: "The reviewer's note, or null.",
			display: "text"
		})
	},
	example: {
		assetName: "beach.jpg",
		assetType: "image",
		reviewId: EXAMPLE_IDS.rev,
		decision: "allowed",
		appliedToAsset: false,
		reviewerName: "Sam Reviewer",
		note: null
	}
});
const ASSET_HASH_MATCHED = defineEventType({
	id: "asset.hash-matched",
	name: msg("Hash list match"),
	description: msg("An uploaded image matched an entry in one of the project's hash lists. A close match on a block list blocks the asset."),
	category: "moderation",
	severity: "high",
	notify: true,
	permission: "assets:read",
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		parentAsset: parentAssetField,
		hashListId: field(() => idField("hl"), {
			label: msg("Hash list ID"),
			description: "ID of the hash list with the closest match.",
			display: "code",
			hidden: true
		}),
		hashListName: field(() => zod.string(), {
			label: msg("Hash list"),
			description: "Name of the hash list with the closest match.",
			display: "text"
		}),
		distance: field(() => zod.number().int(), {
			label: msg("Distance"),
			description: "Number of bits that differ between the image's PDQ hash and the listed hash. 0 is the same picture.",
			display: "number"
		}),
		matchAction: field(() => HASH_LIST_ACTION_SCHEMA, {
			label: msg("Action"),
			description: "What the match did: `block` blocked the asset, `flag` only reported it.",
			display: "enum",
			valueLabels: {
				flag: msg("Flagged"),
				block: msg("Blocked")
			}
		})
	},
	example: {
		assetName: "beach.jpg",
		assetType: "image",
		hashListId: EXAMPLE_IDS.hl,
		hashListName: "Banned images",
		distance: 4,
		matchAction: "block"
	}
});
const ASSET_LINK_FLAGGED = defineEventType({
	id: "asset.link-flagged",
	name: msg("Link flagged"),
	description: msg("A link in an asset leads somewhere the project's policy acts on, such as a phishing, malware, adult or gambling site."),
	category: "moderation",
	severity: "high",
	notify: true,
	permission: "assets:read",
	enabled: false,
	fields: {
		assetName: assetNameField,
		assetType: assetTypeField,
		parentAsset: parentAssetField,
		linkVerdict: field(() => LINK_SAFETY_VERDICT_SCHEMA, {
			label: msg("Verdict"),
			description: "What the link's destination is: `adult`, `gambling`, `phishing`, `malware`, `unresolved` when a short link or redirect chain could not be followed or a check failed, or `safe` when only the off-platform setting acted. The most severe verdict of any address on the way decides.",
			display: "enum",
			valueLabels: LINK_SAFETY_VERDICT_LABELS
		}),
		linkUrl: field(() => zod.string(), {
			label: msg("Link"),
			description: "The link as it appears in the asset.",
			display: "text"
		}),
		linkFinalUrl: field(() => zod.string().nullish(), {
			label: msg("Destination"),
			description: "Where the link leads after its redirects. Absent when a short link or redirect chain could not be followed.",
			display: "text"
		}),
		linkStatus: field(() => ASSET_MODERATION_DECISION_SCHEMA.exclude(["allowed", "purged"]), {
			label: msg("Status"),
			description: "The status the policy's link-safety settings decided for the asset: `limited`, `age-restricted` or `blocked`.",
			display: "enum",
			valueLabels: MODERATION_STATUS_LABELS
		})
	},
	example: {
		assetName: "flyer.png",
		assetType: "image",
		linkVerdict: "phishing",
		linkUrl: "https://bit.ly/claim-prize",
		linkFinalUrl: "https://claim-your-prize.example.com/login",
		linkStatus: "blocked"
	}
});
const USAGE_UPLOADS_PAUSED = defineEventType({
	id: "usage.uploads-paused",
	name: msg("Uploads paused"),
	description: msg("The project's organisation reached a limit on its usage; new uploads are paused until it resumes."),
	category: "usage",
	severity: "high",
	notify: true,
	permission: "assets:read",
	fields: {
		reason: field(() => zod.enum([
			"spend-limit",
			"usage-cap",
			"project-budget",
			"payment-failed"
		]), {
			label: msg("Reason"),
			description: "Which limit paused uploads: the organisation's `spend-limit`, its `usage-cap`, the project's `project-budget`, or `payment-failed` while an invoice is unpaid.",
			display: "enum",
			valueLabels: {
				"spend-limit": msg("Spend limit"),
				"usage-cap": msg("Usage cap"),
				"project-budget": msg("Project budget"),
				"payment-failed": msg("Payment failed")
			}
		}),
		resumesAt: field(() => zod.number().int().nonnegative().nullish(), {
			label: msg("Uploads resume"),
			description: "When uploads resume at the latest, in milliseconds since the Unix epoch: the end of the billing period, or sooner if the limit is raised. Null while an invoice is unpaid: uploads resume once it is paid.",
			display: "date"
		})
	},
	example: {
		reason: "usage-cap",
		resumesAt: 17934912e5
	}
});
const UPLOADER_DAILY_LIMIT_REACHED = defineEventType({
	id: "uploader.daily-limit-reached",
	name: msg("Uploader daily limit reached"),
	description: msg("A client reached an uploader's daily upload limit; that client's uploads pause until it resets."),
	category: "usage",
	severity: "low",
	notify: false,
	permission: "uploaders:read",
	fields: {
		uploaderId: field(() => idField("upl"), {
			label: msg("Uploader ID"),
			description: "ID of the uploader.",
			display: "code",
			hidden: true
		}),
		uploaderName: field(() => zod.string(), {
			label: msg("Uploader"),
			description: "The uploader's name.",
			display: "text"
		}),
		dailyLimit: field(() => zod.number().int(), {
			label: msg("Daily limit"),
			description: "Number of uploads the uploader allows each day.",
			display: "number"
		})
	},
	example: {
		uploaderId: EXAMPLE_IDS.upl,
		uploaderName: "Profile photos",
		dailyLimit: 500
	}
});
const AUTHOR_STATUS_LABELS = {
	active: msg("Active"),
	watched: msg("Watched"),
	suspended: msg("Suspended"),
	banned: msg("Banned")
};
const AUTHOR_STATUS_CHANGED = defineEventType({
	id: "author.status-changed",
	resource: "author",
	name: msg("Author status changed"),
	description: msg("An author was watched, suspended, banned or reinstated, by a member, an API key or the project's author rule."),
	category: "moderation",
	severity: "high",
	notify: true,
	permission: "authors:read",
	enabled: true,
	fields: {
		authorId: field(() => MODERATION_AUTHOR_ID_SCHEMA, {
			label: msg("Author"),
			description: "The author ID your uploads name.",
			display: "code"
		}),
		status: field(() => AUTHOR_STATUS_SCHEMA, {
			label: msg("Status"),
			description: "The author's new status.",
			display: "enum",
			valueLabels: AUTHOR_STATUS_LABELS
		}),
		previousStatus: field(() => AUTHOR_STATUS_SCHEMA, {
			label: msg("Previous status"),
			description: "The author's status before.",
			display: "enum",
			valueLabels: AUTHOR_STATUS_LABELS
		}),
		statusUntil: field(() => zod.number().int().nullable(), {
			label: msg("Until"),
			description: "When the status ends, in milliseconds since the Unix epoch, or null when it doesn't end by itself.",
			display: "date"
		}),
		reason: field(() => zod.string().nullable(), {
			label: msg("Reason"),
			description: "Why the status was given.",
			display: "text"
		}),
		strikes: field(() => zod.number().int(), {
			label: msg("Strikes"),
			description: "The author's strikes when the status changed.",
			display: "number"
		}),
		revision: field(() => zod.number().int().positive().optional(), {
			label: msg("Revision"),
			description: "The author record's revision after the change.",
			display: "number",
			hidden: true
		})
	},
	example: {
		authorId: "user-123",
		status: "watched",
		previousStatus: "active",
		statusUntil: 17672256e5,
		reason: "3 strikes in 30 days",
		strikes: 3,
		revision: 2
	}
});
const AUTHOR_SIGNAL_LABELS = {
	velocity: msg("Velocity"),
	repetition: msg("Repetition")
};
const AUTHOR_SIGNAL_OUTCOME_LABELS = {
	strike: msg("Strike"),
	watch: msg("Watched"),
	none: msg("No change")
};
const AUTHOR_SIGNAL_DETECTED = defineEventType({
	id: "author.signal-detected",
	name: msg("Bot or spam signal"),
	description: msg("An author posted like a bot or spammer: faster than a person could, or the same content again and again. The project's signal rules gave them a strike or watched them; the upload's decision didn't change."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "authors:read",
	enabled: true,
	resource: "author",
	fields: {
		authorId: field(() => MODERATION_AUTHOR_ID_SCHEMA, {
			label: msg("Author"),
			description: "The author ID your uploads name.",
			display: "code"
		}),
		signal: field(() => AUTHOR_SIGNAL_KIND_SCHEMA, {
			label: msg("Signal"),
			description: "`velocity` or `repetition`.",
			display: "enum",
			valueLabels: AUTHOR_SIGNAL_LABELS
		}),
		reason: field(() => zod.string(), {
			label: msg("Reason"),
			description: "What CalmLens saw, such as how many copies in how long.",
			display: "text"
		}),
		outcome: field(() => zod.enum(AUTHOR_SIGNAL_OUTCOMES), {
			label: msg("Outcome"),
			description: "What the signal did: gave a `strike`, started a `watch`, or `none` when the author was already watched, suspended or banned.",
			display: "enum",
			valueLabels: AUTHOR_SIGNAL_OUTCOME_LABELS
		}),
		assetId: field(() => idField("asset"), {
			label: msg("Upload"),
			description: "ID of the upload that gave the signal.",
			display: "code"
		})
	},
	example: {
		authorId: "user-123",
		signal: "repetition",
		reason: "5 copies of the same text in 24 hours",
		outcome: "watch",
		assetId: EXAMPLE_IDS.asset
	}
});
const AUTHOR_PROFILE_CHANGE_LABELS = {
	name: msg("Name"),
	avatar: msg("Picture"),
	"reply-emails": msg("Reply emails")
};
const AUTHOR_PROFILE_SOURCE_LABELS = {
	"sign-in": msg("App sign-in"),
	reader: msg("Reader"),
	project: msg("Project")
};
const AUTHOR_PROFILE_CHANGED = defineEventType({
	id: "author.profile-changed",
	name: msg("Author profile updated"),
	description: msg("An author's profile on hosted Discussions changed: their display name, picture or reply-email setting, from your app's sign-in, from the author, or from the project."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "authors:read",
	enabled: true,
	fields: {
		authorId: field(() => MODERATION_AUTHOR_ID_SCHEMA, {
			label: msg("Author"),
			description: "The author's ID.",
			display: "code"
		}),
		changes: field(() => zod.array(zod.enum([
			"name",
			"avatar",
			"reply-emails"
		])), {
			label: msg("Changed"),
			description: "What changed: any of `name`, `avatar` and `reply-emails`.",
			display: "list",
			valueLabels: AUTHOR_PROFILE_CHANGE_LABELS
		}),
		source: field(() => zod.enum([
			"sign-in",
			"reader",
			"project"
		]), {
			label: msg("Source"),
			description: "Where the change came from: `sign-in` for your app's sign-in token, `reader` for the author in the widget or a reply email's unsubscribe link, `project` for a member or API key.",
			display: "enum",
			valueLabels: AUTHOR_PROFILE_SOURCE_LABELS
		}),
		name: field(() => zod.string(), {
			label: msg("Name"),
			description: "The author's display name now.",
			display: "text"
		}),
		avatarUrl: field(() => zod.string().nullable(), {
			label: msg("Picture"),
			description: "The CDN URL of the author's picture now, or null when they have none or it is still being checked.",
			display: "text"
		}),
		replyEmails: field(() => zod.boolean(), {
			label: msg("Reply emails"),
			description: "Whether the author gets reply emails now.",
			display: "enum"
		})
	},
	example: {
		authorId: EXAMPLE_IDS.athr,
		changes: ["name"],
		source: "sign-in",
		name: "Priya",
		avatarUrl: null,
		replyEmails: true
	}
});
const AUTHOR_DELETED = defineEventType({
	id: "author.deleted",
	name: msg("Author deleted"),
	description: msg("An author was deleted: an author erased their own account in a widget, or a member or API key deleted the author."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "authors:read",
	enabled: true,
	resource: "author",
	fields: {
		authorId: field(() => MODERATION_AUTHOR_ID_SCHEMA, {
			label: msg("Author"),
			description: "The author's ID.",
			display: "code"
		}),
		deletedBy: field(() => zod.enum(["reader", "project"]), {
			label: msg("Deleted by"),
			description: "`reader` when the author erased their own account in the widget, `project` for a member or API key.",
			display: "enum",
			valueLabels: {
				reader: msg("Author"),
				project: msg("Project")
			}
		})
	},
	example: {
		authorId: "user-123",
		deletedBy: "project"
	}
});
const threadIdField = field(() => idField("thr"), {
	label: msg("Thread"),
	description: "ID of the discussion thread.",
	display: "code"
});
const threadKeyField = field(() => zod.string(), {
	label: msg("Thread key"),
	description: "Your identifier for the page or topic the thread belongs to, as the widget's `thread`.",
	display: "code"
});
const postIdField = field(() => idField("post"), {
	label: msg("Post"),
	description: "ID of the post.",
	display: "code"
});
const postAuthorIdField = field(() => MODERATION_AUTHOR_ID_SCHEMA, {
	label: msg("Author"),
	description: "The author ID of whoever wrote the post.",
	display: "code"
});
const POST_STATUS_LABELS = {
	published: msg("Published"),
	limited: msg("Limited"),
	pending: msg("Pending review"),
	removed: msg("Removed")
};
const postStatusField = (description) => field(() => zod.enum([
	"published",
	"limited",
	"pending",
	"removed"
]), {
	label: msg("Status"),
	description,
	display: "enum",
	valueLabels: POST_STATUS_LABELS
});
const postFields = {
	threadId: threadIdField,
	threadKey: threadKeyField,
	threadNamespace: field(() => zod.string(), {
		label: msg("Thread namespace"),
		description: "Namespace of the thread.",
		display: "code"
	}),
	postId: postIdField,
	authorId: postAuthorIdField
};
const postCountField = field(() => zod.number().int().nonnegative(), {
	label: msg("Post count"),
	description: "The thread's post count after this change: its published and limited posts and their replies, as readers see it.",
	display: "number"
});
const postCountSequenceField = field(() => zod.number().int().nonnegative(), {
	label: msg("Post count sequence"),
	description: "Monotonic thread counter that increases whenever the thread's `postCount` changes, so out-of-order `post.*` webhook deliveries can order `post-count` updates safely per thread.",
	display: "number"
});
const postAttachmentCountField = field(() => zod.number().int().nonnegative(), {
	label: msg("Attachments"),
	description: "Pictures and videos the post carries, moderated with its text as one bundle (its `assetId`).",
	display: "number"
});
const postExample = {
	threadId: EXAMPLE_IDS.thr,
	threadKey: "article-1842",
	threadNamespace: "default",
	postId: EXAMPLE_IDS.post,
	authorId: EXAMPLE_IDS.athr
};
const POST_CREATED = defineEventType({
	id: "post.created",
	name: msg("Post created"),
	description: msg("An author created a discussion post or reply. Its status says whether other readers see it."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "discussions:read",
	enabled: true,
	resource: "post",
	fields: {
		...postFields,
		parentId: field(() => idField("post").nullable(), {
			label: msg("Reply to"),
			description: "ID of the post it replies to, or null for a top-level post.",
			display: "code"
		}),
		status: postStatusField("`published` or `limited` when readers see it, `pending` while it waits for review or for its attachments' decision, `removed` when moderation refused it."),
		postCount: postCountField,
		postCountSequence: postCountSequenceField,
		attachmentCount: postAttachmentCountField
	},
	example: {
		...postExample,
		parentId: null,
		status: "published",
		postCount: 12,
		postCountSequence: 12,
		attachmentCount: 0
	}
});
const POST_PUBLISHED = defineEventType({
	id: "post.published",
	name: msg("Post published"),
	description: msg("A post held for review was published: a reviewer or its moderation decision allowed it, so readers see it now."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "discussions:read",
	enabled: true,
	resource: "post",
	fields: {
		...postFields,
		status: postStatusField("`published`, or `limited` when readers see it with a limit."),
		postCount: postCountField,
		postCountSequence: postCountSequenceField,
		attachmentCount: postAttachmentCountField
	},
	example: {
		...postExample,
		status: "published",
		postCount: 12,
		postCountSequence: 12,
		attachmentCount: 0
	}
});
const POST_DELETED = defineEventType({
	id: "post.deleted",
	name: msg("Post deleted"),
	description: msg("An author deleted their own post in the widget. A post with replies stays as a deleted placeholder."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "discussions:read",
	enabled: true,
	resource: "post",
	fields: {
		...postFields,
		postCount: postCountField,
		postCountSequence: postCountSequenceField
	},
	example: {
		...postExample,
		postCount: 11,
		postCountSequence: 13
	}
});
const POST_REMOVED = defineEventType({
	id: "post.removed",
	name: msg("Post removed"),
	description: msg("A post was taken down: by moderation, when its decision changed, or by a member or API key."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "discussions:read",
	enabled: true,
	resource: "post",
	fields: {
		...postFields,
		removedBy: field(() => zod.enum(["moderation", "moderator"]), {
			label: msg("Removed by"),
			description: "`moderation` when automated moderation took it down, `moderator` for a member or API key.",
			display: "enum",
			valueLabels: {
				moderation: msg("Moderation"),
				moderator: msg("Moderator")
			}
		}),
		removalReason: field(() => DECISION_REASON_SCHEMA.optional(), {
			label: msg("Reason"),
			description: "Why a member or API key took the post down, such as `fake` or `off-topic`, when their decision gave a reason. Absent otherwise.",
			display: "enum",
			valueLabels: DECISION_REASON_LABELS
		}),
		removalCategories: field(() => zod.array(zod.enum(CLASSIFICATION_CATEGORIES)).optional(), {
			label: msg("Reviewer's categories"),
			description: "The categories a member or API key said the post breaks, when their decision named any. Absent otherwise.",
			display: "list",
			valueLabels: CATEGORY_LABELS
		}),
		postCount: postCountField,
		postCountSequence: postCountSequenceField
	},
	example: {
		...postExample,
		removedBy: "moderator",
		postCount: 11,
		postCountSequence: 13
	}
});
const POST_RESTORED = defineEventType({
	id: "post.restored",
	name: msg("Post restored"),
	description: msg("A removed post came back: a member or API key restored it, or its moderation decision changed."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "discussions:read",
	enabled: true,
	resource: "post",
	fields: {
		...postFields,
		status: postStatusField("The post's status now."),
		postCount: postCountField,
		postCountSequence: postCountSequenceField
	},
	example: {
		...postExample,
		status: "published",
		postCount: 12,
		postCountSequence: 14
	}
});
const POST_FEATURED = defineEventType({
	id: "post.featured",
	name: msg("Post featured"),
	description: msg("A member or API key featured a post, so it shows first in its thread."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "discussions:read",
	enabled: true,
	resource: "post",
	fields: postFields,
	example: postExample
});
const POST_UNFEATURED = defineEventType({
	id: "post.unfeatured",
	name: msg("Post unfeatured"),
	description: msg("A member or API key stopped featuring a post."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "discussions:read",
	enabled: true,
	resource: "post",
	fields: postFields,
	example: postExample
});
const threadFields = {
	threadId: threadIdField,
	threadKey: threadKeyField,
	threadNamespace: field(() => zod.string(), {
		label: msg("Thread namespace"),
		description: "Namespace of the thread.",
		display: "code"
	})
};
const threadExample = {
	threadId: EXAMPLE_IDS.thr,
	threadKey: "article-1842",
	threadNamespace: "default"
};
const THREAD_CLOSED = defineEventType({
	id: "thread.closed",
	name: msg("Thread closed"),
	description: msg("A member or API key closed a discussion thread: readers still see its posts but can't post."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "discussions:read",
	enabled: true,
	resource: "thread",
	fields: threadFields,
	example: threadExample
});
const THREAD_REOPENED = defineEventType({
	id: "thread.reopened",
	name: msg("Thread reopened"),
	description: msg("A member or API key reopened a closed discussion thread, so authors can post again."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "discussions:read",
	enabled: true,
	resource: "thread",
	fields: threadFields,
	example: threadExample
});
const DISCUSSION_IMPORT_COMPLETED = defineEventType({
	id: "discussion.import-completed",
	name: msg("Discussion import completed"),
	description: msg("A batch of posts imported into a project finished: how many were imported, skipped as imported before, or failed."),
	category: "moderation",
	severity: "low",
	notify: false,
	permission: "discussions:read",
	enabled: true,
	fields: {
		imported: field(() => zod.number().int(), {
			label: msg("Imported"),
			description: "Posts imported by the batch.",
			display: "number"
		}),
		skipped: field(() => zod.number().int(), {
			label: msg("Skipped"),
			description: "Posts skipped because they were imported before.",
			display: "number"
		}),
		failed: field(() => zod.number().int(), {
			label: msg("Failed"),
			description: "Posts that failed; the import's response lists each with its error code.",
			display: "number"
		})
	},
	example: {
		imported: 498,
		skipped: 2,
		failed: 0
	}
});
const PROJECT_MEMBER_REMOVED = defineEventType({
	id: "project.member-removed",
	name: msg("Member removed"),
	description: msg("Someone removed a member from the project."),
	category: "team",
	severity: "low",
	notify: true,
	permission: "members:read",
	resource: "member",
	fields: {
		memberUserId: memberUserIdField,
		memberName: memberNameField,
		role: field(() => MEMBER_ROLE_SCHEMA, {
			label: msg("Role"),
			description: "The role the member held.",
			display: "enum",
			valueLabels: PROJECT_ROLE_LABELS
		})
	},
	example: {
		memberUserId: "user_7Tq2Wm9Lk4Xr8Vb3Np6C",
		memberName: "alex@example.com",
		role: "editor"
	}
});
const PROJECT_MEMBER_LEFT = defineEventType({
	id: "project.member-left",
	name: msg("Member left"),
	description: msg("A member left the project."),
	category: "team",
	severity: "low",
	notify: true,
	permission: "members:read",
	resource: "member",
	fields: {
		memberUserId: memberUserIdField,
		memberName: memberNameField,
		role: field(() => MEMBER_ROLE_SCHEMA, {
			label: msg("Role"),
			description: "The role the member held.",
			display: "enum",
			valueLabels: PROJECT_ROLE_LABELS
		})
	},
	example: {
		memberUserId: "user_7Tq2Wm9Lk4Xr8Vb3Np6C",
		memberName: "alex@example.com",
		role: "editor"
	}
});
const PROJECT_MEMBER_ROLE_CHANGED = defineEventType({
	id: "project.member-role-changed",
	name: msg("Member access changed"),
	description: msg("A member's role or custom permissions were changed."),
	category: "team",
	severity: "low",
	notify: true,
	permission: "members:read",
	resource: "member",
	fields: {
		memberUserId: memberUserIdField,
		memberName: memberNameField,
		previousRole: field(() => MEMBER_ROLE_SCHEMA, {
			label: msg("Previous role"),
			description: "The member's role before the change.",
			display: "enum",
			valueLabels: PROJECT_ROLE_LABELS
		}),
		role: field(() => MEMBER_ROLE_SCHEMA, {
			label: msg("Role"),
			description: "The member's role after the change; `custom` roles may have changed permissions.",
			display: "enum",
			valueLabels: PROJECT_ROLE_LABELS
		})
	},
	example: {
		memberUserId: "user_7Tq2Wm9Lk4Xr8Vb3Np6C",
		memberName: "alex@example.com",
		previousRole: "viewer",
		role: "editor"
	}
});
const PROJECT_INVITATION_SENT = defineEventType({
	id: "project.invitation-sent",
	name: msg("Invitation sent"),
	description: msg("Someone was invited to join the project."),
	category: "team",
	severity: "low",
	notify: false,
	permission: "members:read",
	fields: {
		inviteeEmail: field(() => zod.string(), {
			label: msg("Invitee"),
			description: "The email address that was invited.",
			display: "text",
			inAppOnly: true
		}),
		role: field(() => MEMBER_ROLE_SCHEMA, {
			label: msg("Role"),
			description: "The role the invitation grants.",
			display: "enum",
			valueLabels: PROJECT_ROLE_LABELS
		})
	},
	example: {
		inviteeEmail: "alex@example.com",
		role: "editor"
	}
});
const PROJECT_TRANSFERRED = defineEventType({
	id: "project.transferred",
	name: msg("Project transferred"),
	description: msg("The project moved to another organisation, which is billed for its usage from then on."),
	category: "team",
	severity: "high",
	notify: true,
	permission: "members:read",
	fields: {
		previousOrganisationId: field(() => idField("org"), {
			label: msg("Previous organisation ID"),
			description: "ID of the organisation the project left.",
			display: "code",
			hidden: true
		}),
		previousOrganisationName: field(() => zod.string(), {
			label: msg("Previous organisation"),
			description: "Name of the organisation the project left.",
			display: "text"
		}),
		organisationId: field(() => idField("org"), {
			label: msg("Organisation ID"),
			description: "ID of the organisation that now owns the project.",
			display: "code",
			hidden: true
		}),
		organisationName: field(() => zod.string(), {
			label: msg("Organisation"),
			description: "Name of the organisation that now owns the project.",
			display: "text"
		}),
		method: field(() => zod.enum(["handover", "move"]), {
			label: msg("Method"),
			description: "`handover` when an owner of the receiving organisation accepted it from another organisation, `move` when someone who owns both moved it.",
			display: "enum",
			valueLabels: {
				handover: msg("Handover"),
				move: msg("Move")
			}
		}),
		apiKeysRevoked: field(() => zod.number().int().nonnegative(), {
			label: msg("API keys revoked"),
			description: "Number of the project's API keys revoked by a handover.",
			display: "number"
		}),
		connectorsPaused: field(() => zod.number().int().nonnegative(), {
			label: msg("Alerts and webhooks paused"),
			description: "Number of the project's alerts and webhooks paused by a handover.",
			display: "number"
		})
	},
	example: {
		previousOrganisationId: "org_7Vb3Xk9Lm2Qt4Wp8Nc5R",
		previousOrganisationName: "Studio North",
		organisationId: EXAMPLE_IDS.org,
		organisationName: "Acme",
		method: "handover",
		apiKeysRevoked: 2,
		connectorsPaused: 1
	}
});
const API_KEY_CREATED = defineEventType({
	id: "api-key.created",
	name: msg("API key created"),
	description: msg("An API key was created for the project."),
	category: "api-keys",
	severity: "low",
	notify: false,
	permission: "api-keys:read",
	resource: "api-key",
	fields: {
		keyId: field(() => idField("key"), {
			label: msg("Key ID"),
			description: "ID of the API key.",
			display: "code",
			hidden: true
		}),
		keyName: field(() => zod.string().nullish(), {
			label: msg("Key"),
			description: "The API key's name.",
			display: "text"
		}),
		role: field(() => API_KEY_ROLE_SCHEMA, {
			label: msg("Role"),
			description: "The role the key was created with: `admin` (Full access), `configurator` (Deploy), `viewer` (Read only) or `custom` (Server integration or custom permissions).",
			display: "enum",
			valueLabels: PROJECT_ROLE_LABELS
		}),
		createdByName: field(() => zod.string().nullish(), {
			label: msg("Created by"),
			description: "Name or email of the person who created the key, when known.",
			display: "text",
			inAppOnly: true,
			names: "actor"
		})
	},
	example: {
		keyId: EXAMPLE_IDS.key,
		keyName: "Production server",
		role: "custom",
		createdByName: "alex@example.com"
	}
});
const API_KEY_REVOKED = defineEventType({
	id: "api-key.revoked",
	name: msg("API key revoked"),
	description: msg("An API key was revoked: it is kept but can no longer be used."),
	category: "api-keys",
	severity: "low",
	notify: false,
	permission: "api-keys:read",
	resource: "api-key",
	fields: {
		keyId: field(() => idField("key"), {
			label: msg("Key ID"),
			description: "ID of the API key.",
			display: "code",
			hidden: true
		}),
		keyName: field(() => zod.string().nullish(), {
			label: msg("Key"),
			description: "The API key's name.",
			display: "text"
		}),
		revokedByName: field(() => zod.string().nullish(), {
			label: msg("Revoked by"),
			description: "Name or email of the person who revoked the key, when known.",
			display: "text",
			inAppOnly: true,
			names: "actor"
		})
	},
	example: {
		keyId: EXAMPLE_IDS.key,
		keyName: "Production server",
		revokedByName: "alex@example.com"
	}
});
const API_KEY_DELETED = defineEventType({
	id: "api-key.deleted",
	name: msg("API key deleted"),
	description: msg("An API key was deleted and can no longer be used."),
	category: "api-keys",
	severity: "low",
	notify: false,
	permission: "api-keys:read",
	resource: "api-key",
	fields: {
		keyId: field(() => idField("key"), {
			label: msg("Key ID"),
			description: "ID of the API key.",
			display: "code",
			hidden: true
		}),
		keyName: field(() => zod.string().nullish(), {
			label: msg("Key"),
			description: "The API key's name.",
			display: "text"
		}),
		deletedByName: field(() => zod.string().nullish(), {
			label: msg("Deleted by"),
			description: "Name or email of the person who deleted the key, when known.",
			display: "text",
			inAppOnly: true,
			names: "actor"
		})
	},
	example: {
		keyId: EXAMPLE_IDS.key,
		keyName: "Production server",
		deletedByName: "alex@example.com"
	}
});
const appealFields = {
	appealId: field(() => idField("apl"), {
		label: msg("Appeal"),
		description: "The appeal identifier.",
		display: "code"
	}),
	subjectType: field(() => zod.enum([
		"post",
		"user",
		"reported-post",
		"reported-user"
	]), {
		label: msg("Subject type"),
		description: "The type of moderation decision appealed.",
		display: "enum",
		valueLabels: {
			post: msg("Post"),
			user: msg("User"),
			"reported-post": msg("Reported post"),
			"reported-user": msg("Reported user")
		}
	}),
	subjectId: field(() => zod.string(), {
		label: msg("Subject"),
		description: "The customer's subject identifier.",
		display: "code"
	})
};
/** Every event type, in the order the portal and docs list them. */
const EVENT_TYPE_INFO = {
	"asset.uploaded": ASSET_UPLOADED,
	"asset.classified": ASSET_CLASSIFIED,
	"asset.region-restricted": ASSET_REGION_RESTRICTED,
	"asset.allowed": ASSET_ALLOWED,
	"asset.limited": ASSET_LIMITED,
	"asset.age-restricted": ASSET_AGE_RESTRICTED,
	"asset.blocked": ASSET_BLOCKED,
	"asset.purged": ASSET_PURGED,
	"asset.requirement-not-met": ASSET_REQUIREMENT_NOT_MET,
	"asset.failed": ASSET_FAILED,
	"asset.progress-updated": ASSET_PROGRESS_UPDATED,
	"asset.media-ready": ASSET_MEDIA_READY,
	"asset.tagged": ASSET_TAGGED,
	"asset.deleted": ASSET_DELETED,
	"asset.content-removed": ASSET_CONTENT_REMOVED,
	"asset.trashed": ASSET_TRASHED,
	"asset.restored": ASSET_RESTORED,
	"asset.replaced": ASSET_REPLACED,
	"asset.retried": ASSET_RETRIED,
	"asset.review-requested": ASSET_REVIEW_REQUESTED,
	"asset.reported": ASSET_REPORTED,
	"asset.review-completed": ASSET_REVIEW_COMPLETED,
	"asset.hash-matched": ASSET_HASH_MATCHED,
	"asset.link-flagged": ASSET_LINK_FLAGGED,
	"usage.free-uploads-exhausted": USAGE_FREE_UPLOADS_EXHAUSTED,
	"usage.uploads-paused": USAGE_UPLOADS_PAUSED,
	"uploader.daily-limit-reached": UPLOADER_DAILY_LIMIT_REACHED,
	"author.status-changed": AUTHOR_STATUS_CHANGED,
	"author.signal-detected": AUTHOR_SIGNAL_DETECTED,
	"author.profile-changed": AUTHOR_PROFILE_CHANGED,
	"author.deleted": AUTHOR_DELETED,
	"post.created": POST_CREATED,
	"post.published": POST_PUBLISHED,
	"post.deleted": POST_DELETED,
	"post.removed": POST_REMOVED,
	"post.restored": POST_RESTORED,
	"post.featured": POST_FEATURED,
	"post.unfeatured": POST_UNFEATURED,
	"thread.closed": THREAD_CLOSED,
	"thread.reopened": THREAD_REOPENED,
	"discussion.import-completed": DISCUSSION_IMPORT_COMPLETED,
	"project.member-joined": PROJECT_MEMBER_JOINED,
	"project.member-removed": PROJECT_MEMBER_REMOVED,
	"project.member-left": PROJECT_MEMBER_LEFT,
	"project.member-role-changed": PROJECT_MEMBER_ROLE_CHANGED,
	"project.invitation-sent": PROJECT_INVITATION_SENT,
	"project.transferred": PROJECT_TRANSFERRED,
	"api-key.created": API_KEY_CREATED,
	"api-key.revoked": API_KEY_REVOKED,
	"api-key.deleted": API_KEY_DELETED,
	"connector.disabled": CONNECTOR_DISABLED,
	"connection.connected": CONNECTION_CONNECTED,
	"connection.disconnected": CONNECTION_DISCONNECTED,
	"connection.action-taken": CONNECTION_ACTION_TAKEN,
	"appeal.submitted": defineEventType({
		id: "appeal.submitted",
		name: msg("Appeal submitted"),
		description: msg("A moderation decision was appealed."),
		category: "moderation",
		severity: "low",
		notify: true,
		permission: "project:manage",
		fields: appealFields,
		example: {
			appealId: EXAMPLE_IDS.apl,
			subjectType: "post",
			subjectId: "post-1"
		}
	}),
	"appeal.resolved": defineEventType({
		id: "appeal.resolved",
		name: msg("Appeal resolved"),
		description: msg("A reviewer upheld or overturned a moderation decision."),
		category: "moderation",
		severity: "low",
		notify: true,
		permission: "project:manage",
		fields: {
			...appealFields,
			decision: field(() => zod.enum(["upheld", "overturned"]), {
				label: msg("Decision"),
				description: "The appeal outcome.",
				display: "enum",
				valueLabels: {
					upheld: msg("Upheld"),
					overturned: msg("Overturned")
				}
			}),
			action: field(() => zod.string(), {
				label: msg("Action"),
				description: "The final action for the customer's integration. For an appeal about an asset it is the asset's moderation status, such as `allowed`; for other subjects it is the action the customer defined for the decision, so it is not limited to a fixed set of values.",
				display: "code"
			}),
			appliedToAsset: field(() => zod.boolean(), {
				label: msg("Applied to asset"),
				description: "Whether CalmLens updated the linked asset.",
				display: "enum"
			})
		},
		example: {
			appealId: EXAMPLE_IDS.apl,
			subjectType: "post",
			subjectId: "post-1",
			decision: "overturned",
			action: "allowed",
			appliedToAsset: true
		}
	})
};
const EVENT_TYPES = Object.keys(EVENT_TYPE_INFO).filter((type) => !type.startsWith("appeal.") && EVENT_TYPE_INFO[type].enabled !== false);
const EVENT_TYPE_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(EVENT_TYPES));
Object.fromEntries(EVENT_TYPES.map((type) => [type, EVENT_TYPE_INFO[type].values]));
const getEventFactUrl = (fact) => {
	if (!fact.url || fact.url.includes("\\")) return void 0;
	if (fact.url.startsWith("/") && !fact.url.startsWith("//")) return fact.url;
	try {
		const url = new URL(fact.url);
		return url.protocol === "https:" || url.protocol === "http:" ? fact.url : void 0;
	} catch {
		return;
	}
};
const factUrl = /* @__PURE__ */ lazySchema(() => zod.string().refine((url) => getEventFactUrl({ url }) !== void 0, "Fact links must be app paths or HTTP(S) URLs").optional());
const factSchema = (key, value) => zod.strictObject({
	key: zod.literal(key),
	value: value.nonoptional(),
	url: factUrl
});
const EVENT_FACT_SCHEMAS = Object.fromEntries(EVENT_TYPES.map((type) => [type, /* @__PURE__ */ lazySchema(() => zod.array(zod.discriminatedUnion("key", [...Object.entries(EVENT_TYPE_INFO[type].fields).map(([key, definition]) => factSchema(eventFactKey(key), definition.schema)), factSchema("test", zod.boolean())])))]));
const EVENT_FACT_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.strictObject({
	key: zod.string(),
	value: zod.unknown().refine((value) => value !== void 0, "Facts require a value"),
	url: factUrl
}));
const EVENT_FACTS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.array(EVENT_FACT_SCHEMA));
/** Whether events of this type are about one asset, which their `resourceId` names. */
const isAssetEventType = (type) => type.startsWith("asset.");
const EVENT_RESOURCE_KIND_SCHEMA = zod.enum([
	"asset",
	"member",
	"api-key",
	"author",
	"post",
	"thread"
]);
/** The kind of resource events of `type` are about, or `null` for events about none. */
const getEventResourceKind = (type) => isAssetEventType(type) ? "asset" : EVENT_TYPE_INFO[type].resource ?? null;
// packages/shared/src/Event.ts
const buildEventFields = () => ({
	id: primaryIdField("evt").describe("Unique event ID"),
	projectId: idField("proj").describe("ID of the project the event belongs to"),
	userId: saneStringField().nullish().describe("ID of the user the event concerns in the portal, such as an asset's uploader"),
	actor: ACTOR_SCHEMA,
	type: EVENT_TYPE_SCHEMA.describe("Event type. See [Event types](/docs/api/events#event-types)."),
	severity: EVENT_SEVERITY_SCHEMA.describe("Default severity of the event type"),
	title: saneStringField().describe("Short human-readable summary"),
	description: saneStringField({ type: "large" }).nullish().describe("Longer human-readable explanation"),
	resourceId: saneStringField().nullish(),
	resourceExternalId: saneStringField().nullish(),
	resourceSequence: zod.number().int().positive().nullish(),
	facts: EVENT_FACTS_SCHEMA.describe("Registered event facts. See [Event facts](/docs/api/events#event-facts)."),
	notify: zod.boolean().nullish().describe("Whether the event triggers in-app notifications"),
	createdAt: createdAtField().describe("When the event was created, in milliseconds since the Unix epoch"),
	updatedAt: updatedAtField().describe("When the event was last updated, in milliseconds since the Unix epoch"),
	readAt: zod.number().int().nullish().describe("When the event was marked as read in the portal, in milliseconds since the Unix epoch")
});
let eventFields;
const getEventFields = () => eventFields ??= buildEventFields();
/**
* Fields the API doesn't send as stored: the portal's own (who caused the event and its in-app
* notification state), and the resource columns, sent as `resource`.
*/
const UNPUBLISHED_EVENT_FIELD_KEYS = [
	"userId",
	"notify",
	"updatedAt",
	"readAt",
	"resourceId",
	"resourceExternalId",
	"resourceSequence"
];
const EVENT_RESOURCE_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.strictObject({
	kind: EVENT_RESOURCE_KIND_SCHEMA.describe("What the event is about: `asset`, `member` (a membership of the project), `api-key`, `author`, `post` or `thread`"),
	id: saneStringField().describe("ID of the asset, membership, API key, author, discussion post or thread. A member who leaves and joins again has a new membership, with a new ID."),
	externalId: saneStringField().nullish().describe("For an asset: the asset's `externalId` when the event was recorded, or `null` when it had none. Omitted for other resource kinds."),
	sequence: zod.number().int().positive().describe("The event's place among the events about this resource: it increases with each later event about the same resource. Deliveries can arrive out of order, so store the highest `sequence` you have processed for each resource and ignore an event with a lower one. A retrieved asset's `sequence` is its latest event's.")
}).meta(metaStore([docPropertyInfo({
	description: "The resource an event is about, and the event's place in its sequence",
	namedType: "EventResource"
})])));
const buildPublicEventFields = () => {
	const { facts, createdAt, ...rest } = Object.fromEntries(Object.entries(getEventFields()).filter(([key]) => !UNPUBLISHED_EVENT_FIELD_KEYS.includes(key)));
	return {
		...rest,
		resource: EVENT_RESOURCE_SCHEMA.nullable().describe("The resource the event is about and the event's place in its sequence; null for events about none"),
		facts,
		createdAt
	};
};
let publicEventFields;
const getPublicEventFields = () => publicEventFields ??= buildPublicEventFields();
/** The resource a stored event is about, as the API sends it (`resource`). */
const getEventResource = (event) => {
	const kind = getEventResourceKind(event.type);
	if (!kind || !event.resourceId || !event.resourceSequence) return null;
	return kind === "asset" ? {
		kind,
		id: event.resourceId,
		externalId: event.resourceExternalId ?? null,
		sequence: event.resourceSequence
	} : {
		kind,
		id: event.resourceId,
		sequence: event.resourceSequence
	};
};
/** An event as `GET /events` lists it and webhooks deliver it. */
const PUBLIC_EVENT_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.strictObject(getPublicEventFields()).meta(metaStore([docPropertyInfo({
	description: "An event or alert in the system",
	namedType: "Event",
	example: {
		id: EXAMPLE_IDS.evt,
		projectId: EXAMPLE_IDS.proj,
		type: "asset.uploaded",
		severity: "low",
		title: "Product photo uploaded",
		actor: {
			type: "api-key",
			id: EXAMPLE_IDS.key
		},
		resource: {
			kind: "asset",
			id: EXAMPLE_IDS.asset,
			externalId: null,
			sequence: 1
		},
		facts: [
			{
				key: "asset-name",
				value: "product-photo.jpg"
			},
			{
				key: "asset-type",
				value: "image"
			},
			{
				key: "file-format",
				value: "jpg"
			}
		],
		createdAt: 17672256e5
	}
})])));
/** The event as the API lists it and webhooks deliver it: its public fields, in one shape. */
const toPublicEvent = (event) => ({
	id: event.id,
	projectId: event.projectId,
	actor: event.actor,
	type: event.type,
	severity: event.severity,
	title: event.title,
	description: event.description ?? null,
	resource: getEventResource(event),
	facts: event.facts,
	createdAt: event.createdAt
});
const typedEventVariant = (type) => zod.strictObject({
	...getPublicEventFields(),
	type: zod.literal(type).meta(metaStore([docPropertyInfo({ description: EVENT_TYPE_INFO[type].description })])),
	facts: EVENT_FACT_SCHEMAS[type]
}).meta(metaStore([docPropertyInfo({ description: `${EVENT_TYPE_INFO[type].name}: ${EVENT_TYPE_INFO[type].description}` })]));
/** An event whose `facts` is typed by its `type`. Used for the public events feed. */
const TYPED_EVENT_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.discriminatedUnion("type", EVENT_TYPES.map((type) => typedEventVariant(type))).meta(metaStore([docPropertyInfo({
	description: "An event; `facts` depends on `type`",
	namedType: "Event",
	example: {
		id: EXAMPLE_IDS.evt,
		projectId: EXAMPLE_IDS.proj,
		type: "asset.uploaded",
		severity: "low",
		title: "Product photo uploaded",
		actor: {
			type: "api-key",
			id: EXAMPLE_IDS.key
		},
		resource: {
			kind: "asset",
			id: EXAMPLE_IDS.asset,
			externalId: null,
			sequence: 1
		},
		facts: [
			{
				key: "asset-name",
				value: "product-photo.jpg"
			},
			{
				key: "asset-type",
				value: "image"
			},
			{
				key: "file-format",
				value: "jpg"
			}
		],
		createdAt: 17672256e5
	},
	docsSchema: PUBLIC_EVENT_SCHEMA
})])));
EVENT_TYPES.filter((type) => Object.values(EVENT_TYPE_INFO[type].fields).some((definition) => Boolean(definition.names)));
EXAMPLE_IDS.asset, EXAMPLE_IDS.mem, EXAMPLE_IDS.key, EXAMPLE_IDS.post, EXAMPLE_IDS.thr;
// packages/shared/src/WebhookPayload.ts
const WEBHOOK_DELIVERY_HEADER = "x-calmlens-delivery";
const WEBHOOK_TIMESTAMP_HEADER = "x-calmlens-timestamp";
const WEBHOOK_SIGNATURE_HEADER = "x-calmlens-signature";
/** Receivers reject deliveries whose timestamp is further than this from their clock. */
const WEBHOOK_SIGNATURE_TOLERANCE_SECONDS = 300;
/** The webhook body: the event, exactly as `GET /events` lists it, with `facts` typed by `type`. */
const WEBHOOK_EVENT_PAYLOAD_SCHEMA = /* @__PURE__ */ lazySchema(() => TYPED_EVENT_SCHEMA);
/** The body CalmLens sends for an event (its public fields; see `toPublicEvent`). */
const toWebhookEventPayload = (event) => toPublicEvent(event);
/** `v1=<hex HMAC-SHA256 of "<timestamp>.<body>">`, the `x-calmlens-signature` header value. */
const createWebhookSignatureHeader = async (secret, timestampSeconds, body) => `v1=${await hmacSha256Hex(secret, `${timestampSeconds}.${body}`)}`;
/** Headers for one signed delivery of `payload`. */
const createWebhookHeaders = async (options) => {
	const timestamp = options.timestampSeconds ?? Math.floor(Date.now() / 1e3);
	return {
		"content-type": "application/json",
		[WEBHOOK_DELIVERY_HEADER]: options.deliveryId,
		[WEBHOOK_TIMESTAMP_HEADER]: String(timestamp),
		[WEBHOOK_SIGNATURE_HEADER]: await createWebhookSignatureHeader(options.secret, timestamp, options.payload)
	};
};
export { WEBHOOK_DELIVERY_HEADER, WEBHOOK_EVENT_PAYLOAD_SCHEMA, WEBHOOK_SIGNATURE_HEADER, WEBHOOK_SIGNATURE_TOLERANCE_SECONDS, WEBHOOK_TIMESTAMP_HEADER, createWebhookHeaders, toWebhookEventPayload };
