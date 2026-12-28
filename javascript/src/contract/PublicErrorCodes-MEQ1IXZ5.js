// node_modules/sendable-error/esm/Consts.js
const SENDABLE_ERROR_INSTANCE_SYMBOL = "__isSendableError";
// node_modules/sendable-error/esm/Utils.js
const isSendableError = (error) => {
	if (!error || typeof error !== "object") return false;
	return Boolean(error[SENDABLE_ERROR_INSTANCE_SYMBOL]);
};
// node_modules/sendable-error/esm/ErrorCode.js
var ErrorCode = class ErrorCode {
	properties;
	static DEFAULT_CODE = new ErrorCode({
		id: "misc/internal-error",
		defaultMessage: "An internal error occurred"
	});
	prefix;
	constructor(properties) {
		this.properties = properties;
		if (properties.id.split("/").length !== 2) console.error(`[sendable-error] Invalid error code '${properties.id}' provided, must be of form 'prefix/descriptive-name'`);
		this.prefix = properties.id.split("/")[0];
	}
	getDefaultMessage() {
		return this.properties.defaultMessage;
	}
	getId() {
		return this.properties.id;
	}
	/**
	* Does this error have this code?
	*/
	is(error) {
		if (isSendableError(error)) return error.getCode().getId() === this.getId();
		return false;
	}
	/**
	* Extends an existing error code
	*/
	extend(properties) {
		const code = new ErrorCode(properties);
		if (code.prefix !== this.prefix) console.error("[sendable-error] Extension doesn't share same prefix, this doesn't seem right", {
			originalPrefix: this.prefix,
			newPrefix: code.prefix
		});
		return code;
	}
	static get(error) {
		return isSendableError(error) ? error.getCode() : ErrorCode.DEFAULT_CODE;
	}
	getStatus() {
		return this.properties.status;
	}
	toString() {
		return this.getId();
	}
};
// node_modules/sendable-error/esm/Logging.js
const defaultErrorLogger = (options) => {
	const { message, error, info } = options;
	const stackLines = error.stack?.split("\n").slice(1).join("\n");
	console.error(`SendableError - ${message} ${JSON.stringify(info || {})}${stackLines ? `\n${stackLines}` : ""}`);
	const cause = error.cause;
	if (cause && cause instanceof Error) defaultErrorLogger({
		...options,
		message: `Caused by: ${cause.message}`,
		error: cause,
		errorInfo: {}
	});
};
let currentLogger = defaultErrorLogger;
const getErrorLogger = () => {
	return currentLogger;
};
// node_modules/sendable-error/esm/SendableError.js
const DEFAULT_STATUS = 500;
function hashString(str) {
	let h = 2166136261;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h += (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24);
	}
	return h >>> 0;
}
/**
* Transforms an error into a deterministic error identifier to enable easy log searching
*/
const getTraceId = (error) => {
	const bytes = new Array(16).fill(0).map((_, i) => {
		return hashString(`${error.stack}${i}`) & 255;
	});
	bytes[6] = bytes[6] & 15 | 64;
	bytes[8] = bytes[8] & 63 | 128;
	return [...bytes].map((b, i) => {
		const s = b.toString(16).padStart(2, "0");
		return [
			4,
			6,
			8,
			10
		].includes(i) ? `-${s}` : s;
	}).join("");
};
const DEFAULT_PROPERTIES = { code: ErrorCode.DEFAULT_CODE };
const resolveCode = (code) => {
	if (code instanceof ErrorCode) return code;
	if (typeof code === "string") return new ErrorCode({
		id: code,
		defaultMessage: code
	});
	return ErrorCode.DEFAULT_CODE;
};
const resolvePublic = (publicOptions) => {
	if (publicOptions === void 0) return;
	if (typeof publicOptions === "boolean") return { enabled: publicOptions };
	return {
		...publicOptions,
		code: publicOptions?.code ? resolveCode(publicOptions.code) : void 0
	};
};
const CONSTRUCTOR_MESSAGE = "__$$sendable-error-message__";
Object.defineProperty(class SendableError extends Error {
	[SENDABLE_ERROR_INSTANCE_SYMBOL] = true;
	properties;
	state;
	static is(error) {
		return isSendableError(error);
	}
	static of(error, options) {
		let result;
		let resolvedOptions = options ?? {};
		if (isSendableError(error)) {
			result = error;
			if (resolvedOptions?.code && !resolvedOptions?.message) resolvedOptions = {
				message: resolveCode(resolvedOptions.code).getDefaultMessage(),
				...resolvedOptions
			};
		} else if (error instanceof Error) {
			const copiedError = new Error(error.message);
			copiedError.stack = error.stack;
			Object.setPrototypeOf(copiedError, SendableError.prototype);
			result = copiedError;
			resolvedOptions = {
				code: ErrorCode.DEFAULT_CODE,
				message: error.message,
				cause: error.cause,
				...resolvedOptions
			};
		} else {
			const sendableError = new SendableError({
				...resolvedOptions,
				message: typeof error === "string" ? error : typeof error?.message === "string" ? error.message : JSON.stringify(error)
			});
			Object.defineProperty(sendableError, "stack", { get: () => void 0 });
			return sendableError;
		}
		result.init(resolvedOptions);
		return result;
	}
	constructor(options) {
		super(CONSTRUCTOR_MESSAGE);
		this.init(options);
	}
	overrideProperty(name, value) {
		if (Object.getOwnPropertyDescriptor(this, name)?.configurable === false) try {
			this[name] = value;
		} catch {}
		else Object.defineProperty(this, name, {
			value,
			configurable: true
		});
	}
	init(options) {
		let resolvedPublic;
		if (typeof options?.public !== "undefined") resolvedPublic = resolvePublic(options.public);
		if (!this.properties) {
			const code = resolveCode(options?.code);
			let message = options?.message;
			if (!message) message = code.getDefaultMessage();
			this.properties = {
				...DEFAULT_PROPERTIES,
				...options,
				public: resolvedPublic,
				message,
				code
			};
		} else {
			Object.assign(this.properties, options);
			if (resolvedPublic !== void 0) this.properties.public = resolvedPublic;
		}
		this.state = {
			logged: false,
			traceId: getTraceId(this)
		};
		this.overrideProperty("code", this.getCode());
		this.overrideProperty("message", this.getMessage());
		this.overrideProperty("cause", this.getCause());
		this.overrideProperty("stack", this.getStack());
		this[SENDABLE_ERROR_INSTANCE_SYMBOL] = true;
	}
	getStack() {
		return this.stack?.replace(CONSTRUCTOR_MESSAGE, this.getMessage());
	}
	getCause() {
		return this.properties.cause;
	}
	getCode() {
		return this.properties.code || ErrorCode.DEFAULT_CODE;
	}
	getMessage() {
		return this.properties.message || this.getCode().getDefaultMessage() || "An unknown error occurred";
	}
	isPublic() {
		return Boolean(this.properties.public?.enabled);
	}
	toResponse(options) {
		const response = Response.json(this.toResponseBody(options), { status: this.getStatus() });
		response.cause = this;
		return response;
	}
	toResponseBody(options) {
		const responsePublic = resolvePublic(options?.public) ?? this.properties.public ?? resolvePublic(options?.defaultPublic);
		const isPublic = responsePublic?.enabled;
		return {
			code: isPublic ? (responsePublic?.code ?? this.getCode()).getId() : ErrorCode.DEFAULT_CODE.getId(),
			message: isPublic ? responsePublic?.message ?? this.message : ErrorCode.DEFAULT_CODE.getDefaultMessage(),
			traceId: this.state.traceId,
			details: {
				...isPublic && this.properties.details,
				...options?.details
			}
		};
	}
	getStatus() {
		return this.properties.status ?? this.getCode().getStatus() ?? DEFAULT_STATUS;
	}
	getDetails() {
		return this.properties.details;
	}
	get details() {
		return this.properties.details;
	}
	getTraceId() {
		return this.state.traceId;
	}
	/**
	* Sends the error (if a response wasn't already sent) & logs if it wasn't already logged
	*/
	send(res, options) {
		this.logIfUnlogged();
		res.cause = this;
		if (!res.headersSent) {
			if (typeof res.status === "function") res.status(this.getStatus());
			res.send(this.toResponseBody(options));
		}
		return this;
	}
	logIfUnlogged(options) {
		if (!this.state.logged) this.log(options);
	}
	/**
	* Log out info on error
	*/
	log(options) {
		this.state.logged = true;
		/**const computedOptions = {
		...this.computedOptions,
		...(options || {}),
		};**/
		const traceId = this.getTraceId();
		const loggedMessage = options?.message || this.getMessage();
		const providedInfo = Object.assign({}, this.properties.details, options?.info);
		const errorInfo = {
			traceId,
			code: this.getCode().getId()
		};
		const computedInfo = Object.assign({}, errorInfo, providedInfo);
		getErrorLogger()({
			message: loggedMessage,
			error: this,
			info: computedInfo,
			errorInfo,
			providedInfo
		});
		return this;
	}
}, "name", { value: "SendableError" });
ErrorCode.DEFAULT_CODE;
// packages/shared/src/PublicErrorCodes.ts
const PUBLIC_ERROR_CODES = {
	VIEWER_CLAIMS_INVALID: new ErrorCode({
		id: "viewer-claims/invalid",
		defaultMessage: "Supply a viewerClaims object with an optional region and boolean ageConfirmed.",
		status: 400
	}),
	VIEWER_AGE_CONFIRMATION_REQUIRED: new ErrorCode({
		id: "viewer/age-confirmation-required",
		defaultMessage: "Your application has not confirmed age-restricted delivery for this viewer.",
		status: 403
	}),
	VIEWER_REGION_INVALID: new ErrorCode({
		id: "viewer-region/invalid",
		defaultMessage: "Supply the viewer's ISO country code, such as DE or GB.",
		status: 400
	}),
	VIEWER_REGION_REQUIRED: new ErrorCode({
		id: "viewer/region-required",
		defaultMessage: "Supply the viewer region when regional delivery controls apply.",
		status: 403
	}),
	ASSET_REGIONAL_EVIDENCE_REQUIRED: new ErrorCode({
		id: "asset/regional-evidence-required",
		defaultMessage: "This asset lacks the moderation evidence a rule in the viewer's jurisdiction needs.",
		status: 403
	}),
	SIGNED_URL_EXPIRED: new ErrorCode({
		id: "signed-url/expired",
		defaultMessage: "The signed URL has expired. Create a new one on your server.",
		status: 403
	}),
	SIGNED_URL_INVALID: new ErrorCode({
		id: "signed-url/invalid",
		defaultMessage: "The signed asset URL's grant wasn't signed for this project, or was changed after signing. Use the URL as created, adding only resources, selectors and viewer claims.",
		status: 403
	}),
	SIGNED_URL_SIGNER_CANNOT_SHARE: new ErrorCode({
		id: "signed-url/signer-cannot-share",
		defaultMessage: "The API key that signed this URL can't share the asset: serving a signed URL needs the signing key's `assets:share` permission in the asset's folder. Sign it with a key that has that permission.",
		status: 403
	}),
	SIGNED_URL_NOT_GRANTED: new ErrorCode({
		id: "signed-url/not-granted",
		defaultMessage: "This signed asset URL doesn't grant what the request asks for: the original file needs a URL signed for the original resource, a lens grant serves only that lens's rendered and preview files and its stream, without overlays of the URL's own, and a transform grant serves only its signed resource and transform options. Sign a URL for what you serve.",
		status: 403
	}),
	VALIDATION_INVALID_REQUEST: new ErrorCode({
		id: "validation/invalid-request",
		defaultMessage: "The request's parameters, query or body are invalid. details.issues lists each problem, with its path and issue code.",
		status: 400
	}),
	VALIDATION_INVALID_TYPE: new ErrorCode({
		id: "validation/invalid-type",
		defaultMessage: "Issue code in details.issues: a field has the wrong type.",
		status: 400
	}),
	VALIDATION_TOO_SMALL: new ErrorCode({
		id: "validation/too-small",
		defaultMessage: "Issue code in details.issues: a value is below its minimum.",
		status: 400
	}),
	VALIDATION_TOO_BIG: new ErrorCode({
		id: "validation/too-big",
		defaultMessage: "Issue code in details.issues: a value is above its maximum.",
		status: 400
	}),
	VALIDATION_INVALID_FORMAT: new ErrorCode({
		id: "validation/invalid-format",
		defaultMessage: "Issue code in details.issues: a string is not in the required format, such as an ID or URL.",
		status: 400
	}),
	VALIDATION_INVALID_VALUE: new ErrorCode({
		id: "validation/invalid-value",
		defaultMessage: "Issue code in details.issues: a field has a value it cannot take.",
		status: 400
	}),
	VALIDATION_UNKNOWN_FIELD: new ErrorCode({
		id: "validation/unknown-field",
		defaultMessage: "Issue code in details.issues: the request has a field this endpoint does not accept.",
		status: 400
	}),
	REQUEST_UNSUPPORTED_CONTENT_TYPE: new ErrorCode({
		id: "request/unsupported-content-type",
		defaultMessage: "Send the request body as application/json.",
		status: 415
	}),
	FILTER_INVALID: new ErrorCode({
		id: "filter/invalid",
		defaultMessage: "The filter has invalid syntax or names a field that can't be filtered.",
		status: 400
	}),
	ORDERING_UNSUPPORTED_FIELD: new ErrorCode({
		id: "ordering/unsupported-field",
		defaultMessage: "The list cannot be ordered by this field.",
		status: 400
	}),
	REQUEST_ROUTE_NOT_FOUND: new ErrorCode({
		id: "request/route-not-found",
		defaultMessage: "No endpoint matches this method and path.",
		status: 404
	}),
	SERVER_INTERNAL_ERROR: new ErrorCode({
		id: "server/internal-error",
		defaultMessage: "An internal error occurred. Retry later, and quote requestId to support.",
		status: 500
	}),
	AUTH_UNAUTHENTICATED: new ErrorCode({
		id: "auth/unauthenticated",
		defaultMessage: "Authentication required.",
		status: 401
	}),
	SESSION_TOKEN_EXPIRED: new ErrorCode({
		id: "session-token/expired",
		defaultMessage: "The session token has expired. Sign in again.",
		status: 401
	}),
	SESSION_TOKEN_INVALID: new ErrorCode({
		id: "session-token/invalid",
		defaultMessage: "The session token is invalid. Sign in again.",
		status: 401
	}),
	SEARCH_UNAVAILABLE: new ErrorCode({
		id: "search/unavailable",
		defaultMessage: "Search is temporarily unavailable. Retry later.",
		status: 503
	}),
	TRANSFORM_INVALID: new ErrorCode({
		id: "transform/invalid",
		defaultMessage: "The transform names an unknown type or is not a valid selector.",
		status: 400
	}),
	TRANSFORM_OPTIONS_INVALID: new ErrorCode({
		id: "transform-options/invalid",
		defaultMessage: "The transform's options are invalid for its type.",
		status: 400
	}),
	TRANSFORM_SIGNATURE_REQUIRED: new ErrorCode({
		id: "transform/signature-required",
		defaultMessage: "Direct transform options other than `dpr` (1, 2 or 3) and `format` require a signed URL. Sign the URL on your server with one of the project's API keys, or use a lens.",
		status: 403
	}),
	TRANSFORM_SIGNATURE_INVALID: new ErrorCode({
		id: "transform/signature-invalid",
		defaultMessage: "The transform signature is invalid. Generate a new signed URL if you changed the asset, resource, lens or any option other than format or dpr (1, 2 or 3).",
		status: 403
	}),
	REMOTE_URL_TOO_MANY_REDIRECTS: new ErrorCode({
		id: "remote-url/too-many-redirects",
		defaultMessage: "The remote URL redirected too many times.",
		status: 400
	}),
	CURSOR_INVALID: new ErrorCode({
		id: "cursor/invalid",
		defaultMessage: "The cursor is invalid or belongs to a different query.",
		status: 400
	}),
	API_KEY_MISSING: new ErrorCode({
		id: "api-key/missing",
		defaultMessage: "Authentication required. Send your project API key in the X-Api-Key header.",
		status: 401
	}),
	API_KEY_INVALID: new ErrorCode({
		id: "api-key/invalid",
		defaultMessage: "The API key is invalid, revoked or expired. Create a key under Developer → API Keys.",
		status: 401
	}),
	API_KEY_PROJECT_MISMATCH: new ErrorCode({
		id: "api-key/project-mismatch",
		defaultMessage: "This API key belongs to a different project. Use a key created for the project that owns this resource.",
		status: 403
	}),
	API_KEY_NOT_ACCEPTED: new ErrorCode({
		id: "api-key/not-accepted",
		defaultMessage: "API keys are only accepted by the public API at /v1.",
		status: 403
	}),
	AUTH_PERMISSION_DENIED: new ErrorCode({
		id: "auth/permission-denied",
		defaultMessage: "This API key lacks a permission the request needs (details.permission names it, such as assets:download for an asset's folder, and details.role the least role that includes it), or the resource belongs to another project.",
		status: 403
	}),
	UPLOAD_TOO_LARGE: new ErrorCode({
		id: "upload/too-large",
		defaultMessage: "The file is larger than allowed. details.limitBytes is the limit, and details.source says whether it is the plan's (`plan`) or the uploader's (`uploader`).",
		status: 413
	}),
	DOCUMENT_TOO_MANY_ITEMS: new ErrorCode({
		id: "document/too-many-items",
		defaultMessage: "The document holds more embedded images or audio and video files than can be moderated: details.limit is `images` or `media` and details.maximum the most allowed. Split it into smaller documents.",
		status: 422
	}),
	MEDIA_DURATION_LIMIT: new ErrorCode({
		id: "media/duration-limit",
		defaultMessage: "The audio or video is longer than allowed: details.durationSeconds is what its file states and details.limitSeconds the limit. Trim it or split it into separate uploads; before billing is set up, setting it up raises the limit.",
		status: 422
	}),
	IMAGE_INVALID: new ErrorCode({
		id: "image/invalid",
		defaultMessage: "The image is corrupt or cannot be decoded. Upload a valid image file.",
		status: 422
	}),
	IMAGE_TOO_LARGE: new ErrorCode({
		id: "image/too-large",
		defaultMessage: "The image exceeds a processing limit: details.limit is `bytes`, `pixels` or `dimension`. Reduce its size before uploading.",
		status: 422
	}),
	USAGE_FREE_UPLOADS_EXHAUSTED: new ErrorCode({
		id: "usage/free-uploads-exhausted",
		defaultMessage: "This project's organisation has used its free uploads. Set up billing to continue uploading.",
		status: 403
	}),
	PAYMENT_BILLING_REQUIRED: new ErrorCode({
		id: "payment/billing-required",
		defaultMessage: "Set up billing to upload websites.",
		status: 409
	}),
	PAYMENT_METHOD_REQUIRED: new ErrorCode({
		id: "payment/payment-method-required",
		defaultMessage: "Add a payment method in your organisation's billing before hiding the Comments by CalmLens link.",
		status: 409
	}),
	USAGE_UPLOADS_PAUSED: new ErrorCode({
		id: "usage/uploads-paused",
		defaultMessage: "This upload would pass its organisation's usage limits, so it was refused. See details.reason; an owner can review them in Billing.",
		status: 402
	}),
	UPLOAD_UNSUPPORTED_TYPE: new ErrorCode({
		id: "upload/unsupported-type",
		defaultMessage: "The file type is not accepted. details.source is `calmlens` when CalmLens cannot store and process it (use a concrete MIME type such as image/png, application/pdf or text/plain) or `preset` when the uploader doesn't allow it (details.contentType and details.allowedContentTypes say what was sent and what it accepts).",
		status: 415
	}),
	UPLOAD_PAYLOAD_INVALID: new ErrorCode({
		id: "upload-payload/invalid",
		defaultMessage: "Upload payload is invalid.",
		status: 400
	}),
	UPLOAD_OPTIONS_IN_QUERY: new ErrorCode({
		id: "upload/options-in-query",
		defaultMessage: "Send the asset's name and fields in the request body (the JSON body, or the options part of a multipart/form-data upload), not in the query string.",
		status: 400
	}),
	UPLOAD_USE_UPLOAD_PART: new ErrorCode({
		id: "upload/use-upload-part",
		defaultMessage: "Use uploadPart for multipart upload parts after the first part",
		status: 409
	}),
	UPLOAD_NOT_OPEN: new ErrorCode({
		id: "upload/not-open",
		defaultMessage: "Asset is not accepting additional parts",
		status: 409
	}),
	UPLOAD_PART_INVALID_NUMBER: new ErrorCode({
		id: "upload-part/invalid-number",
		defaultMessage: "Multipart upload part number is invalid.",
		status: 409
	}),
	UPLOAD_MISSING: new ErrorCode({
		id: "upload/missing",
		defaultMessage: "Multipart upload state is missing",
		status: 409
	}),
	UPLOAD_SIZE_MISMATCH: new ErrorCode({
		id: "upload/size-mismatch",
		defaultMessage: "The uploaded parts do not add up to the totalSizeInBytes declared when the multipart upload started.",
		status: 400
	}),
	UPLOAD_CHECKSUM_MISMATCH: new ErrorCode({
		id: "upload/checksum-mismatch",
		defaultMessage: "The bytes received don't have the SHA-256 checksum sent with them. details.scope is `part` for one part, which can be sent again, or `file` for the whole file; details.expected and details.received are the two checksums.",
		status: 400
	}),
	UPLOAD_PART_CONFLICT: new ErrorCode({
		id: "upload-part/conflict",
		defaultMessage: "A part with this number and different content was already received. Send each part of a file once, or start a new upload for a different file.",
		status: 409
	}),
	IDEMPOTENCY_INVALID_KEY: new ErrorCode({
		id: "idempotency/invalid-key",
		defaultMessage: "The Idempotency-Key header must be 1 to 255 printable ASCII characters, such as a UUID.",
		status: 400
	}),
	IDEMPOTENCY_KEY_REUSED: new ErrorCode({
		id: "idempotency/key-reused",
		defaultMessage: "This Idempotency-Key was already used for a different request. details.differences names the request fields that differ from the first, such as body.name, query.sizeInBytes or options.name. Use a new key for each distinct request.",
		status: 409
	}),
	IDEMPOTENCY_REQUEST_IN_PROGRESS: new ErrorCode({
		id: "idempotency/request-in-progress",
		defaultMessage: "A request with this Idempotency-Key is still being processed. Retry after the Retry-After delay to receive its result.",
		status: 409
	}),
	ASSET_NO_RENDERED_VERSION: new ErrorCode({
		id: "asset/no-rendered-version",
		defaultMessage: "This asset has no such resource: text and spreadsheets have no rendered version or preview, and documents, audio and video get theirs once processing makes them. Check the asset's `content.rendered` and `content.preview`, or request its original resource instead.",
		status: 404
	}),
	ASSET_ORIGINAL_MASKED: new ErrorCode({
		id: "asset/original-masked",
		defaultMessage: "Words in this text are masked, so its original is available only to your project's API keys and the portal. Request its rendered resource instead.",
		status: 403
	}),
	ASSET_NOT_FOUND: new ErrorCode({
		id: "asset/not-found",
		defaultMessage: "Asset not found",
		status: 404
	}),
	ASSET_NOT_AVAILABLE: new ErrorCode({
		id: "asset/not-available",
		defaultMessage: "This asset isn't available to this viewer: it may still be uploading or awaiting moderation, or its delivery is blocked or restricted.",
		status: 403
	}),
	PROJECT_NOT_FOUND: new ErrorCode({
		id: "project/not-found",
		defaultMessage: "Project not found",
		status: 404
	}),
	ASSET_CHILD_NOT_DELETABLE: new ErrorCode({
		id: "asset/child-not-deletable",
		defaultMessage: "This is a sub-asset of the bundle or upload named by `parentId`. It can't be deleted on its own. Delete its parent instead, which deletes it too.",
		status: 409
	}),
	ASSET_CHILD_NOT_MOVABLE: new ErrorCode({
		id: "asset/child-not-movable",
		defaultMessage: "This is a sub-asset of the bundle or upload named by `parentId`. It always stays in its parent's folder. Move its parent instead, which moves it too.",
		status: 409
	}),
	ASSET_REVIEW_CHANGED: new ErrorCode({
		id: "asset/review-changed",
		defaultMessage: "The asset changed during review. Refresh and review the current decision.",
		status: 409
	}),
	ASSET_REVIEW_NOTE_REQUIRED: new ErrorCode({
		id: "asset/review-note-required",
		defaultMessage: "A note is required when changing the decision.",
		status: 400
	}),
	ASSET_UPDATE_FAILED: new ErrorCode({
		id: "asset/update-failed",
		defaultMessage: "Failed to update asset",
		status: 500
	}),
	ASSET_HELD: new ErrorCode({
		id: "asset/held",
		defaultMessage: "The asset is held and this request can't change or deliver it. details.hold is `safety` for a safety hold or `copyright` for a copyright claim.",
		status: 423
	}),
	ASSET_PROCESSING: new ErrorCode({
		id: "asset/processing",
		defaultMessage: "Wait for the asset to finish uploading and processing before deciding it.",
		status: 409
	}),
	ASSET_DECISION_NOT_ALLOWED: new ErrorCode({
		id: "asset/decision-not-allowed",
		defaultMessage: "This asset has no moderation decision yet, so it can only be blocked or purged. Allow, limit or age-restrict it once moderation has decided it.",
		status: 409
	}),
	ASSET_DECISION_UNCHANGED: new ErrorCode({
		id: "asset/decision-unchanged",
		defaultMessage: "The asset already has this moderation status.",
		status: 409
	}),
	ASSET_NOT_RETRYABLE: new ErrorCode({
		id: "asset/not-retryable",
		defaultMessage: "Only assets that failed to process (status error) can be retried.",
		status: 409
	}),
	ASSET_CONTENT_UNAVAILABLE: new ErrorCode({
		id: "asset/content-unavailable",
		defaultMessage: "This asset's content is no longer stored, so it can't be processed again. Upload it again instead.",
		status: 409
	}),
	ASSET_CONTENT_PURGED: new ErrorCode({
		id: "asset/content-purged",
		defaultMessage: "This asset's content was purged, so it can only be blocked. Upload it again to have it moderated afresh.",
		status: 409
	}),
	ASSET_NOT_REVIEWABLE: new ErrorCode({
		id: "asset/not-reviewable",
		defaultMessage: "The human review queue can't take this asset. details.reason is `child-asset` for content extracted from another asset or belonging to a bundle (report the parent asset instead), or `content-unavailable` when its content is no longer stored.",
		status: 409
	}),
	SUPPORT_TICKET_NOT_FOUND: new ErrorCode({
		id: "support-ticket/not-found",
		defaultMessage: "Support ticket not found.",
		status: 404
	}),
	ASSET_DUPLICATE_EXTERNAL_ID: new ErrorCode({
		id: "asset/duplicate-external-id",
		defaultMessage: "An asset with this externalId already exists in the project.",
		status: 409
	}),
	ASSET_NOT_TRASHED: new ErrorCode({
		id: "asset/not-trashed",
		defaultMessage: "The asset isn't in the trash, so there is nothing to restore.",
		status: 409
	}),
	ASSET_VERSION_NOT_RESTORABLE: new ErrorCode({
		id: "asset/version-not-restorable",
		defaultMessage: "This asset version can't be restored because it isn't part of a version history, isn't approved for delivery, or has had its content removed.",
		status: 409
	}),
	ASSET_EXTERNAL_ID_TAKEN: new ErrorCode({
		id: "asset/external-id-taken",
		defaultMessage: "Another asset now has this asset's externalId, so it can't be restored. Delete that asset or change its externalId, then restore this one.",
		status: 409
	}),
	FOLDER_NOT_FOUND: new ErrorCode({
		id: "folder/not-found",
		defaultMessage: "Folder not found",
		status: 404
	}),
	FOLDER_DUPLICATE_NAME: new ErrorCode({
		id: "folder/duplicate-name",
		defaultMessage: "A folder with this name already exists in this location.",
		status: 409
	}),
	FOLDER_NOT_EMPTY: new ErrorCode({
		id: "folder/not-empty",
		defaultMessage: "Folder must be empty before it can be deleted.",
		status: 409
	}),
	FOLDER_PARENT_CYCLE: new ErrorCode({
		id: "folder/parent-cycle",
		defaultMessage: "A folder cannot be moved inside itself or one of its descendants.",
		status: 409
	}),
	LENS_NOT_FOUND: new ErrorCode({
		id: "lens/not-found",
		defaultMessage: "Lens not found. Check the lens ID or identifier in the portal.",
		status: 404
	}),
	LENS_IDENTIFIER_TAKEN: new ErrorCode({
		id: "lens/identifier-taken",
		defaultMessage: "The project already has a lens with this identifier. Update that lens, or give this one another identifier.",
		status: 409
	}),
	LENS_IDENTIFIER_RESERVED: new ErrorCode({
		id: "lens/identifier-reserved",
		defaultMessage: "The identifier belongs to a built-in lens. Give the lens another identifier.",
		status: 409
	}),
	AUTHOR_NOT_FOUND: new ErrorCode({
		id: "author/not-found",
		defaultMessage: "Author not found. CalmLens keeps a record of an author once an upload names them in `authorId`, or once a reader signs in to comment.",
		status: 404
	}),
	AUTHOR_CHANGED: new ErrorCode({
		id: "author/changed",
		defaultMessage: "The author changed after you read it. Read the author again and retry with its new `revision`.",
		status: 409
	}),
	AUTHOR_STATUS_UNTIL_INVALID: new ErrorCode({
		id: "author/status-until-invalid",
		defaultMessage: "Give `statusUntil` as a future time for a suspended author, optionally for a watched one, and not for an active or banned one.",
		status: 422
	}),
	HUMAN_CHECK_REQUIRED: new ErrorCode({
		id: "human-check/required",
		defaultMessage: "This project checks visitors are people before they comment or upload. Run the human check for `details.action`, exchange its token for a pass and retry with the pass.",
		status: 403
	}),
	TURNSTILE_FAILED: new ErrorCode({
		id: "turnstile/failed",
		defaultMessage: "The human check's token is missing, invalid, expired, already used or for another action. Run the check again and send its new token in the `x-turnstile-token` header.",
		status: 403
	}),
	TURNSTILE_UNAVAILABLE: new ErrorCode({
		id: "turnstile/unavailable",
		defaultMessage: "The human check can't be verified right now. Retry shortly.",
		status: 503
	}),
	PROJECT_PLATFORM_SETTINGS_CHANGED: new ErrorCode({
		id: "project/platform-settings-changed",
		defaultMessage: "The platform settings changed after you read it. Read them again and retry with their new `revision`.",
		status: 409
	}),
	CUSTOM_DOMAIN_NOT_FOUND: new ErrorCode({
		id: "custom-domain/not-found",
		defaultMessage: "Custom domain not found. Check the domain ID in the portal.",
		status: 404
	}),
	CUSTOM_DOMAIN_HOSTNAME_TAKEN: new ErrorCode({
		id: "custom-domain/hostname-taken",
		defaultMessage: "This hostname is already added to a CalmLens project. Delete it there first, or use another hostname.",
		status: 409
	}),
	CUSTOM_DOMAIN_LIMIT_REACHED: new ErrorCode({
		id: "custom-domain/limit-reached",
		defaultMessage: "This project has the most custom domains it can have. Delete one you no longer use.",
		status: 409
	}),
	CUSTOM_DOMAIN_UNAVAILABLE: new ErrorCode({
		id: "custom-domain/unavailable",
		defaultMessage: "Custom domains can't be set up right now. Try again later.",
		status: 503
	}),
	SHARED_PAGE_NOT_FOUND: new ErrorCode({
		id: "shared-page/not-found",
		defaultMessage: "Shared page not found. It may have been deleted.",
		status: 404
	}),
	SHARED_PAGE_EMPTY: new ErrorCode({
		id: "shared-page/empty",
		defaultMessage: "A shared page needs something to show or to collect. Send sections or collect.",
		status: 400
	}),
	SHARED_PAGE_SLUG_TAKEN: new ErrorCode({
		id: "shared-page/slug-taken",
		defaultMessage: "Another shared page of this project has this address. Choose another.",
		status: 409
	}),
	SHARED_PAGE_EXPIRY_INVALID: new ErrorCode({
		id: "shared-page/expiry-invalid",
		defaultMessage: "A shared page's `expiresAt` must be in the future.",
		status: 400
	}),
	SHARED_PAGE_LIMIT_REACHED: new ErrorCode({
		id: "shared-page/limit-reached",
		defaultMessage: "This project has the most shared pages it can have. Delete ones you no longer use.",
		status: 409
	}),
	PROJECT_ORIGIN_NOT_ALLOWED: new ErrorCode({
		id: "project/origin-not-allowed",
		defaultMessage: "This page's origin isn't one of the project's origins, or the request came from an app and the project doesn't accept apps. Add the origin, or turn on native apps, under Platforms in the portal.",
		status: 403
	}),
	CLIENT_TOKEN_REQUIRED: new ErrorCode({
		id: "client-token/required",
		defaultMessage: "This request needs a client token. Sign one on your server with clientTokens.sign and send it as `Authorization: Bearer <token>`.",
		status: 401
	}),
	CLIENT_TOKEN_INVALID: new ErrorCode({
		id: "client-token/invalid",
		defaultMessage: "The client token isn't valid for this project, lacks the required capability, or the API key that signed it can no longer access these resources.",
		status: 401
	}),
	CLIENT_TOKEN_EXPIRED: new ErrorCode({
		id: "client-token/expired",
		defaultMessage: "The client token has expired. Sign a new one on your server.",
		status: 401
	}),
	CLIENT_TOKEN_USED: new ErrorCode({
		id: "client-token/used",
		defaultMessage: "This single-use client token has already been used for an upload.",
		status: 409
	}),
	CLIENT_TOKEN_RATE_LIMITED: new ErrorCode({
		id: "client-token/rate-limited",
		defaultMessage: "Too many client read requests. Wait a minute and try again.",
		status: 429
	}),
	DISCUSSIONS_DISABLED: new ErrorCode({
		id: "discussions/disabled",
		defaultMessage: "Discussions are switched off for this project.",
		status: 403
	}),
	THREAD_NOT_FOUND: new ErrorCode({
		id: "thread/not-found",
		defaultMessage: "Thread not found.",
		status: 404
	}),
	THREAD_ALREADY_EXISTS: new ErrorCode({
		id: "thread/already-exists",
		defaultMessage: "This project already has a thread with this key. `details.threadId` is its ID.",
		status: 409
	}),
	THREAD_NOT_PRIVATE: new ErrorCode({
		id: "thread/not-private",
		defaultMessage: "Only a private thread has members.",
		status: 409
	}),
	THREAD_CHANGED: new ErrorCode({
		id: "thread/changed",
		defaultMessage: "The thread changed after you read it. Read the thread again and retry with its new `revision`.",
		status: 409
	}),
	THREAD_CLOSED: new ErrorCode({
		id: "thread/closed",
		defaultMessage: "This thread is closed to new posts.",
		status: 409
	}),
	POST_NOT_FOUND: new ErrorCode({
		id: "post/not-found",
		defaultMessage: "Post not found.",
		status: 404
	}),
	POST_CHANGED: new ErrorCode({
		id: "post/changed",
		defaultMessage: "The post changed after you read it. Read the post again and retry with its new `revision`.",
		status: 409
	}),
	POST_NOT_OWN: new ErrorCode({
		id: "post/not-own",
		defaultMessage: "Only a post's author can edit or delete it.",
		status: 403
	}),
	POST_PARENT_NOT_FOUND: new ErrorCode({
		id: "post/parent-not-found",
		defaultMessage: "The post you're replying to isn't in this thread, or can't be replied to.",
		status: 422
	}),
	POST_ALREADY_REVIEWED: new ErrorCode({
		id: "post/already-reviewed",
		defaultMessage: "You have already reviewed this item.",
		status: 409
	}),
	POST_EDIT_REFUSED: new ErrorCode({
		id: "post/edit-refused",
		defaultMessage: "Moderation refused this edit, so the post keeps its earlier text. `details.categories` lists the categories it broke.",
		status: 422
	}),
	POST_NOT_VISIBLE: new ErrorCode({
		id: "post/not-visible",
		defaultMessage: "Only published or limited posts can be featured.",
		status: 409
	}),
	POST_RATE_LIMITED: new ErrorCode({
		id: "post/rate-limited",
		defaultMessage: "You're posting too quickly. Wait a minute and try again.",
		status: 429
	}),
	AUTHOR_SESSION_REQUIRED: new ErrorCode({
		id: "author/session-required",
		defaultMessage: "Sign in to post.",
		status: 401
	}),
	AUTHOR_SESSION_INVALID: new ErrorCode({
		id: "author/session-invalid",
		defaultMessage: "Your session has ended. Sign in again.",
		status: 401
	}),
	AUTHOR_ERASED: new ErrorCode({
		id: "author/erased",
		defaultMessage: "This author's profile on the project was deleted, so a silent sign-in doesn't bring it back. Sign them in when they ask to.",
		status: 409
	}),
	AUTHOR_SIGN_IN_DISABLED: new ErrorCode({
		id: "author/sign-in-disabled",
		defaultMessage: "This project doesn't let authors sign in this way.",
		status: 403
	}),
	AUTHOR_EMAIL_CODE_INVALID: new ErrorCode({
		id: "author/email-code-invalid",
		defaultMessage: "That code isn't right or has expired. Ask for a new one.",
		status: 400
	}),
	AUTHOR_RESTRICTED: new ErrorCode({
		id: "author/restricted",
		defaultMessage: "You can't post in discussions on this project right now.",
		status: 403
	}),
	AUTHOR_AVATAR_UPLOADS_DISABLED: new ErrorCode({
		id: "author-avatar/uploads-disabled",
		defaultMessage: "This project doesn't let authors upload a picture.",
		status: 403
	}),
	POST_ATTACHMENTS_DISABLED: new ErrorCode({
		id: "post-attachments/disabled",
		defaultMessage: "This project doesn't let authors attach pictures or videos to posts.",
		status: 403
	}),
	POST_ATTACHMENTS_NOT_FOUND: new ErrorCode({
		id: "post-attachments/not-found",
		defaultMessage: "Those attachments weren't found. Use the `bundleId` Create Post Attachments gave the signed-in author on this project.",
		status: 404
	}),
	POST_ATTACHMENTS_TOO_MANY: new ErrorCode({
		id: "post-attachments/too-many",
		defaultMessage: "A post can carry at most `details.limit` pictures and videos.",
		status: 409
	}),
	AUTHOR_AVATAR_CHANGED: new ErrorCode({
		id: "author-avatar/changed",
		defaultMessage: "The picture changed in the meantime. Reload and try again.",
		status: 409
	}),
	HASH_LIST_NOT_FOUND: new ErrorCode({
		id: "hash-list/not-found",
		defaultMessage: "Hash list not found. Check the list ID in the portal.",
		status: 404
	}),
	HASH_LIST_ENTRY_NOT_FOUND: new ErrorCode({
		id: "hash-list-entry/not-found",
		defaultMessage: "Hash list entry not found.",
		status: 404
	}),
	HASH_LIST_LIMIT_REACHED: new ErrorCode({
		id: "hash-list/limit-reached",
		defaultMessage: "This project has the most hash lists it can hold. Delete a list to add another.",
		status: 409
	}),
	HASH_LIST_ENTRY_LIMIT_REACHED: new ErrorCode({
		id: "hash-list-entry/limit-reached",
		defaultMessage: "This project's hash lists hold the most entries they can. Remove entries to add more.",
		status: 409
	}),
	HASH_LIST_ENTRY_QUALITY_TOO_LOW: new ErrorCode({
		id: "hash-list-entry/quality-too-low",
		defaultMessage: "This hash cannot be matched. Use a more detailed image or a hash of higher quality.",
		status: 422
	}),
	HASH_LIST_ASSET_NOT_HASHED: new ErrorCode({
		id: "hash-list/asset-not-hashed",
		defaultMessage: "This asset has no perceptual hash. Only image assets that finished processing can be added.",
		status: 409
	}),
	POLICY_NOT_FOUND: new ErrorCode({
		id: "policy/not-found",
		defaultMessage: "Policy not found. Check the policy ID in the portal.",
		status: 404
	}),
	POLICY_REVISION_NOT_FOUND: new ErrorCode({
		id: "policy/revision-not-found",
		defaultMessage: "Policy revision not found. List the policy's revisions to see the available ones.",
		status: 404
	}),
	POLICY_REVISION_CONFLICT: new ErrorCode({
		id: "policy/revision-conflict",
		defaultMessage: "The policy changed. Retrieve them again and retry with their current revision.",
		status: 409
	}),
	POLICY_PROJECTS_CHANGED: new ErrorCode({
		id: "policy/projects-changed",
		defaultMessage: "The projects using this policy changed. Retrieve it again and review the affected projects before saving.",
		status: 409
	}),
	POLICY_IN_USE: new ErrorCode({
		id: "policy/in-use",
		defaultMessage: "Projects or uploaders still use this policy. Choose another policy for each of them before deleting it.",
		status: 409
	}),
	POLICY_USED_BY_ANOTHER_PROJECT: new ErrorCode({
		id: "policy/used-by-another-project",
		defaultMessage: "Another project uses this policy, so it can only be changed from the portal or that project.",
		status: 409
	}),
	POLICY_NO_PRESET: new ErrorCode({
		id: "policy/no-preset",
		defaultMessage: "This policy has no preset baseline.",
		status: 400
	}),
	POLICY_PRESET_VERSION_CONFLICT: new ErrorCode({
		id: "policy/preset-version-conflict",
		defaultMessage: "The preset changed. Review the latest differences and retry with its version.",
		status: 409
	}),
	POLICY_PRESET_UPDATE_UNAVAILABLE: new ErrorCode({
		id: "policy/preset-update-unavailable",
		defaultMessage: "Only an unchanged copy of an older preset version can be updated. Reset or review your changes first.",
		status: 409
	}),
	POLICY_AUTOMATIC_UPDATES_UNAVAILABLE: new ErrorCode({
		id: "policy/automatic-updates-unavailable",
		defaultMessage: "Automatic updates can only be switched on for a saved copy of one of the organisation's own preset policies, and off for one that has them.",
		status: 409
	}),
	UPLOADER_NOT_FOUND: new ErrorCode({
		id: "uploader/not-found",
		defaultMessage: "Uploader not found. Check the uploader ID in the portal.",
		status: 404
	}),
	UPLOADER_DISABLED: new ErrorCode({
		id: "uploader/disabled",
		defaultMessage: "This uploader is paused. Turn it on in the portal to accept uploads.",
		status: 403
	}),
	REMOTE_URL_NOT_ALLOWED: new ErrorCode({
		id: "remote-url/not-allowed",
		defaultMessage: "This project doesn't accept URLs from this domain. Change the allowed or blocked domains under Project settings.",
		status: 403
	}),
	UPLOAD_RATE_LIMIT_REACHED: new ErrorCode({
		id: "upload/rate-limit-reached",
		defaultMessage: "This organisation has started too many uploads in the last 10 seconds. Wait for the Retry-After period, or lower the pace of uploads.",
		status: 429
	}),
	UPLOADER_DAILY_LIMIT_REACHED: new ErrorCode({
		id: "uploader/daily-limit-reached",
		defaultMessage: "You have reached this uploader's daily upload limit. Try again after midnight UTC.",
		status: 429
	}),
	UPLOADER_ORIGIN_NOT_ALLOWED: new ErrorCode({
		id: "uploader/origin-not-allowed",
		defaultMessage: "This page's origin isn't one of the project's origins, or the request came from an app and the project doesn't accept apps. Add the origin, or turn on native apps, under Platforms in the portal.",
		status: 403
	}),
	UPLOADER_FIELD_NOT_ALLOWED: new ErrorCode({
		id: "uploader/field-not-allowed",
		defaultMessage: "This field is set by the uploader or the upload token and can't be changed by the upload.",
		status: 400
	}),
	UPLOADER_REVISION_CONFLICT: new ErrorCode({
		id: "uploader/revision-conflict",
		defaultMessage: "The uploader changed, or was created or deleted, since you read it. Retrieve them again and retry with their current revision.",
		status: 409
	}),
	UPLOADER_KEY_TAKEN: new ErrorCode({
		id: "uploader/key-taken",
		defaultMessage: "Another uploader in this project has this key. Choose a different key.",
		status: 409
	}),
	UPLOADER_DAILY_LIMIT_REQUIRED: new ErrorCode({
		id: "uploader/daily-limit-required",
		defaultMessage: "An uploader that anyone can upload to needs a daily upload limit.",
		status: 400
	}),
	UPLOADER_INVALID_FOLDER: new ErrorCode({
		id: "uploader/invalid-folder",
		defaultMessage: "The folder isn't in this project. Choose a folder from this project and try again.",
		status: 400
	}),
	UPLOADER_INVALID_POLICY: new ErrorCode({
		id: "uploader/invalid-policy",
		defaultMessage: "The policy isn't one of this organisation's. Choose one of its policies and try again.",
		status: 400
	}),
	PROJECT_SETTINGS_REVISION_CONFLICT: new ErrorCode({
		id: "project-settings/revision-conflict",
		defaultMessage: "The project's settings or metadata fields changed since you read them. Retrieve them again and retry with the current revision.",
		status: 409
	}),
	SEARCH_ESTIMATE_CHANGED: new ErrorCode({
		id: "search/estimate-changed",
		defaultMessage: "Turning on AI media search needs a searchIndexingBudgetUnits of at least the current indexing estimate, which details.indexingUnits gives.",
		status: 409
	}),
	METADATA_FIELD_NOT_FOUND: new ErrorCode({
		id: "metadata-field/not-found",
		defaultMessage: "The project has no metadata field with this ID.",
		status: 404
	}),
	METADATA_FIELD_ALREADY_EXISTS: new ErrorCode({
		id: "metadata-field/already-exists",
		defaultMessage: "A metadata field with this ID already exists in this project.",
		status: 409
	}),
	REMOTE_URL_INVALID: new ErrorCode({
		id: "remote-url/invalid",
		defaultMessage: "Remote URLs must use HTTP or HTTPS and cannot target private networks, localhost names or URL credentials.",
		status: 400
	}),
	REMOTE_URL_UNAVAILABLE: new ErrorCode({
		id: "remote-url/unavailable",
		defaultMessage: "The URL responded with an error status. Check that it is publicly reachable.",
		status: 422
	}),
	APPEAL_NOT_FOUND: new ErrorCode({
		id: "appeal/not-found",
		defaultMessage: "The appeal does not exist in this project.",
		status: 404
	}),
	APPEAL_JUDGMENT_NOT_FOUND: new ErrorCode({
		id: "appeal/judgment-not-found",
		defaultMessage: "The judgment event is unavailable, belongs to another project or cannot supply an asset decision. Supply explicit context instead.",
		status: 404
	}),
	BUNDLE_NOT_A_BUNDLE: new ErrorCode({
		id: "bundle/not-a-bundle",
		defaultMessage: "The `parentId` names an asset that isn't a bundle. Only bundles (`type: bundle`) take sub-assets.",
		status: 409
	}),
	BUNDLE_CLOSED: new ErrorCode({
		id: "bundle/closed",
		defaultMessage: "The bundle is no longer open: it was completed, or it expired because it wasn't completed in time. `details.status` says which. Create a new bundle for these sub-assets.",
		status: 409
	}),
	BUNDLE_NESTED: new ErrorCode({
		id: "bundle/nested",
		defaultMessage: "A bundle can't contain another bundle. Upload all the sub-assets to one bundle.",
		status: 400
	}),
	BUNDLE_TOO_MANY_SUB_ASSETS: new ErrorCode({
		id: "bundle/too-many-sub-assets",
		defaultMessage: "The bundle has reached its sub-asset limit (`details.limit`). Complete it, or split the content into several bundles.",
		status: 409
	}),
	BUNDLE_EMPTY: new ErrorCode({
		id: "bundle/empty",
		defaultMessage: "The bundle has no sub-assets. Upload at least one sub-asset with its `parentId` before completing it.",
		status: 409
	}),
	BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED: new ErrorCode({
		id: "bundle/sub-asset-field-not-allowed",
		defaultMessage: "A sub-asset can't set the field named in `details.field`. Set it on the bundle instead.",
		status: 400
	}),
	CONTEXT_CONTENT_NOT_RETAINED: new ErrorCode({
		id: "context/content-not-retained",
		defaultMessage: "A context item names an asset whose content isn't retained, so CalmLens can't read it as an earlier post. Upload the posts you reference as context with retainContent: true.",
		status: 400
	}),
	APPEAL_ASSET_NOT_FOUND: new ErrorCode({
		id: "appeal/asset-not-found",
		defaultMessage: "The linked asset does not exist in this project.",
		status: 404
	}),
	APPEAL_PERMISSION_DENIED: new ErrorCode({
		id: "appeal/permission-denied",
		defaultMessage: "You cannot review this project's appeals.",
		status: 403
	}),
	APPEAL_ALREADY_REVIEWED: new ErrorCode({
		id: "appeal/already-reviewed",
		defaultMessage: "A reviewer already resolved this appeal.",
		status: 409
	}),
	APPEAL_DECISION_CHANGED: new ErrorCode({
		id: "appeal/decision-changed",
		defaultMessage: "The linked asset's decision changed after the appealed decision. Submit a new appeal for the current decision.",
		status: 409
	}),
	APPEAL_INVALID_ACTION: new ErrorCode({
		id: "appeal/invalid-action",
		defaultMessage: "The decision's action is not valid for this appeal.",
		status: 400
	}),
	APPEAL_CONTENT_UNAVAILABLE: new ErrorCode({
		id: "appeal/content-unavailable",
		defaultMessage: "The appeal's content is unavailable, or the asset's content was purged, so it can only be blocked.",
		status: 409
	})
};
PUBLIC_ERROR_CODES.VALIDATION_INVALID_REQUEST;
PUBLIC_ERROR_CODES.SERVER_INTERNAL_ERROR;
PUBLIC_ERROR_CODES.API_KEY_MISSING, PUBLIC_ERROR_CODES.API_KEY_INVALID, PUBLIC_ERROR_CODES.API_KEY_PROJECT_MISMATCH, PUBLIC_ERROR_CODES.AUTH_PERMISSION_DENIED;
PUBLIC_ERROR_CODES.IDEMPOTENCY_INVALID_KEY, PUBLIC_ERROR_CODES.IDEMPOTENCY_KEY_REUSED, PUBLIC_ERROR_CODES.IDEMPOTENCY_REQUEST_IN_PROGRESS;
export { PUBLIC_ERROR_CODES as t };
