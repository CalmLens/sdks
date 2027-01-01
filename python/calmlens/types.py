"""The API's types: result objects and the dicts that options take.

Every method returns a :class:`~calmlens.CalmLensObject` (or a :class:`~calmlens.ListObject` page)
read through typed snake_case attributes, such as ``asset.classification.moderation.decision``.
Fields added by newer API versions stay readable, and ``to_dict()`` returns the API's JSON.
Enum-like result values (``status``, ``type``, ``visibility``, ...) are typed as the known literals
*or* ``str``: values this SDK version doesn't list never fail decoding or type checking. Compare
them against the literals below, and treat unknown values as "not allowed".

Options are keyword arguments in snake_case. A dict option, such as ``processing_options``, is a
``...Params`` ``TypedDict`` with snake_case keys, and takes the closed literal sets the API
accepts. Transform options keep the CDN's names, and metadata values are sent as given.
"""
from collections.abc import Mapping
from typing import Any, BinaryIO, Dict, List, Literal, Optional, TypedDict, Union

from ._object import CalmLensObject, ListObject
from .qualifiers import ModerationQualifier

class ViewerClaims(TypedDict, total=False):
    """Optional customer assertions for CDN delivery.

    ``region`` is the viewer's ISO 3166-1 alpha-2 country, such as ``DE``. ``ageConfirmed`` is
    your platform's confirmation that the viewer passed its age check, and defaults to false.
    Viewer claims are assertions from your application; CalmLens doesn't verify them. Default claims (no region, age
    not confirmed) are left out of URLs so default URLs stay cacheable.
    """
    region: str
    age_confirmed: bool


__all__ = [
    "ModerationQualifier", "ModerationContextItem", "ModerationContext", "IMAGE_TRANSFORM_COLOUR_KEYS",
    "AssetBatchOperation", "BatchAssetsResponse",
    "PolicyRuleSnapshot", "CategoryPolicySettingsSnapshot", "CategoryPolicySource", "CategoryPolicyDefaultSource", "CategoryPolicyRuleSource", "RegionalDecision",
    "ViewerClaims", "CategoryPolicyScore", "AgeRange", "Asset", "AssetClassificationFailureReason", "AssetContent",
    "AssetContentRemovalReason", "AssetContentStatus", "Actor", "ActorType", "AssetHistoryActor", "AssetHistoryEntry",
    "AssetHistoryModerated", "AssetHistoryReviewRequested", "AssetHistoryReported", "AssetHistoryDecided",
    "AssetHistoryContentRemoved", "UsedModerationContext",
    "AssetModeration", "AssetAutomatedModeration", "AssetReviewDecision", "AssetPendingReview", "AssetReviewRequest", "HumanReviewReason", "DecisionPolicy", "DecisionPolicyPreset", "ModerationRaw", "AssetModerationDecision",
    "AssetModerationStatus", "AssetPage", "AssetTimelinePage", "AssetTimelineSegment", "AssetClassification", "ClassificationProgress",
    "AssetUpload", "AssetBundle", "AssetBundleStatus", "BundleSubAssetParams", "AssetClassificationStatus", "AssetSearchMatch", "AssetSearchMatchField", "AssetSearchResponse", "AssetType",
    "SimilarAsset", "SimilarAssets", "SimilarAssetsMode", "SimilarAssetsStatus", "AutoTaggingFeatureOptions", "AutoTaggingFeatureParams", "AutoTaggingStatus",
    "DeleteAssetResult",
    "BinaryData", "BoundingBox", "CategoryResult", "CdnResource", "CdnTransform", "Checksums",
    "ClassificationCategories", "ClassificationCategory", "ModerationCategory", "DecisionReason", "PostRemoval", "Content", "DetectedFace", "DetectedPerson", "EvaluatedCategoryResult",
    "EvaluatedFaceDetectionResult", "EvaluatedPersonDetectionResult", "EvaluatedQualifierResult", "Event", "EventFact", "EventResource", "EventResourceKind", "EventFactKey", "EventFactValue",
    "EventSeverity", "EventType", "KnownEventType", "KnownPolicyPresetId", "ModerationSource", "EventsPage",
    "ExtractedText", "FaceDetectionFeatureOptions", "FaceDetectionRequirement", "FaceDetectionResult", "FileMetadata", "FileMetadataLocation", "Folder",
    "FolderPage", "AssetRendered", "AssetRenderedKind", "AssetHls", "AssetHlsRendition", "AssetCaptions", "StreamMaxResolution", "StreamingFeatureOptions",
    "AssetPreview", "AssetModerationTimeline", "AssetInfo", "AssetInfoContent", "AssetAvailability", "ImageTransformBorder",
    "ImageTransformDropShadow", "ImageTransformDuotone", "ImageTransformGravityPoint", "ImageTransformOptions", "ImageTransformOverlay", "ImageTransformSpriteOptions", "ImageTransformTrim", "ImageTransformTrimBorder", "InlineExtractedText", "Lens",
    "LensDefinition", "LensType", "Likelihood", "MediaClassificationSegment", "MediaSegmentSource",
    "ModerationAction", "NotEvaluatedCategoryResult", "NotEvaluatedFaceDetectionResult", "FeatureNotEvaluatedReason", "NotEvaluatedFeatureResult", "NotEvaluatedQualifierResult", "NotEvaluatedReason",
    "OcrFeatureOptions", "PartContent", "PartialCategoryResult", "PersonDetectionFeatureOptions", "PersonDetectionResult", "ProcessingFeatures",
    "ProcessingOptions", "QualifierResult", "QualifierResults", "SafetyHold", "SafetyHoldReason", "SearchMode",
    "SemanticStatus", "ServeInit", "SignedAssetUrl", "StoredExtractedText", "SignedClientToken", "Visibility",
    "WebhookEventPayload", "ImageTransformRedaction", "TextRegion", "DetectedQrCode", "DetectedLink", "EvaluatedLinkDetectionResult", "LinkDetectionResult",
    "ProvenanceSignal", "EvaluatedAiGeneratedDetectionResult", "AiGeneratedDetectionResult", "LinkDetectionFeatureOptions", "AiGeneratedDetectionFeatureOptions", "HashMatch", "HashListAction", "HashList", "HashListEntry",
    "HashListPage", "HashListEntryPage", "AuthorStatus", "AuthorAvatar", "AuthorProfile", "Author", "AuthorPage", "UploadAuthor", "UploadFolder",
    "AuthorSignalKind", "AuthorSignalOutcome", "AuthorSignal", "AuthorSignalList", "HumanCheckMode",
    "DiscussionPremoderation", "DiscussionSort", "DiscussionThreadStatus", "DiscussionThreadVisibility", "DiscussionPostStatus", "DiscussionImportStatus", "PostAttachmentType", "SiteColorScheme", "SiteThemePalette", "SiteTheme", "DiscussionSignIn", "DiscussionSettings", "CustomDomainStatus", "CustomDomainDnsRecord", "CustomDomain", "CustomDomainPage", "SharedPageStatus", "SharedPageSection", "SharedPageSectionParams", "SharedPageCollection", "SharedPageCollectionParams", "SharedPage", "SharedPagePage", "DiscussionSignInParams", "SiteThemePaletteParams", "SiteThemeParams", "DiscussionSettingsParams", "DiscussionSignInPatch", "DiscussionSettingsPatch", "SiteThemePalettePatch", "SiteThemePatch", "DiscussionImportThreadParams", "DiscussionImportAuthorParams", "DiscussionImportAttachmentParams", "DiscussionImportLineParams", "DiscussionImportFailure", "DiscussionImportResult", "DiscussionThread", "DiscussionThreadPage", "PostAuthor", "PostAttachment", "DiscussionPost", "DiscussionPostPage", "ExportedPost", "ExportedLike", "AuthorExport", "SignClientTokenReadOptions", "SignClientTokenUploadOptions", "SignClientTokenAuthorOptions", "PolicyPresetId", "CategoryPolicySettings", "ProfanityPolicySettings", "ProfanityPolicySettingsParams", "ProfanityPolicySettingsPatch", "CategorySettings", "PolicySettings",
    "PolicyPresetMode", "PolicyPreset", "Policy", "PolicyPage", "LensPage", "EvaluatedOcrResult",
    "CategoryPolicySettingsPatch", "CategorySettingsPatch", "PolicySettingsPatch", "HumanReviewSettingsPatch",
    "PublicProjectSettingsPatch",
    "OcrResult", "Uploader", "UploaderAccess", "UploaderPage", "UploaderDefinition", "EnsureUploadersResponse",
    "UploaderTypeSettings", "UploaderTypeSettingsParams",
    "RemoteUrlRule", "AuthorRuleStatus", "AuthorSignalEffect", "AuthorRules", "AuthorRulesParams", "AuthorRulesPatch", "VelocitySignalRule", "RepetitionSignalRule", "AuthorSignalRules", "VelocitySignalRuleParams", "RepetitionSignalRuleParams", "AuthorSignalRulesParams", "VelocitySignalRulePatch", "RepetitionSignalRulePatch", "AuthorSignalRulesPatch", "HumanReviewSettings", "HumanReviewSettingsInput", "PublicProjectSettings", "PublicProjectSettingsInput",
    "ProjectSettingsResource", "ProjectUsage", "ProjectUsageDailyPoint", "ProjectUsageMeter", "ProjectUsagePeriod",
    "RetrieveProjectUsageOptions", "UsageMeterName", "UsagePeriod",
    "MetadataFieldType", "MetadataFieldIcon", "MetadataField", "MetadataFieldDefinition", "MetadataFieldsResource",
    "MetadataItemParams", "MetadataInput",
    "AiGeneratedDetectionFeatureParams", "CategoryPolicySettingsParams", "CategorySettingsParams", "FaceDetectionFeatureParams", "FaceDetectionRequirementParams", "ClassifyFaceDetectionFeatureParams", "LinkDetectionFeatureParams",
    "ModerationContextItemParams", "ModerationContextParams", "OcrFeatureParams", "PersonDetectionFeatureParams",
    "PolicyRuleSnapshotParams", "PolicySettingsParams", "DetectionFeaturesParams", "ProcessingFeaturesParams", "ProcessingParams", "RemoteUrlRuleParams", "RemoteUrlRulePatch", "StreamingFeatureParams",
]

# ---- Enum-like values -----------------------------------------------------------------------

#: Where an asset is in the pipeline (``classification.status``): ``queued`` while it waits for its
#: content (a multipart upload still receiving parts) or its turn, ``processing``, then
#: ``completed`` or ``failed``. The asset is settled once it is ``completed`` or ``failed``. New
#: statuses may be added.
AssetClassificationStatus = Union[Literal["queued", "processing", "completed", "failed"], str]
#: The moderation decision in force, which also decides delivery (``classification.moderation.decision``):
#: ``pending``, then ``allowed``, ``limited`` (delivered like ``allowed``, but marked so your app can
#: reduce its reach, such as keeping it out of recommendations, trending and notifications, ranking it
#: lower or collapsing it), ``age-restricted`` (delivered only through signed URLs or API keys),
#: ``blocked`` (not delivered, content kept) or ``purged`` (not delivered, content deleted). New
#: statuses may be added; never treat an unknown one as allowed.
AssetModerationStatus = Union[Literal["pending", "allowed", "limited", "age-restricted", "blocked", "purged"], str]
#: A moderation decision, such as a reviewer's in ``classification.moderation.history``. New values may be added.
AssetModerationDecision = Union[Literal["allowed", "limited", "age-restricted", "blocked", "purged"], str]
#: Whether CalmLens holds the content (``content.status``). New statuses may be added.
AssetContentStatus = Union[Literal["temporary", "stored", "removed"], str]
#: Why the content was removed (``content.removalReason``). New reasons may be added.
AssetContentRemovalReason = Union[Literal["policy", "retention", "requested", "parent-removed", "disposed"], str]
#: Why processing failed (``classification.failureReason``), while ``classification.status`` is
#: ``failed``. New reasons may be added.
AssetClassificationFailureReason = Union[Literal["file-too-large", "duration-limit", "resolution-limit",
                                                 "unsupported-format", "undecodable-content", "multiple-tracks",
                                                 "type-mismatch", "free-upload-text-limit", "media-limit",
                                                 "uploads-paused", "too-many-items", "website-unavailable",
                                                 "bundle-expired", "processing-error"], str]
#: Known asset types. New types may be added. A ``bundle`` has no content of its own: its sub-assets
#: are its children, moderated together for one decision.
AssetType = Union[Literal["image", "video", "audio", "plaintext-document", "multimedia-document", "website",
                          "file", "bundle"], str]
#: Where a bundle is (``bundle.status``): ``open`` while it takes sub-assets, ``completed`` once
#: ``assets.complete_bundle`` closed it, or ``expired`` when it wasn't completed in time. New
#: statuses may be added.
AssetBundleStatus = Union[Literal["open", "completed", "expired"], str]
#: Who can read retained content from the CDN (request values; responses may add others).
Visibility = Literal["public", "private"]
#: Where automatic tagging is for an asset that asks for it.
AutoTaggingStatus = Literal["pending", "done", "skipped", "failed"]
#: What a moderation policy does with content that crosses its threshold.
ModerationAction = Literal["allow", "limit", "age-restrict", "block", "purge"]
#: Why an asset is under a safety hold. New reasons may be added.
SafetyHoldReason = Union[Literal["suspected-illegal-content"], str]
#: The moderation categories a request can name, such as a decision's ``categories``.
ModerationCategory = Literal["sexual", "violence", "self-harm", "harassment", "hate", "criminal-activity",
                             "personal-information", "profanity", "spam", "ai-safety"]
#: Moderation categories in ``report.categories``. New categories may be added.
#: Why a reviewer restricts an asset or post that breaks no category.
DecisionReason = Literal["fake", "off-topic", "duplicate", "misleading", "legal", "other"]
ClassificationCategory = Union[ModerationCategory, str]
#: How likely content matches a category or label. New values may be added.
Likelihood = Union[Literal["very-unlikely", "unlikely", "possible", "likely", "very-likely"], str]
#: Why a category, qualifier or feature was not evaluated: ``not-supported`` (this processing
#: path cannot assess it) or ``unavailable`` (assessment produced no usable result).
NotEvaluatedReason = Union[Literal["not-supported", "unavailable"], str]
#: Why a processing feature has no findings of its own: ``not-supported``, ``unavailable``, or
#: ``in-children`` for a document or website, whose images are each a child asset with its own
#: result (list them with ``assets.list_children``).
FeatureNotEvaluatedReason = Union[Literal["not-supported", "unavailable", "in-children"], str]
#: Where a media segment's scores came from. New sources may be added.
MediaSegmentSource = Union[Literal["frame", "speech", "frame-text", "clip"], str]
#: Asset type a lens applies to (request values).
LensType = Literal["image", "video", "audio", "document", "website"]
#: A resource beneath an asset's CDN URL: ``original`` (the exact upload; under a signed URL only
#: one signed for it), ``rendered`` (the displayable file: an image in the
#: best format the client accepts, a PDF, or browser-safe video or audio), ``preview`` (a still
#: image that stands for the asset), ``placeholder`` (a small blurred PNG made from the preview: a
#: public asset's whatever its decision, a private asset's with a signed URL or download permission,
#: and ``asset/not-available`` until the preview is made, shortly after upload), ``hls`` (the HLS
#: master playlist of audio or video at ``hls/index.m3u8``, once ``content.hls.status`` is ``ready``; its
#: playlists and segments are the other files beneath ``hls/``), ``dash`` (the adaptive MPEG-DASH
#: manifest of audio or video at ``dash/manifest.mpd``; its segments are beneath ``dash/``), ``captions`` (WebVTT
#: captions of the speech in audio or video at ``captions.vtt``, once ``content.captions`` is set),
#: ``embed`` (an HTML page that shows
#: the asset, for an iframe) or ``info`` (the asset's display info, see :class:`AssetInfo`). Lenses
#: and transforms apply to ``preview`` and ``rendered``; the CDN refuses them on rendered audio
#: with ``transform/invalid``, and the SDK refuses them on every other resource.
CdnResource = Literal["original", "rendered", "preview", "placeholder", "hls", "dash", "captions", "embed", "info"]
#: How ``assets.search`` matches.
SearchMode = Literal["keyword", "semantic", "hybrid"]
#: Fields a search result matched on. New fields may be added.
AssetSearchMatchField = Union[Literal["name", "id", "externalId", "tags", "autoTags", "altText", "type", "content.format", "content.extension",
                                      "classification.moderation.decision", "content.extractedText", "visual",
                                      "transcript"], str]
#: How ``assets.find_similar`` compares assets: ``similar`` by what they show, say or read, or
#: ``duplicates`` for images that are the same picture (by perceptual hash).
SimilarAssetsMode = Literal["similar", "duplicates"]
#: Whether ``assets.find_similar`` ran: ``ready``, ``indexing`` (the asset isn't in the search index
#: yet), ``not-supported`` (it can't be compared this way) or ``unavailable`` (no search index). New
#: values may be added.
SimilarAssetsStatus = Union[Literal["ready", "indexing", "not-supported", "unavailable"], str]
#: The built-in policy presets this SDK version knows (request values).
KnownPolicyPresetId = Literal[
    "general-community", "children-platform", "education-support", "wholesome-community", "dating-app"]
