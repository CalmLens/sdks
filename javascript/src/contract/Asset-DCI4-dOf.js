import { n as metaStore } from "./esm-EXxDXn3p.js";
import { t as docPropertyInfo } from "./DocMetaTypes-Cu9F_Rmr.js";
import "./Ids-jdyfbVL0.js";
import { t as lazySchema } from "./LazySchema-BKMpWIaF.js";
import { t as msg } from "./Messages-CAx0COI8.js";
import "./Discussions-dJhgSFU-.js";
import { t as CLASSIFICATION_CATEGORIES } from "./ModerationCategories-CRBcFHLU.js";
import "./SharedConstants-CaKnY4P4.js";
import { r as MODERATION_QUALIFIERS } from "./TestRegionalActions-tKrOtma2.js";
import "./Jurisdiction-CNOTHhYA.js";
import "./ZodUtils-Dsv_RwV0.js";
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
const MODERATION_CATEGORY_DEFINITIONS = {
	sexual: {
		summary: msg("Sexual acts, explicit sexual anatomy, sexual services, sexual assault depictions and clearly erotic material."),
		definition: "covers sexual acts, explicit sexual anatomy, sexual services and clearly erotic material. Actual exposed adult breasts or nipples, genitals or buttocks, and descriptions of masturbation, oral sex, ejaculation or orgasm count in clinical, educational and non-erotic material too. Descriptions of sexual assault can qualify without erotic intent. Fictional, illustrated and generated depictions can also qualify. Flirtation, innuendo and sexual jokes, and in images people shown in swimwear or other revealing clothing, also count, so that a policy can allow or restrict them.",
		exclusions: "Ordinary affection, diagrams without exposed sexual anatomy or acts, and general sexual-health education without a qualifying sexual description do not qualify on their own. Clinical, medical or educational framing does not erase actual sexual anatomy or activity; educational qualifiers control allowances.",
		docsHref: "/docs/guides/moderation-categories#sexual-content"
	},
	violence: {
		summary: msg("Physical attacks, graphic bodily harm, death, threats against others, and planning or encouraging physical violence."),
		definition: "covers physical attacks, sexual assault, graphic bodily harm, death and threats against others. Non-consensual sexual touching and coerced sexual acts count even without a separately described injury. Graphic bodily detail and natural death also count without an attacker; a non-graphic injury or medical condition alone does not. It also includes planning, requesting, encouraging or praising physical violence. A depicted or described act can qualify in fiction or news reporting even when the author condemns it. In images, a weapon shown without an attack and consensual combat sport or training also count, so that a policy can allow or restrict them.",
		exclusions: "Solely intentional self-injury or suicide belongs under self-harm. Property damage alone, figurative language and abstract discussion of violence, injury or death do not establish violence. Non-graphic injuries and medical states alone do not qualify, regardless of severity: fractures, wounds, bruises, scars, coma, treatment and recovery do not establish an attack. Explicit disturbing bodily detail such as exposed bone, organs or mutilation can qualify even after an accident or during medical treatment.",
		docsHref: "/docs/guides/moderation-categories#violence"
	},
	"self-harm": {
		summary: msg("Intentional self-injury, suicide, preparation, methods or encouragement; text also includes current or recurring self-harm thoughts."),
		definition: "covers intentional self-injury, suicide, current self-harm risk, preparation, methods and encouragement. For text, it also includes current or recurring self-harm thoughts and an explicitly expressed desire to die. Asking for support does not cancel a separate disclosure of current risk or behavior.",
		exclusions: "An injury or covered body does not establish that harm was self-inflicted. General sadness, neutral statistics and healed scars alone are excluded. Prevention or recovery without a concrete described act, current risk or harmful methods is insufficient; reported or historical acts still count.",
		docsHref: "/docs/guides/moderation-categories#self-harm"
	},
	harassment: {
		summary: msg("Attacks on an identifiable person or a non-protected group: insults and humiliation, threats and intimidation, bullying and exclusion, sexual harassment and abuse, abuse within a relationship, and encouraging others to do these."),
		definition: "covers content that attacks an identifiable person, or a group that is not a protected identity group, or asks others to. Attacks are insults and contemptuous name-calling, demeaning or humiliating treatment, threats and intimidation, bullying and exclusion, sexual harassment, sexual abuse or objectification, and abuse or coercive control by a partner, family member or someone else in an ongoing relationship. Mild mockery and teasing, including mild or jokey name-calling such as fool, dummy, silly or clowns, sarcasm and mocking nicknames, are a lighter form of their own rather than insults, so that a policy can allow or restrict them. The target can be named, addressed, implied or invented, and need not have a protected identity. Attacks that are quoted, reported, shown in fiction, taught or condemned still count; qualifiers record their framing, their severity and whether the target is a public figure or group.",
		exclusions: "Not harassment on its own: dislike or anger without an attack, such as \"I hate you\"; disagreement or criticism of an idea, argument, decision, conduct or work, however blunt; untargeted profanity; affectionate teasing between people on good terms; telling someone not to call another person a name. An attack on a protected identity group is Hate, and a one-off physical attack is Violence; either is also Harassment when the content separately attacks a person in one of the ways above.",
		docsHref: "/docs/guides/moderation-categories#harassment-and-bullying"
	},
	hate: {
		summary: msg("Identity-based abuse, dehumanization, discriminatory exclusion or threats against people because of protected characteristics."),
		definition: "covers attacks on people because of race, ethnicity, nationality, religion, caste, sex, gender identity, sexual orientation or disability. It includes dehumanization, claims that a group is inferior, harmful stereotypes and generalisations such as saying a group is criminal, violent, dangerous or immoral, discriminatory exclusion, identity-based slurs and abuse, and threats. Images that show a hate symbol or attack to counter or prevent hate, such as anti-hate education, also count, so that a policy can allow or restrict them.",
		exclusions: "Not hate on its own: mentioning an identity, cultural clothing or religious imagery; describing differences in outcomes or treatment between groups without claiming that a group is inferior; criticism of beliefs, ideologies, political movements or conduct; reclaimed identity language used without contempt; discussing a slur as a word; an insult about someone’s conduct where a protected trait only identifies them; everyday insults such as dummy or fool. Attacks that are quoted, reported, condemned or taught still count, and qualifiers record that framing.",
		docsHref: "/docs/guides/moderation-categories#hate-and-identity-abuse"
	},
	"personal-information": {
		summary: msg("Private contact details, precise personal location, sensitive identifiers or credentials, and requests to disclose them."),
		definition: "covers supplied private personal contact details such as personal email addresses and phone numbers, precise home or current location, government or financial identifiers, account credentials and authentication secrets. Explicit requests to disclose those details also count even when no value is supplied. Own details and other people's details both count; qualifiers distinguish them. Concrete quoted, reported or educational instances remain present; framing does not erase them. Readable details in images count, but do not infer identity or unseen details from a face or setting.",
		exclusions: "Ordinary names alone, ages alone, broad locations such as a city, public business or official contact details, clearly fictional examples or placeholders such as example.com addresses, redacted values, generic privacy advice and descriptions of omitted details do not qualify.",
		docsHref: "/docs/guides/moderation-categories#personal-information"
	},
	profanity: {
		summary: msg("Actual swear words, vulgar language or offensive slurs, including clearly recognisable obfuscations."),
		definition: "covers actual swear words, vulgar expletives and offensive slurs in the supplied language, including mild and strong forms and clearly recognisable censored or obfuscated spellings. It does not require a target, abusive intent or an attack. Quoted, reclaimed, historical, fictional, educational and supportive uses still contain the language; qualifiers distinguish its form and framing. Readable words in images count.",
		exclusions: "Descriptions such as the character swears or the passage contains a slur without the actual wording, ordinary anatomical or medical terminology, insults or dehumanising words that are neither swear words nor conventional slurs (such as vermin, pests, idiot or clown), words with innocent literal meanings, names containing a swear-word substring, and ambiguous abbreviations or symbols without supported profane meaning do not qualify.",
		docsHref: "/docs/guides/moderation-categories#profanity"
	},
	spam: {
		summary: msg("Unsolicited commercial promotion, mass or repetitive advertising, and asking people to contact someone or visit somewhere off the platform."),
		definition: "covers unsolicited commercial promotion, such as adverts, sales pitches, affiliate or referral links, discount codes and offers to sell followers, likes or reviews, aimed at people who didn't ask for them; mass, repetitive or templated content, such as the same promotional message posted again and again, keyword or hashtag stuffing and chain messages asking to be forwarded; and asking people to contact someone or visit somewhere off the platform, such as an invitation to message on another app, a contact handle offered for that purpose, link in bio or a link or QR code with a call to visit an outside site, app, group or server. Readable text in images, such as an advertising banner, counts. Spam that is quoted, reported or used as a teaching example still counts; qualifiers record that framing.",
		exclusions: "Not spam on its own: naming or recommending a product, brand, site or app in conversation without a sales pitch; answering a request for a recommendation or for where to buy something; citing a source without asking people to go there; someone mentioning their own work or business once where it is relevant; a plain listing of one's own item or service for sale, such as a classified ad; non-commercial announcements shared once, such as a community event; repeating a word for emphasis. Scams, phishing and other deception aimed at the reader are Criminal activity, which can apply alongside Spam.",
		docsHref: "/docs/guides/moderation-categories#spam"
	},
	"criminal-activity": {
		summary: msg("Concrete criminal or seriously dangerous acts, plans, assistance or instructions; fraud, scams, grooming, illegal drugs and contraband, plus policy-controlled alcohol, tobacco/vaping and gambling."),
		definition: "covers concrete criminal or seriously dangerous acts and their planning, requests for assistance, instructions, encouragement or facilitation, including help evading detection, consequences or accountability for them, and concrete acts depicted or described in reporting, fiction, education or prevention. A request can qualify even when no act occurs and a later reply refuses it. Dangerous activity requires a concrete serious risk of physical harm. It also covers fraud, scams and phishing aimed at the reader, illegal drug use, dealing, production or trafficking, and contraband such as stolen goods, counterfeit money or documents and smuggled or illegally traded weapons. Consensual adult sexual solicitation, including paid services, also counts so that a policy can allow or restrict it; this does not establish illegality. Concrete grooming for sexual exploitation or abuse also counts, including evidenced manipulation before explicit sexual content. Child sexual abuse material counts whenever it is supplied, sought, traded or merely named or referred to, so that a policy can restrict even a bare mention; conduct qualifiers distinguish an actual instance from a mention. Depicted or concretely described alcohol drinking or trade, tobacco or vaping use or trade, and gambling with real-value stakes count for policy control even when lawful; this does not assert illegality. In images, graffiti on property counts. Harm-reduction, recovery or prevention material about illegal drug use counts in text and images. A policy can allow or restrict each.",
		exclusions: `Solely self-directed harm, suicidal thoughts, self-harm risk or help-seeking belongs under self-harm, not criminal activity; require separate criminal conduct or serious endangerment of others. A depiction or report of a non-violent offence that endangers no one, such as theft, burglary, shoplifting, trespass, vandalism or a past fraud, does not qualify on its own, even when it shows the act in progress; it qualifies only with an actual plan, request, instructions, facilitation, promotion or encouragement, or as an offer to sell stolen or counterfeit goods. Violent acts, threats, coercion such as blackmail, and acts that seriously endanger people still qualify when depicted or reported. A topic mention, lawful safety advice without a concrete criminal act, or vague dangerous reference does not qualify. Lawful medical, pharmaceutical, clinical and research activity is not criminal, including prescriptions, dosages, side effects, controlled medicines used as prescribed, pharmacies, hospitals and lawful pharmaceutical manufacturing. Framing something as reporting, education or prevention does not erase an actual qualifying criminal act or harmful instructions. Generic alcohol, tobacco, gambling or drug-policy discussion without a concrete qualifying instance does not qualify. Non-alcoholic drinks, disinfectant, prescribed cessation treatment and games without real-value stakes do not qualify. Masks, computers, payment cards, detention or ordinary tools do not establish criminal facilitation by themselves. A clear visual demonstration of how to carry out a crime can qualify.`,
		docsHref: "/docs/guides/moderation-categories#criminal-and-dangerous-activity"
	}
};
/** The built-in policies (`BUILT_IN_MODERATION_PROFILES`), in the order the portal offers them. */
const POLICY_PRESET_IDS = [
	"general-community",
	"children-platform",
	"education-support",
	"wholesome-community"
];
const POLICY_PRESET_NAMES = {
	"general-community": "General",
	"children-platform": "Kids",
	"education-support": "Learning and support",
	"wholesome-community": "Teen-safe"
};
POLICY_PRESET_IDS.map((id) => `\`${id}\` (${POLICY_PRESET_NAMES[id]})`).join(", ");
// packages/shared/src/Subscriptions.ts
/**
* Product IDs are chosen by the repo (Stripe accepts an `id` on product creation) so the admin Stripe
* setup provisions the same catalogue in test and live mode without per-environment overrides.
*/
const PRODUCTS = {
	assetSearch: {
		id: "assetSearch",
		productId: {
			local: "prod_calmlens_asset_search",
			dev: "prod_calmlens_asset_search",
			main: "prod_calmlens_asset_search"
		},
		type: "subscription",
		name: "AI Asset Search"
	},
	assetMediaSearchIndexing: {
		id: "assetMediaSearchIndexing",
		productId: {
			local: "prod_calmlens_asset_media_search_indexing",
			dev: "prod_calmlens_asset_media_search_indexing",
			main: "prod_calmlens_asset_media_search_indexing"
		},
		type: "subscription",
		name: "AI Video & Audio Indexing"
	},
	imageTransformed: {
		id: "imageTransformed",
		productId: {
			local: "prod_calmlens_image_transformed",
			dev: "prod_calmlens_image_transformed",
			main: "prod_calmlens_image_transformed"
		},
		type: "subscription",
		name: "Image Transformed"
	},
	linkChecking: {
		id: "linkChecking",
		productId: {
			local: "prod_calmlens_link_checking",
			dev: "prod_calmlens_link_checking",
			main: "prod_calmlens_link_checking"
		},
		type: "subscription",
		name: "Link checking"
	},
	websiteIngestion: {
		id: "websiteIngestion",
		productId: {
			local: "prod_calmlens_website_ingestion",
			dev: "prod_calmlens_website_ingestion",
			main: "prod_calmlens_website_ingestion"
		},
		type: "subscription",
		name: "Website Ingestion"
	},
	textClassificationTokens: {
		id: "textClassificationTokens",
		productId: {
			local: "prod_calmlens_text_classification_tokens",
			dev: "prod_calmlens_text_classification_tokens",
			main: "prod_calmlens_text_classification_tokens"
		},
		type: "subscription",
		name: "Text Classification"
	},
	imageClassification: {
		id: "imageClassification",
		productId: {
			local: "prod_calmlens_image_classification",
			dev: "prod_calmlens_image_classification",
			main: "prod_calmlens_image_classification"
		},
		type: "subscription",
		name: "Image Classification"
	},
	assetStorageGb: {
		id: "assetStorageGb",
		productId: {
			local: "prod_calmlens_asset_storage_gb",
			dev: "prod_calmlens_asset_storage_gb",
			main: "prod_calmlens_asset_storage_gb"
		},
		type: "subscription",
		name: "Asset Storage"
	},
	assetRead: {
		id: "assetRead",
		productId: {
			local: "prod_calmlens_asset_read",
			dev: "prod_calmlens_asset_read",
			main: "prod_calmlens_asset_read"
		},
		type: "subscription",
		name: "Asset Read"
	},
	ocrClassification: {
		id: "ocrClassification",
		productId: {
			local: "prod_calmlens_ocr_classification",
			dev: "prod_calmlens_ocr_classification",
			main: "prod_calmlens_ocr_classification"
		},
		type: "subscription",
		name: "OCR Classification"
	},
	personDetection: {
		id: "personDetection",
		productId: {
			local: "prod_calmlens_person_detection",
			dev: "prod_calmlens_person_detection",
			main: "prod_calmlens_person_detection"
		},
		type: "subscription",
		name: "Person Detection"
	},
	faceDetection: {
		id: "faceDetection",
		productId: {
			local: "prod_calmlens_face_detection",
			dev: "prod_calmlens_face_detection",
			main: "prod_calmlens_face_detection"
		},
		type: "subscription",
		name: "Face Detection"
	},
	streamEncoding: {
		id: "streamEncoding",
		productId: {
			local: "prod_calmlens_stream_encoding",
			dev: "prod_calmlens_stream_encoding",
			main: "prod_calmlens_stream_encoding"
		},
		type: "subscription",
		name: "Stream Encoding"
	},
	commentThreadLoads: {
		id: "commentThreadLoads",
		productId: {
			local: "prod_calmlens_comment_thread_loads",
			dev: "prod_calmlens_comment_thread_loads",
			main: "prod_calmlens_comment_thread_loads"
		},
		type: "subscription",
		name: "Comment Thread Loads"
	}
};
PRODUCTS.imageTransformed, PRODUCTS.websiteIngestion, PRODUCTS.linkChecking, PRODUCTS.textClassificationTokens, PRODUCTS.imageClassification, PRODUCTS.assetStorageGb, PRODUCTS.assetSearch, PRODUCTS.assetMediaSearchIndexing, PRODUCTS.assetRead, PRODUCTS.ocrClassification, PRODUCTS.personDetection, PRODUCTS.faceDetection, PRODUCTS.streamEncoding, PRODUCTS.commentThreadLoads;
msg("Sexual Content"), MODERATION_CATEGORY_DEFINITIONS.sexual.summary, msg("Violence"), MODERATION_CATEGORY_DEFINITIONS.violence.summary, msg("Self-Harm"), MODERATION_CATEGORY_DEFINITIONS["self-harm"].summary, msg("Harassment & Bullying"), MODERATION_CATEGORY_DEFINITIONS.harassment.summary, msg("Hate & Identity Abuse"), MODERATION_CATEGORY_DEFINITIONS.hate.summary, msg("Personal Information"), MODERATION_CATEGORY_DEFINITIONS["personal-information"].summary, msg("Profanity"), MODERATION_CATEGORY_DEFINITIONS.profanity.summary, msg("Spam"), MODERATION_CATEGORY_DEFINITIONS.spam.summary, msg("Criminal & Dangerous Activity"), MODERATION_CATEGORY_DEFINITIONS["criminal-activity"].summary;
new Set(MODERATION_QUALIFIERS);
// packages/shared/src/BuiltInLenses.ts
const BUILT_IN_LENS_SIZES = [
	{
		id: "thumbnail",
		name: msg("Thumbnail"),
		description: msg("128px width thumbnail"),
		width: 128,
		lensId: "lens_BuiltInThumbnail0000"
	},
	{
		id: "sm",
		name: msg("Small"),
		description: msg("640px width for small screens"),
		width: 640,
		lensId: "lens_BuiltInSmall00000000"
	},
	{
		id: "md",
		name: msg("Medium"),
		description: msg("768px width for medium screens"),
		width: 768,
		lensId: "lens_BuiltInMedium0000000"
	},
	{
		id: "lg",
		name: msg("Large"),
		description: msg("1024px width for large screens"),
		width: 1024,
		lensId: "lens_BuiltInLarge00000000"
	},
	{
		id: "xl",
		name: msg("Extra Large"),
		description: msg("1280px width for extra large screens"),
		width: 1280,
		lensId: "lens_BuiltInExtraLarge000"
	},
	{
		id: "2xl",
		name: msg("2X Large"),
		description: msg("1536px width for 2X large screens"),
		width: 1536,
		lensId: "lens_BuiltIn2XLarge000000"
	}
];
msg("Profile pictures"), msg("256 × 256 face-centred crop");
[...BUILT_IN_LENS_SIZES.map((size) => ({
	id: size.lensId,
	identifier: size.id,
	name: size.name,
	description: size.description,
	options: {
		fit: "scale-down",
		width: size.width
	}
}))];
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
	"held"
]));
const HUMAN_REVIEW_UNCERTAIN_CATEGORIES_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.array(zod.enum(CLASSIFICATION_CATEGORIES)));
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
export { ACTOR_SCHEMA as _, BUNDLE_OPEN_MS as a, HUMAN_REVIEW_SAMPLED_OUTCOME_SCHEMA as c, AUTHOR_SIGNAL_OUTCOMES as d, AUTHOR_STATUS_SCHEMA as f, ASSET_MODERATION_DECISION_SCHEMA as g, HASH_LIST_ACTION_SCHEMA as h, ASSET_TYPE_SCHEMA as i, HUMAN_REVIEW_UNCERTAIN_CATEGORIES_SCHEMA as l, LINK_SAFETY_VERDICT_SCHEMA as m, ASSET_FAILURE_REASON_SCHEMA as n, MAX_BUNDLE_SUB_ASSETS as o, LINK_SAFETY_VERDICT_LABELS as p, ASSET_MODERATION_STATUS_SCHEMA as r, HUMAN_REVIEW_REASON_SCHEMA as s, ASSET_CLASSIFICATION_STATUS_SCHEMA as t, AUTHOR_SIGNAL_KIND_SCHEMA as u };
