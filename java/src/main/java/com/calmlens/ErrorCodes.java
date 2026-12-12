package com.calmlens;

import java.util.Map;
import java.util.Optional;

/**
 * Stable error codes. API codes match the CalmLens public API (packages/shared/src/PublicErrorCodes.ts,
 * checked against testdata/errors.json); {@code sdk/*} codes are raised by this SDK itself. Compare
 * {@link com.calmlens.exception.CalmLensException#getCode()} with these constants instead of matching messages.
 */
public final class ErrorCodes {
  private ErrorCodes() {}
  /** {@code viewer-claims/invalid} (HTTP 400). */
  public static final String VIEWER_CLAIMS_INVALID = "viewer-claims/invalid";
  /** {@code viewer/age-confirmation-required} (HTTP 403). */
  public static final String VIEWER_AGE_CONFIRMATION_REQUIRED = "viewer/age-confirmation-required";
  /** {@code viewer-region/invalid} (HTTP 400). */
  public static final String VIEWER_REGION_INVALID = "viewer-region/invalid";
  /** {@code viewer/region-required} (HTTP 403). */
  public static final String VIEWER_REGION_REQUIRED = "viewer/region-required";
  /** {@code asset/regional-evidence-required} (HTTP 403). */
  public static final String ASSET_REGIONAL_EVIDENCE_REQUIRED = "asset/regional-evidence-required";
  /** {@code signed-url/expired} (HTTP 403). */
  public static final String SIGNED_URL_EXPIRED = "signed-url/expired";
  /** {@code signed-url/invalid} (HTTP 403). */
  public static final String SIGNED_URL_INVALID = "signed-url/invalid";
  /**
   * {@code signed-url/signer-cannot-share} (HTTP 403): the API key that signed the URL lacks
   * {@code assets:share} for the asset.
   */
  public static final String SIGNED_URL_SIGNER_CANNOT_SHARE = "signed-url/signer-cannot-share";
  /**
   * {@code signed-url/not-granted} (HTTP 403): the signed URL doesn't grant the resource asked for,
   * such as the original under a URL not signed for it, or another lens's image under a lens's URL.
   */
  public static final String SIGNED_URL_NOT_GRANTED = "signed-url/not-granted";
  /** {@code validation/invalid-request} (HTTP 400). */
  public static final String VALIDATION_INVALID_REQUEST = "validation/invalid-request";
  /** {@code validation/invalid-type} (HTTP 400). */
  public static final String VALIDATION_INVALID_TYPE = "validation/invalid-type";
  /** {@code validation/too-small} (HTTP 400). */
  public static final String VALIDATION_TOO_SMALL = "validation/too-small";
  /** {@code validation/too-big} (HTTP 400). */
  public static final String VALIDATION_TOO_BIG = "validation/too-big";
  /** {@code validation/invalid-format} (HTTP 400). */
  public static final String VALIDATION_INVALID_FORMAT = "validation/invalid-format";
  /** {@code validation/invalid-value} (HTTP 400). */
  public static final String VALIDATION_INVALID_VALUE = "validation/invalid-value";
  /** {@code validation/unknown-field} (HTTP 400). */
  public static final String VALIDATION_UNKNOWN_FIELD = "validation/unknown-field";
  /** {@code request/unsupported-content-type} (HTTP 415). */
  public static final String REQUEST_UNSUPPORTED_CONTENT_TYPE = "request/unsupported-content-type";
  /** {@code filter/invalid} (HTTP 400). */
  public static final String FILTER_INVALID = "filter/invalid";
  /** {@code ordering/unsupported-field} (HTTP 400). */
  public static final String ORDERING_UNSUPPORTED_FIELD = "ordering/unsupported-field";
  /** {@code request/route-not-found} (HTTP 404). */
  public static final String REQUEST_ROUTE_NOT_FOUND = "request/route-not-found";
  /** {@code server/internal-error} (HTTP 500). */
  public static final String SERVER_INTERNAL_ERROR = "server/internal-error";
  /** {@code auth/unauthenticated} (HTTP 401). */
  public static final String AUTH_UNAUTHENTICATED = "auth/unauthenticated";
  /** {@code session-token/expired} (HTTP 401). */
  public static final String SESSION_TOKEN_EXPIRED = "session-token/expired";
  /** {@code session-token/invalid} (HTTP 401). */
  public static final String SESSION_TOKEN_INVALID = "session-token/invalid";
  /** {@code search/unavailable} (HTTP 503). */
  public static final String SEARCH_UNAVAILABLE = "search/unavailable";
  /** {@code transform/invalid} (HTTP 400). */
  public static final String TRANSFORM_INVALID = "transform/invalid";
  /** {@code transform-options/invalid} (HTTP 400). */
  public static final String TRANSFORM_OPTIONS_INVALID = "transform-options/invalid";
  /** {@code transform/signature-required} (HTTP 403). */
  public static final String TRANSFORM_SIGNATURE_REQUIRED = "transform/signature-required";
  /** {@code transform/signature-invalid} (HTTP 403). */
  public static final String TRANSFORM_SIGNATURE_INVALID = "transform/signature-invalid";
  /** {@code remote-url/too-many-redirects} (HTTP 400). */
  public static final String REMOTE_URL_TOO_MANY_REDIRECTS = "remote-url/too-many-redirects";
  /** {@code cursor/invalid} (HTTP 400). */
  public static final String CURSOR_INVALID = "cursor/invalid";
  /** {@code api-key/missing} (HTTP 401). */
  public static final String API_KEY_MISSING = "api-key/missing";
  /** {@code api-key/invalid} (HTTP 401). */
  public static final String API_KEY_INVALID = "api-key/invalid";
  /** {@code api-key/project-mismatch} (HTTP 403). */
  public static final String API_KEY_PROJECT_MISMATCH = "api-key/project-mismatch";
  /** {@code api-key/not-accepted} (HTTP 403). */
  public static final String API_KEY_NOT_ACCEPTED = "api-key/not-accepted";
  /** {@code auth/permission-denied} (HTTP 403). */
  public static final String AUTH_PERMISSION_DENIED = "auth/permission-denied";
  /** {@code upload/too-large} (HTTP 413). */
  public static final String UPLOAD_TOO_LARGE = "upload/too-large";
  /** {@code document/too-many-items} (HTTP 422). */
  public static final String DOCUMENT_TOO_MANY_ITEMS = "document/too-many-items";
  /** {@code media/duration-limit} (HTTP 422). */
  public static final String MEDIA_DURATION_LIMIT = "media/duration-limit";
  /** {@code image/invalid} (HTTP 422). */
  public static final String IMAGE_INVALID = "image/invalid";
  /** {@code image/too-large} (HTTP 422). */
  public static final String IMAGE_TOO_LARGE = "image/too-large";
  /** {@code usage/free-uploads-exhausted} (HTTP 403). */
  public static final String USAGE_FREE_UPLOADS_EXHAUSTED = "usage/free-uploads-exhausted";
  /** {@code payment/billing-required} (HTTP 409). */
  public static final String BILLING_REQUIRED = "payment/billing-required";
  /** {@code payment/payment-method-required} (HTTP 409). */
  public static final String PAYMENT_METHOD_REQUIRED = "payment/payment-method-required";
  /** {@code usage/uploads-paused} (HTTP 402). */
  public static final String USAGE_UPLOADS_PAUSED = "usage/uploads-paused";
  /** {@code upload/unsupported-type} (HTTP 415). */
  public static final String UPLOAD_UNSUPPORTED_TYPE = "upload/unsupported-type";
  /** {@code upload-payload/invalid} (HTTP 400). */
  public static final String UPLOAD_PAYLOAD_INVALID = "upload-payload/invalid";
  /** {@code upload/options-in-query} (HTTP 400): an upload named asset fields in its query string. */
  public static final String UPLOAD_OPTIONS_IN_QUERY = "upload/options-in-query";
  /** {@code upload/use-upload-part} (HTTP 409). */
  public static final String UPLOAD_USE_UPLOAD_PART = "upload/use-upload-part";
  /** {@code upload/not-open} (HTTP 409). */
  public static final String UPLOAD_NOT_OPEN = "upload/not-open";
  /** {@code upload-part/invalid-number} (HTTP 409). */
  public static final String UPLOAD_PART_INVALID_NUMBER = "upload-part/invalid-number";
  /** {@code upload/missing} (HTTP 409). */
  public static final String UPLOAD_MISSING = "upload/missing";
  /** {@code upload/size-mismatch} (HTTP 400). */
  public static final String UPLOAD_SIZE_MISMATCH = "upload/size-mismatch";
  /** {@code idempotency/invalid-key} (HTTP 400). */
  public static final String IDEMPOTENCY_INVALID_KEY = "idempotency/invalid-key";
  /** {@code idempotency/key-reused} (HTTP 409). */
  public static final String IDEMPOTENCY_KEY_REUSED = "idempotency/key-reused";
  /** {@code idempotency/request-in-progress} (HTTP 409). */
  public static final String IDEMPOTENCY_REQUEST_IN_PROGRESS = "idempotency/request-in-progress";
  /** {@code asset/no-rendered-version} (HTTP 404). */
  public static final String ASSET_NO_RENDERED_VERSION = "asset/no-rendered-version";
  /** {@code asset/not-found} (HTTP 404). */
  public static final String ASSET_NOT_FOUND = "asset/not-found";
  /** {@code asset/not-available} (HTTP 403). */
  public static final String ASSET_NOT_AVAILABLE = "asset/not-available";
  /** {@code asset/child-not-deletable} (HTTP 409). */
  public static final String ASSET_CHILD_NOT_DELETABLE = "asset/child-not-deletable";
  /**
   * {@code asset/child-not-movable} (HTTP 409): the asset was extracted from another, so it moves
   * only with that asset.
   */
  public static final String ASSET_CHILD_NOT_MOVABLE = "asset/child-not-movable";
  /** {@code project/not-found} (HTTP 404). */
  public static final String PROJECT_NOT_FOUND = "project/not-found";
  /** {@code asset/review-changed} (HTTP 409). */
  public static final String ASSET_REVIEW_CHANGED = "asset/review-changed";
  /** {@code asset/review-note-required} (HTTP 400). */
  public static final String ASSET_REVIEW_NOTE_REQUIRED = "asset/review-note-required";
  /** {@code asset/update-failed} (HTTP 500). */
  public static final String ASSET_UPDATE_FAILED = "asset/update-failed";
  /** {@code asset/held} (HTTP 423). */
  public static final String ASSET_HELD = "asset/held";
  /** {@code asset/processing} (HTTP 409). */
  public static final String ASSET_PROCESSING = "asset/processing";
  /** {@code asset/decision-not-allowed} (HTTP 409). */
  public static final String ASSET_DECISION_NOT_ALLOWED = "asset/decision-not-allowed";
  /** {@code asset/decision-unchanged} (HTTP 409). */
  public static final String ASSET_DECISION_UNCHANGED = "asset/decision-unchanged";
  /** {@code asset/not-retryable} (HTTP 409). */
  public static final String ASSET_NOT_RETRYABLE = "asset/not-retryable";
  /** {@code asset/content-unavailable} (HTTP 409). */
  public static final String ASSET_CONTENT_UNAVAILABLE = "asset/content-unavailable";
  /** {@code asset/content-purged} (HTTP 409). */
  public static final String ASSET_CONTENT_PURGED = "asset/content-purged";
  /** {@code asset/not-reviewable} (HTTP 409): {@code details.reason} is {@code child-asset} or {@code content-unavailable}. */
  public static final String ASSET_NOT_REVIEWABLE = "asset/not-reviewable";
  /** {@code asset/not-trashed} (HTTP 409): the asset isn't in the trash, so there is nothing to restore. */
  public static final String ASSET_NOT_TRASHED = "asset/not-trashed";
  /**
   * {@code asset/version-not-restorable} (HTTP 409): the asset can't be made the current version
   * again; {@code details.reason} says why.
   */
  public static final String ASSET_VERSION_NOT_RESTORABLE = "asset/version-not-restorable";
  /**
   * {@code asset/external-id-taken} (HTTP 409): another asset now has the trashed asset's external ID,
   * so it can't be restored.
   */
  public static final String ASSET_EXTERNAL_ID_TAKEN = "asset/external-id-taken";
  /** {@code support-ticket/not-found} (HTTP 404). */
  public static final String SUPPORT_TICKET_NOT_FOUND = "support-ticket/not-found";
  /** {@code asset/duplicate-external-id} (HTTP 409). */
  public static final String ASSET_DUPLICATE_EXTERNAL_ID = "asset/duplicate-external-id";
  /** {@code folder/not-found} (HTTP 404). */
  public static final String FOLDER_NOT_FOUND = "folder/not-found";
  /** {@code folder/duplicate-name} (HTTP 409). */
  public static final String FOLDER_DUPLICATE_NAME = "folder/duplicate-name";
  /** {@code folder/not-empty} (HTTP 409). */
  public static final String FOLDER_NOT_EMPTY = "folder/not-empty";
  /** {@code folder/parent-cycle} (HTTP 409). */
  public static final String FOLDER_PARENT_CYCLE = "folder/parent-cycle";
  /** {@code lens/not-found} (HTTP 404). */
  public static final String LENS_NOT_FOUND = "lens/not-found";
  /** {@code lens/identifier-taken} (HTTP 409). */
  public static final String LENS_IDENTIFIER_TAKEN = "lens/identifier-taken";
  /** {@code lens/identifier-reserved} (HTTP 409). */
  public static final String LENS_IDENTIFIER_RESERVED = "lens/identifier-reserved";
  /** {@code author/not-found} (HTTP 404). */
  public static final String AUTHOR_NOT_FOUND = "author/not-found";
  /** {@code author/changed} (HTTP 409). */
  public static final String AUTHOR_CHANGED = "author/changed";
  /** {@code author/status-until-invalid} (HTTP 422). */
  public static final String AUTHOR_STATUS_UNTIL_INVALID = "author/status-until-invalid";
  /** {@code site/not-found} (HTTP 404). */
  public static final String SITE_NOT_FOUND = "site/not-found";
  /** {@code human-check/required} (HTTP 403). */
  public static final String HUMAN_CHECK_REQUIRED = "human-check/required";
  /** {@code turnstile/failed} (HTTP 403). */
  public static final String TURNSTILE_FAILED = "turnstile/failed";
  /** {@code turnstile/unavailable} (HTTP 503). */
  public static final String TURNSTILE_UNAVAILABLE = "turnstile/unavailable";
  /** {@code site/changed} (HTTP 409). */
  public static final String SITE_CHANGED = "site/changed";
  /** {@code custom-domain/not-found} (HTTP 404). */
  public static final String CUSTOM_DOMAIN_NOT_FOUND = "custom-domain/not-found";
  /** {@code custom-domain/hostname-taken} (HTTP 409). */
  public static final String CUSTOM_DOMAIN_HOSTNAME_TAKEN = "custom-domain/hostname-taken";
  /** {@code custom-domain/limit-reached} (HTTP 409). */
  public static final String CUSTOM_DOMAIN_LIMIT_REACHED = "custom-domain/limit-reached";
  /** {@code custom-domain/unavailable} (HTTP 503). */
  public static final String CUSTOM_DOMAIN_UNAVAILABLE = "custom-domain/unavailable";
  /** {@code site/limit-reached} (HTTP 409). */
  public static final String SITE_LIMIT_REACHED = "site/limit-reached";
  /** {@code site/origin-not-allowed} (HTTP 403). */
  public static final String SITE_ORIGIN_NOT_ALLOWED = "site/origin-not-allowed";
  /** {@code picker/token-required} (HTTP 401). */
  public static final String PICKER_TOKEN_REQUIRED = "picker/token-required";
  /** {@code picker/token-invalid} (HTTP 401). */
  public static final String PICKER_TOKEN_INVALID = "picker/token-invalid";
  /** {@code picker/token-expired} (HTTP 401). */
  public static final String PICKER_TOKEN_EXPIRED = "picker/token-expired";
  /** {@code picker/rate-limited} (HTTP 429). */
  public static final String PICKER_RATE_LIMITED = "picker/rate-limited";
  /** {@code comments/disabled} (HTTP 403). */
  public static final String COMMENTS_DISABLED = "comments/disabled";
  /** {@code comment-thread/not-found} (HTTP 404). */
  public static final String COMMENT_THREAD_NOT_FOUND = "comment-thread/not-found";
  /** {@code comment-thread/closed} (HTTP 409). */
  public static final String COMMENT_THREAD_CLOSED = "comment-thread/closed";
  /** {@code comment/not-found} (HTTP 404). */
  public static final String COMMENT_NOT_FOUND = "comment/not-found";
  /** {@code comment/not-own} (HTTP 403). */
  public static final String COMMENT_NOT_OWN = "comment/not-own";
  /** {@code comment/edit-refused} (HTTP 422). */
  public static final String COMMENT_EDIT_REFUSED = "comment/edit-refused";
  /** {@code comment/parent-not-found} (HTTP 422). */
  public static final String COMMENT_PARENT_NOT_FOUND = "comment/parent-not-found";
  /** {@code comment/removed-by-moderation} (HTTP 409). */
  public static final String COMMENT_REMOVED_BY_MODERATION = "comment/removed-by-moderation";
  /** {@code comment/rate-limited} (HTTP 429). */
  public static final String COMMENT_RATE_LIMITED = "comment/rate-limited";
  /** {@code commenter/session-required} (HTTP 401). */
  public static final String COMMENTER_SESSION_REQUIRED = "commenter/session-required";
  /** {@code commenter/session-invalid} (HTTP 401). */
  public static final String COMMENTER_SESSION_INVALID = "commenter/session-invalid";
  /** {@code commenter/token-invalid} (HTTP 401). */
  public static final String COMMENTER_TOKEN_INVALID = "commenter/token-invalid";
  /** {@code commenter/token-expired} (HTTP 401). */
  public static final String COMMENTER_TOKEN_EXPIRED = "commenter/token-expired";
  /** {@code commenter/erased} (HTTP 409). */
  public static final String COMMENTER_ERASED = "commenter/erased";
  /** {@code commenter/sign-in-disabled} (HTTP 403). */
  public static final String COMMENTER_SIGN_IN_DISABLED = "commenter/sign-in-disabled";
  /** {@code commenter/email-code-invalid} (HTTP 400). */
  public static final String COMMENTER_EMAIL_CODE_INVALID = "commenter/email-code-invalid";
  /** {@code commenter/restricted} (HTTP 403). */
  public static final String COMMENTER_RESTRICTED = "commenter/restricted";
  /** {@code commenter-avatar/uploads-disabled} (HTTP 403). */
  public static final String COMMENTER_AVATAR_UPLOADS_DISABLED = "commenter-avatar/uploads-disabled";
  /** {@code comment-attachments/disabled} (HTTP 403). */
  public static final String COMMENT_ATTACHMENTS_DISABLED = "comment-attachments/disabled";
  /** {@code comment-attachments/not-found} (HTTP 404). */
  public static final String COMMENT_ATTACHMENTS_NOT_FOUND = "comment-attachments/not-found";
  /** {@code comment-attachments/too-many} (HTTP 409). */
  public static final String COMMENT_ATTACHMENTS_TOO_MANY = "comment-attachments/too-many";
  /** {@code author-avatar/changed} (HTTP 409). */
  public static final String AUTHOR_AVATAR_CHANGED = "author-avatar/changed";
  /** {@code hash-list/not-found} (HTTP 404). */
  public static final String HASH_LIST_NOT_FOUND = "hash-list/not-found";
  /** {@code hash-list-entry/not-found} (HTTP 404). */
  public static final String HASH_LIST_ENTRY_NOT_FOUND = "hash-list-entry/not-found";
  /** {@code hash-list/limit-reached} (HTTP 409). */
  public static final String HASH_LIST_LIMIT_REACHED = "hash-list/limit-reached";
  /** {@code hash-list-entry/limit-reached} (HTTP 409). */
  public static final String HASH_LIST_ENTRY_LIMIT_REACHED = "hash-list-entry/limit-reached";
  /** {@code hash-list-entry/quality-too-low} (HTTP 422). */
  public static final String HASH_LIST_ENTRY_QUALITY_TOO_LOW = "hash-list-entry/quality-too-low";
  /** {@code hash-list/asset-not-hashed} (HTTP 409). */
  public static final String HASH_LIST_ASSET_NOT_HASHED = "hash-list/asset-not-hashed";
  /** {@code policy/not-found} (HTTP 404). */
  public static final String POLICY_NOT_FOUND = "policy/not-found";
  /** {@code policy/revision-conflict} (HTTP 409). */
  public static final String POLICY_REVISION_CONFLICT = "policy/revision-conflict";
  /** {@code policy/projects-changed} (HTTP 409). */
  public static final String POLICY_PROJECTS_CHANGED = "policy/projects-changed";
  /** {@code policy/in-use} (HTTP 409). */
  public static final String POLICY_IN_USE = "policy/in-use";
  /** {@code policy/used-by-another-project} (HTTP 409). */
  public static final String POLICY_USED_BY_ANOTHER_PROJECT = "policy/used-by-another-project";
  /** {@code policy/no-preset} (HTTP 400). */
  public static final String POLICY_NO_PRESET = "policy/no-preset";
  /** {@code policy/preset-version-conflict} (HTTP 409). */
  public static final String POLICY_PRESET_VERSION_CONFLICT = "policy/preset-version-conflict";
  /** {@code policy/preset-update-unavailable} (HTTP 409). */
  public static final String POLICY_PRESET_UPDATE_UNAVAILABLE = "policy/preset-update-unavailable";
  /** {@code policy/automatic-updates-unavailable} (HTTP 409). */
  public static final String POLICY_AUTOMATIC_UPDATES_UNAVAILABLE = "policy/automatic-updates-unavailable";
  /** {@code uploader/not-found} (HTTP 404). */
  public static final String UPLOADER_NOT_FOUND = "uploader/not-found";
  /** {@code uploader/disabled} (HTTP 403). */
  public static final String UPLOADER_DISABLED = "uploader/disabled";
  /** {@code uploader/token-required} (HTTP 401). */
  public static final String UPLOADER_TOKEN_REQUIRED = "uploader/token-required";
  /** {@code remote-url/not-allowed} (HTTP 403). */
  public static final String REMOTE_URL_NOT_ALLOWED = "remote-url/not-allowed";
  /** {@code upload/rate-limit-reached} (HTTP 429). */
  public static final String UPLOAD_RATE_LIMIT_REACHED = "upload/rate-limit-reached";
  /** {@code uploader/daily-limit-reached} (HTTP 429). */
  public static final String UPLOADER_DAILY_LIMIT_REACHED = "uploader/daily-limit-reached";
  /** {@code uploader/origin-not-allowed} (HTTP 403). */
  public static final String UPLOADER_ORIGIN_NOT_ALLOWED = "uploader/origin-not-allowed";
  /** {@code uploader/field-not-allowed} (HTTP 400). */
  public static final String UPLOADER_FIELD_NOT_ALLOWED = "uploader/field-not-allowed";
  /** {@code uploader/revision-conflict} (HTTP 409): the uploader changed since the revision sent; {@code details} has its {@code key} and current {@code revision}. */
  public static final String UPLOADER_REVISION_CONFLICT = "uploader/revision-conflict";
  /** {@code uploader/key-taken} (HTTP 409). */
  public static final String UPLOADER_KEY_TAKEN = "uploader/key-taken";
  /** {@code uploader/daily-limit-required} (HTTP 400). */
  public static final String UPLOADER_DAILY_LIMIT_REQUIRED = "uploader/daily-limit-required";
  /** {@code uploader/invalid-folder} (HTTP 400). */
  public static final String UPLOADER_INVALID_FOLDER = "uploader/invalid-folder";
  /** {@code uploader/invalid-site} (HTTP 400): the site isn't one of the project's. */
  public static final String UPLOADER_INVALID_SITE = "uploader/invalid-site";
  /** {@code uploader/invalid-policy} (HTTP 400). */
  public static final String UPLOADER_INVALID_POLICY = "uploader/invalid-policy";
  /** {@code project-settings/revision-conflict} (HTTP 409). */
  public static final String PROJECT_SETTINGS_REVISION_CONFLICT = "project-settings/revision-conflict";
  /** {@code search/estimate-changed} (HTTP 409): {@code details.indexingUnits} has the new estimate. */
  public static final String SEARCH_ESTIMATE_CHANGED = "search/estimate-changed";
  /** {@code metadata-field/not-found} (HTTP 404). */
  public static final String METADATA_FIELD_NOT_FOUND = "metadata-field/not-found";
  /** {@code upload-token/invalid} (HTTP 401). */
  public static final String UPLOAD_TOKEN_INVALID = "upload-token/invalid";
  /** {@code upload-token/expired} (HTTP 401). */
  public static final String UPLOAD_TOKEN_EXPIRED = "upload-token/expired";
  /** {@code upload-token/used} (HTTP 409). */
  public static final String UPLOAD_TOKEN_USED = "upload-token/used";
  /** {@code remote-url/invalid} (HTTP 400). */
  public static final String REMOTE_URL_INVALID = "remote-url/invalid";
  /** {@code remote-url/unavailable} (HTTP 422). */
  public static final String REMOTE_URL_UNAVAILABLE = "remote-url/unavailable";
  /** {@code appeal/not-found} (HTTP 404). */
  public static final String APPEAL_NOT_FOUND = "appeal/not-found";
  /** {@code appeal/judgment-not-found} (HTTP 404). */
  public static final String APPEAL_JUDGMENT_NOT_FOUND = "appeal/judgment-not-found";
  /** {@code bundle/not-a-bundle} (HTTP 409): the asset named as a part's {@code parentId}, or completed, isn't a bundle. */
  public static final String BUNDLE_NOT_A_BUNDLE = "bundle/not-a-bundle";
  /** {@code bundle/closed} (HTTP 409): the bundle was completed or expired; {@code details.status} says which. */
  public static final String BUNDLE_CLOSED = "bundle/closed";
  /** {@code bundle/nested} (HTTP 400): a bundle can't be a part of another bundle. */
  public static final String BUNDLE_NESTED = "bundle/nested";
  /** {@code bundle/too-many-parts} (HTTP 409): the bundle has as many parts as it can hold; {@code details.limit} says how many. */
  public static final String BUNDLE_TOO_MANY_PARTS = "bundle/too-many-parts";
  /** {@code bundle/empty} (HTTP 409): a bundle needs a part before it is completed. */
  public static final String BUNDLE_EMPTY = "bundle/empty";
  /** {@code bundle/part-field-not-allowed} (HTTP 400): a part can't set the field {@code details.field} names. */
  public static final String BUNDLE_PART_FIELD_NOT_ALLOWED = "bundle/part-field-not-allowed";
  /** {@code context/content-not-retained} (HTTP 400). */
  public static final String CONTEXT_CONTENT_NOT_RETAINED = "context/content-not-retained";
  /** {@code appeal/asset-not-found} (HTTP 404). */
  public static final String APPEAL_ASSET_NOT_FOUND = "appeal/asset-not-found";
  /** {@code appeal/permission-denied} (HTTP 403). */
  public static final String APPEAL_PERMISSION_DENIED = "appeal/permission-denied";
  /** {@code appeal/already-reviewed} (HTTP 409). */
  public static final String APPEAL_ALREADY_REVIEWED = "appeal/already-reviewed";
  /** {@code appeal/decision-changed} (HTTP 409). */
  public static final String APPEAL_DECISION_CHANGED = "appeal/decision-changed";
  /** {@code appeal/invalid-action} (HTTP 400). */
  public static final String APPEAL_INVALID_ACTION = "appeal/invalid-action";
  /** {@code appeal/content-unavailable} (HTTP 409). */
  public static final String APPEAL_CONTENT_UNAVAILABLE = "appeal/content-unavailable";