#: A built-in policy preset. New presets may be added.
PolicyPresetId = Union[KnownPolicyPresetId, str]
#: What decided an automated moderation status (``classification.moderation.automated.source``). New
#: sources may be added.
ModerationSource = Union[Literal["policy", "hash-list", "mandatory-rule", "children"], str]
#: State of the project's semantic search index. New values may be added.
SemanticStatus = Union[Literal["disabled", "ready", "indexing", "unavailable"], str]
#: The event types this SDK version knows (request values, such as ``events.list`` ``types``).
KnownEventType = Literal["asset.uploaded", "asset.classified", "asset.region-restricted", "asset.allowed",
                         "asset.limited", "asset.age-restricted", "asset.blocked", "asset.purged", "asset.failed",
                         "asset.requirement-not-met",
                         "asset.progress-updated", "asset.media-ready", "asset.tagged", "asset.trashed", "asset.restored", "asset.deleted", "asset.replaced",
                         "asset.content-removed", "asset.retried",
                         "asset.review-requested", "asset.reported", "asset.review-completed", "asset.hash-matched",
                         "usage.free-uploads-exhausted", "usage.uploads-paused", "uploader.daily-limit-reached",
                         "author.status-changed", "author.signal-detected", "author.profile-changed", "author.deleted",
                         "post.created", "post.published", "post.deleted", "post.removed",
                         "post.restored", "post.featured", "post.unfeatured",
                         "thread.closed", "thread.reopened", "discussion.import-completed",
                         "project.member-joined", "project.member-removed", "project.member-left",
                         "project.member-role-changed", "project.invitation-sent", "project.transferred",
                         "api-key.created", "api-key.revoked", "api-key.deleted", "connector.disabled",
                         "connection.connected", "connection.disconnected", "connection.action-taken"]
#: Event types. New types may be added; ignore ones you don't handle.
EventType = Union[KnownEventType, str]
#: Default severity of an event type. New values may be added.
EventSeverity = Union[Literal["low", "high"], str]
#: Registered fact keys (kebab-case) across event types, plus ``test`` on test sends. Webhook,
#: Slack and email deliveries and the public events feed leave out facts that hold personal or
#: account data (names, email addresses, the organisation's ID).
EventFactKey = Union[Literal[
    "asset-name", "asset-type", "file-format", "parent-asset", "flagged-categories", "moderation-status",
    "automated-status", "region", "rule", "status", "note", "previous-status", "failure-reason",
    "completed-sections", "total-sections", "batch-id", "review-reason", "uncertain-categories", "child-asset",
    "child-status", "review-id", "decision", "applied-to-asset", "reviewer-name", "reviewer-categories",
    "reporter-id", "removal-reason", "removal-categories", "hash-list-id",
    "hash-list-name", "distance", "match-action",
    "limit", "used", "organisation-id", "reason", "resumes-at", "uploader-id", "uploader-name", "daily-limit",
    "member-user-id", "member-name", "role", "previous-role", "invitee-email", "previous-organisation-id",
    "previous-organisation-name", "organisation-name", "method", "api-keys-revoked", "connectors-paused",
    "key-id", "key-name", "created-by-name", "revoked-by-name", "deleted-by-name", "connector-id",
    "connector-name", "connector-type", "consecutive-failures", "last-error", "author-id", "status-until", "revision",
    "strikes", "signal", "outcome", "asset-id", "replaced-by-asset-id", "changes", "source", "name", "avatar-url",
    "reply-emails", "deleted-by", "thread-id", "thread-key", "thread-namespace", "post-id", "parent-id", "post-count", "post-count-sequence", "attachment-count", "removed-by", "imported", "skipped",
    "failed", "connection-id", "platform", "connection-name", "actions", "channel-id", "message-url",
    "timed-out-until", "external-id", "feature", "unmet-reason", "test",
], str]
#: A registered fact value: text, an integer count, a time in epoch milliseconds (such as
#: ``resumes-at``), a boolean, a list of values (such as ``flagged-categories``) or ``None``.
EventFactValue = Any

#: What a hash list's matches do (request values): ``flag`` reports matches, ``block`` also blocks
#: close matches. Responses may add others.
HashListAction = Literal["flag", "block"]

#: An author's status (request values): ``active``, ``watched`` (their uploads are held for review),
#: ``suspended`` (until ``statusUntil``) or ``banned``. Responses may add others.
AuthorStatus = Literal["active", "watched", "suspended", "banned"]

#: What an author signal saw: ``velocity`` (posting faster than a person could) or ``repetition``
#: (the same content again and again). New kinds may be added.
AuthorSignalKind = Union[Literal["velocity", "repetition"], str]

#: What an author signal did: ``strike`` (counted a strike), ``watch`` (watched the author) or
#: ``none``. New outcomes may be added.
AuthorSignalOutcome = Union[Literal["strike", "watch", "none"], str]

#: How a project checks visitors are people before they post a comment or start an upload through one
#: of its uploaders (request values): ``off``, ``invisible`` (runs in the background and asks for a
#: click only when needed) or ``always``. Server uploads with an API key are never checked.
#: Responses may add others.
HumanCheckMode = Literal["off", "invisible", "always"]

#: Which discussion posts wait for a moderator before they appear (request values): ``off``,
#: ``new-authors`` or ``all``. Responses may add others.
DiscussionPremoderation = Literal["off", "new-authors", "all"]

#: The order a project's threads open in (request values). Responses may add others.
DiscussionSort = Literal["newest", "oldest", "top"]

#: Whether a discussion thread takes new posts (request values). Responses may add others.
DiscussionThreadStatus = Literal["open", "closed"]

#: Who can read and post in a discussion thread (request values): anyone (``public``) or only its
#: members (``private``). Responses may add others.
DiscussionThreadVisibility = Literal["public", "private"]

#: A discussion post's status (request values): ``published``, ``limited`` (shown with reduced reach),
#: ``pending`` (waiting for moderation), ``removed`` or ``deleted``. Responses may add others.
DiscussionPostStatus = Literal["published", "limited", "pending", "removed", "deleted"]

#: The status of an imported discussion post (request values).
DiscussionImportStatus = Literal["published", "removed", "deleted"]

#: What a post attachment can be. New types may be added.
PostAttachmentType = Union[Literal["image", "video", "audio"], str]

#: The comments widget's colour scheme (request values): ``auto`` follows the reader's system.
SiteColorScheme = Literal["auto", "light", "dark"]

#: Raw bytes accepted by ``Content.data``: bytes-like objects or a binary file object.
BinaryData = Union[bytes, bytearray, memoryview, BinaryIO]


# ---- Upload payloads --------------------------------------------------------------------------


class Content(TypedDict, total=False):
    """One payload: exactly one of ``plainText``, ``base64`` or ``data``.

    ``type`` is the file's MIME type or extension, required on the first request except with
    ``plainText``, where it defaults to ``text/plain`` (give ``text/html`` to moderate the text as
    a web page). ``data`` is bytes-like or a binary file object, which is streamed;
    ``sizeInBytes`` is computed for bytes and seekable files and is required for other streams.
    ``partNumber`` and ``isFinal`` apply to multipart parts. ``sha256`` is the SHA-256 checksum of
    the bytes, in hexadecimal: the API refuses an upload that doesn't have it. It isn't used with
    ``plainText``.
    """
    type: str
    plain_text: str
    base64: str
    data: BinaryData
    sha256: str
    size_in_bytes: int
    part_number: int
    is_final: bool


class PartContent(TypedDict, total=False):
    """A multipart continuation part (``type`` is taken from the first request). ``sha256`` is the
    SHA-256 checksum of its bytes, in hexadecimal."""
    type: str
    plain_text: str
    base64: str
    data: BinaryData
    sha256: str
    size_in_bytes: int
    part_number: int
    is_final: bool


class ModerationContextItem(CalmLensObject):
    """An earlier post in the conversation: an asset of the project, read from it when it's used."""
    asset_id: str


class ModerationContextItemParams(TypedDict):
    """An earlier post in the conversation: an asset of the project, read from it when it's used."""
    asset_id: str


class ModerationContext(CalmLensObject):
    """What surrounds the content: your description of it, and earlier posts, oldest first."""
    description: Optional[str]
    items: list[ModerationContextItem]


class UsedModerationContext(CalmLensObject):
    """What CalmLens used to read the content: your description of it, and the earlier posts,
    oldest first, with any it couldn't find."""
    #: Your description of what the content is and where it appears. Left out (``None``) when none was sent.
    description: Optional[str]
    items: list[ModerationContextItem]
    #: The posts sent that the project doesn't have, such as posts deleted since, in the order
    #: sent. They count for nothing. Left out (``None``) when every post sent was found.
    missing_items: Optional[list[ModerationContextItem]]


class ModerationContextParams(TypedDict, total=False):
    """What surrounds the content: a description of it, the earlier posts in its conversation, or both."""
    #: What the content is, who made it and where it appears, in your own words, up to 1,000
    #: characters. It isn't moderated and sets no rules. Write it on your server, without text your
    #: users wrote.
    description: Optional[str]
    #: Earlier posts, oldest first.
    items: list[ModerationContextItemParams]


class OcrFeatureOptions(CalmLensObject):
    """Extract image text onto the image asset and add a text moderation pass to its report."""
    enabled: bool


class OcrFeatureParams(TypedDict):
    """Extract image text onto the image asset and add a text moderation pass to its report."""
    enabled: bool


class PersonDetectionFeatureOptions(CalmLensObject):
    """Preview. Locate people in images; results never change the moderation decision."""
    enabled: bool


class PersonDetectionFeatureParams(TypedDict):
    """Preview. Locate people in images; results never change the moderation decision."""
    enabled: bool


class FaceDetectionRequirement(CalmLensObject):
    """Preview. How many faces an upload's image must show; an image that doesn't meet it keeps its
    moderation decision but isn't delivered."""
    min: Optional[int]
    max: Optional[int]
    if_not_evaluated: Optional[Literal["refuse", "accept"]]


class FaceDetectionRequirementParams(TypedDict, total=False):
    """Preview. How many faces an upload's image must show; set ``min``, ``max`` or both (0 to 100).
    An image that doesn't meet it keeps its moderation decision but isn't delivered.
    ``if_not_evaluated`` says what happens when face detection can't run (default ``refuse``)."""
    min: int
    max: int
    if_not_evaluated: Literal["refuse", "accept"]


class FaceDetectionFeatureOptions(CalmLensObject):
    """Preview. Locate faces in images, optionally estimating an age range for each."""
    enabled: bool
    age_estimation: Optional[bool]
    #: How many faces an upload's image must show, or ``None`` for no rule.
    require: Optional[FaceDetectionRequirement]


class _FaceDetectionFeatureParamsRequired(TypedDict):
    enabled: bool


class ClassifyFaceDetectionFeatureParams(_FaceDetectionFeatureParamsRequired, total=False):
    """Preview. Face detection as ``assets.classify_features`` takes it, without a face rule."""
    age_estimation: bool


class FaceDetectionFeatureParams(ClassifyFaceDetectionFeatureParams, total=False):
    """Preview. Locate faces in images, optionally estimating an age range for each."""
    #: A face rule, for uploads and uploaders.
    require: FaceDetectionRequirementParams


class LinkDetectionFeatureOptions(CalmLensObject):
    """Find web links in images, in QR codes and in OCR text."""
    enabled: bool


class LinkDetectionFeatureParams(TypedDict):
    """Find web links in images, in QR codes and in OCR text."""
    enabled: bool


class AiGeneratedDetectionFeatureOptions(CalmLensObject):
    """Preview. Read AI provenance metadata (C2PA, IPTC, generator settings) from image files."""
    enabled: bool


class AiGeneratedDetectionFeatureParams(TypedDict):
    """Preview. Read AI provenance metadata (C2PA, IPTC, generator settings) from image files."""
    enabled: bool


StreamMaxResolution = Literal["1080p", "1440p", "2160p"]


class StreamingFeatureOptions(CalmLensObject):
    """Prepare an adaptive stream (HLS) of audio or video once it is decided and made
    browser-safe, served at the ``hls`` resource and played by the ``embed`` resource. Needs
    ``retainContent``. Billed per started minute of media; ``enabled: False`` turns it
    off for an upload in a project that streams by default."""
    #: Whether to prepare the stream. Left out, the project's streaming setting decides.
    enabled: bool
    #: Highest resolution rung to encode: ``1080p``, ``1440p`` or ``2160p``. Left out, the project's
    #: ``streamingMaxResolution`` setting decides (default ``2160p``).
    max_resolution: Optional[Union[StreamMaxResolution, str]]


class _StreamingFeatureParamsRequired(TypedDict):
    enabled: bool


class StreamingFeatureParams(_StreamingFeatureParamsRequired, total=False):
    """Prepare an adaptive stream (HLS) of audio or video once it is decided and made
    browser-safe, served at the ``hls`` resource and played by the ``embed`` resource. Needs
    ``retainContent``. Billed per started minute of media; ``enabled: False`` turns it
    off for an upload in a project that streams by default."""
    #: Highest resolution rung to encode: ``1080p``, ``1440p`` or ``2160p``. Left out, the project's
    #: ``streamingMaxResolution`` setting decides (default ``2160p``).
    max_resolution: StreamMaxResolution


class AutoTaggingFeatureOptions(CalmLensObject):
    """Preview. Tag the asset and write a short description of it (``autoTags`` and ``altText``)
    once it is decided."""
    #: Whether to tag and describe the asset. Left out, the project's automatic tagging setting decides.
    enabled: bool


class AutoTaggingFeatureParams(TypedDict):
    """Preview. Tag the asset and write a short description of it (``autoTags`` and ``altText``)
    once it is decided."""
    #: Whether to tag and describe the asset. Left out, the project's automatic tagging setting decides.
    enabled: bool


class ProcessingFeatures(CalmLensObject):
    """Optional analyses to run on an asset, keyed by feature. ``linkDetection`` runs unless
    its ``enabled`` is false; every other feature is off unless its ``enabled`` is true.
    Unknown features are rejected."""
    ocr: Optional[OcrFeatureOptions]
    person_detection: Optional[PersonDetectionFeatureOptions]
    face_detection: Optional[FaceDetectionFeatureOptions]
    link_detection: Optional[LinkDetectionFeatureOptions]
    ai_generated_detection: Optional[AiGeneratedDetectionFeatureOptions]
    streaming: Optional[StreamingFeatureOptions]
    auto_tagging: Optional[AutoTaggingFeatureOptions]


class DetectionFeaturesParams(TypedDict, total=False):
    """Detections available after upload."""
    person_detection: Optional[PersonDetectionFeatureParams]
    face_detection: Optional[ClassifyFaceDetectionFeatureParams]


class ProcessingFeaturesParams(TypedDict, total=False):
    """Optional analyses to run on an asset, keyed by feature. ``linkDetection`` runs unless
    its ``enabled`` is false; every other feature is off unless its ``enabled`` is true.
    Unknown features are rejected."""
    ocr: Optional[OcrFeatureParams]
    person_detection: Optional[PersonDetectionFeatureParams]
    face_detection: Optional[FaceDetectionFeatureParams]
    link_detection: Optional[LinkDetectionFeatureParams]
    ai_generated_detection: Optional[AiGeneratedDetectionFeatureParams]
    streaming: Optional[StreamingFeatureParams]
    auto_tagging: Optional[AutoTaggingFeatureParams]


class ProcessingOptions(CalmLensObject):
    """``processingOptions`` for an upload."""
    retain_content: Optional[bool]
    #: Overrides the project's ``storeSensitiveMetadata`` setting for this upload. When false,
    #: embedded image metadata (EXIF, XMP and IPTC) is removed from the file before it is stored,
    #: and ``content.metadata`` leaves out the creator and location. When true, the image is stored as
    #: uploaded.
    store_sensitive_metadata: Optional[bool]
    #: Counts this upload towards the project's repeated content signal, which watches or gives
    #: a strike to an author who sends the same or near-identical content again and again. Off
    #: unless true; needs an author ID.
    detect_repeats: Optional[bool]
    features: Optional[ProcessingFeatures]


class ProcessingParams(TypedDict, total=False):
    """``processingOptions`` for an upload."""
    retain_content: Optional[bool]
    #: Overrides the project's ``storeSensitiveMetadata`` setting for this upload. When false,
    #: embedded image metadata (EXIF, XMP and IPTC) is removed from the file before it is stored,
    #: and ``content.metadata`` leaves out the creator and location. When true, the image is stored as
    #: uploaded.
    store_sensitive_metadata: Optional[bool]
    #: Counts this upload towards the project's repeated content signal, which watches or gives
    #: a strike to an author who sends the same or near-identical content again and again. Off
    #: unless true; needs an author ID.
    detect_repeats: Optional[bool]
    features: Optional[ProcessingFeaturesParams]


class _BundleSubAssetRequired(TypedDict):
    name: str


class MetadataItemParams(TypedDict):
    """A legacy ``{id, value}`` metadata entry."""
    id: str
    value: Any


#: Custom metadata values by field ID (or legacy ``[{id, value}]`` entries).
MetadataInput = Union[Mapping[str, Any], List[MetadataItemParams]]


class _UploadFolderRequired(TypedDict):
    path: str


class UploadFolder(_UploadFolderRequired, total=False):
    """A folder named by its path from the project's root, such as ``users/123``: the
    ``folder`` of an upload or a move, instead of its ``folder_id``."""
    #: Create the folders in ``path`` that don't exist yet, which needs ``folders:create``. Defaults
    #: to false: a missing folder is refused with ``folder/not-found``.
    create_if_missing: bool


class BundleSubAssetParams(_BundleSubAssetRequired, total=False):
    """One sub-asset of ``assets.create_bundle``: exactly one of ``content`` or ``url``, with the fields
    a sub-asset may have. A sub-asset takes its bundle's folder and visibility, and its author unless it names
    its own; it has no external ID of its own."""
    content: Content
    url: str
    processing_options: ProcessingParams
    metadata: MetadataInput
    tags: List[str]
    alt_text: Optional[str]
    author_id: str
    context: ModerationContextParams
    external_url: str


# ---- Classification report --------------------------------------------------------------------


class EvaluatedQualifierResult(CalmLensObject):
    status: Literal["evaluated"]
    #: Confidence that *some* of the content is this qualifier.
    some_score: float
    likelihood: Likelihood
    #: Confidence that the content is *only* this qualifier; never above ``someScore``.
    all_score: Optional[float]


class NotEvaluatedQualifierResult(CalmLensObject):
    status: Literal["not-evaluated"]
    reason: NotEvaluatedReason


#: A qualifier result; narrow on ``result["status"]``.
QualifierResult = Union[EvaluatedQualifierResult, NotEvaluatedQualifierResult]
#: Qualifier results keyed by qualifier; only assessed qualifiers are present.
QualifierResults = Dict[ModerationQualifier, QualifierResult]


class EvaluatedCategoryResult(CalmLensObject):
    status: Literal["evaluated"]
    likelihood: Likelihood
    score: float
    qualifiers: Optional[QualifierResults]


class PartialCategoryResult(CalmLensObject):
    """Some of the content (for example a media segment) could not be assessed."""
    status: Literal["partial"]
    likelihood: Likelihood
    score: float
    qualifiers: Optional[QualifierResults]


class NotEvaluatedCategoryResult(CalmLensObject):
    status: Literal["not-evaluated"]
    reason: NotEvaluatedReason
    qualifiers: Optional[QualifierResults]


#: A category result; narrow on ``result["status"]`` before reading ``score``.
CategoryResult = Union[EvaluatedCategoryResult, PartialCategoryResult, NotEvaluatedCategoryResult]
#: Category results keyed by category. Every known category is present.
ClassificationCategories = Dict[ClassificationCategory, CategoryResult]


class MediaClassificationSegment(CalmLensObject):
    source: MediaSegmentSource
    start_seconds: float
    end_seconds: float
    categories: ClassificationCategories


#: One stretch of an audio or video asset's findings: its source, times and scores.
AssetTimelineSegment = MediaClassificationSegment


class BoundingBox(CalmLensObject):
    """Position and size as fractions of the image width and height, from 0 to 1."""
    left: float
    top: float
    width: float
    height: float


class AgeRange(CalmLensObject):
    """Estimated age range in years. Estimates can be off by several years."""
    low: int
    high: int


class DetectedPerson(CalmLensObject):
    box: BoundingBox
    confidence: float


class DetectedFace(CalmLensObject):
    box: BoundingBox
    confidence: float
    age_range: Optional[AgeRange]


class NotEvaluatedFeatureResult(CalmLensObject):
    status: Literal["not-evaluated"]
    reason: FeatureNotEvaluatedReason


class EvaluatedPersonDetectionResult(CalmLensObject):
    status: Literal["evaluated"]
    people: list[DetectedPerson]


class EvaluatedFaceDetectionResult(CalmLensObject):
    status: Literal["evaluated"]
    faces: list[DetectedFace]
    #: Whether the image meets its upload's face rule; ``None`` without a rule.
    requirement: Optional[Literal["met", "not-met"]]
    #: Why the rule isn't met; ``None`` otherwise.
    unmet_reason: Optional[Union[Literal["too-few", "too-many", "not-evaluated"], str]]


class NotEvaluatedFaceDetectionResult(NotEvaluatedFeatureResult):
    #: Whether the upload's face rule is met, as its ``ifNotEvaluated`` says; ``None`` without a rule.
    requirement: Optional[Literal["met", "not-met"]]
    #: Why the rule isn't met; ``None`` otherwise.
    unmet_reason: Optional[Union[Literal["too-few", "too-many", "not-evaluated"], str]]


class TextRegion(CalmLensObject):
    """Where OCR found text in the image."""
    box: BoundingBox
    #: Whether the region is personal information, such as an email address, phone number or card
    #: number, rather than a paragraph of text.
    personal_information: bool


class EvaluatedOcrResult(CalmLensObject):
    status: Literal["evaluated"]
    #: Where OCR found text, and personal information within it. The text itself is ``content.extractedText``.
    text_regions: list[TextRegion]


#: What OCR found in an image; narrow on ``result["status"]`` before reading ``textRegions``.
OcrResult = Union[EvaluatedOcrResult, NotEvaluatedFeatureResult]


class DetectedQrCode(CalmLensObject):
    """A decoded QR code."""
    #: The text the QR code holds, such as a URL.
    value: str
    box: BoundingBox


class DetectedLink(CalmLensObject):
    """A web link found in the image."""
    #: The link, with ``https://`` added when the image left it out.
    url: str
    #: ``qr-code`` or ``text`` (the text OCR extracted). New sources may be added.
    source: Union[Literal["qr-code", "text"], str]


class EvaluatedLinkDetectionResult(CalmLensObject):
    status: Literal["evaluated"]
    qr_codes: list[DetectedQrCode]
    links: list[DetectedLink]


class ProvenanceSignal(CalmLensObject):
    """Provenance metadata found in the image file."""
    #: ``c2pa``, ``iptc-digital-source-type`` or ``generator-metadata``. New kinds may be added.
    kind: Union[Literal["c2pa", "iptc-digital-source-type", "generator-metadata"], str]
    #: What it says, such as the digital source type or the generator's name.
    value: str


class EvaluatedAiGeneratedDetectionResult(CalmLensObject):
    status: Literal["evaluated"]
    #: ``ai-generated``, ``ai-edited`` or ``unknown`` when the file carries no AI provenance
    #: (which doesn't mean a person made it: re-saved images lose their metadata).
    provenance: Union[Literal["ai-generated", "ai-edited", "unknown"], str]
    signals: list[ProvenanceSignal]


#: Person detection result; narrow on ``result["status"]`` before reading ``people``.
PersonDetectionResult = Union[EvaluatedPersonDetectionResult, NotEvaluatedFeatureResult]
#: Face detection result; narrow on ``result["status"]`` before reading ``faces``.
FaceDetectionResult = Union[EvaluatedFaceDetectionResult, NotEvaluatedFaceDetectionResult]
#: Link detection result; narrow on ``result["status"]`` before reading ``qrCodes`` and ``links``.
LinkDetectionResult = Union[EvaluatedLinkDetectionResult, NotEvaluatedFeatureResult]
#: AI provenance result; narrow on ``result["status"]`` before reading ``provenance``.
AiGeneratedDetectionResult = Union[EvaluatedAiGeneratedDetectionResult, NotEvaluatedFeatureResult]


class PolicyRuleSnapshot(CalmLensObject):
    when: List[ModerationQualifier]
    action: ModerationAction
    name: Optional[str]
    unless: Optional[List[ModerationQualifier]]
    #: Whether matching content also joins the human review queue, whatever the action does with it
    #: meanwhile.
    review: Optional[bool]


class _PolicyRuleSnapshotParamsRequired(TypedDict):
    when: List[ModerationQualifier]
    action: ModerationAction


class PolicyRuleSnapshotParams(_PolicyRuleSnapshotParamsRequired, total=False):
    name: str
    unless: List[ModerationQualifier]
    #: Whether matching content also joins the human review queue, whatever the action does with it
    #: meanwhile.
    review: bool


class CategoryPolicySettingsSnapshot(CalmLensObject):
    #: The category's default action.
    action: ModerationAction
    allowances: List[PolicyRuleSnapshot]
    restrictions: List[PolicyRuleSnapshot]
    #: Whether content also joined the human review queue when the category's own action applied.
    review: Optional[bool]


class CategoryPolicyDefaultSource(CalmLensObject):
    """The category's ``default`` action, or a policy score ``below-threshold``."""
    kind: Literal["default", "below-threshold"]


class CategoryPolicyRuleSource(CalmLensObject):
    """The ``allowance`` or ``restriction`` rules that decided the category's action."""
    kind: Literal["allowance", "restriction"]
    #: Indexes into the category's ``settings["allowances"]`` or ``settings["restrictions"]`` of the
    #: deciding rules, the decisive one first. Several allowances list every rule that covers the
    #: content together.
    indexes: List[int]
    #: The evidence that triggered the rules, from 0 to 1: a restriction's same-content presence,
    #: or the allowances' coverage. A rule with ``unless`` qualifiers, or several ``when``
    #: qualifiers, is assessed as a whole, so its qualifiers can be missing from ``raw``.
    condition_score: float


#: What decided a category's action; narrow on ``source["kind"]``.
CategoryPolicySource = Union[CategoryPolicyDefaultSource, CategoryPolicyRuleSource]


class RegionalDecision(CalmLensObject):
    region: Union[Literal["DE", "AT", "FR", "GB", "AU", "BR"], str]
    #: The status in force in the region, stricter than ``moderation["decision"]``: ``limited``,
    #: ``age-restricted``, ``blocked`` or ``purged``.
    status: Union[Literal["limited", "age-restricted", "blocked", "purged"], str]
    #: The mandatory rule that sets it.
    rule: str
    category: Optional[ClassificationCategory]


class CategoryPolicyScore(CalmLensObject):
    score: float
    action: ModerationAction
    source: Optional[CategoryPolicySource]
    settings: Optional[CategoryPolicySettingsSnapshot]
    #: Set when the category's action or a rule that applied sends the content for human review.
    review: Optional[Literal[True]]


# ---- Assets -----------------------------------------------------------------------------------

class Checksums(CalmLensObject):
    md5: Optional[str]
    sha1: Optional[str]
    sha256: Optional[str]
    sha384: Optional[str]
    sha512: Optional[str]


#: What the rendered resource serves: an ``image`` (images, and a website's screenshot), a ``pdf``
#: (PDFs, and documents and presentations converted to PDF), or browser-safe ``video`` or ``audio``.
AssetRenderedKind = Literal["image", "pdf", "video", "audio"]


class AssetHlsRendition(CalmLensObject):
    """One rendition of the adaptive (HLS) stream, as its master playlist lists it."""
    #: ``video`` for a picture size (video renditions carry no sound; they play with the ``audio``
    #: rendition), or ``audio``.
    kind: Literal["video", "audio"]
    #: Picture width and height in pixels; ``None`` for audio.
    width: Optional[int]
    height: Optional[int]
    #: Peak bit rate in bits per second, counting the audio a video rendition plays with.
    bandwidth: int
    #: The rendition's codecs as RFC 6381 names, such as ``avc1.64001f``.
    codecs: str


class AssetHls(CalmLensObject):
    """The adaptive stream of audio or video: HLS with fragmented MP4 (CMAF) segments,
    served at the ``hls`` resource (``/hls/index.m3u8``) and played by the ``embed`` resource."""
    #: ``preparing`` until the stream is saved, ``ready`` once ``renditions`` lists it,
    #: ``unavailable`` when it won't be prepared: see ``reason``.
    status: Literal["preparing", "ready", "unavailable"]
    #: Why an ``unavailable`` stream isn't prepared; ``None`` otherwise.
    reason: Optional[Literal["allowance-used", "billing-required", "spend-limit", "processing-failed", "content-not-kept"]]
    #: Every rendition, video from the largest down, then audio; empty until the stream is ready.
    renditions: list[AssetHlsRendition]


class AssetCaptions(CalmLensObject):
    """Captions of the speech in audio or video, made from the transcript moderation makes, served
    as WebVTT at the ``captions`` resource (``/captions.vtt``)."""
    #: The spoken language as a BCP 47 code, such as ``en``, when it was detected; otherwise ``None``.
    language: Optional[str]


class AssetRendered(CalmLensObject):
    """The displayable file of the asset, served at the ``rendered`` resource."""
    kind: AssetRenderedKind
    #: MIME type of the rendered file. An image is served in the best format the client accepts,
    #: such as AVIF or WebP, unless a transform sets one.
    format: str
    #: Width in pixels of the full view, for images and video, before any transform; ``None`` when
    #: unknown or for PDFs and audio.
    width: Optional[int]
    height: Optional[int]
    #: Audio only, once processing has measured them: up to 512 loudness peaks from 0 to 1, evenly
    #: spaced over the audio, for drawing a waveform.
    peaks: Optional[list[float]]


class AssetPreview(CalmLensObject):
    """A still image for the asset, served at the ``preview`` resource: the image itself, a
    document's first page or slide, a website's first screen, a video's poster frame or an audio
    waveform."""
    #: Width in pixels of the source still image, before the preview is sized or transformed.
    width: Optional[int]
    height: Optional[int]
    #: ThumbHash placeholder you can render while any view of the asset loads (also served as a PNG
    #: at the ``placeholder`` resource).
    thumbhash: Optional[str]
    #: Average color of the source still image.
    average_color: Optional[str]


class SafetyHold(CalmLensObject):
    placed_at: int
    reason: SafetyHoldReason
    disposed_at: Optional[int]


class InlineExtractedText(CalmLensObject):
    """Small extracted text stored on the asset."""
    type: Literal["string"]
    content: str


class StoredExtractedText(CalmLensObject):
    """Larger extracted text stored separately."""
    type: Literal["document"]
    id: str


#: Extracted text; narrow on ``extracted["type"]``.
ExtractedText = Union[InlineExtractedText, StoredExtractedText]


class FileMetadataLocation(CalmLensObject):
    """A GPS position in decimal degrees."""
    latitude: float
    longitude: float


class FileMetadata(CalmLensObject):
    """Descriptive metadata embedded in an uploaded image. Each text field is ``None`` when the
    file doesn't record it."""
    #: When the picture was taken, as the file records it: an ISO 8601 date and time, such as
    #: ``2026-05-01T12:30:00+01:00``. It includes the UTC offset only when the file records one;
    #: without it, the time is the camera's local time.
    captured_at: Optional[str]
    #: Camera manufacturer, such as ``Canon``.
    camera_make: Optional[str]
    #: Camera or phone model, such as ``EOS R5``.
    camera_model: Optional[str]
    lens_model: Optional[str]
    #: Software that created or last edited the file.
    software: Optional[str]
    #: Creator or artist the file names. Sensitive: recorded only when ``storeSensitiveMetadata``
    #: is on.
    creator: Optional[str]
    #: Copyright notice the file declares.
    copyright: Optional[str]
    #: IPTC digital source type the file declares, such as ``digitalCapture`` for a camera photo or
    #: ``trainedAlgorithmicMedia`` for generated media. Files can declare any value, so treat it as
    #: a claim.
    digital_source_type: Optional[str]
    #: Whether the uploaded file embedded GPS coordinates, whatever ``storeSensitiveMetadata`` is
    #: set to.
    contains_location: bool
    #: Where the picture was taken, from its GPS coordinates. Sensitive: recorded only when
    #: ``storeSensitiveMetadata`` is on.
    location: Optional[FileMetadataLocation]


class AssetUpload(CalmLensObject):
    """Receiving content, including multipart progress."""
    status: Literal["uploading", "completed"]
    updated_at: Optional[int]
    parts_received: Optional[int]
    #: When an unfinished multipart upload stops taking parts, in epoch milliseconds, or ``None``.
    expires_at: Optional[int]


class AssetBundle(CalmLensObject):
    """A bundle's state (``asset.bundle``)."""
    status: AssetBundleStatus
    #: When an open bundle expires unless it is completed, in epoch milliseconds.
    expires_at: int


#: Who caused an event: a ``user`` (a person in the portal, or an assistant acting for one), an
#: ``api-key``, ``automated`` moderation or CalmLens itself (``system``). New types may be added.
ActorType = Union[Literal["user", "api-key", "automated", "system"], str]


#: Why an asset joined the human review queue: ``sampled`` (a share of decisions picked for
#: review), ``uncertain`` (a decision the policy wasn't sure of), ``reported``
#: (:meth:`~calmlens.client.Assets.request_review`), ``held`` (an upload from a watched author) or
#: ``policy`` (the policy sends content like it for review).
HumanReviewReason = Literal["sampled", "uncertain", "reported", "held", "policy"]


class AssetHistoryActor(CalmLensObject):
    """Who did what a history entry records: a ``user`` (a person, or an assistant acting for one),
    an ``api-key``, ``automated`` moderation or CalmLens itself (``system``), with their name."""
    type: ActorType
    #: The user's or API key's ID; ``None`` for ``automated`` and ``system``, and when it was not
    #: recorded.
    id: Optional[str]
    #: A member's display name or an API key's name, as it was then; ``None`` for ``automated``
    #: and ``system``.
    name: Optional[str]


class AssetHistoryModerated(CalmLensObject):
    """The automated decision."""
    type: Literal["moderated"]
    #: When it happened, in Unix milliseconds.
    at: int
    actor: AssetHistoryActor
    decision: AssetModerationDecision
    #: What decided it, as ``classification.moderation.automated.source``.
    source: Optional[ModerationSource]
    #: The categories that decided it, as ``flagged_categories``.
    categories: List[ClassificationCategory]


class AssetHistoryReviewRequested(CalmLensObject):
    """The asset joined the human review queue."""
    type: Literal["review-requested"]
    at: int
    actor: AssetHistoryActor
    #: The queued review's ID (``rev_…``).
    review_id: str
    reason: HumanReviewReason
    #: The categories that made the decision uncertain; empty for a sampled or reported asset.
    uncertain_categories: List[ClassificationCategory]