  /** A request could not be sent or its response could not be read (connection, TLS, protocol). */
  public static final String SDK_TRANSPORT_ERROR = "sdk/transport-error";
  /** A request did not complete within its timeout. */
  public static final String SDK_TIMEOUT = "sdk/timeout";
  /** The calling thread was interrupted while a request was in flight. */
  public static final String SDK_CANCELLED = "sdk/cancelled";
  /** The API answered with a body the SDK could not read as the expected model. */
  public static final String SDK_INVALID_RESPONSE = "sdk/invalid-response";
  /** The API answered with an error status and no CalmLens error body. */
  public static final String SDK_HTTP_ERROR = "sdk/http-error";
  /** A response body exceeded the configured size limit. */
  public static final String SDK_RESPONSE_TOO_LARGE = "sdk/response-too-large";
  /** A method argument is missing or invalid; nothing was sent. */
  public static final String SDK_INVALID_ARGUMENT = "sdk/invalid-argument";
  /** A client option is missing or invalid. */
  public static final String SDK_INVALID_CONFIG = "sdk/invalid-config";
  /** The client was used after {@link CalmLensServerClient#close()}. */
  public static final String SDK_CLIENT_CLOSED = "sdk/client-closed";
  /** A webhook delivery failed signature or timestamp verification. */
  public static final String SDK_INVALID_WEBHOOK_SIGNATURE = "sdk/invalid-webhook-signature";
  /** A verified webhook body is not a CalmLens event. */
  public static final String SDK_INVALID_WEBHOOK_PAYLOAD = "sdk/invalid-webhook-payload";