class AssetHistoryReported(CalmLensObject):
    """A report (:meth:`~calmlens.client.Assets.request_review`), including one made while a review
    already waits."""
    type: Literal["reported"]
    at: int
    actor: AssetHistoryActor
    #: The queued review the report joined: the one it queued, or the one already waiting.
    review_id: str
    note: Optional[str]
    #: Your identifier for who reported it, when the report gave one.
    reporter_id: Optional[str]


class AssetHistoryDecided(CalmLensObject):
    """A reviewer's decision, from the portal, the API or an appeal."""
    type: Literal["decided"]
    at: int
    actor: AssetHistoryActor
    decision: AssetModerationDecision
    #: The decision the reviewer judged; ``None`` for an undecided asset and for decisions recorded
    #: before CalmLens kept it.
    previous_decision: Optional[AssetModerationDecision]
    #: Whether it changed the asset's decision. ``False`` when the reviewer confirmed it.
    applied: bool
    note: Optional[str]
    #: The categories the reviewer said the asset breaks; empty when they picked none.
    categories: List[ClassificationCategory]
    #: Why the reviewer restricted the asset, when they gave a reason.
    reason: Optional[Union[DecisionReason, str]]
    #: The queued review it settled, or ``None``.
    review_id: Optional[str]
    #: The appeal it resolved, or ``None``.
    appeal_id: Optional[str]


class AssetHistoryContentRemoved(CalmLensObject):
    """The stored content was deleted: purged (``policy``) or on request (``requested``)."""
    type: Literal["content-removed"]
    at: int
    actor: AssetHistoryActor
    reason: Union[Literal["policy", "requested"], str]


#: An entry of ``classification.moderation.history``, by its ``type``. New types may be added: an
#: unknown one reads as a plain :class:`~calmlens.CalmLensObject`.
AssetHistoryEntry = Union[AssetHistoryModerated, AssetHistoryReviewRequested, AssetHistoryReported,
                          AssetHistoryDecided, AssetHistoryContentRemoved]


class HashMatch(CalmLensObject):
    """An entry in the project's hash lists that the image matched."""
    #: Where the matching hash came from. New sources may be added.
    source: Union[Literal["hash-list"], str]
    hash_list_id: str
    hash_list_entry_id: str
    #: Number of bits that differ between the hashes, 0 to 256. 0 is the same picture.
    distance: int
    #: ``block`` when the match is close enough for a block list to block, otherwise ``flag``.
    action: Union[HashListAction, str]


class AssetModerationTimeline(CalmLensObject):
    """Summary of an audio or video asset's findings timeline."""
    #: How many segments the timeline holds; page through them with ``assets.list_timeline``.
    segment_count: int


class ModerationRaw(CalmLensObject):
    """The scores and hash matches behind a moderation decision."""
    categories: ClassificationCategories
    #: The hash list entries the image matched; empty when it matched none.
    hash_matches: List[HashMatch]


class DecisionPolicyPreset(CalmLensObject):
    """The built-in preset release a decision's policy used."""
    id: PolicyPresetId
    version: int


class DecisionPolicy(CalmLensObject):
    """The policy that made a decision: its ID, its revision then and the preset release it used."""
    id: str
    revision: int
    #: ``None`` for a policy not made from a preset.
    preset: Optional[DecisionPolicyPreset]


class AssetPendingReview(CalmLensObject):
    """A review the human review queue is waiting for."""
    #: When the asset joined the queue, in Unix milliseconds.
    requested_at: int
    reason: HumanReviewReason
    #: The categories that made the decision uncertain; empty for a sampled decision.
    uncertain_categories: List[ClassificationCategory]


class AssetReviewRequest(CalmLensObject):
    """A review in the human review queue, as :meth:`~calmlens.client.Assets.request_review`
    returns it: the new one, or the one already waiting for the asset."""
    #: The review's ID (``rev_…``), as the ``review-id`` fact of its events.
    id: str
    asset_id: str
    reason: HumanReviewReason
    #: ``pending`` until a reviewer decides, then ``completed``.
    status: Literal["pending", "completed"]
    #: The note sent with the request, trimmed; ``None`` without one.
    note: Optional[str]
    #: When the review joined the queue, in Unix milliseconds.
    created_at: int


class AssetAutomatedModeration(CalmLensObject):
    """The decision automated moderation made, as ``classification.moderation.automated``."""
    #: The status automated moderation decided. A reviewer can change the asset's ``decision``
    #: without changing this, so the two differ when a reviewer overrode it.
    decision: AssetModerationDecision
    #: What decided it, such as ``policy`` or ``hash-list``.
    source: Optional[ModerationSource]
    #: The policy that made it, as it was then.
    policy: Optional[DecisionPolicy]
    #: The mandatory rule that decided, when ``source`` is ``mandatory-rule``; otherwise ``None``.
    rule: Optional[str]
    #: Whether every question a complete explanation needs was answered.
    explanation_complete: Optional[bool]
    #: The policy's score and action for each category.
    categories: Optional[Dict[ClassificationCategory, CategoryPolicyScore]]
    #: The categories the automated decision acted on.
    flagged_categories: List[ClassificationCategory]


class AssetReviewDecision(CalmLensObject):
    """The latest reviewer's decision applied to the asset, from the portal, the API or an appeal:
    the latest applied ``decided`` entry of ``history``."""
    decision: AssetModerationDecision
    #: The categories the reviewer said the asset breaks; empty when they picked none.
    categories: List[ClassificationCategory]
    #: Why the reviewer restricted the asset, when they gave a reason.
    reason: Optional[Union[DecisionReason, str]]
    note: Optional[str]
    #: When it was decided, in Unix milliseconds.
    at: int
    actor: AssetHistoryActor
    #: The queued review it settled, or ``None``.
    review_id: Optional[str]
    #: The appeal it resolved, or ``None``.
    appeal_id: Optional[str]


class AssetModeration(CalmLensObject):
    decision: Optional[AssetModerationDecision]
    #: What happened to the asset's moderation, oldest first: the automated decision, each time it
    #: joined the human review queue, every report, every reviewer's decision and its content being
    #: deleted. The latest applied decision is the one in force. Kept as long as the asset is.
    history: List[AssetHistoryEntry]
    #: Who made the decision in force: ``automated`` moderation or a ``reviewer``; ``None`` before
    #: a decision.
    decided_by: Optional[Literal["automated", "reviewer"]]
    #: Why the decision in force applies: the reviewer's categories when a reviewer decided,
    #: otherwise the automated decision's.
    flagged_categories: List[ClassificationCategory]
    #: The automated decision; ``None`` before automated moderation decides.
    automated: Optional[AssetAutomatedModeration]
    #: The latest reviewer's decision applied to the asset; ``None`` when none applied.
    review: Optional[AssetReviewDecision]
    #: The review the human review queue is waiting for, set with the automated decision that
    #: joined the queue; ``None`` when no review is waiting. Hold content until it is ``None``.
    pending_review: Optional[AssetPendingReview]
    regions: List[RegionalDecision]
    #: The scores behind the decision; ``None`` before a decision.
    raw: Optional[ModerationRaw]
    #: For audio and video, a summary of the findings timeline; ``None`` for other assets, before
    #: there are findings and while a safety or copyright hold withholds the content.
    timeline: Optional[AssetModerationTimeline]
    #: Whether strong swear words in a text asset are hidden from the people it is shown to, because
    #: the policy masks them; ``content.masked_text`` has them replaced with ``****``.
    masked: bool


class ClassificationProgress(CalmLensObject):
    """How far long audio or video, analysed in sections, has got."""
    completed_sections: int
    total_sections: int


class AssetClassification(CalmLensObject):
    status: AssetClassificationStatus
    #: Why processing failed, while ``status`` is ``failed``; otherwise ``None``.
    failure_reason: Optional[AssetClassificationFailureReason]
    updated_at: Optional[int]
    completed_at: Optional[int]
    #: Sections analysed so far while long audio or video is processing; otherwise ``None``.
    progress: Optional[ClassificationProgress]
    #: Whether the results came from one of the project's test inputs rather than analysing the
    #: content. Never use test results, such as age ranges, for real decisions.
    test_input: bool
    moderation: AssetModeration
    #: What OCR found in an image; ``None`` until it has run or when it wasn't requested.
    ocr: Optional[OcrResult]
    #: Preview. The people that person detection found; ``None`` until it has run or when it wasn't requested.
    person_detection: Optional[PersonDetectionResult]
    #: Preview. The faces that face detection found; ``None`` until it has run or when it wasn't requested.
    face_detection: Optional[FaceDetectionResult]
    #: The QR codes and web links link detection found; ``None`` until it has run or when it is off.
    link_detection: Optional[LinkDetectionResult]
    ai_generated_detection: Optional[AiGeneratedDetectionResult]


class AssetContent(CalmLensObject):
    """Content state: whether CalmLens holds the source, preview, extracted text and file
    metadata (``temporary`` until processing finishes, ``stored`` or ``removed``) and its
    properties."""
    status: AssetContentStatus
    removal_reason: Optional[AssetContentRemovalReason]
    #: When the content status last changed, in milliseconds since the Unix epoch.
    updated_at: Optional[int]
    safety_hold: Optional[SafetyHold]
    #: MIME type of the content.
    format: Optional[str]
    extension: Optional[str]
    size_in_bytes: Optional[int]
    checksums: Optional[Checksums]
    #: Width in pixels of the uploaded image or video; ``None`` when unknown, for other types and
    #: while the asset is held.
    width: Optional[int]
    height: Optional[int]
    #: Length in seconds of audio and video once analysed; otherwise ``None``.
    duration_seconds: Optional[float]
    #: Number of pages or slides of a document or presentation, when known.
    page_count: Optional[int]
    #: PDQ perceptual hash of an image asset, as 64 hexadecimal characters; ``None`` while held.
    perceptual_hash: Optional[str]
    #: How much detail ``perceptualHash`` captured, from 0 to 100. Hashes below 50 come from flat or
    #: featureless images and match unrelated pictures, so leave them out of comparisons.
    perceptual_hash_quality: Optional[int]
    #: Metadata embedded in an uploaded image, such as its capture time, camera and software.
    #: Read-only and separate from the asset's own ``metadata``; ``None`` when the image declares
    #: none, for other asset types, once the content is removed and while the asset is held.
    metadata: Optional[FileMetadata]
    extracted_text: Optional[ExtractedText]
    #: The text to show other people, with each masked word replaced with ``****``; ``extracted_text``
    #: keeps the original. ``None`` when nothing is masked.
    masked_text: Optional[str]
    #: The displayable file, served at the ``rendered`` resource: an image, a PDF, or browser-safe
    #: video or audio. ``None`` when the asset has none, once the content is removed and while the
    #: asset is held.
    rendered: Optional[AssetRendered]
    #: The adaptive (HLS) stream of video or audio asked for, served at the ``hls`` resource
    #: and played by the ``embed`` page once its ``status`` is ``ready``. ``None`` when none was asked
    #: for, once the content is removed, while the asset is held and while it is blocked with no
    #: stream prepared.
    hls: Optional[AssetHls]
    #: Captions of the speech in audio or video, made from the transcript moderation makes, served
    #: as WebVTT at the ``captions`` resource. ``None`` when there is no speech to caption, when the
    #: content isn't kept, once it is removed and while the asset is held.
    captions: Optional[AssetCaptions]
    #: A still image for the asset, served at the ``preview`` resource (and its blurred placeholder
    #: at ``placeholder``). ``None`` when the asset has none, once the content is removed and while
    #: the asset is held.
    preview: Optional[AssetPreview]


class UploadAuthor(CalmLensObject):
    """An author's status when an upload that named them arrived."""
    #: A status whose ``status_until`` has passed reads as ``active``.
    status: Union[AuthorStatus, str]
    #: When a ``suspended`` (or ``watched``) status ends, in epoch milliseconds; ``None`` when it
    #: doesn't.
    status_until: Optional[int]


class Asset(CalmLensObject):
    @property
    def decision(self) -> AssetModerationDecision | None:
        return self.classification.moderation.decision

    @property
    def is_processing(self) -> bool:
        return self.classification.status in ("queued", "processing")

    id: str
    project_id: str
    name: str
    type: AssetType
    created_at: int
    upload: AssetUpload
    classification: AssetClassification
    content: AssetContent
    #: The ``resource.sequence`` of the asset's latest event when it was read, or 0 before its
    #: first. An event with a higher ``resource.sequence`` happened after this state; one with an
    #: equal or lower one is reflected in it.
    sequence: int
    #: For a child extracted from a document, the pages of the parent it shows, numbered from 1;
    #: empty when its page isn't known or it has no parent document.
    parent_pages: list[int]
    #: The asset's custom metadata map; empty when it has none.
    metadata: Dict[str, Any]
    #: The asset's tags; empty when it has none.
    tags: list[str]
    #: Tags automatic tagging gave the asset, kept apart from your own ``tags``. Empty until it runs,
    #: when it is off, and while the asset's content is withheld.
    auto_tags: list[str]
    #: A short description of the asset for people who can't see or hear it, written by automatic
    #: tagging or set by you. ``None`` when there is none and while the content is withheld.
    alt_text: Optional[str]
    #: Where automatic tagging is, when the asset asks for it: ``pending`` until it has a decision
    #: and its turn, ``done`` once ``auto_tags`` and ``alt_text`` are written, ``skipped`` when it
    #: can't be tagged as it stands (blocked or purged, a part of another asset, content not kept
    #: or withheld, or a type tagging doesn't describe), or ``failed``. ``None`` when automatic
    #: tagging is off for the asset.
    auto_tagging_status: Optional[Union[AutoTaggingStatus, str]]
    visibility: Union[Visibility, str]
    parent_id: Optional[str]
    folder_id: Optional[str]
    #: The uploader the asset was uploaded through, or ``None``.
    uploader_id: Optional[str]
    #: The moderation policy chosen for this upload or in its token, or ``None`` when the uploader's
    #: or the project's applies.
    policy_id: Optional[str]
    updated_at: Optional[int]
    external_id: Optional[str]
    external_url: Optional[str]
    #: When the asset went into the project's trash (epoch milliseconds), or ``None`` when it isn't
    #: in the trash.
    trashed_at: Optional[int]
    #: The external ID this asset is a version of, kept by earlier versions and by an
    #: ``overwrite`` upload waiting to take it over; ``None`` when it was never uploaded as a version.
    version_external_id: Optional[str]
    #: The version this asset replaced, or ``None``.
    previous_asset_id: Optional[str]
    #: The newer version that replaced this asset, or ``None`` while it is current.
    replaced_by_asset_id: Optional[str]
    #: Your label for who wrote the content, or ``None`` when none was given.
    author_id: Optional[str]
    #: The earlier posts CalmLens used, or ``None`` when none were given or the content is removed.
    context: Optional[UsedModerationContext]
    #: A bundle's state; ``None`` on every asset that isn't a bundle.
    bundle: Optional[AssetBundle]
    #: The author's status when the upload arrived, only on the asset an upload returns when it named
    #: an ``author_id``; ``None`` otherwise. Refuse new content from ``suspended`` or ``banned``
    #: authors in your app.
    author: Optional[UploadAuthor]


class AssetPage(ListObject[Asset]):
    items: list[Asset]
    has_more: bool
    next_cursor: str | None


class DeleteAssetResult(CalmLensObject):
    """What ``assets.delete`` returns."""
    #: The asset in the trash, with its ``trashed_at``, or ``None`` once it is deleted for good.
    asset: Optional[Asset]


class AssetTimelinePage(ListObject[MediaClassificationSegment]):
    """One page of an audio or video asset's findings timeline, in time order."""
    items: list[AssetTimelineSegment]
    has_more: bool
    next_cursor: str | None


class AssetSearchMatch(CalmLensObject):
    asset: Asset
    score: float
    matched_fields: list[AssetSearchMatchField]


class AssetSearchResponse(CalmLensObject):
    query: str
    items: list[AssetSearchMatch]
    semantic_status: SemanticStatus
    next_cursor: Optional[str]
    has_more: bool


class SimilarAsset(CalmLensObject):
    """An asset like the given one."""
    asset: Asset
    #: How alike the two are in ``similar`` mode, higher meaning closer; ``None`` in ``duplicates`` mode.
    score: Optional[float]
    #: How many of the 256 bits of the two perceptual hashes differ in ``duplicates`` mode; ``None``
    #: in ``similar`` mode.
    distance: Optional[int]


class SimilarAssets(CalmLensObject):
    """The project's assets most like an asset, closest first (``assets.find_similar``)."""
    mode: Union[SimilarAssetsMode, str]
    #: At most ``page_size`` assets; the given asset itself is never listed.
    items: list[SimilarAsset]
    #: Why the list may be empty: ``indexing``, ``not-supported`` or ``unavailable``.
    status: SimilarAssetsStatus


class SignedAssetUrl(CalmLensObject):
    """A signed asset URL, or a resource URL beneath its grant."""
    url: str
    #: When the grant expires, in milliseconds since the Unix epoch.
    expires_at: int


#: Whether the viewer an asset URL's claims describe can see the asset now. New values may be added.
AssetAvailability = Union[Literal["available", "age-restricted", "unavailable"], str]


class AssetInfoContent(CalmLensObject):
    """The display fields of an asset's content, named as on :class:`Asset`."""
    format: Optional[str]
    width: Optional[int]
    height: Optional[int]
    duration_seconds: Optional[float]
    page_count: Optional[int]
    rendered: Optional[AssetRendered]
    preview: Optional[AssetPreview]
    hls: Optional[AssetHls]
    captions: Optional[AssetCaptions]


class AssetInfo(CalmLensObject):
    """What ``cdn.get_asset_info`` returns: the asset URL's ``info`` resource, an allowlist of the
    asset's public fields (no moderation, metadata, names, tags or extracted text) and whether the
    viewer can see it now."""
    id: str
    project_id: str
    type: AssetType
    content: AssetInfoContent
    availability: AssetAvailability
    #: Whether the content is unavailable only until its moderation finishes. Its blurred placeholder
    #: is served meanwhile. ``False`` when an older response lacks it.
    moderation_pending: bool
    #: A website asset's page.
    external_url: Optional[str]

    def _field(self, name: str) -> Any:
        value = super()._field(name)
        return False if name == "moderation_pending" and value is None else value


# ---- Folders ----------------------------------------------------------------------------------


class Folder(CalmLensObject):
    id: str
    project_id: str
    name: str
    created_at: int
    parent_id: Optional[str]
    updated_at: Optional[int]


# ---- Hash lists -------------------------------------------------------------------------------


class HashList(CalmLensObject):
    """A list of perceptual hashes that image uploads are compared with."""
    id: str
    project_id: str
    name: str
    action: Union[HashListAction, str]
    created_at: int
    description: Optional[str]
    updated_at: Optional[int]


class HashListEntry(CalmLensObject):
    id: str
    project_id: str
    hash_list_id: str
    #: PDQ hash of the listed image, as 64 hexadecimal characters.
    hash: str
    #: PDQ quality of the hash from 0 to 100, or ``None`` when it was added without one. Entries
    #: below 50 are never matched.
    quality: Optional[int]
    created_at: int
    label: Optional[str]
    #: The asset the hash was taken from, when it was added by ``assetId``.
    asset_id: Optional[str]


class HashListPage(ListObject[HashList]):
    """One page of the project's hash lists, newest first unless ``sort`` says otherwise."""
    items: List[HashList]
    has_more: bool
    next_cursor: Optional[str]


class HashListEntryPage(ListObject[HashListEntry]):
    items: List[HashListEntry]
    has_more: bool
    next_cursor: Optional[str]


# ---- Policies ---------------------------------------------------------------------------------


class CategoryPolicySettings(CalmLensObject):
    """What a policy does with one category: ``action`` when its policy score reaches 0.5,
    ``allowances`` that let covered content through or act on it more softly, and
    ``restrictions``, which outweigh allowances."""
    action: ModerationAction
    allowances: List[PolicyRuleSnapshot]
    restrictions: List[PolicyRuleSnapshot]
    #: Whether content also joins the human review queue when the category's own action applies,
    #: whatever the action does with it meanwhile.
    review: Optional[bool]


class ProfanityPolicySettings(CategoryPolicySettings):
    """What a policy does with profanity."""
    #: Whether strong swear words in text are hidden from the people it is shown to.
    mask: Optional[bool]


class _CategoryPolicySettingsParamsRequired(TypedDict):
    action: ModerationAction
    allowances: List[PolicyRuleSnapshotParams]
    restrictions: List[PolicyRuleSnapshotParams]


class CategoryPolicySettingsParams(_CategoryPolicySettingsParamsRequired, total=False):
    """What a policy does with one category: ``action`` when its policy score reaches 0.5,
    ``allowances`` that let covered content through or act on it more softly, and
    ``restrictions``, which outweigh allowances."""
    #: Whether content also joins the human review queue when the category's own action applies,
    #: whatever the action does with it meanwhile.
    review: bool


class ProfanityPolicySettingsParams(CategoryPolicySettingsParams, total=False):
    """What a policy does with profanity."""
    #: Whether to hide strong swear words in text from the people it is shown to.
    mask: bool


class CategorySettings(CalmLensObject):
    """A policy's settings for every category. ``to_dict()`` and ``settings["self-harm"]`` use the
    API's category names."""
    sexual: CategoryPolicySettings
    violence: CategoryPolicySettings
    self_harm: CategoryPolicySettings
    harassment: CategoryPolicySettings
    hate: CategoryPolicySettings
    criminal_activity: CategoryPolicySettings
    personal_information: CategoryPolicySettings
    profanity: ProfanityPolicySettings
    spam: CategoryPolicySettings
    ai_safety: CategoryPolicySettings


_CategorySettingsParamsRequired = TypedDict("_CategorySettingsParamsRequired", {
    "sexual": CategoryPolicySettingsParams, "violence": CategoryPolicySettingsParams,
    "self-harm": CategoryPolicySettingsParams, "harassment": CategoryPolicySettingsParams,
    "hate": CategoryPolicySettingsParams, "criminal-activity": CategoryPolicySettingsParams,
    "personal-information": CategoryPolicySettingsParams, "profanity": ProfanityPolicySettingsParams,
    "spam": CategoryPolicySettingsParams})
_CategorySettingsParamsOptional = TypedDict("_CategorySettingsParamsOptional", {
    "ai-safety": CategoryPolicySettingsParams}, total=False)


class CategorySettingsParams(_CategorySettingsParamsRequired, _CategorySettingsParamsOptional):
    """A policy's settings for every category, keyed by the API's category names. Each one is
    required except ``ai-safety``, which is allowed when left out."""


class PolicySettings(CalmLensObject):
    """What a policy does with each category, its allowances and restrictions."""
    #: Settings for every category (``sexual``, ``violence``, ...).
    category_settings: CategorySettings


class _PolicySettingsParamsRequired(TypedDict):
    #: Settings for every category (``sexual``, ``violence``, ...).
    category_settings: CategorySettingsParams


class PolicySettingsParams(_PolicySettingsParamsRequired, total=False):
    """What a policy does with each category, its allowances and restrictions."""


class CategoryPolicySettingsPatch(TypedDict, total=False):
    """Changes to one category's settings: members left out are unchanged, and a list replaces the
    whole list."""
    action: Optional[ModerationAction]
    allowances: Optional[List[PolicyRuleSnapshotParams]]
    restrictions: Optional[List[PolicyRuleSnapshotParams]]
    #: Whether content also joins the human review queue when the category's own action applies,
    #: whatever the action does with it meanwhile.
    review: Optional[bool]


class ProfanityPolicySettingsPatch(CategoryPolicySettingsPatch, total=False):
    """Changes to the profanity settings."""
    #: Whether to hide strong swear words in text from the people it is shown to.
    mask: Optional[bool]


#: Changes to some categories' settings, keyed by the API's category names.
CategorySettingsPatch = TypedDict("CategorySettingsPatch", {
    "sexual": Optional[CategoryPolicySettingsPatch], "violence": Optional[CategoryPolicySettingsPatch],
    "self-harm": Optional[CategoryPolicySettingsPatch], "harassment": Optional[CategoryPolicySettingsPatch],
    "hate": Optional[CategoryPolicySettingsPatch], "criminal-activity": Optional[CategoryPolicySettingsPatch],
    "personal-information": Optional[CategoryPolicySettingsPatch], "profanity": Optional[ProfanityPolicySettingsPatch],
    "spam": Optional[CategoryPolicySettingsPatch], "ai-safety": Optional[CategoryPolicySettingsPatch]}, total=False)


class PolicySettingsPatch(TypedDict, total=False):
    """A JSON Merge Patch (RFC 7396) of a policy's settings, as ``policies.update`` takes it:
    objects merge member by member, a list replaces the whole list, and members left out are
    unchanged. The patched settings are checked whole."""
    category_settings: Optional[CategorySettingsPatch]


#: How a policy relates to its preset: ``live`` follows every preset release (the organisation's
#: own preset policy with automatic updates on), ``pinned`` is the organisation's own preset policy
#: kept at one release, and ``copy`` is a policy made from a preset. New modes may be added.
PolicyPresetMode = Union[Literal["live", "pinned", "copy"], str]


class PolicyPreset(CalmLensObject):
    """Where a policy started from a built-in preset."""
    id: PolicyPresetId
    #: The preset release the policy is pinned to. ``policies.reset`` restores this version's settings.
    version: int
    #: The newest release of the preset. A ``pinned`` or ``copy`` policy on an older one can move to
    #: it with ``policies.upgrade``.
    latest_version: int
    mode: PolicyPresetMode


class Policy(CalmLensObject):
    """A moderation policy. Policies belong to the organisation and its projects share them."""
    id: str
    name: str
    description: str
    settings: PolicySettings
    #: Changes with every saved change. Send it with each change; a policy changed since is refused
    #: with ``policy/revision-conflict``.
    revision: int
    preset: Optional[PolicyPreset]
    #: Projects this policy moderates, as their default policy or through an uploader.
    project_ids: List[str]
    created_at: int
    updated_at: Optional[int]


class PolicyPage(ListObject[Policy]):
    """One page of the organisation's policies, oldest first unless ``sort`` says otherwise."""
    items: List[Policy]
    has_more: bool
    next_cursor: Optional[str]


# ---- Lenses and CDN transforms ----------------------------------------------------------------

# <generated: image-transform-options>
# Generated by packages/sdk-contract/generate.ts from IMAGE_TRANSFORM_OPTIONS_SCHEMA; do not edit.

class ImageTransformSpriteOptions(TypedDict, total=False):
    #: Number of thumbnail columns in the sprite grid, 1 to 20.
    columns: int
    #: Number of thumbnail rows in the sprite grid, 1 to 20.
    rows: int
    #: Width of each thumbnail tile in pixels, 32 to 640.
    width: int
    #: Seconds between sprite thumbnails, 0.5 to 300.
    interval: float


class ImageTransformRedaction(TypedDict, total=False):
    """Blurs regions found when the image was processed, before any other option applies. Text needs OCR and faces need face detection. Missing results are rejected. Detection can miss regions."""
    #: Blurs every text line OCR found.
    text: bool
    #: Blurs the email addresses, phone numbers, card numbers, IBANs and social security numbers OCR found.
    personalInformation: bool
    #: Preview. Blurs every face that face detection found when the image was uploaded.
    faces: bool


class ImageTransformBorder(TypedDict, total=False):
    """A border drawn around the image."""
    #: The border colour.
    color: str
    #: The border width in pixels.
    width: float


class _ImageTransformDuotoneRequired(TypedDict):
    #: Shadow colour.
    dark: str
    #: Highlight colour.
    light: str


class ImageTransformDuotone(_ImageTransformDuotoneRequired, total=False):
    """Maps luminance from `dark` (shadows) to `light` (highlights)."""
    pass


class _ImageTransformColorizeRequired(TypedDict):
    #: Target colour.
    color: str


class ImageTransformColorize(_ImageTransformColorizeRequired, total=False):
    """Blends the image towards a colour."""
    #: Blend strength percentage, 0 to 100: 50 if unset.
    strength: float


class ImageTransformOutline(TypedDict, total=False):
    """Draws an outline around opaque areas of the image."""
    #: Outline width in pixels, 1 to 100, before `dpr`: 5 if unset.
    width: float
    #: Outline colour: `#000000` if unset.
    color: str


_ImageTransformReplaceColorRequired = TypedDict("_ImageTransformReplaceColorRequired", {
    #: Source colour to replace.
    "from": str,
    #: Replacement colour.
    "to": str,
})


class ImageTransformReplaceColor(_ImageTransformReplaceColorRequired, total=False):
    """Replaces pixels matching one colour with another."""
    #: Colour match tolerance percentage, 0 to 100: 20 if unset.
    tolerance: float


class ImageTransformMakeTransparent(TypedDict, total=False):
    """Makes pixels matching a colour transparent."""
    #: Colour to make transparent; top-left pixel colour if unset.
    color: str
    #: Colour match tolerance percentage, 0 to 100: 10 if unset.
    tolerance: float


class ImageTransformGradientFade(TypedDict, total=False):
    """Fades one edge of the image smoothly to transparent."""
    #: Fade span percentage, 0 to 100: 50 if unset.
    strength: float
    #: Edge to fade: `bottom` if unset.
    direction: Literal["top", "bottom", "left", "right"]


class ImageTransformDropShadow(TypedDict, total=False):
    """Draws a drop shadow behind the image."""
    #: Shadow blur radius in pixels, 0 to 200, before `dpr`.
    blur: float
    #: Horizontal shadow offset in pixels, before `dpr`.
    x: int
    #: Vertical shadow offset in pixels, before `dpr`.
    y: int
    #: Shadow colour: `#00000080` if unset.
    color: str


class _ImageTransformGravityPointRequired(TypedDict):
    #: How `x` and `y` place the point.
    mode: Literal["remainder", "box-center"]


class ImageTransformGravityPoint(_ImageTransformGravityPointRequired, total=False):
    #: The horizontal position, 0 to 1.
    x: float
    #: The vertical position, 0 to 1.
    y: float
    #: How much closer to crop on the point, 1 to 10: 2 keeps half the width and height. Applies when `fit` crops to a size.
    zoom: float


class ImageTransformTrimBorder(TypedDict, total=False):
    #: The border colour to trim.
    color: str
    #: How far colours may differ.
    tolerance: float
    #: Pixels of border to keep.
    keep: float


class ImageTransformTrim(TypedDict, total=False):
    #: Pixels to trim from the top.
    top: float
    #: Pixels to trim from the bottom.
    bottom: float
    #: Pixels to trim from the left.
    left: float
    #: Pixels to trim from the right.
    right: float
    #: The width to keep.
    width: float
    #: The height to keep.
    height: float
    #: Trims a uniform border: `true`, or how to detect it.
    border: Union[bool, ImageTransformTrimBorder]


class ImageTransformOverlay(TypedDict, total=False):
    """A layer drawn over the image: an image asset (`asset`) or text (`text`)."""
    #: The ID of an image asset of the same project to draw, such as a logo, or `ext:` and its external ID. It must be public and allowed by moderation. Give `asset` or `text`.
    asset: str
    #: Text to draw, up to 100 characters and 10 lines (`\n`): European Latin letters, digits, spaces and common punctuation and symbols.
    text: str
    #: The text's font: `sans` if unset.
    font: Literal["sans", "serif", "mono"]
    #: Draws the text in bold.
    bold: bool
    #: Alignment for multi-line text overlays: `left` if unset.
    align: Literal["left", "center", "right"]
    #: The text's size in pixels, 4 to 400, before `dpr`: 32 if unset.
    size: int
    #: The most of the image's width the text takes, 0.05 to 1. Longer lines wrap between words, and the text shrinks if one word is too wide.
    maxWidth: float
    #: The text colour: white if unset.
    color: str
    #: Outline colour around overlay text.
    strokeColor: str
    #: Outline width in pixels around overlay text, before `dpr`.
    strokeWidth: float
    #: Draws a box of this colour behind the text.
    background: str
    #: Corner radius in pixels for an image layer or text background box, before `dpr`, or `max` for a circular or pill mask.
    radius: Union[int, Literal["max"]]
    #: Clockwise rotation angle in degrees around the layer's centre.
    rotate: int
    #: Where the layer is placed: `center` if unset.
    gravity: Literal["center", "top", "bottom", "left", "right", "top-left", "top-right", "bottom-left", "bottom-right"]
    #: Pixels to move the layer from its edge towards the middle, before `dpr`; from the centre, to the right.
    x: int
    #: Pixels to move the layer from its edge towards the middle, before `dpr`; from the centre, down.
    y: int
    #: An image layer's width as a fraction of the image's width, 0.01 to 1: 0.25 if unset.
    scale: float
    #: An image layer's width in pixels, before `dpr`, up to the image's own width. Replaces `scale`.
    width: int
    #: The layer's opacity, 0 to 1: 1 if unset.
    opacity: float
    #: Blend mode for compositing the layer: `normal` if unset.
    blend: Literal["normal", "multiply", "screen", "overlay", "darken", "lighten"]
    #: Seconds into a delivered video or animated GIF at which the layer appears, after `time` and `speed` apply: 0 if unset. Videos only.
    start: float
    #: Seconds into a delivered video or animated GIF at which the layer disappears, more than `start`: when the video ends if unset. Videos only.
    end: float
    #: Repeats the layer across the whole image, from its position.
    tile: bool
    #: Pixels of space between repeated tiles, before `dpr`: 0 if unset. Applies when `tile` is `true`.
    gap: int