  private static final Map<String, Integer> STATUSES = Map.ofEntries(
      Map.entry(VIEWER_CLAIMS_INVALID, 400),
      Map.entry(VIEWER_AGE_CONFIRMATION_REQUIRED, 403),
      Map.entry(VIEWER_REGION_INVALID, 400),
      Map.entry(VIEWER_REGION_REQUIRED, 403),
      Map.entry(ASSET_REGIONAL_EVIDENCE_REQUIRED, 403),
      Map.entry(SIGNED_URL_EXPIRED, 403),
      Map.entry(SIGNED_URL_INVALID, 403),
      Map.entry(SIGNED_URL_SIGNER_CANNOT_SHARE, 403),
      Map.entry(SIGNED_URL_NOT_GRANTED, 403),
      Map.entry(VALIDATION_INVALID_REQUEST, 400),
      Map.entry(VALIDATION_INVALID_TYPE, 400),
      Map.entry(VALIDATION_TOO_SMALL, 400),
      Map.entry(VALIDATION_TOO_BIG, 400),
      Map.entry(VALIDATION_INVALID_FORMAT, 400),
      Map.entry(VALIDATION_INVALID_VALUE, 400),
      Map.entry(VALIDATION_UNKNOWN_FIELD, 400),
      Map.entry(REQUEST_UNSUPPORTED_CONTENT_TYPE, 415),
      Map.entry(FILTER_INVALID, 400),
      Map.entry(ORDERING_UNSUPPORTED_FIELD, 400),
      Map.entry(REQUEST_ROUTE_NOT_FOUND, 404),
      Map.entry(SERVER_INTERNAL_ERROR, 500),
      Map.entry(AUTH_UNAUTHENTICATED, 401),
      Map.entry(SESSION_TOKEN_EXPIRED, 401),
      Map.entry(SESSION_TOKEN_INVALID, 401),
      Map.entry(SEARCH_UNAVAILABLE, 503),
      Map.entry(TRANSFORM_INVALID, 400),
      Map.entry(TRANSFORM_OPTIONS_INVALID, 400),
      Map.entry(TRANSFORM_SIGNATURE_REQUIRED, 403),
      Map.entry(TRANSFORM_SIGNATURE_INVALID, 403),
      Map.entry(REMOTE_URL_TOO_MANY_REDIRECTS, 400),
      Map.entry(CURSOR_INVALID, 400),
      Map.entry(API_KEY_MISSING, 401),
      Map.entry(API_KEY_INVALID, 401),
      Map.entry(API_KEY_PROJECT_MISMATCH, 403),
      Map.entry(API_KEY_NOT_ACCEPTED, 403),
      Map.entry(AUTH_PERMISSION_DENIED, 403),
      Map.entry(UPLOAD_TOO_LARGE, 413),
      Map.entry(IMAGE_INVALID, 422),
      Map.entry(IMAGE_TOO_LARGE, 422),
      Map.entry(DOCUMENT_TOO_MANY_ITEMS, 422),
      Map.entry(MEDIA_DURATION_LIMIT, 422),
      Map.entry(USAGE_FREE_UPLOADS_EXHAUSTED, 403),
      Map.entry(BILLING_REQUIRED, 409),
      Map.entry(PAYMENT_METHOD_REQUIRED, 409),
      Map.entry(USAGE_UPLOADS_PAUSED, 402),
      Map.entry(UPLOAD_UNSUPPORTED_TYPE, 415),
      Map.entry(UPLOAD_PAYLOAD_INVALID, 400),
      Map.entry(UPLOAD_OPTIONS_IN_QUERY, 400),
      Map.entry(UPLOAD_USE_UPLOAD_PART, 409),
      Map.entry(UPLOAD_NOT_OPEN, 409),
      Map.entry(UPLOAD_PART_INVALID_NUMBER, 409),
      Map.entry(UPLOAD_MISSING, 409),
      Map.entry(UPLOAD_SIZE_MISMATCH, 400),
      Map.entry(IDEMPOTENCY_INVALID_KEY, 400),
      Map.entry(IDEMPOTENCY_KEY_REUSED, 409),
      Map.entry(IDEMPOTENCY_REQUEST_IN_PROGRESS, 409),
      Map.entry(ASSET_NO_RENDERED_VERSION, 404),
      Map.entry(ASSET_NOT_FOUND, 404),
      Map.entry(ASSET_NOT_AVAILABLE, 403),
      Map.entry(ASSET_CHILD_NOT_DELETABLE, 409),
      Map.entry(ASSET_CHILD_NOT_MOVABLE, 409),
      Map.entry(PROJECT_NOT_FOUND, 404),
      Map.entry(ASSET_REVIEW_CHANGED, 409),
      Map.entry(ASSET_REVIEW_NOTE_REQUIRED, 400),
      Map.entry(ASSET_UPDATE_FAILED, 500),
      Map.entry(ASSET_HELD, 423),
      Map.entry(ASSET_PROCESSING, 409),
      Map.entry(ASSET_DECISION_NOT_ALLOWED, 409),
      Map.entry(ASSET_DECISION_UNCHANGED, 409),
      Map.entry(ASSET_NOT_RETRYABLE, 409),
      Map.entry(ASSET_CONTENT_UNAVAILABLE, 409),
      Map.entry(ASSET_CONTENT_PURGED, 409),
      Map.entry(ASSET_NOT_REVIEWABLE, 409),
      Map.entry(ASSET_NOT_TRASHED, 409),
      Map.entry(ASSET_VERSION_NOT_RESTORABLE, 409),
      Map.entry(ASSET_EXTERNAL_ID_TAKEN, 409),
      Map.entry(SUPPORT_TICKET_NOT_FOUND, 404),
      Map.entry(ASSET_DUPLICATE_EXTERNAL_ID, 409),
      Map.entry(FOLDER_NOT_FOUND, 404),
      Map.entry(FOLDER_DUPLICATE_NAME, 409),
      Map.entry(FOLDER_NOT_EMPTY, 409),
      Map.entry(FOLDER_PARENT_CYCLE, 409),
      Map.entry(LENS_NOT_FOUND, 404),
      Map.entry(LENS_IDENTIFIER_TAKEN, 409),
      Map.entry(LENS_IDENTIFIER_RESERVED, 409),
      Map.entry(AUTHOR_NOT_FOUND, 404),
      Map.entry(AUTHOR_CHANGED, 409),
      Map.entry(AUTHOR_STATUS_UNTIL_INVALID, 422),
      Map.entry(SITE_NOT_FOUND, 404),
      Map.entry(HUMAN_CHECK_REQUIRED, 403),
      Map.entry(TURNSTILE_FAILED, 403),
      Map.entry(TURNSTILE_UNAVAILABLE, 503),
      Map.entry(SITE_CHANGED, 409),
      Map.entry(CUSTOM_DOMAIN_NOT_FOUND, 404),
      Map.entry(CUSTOM_DOMAIN_HOSTNAME_TAKEN, 409),
      Map.entry(CUSTOM_DOMAIN_LIMIT_REACHED, 409),
      Map.entry(CUSTOM_DOMAIN_UNAVAILABLE, 503),
      Map.entry(SITE_LIMIT_REACHED, 409),
      Map.entry(SITE_ORIGIN_NOT_ALLOWED, 403),
      Map.entry(PICKER_TOKEN_REQUIRED, 401),
      Map.entry(PICKER_TOKEN_INVALID, 401),
      Map.entry(PICKER_TOKEN_EXPIRED, 401),
      Map.entry(PICKER_RATE_LIMITED, 429),
      Map.entry(COMMENTS_DISABLED, 403),
      Map.entry(COMMENT_THREAD_NOT_FOUND, 404),
      Map.entry(COMMENT_THREAD_CLOSED, 409),
      Map.entry(COMMENT_NOT_FOUND, 404),
      Map.entry(COMMENT_NOT_OWN, 403),
      Map.entry(COMMENT_EDIT_REFUSED, 422),
      Map.entry(COMMENT_PARENT_NOT_FOUND, 422),
      Map.entry(COMMENT_REMOVED_BY_MODERATION, 409),
      Map.entry(COMMENT_RATE_LIMITED, 429),
      Map.entry(COMMENTER_SESSION_REQUIRED, 401),
      Map.entry(COMMENTER_SESSION_INVALID, 401),
      Map.entry(COMMENTER_TOKEN_INVALID, 401),
      Map.entry(COMMENTER_TOKEN_EXPIRED, 401),
      Map.entry(COMMENTER_ERASED, 409),
      Map.entry(COMMENTER_SIGN_IN_DISABLED, 403),
      Map.entry(COMMENTER_EMAIL_CODE_INVALID, 400),
      Map.entry(COMMENTER_RESTRICTED, 403),
      Map.entry(COMMENTER_AVATAR_UPLOADS_DISABLED, 403),
      Map.entry(COMMENT_ATTACHMENTS_DISABLED, 403),
      Map.entry(COMMENT_ATTACHMENTS_NOT_FOUND, 404),
      Map.entry(COMMENT_ATTACHMENTS_TOO_MANY, 409),
      Map.entry(AUTHOR_AVATAR_CHANGED, 409),
      Map.entry(HASH_LIST_NOT_FOUND, 404),
      Map.entry(HASH_LIST_ENTRY_NOT_FOUND, 404),
      Map.entry(HASH_LIST_LIMIT_REACHED, 409),
      Map.entry(HASH_LIST_ENTRY_LIMIT_REACHED, 409),
      Map.entry(HASH_LIST_ENTRY_QUALITY_TOO_LOW, 422),
      Map.entry(HASH_LIST_ASSET_NOT_HASHED, 409),
      Map.entry(POLICY_NOT_FOUND, 404),
      Map.entry(POLICY_REVISION_CONFLICT, 409),
      Map.entry(POLICY_PROJECTS_CHANGED, 409),
      Map.entry(POLICY_IN_USE, 409),
      Map.entry(POLICY_USED_BY_ANOTHER_PROJECT, 409),
      Map.entry(POLICY_NO_PRESET, 400),
      Map.entry(POLICY_PRESET_VERSION_CONFLICT, 409),
      Map.entry(POLICY_PRESET_UPDATE_UNAVAILABLE, 409),
      Map.entry(POLICY_AUTOMATIC_UPDATES_UNAVAILABLE, 409),
      Map.entry(UPLOADER_NOT_FOUND, 404),
      Map.entry(UPLOADER_DISABLED, 403),
      Map.entry(UPLOADER_TOKEN_REQUIRED, 401),
      Map.entry(REMOTE_URL_NOT_ALLOWED, 403),
      Map.entry(UPLOAD_RATE_LIMIT_REACHED, 429),
      Map.entry(UPLOADER_DAILY_LIMIT_REACHED, 429),
      Map.entry(UPLOADER_ORIGIN_NOT_ALLOWED, 403),
      Map.entry(UPLOADER_FIELD_NOT_ALLOWED, 400),
      Map.entry(UPLOADER_REVISION_CONFLICT, 409),
      Map.entry(UPLOADER_KEY_TAKEN, 409),
      Map.entry(UPLOADER_DAILY_LIMIT_REQUIRED, 400),
      Map.entry(UPLOADER_INVALID_FOLDER, 400),
      Map.entry(UPLOADER_INVALID_SITE, 400),
      Map.entry(UPLOADER_INVALID_POLICY, 400),
      Map.entry(PROJECT_SETTINGS_REVISION_CONFLICT, 409),
      Map.entry(SEARCH_ESTIMATE_CHANGED, 409),
      Map.entry(METADATA_FIELD_NOT_FOUND, 404),
      Map.entry(UPLOAD_TOKEN_INVALID, 401),
      Map.entry(UPLOAD_TOKEN_EXPIRED, 401),
      Map.entry(UPLOAD_TOKEN_USED, 409),
      Map.entry(REMOTE_URL_INVALID, 400),
      Map.entry(REMOTE_URL_UNAVAILABLE, 422),
      Map.entry(APPEAL_NOT_FOUND, 404),
      Map.entry(APPEAL_JUDGMENT_NOT_FOUND, 404),
      Map.entry(BUNDLE_NOT_A_BUNDLE, 409),
      Map.entry(BUNDLE_CLOSED, 409),
      Map.entry(BUNDLE_NESTED, 400),
      Map.entry(BUNDLE_TOO_MANY_PARTS, 409),
      Map.entry(BUNDLE_EMPTY, 409),
      Map.entry(BUNDLE_PART_FIELD_NOT_ALLOWED, 400),
      Map.entry(CONTEXT_CONTENT_NOT_RETAINED, 400),
      Map.entry(APPEAL_ASSET_NOT_FOUND, 404),
      Map.entry(APPEAL_PERMISSION_DENIED, 403),
      Map.entry(APPEAL_ALREADY_REVIEWED, 409),
      Map.entry(APPEAL_DECISION_CHANGED, 409),
      Map.entry(APPEAL_INVALID_ACTION, 400),
      Map.entry(APPEAL_CONTENT_UNAVAILABLE, 409));

  /**
   * The HTTP status the API returns with a public API error code, or empty for an unknown code and
   * for {@code sdk/*} codes.
   *
   * @param code an error code such as {@link #ASSET_NOT_FOUND}
   * @return the HTTP status for that code
   */
  public static Optional<Integer> httpStatus(String code) {
    return Optional.ofNullable(code == null ? null : STATUSES.get(code));
  }

  /** @return every public API error code with its HTTP status */
  public static Map<String, Integer> apiStatuses() { return STATUSES; }
}