class ImageTransformOptions(TypedDict, total=False):
    """Image transform options, applied in one pass."""
    #: The output format. `auto`, or leaving it out, serves the best format the browser accepts.
    format: Literal["auto", "jpg", "png", "webp", "avif", "gif", "pdf", "mp4", "mp3", "m4a"]
    #: Start time in seconds on audio or video, or a video's frame position, 0 or more.
    time: float
    #: Length of a clip in seconds, 0.1 to 1800 for an MP4 of a video and 0.1 to 30 for audio, animated GIF and animated WebP.
    duration: float
    #: Whether a video clip keeps its soundtrack (`false` mutes it).
    audio: bool
    #: Frames per second for a video clip or animated GIF, 1 to 60.
    fps: float
    #: Playback speed multiplier for audio, a video clip or animated GIF, 0.25 to 4.
    speed: float
    #: Seconds to fade in video and audio from black or silence, 0 to 10.
    fadeIn: float
    #: Seconds to fade out video and audio to black or silence, 0 to 10.
    fadeOut: float
    #: Volume multiplier for audio or a video's soundtrack, 0 to 5: 0.5 halves it and 1 leaves it unchanged.
    volume: float
    #: Brings audio or a video's soundtrack to a consistent loudness of -16 LUFS, before `volume` applies.
    normalizeAudio: bool
    #: Bitrate of audio or a video's soundtrack in kilobits a second, 32 to 320: 128 if unset.
    audioBitrate: int
    #: Plays an audio or video clip or animated GIF backwards, or forwards then backwards. Takes up to 10 seconds: 5 if `duration` is unset.
    playback: Literal["reverse", "boomerang"]
    #: Draws a video's captions, made from its speech, onto the picture of an MP4 or animated WebP.
    captions: bool
    #: Generates a contact-sheet thumbnail sprite PNG of a video preview: `true` for a 5x5 grid or an object setting grid layout and tile width.
    sprite: Union[bool, ImageTransformSpriteOptions]
    #: Draws one page of a PDF or rendered document (1-based) as an image.
    page: int
    #: Selects PDF pages to extract into a PDF, in the order given, such as `1-3,5` (1-based, up to 200 pages). `last` is the last page, `5-` runs from page 5 to the last, and `last-1` reverses the document.
    pages: str
    #: Width in pixels, 1 to 10,000 after `dpr`, or `auto` to choose a width from browser hints.
    width: Union[int, Literal["auto"]]
    #: The height in pixels, 1 to 10,000 after `dpr`.
    height: int
    #: Width to height, such as `16:9` or `1.5`. Sets the side you leave out; with neither side, keeps the largest crop of that shape, up to 16 megapixels. Without a `fit`, crops without enlarging.
    aspectRatio: str
    #: The pixel density, 1 to 3: multiplies the width, height and border width.
    dpr: float
    #: `false` serves the first frame of an animated GIF or WebP.
    anim: bool
    #: The background colour, such as `#ffffff`, for padding and transparency.
    background: str
    #: What fills the space `fit=pad` adds, instead of `background`.
    padFill: Literal["blur", "auto"]
    #: The blur radius.
    blur: float
    #: Detects faces and blurs each with this radius, 1 to 250.
    blurFaces: int
    #: Detects faces and pixelates each into blocks of this many pixels, 1 to 200.
    pixelateFaces: int
    #: Blurs regions found when the image was processed, before any other option applies. Text needs OCR and faces need face detection. Missing results are rejected. Detection can miss regions.
    redact: ImageTransformRedaction
    #: A border drawn around the image.
    border: ImageTransformBorder
    #: The brightness factor.
    brightness: float
    #: The contrast factor.
    contrast: float
    #: The quality: 1 to 100, or a level. Lossy output defaults to `auto`, which is `high`.
    quality: Union[int, Literal["auto", "low", "medium", "high", "slow-connection"]]
    #: How the image fits the `width` and `height`.
    fit: Literal["scale-down", "contain", "pad", "squeeze", "cover", "crop", "aspect-crop", "scale-up"]
    #: With face gravity, crop from loosely (0) to tightly (1) around faces.
    zoom: float
    #: How to enlarge an image when the fit allows it.
    upscale: Literal["interpolate", "generate"]
    #: Prefer faster encoding when negotiating the output format.
    compression: Literal["fast"]
    #: Flips the image horizontally (`h`), vertically (`v`) or both (`hv`).
    flip: Literal["h", "v", "hv"]
    #: The gamma.
    gamma: float
    #: Hue rotation in degrees, -180 to 180.
    hue: float
    #: Selective saturation adjustment on less-saturated colours, -100 to 100.
    vibrance: float
    #: Darkens the edges radially, 0 to 100.
    vignette: float
    #: Pixelates the image into square blocks of this many pixels, 1 to 200.
    pixelate: int
    #: Automatic tone or colour correction.
    autoTone: Literal["improve", "color", "contrast", "brightness"]
    #: Arbitrary clockwise rotation in degrees, -360 to 360, expanding the canvas to fit.
    angle: float
    #: Corner radius in pixels, 1 to 10,000 after `dpr`, or `max` for a circular or pill mask.
    radius: Union[int, Literal["max"]]
    #: Converts the image to grayscale.
    grayscale: bool
    #: Applies a warm sepia tone.
    sepia: bool
    #: Inverts image colours.
    invert: bool
    #: Tints the image towards this hex colour.
    tint: str
    #: Maps luminance from `dark` (shadows) to `light` (highlights).
    duotone: ImageTransformDuotone
    #: Blends the image towards a colour.
    colorize: ImageTransformColorize
    #: Draws an outline around opaque areas of the image.
    outline: ImageTransformOutline
    #: Replaces pixels matching one colour with another.
    replaceColor: ImageTransformReplaceColor
    #: Makes pixels matching a colour transparent.
    makeTransparent: ImageTransformMakeTransparent
    #: Fades one edge of the image smoothly to transparent.
    gradientFade: ImageTransformGradientFade
    #: Draws a drop shadow behind the image.
    shadow: ImageTransformDropShadow
    #: `foreground` removes the background.
    segment: Literal["foreground"]
    #: Where to keep when cropping: a side, `face`, `auto`, or a point.
    gravity: Union[Literal["face", "left", "right", "top", "bottom", "center", "auto", "entropy"], ImageTransformGravityPoint]
    #: The clockwise rotation in degrees. With `pages` or `format: pdf`, turns the PDF's pages.
    rotate: Literal[0, 90, 180, 270]
    #: The saturation factor.
    saturation: float
    #: The sharpen amount.
    sharpen: float
    #: Trims the edges: `border` trims a detected border, or give edges and sizes.
    trim: Union[Literal["border"], ImageTransformTrim]
    #: Layers drawn over the image after every other option, in order, each over the last: images of the same project, such as a watermark, and text. At most 5.
    overlays: List[ImageTransformOverlay]


#: Options that hold colours, written as hex without ``#`` in a selector.
IMAGE_TRANSFORM_COLOUR_KEYS = frozenset({"background", "border.color", "tint", "duotone.dark", "duotone.light", "colorize.color", "outline.color", "replaceColor.from", "replaceColor.to", "makeTransparent.color", "shadow.color", "trim.border.color", "overlays.*.color", "overlays.*.strokeColor", "overlays.*.background"})
# </generated: image-transform-options>


#: A CDN transform, applied in one pass: comma-separated options such as
#: ``"width=1024,fit=cover"``, or structured options such as ``{"width": 1024, "fit": "cover"}``,
#: which the SDK serializes to the same selector. With a lens, its options replace the lens's.
CdnTransform = Union[str, ImageTransformOptions]


class Lens(CalmLensObject):
    """A named image transform the CDN applies at ``/@<identifier>``. The CDN serves files made
    with its current definition."""
    id: str
    identifier: str
    name: str
    type: Union[LensType, str]
    active: bool
    #: Whether each image is rendered through the lens as soon as it is uploaded and allowed.
    render_on_upload: bool
    created_at: int
    project_id: Optional[str]
    description: Optional[str]
    transform: Optional[ImageTransformOptions]
    updated_at: Optional[int]


class LensPage(ListObject[Lens]):
    """One page of the project's lenses, newest first unless ``sort`` says otherwise."""
    items: List[Lens]
    has_more: bool
    next_cursor: Optional[str]


# ---- Events -----------------------------------------------------------------------------------


class EventFact(CalmLensObject):
    key: EventFactKey
    value: EventFactValue
    #: A stable link that opens the fact's item in the CalmLens portal.
    url: Optional[str]


class Actor(CalmLensObject):
    """Who caused an event."""
    type: ActorType
    #: The user's or API key's ID; ``None`` for ``automated`` and ``system``, and when the ID was
    #: not recorded.
    id: Optional[str]


#: What an event is about: an ``asset``, a project ``member`` (its membership ID, ``mem_…``), an
#: ``api-key``, an ``author``, a ``post``, or a ``thread``. New kinds may be added.
EventResourceKind = Union[Literal["asset", "member", "api-key", "author", "post", "thread"], str]


class EventResource(CalmLensObject):
    """The resource an event is about and the event's place in that resource's sequence."""
    kind: EventResourceKind
    id: str
    external_id: Optional[str]
    #: Increases with each event about the same resource. Deliveries can arrive out of order: see
    #: :func:`~calmlens.webhooks.is_newer_event`.
    sequence: int


class Event(CalmLensObject):
    """An event as ``events.list`` returns it and a webhook delivers it."""
    id: str
    project_id: str
    actor: Actor
    type: EventType
    severity: EventSeverity
    title: str
    facts: list[EventFact]
    created_at: int
    description: Optional[str]
    #: The resource the event is about; ``None`` for events about no resource.
    resource: Optional[EventResource]


class WebhookEventPayload(CalmLensObject):
    """The JSON body of a webhook delivery: the event in the shape ``events.list`` returns it.
    ``type`` is a string so event types added later still parse; a received body may carry
    fields this SDK doesn't know."""
    id: str
    project_id: str
    type: str
    created_at: int
    actor: Optional[Actor]
    severity: Optional[str]
    title: Optional[str]
    description: Optional[str]
    resource: Optional[EventResource]
    facts: Optional[list[EventFact]]


class EventsPage(ListObject[Event]):
    items: list[Event]
    #: Pass as ``cursor`` for the next request. Unlike other lists it is never ``None``: keep it to
    #: receive later events.
    next_cursor: str
    has_more: bool
    #: Event types this feed never includes, because the API key lacks the permission to see them.
    #: Give the key that permission to receive them.
    excluded_types: list[EventType]


# ---- Authors ----------------------------------------------------------------------------------



class AuthorAvatar(CalmLensObject):
    """A reader's profile picture."""
    #: The picture's upload, through the project's avatar uploader.
    asset_id: str
    #: ``upload`` when the reader uploaded it, ``sso`` when it was imported from your sign-in
    #: token's ``avatar_url``.
    source: Union[Literal["upload", "sso"], str]
    #: ``pending`` while it is checked, ``allowed`` once readers see it, ``blocked`` when they don't.
    status: Union[Literal["pending", "allowed", "blocked"], str]
    #: Its CDN URL, when its status is ``allowed``.
    url: Optional[str]


class AuthorProfile(CalmLensObject):
    """The profile hosted Discussions keeps for an author who participates in discussions: their
    display name, picture, email and reply-email setting."""
    name: str
    #: Their profile picture, or ``None`` when they have none.
    avatar: Optional[AuthorAvatar]
    email: Optional[str]
    reply_emails: bool
    published_posts: int
    created_at: int


class Author(CalmLensObject):
    """The project's record of an ``authorId`` its uploads name, or of a participant in hosted
    Discussions: when CalmLens first and last saw them, their strikes and their status."""
    #: The ``authorId`` your uploads name, or ``athr_…`` for email sign-ins.
    author_id: str
    status: Union[AuthorStatus, str]
    #: When a ``suspended`` (or ``watched``) status ends, in epoch milliseconds; ``None`` when it
    #: doesn't.
    status_until: Optional[int]
    #: The reason given with the status, or ``None``.
    status_reason: Optional[str]
    #: Who set the status; ``None`` before anyone has.
    status_actor: Optional[Actor]
    status_changed_at: Optional[int]
    #: Uploads whose current decision blocks or purges them.
    strikes: int
    #: When the latest strike was recorded, or ``None``.
    last_strike_at: Optional[int]
    first_seen_at: int
    last_seen_at: int
    #: Changes with each update: pass it as ``revision`` to refuse an update if the author changed.
    revision: int
    #: A participant's hosted Discussions profile; ``None`` for an author only uploads name.
    profile: Optional[AuthorProfile]


class AuthorPage(ListObject[Author]):
    """One page of the project's authors, most recently seen first unless ``sort`` says otherwise."""
    items: List[Author]
    has_more: bool
    next_cursor: Optional[str]


class AuthorSignal(CalmLensObject):
    """A bot or spam signal CalmLens recorded on an author. Signals never change an upload's
    decision."""
    kind: AuthorSignalKind
    #: The upload that raised the signal.
    asset_id: str
    #: Why CalmLens recorded the signal.
    reason: str
    #: What the signal did to the author.
    outcome: AuthorSignalOutcome
    created_at: int


class AuthorSignalList(CalmLensObject):
    """The bot and spam signals CalmLens recorded on an author, newest first."""
    items: List[AuthorSignal]


# ---- Projects and comments -----------------------------------------------------------------------


class SiteThemePalette(CalmLensObject):
    """A theme's colours for one colour scheme. Each value left ``None`` keeps the default."""
    #: Buttons, links and highlights, as ``#rrggbb``.
    primary: Optional[str]
    #: Behind each comment, the comment box, the uploader's files and menus, as ``#rrggbb``.
    surface: Optional[str]


class SiteTheme(CalmLensObject):
    """How the project's comments and uploaders look. Each value left ``None`` keeps the default; the
    widgets work out text and border colours from these so they always read clearly, and draw no
    background of their own."""
    #: Which palette readers see: ``light``, ``dark``, or ``auto`` to follow the page and the
    #: visitor's system setting.
    color_scheme: Union[SiteColorScheme, str]
    #: Colours in light mode.
    light: SiteThemePalette
    #: Colours in dark mode.
    dark: SiteThemePalette
    #: Corner radius, in pixels.
    radius: Optional[int]
    #: A Google Fonts family name, such as ``Lora``, which visitors' browsers load from Google
    #: Fonts; ``None`` uses the page's font.
    font_family: Optional[str]


class DiscussionSignIn(CalmLensObject):
    """How readers sign in to participate in discussions."""
    #: With a token your server signs for its signed-in user (``client_tokens.sign``).
    sso: bool
    #: With a code sent to their email address.
    email: bool


class DiscussionSettings(CalmLensObject):
    """How CalmLens Discussions works on a project."""
    enabled: bool
    sign_in: DiscussionSignIn
    premoderation: Union[DiscussionPremoderation, str]
    #: How many published posts an author needs before they are no longer new.
    new_author_posts: int
    sort: Union[DiscussionSort, str]
    reactions: bool
    reply_emails: bool
    #: Whether authors can upload their own profile picture.
    avatar_uploads: bool
    #: Whether authors can attach pictures and videos to their posts, up to 4 each. Turning it
    #: on creates the project's attachment uploader.
    attachments: bool
    #: Threads close to new posts this many days after their first; ``None`` never.
    close_after_days: Optional[int]
    #: Whether the widget shows a "Comments by CalmLens" link under the thread. Turning it off
    #: needs a payment method in the organisation's billing, and the link shows while there is none.
    branding: bool


#: ``pending-dns`` until the DNS record points the hostname at CalmLens, ``pending-certificate``
#: while its certificate is issued, ``active`` once it serves assets, and ``failed`` when
#: verification or the certificate can't complete (see ``problems``).
CustomDomainStatus = Literal["pending-dns", "pending-certificate", "active", "failed"]


class CustomDomainDnsRecord(CalmLensObject):
    """A DNS record to add at the domain's DNS provider."""
    #: The record type: ``TXT`` for the ownership record, ``CNAME`` for the routing record.
    type: Literal["CNAME", "TXT"]
    #: The record's name.
    name: str
    #: The record's value.
    value: str


class CustomDomain(CalmLensObject):
    """A hostname of your own, such as ``images.example.com``, that serves the project's assets.
    Add its ``verification_record`` and ``dns_record`` at your DNS provider; it becomes ``active``
    once the ownership record is found, the routing record points at CalmLens and its certificate
    is issued."""
    id: str
    project_id: str
    hostname: str
    status: Union[CustomDomainStatus, str]
    #: The TXT record that proves you own the hostname. CalmLens routes nothing to the domain
    #: until it finds this record; a domain that isn't proven within three days is removed.
    verification_record: CustomDomainDnsRecord
    #: The CNAME record that points the hostname at CalmLens.
    dns_record: CustomDomainDnsRecord
    #: What is holding up verification or the certificate; empty when nothing is.
    problems: List[str]
    #: Whether the domain also serves Cloudinary-style delivery paths
    #: (``/image/upload/w_400/folder/name.jpg``), finding each asset by its external ID.
    cloudinary_paths: bool
    #: Whether the domain serves the project's shared pages instead of its assets.
    shared_pages: bool
    #: When the domain's status was last checked; ``None`` before the first check.
    checked_at: Optional[int]
    created_at: int
    updated_at: Optional[int]


class CustomDomainPage(ListObject[CustomDomain]):
    """One page of the project's custom domains, newest first."""
    items: List[CustomDomain]
    has_more: bool
    next_cursor: Optional[str]


#: ``active`` while the page opens, ``expired`` once ``expires_at`` has passed.
SharedPageStatus = Literal["active", "expired"]


class SharedPageSection(CalmLensObject):
    """A folder, or chosen assets, that a shared page shows."""
    #: The section's heading; ``None`` to go by its folder's name, or have none.
    title: Optional[str]
    #: The folder shown, with what it holds when the page is opened; ``None`` for chosen assets.
    folder_id: Optional[str]
    #: Whether the folder's subfolders open too.
    include_subfolders: bool
    #: The assets shown; ``None`` for a folder.
    asset_ids: Optional[List[str]]


class SharedPageSectionParams(TypedDict, total=False):
    """A folder, or chosen assets, to show: exactly one of ``folder_id`` and ``asset_ids``."""
    title: Optional[str]
    folder_id: Optional[str]
    #: Whether the folder's subfolders open too; they do by default.
    include_subfolders: bool
    #: Up to 100 assets.
    asset_ids: Optional[List[str]]


class SharedPageCollection(CalmLensObject):
    """Where the files people send through a shared page go."""
    #: The folder the files go into; ``None`` for the project's root.
    folder_id: Optional[str]
    #: How many files people have sent.
    file_count: int
    #: When the last file arrived, in milliseconds since the Unix epoch; ``None`` if none has.
    last_file_at: Optional[int]


class SharedPageCollectionParams(TypedDict, total=False):
    """Where to put the files people send."""
    #: The project's root when left out.
    folder_id: Optional[str]


class SharedPage(CalmLensObject):
    """A page that shows files to people without an account, collects files from them, or both. It
    shows only content that passed moderation."""
    id: str
    project_id: str
    #: The page to send to people, on your own domain when one serves the project's shared pages.
    url: str
    #: The readable end of the page's address, such as ``press-kit``; ``None`` for a random one.
    slug: Optional[str]
    status: Union[SharedPageStatus, str]
    #: The page's heading.
    title: Optional[str]
    #: A message shown under the heading.
    message: Optional[str]
    #: The image across the top of the page; ``None`` for none.
    cover_asset_id: Optional[str]
    #: What the page shows, in order; empty for a page that only collects files.
    sections: List[SharedPageSection]
    #: Set when visitors can send files through the page. They stay private, unless they go into a
    #: folder the page shows.
    collect: Optional[SharedPageCollection]
    #: Whether visitors can download the uploaded files.
    allow_download: bool
    #: How many downloads the page allows; ``None`` for no limit. It still opens once they are used.
    max_downloads: Optional[int]
    #: Whether the page's creator is emailed when it is first opened, first downloaded from and first
    #: sent a file; always ``False`` for a page created with an API key.
    notify_creator: bool
    #: Whether the page leaves out files flagged for the ``ai-safety`` category.
    exclude_ai_safety_flagged: bool
    #: Who can open the page: email addresses, and domains such as ``@example.com``. Each visitor
    #: confirms their address with a link sent to it. ``None`` for anyone with the link.
    allowed_emails: Optional[List[str]]
    #: Whether someone not in ``allowed_emails`` can ask for access in the page.
    allow_access_requests: bool
    #: How many times the page has been opened.
    view_count: int
    #: How many downloads visitors have started.
    download_count: int
    #: When the page was last opened, in milliseconds since the Unix epoch; ``None`` if it hasn't been.
    last_viewed_at: Optional[int]
    password_protected: bool
    #: When the page stops opening, in milliseconds since the Unix epoch; ``None`` for never.
    expires_at: Optional[int]
    created_at: int
    updated_at: Optional[int]


class SharedPagePage(ListObject[SharedPage]):
    """One page of the project's shared pages, newest first."""
    items: List[SharedPage]
    has_more: bool
    next_cursor: Optional[str]


class DiscussionSignInParams(TypedDict):
    sso: bool
    email: bool


class SiteThemePaletteParams(TypedDict):
    """A whole palette for one colour scheme: both colours, each ``#rrggbb`` or ``None`` for the
    default."""
    #: Buttons, links and highlights.
    primary: Optional[str]
    #: Behind each post, the composer, the uploader's files and menus.
    surface: Optional[str]


class SiteThemeParams(TypedDict):
    """Theme values to set: ``None`` for ``radius``, ``font_family`` or palette colours keeps the
    default."""
    #: Which palette readers see: ``light``, ``dark``, or ``auto`` to follow the page and the
    #: visitor's system setting.
    color_scheme: SiteColorScheme
    #: Colours in light mode.
    light: SiteThemePaletteParams
    #: Colours in dark mode.
    dark: SiteThemePaletteParams
    radius: Optional[int]
    font_family: Optional[str]


class DiscussionSettingsParams(TypedDict):
    """Discussions settings to set."""
    enabled: bool
    sign_in: DiscussionSignInParams
    premoderation: DiscussionPremoderation
    new_author_posts: int
    sort: DiscussionSort
    reactions: bool
    reply_emails: bool
    avatar_uploads: bool
    attachments: bool
    close_after_days: Optional[int]
    branding: bool


class _DiscussionImportThreadRequired(TypedDict):
    #: The page's key, as the widget names its thread.
    key: str


class DiscussionImportThreadParams(_DiscussionImportThreadRequired, total=False):
    namespace: str
    url: Optional[str]
    title: Optional[str]
    status: DiscussionThreadStatus


class _DiscussionImportAuthorRequired(TypedDict):
    name: str


class DiscussionImportAuthorParams(_DiscussionImportAuthorRequired, total=False):
    """An imported post's author: their ``id``, their ``email``, or both."""
    #: The author's user ID on your project, the ``user.id`` your author tokens give: their
    #: posts then belong to the author who signs in with that account. Leave it out for a guest
    #: with an email address, whose posts then belong to whoever signs in with that
    #: address by email code.
    id: Optional[str]
    #: Their email address, for reply emails; required without an ``id``.
    email: Optional[str]


class DiscussionImportAttachmentParams(TypedDict):
    """A picture or video to fetch from its URL and attach to an imported post."""
    #: Where to fetch it from.
    url: str


class _DiscussionImportLineRequired(TypedDict):
    #: The post's ID in the source system.
    id: str
    thread: DiscussionImportThreadParams
    author: DiscussionImportAuthorParams
    body: str
    #: When it was posted, in milliseconds since the Unix epoch.
    created_at: int


class DiscussionImportLineParams(_DiscussionImportLineRequired, total=False):
    """A post to import; ``status`` defaults to ``published``."""
    #: The source ID of the post it replies to, imported before it.
    parent_id: Optional[str]
    #: Optional review headline (1 to 140 characters).
    title: Optional[str]
    #: Optional star rating (1 to 5).
    rating: int
    #: Whether the author is marked as verified for this review.
    verified: bool
    status: DiscussionImportStatus
    #: Up to 4 pictures or videos to fetch from their URLs and moderate with the post as one
    #: bundle.
    attachments: List[DiscussionImportAttachmentParams]


class DiscussionImportFailure(CalmLensObject):
    #: The source ID of the post that couldn't be imported.
    id: str
    #: Why, as an error code such as ``post/parent-not-found``.
    code: str


class DiscussionImportResult(CalmLensObject):
    imported: int
    #: Posts imported before, corrected with ``update``.
    updated: int
    #: Posts imported before, skipped.
    skipped: int
    failed: List[DiscussionImportFailure]


class RatingCounts(CalmLensObject):
    """Counts of visible top-level ratings for each star value 1 to 5."""


class RatingSummary(CalmLensObject):
    """Aggregate rating summary for a thread."""
    count: int
    average: float
    counts: Dict[Literal["1", "2", "3", "4", "5"], int]


class DiscussionThread(CalmLensObject):
    """A page's discussion thread, found by its ``key``."""
    id: str
    project_id: str
    namespace: str
    key: str
    url: Optional[str]
    title: Optional[str]
    status: Union[DiscussionThreadStatus, str]
    #: ``private`` when only its ``members`` can read it and post in it. It never changes.
    visibility: Union[DiscussionThreadVisibility, str]
    #: The author IDs a private thread is for; empty for a public one.
    members: List[str]
    #: Overrides the project's pre-moderation; ``None`` uses the project's.
    premoderation: Optional[Union[DiscussionPremoderation, str]]
    #: Posts readers can see.
    post_count: int
    #: Aggregate rating summary across visible top-level rated posts.
    rating_summary: RatingSummary
    created_at: int
    last_post_at: Optional[int]
    revision: int


class DiscussionThreadPage(ListObject[DiscussionThread]):
    """One page of a project's discussion threads, newest first."""
    items: List[DiscussionThread]
    has_more: bool
    next_cursor: Optional[str]


class PostAuthor(CalmLensObject):
    """A post's author, as readers see them; ``name`` is empty once they are erased."""
    author_id: str
    name: str
    avatar_url: Optional[str]


class PostAttachment(CalmLensObject):
    """A picture, video or, in a private thread, audio file attached to a post."""
    #: Its upload: a sub-asset of the bundle the post was moderated as.
    asset_id: str
    type: PostAttachmentType
    #: Its CDN URL (``rendered``): the picture, or the video or audio in a format browsers play.
    url: str
    #: Its preview's CDN URL: a smaller picture, the video's poster frame or the audio's waveform.
    preview_url: str


class PostRemoval(CalmLensObject):
    """Why a person removed a post, as their decision recorded it."""
    #: Why, when the decision gave a reason.
    reason: Optional[Union[DecisionReason, str]]
    #: The categories the decision said the post breaks; empty when it named none.
    categories: List[ClassificationCategory]
    note: Optional[str]


class DiscussionPost(CalmLensObject):
    id: str
    project_id: str
    thread_id: str
    parent_id: Optional[str]
    depth: int
    author: PostAuthor
    body: str
    #: The text other people read, with strong swear words replaced with ``****``, when the policy
    #: masks them: show it instead of ``body`` to everyone but the author. ``None`` when nothing in the
    #: post is masked.
    masked_body: Optional[str]
    #: Optional review headline.
    title: Optional[str]
    #: The title other people read, like ``masked_body``.
    masked_title: Optional[str]
    #: Optional star rating (1 to 5).
    rating: Optional[int]
    #: Whether the author was verified for this review.
    verified: bool
    #: Its pictures and videos, moderated with its text as one bundle.
    attachments: List[PostAttachment]
    status: Union[DiscussionPostStatus, str]
    #: Who removed it (``moderation`` or ``moderator``), while it is removed.
    removed_by: Optional[Union[Literal["moderation", "moderator"], str]]
    #: For a post a person or API key removed: why, from their decision.
    removal: Optional[PostRemoval]
    #: The upload it was moderated as.
    asset_id: Optional[str]
    featured: bool
    likes: int
    #: Direct replies readers can see.
    reply_count: int
    source: Union[Literal["posted", "imported"], str]
    created_at: int
    edited_at: Optional[int]
    revision: int


class DiscussionPostPage(ListObject[DiscussionPost]):
    """One page of a project's discussion posts in any status, newest first."""
    items: List[DiscussionPost]
    has_more: bool
    next_cursor: Optional[str]


class ExportedPost(CalmLensObject):
    """One of an author's posts in :class:`AuthorExport`."""
    id: str
    thread_namespace: str
    thread_key: str
    thread_url: Optional[str]
    parent_id: Optional[str]
    body: str
    #: Its pictures and videos, moderated with its text as one bundle.
    attachments: List[PostAttachment]
    status: Union[DiscussionPostStatus, str]
    created_at: int
    edited_at: Optional[int]
    revision: int


class ExportedLike(CalmLensObject):
    """A like an author gave, in :class:`AuthorExport`."""
    post_id: str
    created_at: int


class AuthorExport(CalmLensObject):
    """Everything CalmLens holds about an author: their record and profile, and their posts
    and likes."""
    author: Author
    #: An author's posts, oldest first.
    posts: List[ExportedPost]
    likes: List[ExportedLike]


class SignClientTokenReadOptions(TypedDict, total=False):
    """Scoped read/browse capability for ``client_tokens.sign``."""
    #: Limit reading to this folder and its subfolders.
    folder_id: str
    #: Limit reading to these file types, comma-separated (e.g. ``image,video/mp4,.pdf``).
    accept: str
    #: Also list files that are still being checked or unavailable, with their ``status`` but without a
    #: preview, for someone who manages the files.
    include_unavailable: bool


class _SignClientTokenUploadOptionsRequired(TypedDict):
    #: The uploader the token uploads through.
    uploader_id: str


class SignClientTokenUploadOptions(_SignClientTokenUploadOptionsRequired, total=False):
    """Upload capability for ``client_tokens.sign``."""
    #: Make the token single-use (defaults to ``True``). Set ``False`` for reusable tokens.
    single_use: bool
    #: Your ID for the upload, such as the draft post it belongs to. The asset gets it.
    external_id: str
    #: An open bundle the upload joins as one of its sub-assets.
    parent_id: str
    #: The uploaded asset's name, whatever name the upload gives (1 to 1,024 characters).
    name: str
    #: The uploaded asset's visibility, instead of the uploader's.
    visibility: Visibility
    #: Processing options that override the uploader's.
    processing_options: ProcessingParams
    #: The largest file the token uploads, in bytes; the uploader's own limit applies too.
    max_size_in_bytes: int
    #: The file types the token uploads, such as ``image`` or ``image/jpeg``, 1 to 20 of them; the
    #: uploader's own list applies too.
    allowed_content_types: List[str]
    #: The uploaded asset's metadata by field ID: up to 100 fields and 8,192 bytes as JSON. Whoever
    #: holds the token can read it.
    metadata: Mapping[str, Any]
    #: The uploaded asset's tags: at most 100, of 1 to 256 characters.
    tags: List[str]
    #: The moderation policy for the upload, instead of the uploader's and the project's.
    policy_id: str


class _SignClientTokenAuthorOptionsRequired(TypedDict):
    #: Your user's ID: the same ID signs in as the same author (``authorId``).
    id: str


class SignClientTokenAuthorOptions(_SignClientTokenAuthorOptionsRequired, total=False):
    """Signed-in user identity for ``client_tokens.sign``."""
    #: Display name readers see (required when signing in to CalmLens Comments).
    name: str
    #: The user's picture's URL. CalmLens imports it once per URL, moderates it and serves it from
    #: its CDN; a picture the author uploaded themselves takes precedence.
    avatar_url: str
    #: For reply emails.
    email: str
    #: Marks the author as verified on all threads (``True``/``False``) or on 1 to 50 thread keys.
    verified: Union[bool, List[str]]
    #: Whether your server has confirmed that this person is an adult. In a private thread, an
    #: adult's age-restricted message reaches the other members covered instead of being removed,
    #: and only members who are confirmed adults can open it.
    age_confirmed: bool


class SignedClientToken(CalmLensObject):
    """A signed ``clct_…`` client token from ``client_tokens.sign``."""
    #: Pass this ``clct_…`` token to CalmLens widgets or ``CalmLensAppClient``.
    token: str
    #: When the token stops being accepted, in milliseconds since the Unix epoch.
    expires_at: int


#: What ``assets.batch`` does to every asset: ``delete`` moves it with its child assets into the
#: trash (or deletes it for good, as ``assets.delete`` does); ``delete-permanently`` deletes it for
#: good at once, from the trash or not, as ``assets.delete`` with ``permanent=True`` does;
#: ``restore`` brings it back from the trash; ``remove-content`` removes its stored content and
#: keeps the record; ``add-tags`` and ``remove-tags`` change its ``tags`` (with ``tags``); ``move``
#: puts it in ``folder_id``; ``update-metadata`` sets or removes its ``metadata`` items (with
#: ``metadata``); and ``auto-tag`` has it ask for automatic tagging and describes it, unless it is
#: already described.
AssetBatchOperation = Literal["delete", "delete-permanently", "restore", "remove-content", "add-tags",
                              "remove-tags", "move", "set-visibility", "update-metadata", "auto-tag"]


class BatchAssetsResponse(CalmLensObject):
    """``assets.batch`` returns once the operation is queued: ``{"batchId", "status": "queued",
    "assetCount"}``. The ``asset.trashed``, ``asset.deleted``, ``asset.restored`` and
    ``asset.content-removed`` events it causes carry a ``batch-id`` fact naming ``batchId``."""
    batch_id: str
    #: ``queued``; new statuses may be added.
    status: Union[Literal["queued"], str]
    #: How many assets the batch covers.
    asset_count: int


class _LensDefinitionRequired(TypedDict):
    identifier: str
    name: str
    type: LensType


class LensDefinition(_LensDefinitionRequired, total=False):
    """A lens definition for ``lenses.ensure`` and ``lenses.create``."""
    description: Optional[str]
    #: Whether the CDN serves the lens. Defaults to true.
    active: bool
    #: Whether to render each image through the lens as soon as it is uploaded and allowed. At most five
    #: lenses per project do this, the oldest first. Left out, it stays as it is: off for a new lens.
    render_on_upload: bool
    transform: Optional[ImageTransformOptions]


# ---- Configuration: uploaders, project settings, metadata fields -----------------------

#: Who can upload through an uploader from a browser: ``token`` needs a client token signed by your
#: server, ``anyone`` accepts the uploader ID alone.
UploaderAccess = Literal["token", "anyone"]


class UploaderTypeSettings(CalmLensObject):
    """An uploader's settings for one file type. One left out uses the uploader's own."""
    #: Largest upload of this type the uploader accepts, in bytes.
    max_size_in_bytes: Optional[int]


class UploaderTypeSettingsParams(TypedDict, total=False):
    """An uploader's settings for one file type. One left out uses the uploader's own."""
    #: Largest upload of this type the uploader accepts, in bytes.
    max_size_in_bytes: int


class Uploader(CalmLensObject):
    """An uploader: the rules for uploads made from browsers and apps."""
    id: str
    project_id: str
    #: Identifies the uploader within its project, for ``uploaders.ensure``.
    key: str
    #: Counts changes to the uploader, starting at 1. Send it back with a change, so a change made
    #: since you read it isn't overwritten.
    revision: int
    name: str
    access: Union[UploaderAccess, str]
    enabled: bool
    visibility: Union[Visibility, str]
    #: Whether browser uploads see the moderation decision for their own upload.
    reveal_decision: bool
    #: Whether uploads through the uploader may set ``overwrite``, uploading a new version of the
    #: asset that holds their ``external_id``.
    allow_overwrite: bool
    created_at: int
    updated_at: Optional[int]
    created_by_user_id: Optional[str]
    #: File types the uploader accepts, in any mix: asset types such as ``image``, MIME types such as
    #: ``image/png`` or ``image/*``, and extensions such as ``.pdf``. ``None`` accepts any supported type.
    allowed_content_types: Optional[List[str]]
    #: Largest upload the uploader accepts, in bytes; ``None`` uses the standard upload limits.
    max_size_in_bytes: Optional[int]
    #: Settings used instead of the uploader's own for some file types, by asset type, MIME type or
    #: extension, such as ``video`` and ``.pdf``. The closest type to the file applies; ``None`` when no
    #: type has any.
    by_type: Optional[Dict[str, UploaderTypeSettings]]
    folder_id: Optional[str]
    #: Moderation policy for uploads through the uploader; ``None`` uses the project's policy.
    policy_id: Optional[str]
    processing_options: Optional[ProcessingOptions]
    #: Most uploads the uploader accepts from each client (IP address) per UTC day.
    daily_upload_limit: Optional[int]


class UploaderPage(ListObject[Uploader]):
    """One page of the project's uploaders, oldest first unless ``sort`` says otherwise."""
    items: List[Uploader]
    has_more: bool
    next_cursor: Optional[str]


class _UploaderDefinitionRequired(TypedDict):
    key: str
    name: str


class UploaderDefinition(_UploaderDefinitionRequired, total=False):
    """One uploader's whole definition, by ``key``. Fields left out take their defaults."""
    #: The ``revision`` you read, or 0 for an uploader that must not exist yet. An uploader changed
    #: since is refused with ``uploader/revision-conflict``. Omit it to create or replace the
    #: uploader whatever its revision.
    revision: int
    #: Defaults to ``token``.
    access: UploaderAccess
    #: Defaults to True.
    enabled: bool
    #: File types such as ``image``, ``image/png`` and ``.pdf``, in any mix.
    allowed_content_types: Optional[List[str]]
    max_size_in_bytes: Optional[int]
    #: Settings used instead of the uploader's own for some file types, such as
    #: ``{"video": {"max_size_in_bytes": 52428800}, ".pdf": {"max_size_in_bytes": 10485760}}``.
    by_type: Optional[Mapping[str, UploaderTypeSettingsParams]]
    folder_id: Optional[str]
    policy_id: Optional[str]
    #: Defaults to ``private``.
    visibility: Visibility
    processing_options: Optional[ProcessingParams]
    #: Defaults to False.
    reveal_decision: bool
    #: Whether uploads through the uploader may set ``overwrite``. Defaults to False.
    allow_overwrite: bool
    #: Required when ``access`` is ``anyone``.
    daily_upload_limit: Optional[int]


class EnsureUploadersResponse(CalmLensObject):
    """The stored uploaders, in the order they were sent."""
    uploaders: List[Uploader]


class RemoteUrlRule(CalmLensObject):
    """Which domains a project accepts when content is submitted by URL. A domain also covers its
    subdomains."""
    #: ``allow`` accepts only the listed domains; ``deny`` accepts every domain except them.
    mode: Literal["allow", "deny"]
    domains: List[str]


class RemoteUrlRuleParams(TypedDict):
    """Which domains a project accepts when content is submitted by URL. A domain also covers its
    subdomains."""
    #: ``allow`` accepts only the listed domains; ``deny`` accepts every domain except them.
    mode: Literal["allow", "deny"]
    domains: List[str]


class RemoteUrlRulePatch(TypedDict, total=False):
    """Changes to the remote URL rule: members left out are unchanged, and ``domains`` replaces the
    whole list."""
    mode: Optional[Literal["allow", "deny"]]
    domains: Optional[List[str]]


#: What an author rule does to an author who reaches its strikes: ``watched`` (their uploads are
#: held for review) or ``suspended``.
AuthorRuleStatus = Literal["watched", "suspended"]

#: What an author signal does when it fires: ``strike`` (counts a strike) or ``watch`` (watches
#: the author).
AuthorSignalEffect = Literal["strike", "watch"]


class AuthorRules(CalmLensObject):
    """Preview. What happens to an author who collects strikes."""
    #: Defaults to False.
    enabled: bool
    #: The strikes, 1 to 100, within ``window_days`` that apply ``status``. Defaults to 3.
    strikes: int
    #: The days, 1 to 365, strikes are counted over. Defaults to 30.
    window_days: int
    #: Defaults to ``watched``.
    status: Union[AuthorRuleStatus, str]
    #: The days, 1 to 365, ``status`` lasts. Defaults to 7.
    duration_days: int


class AuthorRulesParams(TypedDict):
    """Preview. What happens to an author who collects strikes."""
    enabled: bool
    #: 1 to 100.
    strikes: int
    #: 1 to 365.
    window_days: int
    status: AuthorRuleStatus
    #: 1 to 365.
    duration_days: int


class AuthorRulesPatch(TypedDict, total=False):
    """Changes to the author rules: members left out are unchanged. The patched rules are checked
    whole, so every member needs a value."""
    enabled: Optional[bool]
    strikes: Optional[int]
    window_days: Optional[int]
    status: Optional[AuthorRuleStatus]
    duration_days: Optional[int]


class VelocitySignalRule(CalmLensObject):
    """An author posting faster than a person could: ``uploads`` uploads within
    ``window_minutes``."""
    #: Defaults to False.
    enabled: bool
    #: 5 to 1000. Defaults to 30.
    uploads: int
    #: 1 to 1440. Defaults to 10.
    window_minutes: int
    #: Defaults to ``watch``.
    effect: Union[AuthorSignalEffect, str]
    #: The days, 1 to 365, a watch lasts. Defaults to 1.
    duration_days: int


class RepetitionSignalRule(CalmLensObject):
    """The same content posted ``copies`` times within ``window_hours``."""
    #: Defaults to True.
    enabled: bool
    #: 2 to 100. Defaults to 5.
    copies: int
    #: 1 to 168. Defaults to 24.
    window_hours: int
    #: Whether copies by other authors count too. Defaults to False.
    across_authors: bool
    #: Defaults to ``watch``.
    effect: Union[AuthorSignalEffect, str]
    #: The days, 1 to 365, a watch lasts. Defaults to 7.
    duration_days: int


class AuthorSignalRules(CalmLensObject):
    """Preview. The signals that strike or watch authors on their own."""
    velocity: VelocitySignalRule
    repetition: RepetitionSignalRule


class VelocitySignalRuleParams(TypedDict):
    enabled: bool
    #: 5 to 1000.
    uploads: int
    #: 1 to 1440.
    window_minutes: int
    effect: AuthorSignalEffect
    #: 1 to 365.
    duration_days: int


class RepetitionSignalRuleParams(TypedDict):
    enabled: bool
    #: 2 to 100.
    copies: int
    #: 1 to 168.
    window_hours: int
    across_authors: bool
    effect: AuthorSignalEffect
    #: 1 to 365.
    duration_days: int


class AuthorSignalRulesParams(TypedDict):
    """Preview. The signals that strike or watch authors on their own."""
    velocity: VelocitySignalRuleParams
    repetition: RepetitionSignalRuleParams


class VelocitySignalRulePatch(TypedDict, total=False):
    enabled: Optional[bool]
    uploads: Optional[int]
    window_minutes: Optional[int]
    effect: Optional[AuthorSignalEffect]
    duration_days: Optional[int]


class RepetitionSignalRulePatch(TypedDict, total=False):
    enabled: Optional[bool]
    copies: Optional[int]
    window_hours: Optional[int]
    across_authors: Optional[bool]
    effect: Optional[AuthorSignalEffect]
    duration_days: Optional[int]


class AuthorSignalRulesPatch(TypedDict, total=False):
    """Changes to the author signals: members left out are unchanged at every level. The patched
    signals are checked whole, so every member needs a value."""
    velocity: Optional[VelocitySignalRulePatch]
    repetition: Optional[RepetitionSignalRulePatch]


class HumanReviewSettings(CalmLensObject):
    """Which automated decisions are sampled into the human review queue."""
    allowed_sample_percent: float
    restricted_sample_percent: float
    #: Queues decisions whose policy score lies less than this many percentage points from the
    #: policy threshold. 0 turns it off.
    uncertainty_margin_percent: float
    #: Queues decisions whose report has evidence that couldn't be assessed.
    review_missing_evidence: bool


class HumanReviewSettingsInput(TypedDict, total=False):
    """Human review settings to save. Those left out default to 0 and False."""
    allowed_sample_percent: float
    restricted_sample_percent: float
    uncertainty_margin_percent: float
    review_missing_evidence: bool


class DiscussionSignInPatch(TypedDict, total=False):
    """Changes to discussion sign-in options; ``None`` returns a setting to its default."""
    sso: Optional[bool]
    email: Optional[bool]


class DiscussionSettingsPatch(TypedDict, total=False):
    """Changes to discussion settings; ``None`` returns a setting to its default."""
    enabled: Optional[bool]
    sign_in: Optional[DiscussionSignInPatch]
    premoderation: Optional[DiscussionPremoderation]
    new_author_posts: Optional[int]
    sort: Optional[DiscussionSort]
    reactions: Optional[bool]
    reply_emails: Optional[bool]
    avatar_uploads: Optional[bool]
    attachments: Optional[bool]
    close_after_days: Optional[int]
    branding: Optional[bool]


class SiteThemePalettePatch(TypedDict, total=False):
    """Changes to a theme palette; ``None`` returns a colour to its default."""
    primary: Optional[str]
    surface: Optional[str]


class SiteThemePatch(TypedDict, total=False):
    """Changes to the project's widget theme; ``None`` returns a setting to its default."""
    color_scheme: Optional[SiteColorScheme]
    light: Optional[SiteThemePalettePatch]
    dark: Optional[SiteThemePalettePatch]
    radius: Optional[int]
    font_family: Optional[str]


class PublicProjectSettings(CalmLensObject):
    """A project's settings, with defaults filled in. Its policy and metadata fields have their own
    methods."""
    #: When True, the CDN refuses to serve assets whose moderation is still pending.
    retain_content: bool
    block_unmoderated_assets: bool
    #: When True, uploaded images keep their embedded metadata (EXIF, XMP and IPTC).
    store_sensitive_metadata: bool
    #: Prepare an adaptive stream (HLS) of every audio and video upload that keeps its
    #: content. Billed per started minute of media.
    streaming_enabled: bool
    #: Highest resolution rung new adaptive video streams encode: ``1080p``, ``1440p`` or ``2160p``.
    streaming_max_resolution: Union[StreamMaxResolution, str]
    #: Preview. Give every upload that keeps its content automatic tags and alt text once it is
    #: allowed. An upload's ``processingOptions.features.autoTagging`` overrides it.
    auto_tagging_enabled: bool
    #: Index audio speech and video frames and transcripts for AI search. Billed per indexed media
    #: unit.
    ai_media_search_enabled: bool
    #: ``None`` accepts every public domain.
    remote_url_rule: Optional[RemoteUrlRule]
    human_review: HumanReviewSettings
    #: Days a deleted asset stays in the trash before it is deleted for good (0 to 365, default
    #: 30); 0 deletes assets at once.
    trash_retention_days: int
    #: Preview. What happens to authors who collect strikes. Off by default.
    author_rules: AuthorRules
    #: Preview. The signals that strike or watch authors on their own. Repetition is on by default.
    author_signals: AuthorSignalRules
    #: Origins such as ``https://example.com``; requests from visitors are accepted only from these.
    origins: List[str]
    #: Folder that new uploads from the project's visitors go into, unless an uploader names its
    #: own; ``None`` puts them in the project's root.
    default_folder_id: Optional[str]
    #: How the project checks visitors are people before they create a discussion post or start an
    #: upload through one of its uploaders.
    human_check: Union[HumanCheckMode, str]
    #: Whether the project's native and React Native apps may call CalmLens without an ``Origin``.
    native_apps: bool
    allow_uploads_from_any_origin: bool
    discussions: DiscussionSettings
    theme: SiteTheme


class PublicProjectSettingsInput(TypedDict, total=False):
    """The complete settings to save. Settings left out return to their defaults:
    ``retainContent`` and ``blockUnmoderatedAssets`` True, the other switches False, and the rest ``None``
    or no human review."""
    retain_content: bool
    block_unmoderated_assets: bool
    store_sensitive_metadata: bool
    streaming_enabled: bool
    streaming_max_resolution: StreamMaxResolution
    auto_tagging_enabled: bool
    ai_media_search_enabled: bool
    remote_url_rule: Optional[RemoteUrlRuleParams]
    human_review: HumanReviewSettingsInput
    trash_retention_days: int
    #: Preview.
    author_rules: AuthorRulesParams
    #: Preview.
    author_signals: AuthorSignalRulesParams
    origins: List[str]
    default_folder_id: Optional[str]
    human_check: HumanCheckMode
    native_apps: bool
    allow_uploads_from_any_origin: bool
    discussions: DiscussionSettingsParams
    theme: SiteThemeParams


class HumanReviewSettingsPatch(TypedDict, total=False):
    """Changes to the human review settings; ``None`` returns a setting to its default."""
    allowed_sample_percent: Optional[float]
    restricted_sample_percent: Optional[float]
    uncertainty_margin_percent: Optional[float]
    review_missing_evidence: Optional[bool]


class PublicProjectSettingsPatch(TypedDict, total=False):
    """A JSON Merge Patch (RFC 7396) of the project's settings, as ``projects.update_settings`` takes
    it: settings left out are unchanged, ``None`` returns one to its default, objects merge member
    by member and a list replaces the whole list. The patched settings are checked whole."""
    retain_content: Optional[bool]
    block_unmoderated_assets: Optional[bool]
    store_sensitive_metadata: Optional[bool]
    streaming_enabled: Optional[bool]
    streaming_max_resolution: Optional[StreamMaxResolution]
    auto_tagging_enabled: Optional[bool]
    ai_media_search_enabled: Optional[bool]
    remote_url_rule: Optional[RemoteUrlRulePatch]
    human_review: Optional[HumanReviewSettingsPatch]
    trash_retention_days: Optional[int]
    #: Preview.
    author_rules: Optional[AuthorRulesPatch]
    #: Preview.
    author_signals: Optional[AuthorSignalRulesPatch]
    origins: Optional[List[str]]
    default_folder_id: Optional[str]
    human_check: Optional[HumanCheckMode]
    native_apps: Optional[bool]
    allow_uploads_from_any_origin: Optional[bool]
    discussions: Optional[DiscussionSettingsPatch]
    theme: Optional[SiteThemePatch]


class ProjectSettingsResource(CalmLensObject):
    """A project's settings and the revision to send back with a change."""
    project_id: str
    #: Counts changes to the project's settings and metadata fields, starting at 1.
    revision: int
    #: Built-in uploader ID for author pictures. Configure it in ``discussions``.
    avatar_uploader_id: Optional[str]
    #: Built-in uploader ID for discussion post attachments, assigned when attachments are first
    #: enabled. Configure it in ``discussions``.
    attachment_uploader_id: Optional[str]
    settings: PublicProjectSettings


UsagePeriod = Literal["month", "year"]
UsageMeterName = Union[
    Literal[
        "website_ingestion",
        "link_check",
        "text_classification_tokens",
        "image_classification",
        "asset_search",
        "asset_media_search_indexing",
        "asset_read",
        "asset_storage_mb_hours",
        "image_transformed",
        "ocr_classification",
        "person_detection",
        "face_detection",
        "stream_encoding_minutes",
        "comment_thread_load",
    ],
    str,
]


class RetrieveProjectUsageOptions(TypedDict, total=False):
    """Options for ``projects.retrieve_usage``."""
    #: Period kind: ``month`` (default) or ``year``.
    period: UsagePeriod


class ProjectUsagePeriod(CalmLensObject):
    """The billing period or year covered by a usage summary."""
    kind: Union[UsagePeriod, str]
    start: float
    end: float


class ProjectUsageDailyPoint(CalmLensObject):
    """One UTC day's usage for a meter."""
    date: str
    quantity: float


class ProjectUsageMeter(CalmLensObject):
    """Totals and daily breakdown for one usage meter."""
    meter: UsageMeterName
    quantity: float
    daily: List[ProjectUsageDailyPoint]


class ProjectUsage(CalmLensObject):
    """Project usage totals and daily counts over the requested period."""
    project_id: str
    period: ProjectUsagePeriod
    updated_at: float
    meters: List[ProjectUsageMeter]


MetadataFieldType = Literal["string", "number", "boolean", "date", "url", "select"]
MetadataFieldIcon = Literal["tag", "hash", "user", "folder", "layers", "photo", "link"]


class MetadataField(CalmLensObject):
    """A metadata field the portal shows and filters by."""
    id: str
    title: str
    type: Union[MetadataFieldType, str]
    #: The values a ``select`` field takes, in display order; ``None`` for other types.
    allowed_values: Optional[List[str]]
    icon: Union[MetadataFieldIcon, str]
    color: str
    description: Optional[str]


class _MetadataFieldDefinitionRequired(TypedDict):
    id: str
    title: str
    type: MetadataFieldType


class MetadataFieldDefinition(_MetadataFieldDefinitionRequired, total=False):
    """A metadata field to create or replace, by ``id``."""
    description: str
    #: The values a ``select`` field takes, in display order. Only ``select`` fields take it, and need it.
    allowed_values: List[str]
    icon: MetadataFieldIcon
    #: A hex colour such as ``#2563eb``.
    color: str


class MetadataFieldsResource(CalmLensObject):
    """A project's metadata fields in display order, and the revision to send back with a change."""
    project_id: str
    #: The revision the fields share with the project's settings.
    revision: int
    fields: List[MetadataField]


class ServeInit(TypedDict, total=False):
    method: Literal["GET", "HEAD"]
    headers: Mapping[str, str]


class FolderPage(ListObject[Folder]):
    items: List[Folder]
    #: Folders above the listed or requested folders, for showing their paths.
    ancestors: List[Folder]
    has_more: bool
    next_cursor: Optional[str]
