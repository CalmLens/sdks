//! Typed request options and response models.
//!
//! Rust fields are snake_case; the wire JSON is camelCase. Response models are
//! `#[non_exhaustive]` and keep fields this SDK version does not know in `extra`, and enums
//! keep values it does not know in an `Unknown` variant, so new API fields and values never
//! fail decoding. Only metadata values, event fact values and the options of transform types
//! this SDK does not know use JSON values.
use bytes::Bytes;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{collections::HashMap, fmt};

/// The HTTP response a result came from, for [`Asset::last_response`] and the other results'
/// `last_response()`: quote its `request_id` to support.
#[derive(Clone, Debug)]
#[non_exhaustive]
pub struct LastResponse {
    /// The HTTP status.
    pub status: http::StatusCode,
    /// The `X-Request-Id` header.
    pub request_id: Option<String>,
    /// The `Idempotency-Key` the request carried, such as an upload's.
    pub idempotency_key: Option<String>,
    /// The response headers.
    pub headers: http::HeaderMap,
}

/// Where a result keeps its [`LastResponse`]. It never affects equality or the JSON form.
#[derive(Clone, Default)]
pub(crate) struct ResponseSlot(Option<std::sync::Arc<LastResponse>>);
impl PartialEq for ResponseSlot {
    fn eq(&self, _: &Self) -> bool {
        true
    }
}
impl fmt::Debug for ResponseSlot {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(if self.0.is_some() { "Some(..)" } else { "None" })
    }
}
#[cfg(feature = "strict-contract")]
impl describe::Described for ResponseSlot {
    fn shape() -> describe::Shape {
        describe::Shape::Native("ResponseSlot")
    }
}

/// A result that can keep the HTTP response it came from.
#[cfg_attr(not(feature = "async"), allow(dead_code))]
pub(crate) trait Responded {
    /// Keeps `response`; results without a `last_response` ignore it.
    fn set_last_response(&mut self, _response: LastResponse) {}
}
impl Responded for () {}
impl Responded for Value {}
impl<T> Responded for Vec<T> {}

/// A field in an update: leave it unchanged, clear it, or set it.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Patch<T> {
    /// Leaves the field unchanged (omitted from the request).
    #[default]
    Missing,
    /// Clears the field (sent as `null`).
    Null,
    /// Replaces the field.
    Value(T),
}
impl<T> Patch<T> {
    /// Whether the field is left unchanged.
    pub fn is_missing(&self) -> bool {
        matches!(self, Self::Missing)
    }
}
impl<'de, T: Deserialize<'de>> Deserialize<'de> for Patch<T> {
    fn deserialize<D: serde::Deserializer<'de>>(
        deserializer: D,
    ) -> std::result::Result<Self, D::Error> {
        Ok(Option::<T>::deserialize(deserializer)?.map_or(Self::Null, Self::Value))
    }
}
impl<T> From<T> for Patch<T> {
    fn from(value: T) -> Self {
        Self::Value(value)
    }
}

/// Reads a model's `extra` map: the fields `T` does not type.
#[cfg_attr(
    not(feature = "strict-contract"),
    allow(clippy::extra_unused_type_parameters)
)]
fn extra_fields<'de, T, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> std::result::Result<HashMap<String, Value>, D::Error> {
    let extra = HashMap::<String, Value>::deserialize(deserializer)?;
    #[cfg(feature = "strict-contract")]
    for key in extra.keys() {
        let name = std::any::type_name::<T>()
            .rsplit("::")
            .next()
            .unwrap_or_default();
        strict::record(name, strict::Finding::Field(key.clone()));
    }
    Ok(extra)
}

/// Contract-test support, not part of the public API: records what decoding kept untyped, an
/// `extra` field or an `Unknown` enum value, so a fixture of a full model can check that every
/// field and value it holds has a typed home.
#[cfg(feature = "strict-contract")]
#[doc(hidden)]
pub mod strict {
    use std::cell::RefCell;

    /// What a model kept untyped.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub enum Finding {
        /// A wire field the model has no field for, kept in its `extra` map.
        Field(String),
        /// A wire value the enum has no variant for, kept as `Unknown`.
        Value(String),
    }

    thread_local! {
        static FINDINGS: RefCell<Option<Vec<(&'static str, Finding)>>> = const { RefCell::new(None) };
    }

    /// Starts recording on this thread, discarding anything recorded before.
    pub fn start() {
        FINDINGS.with(|findings| *findings.borrow_mut() = Some(Vec::new()));
    }

    /// Stops recording and returns each type with what it kept untyped since [`start`].
    pub fn finish() -> Vec<(&'static str, Finding)> {
        FINDINGS.with(|findings| findings.borrow_mut().take().unwrap_or_default())
    }

    pub(crate) fn record(model: &'static str, finding: Finding) {
        FINDINGS.with(|findings| {
            if let Some(findings) = findings.borrow_mut().as_mut() {
                findings.push((model, finding));
            }
        });
    }
}

/// Describes a struct or serde enum for the declared-type contract test; see [`describe`].
#[cfg(feature = "strict-contract")]
macro_rules! described {
    ($(#[$meta:meta])* $vis:vis struct $name:ident {
        $($(#[$fmeta:meta])* $fvis:vis $field:ident : $ty:ty),* $(,)?
    }) => {
        impl crate::models::describe::Described for $name {
            fn shape() -> crate::models::describe::Shape {
                crate::models::describe::Shape::Struct {
                    name: stringify!($name),
                    attrs: &[$(stringify!($meta)),*],
                    fields: || vec![$(crate::models::describe::Field {
                        name: stringify!($field),
                        attrs: &[$(stringify!($fmeta)),*],
                        shape: <$ty as crate::models::describe::Described>::shape,
                    }),*],
                }
            }
        }
    };
    ($(#[$meta:meta])* $vis:vis enum $name:ident {
        $($(#[$vmeta:meta])* $variant:ident $(($ty:ty))?),* $(,)?
    }) => {
        impl crate::models::describe::Described for $name {
            fn shape() -> crate::models::describe::Shape {
                crate::models::describe::Shape::Union {
                    name: stringify!($name),
                    attrs: &[$(stringify!($meta)),*],
                    variants: || vec![$(crate::models::describe::Field {
                        name: stringify!($variant),
                        attrs: &[$(stringify!($vmeta)),*],
                        shape: described!(@payload $($ty)?),
                    }),*],
                }
            }
        }
    };
    (@payload) => { <() as crate::models::describe::Described>::shape };
    (@payload $ty:ty) => { <$ty as crate::models::describe::Described>::shape };
}

#[cfg(feature = "strict-contract")]
#[doc(hidden)]
pub mod describe;

macro_rules! string_enum {
    ($(#[$meta:meta])* $name:ident { $( $(#[$vmeta:meta])* $variant:ident = $value:literal ),* $(,)? }) => {
        $(#[$meta])*
        ///
        /// Values this SDK version does not list arrive as `Unknown`. To act on such a value,
        /// compare [`as_str`](Self::as_str) in a `_` arm rather than matching `Unknown`, which
        /// stops matching once a later version lists the value. Enums compare and hash by their
        /// wire value.
        #[derive(Debug, Clone)]
        #[non_exhaustive]
        pub enum $name {
            $( $(#[$vmeta])* $variant, )*
            /// A value this SDK version does not know.
            #[deprecated(
                note = "match `as_str()` in a `_` arm: a value a later version lists stops arriving as `Unknown`"
            )]
            Unknown(crate::UnknownValue),
        }
        impl $name {
            /// The wire value.
            #[allow(deprecated)]
            pub fn as_str(&self) -> &str {
                match self {
                    $(Self::$variant => $value,)*
                    Self::Unknown(value) => value.as_str(),
                }
            }
        }
        #[allow(dead_code)]
        impl $name {
            /// Whether this is a value this SDK version lists.
            #[allow(deprecated)]
            pub(crate) fn is_known(&self) -> bool {
                !matches!(self, Self::Unknown(_))
            }
        }
        impl PartialEq for $name {
            fn eq(&self, other: &Self) -> bool {
                self.as_str() == other.as_str()
            }
        }
        impl Eq for $name {}
        impl std::hash::Hash for $name {
            fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
                self.as_str().hash(state);
            }
        }
        #[cfg(feature = "strict-contract")]
        impl $name {
            /// Contract-test support: the wire values of the known variants.
            #[doc(hidden)]
            pub const VALUES: &'static [&'static str] = &[$($value),*];
        }
        #[cfg(feature = "strict-contract")]
        impl crate::models::describe::Described for $name {
            fn shape() -> crate::models::describe::Shape {
                crate::models::describe::Shape::Enum {
                    name: stringify!($name),
                    values: Self::VALUES,
                }
            }
        }
        impl From<&str> for $name {
            #[allow(deprecated)]
            fn from(value: &str) -> Self {
                match value {
                    $($value => Self::$variant,)*
                    other => Self::Unknown(crate::UnknownValue::new(other)),
                }
            }
        }
        impl Default for $name {
            /// An empty value, for a model built with `Default`; decoding never produces it.
            #[allow(deprecated)]
            fn default() -> Self {
                Self::Unknown(crate::UnknownValue::default())
            }
        }
        impl From<String> for $name {
            fn from(value: String) -> Self {
                Self::from(value.as_str())
            }
        }
        impl PartialEq<&str> for $name {
            fn eq(&self, other: &&str) -> bool {
                self.as_str() == *other
            }
        }
        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str(self.as_str())
            }
        }
        impl Serialize for $name {
            fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
                serializer.serialize_str(self.as_str())
            }
        }
        impl<'de> Deserialize<'de> for $name {
            fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
                let value = Self::from(String::deserialize(deserializer)?.as_str());
                #[cfg(feature = "strict-contract")]
                #[allow(deprecated)]
                if let Self::Unknown(unknown) = &value {
                    strict::record(stringify!($name), strict::Finding::Value(unknown.as_str().to_owned()));
                }
                Ok(value)
            }
        }
    };
}

string_enum! {
    /// Where an asset is in the pipeline. It is settled once `Completed` or `Failed`.
    AssetClassificationStatus {
        /// Waiting for its content, e.g. a multipart upload still receiving parts, or for its
        /// turn.
        Queued = "queued",
        /// The content is being processed and classified.
        Processing = "processing",
        /// Processing finished.
        Completed = "completed",
        /// Processing failed; the asset can be retried.
        Failed = "failed",
    }
}

string_enum! {
    /// A moderation decision, which decides delivery: the decision in force
    /// ([`AssetModeration::decision`], `None` until there is one, and a reviewer's when there
    /// is one), an automated decision or a reviewer's.
    AssetModerationDecision {
        /// Delivered according to the asset's visibility.
        Allowed = "allowed",
        /// Delivered like `allowed`, but marked so your app can reduce its reach, such as
        /// keeping it out of recommendations, trending and notifications, ranking it lower or
        /// collapsing it.
        Limited = "limited",
        /// Delivered only through signed URLs or with an API key, like a private asset.
        AgeRestricted = "age-restricted",
        /// Not delivered; the content is kept.
        Blocked = "blocked",
    /// Not delivered, and the stored content is deleted.
        Purged = "purged",
    }
}

string_enum! {
    /// An asset's moderation status, used to filter search results in [`SearchAssets::decision`].
    AssetModerationStatus {
        /// Still awaiting a moderation decision.
        Pending = "pending",
        /// Delivered according to the asset's visibility.
        Allowed = "allowed",
        /// Delivered like `allowed`, but marked so your app can reduce its reach, such as
        /// keeping it out of recommendations, trending and notifications, ranking it lower or
        /// collapsing it.
        Limited = "limited",
        /// Delivered only through signed URLs or with an API key, like a private asset.
        AgeRestricted = "age-restricted",
        /// Not delivered; the content is kept.
        Blocked = "blocked",
        /// Not delivered, and the stored content is deleted.
        Purged = "purged",
    }
}

string_enum! {
    /// Whether CalmLens holds an asset's content (source, preview and extracted text).
    AssetContentStatus {
        /// Held only until processing finishes.
        Temporary = "temporary",
        /// Retained.
        Stored = "stored",
        /// Deleted; [`AssetContent::removal_reason`] says why.
        Removed = "removed",
    }
}

string_enum! {
    /// Why an asset's content was removed.
    AssetContentRemovalReason {
        /// The moderation policy purged it.
        Policy = "policy",
        /// `retainContent` was off, so it was removed after processing.
        Retention = "retention",
        /// Removed through the API or portal.
        Requested = "requested",
        /// Removed with its parent asset's content.
        ParentRemoved = "parent-removed",
        /// Disposed of after a safety hold.
        Disposed = "disposed",
    }
}

string_enum! {
    /// Why an asset's processing failed.
    AssetFailureReason {
        /// The file is larger than processing allows.
        FileTooLarge = "file-too-large",
        /// The audio or video is longer than processing allows.
        DurationLimit = "duration-limit",
        /// The video is larger than 4096 × 2160 pixels.
        ResolutionLimit = "resolution-limit",
        /// The file format is not supported.
        UnsupportedFormat = "unsupported-format",
        /// The content could not be decoded.
        UndecodableContent = "undecodable-content",
        /// The audio or video has more than one audio or video track.
        MultipleTracks = "multiple-tracks",
        /// The content does not match the asset's type.
        TypeMismatch = "type-mismatch",
        /// The upload has more text than free uploads allow, before billing is set up.
        FreeUploadTextLimit = "free-upload-text-limit",
        /// The audio or video is longer than the organisation's media limits allow.
        MediaLimit = "media-limit",
        /// Processing stopped because the organisation's usage limits paused uploads.
        UploadsPaused = "uploads-paused",
        /// A document holds more embedded images or audio and video files than can be moderated.
        TooManyItems = "too-many-items",
        /// A website refused its page with an HTTP error, or showed a bot check instead.
        WebsiteUnavailable = "website-unavailable",
        /// The bundle wasn't completed within an hour of being created, so its sub-assets were
        /// deleted.
        BundleExpired = "bundle-expired",
        /// Processing failed for another reason; retrying may succeed.
        ProcessingError = "processing-error",
    }
}

string_enum! {
    /// Where automatic tagging is for an asset that asks for it.
    AutoTaggingStatus {
        /// Waiting for the asset's decision and its turn.
        Pending = "pending",
        /// `auto_tags` and `alt_text` are written.
        Done = "done",
        /// The asset can't be tagged as it stands: blocked or purged, a part of another asset,
        /// content not kept or withheld, or a type tagging doesn't describe.
        Skipped = "skipped",
        /// Tagging failed.
        Failed = "failed",
    }
}

string_enum! {
    /// Whether the CDN serves an asset without a signed URL.
    Visibility {
        /// Served to anyone with the URL once its moderation status is `allowed`.
        Public = "public",
        /// Served only through signed URLs or with an API key.
        Private = "private",
    }
}

string_enum! {
    /// The kind of content an asset holds, detected from its MIME type.
    AssetType {
        /// An image.
        Image = "image",
        /// A video.
        Video = "video",
        /// An audio file.
        Audio = "audio",
        /// A plain-text document.
        PlaintextDocument = "plaintext-document",
        /// A document with text and embedded media, such as a PDF.
        MultimediaDocument = "multimedia-document",
        /// A captured website.
        Website = "website",
        /// Any other file.
        File = "file",
        /// A bundle: several sub-assets, uploaded as its children, moderated together for one
        /// decision.
        Bundle = "bundle",
    }
}

string_enum! {
    /// The kind of asset an upload creates without content of its own
    /// ([`SubmitAsset::asset_type`]).
    SubmitAssetType {
        /// An open bundle: upload its sub-assets with `parent_id` set to its ID, then complete it.
        Bundle = "bundle",
    }
}

string_enum! {
    /// Whether a bundle takes sub-assets ([`AssetBundle::status`]).
    BundleStatus {
        /// Takes sub-assets until it is completed or expires.
        Open = "open",
        /// Completed: it takes no more sub-assets, and its sub-assets are moderated together.
        Completed = "completed",
        /// It wasn't completed in time; it failed with `bundle-expired` and its sub-assets were
        /// deleted.
        Expired = "expired",
    }
}

string_enum! {
    /// What happens to content that crosses a moderation threshold.
    FlaggedContentAction {
        /// Take no action.
        Allow = "allow",
        /// Deliver normally, but mark the asset `limited` so your app can reduce its reach.
        Limit = "limit",
        /// Deliver only through signed URLs or with an API key, so your backend can limit it to
        /// adults.
        AgeRestrict = "age-restrict",
        /// Block delivery while keeping the content.
        Block = "block",
        /// Delete the content.
        Purge = "purge",
    }
}

string_enum! {
    /// Why an asset is under a safety hold.
    SafetyHoldReason {
        /// The content is suspected to be illegal.
        SuspectedIllegalContent = "suspected-illegal-content",
    }
}

string_enum! {
    /// Where extracted text is stored.
    ExtractedTextType {
        /// Inline, in [`ExtractedText::content`].
        String = "string",
        /// In a separate document, identified by [`ExtractedText::id`].
        Document = "document",
    }
}

string_enum! {
    /// Whether a moderation category or qualifier was assessed.
    EvaluationStatus {
        /// Fully assessed.
        Evaluated = "evaluated",
        /// Assessed from part of the content, e.g. some video frames.
        Partial = "partial",
        /// Not assessed; `reason` says why.
        NotEvaluated = "not-evaluated",
    }
}

string_enum! {
    /// Why a moderation category or qualifier was not assessed.
    NotEvaluatedReason {
        /// This kind of content cannot be assessed for it.
        NotSupported = "not-supported",
        /// Assessment was attempted but produced no usable result.
        Unavailable = "unavailable",
    }
}

string_enum! {
    /// How likely a category, qualifier or label applies.
    Likelihood {
        /// Very unlikely.
        VeryUnlikely = "very-unlikely",
        /// Unlikely.
        Unlikely = "unlikely",
        /// Possible.
        Possible = "possible",
        /// Likely.
        Likely = "likely",
        /// Very likely.
        VeryLikely = "very-likely",
    }
}

string_enum! {
    /// A moderation policy category, the key of [`AssetAutomatedModeration::categories`].
    ClassificationCategory {
        /// Private personal information (Preview).
        PersonalInformation = "personal-information",
        /// Profanity.
        Profanity = "profanity",
        /// Sexual content.
        Sexual = "sexual",
        /// Violence.
        Violence = "violence",
        /// Self-harm.
        SelfHarm = "self-harm",
        /// Harassment and bullying.
        Harassment = "harassment",
        /// Hate and identity abuse.
        Hate = "hate",
        /// Criminal and dangerous activity.
        CriminalActivity = "criminal-activity",
        /// Spam: unsolicited promotion, repetitive posting and pushes off the platform.
        Spam = "spam",
        /// AI Safety: instructions, hidden or visible, that try to take control of an AI.
        AiSafety = "ai-safety",
    }
}

// The moderation qualifiers, generated from the shared registry.
include!("qualifiers.rs");

string_enum! {
    /// What a media segment's scores come from.
    MediaSegmentSource {
        /// A sampled video frame.
        Frame = "frame",
        /// Transcribed speech.
        Speech = "speech",
        /// Text read from a frame.
        FrameText = "frame-text",
        /// A video clip.
        Clip = "clip",
    }
}

string_enum! {
    /// An event type.
    EventType {
        /// `asset.uploaded`.
        AssetUploaded = "asset.uploaded",
        /// `asset.classified`.
        AssetClassified = "asset.classified",
        /// `asset.region-restricted`.
        AssetRegionRestricted = "asset.region-restricted",
        /// `asset.allowed`.
        AssetAllowed = "asset.allowed",
        /// `asset.limited`.
        AssetLimited = "asset.limited",
        /// `asset.age-restricted`.
        AssetAgeRestricted = "asset.age-restricted",
        /// `asset.blocked`.
        AssetBlocked = "asset.blocked",
        /// `asset.purged`.
        AssetPurged = "asset.purged",
        /// `asset.requirement-not-met`.
        AssetRequirementNotMet = "asset.requirement-not-met",
        /// `asset.failed`.
        AssetFailed = "asset.failed",
        /// `asset.progress-updated`.
        AssetProgressUpdated = "asset.progress-updated",
        /// `asset.media-ready`.
        AssetMediaReady = "asset.media-ready",
        /// `asset.tagged`.
        AssetTagged = "asset.tagged",
        /// `asset.trashed`.
        AssetTrashed = "asset.trashed",
        /// `asset.restored`.
        AssetRestored = "asset.restored",
        /// `asset.replaced`.
        AssetReplaced = "asset.replaced",
        /// `asset.deleted`.
        AssetDeleted = "asset.deleted",
        /// `asset.content-removed`.
        AssetContentRemoved = "asset.content-removed",
        /// `asset.retried`.
        AssetRetried = "asset.retried",
        /// `asset.review-requested`.
        AssetReviewRequested = "asset.review-requested",
        /// Your app reported the asset for human review.
        AssetReported = "asset.reported",
        /// A queued review completed, including confirmations.
        AssetReviewCompleted = "asset.review-completed",
        /// `asset.hash-matched`.
        AssetHashMatched = "asset.hash-matched",
        /// `usage.free-uploads-exhausted`.
        UsageFreeUploadsExhausted = "usage.free-uploads-exhausted",
        /// `usage.uploads-paused`.
        UsageUploadsPaused = "usage.uploads-paused",
        /// `uploader.daily-limit-reached`.
        UploaderDailyLimitReached = "uploader.daily-limit-reached",
        /// `author.status-changed`.
        AuthorStatusChanged = "author.status-changed",
        /// `author.signal-detected`.
        AuthorSignalDetected = "author.signal-detected",
        /// `author.profile-changed`: a reader's name or picture changed.
        AuthorProfileChanged = "author.profile-changed",
        /// `author.deleted`.
        AuthorDeleted = "author.deleted",
        /// `post.created`: a reader posted a post or reply in Discussions.
        PostCreated = "post.created",
        /// `post.published`: a post held for review was published.
        PostPublished = "post.published",
        /// `post.deleted`: a reader deleted their own post.
        PostDeleted = "post.deleted",
        /// `post.removed`.
        PostRemoved = "post.removed",
        /// `post.restored`.
        PostRestored = "post.restored",
        /// `post.featured`.
        PostFeatured = "post.featured",
        /// `post.unfeatured`.
        PostUnfeatured = "post.unfeatured",
        /// `thread.closed`.
        ThreadClosed = "thread.closed",
        /// `thread.reopened`.
        ThreadReopened = "thread.reopened",
        /// `discussion.import-completed`: a batch of imported posts finished.
        DiscussionImportCompleted = "discussion.import-completed",
        /// `project.member-joined`.
        ProjectMemberJoined = "project.member-joined",
        /// `project.member-removed`.
        ProjectMemberRemoved = "project.member-removed",
        /// `project.member-left`.
        ProjectMemberLeft = "project.member-left",
        /// `project.member-role-changed`.
        ProjectMemberRoleChanged = "project.member-role-changed",
        /// `project.invitation-sent`.
        ProjectInvitationSent = "project.invitation-sent",
        /// `project.transferred`.
        ProjectTransferred = "project.transferred",
        /// `api-key.created`.
        ApiKeyCreated = "api-key.created",
        /// `api-key.revoked`.
        ApiKeyRevoked = "api-key.revoked",
        /// `api-key.deleted`.
        ApiKeyDeleted = "api-key.deleted",
        /// `connector.disabled`.
        ConnectorDisabled = "connector.disabled",
        /// `connection.connected`: CalmLens's bot was added to a server or channel.
        ConnectionConnected = "connection.connected",
        /// `connection.disconnected`: CalmLens's bot stopped moderating a server or channel.
        ConnectionDisconnected = "connection.disconnected",
        /// `connection.action-taken`: CalmLens's bot removed a message, and maybe timed out its author.
        ConnectionActionTaken = "connection.action-taken",
    }
}

string_enum! {
    /// An event's severity.
    EventSeverity {
        /// Informational.
        Low = "low",
        /// Needs attention.
        High = "high",
    }
}

string_enum! {
    /// The asset type a lens applies to.
    LensType {
        /// Images.
        Image = "image",
        /// Videos.
        Video = "video",
        /// Audio.
        Audio = "audio",
        /// Documents.
        Document = "document",
        /// Websites.
        Website = "website",
    }
}

string_enum! {
    /// How asset search matches the query.
    SearchMode {
        /// Keyword and semantic matching combined (the default).
        Hybrid = "hybrid",
        /// Keyword matching only.
        Keyword = "keyword",
        /// Semantic matching only.
        Semantic = "semantic",
    }
}

string_enum! {
    /// Whether semantic search is available for the project.
    SemanticStatus {
        /// Semantic search is turned off.
        Disabled = "disabled",
        /// The semantic index is ready.
        Ready = "ready",
        /// The semantic index is still being built.
        Indexing = "indexing",
        /// Semantic search could not run this time.
        Unavailable = "unavailable",
    }
}

string_enum! {
    /// How [`crate::AssetsClient::find_similar`] compares assets.
    SimilarAssetsMode {
        /// Images, video, audio and text uploads that look, sound or read alike, from the
        /// natural-language search index (the default).
        Similar = "similar",
        /// Images that are the same picture, resized, recompressed or lightly edited, by their
        /// perceptual hash.
        Duplicates = "duplicates",
    }
}

string_enum! {
    /// Whether [`crate::AssetsClient::find_similar`] could compare the asset.
    SimilarAssetsStatus {
        /// The comparison ran.
        Ready = "ready",
        /// The asset isn't in the search index yet.
        Indexing = "indexing",
        /// The asset can't be compared this way.
        NotSupported = "not-supported",
        /// The search index is not available.
        Unavailable = "unavailable",
    }
}

string_enum! {
    /// A field a search result matched on.
    SearchMatchField {
        /// The name.
        Name = "name",
        /// The asset ID.
        Id = "id",
        /// Your ID for the asset.
        ExternalId = "externalId",
        /// The tags.
        Tags = "tags",
        /// The tags automatic tagging gave the asset.
        AutoTags = "autoTags",
        /// The asset's alt text.
        AltText = "altText",
        /// The asset type.
        Type = "type",
        /// The content format.
        ContentFormat = "content.format",
        /// The content's file extension.
        ContentExtension = "content.extension",
        /// The asset's retained text: a text asset's own words, or text read from an image,
        /// document, website or recording, while its content is stored.
        ContentExtractedText = "content.extractedText",
        /// The moderation status.
        ModerationStatus = "classification.moderation.decision",
        /// The visual content.
        Visual = "visual",
        /// The audio transcript.
        Transcript = "transcript",
    }
}

string_enum! {
    /// A CDN resource beneath an asset URL. `Rendered` and `Preview` take a lens or transform
    /// (the CDN refuses them on rendered audio with `transform/invalid`).
    CdnResource {
        /// The asset's original file, exactly as uploaded. Beneath a signed asset URL only one
        /// signed for it.
        Original = "original",
        /// The asset's displayable file: an image in the best format the client accepts, a PDF,
        /// or browser-safe video or audio, as `content.rendered` describes.
        Rendered = "rendered",
        /// A still image that stands for the asset, as `content.preview` describes: the image
        /// itself, a document's first page or slide, a website's first screen, a video's poster
        /// frame or an audio waveform.
        Preview = "preview",
        /// The adaptive stream of audio or video, its HLS master playlist (served at
        /// `hls/index.m3u8`, with its playlists and segments beneath `hls/`), once `content.hls`
        /// is set.
        Hls = "hls",
        /// The adaptive MPEG-DASH stream of audio or video, its manifest (served at
        /// `dash/manifest.mpd`, with its segments beneath `dash/`), once `content.hls` is set.
        Dash = "dash",
        /// WebVTT captions of the speech in audio or video, served at `captions.vtt`, once
        /// `content.captions` is set.
        Captions = "captions",
        /// An HTML page that shows the asset, for an iframe: a player for audio and
        /// video, or the viewer for its type.
        Embed = "embed",
        /// A small blurred PNG made from the preview: a public asset's whatever its decision, a
        /// private asset's with a signed URL or download permission. It needs no age confirmation,
        /// and answers `asset/not-available` until the preview is made, shortly after upload.
        Placeholder = "placeholder",
        /// The asset's display info as JSON ([`AssetInfo`]), read with
        /// [`CdnClient::get_asset_info`](crate::CdnClient::get_asset_info).
        Info = "info",
    }
}

/// Processing options for an asset.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ProcessingOptions {
    /// Keep the stored content after classification.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub retain_content: Option<bool>,
    /// Overrides the project's `storeSensitiveMetadata` setting for this upload. When false,
    /// embedded image metadata (EXIF, XMP and IPTC) is removed from the file before it is stored,
    /// and `metadata` leaves out the creator and location. When true, the image is stored as
    /// uploaded.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub store_sensitive_metadata: Option<bool>,
    /// Counts this upload towards the project's repeated content signal, which watches or gives
    /// a strike to an author who sends the same or near-identical content again and again. Off
    /// unless true; needs an author ID.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detect_repeats: Option<bool>,
    /// Optional analyses to run, keyed by feature. Link detection runs unless turned off; every
    /// other feature is off unless enabled.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub features: Option<ProcessingFeatures>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<ProcessingOptions, _>")]
    pub extra: HashMap<String, Value>,
}
impl ProcessingOptions {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Keep the stored content after classification.
    pub fn retain_content(mut self, value: bool) -> Self {
        self.retain_content = Some(value);
        self
    }
    /// Overrides the project's `storeSensitiveMetadata` setting for this upload. When false,
    /// embedded image metadata (EXIF, XMP and IPTC) is removed from the file before it is stored,
    /// and `metadata` leaves out the creator and location. When true, the image is stored as
    /// uploaded.
    pub fn store_sensitive_metadata(mut self, value: bool) -> Self {
        self.store_sensitive_metadata = Some(value);
        self
    }
    /// Counts this upload towards the project's repeated content signal, which watches or gives
    /// a strike to an author who sends the same or near-identical content again and again. Off
    /// unless true; needs an author ID.
    pub fn detect_repeats(mut self, value: bool) -> Self {
        self.detect_repeats = Some(value);
        self
    }
    /// Optional analyses to run, keyed by feature. Link detection runs unless turned off; every
    /// other feature is off unless enabled.
    pub fn features(mut self, value: impl Into<ProcessingFeatures>) -> Self {
        self.features = Some(value.into());
        self
    }
}

/// Optional analyses to run on an asset, keyed by feature. The API rejects unknown features.
/// Results of person and face detection are in [`AssetClassification::face_detection`].
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ProcessingFeatures {
    /// Extract image text onto the image asset and add a text moderation pass to its report.
    /// Applies to images, including those extracted from documents and websites.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ocr: Option<FeatureOptions>,
    /// Preview. Locate people in images, including people whose faces are not visible. Results
    /// are informational and never change the moderation decision.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub person_detection: Option<FeatureOptions>,
    /// Preview. Locate faces in images and optionally estimate an age range for each. Faces are
    /// not identified. Results are informational and never change the moderation decision.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub face_detection: Option<FaceDetectionOptions>,
    /// Find QR codes and web links in images, and moderate QR code text with the image. Runs
    /// unless `enabled` is false. With OCR on, links in the extracted text are listed too.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link_detection: Option<FeatureOptions>,
    /// Preview. Read provenance metadata, such as C2PA, that marks an image as AI-generated or
    /// AI-edited. Results are informational and never change the moderation decision.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ai_generated_detection: Option<FeatureOptions>,
    /// Prepare an adaptive stream (HLS and MPEG-DASH) of audio or video once it is decided
    /// and made browser-safe, served at [`CdnResource::Hls`] and [`CdnResource::Dash`] and played by
    /// [`CdnResource::Embed`]. Needs `retain_content`, and is billed per started minute of media.
    /// Left out, the project's streaming setting decides; `enabled: false` turns it off for an upload
    /// in a project that streams by default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub streaming: Option<StreamingOptions>,
    /// Preview. Once the asset is allowed, limited or age-restricted, describe it with up to 10
    /// [`Asset::auto_tags`] and a short [`Asset::alt_text`] caption. Needs `retain_content`, and
    /// never changes the moderation decision. Left out, the project's automatic tagging setting
    /// decides; `enabled: false` turns it off for an upload in a project that tags by default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_tagging: Option<FeatureOptions>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<ProcessingFeatures, _>")]
    pub extra: HashMap<String, Value>,
}
impl ProcessingFeatures {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Extract image text onto the image asset and add a text moderation pass to its report.
    /// Applies to images, including those extracted from documents and websites.
    pub fn ocr(mut self, value: impl Into<FeatureOptions>) -> Self {
        self.ocr = Some(value.into());
        self
    }
    /// Preview. Locate people in images, including people whose faces are not visible. Results
    /// are informational and never change the moderation decision.
    pub fn person_detection(mut self, value: impl Into<FeatureOptions>) -> Self {
        self.person_detection = Some(value.into());
        self
    }
    /// Preview. Locate faces in images and optionally estimate an age range for each. Faces are
    /// not identified. Results are informational and never change the moderation decision.
    pub fn face_detection(mut self, value: impl Into<FaceDetectionOptions>) -> Self {
        self.face_detection = Some(value.into());
        self
    }
    /// Find QR codes and web links in images, and moderate QR code text with the image. Runs
    /// unless `enabled` is false. With OCR on, links in the extracted text are listed too.
    pub fn link_detection(mut self, value: impl Into<FeatureOptions>) -> Self {
        self.link_detection = Some(value.into());
        self
    }
    /// Preview. Read provenance metadata, such as C2PA, that marks an image as AI-generated or
    /// AI-edited. Results are informational and never change the moderation decision.
    pub fn ai_generated_detection(mut self, value: impl Into<FeatureOptions>) -> Self {
        self.ai_generated_detection = Some(value.into());
        self
    }
    /// Prepare an adaptive stream (HLS and MPEG-DASH) of audio or video once it is decided
    /// and made browser-safe, served at [`CdnResource::Hls`] and [`CdnResource::Dash`] and played by
    /// [`CdnResource::Embed`]. Needs `retain_content`, and is billed per started minute of media.
    /// Left out, the project's streaming setting decides; `enabled: false` turns it off for an upload
    /// in a project that streams by default.
    pub fn streaming(mut self, value: impl Into<StreamingOptions>) -> Self {
        self.streaming = Some(value.into());
        self
    }
    /// Preview. Once the asset is allowed, limited or age-restricted, describe it with up to 10
    /// [`Asset::auto_tags`] and a short [`Asset::alt_text`] caption. Needs `retain_content`, and
    /// never changes the moderation decision. Left out, the project's automatic tagging setting
    /// decides; `enabled: false` turns it off for an upload in a project that tags by default.
    pub fn auto_tagging(mut self, value: impl Into<FeatureOptions>) -> Self {
        self.auto_tagging = Some(value.into());
        self
    }
}

/// Changes to a [`ProcessingOptions`] in [`UpdateUploader`];
/// [`Patch::Missing`] members are omitted and [`Patch::Null`] sends `null`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ProcessingOptionsPatch {
    /// Keep the stored content after classification; [`Patch::Null`] clears it.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub retain_content: Patch<bool>,
    /// Overrides the project's `storeSensitiveMetadata` setting for this upload; [`Patch::Null`]
    /// clears it.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub store_sensitive_metadata: Patch<bool>,
    /// Counts this upload towards the project's repeated content signal, which watches or gives
    /// a strike to an author who sends the same or near-identical content again and again. Off
    /// unless true; needs an author ID.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub detect_repeats: Patch<bool>,
    /// Optional analyses to run, keyed by feature; [`Patch::Null`] clears them.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub features: Patch<ProcessingFeaturesPatch>,
}
impl ProcessingOptionsPatch {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Keep the stored content after classification.
    pub fn retain_content(mut self, value: bool) -> Self {
        self.retain_content = Patch::Value(value);
        self
    }
    /// Clears `retain_content` (sends `null`).
    pub fn clear_retain_content(mut self) -> Self {
        self.retain_content = Patch::Null;
        self
    }
    /// Overrides the project's `storeSensitiveMetadata` setting for this upload.
    pub fn store_sensitive_metadata(mut self, value: bool) -> Self {
        self.store_sensitive_metadata = Patch::Value(value);
        self
    }
    /// Clears `store_sensitive_metadata` (sends `null`).
    pub fn clear_store_sensitive_metadata(mut self) -> Self {
        self.store_sensitive_metadata = Patch::Null;
        self
    }
    /// Counts this upload towards the project's repeated content signal, which watches or gives
    /// a strike to an author who sends the same or near-identical content again and again. Off
    /// unless true; needs an author ID.
    pub fn detect_repeats(mut self, value: bool) -> Self {
        self.detect_repeats = Patch::Value(value);
        self
    }
    /// Clears `detect_repeats` (sends `null`).
    pub fn clear_detect_repeats(mut self) -> Self {
        self.detect_repeats = Patch::Null;
        self
    }
    /// Optional analyses to run, keyed by feature.
    pub fn features(mut self, value: impl Into<ProcessingFeaturesPatch>) -> Self {
        self.features = Patch::Value(value.into());
        self
    }
    /// Clears `features` (sends `null`).
    pub fn clear_features(mut self) -> Self {
        self.features = Patch::Null;
        self
    }
}
impl From<ProcessingOptions> for ProcessingOptionsPatch {
    fn from(options: ProcessingOptions) -> Self {
        Self {
            retain_content: options.retain_content.map_or(Patch::Missing, Patch::Value),
            store_sensitive_metadata: options
                .store_sensitive_metadata
                .map_or(Patch::Missing, Patch::Value),
            detect_repeats: options.detect_repeats.map_or(Patch::Missing, Patch::Value),
            features: options
                .features
                .map_or(Patch::Missing, |features| Patch::Value(features.into())),
        }
    }
}

/// Changes to [`ProcessingFeatures`] in [`ProcessingOptionsPatch`]; [`Patch::Missing`] members are
/// omitted and [`Patch::Null`] sends `null`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ProcessingFeaturesPatch {
    /// Extract image text onto the image asset and add a text moderation pass to its report.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub ocr: Patch<FeatureOptions>,
    /// Preview. Locate people in images, including people whose faces are not visible.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub person_detection: Patch<FeatureOptions>,
    /// Preview. Locate faces in images and optionally estimate an age range for each.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub face_detection: Patch<FaceDetectionOptions>,
    /// Find QR codes and web links in images, and moderate QR code text with the image.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub link_detection: Patch<FeatureOptions>,
    /// Prepare an adaptive stream (HLS and MPEG-DASH) of audio or video once it is decided.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub streaming: Patch<StreamingOptions>,
    /// Preview. Describe the asset with automatic tags and alt text once allowed.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub auto_tagging: Patch<FeatureOptions>,
}
impl ProcessingFeaturesPatch {
    /// Features with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Extract image text onto the image asset and add a text moderation pass to its report.
    pub fn ocr(mut self, value: impl Into<FeatureOptions>) -> Self {
        self.ocr = Patch::Value(value.into());
        self
    }
    /// Clears `ocr` (sends `null`).
    pub fn clear_ocr(mut self) -> Self {
        self.ocr = Patch::Null;
        self
    }
    /// Preview. Locate people in images.
    pub fn person_detection(mut self, value: impl Into<FeatureOptions>) -> Self {
        self.person_detection = Patch::Value(value.into());
        self
    }
    /// Clears `person_detection` (sends `null`).
    pub fn clear_person_detection(mut self) -> Self {
        self.person_detection = Patch::Null;
        self
    }
    /// Preview. Locate faces in images.
    pub fn face_detection(mut self, value: impl Into<FaceDetectionOptions>) -> Self {
        self.face_detection = Patch::Value(value.into());
        self
    }
    /// Clears `face_detection` (sends `null`).
    pub fn clear_face_detection(mut self) -> Self {
        self.face_detection = Patch::Null;
        self
    }
    /// Find QR codes and web links in images.
    pub fn link_detection(mut self, value: impl Into<FeatureOptions>) -> Self {
        self.link_detection = Patch::Value(value.into());
        self
    }
    /// Clears `link_detection` (sends `null`).
    pub fn clear_link_detection(mut self) -> Self {
        self.link_detection = Patch::Null;
        self
    }
    /// Prepare an adaptive stream (HLS and MPEG-DASH) of audio or video.
    pub fn streaming(mut self, value: impl Into<StreamingOptions>) -> Self {
        self.streaming = Patch::Value(value.into());
        self
    }
    /// Clears `streaming` (sends `null`).
    pub fn clear_streaming(mut self) -> Self {
        self.streaming = Patch::Null;
        self
    }
    /// Preview. Describe the asset with automatic tags and alt text.
    pub fn auto_tagging(mut self, value: impl Into<FeatureOptions>) -> Self {
        self.auto_tagging = Patch::Value(value.into());
        self
    }
    /// Clears `auto_tagging` (sends `null`).
    pub fn clear_auto_tagging(mut self) -> Self {
        self.auto_tagging = Patch::Null;
        self
    }
}
impl From<ProcessingFeatures> for ProcessingFeaturesPatch {
    fn from(features: ProcessingFeatures) -> Self {
        Self {
            ocr: features.ocr.map_or(Patch::Missing, Patch::Value),
            person_detection: features
                .person_detection
                .map_or(Patch::Missing, Patch::Value),
            face_detection: features.face_detection.map_or(Patch::Missing, Patch::Value),
            link_detection: features.link_detection.map_or(Patch::Missing, Patch::Value),
            streaming: features.streaming.map_or(Patch::Missing, Patch::Value),
            auto_tagging: features.auto_tagging.map_or(Patch::Missing, Patch::Value),
        }
    }
}

/// Options for a feature that only needs turning on.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct FeatureOptions {
    /// Whether to run the feature.
    pub enabled: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<FeatureOptions, _>")]
    pub extra: HashMap<String, Value>,
}
impl FeatureOptions {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            enabled: Default::default(),
            extra: Default::default(),
        }
    }
}
impl FeatureOptions {
    /// Options with `enabled`; set the rest with the methods below.
    pub fn new(enabled: bool) -> Self {
        Self {
            enabled,
            extra: HashMap::new(),
        }
    }
}
impl FeatureOptions {
    /// Options that turn the feature on.
    pub fn enabled() -> Self {
        Self {
            enabled: true,
            ..Self::blank()
        }
    }
}

/// Face detection options.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct FaceDetectionOptions {
    /// Whether to run face detection.
    pub enabled: bool,
    /// Also estimate an age range for each face. Defaults to `false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub age_estimation: Option<bool>,
    /// A rule the image's faces must meet, for uploads and uploader settings;
    /// `assets().classify_features` doesn't accept it. An image that doesn't meet it keeps its
    /// moderation decision but isn't delivered.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub require: Option<FaceRequirement>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<FaceDetectionOptions, _>")]
    pub extra: HashMap<String, Value>,
}
impl FaceDetectionOptions {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            enabled: Default::default(),
            age_estimation: Default::default(),
            require: Default::default(),
            extra: Default::default(),
        }
    }
}
impl FaceDetectionOptions {
    /// Options with `enabled`; set the rest with the methods below.
    pub fn new(enabled: bool) -> Self {
        Self {
            enabled,
            age_estimation: Default::default(),
            require: Default::default(),
            extra: HashMap::new(),
        }
    }
    /// Also estimate an age range for each face. Defaults to `false`.
    pub fn age_estimation(mut self, value: bool) -> Self {
        self.age_estimation = Some(value);
        self
    }
    /// A rule the image's faces must meet.
    pub fn require(mut self, value: FaceRequirement) -> Self {
        self.require = Some(value);
        self
    }
}
impl FaceDetectionOptions {
    /// Options that turn face detection on, without age estimation.
    pub fn enabled() -> Self {
        Self {
            enabled: true,
            ..Self::blank()
        }
    }
}

/// How many faces an image must have. Set `min`, `max` or both.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct FaceRequirement {
    /// The fewest faces allowed, from 0 to 100.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<u32>,
    /// The most faces allowed, from 0 to 100.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<u32>,
    /// What to do when face detection can't run. Defaults to `refuse`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub if_not_evaluated: Option<FaceNotEvaluatedAction>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<FaceRequirement, _>")]
    pub extra: HashMap<String, Value>,
}

impl FaceRequirement {
    /// A rule with nothing set; set `min`, `max` or both.
    pub fn new() -> Self {
        Self::default()
    }
    /// The fewest faces allowed.
    pub fn min(mut self, value: u32) -> Self {
        self.min = Some(value);
        self
    }
    /// The most faces allowed.
    pub fn max(mut self, value: u32) -> Self {
        self.max = Some(value);
        self
    }
    /// What to do when face detection can't run.
    pub fn if_not_evaluated(mut self, value: FaceNotEvaluatedAction) -> Self {
        self.if_not_evaluated = Some(value);
        self
    }
}

string_enum! {
    /// What a face rule does when face detection can't run.
    FaceNotEvaluatedAction {
        /// The rule isn't met.
        Refuse = "refuse",
        /// The rule is met.
        Accept = "accept",
    }
}

string_enum! {
    /// Whether an image met its upload's face rule.
    FaceRequirementStatus {
        /// The rule is met.
        Met = "met",
        /// The rule isn't met.
        NotMet = "not-met",
    }
}

string_enum! {
    /// Why an image didn't meet its upload's face rule.
    FaceRequirementUnmetReason {
        /// Fewer faces than `min`.
        TooFew = "too-few",
        /// More faces than `max`.
        TooMany = "too-many",
        /// Face detection didn't run.
        NotEvaluated = "not-evaluated",
    }
}

string_enum! {
    /// Maximum resolution rung for adaptive video streams.
    StreamMaxResolution {
        /// Caps adaptive video streams at 1080p.
        R1080p = "1080p",
        /// Caps adaptive video streams at 1440p.
        R1440p = "1440p",
        /// Caps adaptive video streams at 2160p.
        R2160p = "2160p",
    }
}

/// Adaptive video streaming options.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct StreamingOptions {
    /// Whether to prepare an adaptive stream.
    pub enabled: bool,
    /// Maximum resolution rung (`1080p`, `1440p`, or `2160p`). Left out, the project's
    /// `streaming_max_resolution` setting decides (default `2160p`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_resolution: Option<StreamMaxResolution>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<StreamingOptions, _>")]
    pub extra: HashMap<String, Value>,
}
impl StreamingOptions {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            enabled: Default::default(),
            max_resolution: Default::default(),
            extra: Default::default(),
        }
    }
}
impl StreamingOptions {
    /// Options with `enabled`; set the rest with the methods below.
    pub fn new(enabled: bool) -> Self {
        Self {
            enabled,
            max_resolution: Default::default(),
            extra: HashMap::new(),
        }
    }
    /// Maximum resolution rung (`1080p`, `1440p`, or `2160p`).
    pub fn max_resolution(mut self, value: impl Into<StreamMaxResolution>) -> Self {
        self.max_resolution = Some(value.into());
        self
    }
}
impl StreamingOptions {
    /// Options that turn streaming on with the project's default maximum resolution.
    pub fn enabled() -> Self {
        Self {
            enabled: true,
            ..Self::blank()
        }
    }
}
impl From<FeatureOptions> for StreamingOptions {
    fn from(options: FeatureOptions) -> Self {
        Self {
            enabled: options.enabled,
            max_resolution: None,
            extra: options.extra,
        }
    }
}

/// The bytes of an upload or multipart part.
///
/// `Text` and `Bytes` are sent as they are and can be retried. `Reader`, `Stream` and
/// `UnsizedStream` are read once while the request is sent, so the whole file never needs to be
/// in memory; the SDK does not retry them. `Reader` and `Stream` need the exact `size`.
///
/// `Bytes`, `Base64` and `File` can be read again, so [`AssetsClient::create`] and
/// [`AssetsClient::classify`] upload them in parts when they are larger than the client's
/// [`part_size_bytes`](crate::ServerClientBuilder::part_size_bytes).
///
/// [`AssetsClient::create`]: crate::AssetsClient::create
/// [`AssetsClient::classify`]: crate::AssetsClient::classify
#[non_exhaustive]
pub enum Payload {
    /// UTF-8 text.
    Text(String),
    /// Bytes. Cloning [`Bytes`] does not copy them.
    Bytes(Bytes),
    /// Base64 bytes, optionally as a `data:` URL. Split multipart files before encoding parts.
    Base64(String),
    /// A blocking reader with its exact length, read on Tokio's blocking thread pool.
    #[cfg(feature = "async")]
    Reader {
        /// The source, e.g. a [`std::fs::File`].
        reader: Box<dyn std::io::Read + Send + 'static>,
        /// The exact number of bytes the reader yields.
        size: u64,
    },
    /// A file on disk with its length, read while it is uploaded. Content larger than one
    /// part is read again part by part, so each part can be retried. Create it with
    /// [`Content::file`].
    #[cfg(feature = "async")]
    File {
        /// The file's path.
        path: std::path::PathBuf,
        /// The file's length in bytes.
        size: u64,
    },
    /// An async byte stream with its exact length.
    #[cfg(feature = "async")]
    Stream {
        /// The chunks.
        stream: crate::ByteStream,
        /// The exact total number of bytes.
        size: u64,
    },
    /// An async byte stream whose length is not known in advance. It is sent with chunked
    /// transfer encoding and no `sizeInBytes`, unless the content declares `size_in_bytes`.
    #[cfg(feature = "async")]
    UnsizedStream(crate::ByteStream),
}
impl Default for Payload {
    fn default() -> Self {
        Self::Bytes(Bytes::new())
    }
}
impl fmt::Debug for Payload {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Text(text) => f.debug_struct("Text").field("len", &text.len()).finish(),
            Self::Bytes(bytes) => f.debug_struct("Bytes").field("len", &bytes.len()).finish(),
            Self::Base64(text) => f.debug_struct("Base64").field("len", &text.len()).finish(),
            #[cfg(feature = "async")]
            Self::Reader { size, .. } => f.debug_struct("Reader").field("size", size).finish(),
            #[cfg(feature = "async")]
            Self::File { path, size } => f
                .debug_struct("File")
                .field("path", path)
                .field("size", size)
                .finish(),
            #[cfg(feature = "async")]
            Self::Stream { size, .. } => f.debug_struct("Stream").field("size", size).finish(),
            #[cfg(feature = "async")]
            Self::UnsizedStream(_) => f.debug_struct("UnsizedStream").finish_non_exhaustive(),
        }
    }
}

/// Upload content (`content`) or a multipart part (`part`): a concrete MIME type and the bytes.
#[derive(Debug, Default)]
pub struct Content {
    /// The file's MIME type, such as `image/png` (`type` on the wire). Text content
    /// ([`Payload::Text`], not a part) left empty is `text/plain`, and a multipart part sent
    /// with [`AssetsClient::upload_part`](crate::AssetsClient::upload_part) may leave it empty.
    pub mime_type: String,
    /// The bytes.
    pub payload: Payload,
    /// Optional declared byte length. The API refuses a value that differs from the bytes it
    /// receives; for a sized reader or stream, which is sent at the size it was given, it must
    /// match that size.
    pub size_in_bytes: Option<u64>,
    /// The multipart part number, starting at 1. Only for parts.
    pub part_number: Option<u32>,
    /// Whether this is the last multipart part. Only for parts.
    pub is_final: Option<bool>,
}

impl Content {
    /// `text/plain` content.
    pub fn text(text: impl Into<String>) -> Self {
        Self::new(Payload::Text(text.into()), "text/plain")
    }
    /// Binary content. Pass a `Vec<u8>`, `Bytes` or `&'static [u8]` to avoid a copy.
    pub fn bytes(bytes: impl Into<Bytes>, mime_type: impl Into<String>) -> Self {
        Self::new(Payload::Bytes(bytes.into()), mime_type)
    }
    /// Content read from `reader`, which yields exactly `size` bytes, while it is uploaded.
    #[cfg(feature = "async")]
    pub fn reader(
        reader: impl std::io::Read + Send + 'static,
        size: u64,
        mime_type: impl Into<String>,
    ) -> Self {
        Self::new(
            Payload::Reader {
                reader: Box::new(reader),
                size,
            },
            mime_type,
        )
    }
    /// Content streamed from `stream`, which yields exactly `size` bytes, while it is uploaded.
    #[cfg(feature = "async")]
    pub fn stream<S, E>(stream: S, size: u64, mime_type: impl Into<String>) -> Self
    where
        S: futures_util::Stream<Item = std::result::Result<Bytes, E>> + Send + 'static,
        E: Into<Box<dyn std::error::Error + Send + Sync>> + 'static,
    {
        use futures_util::TryStreamExt;
        Self::new(
            Payload::Stream {
                stream: Box::pin(stream.map_err(Into::into)),
                size,
            },
            mime_type,
        )
    }
    /// Content streamed from `stream`, whose length is not known in advance, while it is
    /// uploaded. Set [`size_in_bytes`](Self::size_in_bytes) when you know it.
    #[cfg(feature = "async")]
    pub fn unsized_stream<S, E>(stream: S, mime_type: impl Into<String>) -> Self
    where
        S: futures_util::Stream<Item = std::result::Result<Bytes, E>> + Send + 'static,
        E: Into<Box<dyn std::error::Error + Send + Sync>> + 'static,
    {
        use futures_util::TryStreamExt;
        Self::new(
            Payload::UnsizedStream(Box::pin(stream.map_err(Into::into))),
            mime_type,
        )
    }
    /// Streams the file at `path` without reading it into memory. A file larger than the
    /// client's [`part_size_bytes`](crate::ServerClientBuilder::part_size_bytes) is uploaded in
    /// parts, so it must stay unchanged until the upload finishes.
    #[cfg(feature = "async")]
    pub fn file(
        path: impl AsRef<std::path::Path>,
        mime_type: impl Into<String>,
    ) -> std::io::Result<Self> {
        let path = path.as_ref();
        let size = std::fs::File::open(path)?.metadata()?.len();
        Ok(Self::new(
            Payload::File {
                path: path.to_owned(),
                size,
            },
            mime_type,
        ))
    }
    fn new(payload: Payload, mime_type: impl Into<String>) -> Self {
        Self {
            mime_type: mime_type.into(),
            payload,
            size_in_bytes: None,
            part_number: None,
            is_final: None,
        }
    }
    /// Marks the content as multipart part `part_number`, the last part when `is_final`.
    pub fn part(mut self, part_number: u32, is_final: bool) -> Self {
        self.part_number = Some(part_number);
        self.is_final = Some(is_final);
        self
    }
}

/// Reads the JSON request shape `{type, plainText | base64 | bytes, partNumber?, isFinal?}`.
impl<'de> Deserialize<'de> for Content {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase", deny_unknown_fields)]
        struct Wire {
            #[serde(default, rename = "type")]
            mime_type: String,
            plain_text: Option<String>,
            base64: Option<String>,
            bytes: Option<Vec<u8>>,
            size_in_bytes: Option<u64>,
            part_number: Option<u32>,
            is_final: Option<bool>,
        }
        use serde::de::Error;
        let wire = Wire::deserialize(deserializer)?;
        let payload = match (wire.plain_text, wire.base64, wire.bytes) {
            (Some(text), None, None) => Payload::Text(text),
            (None, Some(base64), None) => Payload::Base64(base64),
            (None, None, Some(bytes)) => Payload::Bytes(bytes.into()),
            _ => {
                return Err(D::Error::custom(
                    "Supply exactly one payload representation",
                ))
            }
        };
        Ok(Self {
            mime_type: wire.mime_type,
            payload,
            size_in_bytes: wire.size_in_bytes,
            part_number: wire.part_number,
            is_final: wire.is_final,
        })
    }
}

/// Options for [`AssetsClient::create`](crate::AssetsClient::create) and
/// [`classify`](crate::AssetsClient::classify). Supply exactly one of `content`, `part` (the
/// first part of a multipart upload) or `url`, or none with `asset_type` set to
/// [`SubmitAssetType::Bundle`] for an open bundle ([`SubmitAsset::bundle`]).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SubmitAsset {
    /// `Bundle` creates an open bundle, which has no content of its own: upload its sub-assets with
    /// `parent_id` set to its ID, then complete it with
    /// [`complete_bundle`](crate::AssetsClient::complete_bundle) (or do all three with
    /// [`create_bundle`](crate::AssetsClient::create_bundle)). A bundle not completed within an
    /// hour expires.
    #[serde(default, rename = "type")]
    pub asset_type: Option<SubmitAssetType>,
    /// The asset name, such as a file name.
    pub name: String,
    /// The whole file.
    #[serde(default)]
    pub content: Option<Content>,
    /// The first part of a multipart upload; continue with `upload_part`.
    #[serde(default)]
    pub part: Option<Content>,
    /// A URL CalmLens downloads the file from.
    #[serde(default)]
    pub url: Option<String>,
    /// Processing options.
    #[serde(default)]
    pub processing_options: Option<ProcessingOptions>,
    /// CDN visibility.
    #[serde(default)]
    pub visibility: Option<Visibility>,
    /// Metadata entries by field ID.
    #[serde(default)]
    pub metadata: Option<Map<String, Value>>,
    /// Tags for the asset, such as `["catalogue", "backpacks"]`, which it keeps in `tags`.
    /// Uploads through an uploader can't set them.
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    /// Short description for accessibility.
    #[serde(default)]
    pub alt_text: Option<String>,
    /// Your identifier for who wrote the content. CalmLens only compares it with the authors of
    /// the posts in `context`, to tell which posts share a speaker.
    #[serde(default)]
    pub author_id: Option<String>,
    /// Earlier posts in the conversation, oldest first, referenced by the assets they were
    /// uploaded as in this project (at most 20). CalmLens reads each post's text and author from
    /// its asset and uses the most recent 10 that fit in 8,000 characters; a post whose content
    /// was removed adds no text. A reference to an asset the project doesn't have counts for
    /// nothing and is listed in the asset's
    /// [`context.missing_items`](UsedModerationContext::missing_items); one whose content isn't
    /// retained (`retain_content: false`) fails with `context/content-not-retained`.
    #[serde(default)]
    pub context: Option<ModerationContext>,
    /// Your ID for the asset, unique within the project.
    #[serde(default)]
    pub external_id: Option<String>,
    /// Replace the asset that holds `external_id` with this one once it is approved (allowed or
    /// limited): it then takes over the external ID with `previous_asset_id` naming the earlier
    /// version, which keeps it as `version_external_id`. Until then it holds the ID as
    /// `version_external_id`. Requires `external_id`. Without it, an external ID another asset
    /// holds fails with `asset/duplicate-external-id`.
    #[serde(default)]
    pub overwrite: Option<bool>,
    /// When an asset already has this `external_id`, return that asset instead of being refused
    /// with `asset/duplicate-external-id`. Nothing is uploaded, moderated or charged for, and the
    /// asset isn't changed. Uploads sent at the same moment return the same asset. Needs
    /// `external_id`, and `assets:read` in the asset's folder.
    #[serde(default)]
    pub return_existing: Option<bool>,
    /// An open bundle (an asset created with [`SubmitAsset::bundle`]) to add this upload to as
    /// one of its sub-assets. A sub-asset takes the bundle's folder and visibility and has no
    /// `external_id` of its own; it is decided with the bundle once the bundle is completed.
    #[serde(default)]
    pub parent_id: Option<String>,
    /// A link to the asset in your system.
    #[serde(default)]
    pub external_url: Option<String>,
    /// The folder to put the asset in.
    #[serde(default)]
    pub folder_id: Patch<String>,
    /// The folder to put the asset in, by its path from the project's root, instead of
    /// `folder_id`. With `create_if_missing`, the folders that don't exist yet are
    /// created, which needs `folders:create`; without it, a missing folder is refused with
    /// `folder/not-found`.
    #[serde(default)]
    pub folder: Option<UploadFolder>,
    /// The uploader to apply: its folder, visibility, file types, size limit, moderation
    /// policy and processing options. `processing_options`, when set, replace the uploader's.
    #[serde(default)]
    pub uploader_id: Option<String>,
    /// One of your organisation's moderation policies to moderate this upload with, instead of the
    /// uploader's and the project's. An unknown policy is refused with `policy/not-found`.
    #[serde(default)]
    pub policy_id: Option<String>,
    /// For a multipart upload, the size of the whole file; CalmLens then refuses an upload
    /// that could never finish, and parts that overshoot or fall short.
    #[serde(default)]
    pub total_size_in_bytes: Option<u64>,
    /// The SHA-256 checksum of the bytes in `content` or `part`, in hexadecimal: CalmLens refuses bytes that don't have it
    /// (`upload/checksum-mismatch`). Not for plain text.
    #[serde(default)]
    pub sha256: Option<String>,
    /// With `part`, the SHA-256 checksum of the whole file, in hexadecimal, checked once every
    /// part has arrived.
    #[serde(default)]
    pub total_sha256: Option<String>,
    /// With `part`, take the later parts in any order and several at once. It needs
    /// `total_size_in_bytes`, and every part but the last the size of the first.
    #[serde(default)]
    pub parallel_parts: Option<bool>,
    /// The `Idempotency-Key` for this upload. The SDK generates one when it is `None`.
    #[serde(default)]
    pub idempotency_key: Option<String>,
}
impl SubmitAsset {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            asset_type: Default::default(),
            name: Default::default(),
            content: Default::default(),
            part: Default::default(),
            url: Default::default(),
            processing_options: Default::default(),
            visibility: Default::default(),
            metadata: Default::default(),
            tags: Default::default(),
            alt_text: Default::default(),
            author_id: Default::default(),
            context: Default::default(),
            external_id: Default::default(),
            overwrite: Default::default(),
            return_existing: Default::default(),
            parent_id: Default::default(),
            external_url: Default::default(),
            folder_id: Default::default(),
            folder: Default::default(),
            uploader_id: Default::default(),
            policy_id: Default::default(),
            total_size_in_bytes: Default::default(),
            sha256: Default::default(),
            total_sha256: Default::default(),
            parallel_parts: Default::default(),
            idempotency_key: Default::default(),
        }
    }
}
impl SubmitAsset {
    /// The whole file.
    pub fn content(mut self, value: impl Into<Content>) -> Self {
        self.content = Some(value.into());
        self
    }
    /// The first part of a multipart upload; continue with `upload_part`.
    pub fn part(mut self, value: impl Into<Content>) -> Self {
        self.part = Some(value.into());
        self
    }
    /// A URL CalmLens downloads the file from.
    pub fn url(mut self, value: impl Into<String>) -> Self {
        self.url = Some(value.into());
        self
    }
    /// Processing options.
    pub fn processing_options(mut self, value: impl Into<ProcessingOptions>) -> Self {
        self.processing_options = Some(value.into());
        self
    }
    /// CDN visibility.
    pub fn visibility(mut self, value: impl Into<Visibility>) -> Self {
        self.visibility = Some(value.into());
        self
    }
    /// Metadata entries by field ID.
    pub fn metadata(mut self, value: impl Into<Map<String, Value>>) -> Self {
        self.metadata = Some(value.into());
        self
    }
    /// Tags for the asset, such as `["catalogue", "backpacks"]`, which it keeps in `tags`.
    /// Uploads through an uploader can't set them.
    pub fn tags(mut self, value: impl Into<Vec<String>>) -> Self {
        self.tags = Some(value.into());
        self
    }
    /// Short description for accessibility.
    pub fn alt_text(mut self, value: impl Into<String>) -> Self {
        self.alt_text = Some(value.into());
        self
    }
    /// Your identifier for who wrote the content. CalmLens only compares it with the authors of
    /// the posts in `context`, to tell which posts share a speaker.
    pub fn author_id(mut self, value: impl Into<String>) -> Self {
        self.author_id = Some(value.into());
        self
    }
    /// Earlier posts in the conversation, oldest first, referenced by the assets they were
    /// uploaded as in this project (at most 20). CalmLens reads each post's text and author from
    /// its asset and uses the most recent 10 that fit in 8,000 characters; a post whose content
    /// was removed adds no text. A reference to an asset the project doesn't have counts for
    /// nothing and is listed in the asset's
    /// [`context.missing_items`](UsedModerationContext::missing_items); one whose content isn't
    /// retained (`retain_content: false`) fails with `context/content-not-retained`.
    pub fn context(mut self, value: impl Into<ModerationContext>) -> Self {
        self.context = Some(value.into());
        self
    }
    /// Your ID for the asset, unique within the project.
    pub fn external_id(mut self, value: impl Into<String>) -> Self {
        self.external_id = Some(value.into());
        self
    }
    /// Replace the asset that holds `external_id` with this one once it is approved (allowed or
    /// limited): it then takes over the external ID with `previous_asset_id` naming the earlier
    /// version, which keeps it as `version_external_id`. Until then it holds the ID as
    /// `version_external_id`. Requires `external_id`. Without it, an external ID another asset
    /// holds fails with `asset/duplicate-external-id`.
    pub fn overwrite(mut self, value: bool) -> Self {
        self.overwrite = Some(value);
        self
    }
    /// When an asset already has this `external_id`, return that asset instead of being refused
    /// with `asset/duplicate-external-id`. Nothing is uploaded, moderated or charged for, and the
    /// asset isn't changed. Uploads sent at the same moment return the same asset. Needs
    /// `external_id`, and `assets:read` in the asset's folder.
    pub fn return_existing(mut self, value: bool) -> Self {
        self.return_existing = Some(value);
        self
    }
    /// An open bundle (an asset created with [`SubmitAsset::bundle`]) to add this upload to as
    /// one of its sub-assets. A sub-asset takes the bundle's folder and visibility and has no
    /// `external_id` of its own; it is decided with the bundle once the bundle is completed.
    pub fn parent_id(mut self, value: impl Into<String>) -> Self {
        self.parent_id = Some(value.into());
        self
    }
    /// A link to the asset in your system.
    pub fn external_url(mut self, value: impl Into<String>) -> Self {
        self.external_url = Some(value.into());
        self
    }
    /// The folder to put the asset in.
    pub fn folder_id(mut self, value: impl Into<String>) -> Self {
        self.folder_id = Patch::Value(value.into());
        self
    }
    /// Clears `folder_id`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_folder_id(mut self) -> Self {
        self.folder_id = Patch::Null;
        self
    }
    /// The folder to put the asset in, by its path from the project's root, instead of
    /// `folder_id`. With `create_if_missing`, the folders that don't exist yet are
    /// created, which needs `folders:create`; without it, a missing folder is refused with
    /// `folder/not-found`.
    pub fn folder(mut self, value: impl Into<UploadFolder>) -> Self {
        self.folder = Some(value.into());
        self
    }
    /// The uploader to apply: its folder, visibility, file types, size limit, moderation
    /// policy and processing options. `processing_options`, when set, replace the uploader's.
    pub fn uploader_id(mut self, value: impl Into<String>) -> Self {
        self.uploader_id = Some(value.into());
        self
    }
    /// One of your organisation's moderation policies to moderate this upload with, instead of the
    /// uploader's and the project's. An unknown policy is refused with `policy/not-found`.
    pub fn policy_id(mut self, value: impl Into<String>) -> Self {
        self.policy_id = Some(value.into());
        self
    }
    /// For a multipart upload, the size of the whole file; CalmLens then refuses an upload
    /// that could never finish, and parts that overshoot or fall short.
    pub fn total_size_in_bytes(mut self, value: u64) -> Self {
        self.total_size_in_bytes = Some(value);
        self
    }
    /// The SHA-256 checksum of the bytes in `content` or `part`, in hexadecimal: CalmLens refuses bytes that don't have it
    /// (`upload/checksum-mismatch`). Not for plain text.
    pub fn sha256(mut self, value: impl Into<String>) -> Self {
        self.sha256 = Some(value.into());
        self
    }
    /// With `part`, the SHA-256 checksum of the whole file, in hexadecimal, checked once every
    /// part has arrived.
    pub fn total_sha256(mut self, value: impl Into<String>) -> Self {
        self.total_sha256 = Some(value.into());
        self
    }
    /// With `part`, take the later parts in any order and several at once. It needs
    /// `total_size_in_bytes`, and every part but the last the size of the first.
    pub fn parallel_parts(mut self, value: bool) -> Self {
        self.parallel_parts = Some(value);
        self
    }
    /// The `Idempotency-Key` for this upload. The SDK generates one when it is `None`.
    pub fn idempotency_key(mut self, value: impl Into<String>) -> Self {
        self.idempotency_key = Some(value.into());
        self
    }
}

impl SubmitAsset {
    /// Text named `text`.
    pub fn text(text: impl Into<String>) -> Self {
        Self::new("text", Content::text(text))
    }
    /// An asset named `name` with `content`.
    pub fn new(name: impl Into<String>, content: Content) -> Self {
        Self {
            name: name.into(),
            content: Some(content),
            ..Self::blank()
        }
    }
    /// An asset CalmLens downloads from `url`.
    pub fn from_url(name: impl Into<String>, url: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            url: Some(url.into()),
            ..Self::blank()
        }
    }
    /// The first part of a multipart upload of the file `name`.
    pub fn multipart(name: impl Into<String>, part: Content) -> Self {
        Self {
            name: name.into(),
            part: Some(part),
            ..Self::blank()
        }
    }
    /// An open bundle named `name`, with no content of its own: upload its sub-assets with
    /// [`parent_id`](Self::parent_id) set to its ID, then complete it with
    /// [`complete_bundle`](crate::AssetsClient::complete_bundle).
    pub fn bundle(name: impl Into<String>) -> Self {
        Self {
            asset_type: Some(SubmitAssetType::Bundle),
            name: name.into(),
            ..Self::blank()
        }
    }
}

/// Options for [`AssetsClient::create_bundle`](crate::AssetsClient::create_bundle): the bundle's
/// own fields and its sub-assets, uploaded in order.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CreateBundle {
    /// The bundle's name.
    pub name: String,
    /// The sub-assets, uploaded in order: 1 to 20 of them.
    pub sub_assets: Vec<BundleSubAsset>,
    /// Processing options for the bundle.
    #[serde(default)]
    pub processing_options: Option<ProcessingOptions>,
    /// CDN visibility, which the sub-assets take.
    #[serde(default)]
    pub visibility: Option<Visibility>,
    /// Metadata entries by field ID.
    #[serde(default)]
    pub metadata: Option<Map<String, Value>>,
    /// Tags for the bundle.
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    /// Short description for accessibility.
    #[serde(default)]
    pub alt_text: Option<String>,
    /// Your identifier for who wrote the content, which the sub-assets take unless they name their
    /// own.
    #[serde(default)]
    pub author_id: Option<String>,
    /// Earlier posts in the conversation, oldest first; see [`SubmitAsset::context`].
    #[serde(default)]
    pub context: Option<ModerationContext>,
    /// Your ID for the bundle, unique within the project.
    #[serde(default)]
    pub external_id: Option<String>,
    /// A link to the bundle in your system.
    #[serde(default)]
    pub external_url: Option<String>,
    /// The folder to put the bundle in, which the sub-assets take.
    #[serde(default)]
    pub folder_id: Patch<String>,
    /// The folder to put the bundle in, by its path from the project's root, instead of
    /// `folder_id`. With `create_if_missing`, the folders that don't exist yet are
    /// created, which needs `folders:create`; without it, a missing folder is refused with
    /// `folder/not-found`.
    #[serde(default)]
    pub folder: Option<UploadFolder>,
    /// The uploader to apply; see [`SubmitAsset::uploader_id`].
    #[serde(default)]
    pub uploader_id: Option<String>,
    /// The moderation policy to apply, which the sub-assets take; see [`SubmitAsset::policy_id`].
    #[serde(default)]
    pub policy_id: Option<String>,
    /// The base of the `Idempotency-Key` of each request: `<key>:bundle`, `<key>:part-<n>`
    /// (from 1) and `<key>:complete`, so the whole call can be retried safely. Without it, each
    /// request gets a key of its own.
    #[serde(default)]
    pub idempotency_key: Option<String>,
}
impl CreateBundle {
    /// A bundle named `name` of `sub_assets`, uploaded in order.
    pub fn new(
        name: impl Into<String>,
        sub_assets: impl IntoIterator<Item = BundleSubAsset>,
    ) -> Self {
        Self {
            name: name.into(),
            sub_assets: sub_assets.into_iter().collect(),
            processing_options: None,
            visibility: None,
            metadata: None,
            tags: None,
            alt_text: None,
            author_id: None,
            context: None,
            external_id: None,
            external_url: None,
            folder_id: Patch::Missing,
            folder: None,
            uploader_id: None,
            policy_id: None,
            idempotency_key: None,
        }
    }
    /// Processing options for the bundle.
    pub fn processing_options(mut self, value: impl Into<ProcessingOptions>) -> Self {
        self.processing_options = Some(value.into());
        self
    }
    /// CDN visibility, which the sub-assets take.
    pub fn visibility(mut self, value: impl Into<Visibility>) -> Self {
        self.visibility = Some(value.into());
        self
    }
    /// Metadata entries by field ID.
    pub fn metadata(mut self, value: impl Into<Map<String, Value>>) -> Self {
        self.metadata = Some(value.into());
        self
    }
    /// Tags for the bundle.
    pub fn tags(mut self, value: impl Into<Vec<String>>) -> Self {
        self.tags = Some(value.into());
        self
    }
    /// Short description for accessibility.
    pub fn alt_text(mut self, value: impl Into<String>) -> Self {
        self.alt_text = Some(value.into());
        self
    }
    /// Your identifier for who wrote the content, which the sub-assets take unless they name their
    /// own.
    pub fn author_id(mut self, value: impl Into<String>) -> Self {
        self.author_id = Some(value.into());
        self
    }
    /// Earlier posts in the conversation, oldest first; see [`SubmitAsset::context`].
    pub fn context(mut self, value: impl Into<ModerationContext>) -> Self {
        self.context = Some(value.into());
        self
    }
    /// Your ID for the bundle, unique within the project.
    pub fn external_id(mut self, value: impl Into<String>) -> Self {
        self.external_id = Some(value.into());
        self
    }
    /// A link to the bundle in your system.
    pub fn external_url(mut self, value: impl Into<String>) -> Self {
        self.external_url = Some(value.into());
        self
    }
    /// The folder to put the bundle in, which the sub-assets take.
    pub fn folder_id(mut self, value: impl Into<String>) -> Self {
        self.folder_id = Patch::Value(value.into());
        self
    }
    /// The folder to put the bundle in, by its path from the project's root, instead of
    /// `folder_id`. With `create_if_missing`, the folders that don't exist yet are
    /// created, which needs `folders:create`; without it, a missing folder is refused with
    /// `folder/not-found`.
    pub fn folder(mut self, value: impl Into<UploadFolder>) -> Self {
        self.folder = Some(value.into());
        self
    }
    /// The uploader to apply; see [`SubmitAsset::uploader_id`].
    pub fn uploader_id(mut self, value: impl Into<String>) -> Self {
        self.uploader_id = Some(value.into());
        self
    }
    /// The moderation policy to apply, which the sub-assets take; see [`SubmitAsset::policy_id`].
    pub fn policy_id(mut self, value: impl Into<String>) -> Self {
        self.policy_id = Some(value.into());
        self
    }
    /// The base of each request's `Idempotency-Key`; see
    /// [`idempotency_key`](Self::idempotency_key).
    pub fn idempotency_key(mut self, value: impl Into<String>) -> Self {
        self.idempotency_key = Some(value.into());
        self
    }
    /// The open bundle [`create_bundle`](crate::AssetsClient::create_bundle) creates first, its
    /// sub-assets left out.
    #[cfg(feature = "async")]
    pub(crate) fn bundle(&self) -> SubmitAsset {
        SubmitAsset {
            asset_type: Some(SubmitAssetType::Bundle),
            name: self.name.clone(),
            processing_options: self.processing_options.clone(),
            visibility: self.visibility.clone(),
            metadata: self.metadata.clone(),
            tags: self.tags.clone(),
            alt_text: self.alt_text.clone(),
            author_id: self.author_id.clone(),
            context: self.context.clone(),
            external_id: self.external_id.clone(),
            external_url: self.external_url.clone(),
            folder_id: self.folder_id.clone(),
            folder: self.folder.clone(),
            uploader_id: self.uploader_id.clone(),
            policy_id: self.policy_id.clone(),
            ..SubmitAsset::blank()
        }
    }
}

/// One sub-asset of [`CreateBundle`]: content or a URL, with the fields a sub-asset may have. A sub-asset takes
/// its bundle's folder and visibility, and has no external ID of its own.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct BundleSubAsset {
    /// The sub-asset's name, such as a file name.
    pub name: String,
    /// The whole file. Supply exactly one of `content` or `url`.
    #[serde(default)]
    pub content: Option<Content>,
    /// A URL CalmLens downloads the file from.
    #[serde(default)]
    pub url: Option<String>,
    /// Processing options.
    #[serde(default)]
    pub processing_options: Option<ProcessingOptions>,
    /// Metadata entries by field ID.
    #[serde(default)]
    pub metadata: Option<Map<String, Value>>,
    /// Tags for the sub-asset.
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    /// Short description for accessibility.
    #[serde(default)]
    pub alt_text: Option<String>,
    /// Your identifier for who wrote the sub-asset; defaults to the bundle's.
    #[serde(default)]
    pub author_id: Option<String>,
    /// Earlier posts in the conversation, oldest first; see [`SubmitAsset::context`].
    #[serde(default)]
    pub context: Option<ModerationContext>,
    /// A link to the sub-asset in your system.
    #[serde(default)]
    pub external_url: Option<String>,
    /// The SHA-256 checksum of `content`'s bytes, in hexadecimal: CalmLens refuses bytes that don't have it
    /// (`upload/checksum-mismatch`). Not for plain text.
    #[serde(default)]
    pub sha256: Option<String>,
}
impl BundleSubAsset {
    fn blank(name: String) -> Self {
        Self {
            name,
            content: None,
            url: None,
            processing_options: None,
            metadata: None,
            tags: None,
            alt_text: None,
            author_id: None,
            context: None,
            external_url: None,
            sha256: None,
        }
    }
    /// The SHA-256 checksum of `content`'s bytes, in hexadecimal: CalmLens refuses bytes that don't have it
    /// (`upload/checksum-mismatch`). Not for plain text.
    pub fn sha256(mut self, value: impl Into<String>) -> Self {
        self.sha256 = Some(value.into());
        self
    }
    /// A sub-asset named `name` with `content`.
    pub fn new(name: impl Into<String>, content: Content) -> Self {
        Self {
            content: Some(content),
            ..Self::blank(name.into())
        }
    }
    /// Text named `name`.
    pub fn text(name: impl Into<String>, text: impl Into<String>) -> Self {
        Self::new(name, Content::text(text))
    }
    /// A sub-asset CalmLens downloads from `url`.
    pub fn from_url(name: impl Into<String>, url: impl Into<String>) -> Self {
        Self {
            url: Some(url.into()),
            ..Self::blank(name.into())
        }
    }
    /// Processing options.
    pub fn processing_options(mut self, value: impl Into<ProcessingOptions>) -> Self {
        self.processing_options = Some(value.into());
        self
    }
    /// Metadata entries by field ID.
    pub fn metadata(mut self, value: impl Into<Map<String, Value>>) -> Self {
        self.metadata = Some(value.into());
        self
    }
    /// Tags for the sub-asset.
    pub fn tags(mut self, value: impl Into<Vec<String>>) -> Self {
        self.tags = Some(value.into());
        self
    }
    /// Short description for accessibility.
    pub fn alt_text(mut self, value: impl Into<String>) -> Self {
        self.alt_text = Some(value.into());
        self
    }
    /// Your identifier for who wrote the sub-asset; defaults to the bundle's.
    pub fn author_id(mut self, value: impl Into<String>) -> Self {
        self.author_id = Some(value.into());
        self
    }
    /// Earlier posts in the conversation, oldest first; see [`SubmitAsset::context`].
    pub fn context(mut self, value: impl Into<ModerationContext>) -> Self {
        self.context = Some(value.into());
        self
    }
    /// A link to the sub-asset in your system.
    pub fn external_url(mut self, value: impl Into<String>) -> Self {
        self.external_url = Some(value.into());
        self
    }
    /// The upload of this sub-asset into the bundle `parent_id`.
    #[cfg(feature = "async")]
    pub(crate) fn into_upload(self, parent_id: &str) -> SubmitAsset {
        SubmitAsset {
            name: self.name,
            content: self.content,
            url: self.url,
            processing_options: self.processing_options,
            metadata: self.metadata,
            tags: self.tags,
            alt_text: self.alt_text,
            author_id: self.author_id,
            context: self.context,
            external_url: self.external_url,
            sha256: self.sha256,
            parent_id: Some(parent_id.to_owned()),
            ..SubmitAsset::blank()
        }
    }
}

/// A folder named by its path, such as `users/123`, for an upload's `folder`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UploadFolder {
    /// The folder's path from the project's root: up to 10 folder names separated by slashes.
    /// Names match exactly, including their case.
    pub path: String,
    /// Create the folders in `path` that don't exist yet. Defaults to `false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub create_if_missing: Option<bool>,
}
impl UploadFolder {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            path: Default::default(),
            create_if_missing: Default::default(),
        }
    }
    /// The folder at `path`, such as `users/123`.
    pub fn new(path: impl Into<String>) -> Self {
        Self {
            path: path.into(),
            create_if_missing: None,
        }
    }
    /// Create the folders in `path` that don't exist yet, which needs `folders:create`. Defaults
    /// to `false`.
    pub fn create_if_missing(mut self, value: bool) -> Self {
        self.create_if_missing = Some(value);
        self
    }
}

/// What surrounds the content CalmLens moderates: a description of it, the earlier posts in its
/// conversation, or both.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ModerationContext {
    /// What the content is, who made it and where it appears, in your own words, up to 1,000
    /// characters. It isn't moderated and sets no rules. Write it on your server, without text
    /// your users wrote.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// The posts, oldest first.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub items: Vec<ModerationContextItem>,
}
impl ModerationContext {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            description: Default::default(),
            items: Default::default(),
        }
    }
}
impl ModerationContext {}
impl ModerationContext {
    /// Context of `items`, oldest first.
    pub fn new(items: impl IntoIterator<Item = ModerationContextItem>) -> Self {
        Self {
            description: None,
            items: items.into_iter().collect(),
        }
    }

    /// Context of a `description` alone: what the content is, who made it and where it appears.
    pub fn described(description: impl Into<String>) -> Self {
        Self {
            description: Some(description.into()),
            items: Vec::new(),
        }
    }

    /// Adds a `description` of what the content is, who made it and where it appears.
    pub fn description(mut self, description: impl Into<String>) -> Self {
        self.description = Some(description.into());
        self
    }
}

/// Your description and the earlier posts CalmLens used to read an asset's content, as
/// [`Asset::context`](crate::models::Asset::context) reports them: the most recent posts sent
/// whose text fit CalmLens's limits, oldest first, and the posts sent that the project doesn't
/// have.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UsedModerationContext {
    /// Your description of what the content is and where it appears. `None` when none was sent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// The posts CalmLens used, oldest first.
    pub items: Vec<ModerationContextItem>,
    /// The posts sent that the project doesn't have, such as posts deleted since, in the order
    /// sent. They count for nothing, and the content is moderated with the rest of the
    /// conversation. `None` when every post sent was found.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub missing_items: Option<Vec<ModerationContextItem>>,
}

/// An earlier post in the conversation: the asset it was uploaded as, in the same project.
/// CalmLens reads the post's text and author from that asset.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ModerationContextItem {
    /// The ID of the post's asset.
    pub asset_id: String,
}
impl ModerationContextItem {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            asset_id: Default::default(),
        }
    }
}
impl ModerationContextItem {}
impl ModerationContextItem {
    /// A reference to the earlier post uploaded as the asset `asset_id`.
    pub fn new(asset_id: impl Into<String>) -> Self {
        Self {
            asset_id: asset_id.into(),
        }
    }
}

/// Identifies an asset.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetId {
    /// The asset ID.
    pub asset_id: String,
}
impl AssetId {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            asset_id: Default::default(),
        }
    }
}
impl AssetId {}
impl From<&str> for AssetId {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for AssetId {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for AssetId {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}
impl AssetId {
    /// Identifies asset `asset_id`.
    pub fn new(asset_id: impl Into<String>) -> Self {
        Self {
            asset_id: asset_id.into(),
        }
    }
}

/// Options for [`AssetsClient::delete`](crate::AssetsClient::delete): the asset, and whether to
/// delete it for good at once.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DeleteAsset {
    /// The asset ID.
    pub asset_id: String,
    /// `true` deletes the asset for good at once, from the trash or not, instead of moving it
    /// into the trash. Needs the `assets:trash` permission too.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub permanent: Option<bool>,
}
impl DeleteAsset {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            asset_id: Default::default(),
            permanent: Default::default(),
        }
    }
}
impl DeleteAsset {
    /// Deletes asset `asset_id`: into the trash, unless the project keeps none.
    pub fn new(asset_id: impl Into<String>) -> Self {
        Self {
            asset_id: asset_id.into(),
            permanent: None,
        }
    }
    /// `true` deletes the asset for good at once, from the trash or not. Needs the
    /// `assets:trash` permission too.
    pub fn permanent(mut self, value: bool) -> Self {
        self.permanent = Some(value);
        self
    }
}
impl From<&str> for DeleteAsset {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for DeleteAsset {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for DeleteAsset {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}
impl From<AssetId> for DeleteAsset {
    fn from(value: AssetId) -> Self {
        Self::new(value.asset_id)
    }
}

string_enum! {
    /// What [`AssetsClient::retrieve`](crate::AssetsClient::retrieve) can wait for before it
    /// answers.
    AssetWaitFor {
        /// The asset's decision: its classification completing or failing.
        Decision = "decision",
    }
}

/// Options for [`AssetsClient::retrieve`](crate::AssetsClient::retrieve): the asset, and
/// optionally what to wait for before the API answers.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct RetrieveAsset {
    /// The asset ID.
    pub asset_id: String,
    /// `decision` holds the response until the asset's classification completes or fails, up
    /// to `wait_timeout`, instead of answering at once. If no decision is made in time, the
    /// asset is returned as it then is, still pending.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wait_for: Option<AssetWaitFor>,
    /// How long `wait_for` waits, in seconds, from 1 to
    /// [`MAX_RETRIEVE_WAIT_SECONDS`](crate::MAX_RETRIEVE_WAIT_SECONDS) (the API's default, 30).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wait_timeout: Option<u32>,
    /// `true` also returns the asset while it is in the project's trash, with its `trashed_at`.
    /// Needs the `assets:trash` permission. Otherwise a trashed asset is `asset/not-found`, as if
    /// deleted.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub include_trashed: Option<bool>,
}
impl RetrieveAsset {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            asset_id: Default::default(),
            wait_for: Default::default(),
            wait_timeout: Default::default(),
            include_trashed: Default::default(),
        }
    }
}
impl RetrieveAsset {
    /// Retrieves asset `asset_id` at once.
    pub fn new(asset_id: impl Into<String>) -> Self {
        Self {
            asset_id: asset_id.into(),
            wait_for: None,
            wait_timeout: None,
            include_trashed: None,
        }
    }
    /// What to wait for before the API answers, such as [`AssetWaitFor::Decision`].
    pub fn wait_for(mut self, value: impl Into<AssetWaitFor>) -> Self {
        self.wait_for = Some(value.into());
        self
    }
    /// Sets the server hold to a whole number of seconds from 1 to 30.
    pub fn wait_duration(self, duration: std::time::Duration) -> crate::Result<Self> {
        if duration.subsec_nanos() != 0 || !(1..=30).contains(&duration.as_secs()) {
            return Err(crate::error::invalid_argument(
                "Use whole seconds from 1 to 30",
            ));
        }
        Ok(self.wait_timeout(duration.as_secs() as u32))
    }
    /// How long `wait_for` waits, in seconds (1 to 30).
    pub fn wait_timeout(mut self, value: u32) -> Self {
        self.wait_timeout = Some(value);
        self
    }
    /// `true` also returns the asset while it is in the project's trash. Needs the
    /// `assets:trash` permission.
    pub fn include_trashed(mut self, value: bool) -> Self {
        self.include_trashed = Some(value);
        self
    }
}
impl From<&str> for RetrieveAsset {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for RetrieveAsset {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for RetrieveAsset {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}
impl From<AssetId> for RetrieveAsset {
    fn from(value: AssetId) -> Self {
        Self::new(value.asset_id)
    }
}

/// Options for [`AssetsClient::wait_for_decision`](crate::AssetsClient::wait_for_decision).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone)]
#[non_exhaustive]
pub struct WaitForDecision {
    /// The asset ID.
    pub asset_id: String,
    /// How long to wait for a decision; 60 seconds when `None`.
    pub timeout: Option<std::time::Duration>,
}
impl WaitForDecision {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            asset_id: Default::default(),
            timeout: Default::default(),
        }
    }
}
impl WaitForDecision {}
impl WaitForDecision {
    /// Waits for asset `asset_id` with the default 60-second timeout.
    pub fn new(asset_id: impl Into<String>) -> Self {
        Self {
            asset_id: asset_id.into(),
            timeout: None,
        }
    }
    /// Sets how long to wait for a decision.
    pub fn timeout(mut self, timeout: std::time::Duration) -> Self {
        self.timeout = Some(timeout);
        self
    }
}

/// Identifies a folder.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct FolderId {
    /// The folder ID.
    pub folder_id: String,
}
impl FolderId {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            folder_id: Default::default(),
        }
    }
}
impl FolderId {}
impl From<&str> for FolderId {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for FolderId {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for FolderId {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}
impl FolderId {
    /// Identifies folder `folder_id`.
    pub fn new(folder_id: impl Into<String>) -> Self {
        Self {
            folder_id: folder_id.into(),
        }
    }
}

/// Options for listing assets.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListAssets {
    /// The cursor returned by the previous page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Items per page, 1 to 100.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
    /// A filter such as `classification.moderation.decision==allowed`, or `folderId==fldr_…`
    /// (`folderId==null` for the project root) for the assets directly in one folder.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub filter: Option<String>,
    /// The sort: `createdAt` and `id`, comma-separated, each descending when prefixed with `-`,
    /// such as `-createdAt,id`. Newest first by default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort: Option<String>,
    /// `true` lists only the assets in the project's trash; `false` or unset leaves them out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trashed: Option<bool>,
    /// Only assets uploaded through this uploader.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uploader_id: Option<String>,
    /// Only assets directly in this folder, or `null` for the project's root.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder_id: Option<String>,
    /// Only assets of these file types, comma-separated (such as `image,video/mp4,.pdf`): asset types,
    /// MIME types or extensions.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accept: Option<String>,
}
impl ListAssets {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The cursor returned by the previous page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Items per page, 1 to 100.
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
    /// A filter such as `classification.moderation.decision==allowed`, or `folderId==fldr_…`
    /// (`folderId==null` for the project root) for the assets directly in one folder.
    pub fn filter(mut self, value: impl Into<String>) -> Self {
        self.filter = Some(value.into());
        self
    }
    /// The sort: `createdAt` and `id`, comma-separated, each descending when prefixed with `-`,
    /// such as `-createdAt,id`. Newest first by default.
    pub fn sort(mut self, value: impl Into<String>) -> Self {
        self.sort = Some(value.into());
        self
    }
    /// `true` lists only the assets in the project's trash; `false` or unset leaves them out.
    pub fn trashed(mut self, value: bool) -> Self {
        self.trashed = Some(value);
        self
    }
    /// Only assets uploaded through this uploader.
    pub fn uploader_id(mut self, value: impl Into<String>) -> Self {
        self.uploader_id = Some(value.into());
        self
    }
    /// Only assets directly in this folder, or `null` for the project's root.
    pub fn folder_id(mut self, value: impl Into<String>) -> Self {
        self.folder_id = Some(value.into());
        self
    }
    /// Only assets of these file types, comma-separated (such as `image,video/mp4,.pdf`): asset types,
    /// MIME types or extensions.
    pub fn accept(mut self, value: impl Into<String>) -> Self {
        self.accept = Some(value.into());
        self
    }
}

/// Options for listing an asset's versions, newest first.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListVersions {
    /// Any version of the asset.
    pub asset_id: String,
    /// The cursor returned by the previous page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Items per page, 1 to 100.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
}
impl ListVersions {
    /// Options with `asset_id`; set the rest with the methods below.
    pub fn new(asset_id: impl Into<String>) -> Self {
        Self {
            asset_id: asset_id.into(),
            cursor: None,
            page_size: None,
        }
    }
    /// The cursor returned by the previous page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Items per page, 1 to 100.
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
}

/// Options for listing an asset's children.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListChildren {
    /// The parent asset ID.
    pub asset_id: String,
    /// The cursor returned by the previous page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Items per page, 1 to 100.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
    /// The sort: `createdAt` and `id`, comma-separated, each descending when prefixed with `-`,
    /// such as `-createdAt,id`. Newest first by default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort: Option<String>,
}
impl ListChildren {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            asset_id: Default::default(),
            cursor: Default::default(),
            page_size: Default::default(),
            sort: Default::default(),
        }
    }
}
impl ListChildren {
    /// Options with `asset_id`; set the rest with the methods below.
    pub fn new(asset_id: impl Into<String>) -> Self {
        Self {
            asset_id: asset_id.into(),
            cursor: Default::default(),
            page_size: Default::default(),
            sort: Default::default(),
        }
    }
    /// The cursor returned by the previous page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Items per page, 1 to 100.
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
    /// The sort: `createdAt` and `id`, comma-separated, each descending when prefixed with `-`,
    /// such as `-createdAt,id`. Newest first by default.
    pub fn sort(mut self, value: impl Into<String>) -> Self {
        self.sort = Some(value.into());
        self
    }
}

/// Options for finding the assets most like an asset.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct FindSimilar {
    /// The asset to find others like.
    pub asset_id: String,
    /// How to compare; defaults to `Similar`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<SimilarAssetsMode>,
    /// How many of the closest assets to return, 1 to 20 (the API's default is 10).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
}
impl FindSimilar {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            asset_id: Default::default(),
            mode: Default::default(),
            page_size: Default::default(),
        }
    }
}
impl FindSimilar {
    /// Options with `asset_id`; set the rest with the methods below.
    pub fn new(asset_id: impl Into<String>) -> Self {
        Self {
            asset_id: asset_id.into(),
            ..Self::blank()
        }
    }
    /// How to compare; defaults to `Similar`.
    pub fn mode(mut self, value: impl Into<SimilarAssetsMode>) -> Self {
        self.mode = Some(value.into());
        self
    }
    /// How many of the closest assets to return, 1 to 20 (the API's default is 10).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
}

/// Options for listing an audio or video asset's findings timeline.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListTimeline {
    /// The asset ID.
    pub asset_id: String,
    /// The cursor returned by the previous page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Items per page, 1 to 100.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
}
impl ListTimeline {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            asset_id: Default::default(),
            cursor: Default::default(),
            page_size: Default::default(),
        }
    }
}
impl ListTimeline {
    /// Options with `asset_id`; set the rest with the methods below.
    pub fn new(asset_id: impl Into<String>) -> Self {
        Self {
            asset_id: asset_id.into(),
            cursor: Default::default(),
            page_size: Default::default(),
        }
    }
    /// The cursor returned by the previous page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Items per page, 1 to 100.
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
}

/// Changes to an asset. [`Patch::Missing`] fields are left unchanged.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpdateAsset {
    /// The asset ID.
    #[serde(skip_serializing)]
    pub asset_id: String,
    /// The new name. An asset always has a name, so it can't be cleared.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// The tags.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub tags: Patch<Vec<String>>,
    /// The tags automatic tagging gave the asset.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub auto_tags: Patch<Vec<String>>,
    /// The asset's alt text.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub alt_text: Patch<String>,
    /// Metadata entries by field ID; `Patch::Null` clears all metadata.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub metadata: Patch<Map<String, Value>>,
    /// Your ID for the asset.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub external_id: Patch<String>,
    /// A link to the asset in your system.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub external_url: Patch<String>,
    /// CDN visibility.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub visibility: Patch<Visibility>,
}
impl UpdateAsset {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            asset_id: Default::default(),
            name: Default::default(),
            tags: Default::default(),
            auto_tags: Default::default(),
            alt_text: Default::default(),
            metadata: Default::default(),
            external_id: Default::default(),
            external_url: Default::default(),
            visibility: Default::default(),
        }
    }
}
impl UpdateAsset {
    /// Options with `asset_id`; set the rest with the methods below.
    pub fn new(asset_id: impl Into<String>) -> Self {
        Self {
            asset_id: asset_id.into(),
            name: Default::default(),
            tags: Default::default(),
            auto_tags: Default::default(),
            alt_text: Default::default(),
            metadata: Default::default(),
            external_id: Default::default(),
            external_url: Default::default(),
            visibility: Default::default(),
        }
    }
    /// The new name. An asset always has a name, so it can't be cleared.
    pub fn name(mut self, value: impl Into<String>) -> Self {
        self.name = Some(value.into());
        self
    }
    /// The tags.
    pub fn tags(mut self, value: impl Into<Vec<String>>) -> Self {
        self.tags = Patch::Value(value.into());
        self
    }
    /// Clears `tags`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_tags(mut self) -> Self {
        self.tags = Patch::Null;
        self
    }
    /// The tags automatic tagging gave the asset.
    pub fn auto_tags(mut self, value: impl Into<Vec<String>>) -> Self {
        self.auto_tags = Patch::Value(value.into());
        self
    }
    /// Clears `auto_tags`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_auto_tags(mut self) -> Self {
        self.auto_tags = Patch::Null;
        self
    }
    /// The asset's alt text.
    pub fn alt_text(mut self, value: impl Into<String>) -> Self {
        self.alt_text = Patch::Value(value.into());
        self
    }
    /// Clears `alt_text`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_alt_text(mut self) -> Self {
        self.alt_text = Patch::Null;
        self
    }
    /// Metadata entries by field ID.
    pub fn metadata(mut self, value: impl Into<Map<String, Value>>) -> Self {
        self.metadata = Patch::Value(value.into());
        self
    }
    /// Clears `metadata`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_metadata(mut self) -> Self {
        self.metadata = Patch::Null;
        self
    }
    /// Your ID for the asset.
    pub fn external_id(mut self, value: impl Into<String>) -> Self {
        self.external_id = Patch::Value(value.into());
        self
    }
    /// Clears `external_id`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_external_id(mut self) -> Self {
        self.external_id = Patch::Null;
        self
    }
    /// A link to the asset in your system.
    pub fn external_url(mut self, value: impl Into<String>) -> Self {
        self.external_url = Patch::Value(value.into());
        self
    }
    /// Clears `external_url`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_external_url(mut self) -> Self {
        self.external_url = Patch::Null;
        self
    }
    /// CDN visibility.
    pub fn visibility(mut self, value: impl Into<Visibility>) -> Self {
        self.visibility = Patch::Value(value.into());
        self
    }
    /// Clears `visibility`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_visibility(mut self) -> Self {
        self.visibility = Patch::Null;
        self
    }
}

/// A reviewer's decision for [`AssetsClient::decide`](crate::AssetsClient::decide).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DecideAsset {
    /// The asset ID.
    #[serde(skip_serializing)]
    pub asset_id: String,
    /// The moderation status to set.
    pub decision: AssetModerationDecision,
    /// Why the reviewer made this decision, 1 to 1499 characters after trimming. It is kept in
    /// the asset's [`history`](AssetModeration::history).
    pub note: String,
    /// The categories the reviewer says the asset breaks, each at most once. They are kept with
    /// the decision in the asset's history and sent as the decision event's
    /// `reviewer-categories`. Empty sends none.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub categories: Vec<ClassificationCategory>,
    /// Why, when no category says it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<DecisionReason>,
    /// Must be `true` to purge: purging permanently deletes the stored content.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub confirm_purge: bool,
}
impl DecideAsset {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            asset_id: Default::default(),
            decision: Default::default(),
            note: Default::default(),
            categories: Default::default(),
            reason: Default::default(),
            confirm_purge: Default::default(),
        }
    }
}
impl DecideAsset {
    /// The categories the reviewer says the asset breaks.
    pub fn categories(
        mut self,
        value: impl IntoIterator<Item = impl Into<ClassificationCategory>>,
    ) -> Self {
        self.categories = value.into_iter().map(Into::into).collect();
        self
    }
    /// Why, when no category says it.
    pub fn reason(mut self, value: impl Into<DecisionReason>) -> Self {
        self.reason = Some(value.into());
        self
    }
    /// Must be `true` to purge: purging permanently deletes the stored content.
    pub fn confirm_purge(mut self, value: bool) -> Self {
        self.confirm_purge = value;
        self
    }
}
impl DecideAsset {
    /// Records `decision` on asset `asset_id` with `note`. To purge, also set `confirm_purge`.
    pub fn new(
        asset_id: impl Into<String>,
        decision: impl Into<AssetModerationDecision>,
        note: impl Into<String>,
    ) -> Self {
        Self {
            asset_id: asset_id.into(),
            decision: decision.into(),
            note: note.into(),
            categories: Vec::new(),
            reason: None,
            confirm_purge: false,
        }
    }
}

/// Options for [`AssetsClient::retrieve_by_external_id`](crate::AssetsClient::retrieve_by_external_id).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct RetrieveByExternalId {
    /// The `external_id` the asset was uploaded or updated with.
    pub external_id: String,
}
impl RetrieveByExternalId {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            external_id: Default::default(),
        }
    }
}
impl RetrieveByExternalId {
    /// Identifies the project's asset with external ID `external_id`.
    pub fn new(external_id: impl Into<String>) -> Self {
        Self {
            external_id: external_id.into(),
        }
    }
}
impl From<&str> for RetrieveByExternalId {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for RetrieveByExternalId {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for RetrieveByExternalId {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}

/// Options for [`AssetsClient::request_review`](crate::AssetsClient::request_review): the asset,
/// and an optional note reviewers see.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct RequestAssetReview {
    /// The asset ID.
    #[serde(skip_serializing)]
    pub asset_id: String,
    /// Why the asset is reported: your app's reason or the reporter's own words, 1 to 1499
    /// characters after trimming. Reviewers see it in the queue and the asset's history.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// Your identifier for who reported the asset, 1 to 256 characters after trimming. CalmLens
    /// stores it with the report in the asset's history and never looks it up, so use an opaque
    /// ID rather than personal data.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reporter_id: Option<String>,
}
impl RequestAssetReview {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            asset_id: Default::default(),
            note: Default::default(),
            reporter_id: Default::default(),
        }
    }
}
impl RequestAssetReview {
    /// Reports asset `asset_id` to the human review queue, with no note.
    pub fn new(asset_id: impl Into<String>) -> Self {
        Self {
            asset_id: asset_id.into(),
            note: None,
            reporter_id: None,
        }
    }
    /// Why the asset is reported: your app's reason or the reporter's own words.
    pub fn note(mut self, value: impl Into<String>) -> Self {
        self.note = Some(value.into());
        self
    }
    /// Your opaque identifier for who reported the asset.
    pub fn reporter_id(mut self, value: impl Into<String>) -> Self {
        self.reporter_id = Some(value.into());
        self
    }
}

string_enum! {
    /// Whether a review in the human review queue is still waiting.
    AssetReviewRequestStatus {
        /// Waiting for a reviewer.
        Pending = "pending",
        /// A reviewer has decided.
        Completed = "completed",
    }
}

/// A review in the project's human review queue, as
/// [`AssetsClient::request_review`](crate::AssetsClient::request_review) returns it: a new one
/// (HTTP 201) or the one already waiting for the asset (HTTP 200), which
/// [`last_response`](Self::last_response) tells apart.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetReviewRequest {
    /// The review ID (`rev_…`).
    pub id: String,
    /// The asset under review.
    pub asset_id: String,
    /// Why the asset joined the queue: `reported` for a request, or `sampled` or `uncertain`
    /// for a review its decision left waiting.
    pub reason: PendingReviewReason,
    /// `pending` until a reviewer decides.
    pub status: AssetReviewRequestStatus,
    /// This report's note, trimmed; `None` without one.
    #[serde(default)]
    pub note: Option<String>,
    /// When the asset joined the queue, in Unix milliseconds.
    pub created_at: i64,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetReviewRequest, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl AssetReviewRequest {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for AssetReviewRequest {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// Person and face detection requests for a retained image.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectionFeatures {
    /// Locate people.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub person_detection: Option<FeatureOptions>,
    /// Locate faces.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub face_detection: Option<FaceDetectionOptions>,
}

impl DetectionFeatures {
    /// Start a request.
    pub fn new() -> Self {
        Self::default()
    }
    /// Set person detection.
    pub fn person_detection(mut self, value: FeatureOptions) -> Self {
        self.person_detection = Some(value);
        self
    }
    /// Set face detection.
    pub fn face_detection(mut self, value: FaceDetectionOptions) -> Self {
        self.face_detection = Some(value);
        self
    }
}

/// Add missing detections to a retained image.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ClassifyFeatures {
    /// Stored image to process.
    #[serde(skip_serializing)]
    pub asset_id: String,
    /// Person detection, face detection or both.
    pub features: DetectionFeatures,
}
impl ClassifyFeatures {
    /// Request missing detections without repeating moderation.
    pub fn new(asset_id: impl Into<String>, features: DetectionFeatures) -> Self {
        Self {
            asset_id: asset_id.into(),
            features,
        }
    }
}

/// Moves an asset.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct MoveAsset {
    /// The asset ID.
    #[serde(skip_serializing)]
    pub asset_id: String,
    /// The destination folder; `None`, without a `folder`, is the project's root.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder_id: Option<String>,
    /// The destination folder, by its path from the project's root, instead of `folder_id`. With
    /// `create_if_missing`, the folders that don't exist yet are created, which needs
    /// `folders:create`; without it, a missing folder is refused with `folder/not-found`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<UploadFolder>,
}
impl MoveAsset {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            asset_id: Default::default(),
            folder_id: Default::default(),
            folder: Default::default(),
        }
    }
}
impl MoveAsset {
    /// Options with `asset_id`; set the rest with the methods below.
    pub fn new(asset_id: impl Into<String>) -> Self {
        Self {
            asset_id: asset_id.into(),
            folder_id: Default::default(),
            folder: Default::default(),
        }
    }
    /// The destination folder.
    pub fn folder_id(mut self, value: impl Into<String>) -> Self {
        self.folder_id = Some(value.into());
        self
    }
    /// The destination folder, by its path from the project's root, instead of `folder_id`. With
    /// `create_if_missing`, the folders that don't exist yet are created, which needs
    /// `folders:create`; without it, a missing folder is refused with `folder/not-found`.
    pub fn folder(mut self, value: impl Into<UploadFolder>) -> Self {
        self.folder = Some(value.into());
        self
    }
}

/// What [`crate::AssetsClient::batch`] does to every asset.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AssetBatchOperation {
    /// Deletes each asset with its child assets, as [`crate::AssetsClient::delete`] does: into
    /// the trash, or for good when the project keeps no trash. An asset already in the trash is
    /// not found.
    Delete,
    /// Deletes each asset with its child assets for good at once, from the trash or not, as
    /// [`crate::AssetsClient::delete`] with [`DeleteAsset::permanent`] does. Needs the
    /// `assets:trash` permission too.
    DeletePermanently,
    /// Restores each asset in the trash with its child assets; assets that aren't in the trash
    /// are skipped.
    Restore,
    /// Removes each asset's stored content and keeps the record, metadata and report.
    RemoveContent,
    /// Adds [`BatchAssets::tags`] to each asset's tags.
    AddTags,
    /// Removes [`BatchAssets::tags`] from each asset's tags.
    RemoveTags,
    /// Moves each asset to [`BatchAssets::folder_id`], or to the project root.
    Move,
    /// Changes each asset's CDN visibility to [`BatchAssets::visibility`].
    SetVisibility,
    /// Sets each of [`BatchAssets::metadata`] by ID on each asset; a `null` value removes it.
    UpdateMetadata,
    /// Has each asset not yet described ask for automatic tagging, as an upload with automatic
    /// tagging on does: its `auto_tagging_status` becomes `pending`, and it is tagged once it is
    /// decided. Child assets and assets already described are left as they are.
    AutoTag,
}
impl AssetBatchOperation {
    /// The wire value.
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Delete => "delete",
            Self::DeletePermanently => "delete-permanently",
            Self::Restore => "restore",
            Self::RemoveContent => "remove-content",
            Self::AddTags => "add-tags",
            Self::RemoveTags => "remove-tags",
            Self::Move => "move",
            Self::SetVisibility => "set-visibility",
            Self::UpdateMetadata => "update-metadata",
            Self::AutoTag => "auto-tag",
        }
    }
}
impl fmt::Display for AssetBatchOperation {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Runs one operation on up to 500 assets in one request. `tags` goes with
/// [`AssetBatchOperation::AddTags`] and [`AssetBatchOperation::RemoveTags`], `folder_id` with
/// [`AssetBatchOperation::Move`], `visibility` with [`AssetBatchOperation::SetVisibility`], and
/// `metadata` with [`AssetBatchOperation::UpdateMetadata`]; each of those operations requires its
/// own and every operation refuses the others.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct BatchAssets {
    /// IDs of 1 to 500 assets in the project.
    pub asset_ids: Vec<String>,
    /// What to do to every asset.
    pub operation: AssetBatchOperation,
    /// The 1 to 50 tags to add or remove.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
    /// The folder to move the assets to; [`Patch::Null`] moves them to the project root.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub folder_id: Patch<String>,
    /// Visibility to apply for [`AssetBatchOperation::SetVisibility`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visibility: Option<Visibility>,
    /// The 1 to 100 metadata entries to set by ID; a `null` value removes that key.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metadata: Option<Map<String, Value>>,
}
impl BatchAssets {
    /// Options with `asset_ids`, `operation`; set the rest with the methods below.
    pub fn new(
        asset_ids: impl Into<Vec<String>>,
        operation: impl Into<AssetBatchOperation>,
    ) -> Self {
        Self {
            asset_ids: asset_ids.into(),
            operation: operation.into(),
            tags: None,
            folder_id: Patch::Missing,
            visibility: None,
            metadata: None,
        }
    }
    /// The tags to add or remove.
    pub fn tags(mut self, value: impl Into<Vec<String>>) -> Self {
        self.tags = Some(value.into());
        self
    }
    /// The folder to move the assets to.
    pub fn folder_id(mut self, value: impl Into<String>) -> Self {
        self.folder_id = Patch::Value(value.into());
        self
    }
    /// Moves the assets to the project root: sends `folderId: null`.
    pub fn clear_folder_id(mut self) -> Self {
        self.folder_id = Patch::Null;
        self
    }
    /// Visibility to apply for [`AssetBatchOperation::SetVisibility`].
    pub fn visibility(mut self, value: impl Into<Visibility>) -> Self {
        self.visibility = Some(value.into());
        self
    }
    /// The metadata entries to set by ID; a `null` value removes that key.
    pub fn metadata(mut self, value: impl Into<Map<String, Value>>) -> Self {
        self.metadata = Some(value.into());
        self
    }
}

string_enum! {
    /// Where a batch operation stands when [`crate::AssetsClient::batch`] returns.
    AssetBatchStatus {
        /// The operation is queued and runs in the background.
        Queued = "queued",
    }
}

/// The response of [`crate::AssetsClient::batch`]: the operation is queued. Follow it in the
/// events feed: each `asset.trashed`, `asset.deleted`, `asset.restored` or
/// `asset.content-removed` event it records carries a `batch-id` fact naming `batch_id`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct BatchAssetsResponse {
    /// The operation's ID (`batch_` and 20 base62 characters).
    pub batch_id: String,
    /// `Queued`.
    pub status: AssetBatchStatus,
    /// How many distinct assets the operation covers.
    pub asset_count: u32,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<BatchAssetsResponse, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl BatchAssetsResponse {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for BatchAssetsResponse {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// The response of [`crate::AssetsClient::delete`]: the asset in the trash, or `None` once it
/// is deleted for good.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DeleteAssetResult {
    /// The trashed asset, with `trashed_at` set, or `None` once it is deleted for good.
    #[serde(default)]
    pub asset: Option<Asset>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<DeleteAssetResult, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl DeleteAssetResult {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for DeleteAssetResult {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// A later part of a multipart upload.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UploadPart {
    /// The asset returned when the upload started.
    pub asset_id: String,
    /// The part, with `part_number` set.
    pub part: Content,
    /// The SHA-256 checksum of the part's bytes, in hexadecimal: CalmLens refuses bytes that don't have it
    /// (`upload/checksum-mismatch`). Not for plain text.
    #[serde(default)]
    pub sha256: Option<String>,
    /// Whether the final part waits for the decision (`true`) or returns with the asset
    /// `queued` (`false`), overriding the choice saved when the upload started (`classify`
    /// waits, `create` doesn't).
    #[serde(default)]
    pub wait: Option<bool>,
    /// The `Idempotency-Key` for this part. The SDK generates one when it is `None`.
    #[serde(default)]
    pub idempotency_key: Option<String>,
}
impl UploadPart {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            asset_id: Default::default(),
            part: Default::default(),
            sha256: Default::default(),
            wait: Default::default(),
            idempotency_key: Default::default(),
        }
    }
}
impl UploadPart {
    /// Options with `asset_id`, `part`; set the rest with the methods below.
    pub fn new(asset_id: impl Into<String>, part: impl Into<Content>) -> Self {
        Self {
            asset_id: asset_id.into(),
            part: part.into(),
            sha256: Default::default(),
            wait: Default::default(),
            idempotency_key: Default::default(),
        }
    }
    /// The SHA-256 checksum of the part's bytes, in hexadecimal: CalmLens refuses bytes that don't have it
    /// (`upload/checksum-mismatch`). Not for plain text.
    pub fn sha256(mut self, value: impl Into<String>) -> Self {
        self.sha256 = Some(value.into());
        self
    }
    /// Whether the final part waits for the decision (`true`) or returns with the asset
    /// `queued` (`false`), overriding the choice saved when the upload started (`classify`
    /// waits, `create` doesn't).
    pub fn wait(mut self, value: bool) -> Self {
        self.wait = Some(value);
        self
    }
    /// The `Idempotency-Key` for this part. The SDK generates one when it is `None`.
    pub fn idempotency_key(mut self, value: impl Into<String>) -> Self {
        self.idempotency_key = Some(value.into());
        self
    }
}

/// Options for [`CdnClient::sign_asset_url`](crate::CdnClient::sign_asset_url). Name the asset by
/// exactly one of `asset_id` and `external_id`.
///
/// `transform` and `viewer_claims` aren't part of the grant: they are appended to the signed URL
/// exactly as [`CdnClient::get_asset_url`](crate::CdnClient::get_asset_url) appends them, and can
/// be changed later without signing again.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SignAssetUrlOptions {
    /// The project; defaults to the client's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    /// The asset ID.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset_id: Option<String>,
    /// The external ID the asset was uploaded with.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub external_id: Option<String>,
    /// The lifetime in whole seconds, from 1 to
    /// [`MAX_SIGNED_URL_EXPIRES_IN`](crate::MAX_SIGNED_URL_EXPIRES_IN); defaults to
    /// [`DEFAULT_SIGNED_URL_EXPIRES_IN`](crate::DEFAULT_SIGNED_URL_EXPIRES_IN).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_in: Option<u64>,
    /// The resource the URL is signed for, and ends in; defaults to [`CdnResource::Rendered`].
    /// Only a URL signed for the original serves the exact upload; any other refuses it with
    /// `signed-url/not-granted`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resource: Option<CdnResource>,
    /// A lens identifier, for the rendered, preview, HLS or DASH resource (any other is
    /// `sdk/invalid-argument`). The grant then serves only that lens's `rendered` and `preview`
    /// files and its stream, with its overlays drawn: not the clean image, another lens or the original.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lens: Option<String>,
    /// A transform, for the rendered or preview resource: a selector such as `width=320` or
    /// structured options.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transform: Option<CdnTransform>,
    /// The viewer's region and age confirmation, appended to the URL.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub viewer_claims: Option<ViewerClaims>,
}
impl SignAssetUrlOptions {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The project; defaults to the client's.
    pub fn project_id(mut self, value: impl Into<String>) -> Self {
        self.project_id = Some(value.into());
        self
    }
    /// The asset ID.
    pub fn asset_id(mut self, value: impl Into<String>) -> Self {
        self.asset_id = Some(value.into());
        self
    }
    /// The external ID the asset was uploaded with.
    pub fn external_id(mut self, value: impl Into<String>) -> Self {
        self.external_id = Some(value.into());
        self
    }
    /// The lifetime in whole seconds, from 1 to
    /// [`MAX_SIGNED_URL_EXPIRES_IN`](crate::MAX_SIGNED_URL_EXPIRES_IN); defaults to
    /// [`DEFAULT_SIGNED_URL_EXPIRES_IN`](crate::DEFAULT_SIGNED_URL_EXPIRES_IN).
    pub fn expires_in(mut self, value: u64) -> Self {
        self.expires_in = Some(value);
        self
    }
    /// The resource the URL is signed for, and ends in; defaults to [`CdnResource::Rendered`].
    /// Only a URL signed for the original serves the exact upload.
    pub fn resource(mut self, value: impl Into<CdnResource>) -> Self {
        self.resource = Some(value.into());
        self
    }
    /// A lens identifier, for the rendered or preview resource.
    pub fn lens(mut self, value: impl Into<String>) -> Self {
        self.lens = Some(value.into());
        self
    }
    /// A transform, for the rendered or preview resource: a selector such as `width=320` or
    /// structured options.
    pub fn transform(mut self, value: impl Into<CdnTransform>) -> Self {
        self.transform = Some(value.into());
        self
    }
    /// The viewer's region and age confirmation, appended to the URL.
    pub fn viewer_claims(mut self, value: impl Into<ViewerClaims>) -> Self {
        self.viewer_claims = Some(value.into());
        self
    }
}

/// Options for [`CdnClient::get_asset_info`](crate::CdnClient::get_asset_info).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct GetAssetInfoOptions {
    /// The viewer claims to read the info for; `None` keeps those the URL carries.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub viewer_claims: Option<ViewerClaims>,
}
impl GetAssetInfoOptions {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The viewer claims to read the info for; `None` keeps those the URL carries.
    pub fn viewer_claims(mut self, value: impl Into<ViewerClaims>) -> Self {
        self.viewer_claims = Some(value.into());
        self
    }
}

/// Options for creating a folder.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CreateFolder {
    /// The name, unique among folders with the same parent.
    pub name: String,
    /// The parent folder, or the project root when missing or null.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub parent_id: Patch<String>,
}
impl CreateFolder {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            name: Default::default(),
            parent_id: Default::default(),
        }
    }
}
impl CreateFolder {
    /// Options with `name`; set the rest with the methods below.
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            parent_id: Default::default(),
        }
    }
    /// The parent folder, or the project root when missing or null.
    pub fn parent_id(mut self, value: impl Into<String>) -> Self {
        self.parent_id = Patch::Value(value.into());
        self
    }
    /// Clears `parent_id`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_parent_id(mut self) -> Self {
        self.parent_id = Patch::Null;
        self
    }
}

/// Changes to a folder.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpdateFolder {
    /// The folder ID.
    #[serde(skip_serializing)]
    pub folder_id: String,
    /// The new name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}
impl UpdateFolder {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            folder_id: Default::default(),
            name: Default::default(),
        }
    }
}
impl UpdateFolder {
    /// Options with `folder_id`; set the rest with the methods below.
    pub fn new(folder_id: impl Into<String>) -> Self {
        Self {
            folder_id: folder_id.into(),
            name: Default::default(),
        }
    }
    /// The new name.
    pub fn name(mut self, value: impl Into<String>) -> Self {
        self.name = Some(value.into());
        self
    }
}

/// Moves a folder under another, or to the project root with `parent_id: None`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct MoveFolder {
    /// The folder ID.
    #[serde(skip_serializing)]
    pub folder_id: String,
    /// The new parent.
    pub parent_id: Option<String>,
}
impl MoveFolder {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            folder_id: Default::default(),
            parent_id: Default::default(),
        }
    }
}
impl MoveFolder {
    /// Options with `folder_id`; set the rest with the methods below.
    pub fn new(folder_id: impl Into<String>) -> Self {
        Self {
            folder_id: folder_id.into(),
            parent_id: Default::default(),
        }
    }
    /// The new parent.
    pub fn parent_id(mut self, value: impl Into<String>) -> Self {
        self.parent_id = Some(value.into());
        self
    }
}

/// Options for one page of the events feed. A cursor belongs to the filters it was issued with,
/// so pass the same `types` and `asset_id` with each `cursor`; other filters fail with
/// `cursor/invalid`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListEvents {
    /// A previous page's `next_cursor`. Without it, the page is empty and its `next_cursor`
    /// marks now.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Events per page, 1 to 100 (the API's default is 50).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
    /// Only events of these types. Sent as one comma-separated value; an empty list sends none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub types: Option<Vec<EventType>>,
    /// Only events about this asset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset_id: Option<String>,
    /// Start from the events created at or after this time, in Unix milliseconds, instead of
    /// from now: the first page lists them, oldest first. Events are kept 90 days, so `0` reads
    /// every event still kept. Send it in place of `cursor` (the API refuses both together with
    /// a validation error), then continue with each `next_cursor`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub since: Option<u64>,
}
impl ListEvents {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// A previous page's `next_cursor`. Without it, the page is empty and its `next_cursor`
    /// marks now.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Events per page, 1 to 100 (the API's default is 50).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
    /// Only events of these types. Sent as one comma-separated value; an empty list sends none.
    pub fn types(mut self, value: impl Into<Vec<EventType>>) -> Self {
        self.types = Some(value.into());
        self
    }
    /// Only events about this asset.
    pub fn asset_id(mut self, value: impl Into<String>) -> Self {
        self.asset_id = Some(value.into());
        self
    }
    /// Start from the events created at or after this time, in Unix milliseconds (`0` reads
    /// every event still kept), instead of from now. Send it in place of `cursor`.
    pub fn since(mut self, value: u64) -> Self {
        self.since = Some(value);
        self
    }
}

/// A named lens definition, for [`LensesClient::ensure`](crate::LensesClient::ensure)
/// and [`LensesClient::create`](crate::LensesClient::create).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct LensDefinition {
    /// The lens identifier used in CDN URLs as `@identifier`.
    pub identifier: String,
    /// The display name.
    pub name: String,
    /// A description.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub description: Patch<String>,
    /// The asset type the lens applies to.
    #[serde(rename = "type")]
    pub lens_type: LensType,
    /// Whether the CDN serves the lens. Defaults to `true`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active: Option<bool>,
    /// Whether to render each image through the lens as soon as it is uploaded and allowed. At
    /// most five lenses per project do this, the oldest first. Left out, it stays as it is: off
    /// for a new lens.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub render_on_upload: Option<bool>,
    /// The image transform options the lens applies.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub transform: Patch<ImageTransformOptions>,
}
impl LensDefinition {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            identifier: Default::default(),
            name: Default::default(),
            description: Default::default(),
            lens_type: Default::default(),
            active: Default::default(),
            render_on_upload: Default::default(),
            transform: Default::default(),
        }
    }
}
impl LensDefinition {
    /// Options with `identifier`, `name`, `lens_type`; set the rest with the methods below.
    pub fn new(
        identifier: impl Into<String>,
        name: impl Into<String>,
        lens_type: impl Into<LensType>,
    ) -> Self {
        Self {
            identifier: identifier.into(),
            name: name.into(),
            lens_type: lens_type.into(),
            description: Default::default(),
            active: Default::default(),
            render_on_upload: Default::default(),
            transform: Default::default(),
        }
    }
    /// A description.
    pub fn description(mut self, value: impl Into<String>) -> Self {
        self.description = Patch::Value(value.into());
        self
    }
    /// Clears `description`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_description(mut self) -> Self {
        self.description = Patch::Null;
        self
    }
    /// Whether the CDN serves the lens. Defaults to `true`.
    pub fn active(mut self, value: bool) -> Self {
        self.active = Some(value);
        self
    }
    /// Whether to render each image through the lens as soon as it is uploaded and allowed. At
    /// most five lenses per project do this, the oldest first. Left out, it stays as it is: off
    /// for a new lens.
    pub fn render_on_upload(mut self, value: bool) -> Self {
        self.render_on_upload = Some(value);
        self
    }
    /// The image transform options the lens applies.
    pub fn transform(mut self, value: impl Into<ImageTransformOptions>) -> Self {
        self.transform = Patch::Value(value.into());
        self
    }
    /// Clears `transform`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_transform(mut self) -> Self {
        self.transform = Patch::Null;
        self
    }
}

/// Options for one page of the project's lenses.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListLenses {
    /// The previous page's `next_cursor`; omit for the first page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Lenses per page, 1 to 100 (the API's default is 50).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
    /// The sort: `createdAt` and `id`, comma-separated, each descending when prefixed with `-`,
    /// such as `createdAt`. Newest first by default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort: Option<String>,
}
impl ListLenses {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The previous page's `next_cursor`; omit for the first page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Lenses per page, 1 to 100 (the API's default is 50).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
    /// The sort: `createdAt` and `id`, comma-separated, each descending when prefixed with `-`,
    /// such as `createdAt`. Newest first by default.
    pub fn sort(mut self, value: impl Into<String>) -> Self {
        self.sort = Some(value.into());
        self
    }
}

/// Identifies a lens.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct LensId {
    /// The lens ID.
    pub lens_id: String,
}
impl LensId {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            lens_id: Default::default(),
        }
    }
}
impl LensId {}
impl From<&str> for LensId {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for LensId {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for LensId {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}
impl LensId {
    /// Identifies lens `lens_id`.
    pub fn new(lens_id: impl Into<String>) -> Self {
        Self {
            lens_id: lens_id.into(),
        }
    }
}

/// Changes to a lens; `None` and [`Patch::Missing`] fields are left unchanged. Its identifier
/// can't change.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpdateLens {
    /// The lens ID.
    #[serde(skip_serializing)]
    pub lens_id: String,
    /// The new display name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// The description.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub description: Patch<String>,
    /// The asset type the lens applies to.
    #[serde(default, rename = "type", skip_serializing_if = "Option::is_none")]
    pub lens_type: Option<LensType>,
    /// Whether the CDN serves the lens.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active: Option<bool>,
    /// Whether to render each image through the lens as soon as it is uploaded and allowed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub render_on_upload: Option<bool>,
    /// The image transform options; the CDN serves the new transform from then on.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub transform: Patch<ImageTransformOptions>,
}
impl UpdateLens {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            lens_id: Default::default(),
            name: Default::default(),
            description: Default::default(),
            lens_type: Default::default(),
            active: Default::default(),
            render_on_upload: Default::default(),
            transform: Default::default(),
        }
    }
}
impl UpdateLens {
    /// The new display name.
    pub fn name(mut self, value: impl Into<String>) -> Self {
        self.name = Some(value.into());
        self
    }
    /// The description.
    pub fn description(mut self, value: impl Into<String>) -> Self {
        self.description = Patch::Value(value.into());
        self
    }
    /// Clears `description`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_description(mut self) -> Self {
        self.description = Patch::Null;
        self
    }
    /// The asset type the lens applies to.
    pub fn lens_type(mut self, value: impl Into<LensType>) -> Self {
        self.lens_type = Some(value.into());
        self
    }
    /// Whether the CDN serves the lens.
    pub fn active(mut self, value: bool) -> Self {
        self.active = Some(value);
        self
    }
    /// Whether to render each image through the lens as soon as it is uploaded and allowed.
    pub fn render_on_upload(mut self, value: bool) -> Self {
        self.render_on_upload = Some(value);
        self
    }
    /// The image transform options; the CDN serves the new transform from then on.
    pub fn transform(mut self, value: impl Into<ImageTransformOptions>) -> Self {
        self.transform = Patch::Value(value.into());
        self
    }
    /// Clears `transform`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_transform(mut self) -> Self {
        self.transform = Patch::Null;
        self
    }
}
impl UpdateLens {
    /// Changes nothing yet to lens `lens_id`.
    pub fn new(lens_id: impl Into<String>) -> Self {
        Self {
            lens_id: lens_id.into(),
            ..Self::blank()
        }
    }
}

/// A page of the project's lenses.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct LensPage {
    /// The lenses on this page.
    #[serde(default)]
    pub items: Vec<Lens>,
    /// The cursor for the next page, or None.
    #[serde(default)]
    pub next_cursor: Option<String>,
    /// Whether another page follows.
    pub has_more: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<LensPage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl LensPage {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for LensPage {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// Options for [`LensesClient::ensure`](crate::LensesClient::ensure).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct EnsureLenses {
    /// The lenses, returned in the same order.
    pub lenses: Vec<LensDefinition>,
}
impl EnsureLenses {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            lenses: Default::default(),
        }
    }
}
impl EnsureLenses {
    /// Options with `lenses`; set the rest with the methods below.
    pub fn new(lenses: impl Into<Vec<LensDefinition>>) -> Self {
        Self {
            lenses: lenses.into(),
        }
    }
}

/// A resource beneath an asset URL, for
/// [`CdnClient::get_asset_url`](crate::CdnClient::get_asset_url) and
/// [`CdnClient::serve`](crate::CdnClient::serve). Name the asset by exactly one of `asset_id` and
/// `external_id`.
///
/// The resource defaults to [`CdnResource::Rendered`]. `Rendered` and `Preview` take a `lens` or
/// `transform`, and `Clip` takes a `transform` (which always requires signing with
/// [`CdnClient::sign_transform_url`](crate::CdnClient::sign_transform_url)).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CdnRequest {
    /// The project; defaults to the client's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    /// The asset ID.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset_id: Option<String>,
    /// The external ID the asset was uploaded with, sent as `ext:` and the URL-encoded ID.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub external_id: Option<String>,
    /// The resource beneath the asset URL; defaults to [`CdnResource::Rendered`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resource: Option<CdnResource>,
    /// A lens identifier.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lens: Option<String>,
    /// A transform: a selector such as `width=320` or structured options.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transform: Option<CdnTransform>,
    /// The viewer's region and age confirmation, appended as the `viewerClaims` query, leaving out
    /// the defaults (no region, age not confirmed). They are assertions from your app; CalmLens
    /// doesn't verify them.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub viewer_claims: Option<ViewerClaims>,
    /// The HTTP method and headers [`CdnClient::serve`](crate::CdnClient::serve) sends, e.g.
    /// `HEAD` or a `Range` header.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub init: Option<HttpOptions>,
}
impl CdnRequest {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The project; defaults to the client's.
    pub fn project_id(mut self, value: impl Into<String>) -> Self {
        self.project_id = Some(value.into());
        self
    }
    /// The asset ID.
    pub fn asset_id(mut self, value: impl Into<String>) -> Self {
        self.asset_id = Some(value.into());
        self
    }
    /// The external ID the asset was uploaded with, sent as `ext:` and the URL-encoded ID.
    pub fn external_id(mut self, value: impl Into<String>) -> Self {
        self.external_id = Some(value.into());
        self
    }
    /// A lens identifier.
    pub fn lens(mut self, value: impl Into<String>) -> Self {
        self.lens = Some(value.into());
        self
    }
    /// A transform: a selector such as `width=320` or structured options.
    pub fn transform(mut self, value: impl Into<CdnTransform>) -> Self {
        self.transform = Some(value.into());
        self
    }
    /// The viewer's region and age confirmation, appended as the `viewerClaims` query, leaving out
    /// the defaults (no region, age not confirmed). They are assertions from your app; CalmLens
    /// doesn't verify them.
    pub fn viewer_claims(mut self, value: impl Into<ViewerClaims>) -> Self {
        self.viewer_claims = Some(value.into());
        self
    }
    /// The HTTP method and headers [`CdnClient::serve`](crate::CdnClient::serve) sends, e.g.
    /// `HEAD` or a `Range` header.
    pub fn init(mut self, value: impl Into<HttpOptions>) -> Self {
        self.init = Some(value.into());
        self
    }
}
impl CdnRequest {
    /// A request for the asset with this ID.
    pub fn asset(asset_id: impl Into<String>) -> Self {
        Self {
            asset_id: Some(asset_id.into()),
            ..Self::default()
        }
    }
    /// A request for the asset uploaded with this external ID.
    pub fn external(external_id: impl Into<String>) -> Self {
        Self {
            external_id: Some(external_id.into()),
            ..Self::default()
        }
    }
    /// This request for `resource`.
    pub fn resource(mut self, resource: impl Into<CdnResource>) -> Self {
        self.resource = Some(resource.into());
        self
    }
}

/// HTTP method and headers for a CDN request. The SDK always sends its own API key.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct HttpOptions {
    /// The method; defaults to `GET`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub method: Option<String>,
    /// Extra request headers.
    #[serde(default)]
    pub headers: HashMap<String, String>,
}
impl HttpOptions {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The method; defaults to `GET`.
    pub fn method(mut self, value: impl Into<String>) -> Self {
        self.method = Some(value.into());
        self
    }
    /// Extra request headers.
    pub fn headers(mut self, value: impl Into<HashMap<String, String>>) -> Self {
        self.headers = value.into();
        self
    }
}

/// An asset.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct Asset {
    /// Effective action and age assurance for the requested viewer country.

    /// The asset ID.
    pub id: String,
    /// The owning project.
    pub project_id: String,
    /// The parent asset: the bundle a sub-asset belongs to, or the asset CalmLens extracted this
    /// child from during processing.
    #[serde(default)]
    pub parent_id: Option<String>,
    /// The pages of the parent document a child shows, numbered from 1; empty when its page isn't
    /// known or it has no parent document.
    #[serde(default)]
    pub parent_pages: Vec<u32>,
    /// The folder, or `None` at the project root.
    #[serde(default)]
    pub folder_id: Option<String>,
    /// The uploader the asset was uploaded through.
    #[serde(default)]
    pub uploader_id: Option<String>,
    /// The moderation policy chosen for this upload or in its token; `None` when the uploader's or
    /// the project's applies.
    #[serde(default)]
    pub policy_id: Option<String>,
    /// Milliseconds since the Unix epoch.
    pub created_at: u64,
    /// Milliseconds since the Unix epoch.
    #[serde(default)]
    pub updated_at: Option<u64>,
    /// The asset type (`type` on the wire).
    #[serde(rename = "type")]
    pub asset_type: AssetType,
    /// The name.
    pub name: String,
    /// Your ID for the asset.
    #[serde(default)]
    pub external_id: Option<String>,
    /// The external ID of the asset's version chain while it doesn't hold `external_id`: an
    /// upload with `overwrite` waiting for approval, or an earlier version it replaced.
    #[serde(default)]
    pub version_external_id: Option<String>,
    /// The earlier version this asset replaced through an upload with `overwrite`.
    #[serde(default)]
    pub previous_asset_id: Option<String>,
    /// The newer version that replaced this asset. A replaced asset isn't listed.
    #[serde(default)]
    pub replaced_by_asset_id: Option<String>,
    /// When the asset was moved into the project's trash (milliseconds since the Unix epoch), or
    /// `None` when it isn't in the trash.
    #[serde(default)]
    pub trashed_at: Option<u64>,
    /// A link to the asset in your system.
    #[serde(default)]
    pub external_url: Option<String>,
    /// Metadata entries by field ID; empty when there are none.
    #[serde(default)]
    pub metadata: Map<String, Value>,
    /// Your identifier for who wrote the content.
    #[serde(default)]
    pub author_id: Option<String>,
    /// The earlier posts CalmLens used, oldest first, with any it couldn't find; `None` without
    /// context and once the content is removed.
    #[serde(default)]
    pub context: Option<UsedModerationContext>,
    /// Tags; empty when there are none.
    #[serde(default)]
    pub tags: Vec<String>,
    /// Tags automatic tagging gave the asset, kept apart from your own `tags`. Empty until it
    /// runs, when it is off, and while the asset's content is withheld.
    #[serde(default)]
    pub auto_tags: Vec<String>,
    /// A short description of the asset for people who can't see or hear it, written by
    /// automatic tagging or set by you. `None` when there is none and while the content is
    /// withheld.
    #[serde(default)]
    pub alt_text: Option<String>,
    /// Where automatic tagging is, when the asset asks for it; `None` when automatic tagging is
    /// off for the asset.
    #[serde(default)]
    pub auto_tagging_status: Option<AutoTaggingStatus>,
    /// CDN visibility.
    pub visibility: Visibility,
    /// A bundle's state; `None` for any other asset.
    #[serde(default)]
    pub bundle: Option<AssetBundle>,
    /// Where the asset is in the pipeline.
    pub upload: AssetUpload,
    /// Classification progress, the moderation status and report.
    pub classification: AssetClassification,
    /// Whether CalmLens holds the content, and its details.
    pub content: AssetContent,
    /// The author's status when the upload arrived, only on the asset an upload returns when it
    /// named an `author_id`; `None` otherwise. Refuse new content from `Suspended` or `Banned`
    /// authors in your app.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<UploadAuthor>,
    /// The [`sequence`](EventResource::sequence) in the `resource` of the asset's latest event
    /// when it was read, or 0 before its first. An event about the asset with a higher
    /// `resource.sequence` happened after this state; one with an equal or lower one is
    /// reflected in it.
    pub sequence: u64,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<Asset, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl Asset {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for Asset {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}
impl Asset {
    /// An asset with `id`, classification status `processing` and moderation status `moderation`,
    /// e.g. for a mock response.
    pub fn new(
        id: impl Into<String>,
        processing: AssetClassificationStatus,
        moderation: Option<AssetModerationDecision>,
    ) -> Self {
        Self {
            id: id.into(),
            upload: AssetUpload {
                status: "completed".into(),
                ..AssetUpload::default()
            },
            classification: AssetClassification {
                status: processing,
                moderation: AssetModeration {
                    decision: moderation,
                    ..AssetModeration::default()
                },
                ..AssetClassification::default()
            },
            ..Self::default()
        }
    }
    /// Whether the asset is settled: its classification status is `completed` (moderation
    /// decided it) or `failed`. A `queued` or `processing` asset is not, even when a reviewer has
    /// already decided it.
    pub fn is_decided(&self) -> bool {
        matches!(
            self.classification.status,
            AssetClassificationStatus::Completed | AssetClassificationStatus::Failed
        )
    }
}

string_enum! {
    /// Whether an asset's content has been received.
    AssetUploadStatus {
        /// Parts of a multipart upload are still being received.
        Uploading = "uploading",
        /// All content was received.
        Completed = "completed",
    }
}

/// Source upload progress.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetUpload {
    /// Classification or upload progress.
    pub status: AssetUploadStatus,
    /// When the state last changed, in milliseconds since the Unix epoch.
    #[serde(default)]
    pub updated_at: Option<u64>,
    /// Number of multipart parts received; absent for other uploads.
    #[serde(default)]
    pub parts_received: Option<u32>,
    /// When an unfinished multipart upload stops taking parts, in milliseconds since the Unix
    /// epoch; absent for other uploads.
    #[serde(default)]
    pub expires_at: Option<u64>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetUpload, _>")]
    pub extra: HashMap<String, Value>,
}

/// A bundle's state ([`Asset::bundle`]).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetBundle {
    /// Whether the bundle still takes sub-assets.
    pub status: BundleStatus,
    /// When an open bundle expires unless it is completed, in milliseconds since the Unix epoch.
    pub expires_at: u64,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetBundle, _>")]
    pub extra: HashMap<String, Value>,
}

/// Classification progress and capability results.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetClassification {
    /// Classification or upload progress.
    pub status: AssetClassificationStatus,
    /// Why processing failed, while `status` is `failed`; otherwise `None`.
    #[serde(default)]
    pub failure_reason: Option<AssetFailureReason>,
    /// When the state last changed, in milliseconds since the Unix epoch.
    #[serde(default)]
    pub updated_at: Option<u64>,
    /// When classification completed, in milliseconds since the Unix epoch.
    #[serde(default)]
    pub completed_at: Option<u64>,
    /// How many sections of a long audio or video asset have been analysed; `None` for assets
    /// analysed in one pass.
    #[serde(default)]
    pub progress: Option<AssetClassificationProgress>,
    /// Whether the results came from one of the project's test inputs rather than analysing the
    /// content. Never use test results, such as age ranges, for real decisions.
    pub test_input: bool,
    /// Content-safety findings and the decision in force.
    pub moderation: AssetModeration,
    /// Person detections when requested; `None` until the feature has run.
    #[serde(default)]
    pub person_detection: Option<PersonDetectionResult>,
    /// Face detections when requested; `None` until the feature has run.
    #[serde(default)]
    pub face_detection: Option<FaceDetectionResult>,
    /// Links and QR codes found; `None` until link detection has run.
    #[serde(default)]
    pub link_detection: Option<LinkDetectionResult>,
    /// AI-generation provenance when requested.
    #[serde(default)]
    pub ai_generated_detection: Option<AiGeneratedDetectionResult>,
    /// What OCR found in an image when requested; `None` until it has run.
    #[serde(default)]
    pub ocr: Option<OcrResult>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetClassification, _>")]
    pub extra: HashMap<String, Value>,
}

/// How far the analysis of a long audio or video asset, done in sections, has got.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetClassificationProgress {
    /// The sections analysed so far.
    pub completed_sections: u32,
    /// The sections in all.
    pub total_sections: u32,
    /// Fields this SDK version does not know.
    #[serde(
        flatten,
        deserialize_with = "extra_fields::<AssetClassificationProgress, _>"
    )]
    pub extra: HashMap<String, Value>,
}

string_enum! {
    /// What an [`AssetHistoryEntry`] records.
    AssetHistoryEntryType {
        /// The automated decision. It is the first entry once moderation decides.
        Moderated = "moderated",
        /// The asset joined the human review queue.
        ReviewRequested = "review-requested",
        /// Your app reported the asset with
        /// [`AssetsClient::request_review`](crate::AssetsClient::request_review).
        Reported = "reported",
        /// A reviewer's decision, from the portal, the API or an appeal.
        Decided = "decided",
        /// The asset's stored content was deleted.
        ContentRemoved = "content-removed",
    }
}

string_enum! {
    /// Why an [`AssetHistoryEntry`] happened: for `review-requested`, why the asset joined the
    /// queue (`sampled`, `uncertain`, `reported`, `held` or `policy`); for `content-removed`, why the
    /// content was deleted (`policy` for a purge, `requested` on request); for `decided`, why the
    /// reviewer restricted it, one of [`DecisionReason`]'s values.
    AssetHistoryReason {
        /// Sampled by the project's sample rate.
        Sampled = "sampled",
        /// A category's policy score was close to the threshold, or its evidence was missing.
        Uncertain = "uncertain",
        /// Reported by the project's app.
        Reported = "reported",
        /// Held because the asset's author is watched.
        Held = "held",
        /// Purged, or sent for review because the policy sends content like it for review.
        Policy = "policy",
        /// Removed on request.
        Requested = "requested",
        /// Fake, such as a review by someone who wasn't a customer.
        Fake = "fake",
        /// Not about the subject.
        OffTopic = "off-topic",
        /// Posted before.
        Duplicate = "duplicate",
        /// Misleading.
        Misleading = "misleading",
        /// Removed for a legal reason.
        Legal = "legal",
        /// Another reason, which the note gives.
        Other = "other",
    }
}

string_enum! {
    /// Why a reviewer restricts an asset or post, when no moderation category says it.
    DecisionReason {
        /// Fake, such as a review by someone who wasn't a customer.
        Fake = "fake",
        /// Not about the subject.
        OffTopic = "off-topic",
        /// Posted before.
        Duplicate = "duplicate",
        /// Misleading.
        Misleading = "misleading",
        /// Removed for a legal reason.
        Legal = "legal",
        /// Another reason, which the note gives.
        Other = "other",
    }
}

/// Who did what an [`AssetHistoryEntry`] records, by name.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetHistoryActor {
    /// A `user` (or an assistant acting for one), an `api-key`, `automated` moderation or
    /// CalmLens itself (`system`); `type` on the wire.
    #[serde(rename = "type")]
    pub actor_type: ActorType,
    /// The user's or API key's ID; `None` for `automated` and `system`, and when it was not
    /// recorded.
    #[serde(default)]
    pub id: Option<String>,
    /// A member's display name or an API key's name, as it was then; `None` for `automated` and
    /// `system`.
    #[serde(default)]
    pub name: Option<String>,
}

/// Something that happened to an asset's moderation, as
/// [`AssetModeration::history`] lists it, oldest first. `entry_type` says which; each type sets
/// its own fields and leaves the others `None`:
///
/// - `moderated`: `decision`, `source` and `categories` (the flagged categories).
/// - `review-requested`: `review_id`, `reason` and `uncertain_categories`.
/// - `reported`: `review_id`, `note` and `reporter_id`.
/// - `decided`: `decision`, `previous_decision`, `applied`, `note`, `categories`, `review_id` and
///   `appeal_id`. A decision that changed the asset (`applied`) with a `decision` other than its
///   `previous_decision` overturned it.
/// - `content-removed`: `reason`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetHistoryEntry {
    /// What the entry records (`type` on the wire).
    #[serde(rename = "type")]
    pub entry_type: AssetHistoryEntryType,
    /// When it happened, in Unix milliseconds.
    pub at: u64,
    /// Who did it.
    pub actor: AssetHistoryActor,
    /// `moderated`: the automated decision; `decided`: the reviewer's decision.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decision: Option<AssetModerationDecision>,
    /// `decided`: the decision the reviewer judged, the asset's just before; `None` for an
    /// undecided asset and for decisions recorded before CalmLens kept it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous_decision: Option<AssetModerationDecision>,
    /// `decided`: whether it changed the asset's decision; `false` when the reviewer confirmed
    /// the decision, which is recorded without changing it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub applied: Option<bool>,
    /// `moderated`: what decided it, as [`AssetAutomatedModeration::source`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<ModerationSource>,
    /// `moderated`: the categories that decided it; `decided`: the categories the reviewer said
    /// the asset breaks (empty when they picked none).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub categories: Option<Vec<ClassificationCategory>>,
    /// `review-requested`: the categories that made the decision uncertain; empty for a sampled
    /// or reported asset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uncertain_categories: Option<Vec<ClassificationCategory>>,
    /// `review-requested` and `reported`: the queued review (`rev_…`); `decided`: the queued
    /// review the decision settled, if any.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review_id: Option<String>,
    /// `review-requested`: why the asset joined the queue; `content-removed`: why the content
    /// was deleted; `decided`: why the reviewer restricted the asset, when they gave a reason.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<AssetHistoryReason>,
    /// `reported`: the report's note; `decided`: the reviewer's note.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// `reported`: your identifier for who reported it, when the report gave one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reporter_id: Option<String>,
    /// `decided`: the appeal the decision resolved, if any.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub appeal_id: Option<String>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetHistoryEntry, _>")]
    pub extra: HashMap<String, Value>,
}
/// Writes each field of the entry's type, `null` when it is `None`, as the API sends it, and the
/// other fields only when set.
impl Serialize for AssetHistoryEntry {
    fn serialize<S: serde::Serializer>(
        &self,
        serializer: S,
    ) -> std::result::Result<S::Ok, S::Error> {
        use serde::ser::SerializeMap;
        let fields: &[&str] = match self.entry_type.as_str() {
            "moderated" => &["decision", "source", "categories"],
            "review-requested" => &["reviewId", "reason", "uncertainCategories"],
            "reported" => &["reviewId", "note", "reporterId"],
            "decided" => &[
                "decision",
                "previousDecision",
                "applied",
                "note",
                "categories",
                "reviewId",
                "appealId",
            ],
            "content-removed" => &["reason"],
            _ => &[],
        };
        let mut map = serializer.serialize_map(None)?;
        map.serialize_entry("type", &self.entry_type)?;
        map.serialize_entry("at", &self.at)?;
        map.serialize_entry("actor", &self.actor)?;
        macro_rules! field {
            ($name:literal, $value:expr) => {
                if $value.is_some() || fields.contains(&$name) {
                    map.serialize_entry($name, &$value)?;
                }
            };
        }
        field!("decision", self.decision);
        field!("previousDecision", self.previous_decision);
        field!("applied", self.applied);
        field!("source", self.source);
        field!("categories", self.categories);
        field!("uncertainCategories", self.uncertain_categories);
        field!("reviewId", self.review_id);
        field!("reason", self.reason);
        field!("note", self.note);
        field!("reporterId", self.reporter_id);
        field!("appealId", self.appeal_id);
        for (key, value) in &self.extra {
            map.serialize_entry(key, value)?;
        }
        map.end()
    }
}

string_enum! {
    /// Who made an asset's decision in force, [`AssetModeration::decided_by`].
    ModerationDecider {
        /// Automated moderation.
        Automated = "automated",
        /// A reviewer, from the portal, the API or an appeal.
        Reviewer = "reviewer",
    }
}

/// What automated moderation decided for an asset, [`AssetModeration::automated`].
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetAutomatedModeration {
    /// The status automated moderation decided. A reviewer's decision can change
    /// [`AssetModeration::decision`] without changing this.
    pub decision: AssetModerationDecision,
    /// What determined the automated status.
    #[serde(default)]
    pub source: Option<ModerationSource>,
    /// The policy that made the decision, as it was then.
    #[serde(default)]
    pub policy: Option<DecisionPolicy>,
    /// The mandatory rule that determined the status, when `source` is `mandatory-rule`.
    #[serde(default)]
    pub rule: Option<String>,
    /// Whether the saved decision has a complete explanation.
    #[serde(default)]
    pub explanation_complete: Option<bool>,
    /// Policy-adjusted category results.
    #[serde(default)]
    pub categories: Option<HashMap<ClassificationCategory, CategoryPolicyScore>>,
    /// The categories the automated decision applies for.
    #[serde(default)]
    pub flagged_categories: Vec<ClassificationCategory>,
    /// Fields this SDK version does not know.
    #[serde(
        flatten,
        deserialize_with = "extra_fields::<AssetAutomatedModeration, _>"
    )]
    pub extra: HashMap<String, Value>,
}

/// A reviewer's decision that applied to an asset, as its history entry records it,
/// [`AssetModeration::review`].
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetReviewDecision {
    /// The reviewer's decision.
    pub decision: AssetModerationDecision,
    /// The categories the reviewer said the asset breaks (empty when they picked none).
    #[serde(default)]
    pub categories: Vec<ClassificationCategory>,
    /// Why, when the reviewer gave a reason.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<DecisionReason>,
    /// The reviewer's note.
    #[serde(default)]
    pub note: Option<String>,
    /// When the reviewer decided, in Unix milliseconds.
    pub at: u64,
    /// Who decided.
    pub actor: AssetHistoryActor,
    /// The queued review the decision settled, if any.
    #[serde(default)]
    pub review_id: Option<String>,
    /// The appeal the decision resolved, if any.
    #[serde(default)]
    pub appeal_id: Option<String>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetReviewDecision, _>")]
    pub extra: HashMap<String, Value>,
}

/// The policy that made a decision: its ID, its revision then and the preset release it used.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DecisionPolicy {
    /// The policy's ID.
    pub id: String,
    /// The policy's revision when it made the decision.
    pub revision: u64,
    /// The preset release the policy used; `None` for a policy not made from a preset.
    #[serde(default)]
    pub preset: Option<DecisionPolicyPreset>,
}

/// The built-in preset release a decision's policy used.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DecisionPolicyPreset {
    /// The preset's ID.
    pub id: PolicyPresetId,
    /// The preset release.
    pub version: u64,
}

string_enum! {
    /// Why an asset is waiting for human review.
    PendingReviewReason {
        /// The decision was sampled for review.
        Sampled = "sampled",
        /// The classification was uncertain.
        Uncertain = "uncertain",
        /// The asset was reported with [`AssetsClient::request_review`](crate::AssetsClient::request_review).
        Reported = "reported",
        /// The asset's author is watched, so their uploads are held for review.
        Held = "held",
        /// The policy sends content like it for review.
        Policy = "policy",
    }
}

/// A review the human review queue is waiting for.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetPendingReview {
    /// When the asset joined the queue, in Unix milliseconds.
    pub requested_at: i64,
    /// `sampled`, `uncertain` or `reported`.
    pub reason: PendingReviewReason,
    /// The categories that made the decision uncertain; empty for a sampled decision.
    #[serde(default)]
    pub uncertain_categories: Vec<ClassificationCategory>,
}

string_enum! {
    /// What determined an asset's automated moderation status.
    ModerationSource {
        /// The moderation policy.
        Policy = "policy",
        /// The rules for content involving children.
        Children = "children",
        /// A hash list match.
        HashList = "hash-list",
        /// A rule every policy applies.
        MandatoryRule = "mandatory-rule",
    }
}

/// Content-safety findings and decision.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetModeration {
    /// What happened to the asset's moderation, oldest first: the automated decision, each time
    /// it joined the human review queue, every report, every reviewer's decision (from the
    /// portal, the API or an appeal) and its content being deleted. The latest applied decision
    /// is the one in force. It is kept as long as the asset is.
    #[serde(default)]
    pub history: Vec<AssetHistoryEntry>,
    /// The moderation decision in force, which also decides delivery, with reviewer decisions
    /// taking precedence.
    #[serde(default)]
    pub decision: Option<AssetModerationDecision>,
    /// Who made the decision in force: `automated` moderation or a `reviewer`; `None` while
    /// nothing has decided.
    #[serde(default)]
    pub decided_by: Option<ModerationDecider>,
    /// The categories the decision in force applies for: the reviewer's when a reviewer's
    /// decision is in force, otherwise [`AssetAutomatedModeration::flagged_categories`].
    #[serde(default)]
    pub flagged_categories: Vec<ClassificationCategory>,
    /// Whether strong swear words in a text asset are hidden from the people it is shown to;
    /// [`AssetContent::masked_text`] has them replaced.
    pub masked: bool,
    /// What automated moderation decided; `None` until it decides. A later applied review takes
    /// precedence in `decision`.
    #[serde(default)]
    pub automated: Option<AssetAutomatedModeration>,
    /// The latest reviewer's decision that applied, copied from its history entry; `None` until
    /// a reviewer's decision applies.
    #[serde(default)]
    pub review: Option<AssetReviewDecision>,
    /// The review the human review queue is waiting for, set with the automated decision that
    /// joined the queue; `None` when no review is waiting.
    #[serde(default)]
    pub pending_review: Option<AssetPendingReview>,
    /// Stricter regional outcomes.
    #[serde(default)]
    pub regions: Vec<RegionalDecision>,
    /// Detection findings before policy evaluation.
    #[serde(default)]
    pub raw: Option<ModerationRaw>,
    /// Summary of an audio or video asset's findings timeline; `None` for other assets and when
    /// there is none. List its segments with
    /// [`AssetsClient::list_timeline`](crate::AssetsClient::list_timeline).
    #[serde(default)]
    pub timeline: Option<AssetModerationTimeline>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetModeration, _>")]
    pub extra: HashMap<String, Value>,
}

/// Whether CalmLens holds an asset's content, and the content's details.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetContent {
    /// `temporary` until processing finishes, `stored`, or `removed`.
    pub status: AssetContentStatus,
    /// Why the content was removed; `None` while it is held.
    #[serde(default)]
    pub removal_reason: Option<AssetContentRemovalReason>,
    /// When the content status last changed, in milliseconds since the Unix epoch.
    #[serde(default)]
    pub updated_at: Option<u64>,
    /// A safety hold restricting access.
    #[serde(default)]
    pub safety_hold: Option<SafetyHold>,
    /// The MIME type.
    #[serde(default)]
    pub format: Option<String>,
    /// The file extension.
    #[serde(default)]
    pub extension: Option<String>,
    /// The uploaded size in bytes.
    #[serde(default)]
    pub size_in_bytes: Option<u64>,
    /// Digests of the file as stored: for an image, after embedded metadata is removed unless
    /// `store_sensitive_metadata` is on.
    #[serde(default)]
    pub checksums: Option<Checksums>,
    /// The width in pixels of the uploaded image or video; `None` when unknown, for other types
    /// and while the asset is held.
    #[serde(default)]
    pub width: Option<u32>,
    /// The height in pixels of the uploaded image or video, like `width`.
    #[serde(default)]
    pub height: Option<u32>,
    /// The length in seconds of audio and video once analysed; otherwise `None`.
    #[serde(default)]
    pub duration_seconds: Option<f64>,
    /// The number of pages or slides of a document or presentation, when known.
    #[serde(default)]
    pub page_count: Option<u32>,
    /// The PDQ perceptual hash used to match visually similar images, as 64 hexadecimal
    /// characters, for image assets. Hashes 31 or fewer bits apart are usually the same picture.
    /// `None` while the asset is held.
    #[serde(default)]
    pub perceptual_hash: Option<String>,
    /// How much detail `perceptual_hash` captured, from 0 to 100. Hashes below 50 come from flat
    /// or featureless images and match unrelated pictures, so leave them out of comparisons.
    #[serde(default)]
    pub perceptual_hash_quality: Option<u32>,
    /// Metadata embedded in an uploaded image, such as its capture time, camera and software.
    /// Read-only and separate from the asset's own `metadata`; `None` when the image declares
    /// none, for other asset types, once the content is removed and while the asset is held.
    #[serde(default)]
    pub metadata: Option<FileMetadata>,
    /// Text extracted from the content.
    #[serde(default)]
    pub extracted_text: Option<ExtractedText>,
    /// The text to show other people, with each masked word replaced with `****`;
    /// `extracted_text` keeps the original. `None` when nothing is masked.
    #[serde(default)]
    pub masked_text: Option<String>,
    /// The displayable file, served at the rendered resource: an image, a PDF, or browser-safe
    /// video or audio. `None` when the asset has none (text, spreadsheets and other files, or
    /// media not yet made browser-safe), once the content is removed and while the asset is held.
    #[serde(default)]
    pub rendered: Option<AssetRendered>,
    /// The adaptive (HLS) stream of video or audio, once streaming has prepared it from
    /// the rendered file, served at [`CdnResource::Hls`] and played by [`CdnResource::Embed`].
    /// `None` for other assets, until a stream is prepared, once the content is removed and while
    /// the asset is held.
    #[serde(default)]
    pub hls: Option<AssetHls>,
    /// Captions of the speech in audio or video, made from the transcript moderation makes,
    /// served as WebVTT at [`CdnResource::Captions`]. `None` when there is no speech to caption,
    /// when the content isn't kept, once it is removed and while the asset is held.
    #[serde(default)]
    pub captions: Option<AssetCaptions>,
    /// A still image for the asset, served at the preview resource (and its blurred placeholder
    /// at the placeholder resource). `None` when the asset has none (text, spreadsheets and other
    /// files, or a document, video or audio whose still isn't made yet), once the content is
    /// removed and while the asset is held.
    #[serde(default)]
    pub preview: Option<AssetPreview>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetContent, _>")]
    pub extra: HashMap<String, Value>,
}

/// Summary of an audio or video asset's findings timeline.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetModerationTimeline {
    /// How many segments the asset's findings timeline holds.
    pub segment_count: u32,
    /// Fields this SDK version does not know.
    #[serde(
        flatten,
        deserialize_with = "extra_fields::<AssetModerationTimeline, _>"
    )]
    pub extra: HashMap<String, Value>,
}

/// Detection findings before policy evaluation.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ModerationRaw {
    /// Raw category scores and qualifiers.
    #[serde(default)]
    pub categories: HashMap<ClassificationCategory, CategoryResult>,
    /// Matches against project hash lists.
    #[serde(default)]
    pub hash_matches: Vec<HashMatch>,
}

/// How strongly a category meets the policy, from 0 to 1, and what the policy does with it.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CategoryPolicyScore {
    /// The policy score.
    pub score: f64,
    /// `allow`, `limit`, `age-restrict`, `block` or `purge`.
    pub action: FlaggedContentAction,
    /// The rule that decided the category, or that its policy score stayed below 50%.
    #[serde(default)]
    pub source: Option<CategoryPolicySource>,
    /// Settings at decision time, independent of subsequent policy edits.
    #[serde(default)]
    pub settings: Option<CategoryPolicySettingsSnapshot>,
    /// `Some(true)` when the category's action or a rule that applied sends the content for human
    /// review.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review: Option<bool>,
}

string_enum! {
    /// What set a category's action.
    CategoryPolicySourceKind {
        /// The category's default action.
        Default = "default",
        /// The score was below the category's threshold.
        BelowThreshold = "below-threshold",
        /// An allowance rule.
        Allowance = "allowance",
        /// A restriction rule.
        Restriction = "restriction",
    }
}

/// The rule that decided the outcome, or that the policy score stayed below 50%.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CategoryPolicySource {
    /// `allowance`, `restriction`, `default` or `below-threshold`.
    pub kind: CategoryPolicySourceKind,
    /// For an allowance or restriction, the indexes of the deciding rules, the decisive rule
    /// first; `None` for `default` and `below-threshold`.
    #[serde(default)]
    pub indexes: Option<Vec<usize>>,
    /// For an allowance or restriction, the evidence that triggered the rules, from 0 to 1: a
    /// restriction's same-content presence or the allowances' coverage. A rule with `unless`
    /// qualifiers, or several `when` qualifiers, is assessed as a whole, so its qualifiers can be
    /// missing from `raw`. `None` for the other kinds.
    #[serde(default)]
    pub condition_score: Option<f64>,
}

/// A named rule in force when the asset was decided.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PolicyRuleSnapshot {
    /// Saved name.
    #[serde(default)]
    pub name: Option<String>,
    /// Saved when.
    #[serde(default)]
    pub when: Vec<ModerationQualifier>,
    /// Same-instance exclusions.
    #[serde(default)]
    pub unless: Option<Vec<ModerationQualifier>>,
    /// Saved action.
    pub action: FlaggedContentAction,
    /// Whether matching content also joined the human review queue, whatever the action did with
    /// it meanwhile.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review: Option<bool>,
}

/// The category settings recorded with the decision.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CategoryPolicySettingsSnapshot {
    /// Saved default action.
    pub action: FlaggedContentAction,
    /// Saved allowances.
    #[serde(default)]
    pub allowances: Vec<PolicyRuleSnapshot>,
    /// Saved restrictions.
    #[serde(default)]
    pub restrictions: Vec<PolicyRuleSnapshot>,
    /// Whether content also joined the human review queue when the category's own action applied.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review: Option<bool>,
}

string_enum! {
    /// A region with its own moderation rules.
    ModerationRegion {
        /// Germany.
        De = "DE",
        /// Austria.
        At = "AT",
        /// France.
        Fr = "FR",
        /// The United Kingdom.
        Gb = "GB",
        /// Australia.
        Au = "AU",
        /// Brazil.
        Br = "BR",
    }
}

string_enum! {
    /// The moderation status a regional rule sets for viewers in its region.
    RegionalDecisionStatus {
        /// Delivered, marked so your app can reduce its reach.
        Limited = "limited",
        /// Delivered only through signed URLs or with an API key.
        AgeRestricted = "age-restricted",
        /// Not delivered; the content is kept.
        Blocked = "blocked",
        /// Not delivered, and the stored content is deleted.
        Purged = "purged",
    }
}

/// A stricter delivery decision in one jurisdiction.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct RegionalDecision {
    /// Viewer country or rule jurisdiction.
    pub region: ModerationRegion,
    /// The status in force in the region, stricter than the asset's moderation status:
    /// `limited`, `age-restricted`, `blocked` or `purged`.
    pub status: RegionalDecisionStatus,
    /// Stable mandatory rule key.
    pub rule: String,
    /// The category whose findings the rule acted on, when it acts on one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<ClassificationCategory>,
}

/// One category's result.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CategoryResult {
    /// Whether the category was assessed.
    pub status: EvaluationStatus,
    /// The score from 0 to 1, unless `status` is `NotEvaluated`.
    #[serde(default)]
    pub score: Option<f64>,
    /// The likelihood, unless `status` is `NotEvaluated`.
    #[serde(default)]
    pub likelihood: Option<Likelihood>,
    /// Why the category was not assessed.
    #[serde(default)]
    pub reason: Option<NotEvaluatedReason>,
    /// Qualifier results.
    #[serde(default)]
    pub qualifiers: Option<HashMap<ModerationQualifier, QualifierResult>>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<CategoryResult, _>")]
    pub extra: HashMap<String, Value>,
}

string_enum! {
    /// Whether a moderation qualifier was assessed.
    QualifierEvaluationStatus {
        /// Assessed.
        Evaluated = "evaluated",
        /// Not assessed; `reason` says why.
        NotEvaluated = "not-evaluated",
    }
}

/// A qualifier's result.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct QualifierResult {
    /// Confidence that the content is only this qualifier, from 0 to 1; never above `some_score`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub all_score: Option<f64>,
    /// Whether the qualifier was assessed.
    pub status: QualifierEvaluationStatus,
    /// Confidence that some of the content is this qualifier, from 0 to 1, when evaluated.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub some_score: Option<f64>,
    /// The likelihood, when evaluated.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub likelihood: Option<Likelihood>,
    /// Why the qualifier was not assessed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<NotEvaluatedReason>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<QualifierResult, _>")]
    pub extra: HashMap<String, Value>,
}

string_enum! {
    /// Whether a feature produced a result.
    FeatureResultStatus {
        /// The feature ran; its results are present.
        Evaluated = "evaluated",
        /// The feature did not run; `reason` says why.
        NotEvaluated = "not-evaluated",
    }
}

string_enum! {
    /// Why a requested feature did not run.
    FeatureNotEvaluatedReason {
        /// The feature does not apply to this asset, e.g. a text asset.
        NotSupported = "not-supported",
        /// The feature could not run this time.
        Unavailable = "unavailable",
        /// The asset is a document or website whose images are each a child asset with its own
        /// result: list them with `assets().list_children`.
        InChildren = "in-children",
    }
}

/// Results of the features requested in [`ProcessingOptions::features`], keyed by feature.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ProcessingFeatureResults {
    /// Person detection results.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub person_detection: Option<PersonDetectionResult>,
    /// Face detection results.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub face_detection: Option<FaceDetectionResult>,
    /// Fields this SDK version does not know.
    #[serde(
        flatten,
        deserialize_with = "extra_fields::<ProcessingFeatureResults, _>"
    )]
    pub extra: HashMap<String, Value>,
}

/// Person detection's result. `people` is present when `status` is `Evaluated`, and `reason`
/// when it is `NotEvaluated`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PersonDetectionResult {
    /// Whether the feature ran.
    pub status: FeatureResultStatus,
    /// Why the feature did not run.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<FeatureNotEvaluatedReason>,
    /// The people found.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub people: Option<Vec<DetectedPerson>>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<PersonDetectionResult, _>")]
    pub extra: HashMap<String, Value>,
}

/// Face detection's result. `faces` is present when `status` is `Evaluated`, and `reason`
/// when it is `NotEvaluated`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct FaceDetectionResult {
    /// Whether the feature ran.
    pub status: FeatureResultStatus,
    /// Why the feature did not run.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<FeatureNotEvaluatedReason>,
    /// The faces found.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub faces: Option<Vec<DetectedFace>>,
    /// Whether the image met its upload's face rule. Absent without a rule.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub requirement: Option<FaceRequirementStatus>,
    /// Why the rule wasn't met.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unmet_reason: Option<FaceRequirementUnmetReason>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<FaceDetectionResult, _>")]
    pub extra: HashMap<String, Value>,
}

/// Link detection's result. `qr_codes` and `links` are present when `status` is `Evaluated`,
/// and `reason` when it is `NotEvaluated`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct LinkDetectionResult {
    /// Whether the feature ran.
    pub status: FeatureResultStatus,
    /// Why the feature did not run.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<FeatureNotEvaluatedReason>,
    /// The QR codes found.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub qr_codes: Option<Vec<DetectedQrCode>>,
    /// The links found in QR codes and text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub links: Option<Vec<DetectedLink>>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<LinkDetectionResult, _>")]
    pub extra: HashMap<String, Value>,
}

/// A detected QR code.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DetectedQrCode {
    /// The decoded value.
    pub value: String,
    /// Where the QR code is (`box` on the wire).
    #[serde(rename = "box")]
    pub bounding_box: BoundingBox,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<DetectedQrCode, _>")]
    pub extra: HashMap<String, Value>,
}

string_enum! {
    /// Where a detected link was found.
    LinkSource {
        /// In a QR code.
        QrCode = "qr-code",
        /// In the image's text.
        Text = "text",
    }
}

/// A detected link.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DetectedLink {
    /// The URL.
    pub url: String,
    /// Where it was found.
    pub source: LinkSource,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<DetectedLink, _>")]
    pub extra: HashMap<String, Value>,
}

string_enum! {
    /// What provenance metadata says about how an image was made.
    AiProvenance {
        /// Generated by AI.
        AiGenerated = "ai-generated",
        /// Edited with AI.
        AiEdited = "ai-edited",
        /// No provenance metadata says either way.
        Undetermined = "unknown",
    }
}

string_enum! {
    /// The kind of provenance metadata a signal came from.
    AiSignalKind {
        /// A C2PA manifest.
        C2pa = "c2pa",
        /// An IPTC digital source type.
        IptcDigitalSourceType = "iptc-digital-source-type",
        /// Metadata naming a generator.
        GeneratorMetadata = "generator-metadata",
    }
}

/// AI-generation detection's result. `provenance` and `signals` are present when `status` is
/// `Evaluated`, and `reason` when it is `NotEvaluated`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AiGeneratedDetectionResult {
    /// Whether the feature ran.
    #[serde(default)]
    pub status: Option<FeatureResultStatus>,
    /// Why the feature did not run.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<FeatureNotEvaluatedReason>,
    /// What the metadata says.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provenance: Option<AiProvenance>,
    /// The metadata found.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signals: Option<Vec<AiGeneratedSignal>>,
    /// Fields this SDK version does not know.
    #[serde(
        flatten,
        deserialize_with = "extra_fields::<AiGeneratedDetectionResult, _>"
    )]
    pub extra: HashMap<String, Value>,
}

/// One piece of provenance metadata.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AiGeneratedSignal {
    /// The kind of metadata.
    #[serde(default)]
    pub kind: AiSignalKind,
    /// Its value.
    #[serde(default)]
    pub value: String,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AiGeneratedSignal, _>")]
    pub extra: HashMap<String, Value>,
}

/// What OCR found in an image. Its text is in `content.extracted_text`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct OcrResult {
    /// Whether OCR ran.
    pub status: FeatureResultStatus,
    /// Why OCR has no findings, when `status` is `NotEvaluated`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<FeatureNotEvaluatedReason>,
    /// Where OCR found text, and personal information within it, when `status` is `Evaluated`;
    /// empty when the image has no text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text_regions: Option<Vec<TextRegion>>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<OcrResult, _>")]
    pub extra: HashMap<String, Value>,
}

/// A region of text found in an image.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct TextRegion {
    /// Where the text is (`box` on the wire).
    #[serde(rename = "box")]
    pub bounding_box: BoundingBox,
    /// Whether the text holds personal information.
    pub personal_information: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<TextRegion, _>")]
    pub extra: HashMap<String, Value>,
}

string_enum! {
    /// Where a hash match came from.
    HashMatchSource {
        /// A hash list.
        HashList = "hash-list",
    }
}

/// A hash list entry an image matched.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct HashMatch {
    /// Where the match came from: `hash-list`.
    pub source: HashMatchSource,
    /// The hash list.
    pub hash_list_id: String,
    /// The matched entry.
    pub hash_list_entry_id: String,
    /// The Hamming distance between the hashes; lower is closer.
    pub distance: f64,
    /// What the list does with matches.
    pub action: HashListAction,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<HashMatch, _>")]
    pub extra: HashMap<String, Value>,
}

/// A detected person.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DetectedPerson {
    /// Where the person is (`box` on the wire).
    #[serde(rename = "box")]
    pub bounding_box: BoundingBox,
    /// Detection confidence from 0 to 1.
    pub confidence: f64,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<DetectedPerson, _>")]
    pub extra: HashMap<String, Value>,
}

/// A detected face.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DetectedFace {
    /// Where the face is (`box` on the wire).
    #[serde(rename = "box")]
    pub bounding_box: BoundingBox,
    /// Detection confidence from 0 to 1.
    pub confidence: f64,
    /// The estimated age range, when age estimation was requested.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub age_range: Option<AgeRange>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<DetectedFace, _>")]
    pub extra: HashMap<String, Value>,
}

/// Position and size as fractions of the image width and height, from 0 to 1. `left` and
/// `top` can be slightly negative when the subject extends past the edge.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct BoundingBox {
    /// The left edge.
    pub left: f64,
    /// The top edge.
    pub top: f64,
    /// The width.
    pub width: f64,
    /// The height.
    pub height: f64,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<BoundingBox, _>")]
    pub extra: HashMap<String, Value>,
}

/// An estimated age range in years. Estimates can be off by several years.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AgeRange {
    /// The lowest estimated age.
    pub low: u32,
    /// The highest estimated age.
    pub high: u32,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AgeRange, _>")]
    pub extra: HashMap<String, Value>,
}

/// A time segment's results.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct MediaClassificationSegment {
    /// What the scores come from.
    pub source: MediaSegmentSource,
    /// The segment start.
    pub start_seconds: f64,
    /// The segment end.
    pub end_seconds: f64,
    /// Results by category.
    #[serde(default)]
    pub categories: HashMap<ClassificationCategory, CategoryResult>,
    /// Fields this SDK version does not know.
    #[serde(
        flatten,
        deserialize_with = "extra_fields::<MediaClassificationSegment, _>"
    )]
    pub extra: HashMap<String, Value>,
}

/// A page of assets.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetPage {
    /// The assets on this page.
    #[serde(default)]
    pub items: Vec<Asset>,
    /// The cursor for the next page, or None.
    #[serde(default)]
    pub next_cursor: Option<String>,
    /// Whether another page follows.
    pub has_more: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetPage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl AssetPage {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for AssetPage {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}
impl AssetPage {
    /// A page of `items`, with `has_more`, e.g. for a mock response.
    pub fn new(items: Vec<Asset>, has_more: bool) -> Self {
        Self {
            items,
            has_more,
            ..Self::default()
        }
    }
}

/// A page of an audio or video asset's findings timeline, in time order.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetTimelinePage {
    /// The segments on this page.
    #[serde(default)]
    pub items: Vec<MediaClassificationSegment>,
    /// The cursor for the next page, or None.
    #[serde(default)]
    pub next_cursor: Option<String>,
    /// Whether another page follows.
    pub has_more: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetTimelinePage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl AssetTimelinePage {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for AssetTimelinePage {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// A folder.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct Folder {
    /// The folder ID.
    pub id: String,
    /// The name.
    pub name: String,
    /// The parent folder, or `None` at the project root.
    #[serde(default)]
    pub parent_id: Option<String>,
    /// The owning project.
    pub project_id: String,
    /// Milliseconds since the Unix epoch.
    pub created_at: u64,
    /// Milliseconds since the Unix epoch.
    #[serde(default)]
    pub updated_at: Option<u64>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<Folder, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl Folder {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for Folder {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}
impl Folder {
    /// A folder with `id`, `name` and `parent_id`, e.g. for a mock response.
    pub fn new(id: impl Into<String>, name: impl Into<String>, parent_id: Option<String>) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            parent_id,
            ..Self::default()
        }
    }
}

string_enum! {
    /// The key of an event fact, registered for its event type.
    EventFactKey {
        /// The `asset-name` fact.
        AssetName = "asset-name",
        /// The `asset-type` fact.
        AssetType = "asset-type",
        /// The `file-format` fact.
        FileFormat = "file-format",
        /// The `external-id` fact.
        ExternalId = "external-id",
        /// The `test` fact.
        Test = "test",
        /// The `parent-asset` fact.
        ParentAsset = "parent-asset",
        /// The `flagged-categories` fact.
        FlaggedCategories = "flagged-categories",
        /// The `moderation-status` fact.
        ModerationStatus = "moderation-status",
        /// The `automated-status` fact.
        AutomatedStatus = "automated-status",
        /// The `region` fact.
        Region = "region",
        /// The `rule` fact.
        Rule = "rule",
        /// The `status` fact.
        Status = "status",
        /// The `reviewer-name` fact.
        ReviewerName = "reviewer-name",
        /// The `reviewer-categories` fact.
        ReviewerCategories = "reviewer-categories",
        /// The `reporter-id` fact.
        ReporterId = "reporter-id",
        /// The `note` fact.
        Note = "note",
        /// The `child-asset` fact.
        ChildAsset = "child-asset",
        /// The `child-status` fact.
        ChildStatus = "child-status",
        /// The `previous-status` fact.
        PreviousStatus = "previous-status",
        /// The `failure-reason` fact.
        FailureReason = "failure-reason",
        /// The `completed-sections` fact.
        CompletedSections = "completed-sections",
        /// The `total-sections` fact.
        TotalSections = "total-sections",
        /// The `batch-id` fact.
        BatchId = "batch-id",
        /// The `replaced-by-asset-id` fact.
        ReplacedByAssetId = "replaced-by-asset-id",
        /// The `review-reason` fact.
        ReviewReason = "review-reason",
        /// The `uncertain-categories` fact.
        UncertainCategories = "uncertain-categories",
        /// The `review-id` fact.
        ReviewId = "review-id",
        /// The `decision` fact.
        Decision = "decision",
        /// The `applied-to-asset` fact.
        AppliedToAsset = "applied-to-asset",
        /// The `hash-list-id` fact.
        HashListId = "hash-list-id",
        /// The `feature` fact.
        Feature = "feature",
        /// The `unmet-reason` fact.
        UnmetReason = "unmet-reason",
        /// The `hash-list-name` fact.
        HashListName = "hash-list-name",
        /// The `distance` fact.
        Distance = "distance",
        /// The `match-action` fact.
        MatchAction = "match-action",
        /// The `limit` fact.
        Limit = "limit",
        /// The `used` fact.
        Used = "used",
        /// The `organisation-id` fact.
        OrganisationId = "organisation-id",
        /// The `reason` fact.
        Reason = "reason",
        /// The `resumes-at` fact.
        ResumesAt = "resumes-at",
        /// The `uploader-id` fact.
        UploaderId = "uploader-id",
        /// The `uploader-name` fact.
        UploaderName = "uploader-name",
        /// The `thread-namespace` fact.
        ThreadNamespace = "thread-namespace",
        /// The `daily-limit` fact.
        DailyLimit = "daily-limit",
        /// The `member-user-id` fact.
        MemberUserId = "member-user-id",
        /// The `member-name` fact.
        MemberName = "member-name",
        /// The `role` fact.
        Role = "role",
        /// The `previous-role` fact.
        PreviousRole = "previous-role",
        /// The `invitee-email` fact.
        InviteeEmail = "invitee-email",
        /// The `previous-organisation-id` fact.
        PreviousOrganisationId = "previous-organisation-id",
        /// The `previous-organisation-name` fact.
        PreviousOrganisationName = "previous-organisation-name",
        /// The `organisation-name` fact.
        OrganisationName = "organisation-name",
        /// The `method` fact.
        Method = "method",
        /// The `api-keys-revoked` fact.
        ApiKeysRevoked = "api-keys-revoked",
        /// The `connectors-paused` fact.
        ConnectorsPaused = "connectors-paused",
        /// The `key-id` fact.
        KeyId = "key-id",
        /// The `key-name` fact.
        KeyName = "key-name",
        /// The `created-by-name` fact.
        CreatedByName = "created-by-name",
        /// The `revoked-by-name` fact.
        RevokedByName = "revoked-by-name",
        /// The `deleted-by-name` fact.
        DeletedByName = "deleted-by-name",
        /// The `connector-id` fact.
        ConnectorId = "connector-id",
        /// The `connector-name` fact.
        ConnectorName = "connector-name",
        /// The `connector-type` fact.
        ConnectorType = "connector-type",
        /// The `consecutive-failures` fact.
        ConsecutiveFailures = "consecutive-failures",
        /// The `last-error` fact.
        LastError = "last-error",
        /// The `author-id` fact.
        AuthorId = "author-id",
        /// The `status-until` fact.
        StatusUntil = "status-until",
        /// The `strikes` fact.
        Strikes = "strikes",
        /// The `revision` fact.
        Revision = "revision",
        /// The `signal` fact.
        Signal = "signal",
        /// The `outcome` fact.
        Outcome = "outcome",
        /// The `asset-id` fact.
        AssetId = "asset-id",
        /// The `changes` fact.
        Changes = "changes",
        /// The `source` fact.
        Source = "source",
        /// The `name` fact.
        Name = "name",
        /// The `avatar-url` fact.
        AvatarUrl = "avatar-url",
        /// The `reply-emails` fact.
        ReplyEmails = "reply-emails",
        /// The `deleted-by` fact.
        DeletedBy = "deleted-by",
        /// The `thread-id` fact.
        ThreadId = "thread-id",
        /// The `thread-key` fact.
        ThreadKey = "thread-key",
        /// The `post-id` fact.
        PostId = "post-id",
        /// The `parent-id` fact.
        ParentId = "parent-id",
        /// The `post-count` fact.
        PostCount = "post-count",
        /// The `post-count-sequence` fact.
        PostCountSequence = "post-count-sequence",
        /// The `attachment-count` fact.
        AttachmentCount = "attachment-count",
        /// The `removed-by` fact.
        RemovedBy = "removed-by",
        /// The `removal-reason` fact.
        RemovalReason = "removal-reason",
        /// The `removal-categories` fact.
        RemovalCategories = "removal-categories",
        /// The `imported` fact.
        Imported = "imported",
        /// The `skipped` fact.
        Skipped = "skipped",
        /// The `failed` fact.
        Failed = "failed",
        /// The `connection-id` fact.
        ConnectionId = "connection-id",
        /// The `platform` fact.
        Platform = "platform",
        /// The `connection-name` fact.
        ConnectionName = "connection-name",
        /// The `actions` fact.
        Actions = "actions",
        /// The `channel-id` fact.
        ChannelId = "channel-id",
        /// The `message-url` fact.
        MessageUrl = "message-url",
        /// The `timed-out-until` fact.
        TimedOutUntil = "timed-out-until",
    }
}

/// An event fact registered for the event type.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventFact {
    /// The registered fact key, e.g. `reviewer`.
    pub key: EventFactKey,
    /// The value.
    pub value: Value,
    /// A link for the fact.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<EventFact, _>")]
    pub extra: HashMap<String, Value>,
}

string_enum! {
    /// Who caused an event.
    ActorType {
        /// A person in the portal, or an assistant's key acting for the person who approved it.
        User = "user",
        /// An API key of its own.
        ApiKey = "api-key",
        /// Automated moderation.
        Automated = "automated",
        /// CalmLens itself, such as when it pauses uploads.
        System = "system",
    }
}

/// Who caused an event: a `user` (or an assistant acting for one), an `api-key`, `automated`
/// moderation or CalmLens itself (`system`).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct Actor {
    /// What kind of actor it is (`type` on the wire).
    #[serde(rename = "type")]
    pub actor_type: ActorType,
    /// The user's or API key's ID. `None` for `automated` and `system`, and when the ID was not
    /// recorded.
    #[serde(default)]
    pub id: Option<String>,
}
impl Actor {
    /// An actor of `actor_type` with `id`, e.g. for a mock event.
    pub fn new(actor_type: impl Into<ActorType>, id: Option<String>) -> Self {
        Self {
            actor_type: actor_type.into(),
            id,
        }
    }
}

string_enum! {
    /// What kind of resource an event is about.
    EventResourceKind {
        /// An asset, identified by its asset ID.
        Asset = "asset",
        /// A project or organisation membership, identified by its membership ID (`mem_…`).
        Member = "member",
        /// An API key, identified by its key ID.
        ApiKey = "api-key",
        /// An author, identified by its author ID.
        Author = "author",
        /// A discussion post, identified by its post ID.
        Post = "post",
        /// A discussion thread, identified by its thread ID.
        Thread = "thread",
    }
}

/// The resource an event is about: its kind, its ID and the event's place in that resource's
/// sequence. Each event about a resource has a higher `sequence` than the one before it.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct EventResource {
    /// What kind of resource it is; kinds this SDK version does not know arrive as
    /// [`EventResourceKind::Unknown`].
    pub kind: EventResourceKind,
    /// The resource's ID: an asset ID, a membership ID or an API key ID.
    pub id: String,
    /// For an asset: the asset's `externalId` when the event was recorded, if any.
    #[serde(default)]
    pub external_id: Option<String>,
    /// Increases with each event about the resource.
    pub sequence: u64,
}
impl serde::Serialize for EventResource {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let include_external_id =
            self.kind == EventResourceKind::Asset || self.external_id.is_some();
        let len = if include_external_id { 4 } else { 3 };
        let mut state = serializer.serialize_struct("EventResource", len)?;
        state.serialize_field("kind", &self.kind)?;
        state.serialize_field("id", &self.id)?;
        if include_external_id {
            state.serialize_field("externalId", &self.external_id)?;
        }
        state.serialize_field("sequence", &self.sequence)?;
        state.end()
    }
}
impl EventResource {
    /// A resource of `kind` with `id` and `sequence`.
    pub fn new(kind: impl Into<EventResourceKind>, id: impl Into<String>, sequence: u64) -> Self {
        Self {
            kind: kind.into(),
            id: id.into(),
            external_id: None,
            sequence,
        }
    }
    /// The asset `id`, e.g. for an event added to a mock, which sets its sequence.
    pub fn asset(id: impl Into<String>) -> Self {
        Self::new(EventResourceKind::Asset, id, 0)
    }
}

/// An event from the events feed.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct Event {
    /// The event ID.
    pub id: String,
    /// The event type (`type` on the wire). Every event has one; types this SDK version does
    /// not know arrive as [`EventType::Unknown`].
    #[serde(rename = "type")]
    pub event_type: EventType,
    /// Milliseconds since the Unix epoch. The API always sends it; `0` only in an event built
    /// for a mock, which fills it in.
    pub created_at: u64,
    /// The owning project. The API always sends it; empty only in an event built for a mock,
    /// which fills it in.
    pub project_id: String,
    /// Who caused the event. The API always sends it; the default (an empty actor type) only in
    /// an event built for a mock, which fills it in.
    pub actor: Actor,
    /// The severity.
    pub severity: EventSeverity,
    /// The title.
    pub title: String,
    /// The description.
    #[serde(default)]
    pub description: Option<String>,
    /// The asset, membership or API key the event is about, and the event's place in that
    /// resource's sequence; `None` for an event about no resource. Deliveries can arrive out of
    /// order: see [`crate::is_newer_event`].
    #[serde(default)]
    pub resource: Option<EventResource>,
    /// The event's facts.
    #[serde(default)]
    pub facts: Vec<EventFact>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<Event, _>")]
    pub extra: HashMap<String, Value>,
}
impl Event {
    /// An event with `id` and `event_type`, e.g. for a mock response.
    pub fn new(id: impl Into<String>, event_type: impl Into<EventType>) -> Self {
        Self {
            id: id.into(),
            event_type: event_type.into(),
            ..Self::default()
        }
    }
}

/// The JSON body of a webhook delivery: the event in the same shape as an [`Event`] from the
/// events feed. Read it with [`crate::construct_webhook_event`], which checks the fields' types
/// first; [`json`](Self::json) returns the body as received, including fields this SDK version
/// does not model.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct WebhookEventPayload {
    /// The event ID; deduplicate deliveries with it.
    pub id: String,
    /// The event type (`type` on the wire).
    #[serde(rename = "type")]
    pub event_type: EventType,
    /// Milliseconds since the Unix epoch.
    pub created_at: u64,
    /// The owning project.
    pub project_id: String,
    /// Who caused the event. CalmLens sends it with every delivery; `None` only for a body
    /// without one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actor: Option<Actor>,
    /// The severity.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub severity: Option<EventSeverity>,
    /// The title.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// The description, or `None` when the event has none.
    #[serde(default)]
    pub description: Option<String>,
    /// The asset, membership or API key the event is about, and the event's place in that
    /// resource's sequence; `None` for an event about no resource. Deliveries can arrive out of
    /// order: see [`crate::is_newer_event`].
    #[serde(default)]
    pub resource: Option<EventResource>,
    /// The event's facts.
    #[serde(default)]
    pub facts: Vec<EventFact>,
    /// The body this payload was parsed from.
    #[serde(skip)]
    received: Option<Value>,
}
impl WebhookEventPayload {
    /// The delivery body CalmLens sends for `event`, e.g. to test a webhook handler.
    pub fn from_event(event: &Event) -> Self {
        Self {
            id: event.id.clone(),
            event_type: event.event_type.clone(),
            created_at: event.created_at,
            project_id: event.project_id.clone(),
            // An event built without an actor, e.g. for a mock, is delivered without one.
            actor: (event.actor != Actor::default()).then(|| event.actor.clone()),
            // Likewise an event built without a severity or title, which the API always sets.
            severity: (event.severity != EventSeverity::default()).then(|| event.severity.clone()),
            title: (!event.title.is_empty()).then(|| event.title.clone()),
            description: event.description.clone(),
            resource: event.resource.clone(),
            facts: event.facts.clone(),
            received: None,
        }
    }
    /// Whether this is a test send from the portal or API: its facts include `test` with the
    /// value `true`. Handle test sends without acting on the asset they name.
    pub fn is_test(&self) -> bool {
        self.facts
            .iter()
            .any(|fact| fact.key == "test" && fact.value == Value::Bool(true))
    }
    /// The delivery as JSON: the body exactly as received for a parsed delivery (unknown fields
    /// included), otherwise this payload serialized.
    pub fn json(&self) -> Value {
        self.received
            .clone()
            .unwrap_or_else(|| serde_json::to_value(self).unwrap_or(Value::Null))
    }
    pub(crate) fn received(mut self, body: Value) -> Self {
        self.received = Some(body);
        self
    }
}

/// A page of the events feed.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct EventsPage {
    /// The events, oldest first.
    #[serde(default)]
    pub items: Vec<Event>,
    /// Pass as `cursor` to continue. Unlike other pages it is always set: store it between
    /// polls to receive later events.
    pub next_cursor: String,
    /// Whether more events are available now.
    pub has_more: bool,
    /// Event types this feed never includes, because the API key lacks the permission to see
    /// them. Give the key that permission to receive them.
    #[serde(default)]
    pub excluded_types: Vec<EventType>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<EventsPage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl EventsPage {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for EventsPage {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}
impl EventsPage {
    /// A page of `items`, e.g. for a mock response.
    pub fn new(items: Vec<Event>, next_cursor: impl Into<String>, has_more: bool) -> Self {
        Self {
            items,
            next_cursor: next_cursor.into(),
            has_more,
            excluded_types: Vec::new(),
            extra: HashMap::new(),
            last_response: ResponseSlot::default(),
        }
    }
}

/// A named image transform the CDN applies to an asset's rendered or preview image, selected
/// with `/@<identifier>`. The CDN serves files made with its current definition.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct Lens {
    /// The lens ID.
    pub id: String,
    /// The identifier, used in CDN URLs as `@identifier`.
    pub identifier: String,
    /// The display name.
    pub name: String,
    /// The asset type the lens applies to (`type` on the wire).
    #[serde(rename = "type")]
    pub lens_type: LensType,
    /// Whether the CDN serves the lens.
    pub active: bool,
    /// Whether each image is rendered through the lens as soon as it is uploaded and allowed.
    pub render_on_upload: bool,
    /// The owning project; `None` for built-in lenses.
    #[serde(default)]
    pub project_id: Option<String>,
    /// Milliseconds since the Unix epoch.
    pub created_at: u64,
    /// Milliseconds since the Unix epoch.
    #[serde(default)]
    pub updated_at: Option<u64>,
    /// The description.
    #[serde(default)]
    pub description: Option<String>,
    /// The image transform options the lens applies.
    #[serde(default)]
    pub transform: Option<ImageTransformOptions>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<Lens, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl Lens {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for Lens {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// A signed asset URL, ending in the resource it was signed for, from
/// [`CdnClient::sign_asset_url`](crate::CdnClient::sign_asset_url).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SignedAssetUrl {
    /// The URL.
    pub url: String,
    /// When it expires, in milliseconds since the Unix epoch: whole seconds, as the grant
    /// carries it.
    pub expires_at: u64,
}

string_enum! {
    /// Whether the viewer an asset URL's claims describe can see the content now.
    AssetAvailability {
        /// The viewer can see the content.
        Available = "available",
        /// The content needs the viewer's age confirmed ([`ViewerClaims::age_confirmed`]).
        AgeRestricted = "age-restricted",
        /// The viewer can't see the content: it is held, blocked in the viewer's region, not yet
        /// moderated or removed.
        Unavailable = "unavailable",
    }
}

/// An asset's display info, the CDN's info resource: the public asset fields a viewer needs, with
/// the same names as on [`Asset`], and whether this viewer can see it now. It never holds
/// moderation results, metadata, names, tags or extracted text.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetInfo {
    /// The asset ID.
    pub id: String,
    /// The owning project.
    pub project_id: String,
    /// The asset type (`type` on the wire).
    #[serde(rename = "type")]
    pub asset_type: AssetType,
    /// A website's page, which a viewer links to.
    #[serde(default)]
    pub external_url: Option<String>,
    /// The content's display details.
    #[serde(default)]
    pub content: AssetInfoContent,
    /// Whether the viewer the request's claims describe can see the content. The CDN's resources
    /// refuse exactly what it refuses.
    pub availability: AssetAvailability,
    /// Whether the content is unavailable only until its moderation finishes. Its blurred
    /// placeholder is served meanwhile.
    #[serde(default)]
    pub moderation_pending: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetInfo, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl AssetInfo {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for AssetInfo {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// The part of [`AssetContent`] that [`AssetInfo`] carries.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetInfoContent {
    /// The MIME type; it tells a spreadsheet from other documents.
    #[serde(default)]
    pub format: Option<String>,
    /// The width in pixels of an image or video.
    #[serde(default)]
    pub width: Option<u32>,
    /// The height in pixels of an image or video.
    #[serde(default)]
    pub height: Option<u32>,
    /// The length in seconds of audio and video.
    #[serde(default)]
    pub duration_seconds: Option<f64>,
    /// The number of pages or slides of a document or presentation.
    #[serde(default)]
    pub page_count: Option<u32>,
    /// The displayable file, served at [`CdnResource::Rendered`].
    #[serde(default)]
    pub rendered: Option<AssetRendered>,
    /// The still image, served at [`CdnResource::Preview`].
    #[serde(default)]
    pub preview: Option<AssetPreview>,
    /// The adaptive stream, served at [`CdnResource::Hls`].
    #[serde(default)]
    pub hls: Option<AssetHls>,
    /// The captions of the speech, served as WebVTT at [`CdnResource::Captions`].
    #[serde(default)]
    pub captions: Option<AssetCaptions>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetInfoContent, _>")]
    pub extra: HashMap<String, Value>,
}

string_enum! {
    /// What the rendered resource serves.
    AssetRenderedKind {
        /// An image: an image asset, or a website's screenshot.
        Image = "image",
        /// A PDF: a PDF, or a document or presentation converted to PDF.
        Pdf = "pdf",
        /// Browser-safe video.
        Video = "video",
        /// Browser-safe audio.
        Audio = "audio",
    }
}

/// The one displayable file of an asset, as the CDN's rendered resource serves it.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetRendered {
    /// What the rendered resource serves.
    pub kind: AssetRenderedKind,
    /// The MIME type of the rendered file. An image is served in the best format the client
    /// accepts, such as AVIF or WebP, unless a transform sets one.
    pub format: String,
    /// The width in pixels of the full view, for images and video, before any transform; `None`
    /// when unknown or for PDFs and audio.
    #[serde(default)]
    pub width: Option<u32>,
    /// The height in pixels of the full view, like `width`.
    #[serde(default)]
    pub height: Option<u32>,
    /// Audio only, once processing has measured them: loudness peaks from 0 to 1, evenly spaced
    /// over the audio, for drawing a waveform.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub peaks: Option<Vec<f64>>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetRendered, _>")]
    pub extra: HashMap<String, Value>,
}

string_enum! {
    /// Whether an asset's adaptive stream can be played.
    AssetHlsStatus {
        /// Being prepared.
        Preparing = "preparing",
        /// Ready to play.
        Ready = "ready",
        /// Not available; `reason` says why.
        Unavailable = "unavailable",
    }
}

string_enum! {
    /// Why an asset's adaptive stream is unavailable.
    AssetHlsUnavailableReason {
        /// The plan's streaming allowance is used up.
        AllowanceUsed = "allowance-used",
        /// Streaming needs billing to be set up.
        BillingRequired = "billing-required",
        /// The project's spend limit was reached.
        SpendLimit = "spend-limit",
        /// Preparing the stream failed.
        ProcessingFailed = "processing-failed",
        /// The content is not retained.
        ContentNotKept = "content-not-kept",
    }
}

/// Captions of the speech in audio or video, made from the transcript moderation makes, served
/// as WebVTT at [`CdnResource::Captions`] (`captions.vtt`).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetCaptions {
    /// The spoken language as a BCP 47 code, such as `en`, when it was detected; otherwise
    /// `None`.
    #[serde(default)]
    pub language: Option<String>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetCaptions, _>")]
    pub extra: HashMap<String, Value>,
}

/// The adaptive (HLS) stream of audio or video asked for, with fragmented MP4 (CMAF) segments,
/// as the CDN's hls resource serves it once it is ready.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetHls {
    /// `preparing` until the stream is saved, `ready` once `renditions` lists it, `unavailable`
    /// when it won't be prepared: see `reason`.
    pub status: AssetHlsStatus,
    /// Why an `unavailable` stream isn't prepared: `allowance-used`, `billing-required`,
    /// `spend-limit`, `processing-failed` or `content-not-kept`. `None` otherwise.
    #[serde(default)]
    pub reason: Option<AssetHlsUnavailableReason>,
    /// Every rendition, video from the largest down, then audio; empty until the stream is ready.
    #[serde(default)]
    pub renditions: Vec<AssetHlsRendition>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetHls, _>")]
    pub extra: HashMap<String, Value>,
}

string_enum! {
    /// What a rendition of the adaptive stream carries.
    AssetHlsRenditionKind {
        /// A picture size. Video renditions carry no sound; they play with the audio rendition.
        Video = "video",
        /// The audio.
        Audio = "audio",
    }
}

/// One rendition of the adaptive stream, as the HLS master playlist lists it.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetHlsRendition {
    /// Whether it is a picture size or the audio.
    pub kind: AssetHlsRenditionKind,
    /// The picture width in pixels; `None` for audio.
    #[serde(default)]
    pub width: Option<u32>,
    /// The picture height in pixels; `None` for audio.
    #[serde(default)]
    pub height: Option<u32>,
    /// The peak bit rate in bits per second, counting the audio a video rendition plays with.
    pub bandwidth: u64,
    /// The rendition's codecs as RFC 6381 names, such as `avc1.64001f`.
    pub codecs: String,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetHlsRendition, _>")]
    pub extra: HashMap<String, Value>,
}

/// A still image for an asset, as the CDN's preview resource serves it: the image itself, a
/// document's first page or slide, a website's first screen, a video's poster frame or an audio
/// waveform.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetPreview {
    /// The width in pixels of the source still image, before the preview is sized or
    /// transformed.
    #[serde(default)]
    pub width: Option<u32>,
    /// The height in pixels of the source still image, like `width`.
    #[serde(default)]
    pub height: Option<u32>,
    /// A ThumbHash placeholder you can render while any view of the asset loads (also served as
    /// a PNG at the placeholder resource).
    #[serde(default)]
    pub thumbhash: Option<String>,
    /// The average colour of the source still image, a placeholder for any view of the asset.
    #[serde(default)]
    pub average_color: Option<String>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetPreview, _>")]
    pub extra: HashMap<String, Value>,
}

/// Digests of an asset's uploaded content.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct Checksums {
    /// The MD5 digest.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub md5: Option<String>,
    /// The SHA-1 digest.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha1: Option<String>,
    /// The SHA-256 digest.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
    /// The SHA-384 digest.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha384: Option<String>,
    /// The SHA-512 digest.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha512: Option<String>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<Checksums, _>")]
    pub extra: HashMap<String, Value>,
}

/// A safety hold.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SafetyHold {
    /// Why the asset is held.
    pub reason: SafetyHoldReason,
    /// Milliseconds since the Unix epoch.
    pub placed_at: u64,
    /// Milliseconds since the Unix epoch.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disposed_at: Option<u64>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<SafetyHold, _>")]
    pub extra: HashMap<String, Value>,
}

/// Extracted text.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ExtractedText {
    /// `String` (inline `content`) or `Document` (stored separately under `id`).
    #[serde(rename = "type")]
    pub extraction_type: ExtractedTextType,
    /// The text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    /// The document ID.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<ExtractedText, _>")]
    pub extra: HashMap<String, Value>,
}

/// Descriptive metadata embedded in an uploaded image. Each text field is `None` when the file
/// doesn't record it.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct FileMetadata {
    /// When the picture was taken, as the file records it: an ISO 8601 date and time, such as
    /// `2026-05-01T12:30:00+01:00`. It includes the UTC offset only when the file records one;
    /// without it, the time is the camera's local time.
    #[serde(default)]
    pub captured_at: Option<String>,
    /// The camera manufacturer, such as `Canon`.
    #[serde(default)]
    pub camera_make: Option<String>,
    /// The camera or phone model, such as `EOS R5`.
    #[serde(default)]
    pub camera_model: Option<String>,
    /// The lens model.
    #[serde(default)]
    pub lens_model: Option<String>,
    /// The software that created or last edited the file.
    #[serde(default)]
    pub software: Option<String>,
    /// The creator or artist the file names. Sensitive: recorded only when
    /// `store_sensitive_metadata` is on.
    #[serde(default)]
    pub creator: Option<String>,
    /// The copyright notice the file declares.
    #[serde(default)]
    pub copyright: Option<String>,
    /// The IPTC digital source type the file declares, such as `digitalCapture` for a camera
    /// photo or `trainedAlgorithmicMedia` for generated media. Files can declare any value, so
    /// treat it as a claim.
    #[serde(default)]
    pub digital_source_type: Option<String>,
    /// Whether the uploaded file embedded GPS coordinates, whatever `store_sensitive_metadata` is
    /// set to.
    pub contains_location: bool,
    /// Where the picture was taken, from its GPS coordinates. Sensitive: recorded only when
    /// `store_sensitive_metadata` is on.
    #[serde(default)]
    pub location: Option<FileMetadataLocation>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<FileMetadata, _>")]
    pub extra: HashMap<String, Value>,
}

/// A GPS position in decimal degrees.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct FileMetadataLocation {
    /// The latitude, from -90 to 90.
    pub latitude: f64,
    /// The longitude, from -180 to 180.
    pub longitude: f64,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<FileMetadataLocation, _>")]
    pub extra: HashMap<String, Value>,
}

/// A direct CDN transform, applied in one pass: a selector string or structured
/// [`ImageTransformOptions`]. With a lens, its options replace the lens's.
///
/// `"width=320".into()` and `ImageTransformOptions::new().width(320).into()` both convert into it.
/// Structured options serialize to a selector such as `fit=cover,width=640`: option keys
/// sorted, nested objects as dotted keys (`border.color`), hex colours without `#` and values
/// percent-encoded, so equal transforms share a URL.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq)]
pub enum CdnTransform {
    /// Comma-separated options, such as `fit=cover,width=1024`.
    Selector(String),
    /// Structured options (boxed, as they are large). At least one is required.
    Options(Box<ImageTransformOptions>),
}
impl CdnTransform {
    /// Whether this is an empty selector string, which means no transform.
    pub fn is_empty(&self) -> bool {
        matches!(self, Self::Selector(value) if value.is_empty())
    }
    /// The selector string sent to the API and CDN. Fails with `sdk/invalid-argument` for a
    /// selector containing `/`, `..`, `?` or `#` or starting with `@`, for no options, for an
    /// option name (such as a key in `extra`) that is not a lower-case letter followed by letters
    /// and digits, and for an
    /// array value. Which options and values are valid is the CDN's to decide: it refuses others
    /// with `transform-options/invalid`.
    pub fn selector(&self) -> crate::Result<String> {
        let options = match self {
            Self::Selector(value) => {
                // A transform is one path segment of options: it must not add a segment, lens,
                // query or fragment.
                if value.contains(['/', '?', '#']) || value.contains("..") || value.starts_with('@')
                {
                    return Err(transform_error(
                        "Transform cannot contain \"/\", \"..\", \"?\" or \"#\", or start with \"@\"",
                    ));
                }
                return Ok(value.clone());
            }
            Self::Options(options) => options,
        };
        let mut pairs = Vec::new();
        let value = serde_json::to_value(options.as_ref())
            .map_err(|cause| transform_error(&cause.to_string()))?;
        match value {
            Value::Object(options) => append_transform_options(&mut pairs, None, &options)?,
            _ => return Err(transform_error("Transform options must be an object")),
        }
        if pairs.is_empty() {
            return Err(transform_error("A transform needs at least one option"));
        }
        Ok(pairs.join(","))
    }
}
impl From<&str> for CdnTransform {
    fn from(value: &str) -> Self {
        Self::Selector(value.into())
    }
}
impl From<String> for CdnTransform {
    fn from(value: String) -> Self {
        Self::Selector(value)
    }
}
impl From<ImageTransformOptions> for CdnTransform {
    fn from(value: ImageTransformOptions) -> Self {
        Self::Options(Box::new(value))
    }
}
impl Serialize for CdnTransform {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let selector = self.selector().map_err(serde::ser::Error::custom)?;
        serializer.serialize_str(&selector)
    }
}
impl<'de> Deserialize<'de> for CdnTransform {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(untagged)]
        enum Repr {
            Selector(String),
            Options(Box<ImageTransformOptions>),
        }
        Ok(match Repr::deserialize(deserializer)? {
            Repr::Selector(value) => Self::Selector(value),
            Repr::Options(options) => Self::Options(options),
        })
    }
}

fn transform_error(message: &str) -> crate::Error {
    crate::Error::new(crate::ErrorCode::InvalidArgument, message)
}
/// Options that hold colours, written as hex without `#` in a selector.
// <generated: image-transform-colours>
// Generated by packages/sdk-contract/generate.ts from IMAGE_TRANSFORM_OPTIONS_SCHEMA; do not edit.
/// Options that hold colours, written as hex without `#` in a selector.
const TRANSFORM_COLOUR_KEYS: &[&str] = &[
    "background",
    "border.color",
    "tint",
    "duotone.dark",
    "duotone.light",
    "colorize.color",
    "outline.color",
    "replaceColor.from",
    "replaceColor.to",
    "makeTransparent.color",
    "shadow.color",
    "trim.border.color",
    "overlays.*.color",
    "overlays.*.strokeColor",
    "overlays.*.background",
];
// </generated: image-transform-colours>

/// Whether `part` of a selector key is a list item's index (`overlays.0.asset`): no leading zeros.
pub(crate) fn is_transform_index(part: &str) -> bool {
    (1..=3).contains(&part.len())
        && part.bytes().all(|b| b.is_ascii_digit())
        && (part == "0" || !part.starts_with('0'))
}

/// `key` with a list item's index as `*`.
fn transform_key_pattern(key: &str) -> String {
    let key: Vec<&str> = key
        .split('.')
        .map(|part| if is_transform_index(part) { "*" } else { part })
        .collect();
    key.join(".")
}

/// Whether `key` holds a colour, matching `TRANSFORM_COLOUR_KEYS` with a list item's index as `*`.
pub(crate) fn is_transform_colour_key(key: &str) -> bool {
    TRANSFORM_COLOUR_KEYS.contains(&transform_key_pattern(key).as_str())
}

/// Whether `key`'s value is text even when it reads as a number, such as `aspectRatio=1.5`.
#[cfg(feature = "testing")]
pub(crate) fn is_transform_text_key(key: &str) -> bool {
    ["overlays.*.text", "pages", "aspectRatio"].contains(&transform_key_pattern(key).as_str())
}

/// Whether `name` is a transform option name: a lower-case letter, then letters and digits.
fn is_transform_option_name(name: &str) -> bool {
    let mut bytes = name.bytes();
    bytes.next().is_some_and(|b| b.is_ascii_lowercase()) && bytes.all(|b| b.is_ascii_alphanumeric())
}

/// A colour option's hex value without `#`, in lower case, or `None` if it is not `#` and 3, 4,
/// 6 or 8 hex digits.
fn hex_colour(value: &str) -> Option<String> {
    let digits = value.strip_prefix('#')?;
    (matches!(digits.len(), 3 | 4 | 6 | 8) && digits.bytes().all(|b| b.is_ascii_hexdigit()))
        .then(|| digits.to_ascii_lowercase())
}

/// Appends `key=value` pairs, keys sorted at every level and a list's items under their index.
fn append_transform_options(
    pairs: &mut Vec<String>,
    parent: Option<&str>,
    options: &serde_json::Map<String, Value>,
) -> crate::Result<()> {
    let mut keys: Vec<&String> = options.keys().collect();
    // Option names are ASCII, so byte order is JavaScript's UTF-16 order.
    keys.sort();
    for key in keys {
        let full = match parent {
            Some(parent) => format!("{parent}.{key}"),
            None => key.clone(),
        };
        if !is_transform_option_name(key) {
            return Err(transform_error(&format!(
                "Transform option \"{full}\" is not a valid name"
            )));
        }
        let text = match &options[key] {
            Value::Null => continue,
            Value::Object(child) => {
                append_transform_options(pairs, Some(&full), child)?;
                continue;
            }
            Value::Array(items) => {
                // A list's items keep their order, each under its index.
                for (index, item) in items.iter().enumerate() {
                    let Value::Object(item) = item else {
                        return Err(transform_error(&format!(
                            "Item {index} of transform option \"{full}\" must be an object"
                        )));
                    };
                    let count = pairs.len();
                    append_transform_options(pairs, Some(&format!("{full}.{index}")), item)?;
                    if pairs.len() == count {
                        return Err(transform_error(&format!(
                            "Item {index} of transform option \"{full}\" has no options"
                        )));
                    }
                }
                continue;
            }
            Value::String(value) if is_transform_colour_key(&full) => {
                hex_colour(value).unwrap_or_else(|| value.clone())
            }
            Value::String(value) => value.clone(),
            Value::Bool(value) => value.to_string(),
            Value::Number(value) => js_number(value),
        };
        pairs.push(format!("{full}={}", encode_transform_component(&text)));
    }
    Ok(())
}
/// Percent-encodes everything except RFC 3986 unreserved characters (`A-Z a-z 0-9 - . _ ~`).
fn encode_transform_component(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || b"-._~".contains(&byte) {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}
/// Formats a number as JavaScript's `String(number)` does.
fn js_number(value: &serde_json::Number) -> String {
    let float = match value.as_f64() {
        Some(float) if value.is_f64() => float,
        _ => return value.to_string(),
    };
    if float == 0.0 {
        return "0".into();
    }
    // `{:e}` gives the shortest round-trip digits, e.g. `1.5e0`.
    let exp_form = format!("{:e}", float.abs());
    let (mantissa, exponent) = exp_form.split_once('e').unwrap_or((&exp_form, "0"));
    let digits: String = mantissa.chars().filter(|c| *c != '.').collect();
    let exponent: i32 = exponent.parse().unwrap_or(0);
    let (k, n) = (digits.len() as i32, exponent + 1);
    let body = if k <= n && n <= 21 {
        format!("{digits}{}", "0".repeat((n - k) as usize))
    } else if 0 < n && n <= 21 {
        format!("{}.{}", &digits[..n as usize], &digits[n as usize..])
    } else if -6 < n && n <= 0 {
        format!("0.{}{digits}", "0".repeat((-n) as usize))
    } else {
        let sign = if n - 1 < 0 { '-' } else { '+' };
        let rest = if k > 1 {
            format!("{}.{}", &digits[..1], &digits[1..])
        } else {
            digits.clone()
        };
        format!("{rest}e{sign}{}", (n - 1).abs())
    };
    if float < 0.0 {
        format!("-{body}")
    } else {
        body
    }
}

/// An image quality: a number from 1 to 100 or a level.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ImageQuality {
    /// A number from 1 to 100.
    Value(u32),
    /// A level, such as `High`.
    Level(ImageQualityLevel),
}
impl From<u32> for ImageQuality {
    fn from(value: u32) -> Self {
        Self::Value(value)
    }
}
impl From<ImageQualityLevel> for ImageQuality {
    fn from(value: ImageQualityLevel) -> Self {
        Self::Level(value)
    }
}

/// A pixel width or automatic sizing from browser hints.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ImageWidth {
    /// A number from 1 to 10,000.
    Value(u32),
    /// Automatic sizing.
    Mode(ImageWidthMode),
}
impl From<u32> for ImageWidth {
    fn from(value: u32) -> Self {
        Self::Value(value)
    }
}
impl From<ImageWidthMode> for ImageWidth {
    fn from(value: ImageWidthMode) -> Self {
        Self::Mode(value)
    }
}

/// Where to crop from: a named position or a point.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Gravity {
    /// A named position, such as `Face`.
    Position(GravityPosition),
    /// A point.
    Point(GravityPoint),
}
impl From<GravityPosition> for Gravity {
    fn from(value: GravityPosition) -> Self {
        Self::Position(value)
    }
}

/// A crop gravity point.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct GravityPoint {
    /// How `x` and `y` are interpreted.
    pub mode: GravityMode,
    /// The horizontal position from 0 to 1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub x: Option<f64>,
    /// The vertical position from 0 to 1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub y: Option<f64>,
    /// How much closer to crop on the point, 1 to 10, when `fit` crops to a size: 1 if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zoom: Option<f64>,
}
impl GravityPoint {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            mode: Default::default(),
            x: Default::default(),
            y: Default::default(),
            zoom: Default::default(),
        }
    }
}
impl GravityPoint {
    /// Options with `mode`; set the rest with the methods below.
    pub fn new(mode: impl Into<GravityMode>) -> Self {
        Self {
            mode: mode.into(),
            x: Default::default(),
            y: Default::default(),
            zoom: Default::default(),
        }
    }
    /// The horizontal position from 0 to 1.
    pub fn x(mut self, value: f64) -> Self {
        self.x = Some(value);
        self
    }
    /// How much closer to crop on the point, 1 to 10, when `fit` crops to a size.
    pub fn zoom(mut self, value: f64) -> Self {
        self.zoom = Some(value);
        self
    }
    /// The vertical position from 0 to 1.
    pub fn y(mut self, value: f64) -> Self {
        self.y = Some(value);
        self
    }
}

/// A border drawn around the image.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ImageBorder {
    /// The colour, e.g. `#fff`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// The width in pixels.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<f64>,
}
impl ImageBorder {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The colour, e.g. `#fff`.
    pub fn color(mut self, value: impl Into<String>) -> Self {
        self.color = Some(value.into());
        self
    }
    /// The width in pixels.
    pub fn width(mut self, value: f64) -> Self {
        self.width = Some(value);
        self
    }
}

/// A layer drawn over the image: an image asset (`asset`) or text (`text`).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ImageOverlay {
    /// The ID of an image asset of the same project to draw, such as a logo. It must be public
    /// and allowed by moderation. Give `asset` or `text`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset: Option<String>,
    /// Text to draw, on one line, up to 100 characters: Latin letters, digits, spaces and common
    /// punctuation and symbols.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// The text's font: `sans` if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font: Option<ImageOverlayFont>,
    /// Draws the text in bold.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bold: Option<bool>,
    /// Alignment for multi-line text overlays: `left` if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub align: Option<ImageOverlayTextAlign>,
    /// The text's size in pixels, 4 to 400, before `dpr`: 32 if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<u32>,
    /// The text colour, such as `#ffffff`: white if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// Outline colour around overlay text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke_color: Option<String>,
    /// Outline width in pixels around overlay text, before `dpr`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke_width: Option<f64>,
    /// The most of the image's width the text takes, 0.05 to 1: longer lines wrap between words.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_width: Option<f64>,
    /// Draws a box of this colour, such as `#00000080`, behind the text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    /// Corner radius in pixels for an image layer or text background box, before `dpr`, or `max`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub radius: Option<ImageOverlayRadius>,
    /// Clockwise rotation angle in degrees around the layer's centre.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotate: Option<i32>,
    /// Where the layer is placed: `center` if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gravity: Option<ImageOverlayGravity>,
    /// Pixels to move the layer from its edge towards the middle, before `dpr`; from the centre,
    /// to the right.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub x: Option<i32>,
    /// Pixels to move the layer from its edge towards the middle, before `dpr`; from the centre,
    /// down.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub y: Option<i32>,
    /// An image layer's width as a fraction of the image's width, 0.01 to 1: 0.25 if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scale: Option<f64>,
    /// The layer's opacity, 0 to 1: 1 if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opacity: Option<f64>,
    /// Blend mode for compositing the layer: `normal` if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blend: Option<ImageOverlayBlendMode>,
    /// Repeats the layer across the whole image, from its position.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tile: Option<bool>,
    /// Pixels of space between repeated tiles, before `dpr`: 0 if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gap: Option<u32>,
    /// An image layer's width in pixels, before `dpr`, up to the image's own width. Replaces
    /// `scale`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    /// Seconds into a delivered video or animated GIF at which the layer appears, after
    /// `time` and `speed` apply: 0 if unset. Videos only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<f64>,
    /// Seconds into a delivered video or animated GIF at which the layer disappears, more than
    /// `start`: when the video ends if unset. Videos only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<f64>,
}
impl ImageOverlay {
    /// A layer with nothing set; give `asset` or `text`, then the rest, with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The ID of an image asset of the same project to draw, such as a logo. It must be public
    /// and allowed by moderation. Give `asset` or `text`.
    pub fn asset(mut self, value: impl Into<String>) -> Self {
        self.asset = Some(value.into());
        self
    }
    /// Text to draw, on one line, up to 100 characters: Latin letters, digits, spaces and common
    /// punctuation and symbols.
    pub fn text(mut self, value: impl Into<String>) -> Self {
        self.text = Some(value.into());
        self
    }
    /// The text's font: `sans` if unset.
    pub fn font(mut self, value: impl Into<ImageOverlayFont>) -> Self {
        self.font = Some(value.into());
        self
    }
    /// Draws the text in bold.
    pub fn bold(mut self, value: bool) -> Self {
        self.bold = Some(value);
        self
    }
    /// The text's size in pixels, 4 to 400, before `dpr`: 32 if unset.
    pub fn size(mut self, value: u32) -> Self {
        self.size = Some(value);
        self
    }
    /// The text colour, such as `#ffffff`: white if unset.
    pub fn color(mut self, value: impl Into<String>) -> Self {
        self.color = Some(value.into());
        self
    }
    /// Draws a box of this colour, such as `#00000080`, behind the text.
    pub fn background(mut self, value: impl Into<String>) -> Self {
        self.background = Some(value.into());
        self
    }
    /// Where the layer is placed: `center` if unset.
    pub fn gravity(mut self, value: impl Into<ImageOverlayGravity>) -> Self {
        self.gravity = Some(value.into());
        self
    }
    /// Pixels to move the layer from its edge towards the middle, before `dpr`; from the centre,
    /// to the right.
    pub fn x(mut self, value: i32) -> Self {
        self.x = Some(value);
        self
    }
    /// Pixels to move the layer from its edge towards the middle, before `dpr`; from the centre,
    /// down.
    pub fn y(mut self, value: i32) -> Self {
        self.y = Some(value);
        self
    }
    /// An image layer's width as a fraction of the image's width, 0.01 to 1: 0.25 if unset.
    pub fn scale(mut self, value: f64) -> Self {
        self.scale = Some(value);
        self
    }
    /// The layer's opacity, 0 to 1: 1 if unset.
    pub fn opacity(mut self, value: f64) -> Self {
        self.opacity = Some(value);
        self
    }
    /// Blend mode for compositing the layer: `normal` if unset.
    pub fn blend(mut self, value: impl Into<ImageOverlayBlendMode>) -> Self {
        self.blend = Some(value.into());
        self
    }
    /// An image layer's width in pixels, before `dpr`, up to the image's own width. Replaces
    /// `scale`.
    pub fn width(mut self, value: u32) -> Self {
        self.width = Some(value);
        self
    }
    /// Seconds into a delivered video or animated GIF at which the layer appears, after
    /// `time` and `speed` apply: 0 if unset. Videos only.
    pub fn start(mut self, value: f64) -> Self {
        self.start = Some(value);
        self
    }
    /// Seconds into a delivered video or animated GIF at which the layer disappears, more than
    /// `start`: when the video ends if unset. Videos only.
    pub fn end(mut self, value: f64) -> Self {
        self.end = Some(value);
        self
    }
    /// Repeats the layer across the whole image, from its position.
    pub fn tile(mut self, value: bool) -> Self {
        self.tile = Some(value);
        self
    }
    /// Alignment for multi-line text overlays: `left` if unset.
    pub fn align(mut self, value: impl Into<ImageOverlayTextAlign>) -> Self {
        self.align = Some(value.into());
        self
    }
    /// Outline colour around overlay text.
    pub fn stroke_color(mut self, value: impl Into<String>) -> Self {
        self.stroke_color = Some(value.into());
        self
    }
    /// Outline width in pixels around overlay text, before `dpr`.
    pub fn stroke_width(mut self, value: f64) -> Self {
        self.stroke_width = Some(value);
        self
    }
    /// The most of the image's width the text takes, 0.05 to 1: longer lines wrap between words.
    pub fn max_width(mut self, value: f64) -> Self {
        self.max_width = Some(value);
        self
    }
    /// Corner radius in pixels for an image layer or text background box, before `dpr`, or `max`.
    pub fn radius(mut self, value: impl Into<ImageOverlayRadius>) -> Self {
        self.radius = Some(value.into());
        self
    }
    /// Clockwise rotation angle in degrees around the layer's centre.
    pub fn rotate(mut self, value: i32) -> Self {
        self.rotate = Some(value);
        self
    }
    /// Pixels of space between repeated tiles, before `dpr`: 0 if unset.
    pub fn gap(mut self, value: u32) -> Self {
        self.gap = Some(value);
        self
    }
}

/// Corner radius in pixels or a named mask mode.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ImageRadius {
    /// A radius in pixels.
    Pixels(u32),
    /// A named mask mode, such as `Max`.
    Mode(ImageRadiusMode),
}
impl From<u32> for ImageRadius {
    fn from(value: u32) -> Self {
        Self::Pixels(value)
    }
}
impl From<ImageRadiusMode> for ImageRadius {
    fn from(value: ImageRadiusMode) -> Self {
        Self::Mode(value)
    }
}

/// Corner radius in pixels for an overlay image or text background box, or a named mask mode.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ImageOverlayRadius {
    /// A radius in pixels.
    Pixels(u32),
    /// A named mask mode, such as `Max`.
    Mode(ImageOverlayRadiusMode),
}
impl From<u32> for ImageOverlayRadius {
    fn from(value: u32) -> Self {
        Self::Pixels(value)
    }
}
impl From<ImageOverlayRadiusMode> for ImageOverlayRadius {
    fn from(value: ImageOverlayRadiusMode) -> Self {
        Self::Mode(value)
    }
}

/// Maps luminance from `dark` (shadows) to `light` (highlights).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ImageDuotone {
    /// Shadow colour.
    pub dark: String,
    /// Highlight colour.
    pub light: String,
}
impl ImageDuotone {
    /// Duotone colours from shadows (`dark`) to highlights (`light`).
    pub fn new(dark: impl Into<String>, light: impl Into<String>) -> Self {
        Self {
            dark: dark.into(),
            light: light.into(),
        }
    }
}

/// Blends the image towards a colour.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ImageColorize {
    /// Target colour.
    pub color: String,
    /// Blend strength percentage, 0 to 100: 50 if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub strength: Option<f64>,
}
impl ImageColorize {
    /// Blends towards `color`.
    pub fn new(color: impl Into<String>) -> Self {
        Self {
            color: color.into(),
            strength: None,
        }
    }
    /// Blend strength percentage, 0 to 100: 50 if unset.
    pub fn strength(mut self, value: f64) -> Self {
        self.strength = Some(value);
        self
    }
}

/// Draws an outline around opaque areas of the image.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ImageOutline {
    /// Outline width in pixels, 1 to 100, before `dpr`: 5 if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<f64>,
    /// Outline colour: `#000000` if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}
impl ImageOutline {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Outline width in pixels, 1 to 100, before `dpr`: 5 if unset.
    pub fn width(mut self, value: f64) -> Self {
        self.width = Some(value);
        self
    }
    /// Outline colour: `#000000` if unset.
    pub fn color(mut self, value: impl Into<String>) -> Self {
        self.color = Some(value.into());
        self
    }
}

/// Replaces pixels matching one colour with another.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ImageReplaceColor {
    /// Source colour to replace.
    pub from: String,
    /// Replacement colour.
    pub to: String,
    /// Colour match tolerance percentage, 0 to 100: 20 if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tolerance: Option<f64>,
}
impl ImageReplaceColor {
    /// Replaces pixels matching `from` with `to`.
    pub fn new(from: impl Into<String>, to: impl Into<String>) -> Self {
        Self {
            from: from.into(),
            to: to.into(),
            tolerance: None,
        }
    }
    /// Colour match tolerance percentage, 0 to 100: 20 if unset.
    pub fn tolerance(mut self, value: f64) -> Self {
        self.tolerance = Some(value);
        self
    }
}

/// Makes pixels matching a colour transparent.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ImageMakeTransparent {
    /// Colour to make transparent; top-left pixel colour if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// Colour match tolerance percentage, 0 to 100: 10 if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tolerance: Option<f64>,
}
impl ImageMakeTransparent {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Colour to make transparent; top-left pixel colour if unset.
    pub fn color(mut self, value: impl Into<String>) -> Self {
        self.color = Some(value.into());
        self
    }
    /// Colour match tolerance percentage, 0 to 100: 10 if unset.
    pub fn tolerance(mut self, value: f64) -> Self {
        self.tolerance = Some(value);
        self
    }
}

/// Fades one edge of the image smoothly to transparent.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ImageGradientFade {
    /// Fade span percentage, 0 to 100: 50 if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub strength: Option<f64>,
    /// Edge to fade: `bottom` if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub direction: Option<ImageGradientFadeDirection>,
}
impl ImageGradientFade {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Fade span percentage, 0 to 100: 50 if unset.
    pub fn strength(mut self, value: f64) -> Self {
        self.strength = Some(value);
        self
    }
    /// Edge to fade: `bottom` if unset.
    pub fn direction(mut self, value: impl Into<ImageGradientFadeDirection>) -> Self {
        self.direction = Some(value.into());
        self
    }
}

/// Draws a drop shadow behind the image.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ImageDropShadow {
    /// Shadow blur radius in pixels, 0 to 200, before `dpr`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blur: Option<f64>,
    /// Horizontal shadow offset in pixels, before `dpr`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub x: Option<i32>,
    /// Vertical shadow offset in pixels, before `dpr`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub y: Option<i32>,
    /// Shadow colour: `#00000080` if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}
impl ImageDropShadow {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Shadow blur radius in pixels, 0 to 200, before `dpr`.
    pub fn blur(mut self, value: f64) -> Self {
        self.blur = Some(value);
        self
    }
    /// Horizontal shadow offset in pixels, before `dpr`.
    pub fn x(mut self, value: i32) -> Self {
        self.x = Some(value);
        self
    }
    /// Vertical shadow offset in pixels, before `dpr`.
    pub fn y(mut self, value: i32) -> Self {
        self.y = Some(value);
        self
    }
    /// Shadow colour: `#00000080` if unset.
    pub fn color(mut self, value: impl Into<String>) -> Self {
        self.color = Some(value.into());
        self
    }
}

/// Contact-sheet thumbnail sprite PNG grid options for a video preview.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ImageSpriteOptions {
    /// Number of thumbnail columns in the sprite grid, 1 to 20.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub columns: Option<u32>,
    /// Number of thumbnail rows in the sprite grid, 1 to 20.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rows: Option<u32>,
    /// Width of each thumbnail tile in pixels, 32 to 640.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    /// Seconds between sprite thumbnails, 0.5 to 300.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub interval: Option<f64>,
}
impl ImageSpriteOptions {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Number of thumbnail columns in the sprite grid, 1 to 20.
    pub fn columns(mut self, value: u32) -> Self {
        self.columns = Some(value);
        self
    }
    /// Number of thumbnail rows in the sprite grid, 1 to 20.
    pub fn rows(mut self, value: u32) -> Self {
        self.rows = Some(value);
        self
    }
    /// Width of each thumbnail tile in pixels, 32 to 640.
    pub fn width(mut self, value: u32) -> Self {
        self.width = Some(value);
        self
    }
    /// Seconds between sprite thumbnails, 0.5 to 300.
    pub fn interval(mut self, value: f64) -> Self {
        self.interval = Some(value);
        self
    }
}

/// Generates a contact-sheet thumbnail sprite PNG of a video preview.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ImageSprite {
    /// `true` for a default 5x5 grid or `false` to disable.
    Enabled(bool),
    /// Grid layout and tile width settings.
    Options(ImageSpriteOptions),
}
impl From<bool> for ImageSprite {
    fn from(value: bool) -> Self {
        Self::Enabled(value)
    }
}
impl From<ImageSpriteOptions> for ImageSprite {
    fn from(value: ImageSpriteOptions) -> Self {
        Self::Options(value)
    }
}

string_enum! {
    /// A named trim mode.
    TrimMode {
        /// Trim a uniform border.
        Border = "border",
    }
}

/// What to trim from the image edges.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Trim {
    /// A named mode, such as `Border`.
    Mode(TrimMode),
    /// Pixels to trim from each edge, or the size to trim to.
    Edges(TrimEdges),
}
impl From<TrimMode> for Trim {
    fn from(value: TrimMode) -> Self {
        Self::Mode(value)
    }
}
impl From<TrimEdges> for Trim {
    fn from(value: TrimEdges) -> Self {
        Self::Edges(value)
    }
}

/// Pixels to trim from each edge.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct TrimEdges {
    /// Pixels from the top.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub top: Option<f64>,
    /// Pixels from the bottom.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bottom: Option<f64>,
    /// Pixels from the left.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub left: Option<f64>,
    /// Pixels from the right.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub right: Option<f64>,
    /// The width to trim to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<f64>,
    /// The height to trim to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<f64>,
    /// Also trim a uniform border.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub border: Option<TrimBorder>,
}
impl TrimEdges {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Pixels from the top.
    pub fn top(mut self, value: f64) -> Self {
        self.top = Some(value);
        self
    }
    /// Pixels from the bottom.
    pub fn bottom(mut self, value: f64) -> Self {
        self.bottom = Some(value);
        self
    }
    /// Pixels from the left.
    pub fn left(mut self, value: f64) -> Self {
        self.left = Some(value);
        self
    }
    /// Pixels from the right.
    pub fn right(mut self, value: f64) -> Self {
        self.right = Some(value);
        self
    }
    /// The width to trim to.
    pub fn width(mut self, value: f64) -> Self {
        self.width = Some(value);
        self
    }
    /// The height to trim to.
    pub fn height(mut self, value: f64) -> Self {
        self.height = Some(value);
        self
    }
    /// Also trim a uniform border.
    pub fn border(mut self, value: impl Into<TrimBorder>) -> Self {
        self.border = Some(value.into());
        self
    }
}

/// Whether and how to trim a uniform border.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum TrimBorder {
    /// Trim it (`true`) or not.
    Enabled(bool),
    /// Trim it with these settings.
    Options(TrimBorderOptions),
}

/// How to detect and keep a uniform border.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct TrimBorderOptions {
    /// The border colour; detected when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// How far colours may differ from it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tolerance: Option<f64>,
    /// Pixels of border to keep.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub keep: Option<f64>,
}
impl TrimBorderOptions {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The border colour; detected when unset.
    pub fn color(mut self, value: impl Into<String>) -> Self {
        self.color = Some(value.into());
        self
    }
    /// How far colours may differ from it.
    pub fn tolerance(mut self, value: f64) -> Self {
        self.tolerance = Some(value);
        self
    }
    /// Pixels of border to keep.
    pub fn keep(mut self, value: f64) -> Self {
        self.keep = Some(value);
        self
    }
}

/// Regions found when the image was processed, blurred before any other option applies.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageRedaction {
    /// Blur text regions. Text regions need OCR on the upload.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<bool>,
    /// Blur regions holding personal information.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub personal_information: Option<bool>,
    /// Preview. Blur the faces face detection found. Face boxes need face detection on the upload.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub faces: Option<bool>,
}

// <generated: image-transform-options>
// Generated by packages/sdk-contract/generate.ts from IMAGE_TRANSFORM_OPTIONS_SCHEMA; do not edit.
string_enum! {
    /// The output format. `auto`, or leaving it out, serves the best format the browser accepts.
    ImageFormat {
        /// The best format the browser accepts, as when `format` is left out.
        Auto = "auto",
        /// JPEG.
        Jpg = "jpg",
        /// PNG.
        Png = "png",
        /// WebP.
        Webp = "webp",
        /// AVIF.
        Avif = "avif",
        /// GIF (or animated GIF for video).
        Gif = "gif",
        /// PDF document (documents only).
        Pdf = "pdf",
        /// MP4 video (video only).
        Mp4 = "mp4",
        /// MP3 audio: an audio file, or a video's soundtrack.
        Mp3 = "mp3",
        /// AAC audio in M4A: an audio file, or a video's soundtrack.
        M4a = "m4a",
    }
}

string_enum! {
    /// Plays an audio or video clip or animated GIF backwards, or forwards then backwards. Takes up to 10 seconds: 5 if `duration` is unset.
    ImagePlayback {
        /// Plays backwards.
        Reverse = "reverse",
        /// Plays forwards, then backwards.
        Boomerang = "boomerang",
    }
}

string_enum! {
    ImageWidthMode {
        /// Choose a responsive width.
        Auto = "auto",
    }
}

string_enum! {
    /// What fills the space `fit=pad` adds, instead of `background`.
    ImagePadFill {
        /// A blurred copy of the image.
        Blur = "blur",
        /// The commonest colour along the image's edges.
        Auto = "auto",
    }
}

string_enum! {
    /// A named image quality.
    ImageQualityLevel {
        /// The default quality, as when `quality` is left out: `high`.
        Auto = "auto",
        /// Low quality, the smallest files.
        Low = "low",
        /// Medium quality.
        Medium = "medium",
        /// High quality.
        High = "high",
        /// Use low quality on slow or data-saving connections and high quality otherwise.
        SlowConnection = "slow-connection",
    }
}

string_enum! {
    /// How the image fits the `width` and `height`.
    ImageFit {
        /// Shrink to fit, never enlarge.
        ScaleDown = "scale-down",
        /// Fit inside the box, keeping the aspect ratio.
        Contain = "contain",
        /// Fit inside the box and pad to fill it with `background`.
        Pad = "pad",
        /// Stretch to fill the box.
        Squeeze = "squeeze",
        /// Fill the box, cropping the overflow.
        Cover = "cover",
        /// Crop to the box without enlarging.
        Crop = "crop",
        /// Crop to the requested aspect ratio without enlarging.
        AspectCrop = "aspect-crop",
        /// Enlarge to fit without shrinking.
        ScaleUp = "scale-up",
    }
}

string_enum! {
    /// How to enlarge an image when the fit allows it.
    ImageUpscale {
        /// Use interpolation.
        Interpolate = "interpolate",
        /// Use AI enlargement.
        Generate = "generate",
    }
}

string_enum! {
    /// Prefer faster encoding when negotiating the output format.
    ImageCompression {
        /// Prefer fast encoding.
        Fast = "fast",
    }
}

string_enum! {
    /// Flips the image horizontally (`h`), vertically (`v`) or both (`hv`).
    ImageFlip {
        /// Horizontally.
        H = "h",
        /// Vertically.
        V = "v",
        /// Both.
        Hv = "hv",
    }
}

string_enum! {
    /// Automatic tone or colour correction.
    ImageAutoTone {
        /// Balances contrast, colour cast and vibrance.
        Improve = "improve",
        /// Balances colour cast.
        Color = "color",
        /// Stretches tonal contrast.
        Contrast = "contrast",
        /// Adjusts overall brightness.
        Brightness = "brightness",
    }
}

string_enum! {
    ImageRadiusMode {
        /// Circular or pill mask using half the shorter side.
        Max = "max",
    }
}

string_enum! {
    /// Edge to fade: `bottom` if unset.
    ImageGradientFadeDirection {
        /// Fade the top edge.
        Top = "top",
        /// Fade the bottom edge.
        Bottom = "bottom",
        /// Fade the left edge.
        Left = "left",
        /// Fade the right edge.
        Right = "right",
    }
}

string_enum! {
    /// `foreground` removes the background.
    ImageSegment {
        /// Keep the foreground and remove the background.
        Foreground = "foreground",
    }
}

string_enum! {
    /// A named crop position.
    GravityPosition {
        /// Centre on detected faces.
        Face = "face",
        /// The left edge.
        Left = "left",
        /// The right edge.
        Right = "right",
        /// The top edge.
        Top = "top",
        /// The bottom edge.
        Bottom = "bottom",
        /// The centre.
        Center = "center",
        /// Chosen automatically.
        Auto = "auto",
        /// The most detailed area.
        Entropy = "entropy",
    }
}

string_enum! {
    /// How `x` and `y` place the point.
    GravityMode {
        /// `x` and `y` are fractions of the space left over after resizing.
        Remainder = "remainder",
        /// `x` and `y` are the centre of the crop box, as fractions of the image.
        BoxCenter = "box-center",
    }
}

string_enum! {
    /// The text's font: `sans` if unset.
    ImageOverlayFont {
        /// A sans-serif font.
        Sans = "sans",
        /// A serif font.
        Serif = "serif",
        /// A monospaced font.
        Mono = "mono",
    }
}

string_enum! {
    /// Alignment for multi-line text overlays: `left` if unset.
    ImageOverlayTextAlign {
        /// Left-aligned.
        Left = "left",
        /// Centred.
        Center = "center",
        /// Right-aligned.
        Right = "right",
    }
}

string_enum! {
    ImageOverlayRadiusMode {
        /// Circular or pill mask using half the shorter side.
        Max = "max",
    }
}

string_enum! {
    /// Where the layer is placed: `center` if unset.
    ImageOverlayGravity {
        /// The centre.
        Center = "center",
        /// The top edge, centred.
        Top = "top",
        /// The bottom edge, centred.
        Bottom = "bottom",
        /// The left edge, centred.
        Left = "left",
        /// The right edge, centred.
        Right = "right",
        /// The top left corner.
        TopLeft = "top-left",
        /// The top right corner.
        TopRight = "top-right",
        /// The bottom left corner.
        BottomLeft = "bottom-left",
        /// The bottom right corner.
        BottomRight = "bottom-right",
    }
}

string_enum! {
    /// Blend mode for compositing the layer: `normal` if unset.
    ImageOverlayBlendMode {
        /// Normal alpha compositing.
        Normal = "normal",
        /// Multiplies colours.
        Multiply = "multiply",
        /// Brightens by screening colours.
        Screen = "screen",
        /// Combines multiply and screen.
        Overlay = "overlay",
        /// Keeps the darker pixel.
        Darken = "darken",
        /// Keeps the lighter pixel.
        Lighten = "lighten",
    }
}

/// Image transform options; set only what you need.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ImageTransformOptions {
    /// The output format. `auto`, or leaving it out, serves the best format the browser accepts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub format: Option<ImageFormat>,
    /// Start time in seconds on audio or video, or a video's frame position, 0 or more.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time: Option<f64>,
    /// Length of a clip in seconds, 0.1 to 1800 for an MP4 of a video and 0.1 to 30 for audio, animated GIF and animated WebP.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
    /// Whether a video clip keeps its soundtrack (`false` mutes it).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio: Option<bool>,
    /// Frames per second for a video clip or animated GIF, 1 to 60.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fps: Option<f64>,
    /// Playback speed multiplier for audio, a video clip or animated GIF, 0.25 to 4.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speed: Option<f64>,
    /// Seconds to fade in video and audio from black or silence, 0 to 10.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fade_in: Option<f64>,
    /// Seconds to fade out video and audio to black or silence, 0 to 10.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fade_out: Option<f64>,
    /// Volume multiplier for audio or a video's soundtrack, 0 to 5: 0.5 halves it and 1 leaves it unchanged.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volume: Option<f64>,
    /// Brings audio or a video's soundtrack to a consistent loudness of -16 LUFS, before `volume` applies.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub normalize_audio: Option<bool>,
    /// Bitrate of audio or a video's soundtrack in kilobits a second, 32 to 320: 128 if unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_bitrate: Option<u32>,
    /// Plays an audio or video clip or animated GIF backwards, or forwards then backwards. Takes up to 10 seconds: 5 if `duration` is unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub playback: Option<ImagePlayback>,
    /// Draws a video's captions, made from its speech, onto the picture of an MP4 or animated WebP.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub captions: Option<bool>,
    /// Generates a contact-sheet thumbnail sprite PNG of a video preview: `true` for a 5x5 grid or an object setting grid layout and tile width.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sprite: Option<ImageSprite>,
    /// Draws one page of a PDF or rendered document (1-based) as an image.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page: Option<u32>,
    /// Selects PDF pages to extract into a PDF, in the order given, such as `1-3,5` (1-based, up to 200 pages). `last` is the last page, `5-` runs from page 5 to the last, and `last-1` reverses the document.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pages: Option<String>,
    /// Width in pixels, 1 to 10,000 after `dpr`, or `auto` to choose a width from browser hints.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<ImageWidth>,
    /// The height in pixels, 1 to 10,000 after `dpr`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    /// Width to height, such as `16:9` or `1.5`. Sets the side you leave out; with neither side, keeps the largest crop of that shape, up to 16 megapixels. Without a `fit`, crops without enlarging.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aspect_ratio: Option<String>,
    /// The pixel density, 1 to 3: multiplies the width, height and border width.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dpr: Option<f64>,
    /// `false` serves the first frame of an animated GIF or WebP.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anim: Option<bool>,
    /// The background colour, such as `#ffffff`, for padding and transparency.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    /// What fills the space `fit=pad` adds, instead of `background`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pad_fill: Option<ImagePadFill>,
    /// The blur radius.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blur: Option<f64>,
    /// Detects faces and blurs each with this radius, 1 to 250.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blur_faces: Option<u32>,
    /// Detects faces and pixelates each into blocks of this many pixels, 1 to 200.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pixelate_faces: Option<u32>,
    /// Blurs regions found when the image was processed, before any other option applies. Text needs OCR and faces need face detection. Missing results are rejected. Detection can miss regions.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub redact: Option<ImageRedaction>,
    /// A border drawn around the image.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub border: Option<ImageBorder>,
    /// The brightness factor.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub brightness: Option<f64>,
    /// The contrast factor.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contrast: Option<f64>,
    /// The quality: 1 to 100, or a level. Lossy output defaults to `auto`, which is `high`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quality: Option<ImageQuality>,
    /// How the image fits the `width` and `height`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fit: Option<ImageFit>,
    /// With face gravity, crop from loosely (0) to tightly (1) around faces.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zoom: Option<f64>,
    /// How to enlarge an image when the fit allows it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub upscale: Option<ImageUpscale>,
    /// Prefer faster encoding when negotiating the output format.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compression: Option<ImageCompression>,
    /// Flips the image horizontally (`h`), vertically (`v`) or both (`hv`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flip: Option<ImageFlip>,
    /// The gamma.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gamma: Option<f64>,
    /// Hue rotation in degrees, -180 to 180.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hue: Option<f64>,
    /// Selective saturation adjustment on less-saturated colours, -100 to 100.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vibrance: Option<f64>,
    /// Darkens the edges radially, 0 to 100.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vignette: Option<f64>,
    /// Pixelates the image into square blocks of this many pixels, 1 to 200.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pixelate: Option<u32>,
    /// Automatic tone or colour correction.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_tone: Option<ImageAutoTone>,
    /// Arbitrary clockwise rotation in degrees, -360 to 360, expanding the canvas to fit.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub angle: Option<f64>,
    /// Corner radius in pixels, 1 to 10,000 after `dpr`, or `max` for a circular or pill mask.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub radius: Option<ImageRadius>,
    /// Converts the image to grayscale.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grayscale: Option<bool>,
    /// Applies a warm sepia tone.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sepia: Option<bool>,
    /// Inverts image colours.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub invert: Option<bool>,
    /// Tints the image towards this hex colour.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tint: Option<String>,
    /// Maps luminance from `dark` (shadows) to `light` (highlights).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duotone: Option<ImageDuotone>,
    /// Blends the image towards a colour.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub colorize: Option<ImageColorize>,
    /// Draws an outline around opaque areas of the image.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outline: Option<ImageOutline>,
    /// Replaces pixels matching one colour with another.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replace_color: Option<ImageReplaceColor>,
    /// Makes pixels matching a colour transparent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub make_transparent: Option<ImageMakeTransparent>,
    /// Fades one edge of the image smoothly to transparent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gradient_fade: Option<ImageGradientFade>,
    /// Draws a drop shadow behind the image.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shadow: Option<ImageDropShadow>,
    /// `foreground` removes the background.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub segment: Option<ImageSegment>,
    /// Where to keep when cropping: a side, `face`, `auto`, or a point.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gravity: Option<Gravity>,
    /// The clockwise rotation in degrees. With `pages` or `format: pdf`, turns the PDF's pages.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotate: Option<u32>,
    /// The saturation factor.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub saturation: Option<f64>,
    /// The sharpen amount.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sharpen: Option<f64>,
    /// Trims the edges: `border` trims a detected border, or give edges and sizes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trim: Option<Trim>,
    /// Layers drawn over the image after every other option, in order, each over the last: images of the same project, such as a watermark, and text. At most 5.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub overlays: Option<Vec<ImageOverlay>>,
    /// Options this SDK version does not know, as received in a lens.
    #[serde(flatten)]
    pub extra: HashMap<String, Value>,
}

impl ImageTransformOptions {
    /// No options set.
    pub fn new() -> Self {
        Self::default()
    }

    /// The output format. `auto`, or leaving it out, serves the best format the browser accepts.
    pub fn format(mut self, value: impl Into<ImageFormat>) -> Self {
        self.format = Some(value.into());
        self
    }
    /// Start time in seconds on audio or video, or a video's frame position, 0 or more.
    pub fn time(mut self, value: f64) -> Self {
        self.time = Some(value);
        self
    }
    /// Length of a clip in seconds, 0.1 to 1800 for an MP4 of a video and 0.1 to 30 for audio, animated GIF and animated WebP.
    pub fn duration(mut self, value: f64) -> Self {
        self.duration = Some(value);
        self
    }
    /// Whether a video clip keeps its soundtrack (`false` mutes it).
    pub fn audio(mut self, value: bool) -> Self {
        self.audio = Some(value);
        self
    }
    /// Frames per second for a video clip or animated GIF, 1 to 60.
    pub fn fps(mut self, value: f64) -> Self {
        self.fps = Some(value);
        self
    }
    /// Playback speed multiplier for audio, a video clip or animated GIF, 0.25 to 4.
    pub fn speed(mut self, value: f64) -> Self {
        self.speed = Some(value);
        self
    }
    /// Seconds to fade in video and audio from black or silence, 0 to 10.
    pub fn fade_in(mut self, value: f64) -> Self {
        self.fade_in = Some(value);
        self
    }
    /// Seconds to fade out video and audio to black or silence, 0 to 10.
    pub fn fade_out(mut self, value: f64) -> Self {
        self.fade_out = Some(value);
        self
    }
    /// Volume multiplier for audio or a video's soundtrack, 0 to 5: 0.5 halves it and 1 leaves it unchanged.
    pub fn volume(mut self, value: f64) -> Self {
        self.volume = Some(value);
        self
    }
    /// Brings audio or a video's soundtrack to a consistent loudness of -16 LUFS, before `volume` applies.
    pub fn normalize_audio(mut self, value: bool) -> Self {
        self.normalize_audio = Some(value);
        self
    }
    /// Bitrate of audio or a video's soundtrack in kilobits a second, 32 to 320: 128 if unset.
    pub fn audio_bitrate(mut self, value: u32) -> Self {
        self.audio_bitrate = Some(value);
        self
    }
    /// Plays an audio or video clip or animated GIF backwards, or forwards then backwards. Takes up to 10 seconds: 5 if `duration` is unset.
    pub fn playback(mut self, value: impl Into<ImagePlayback>) -> Self {
        self.playback = Some(value.into());
        self
    }
    /// Draws a video's captions, made from its speech, onto the picture of an MP4 or animated WebP.
    pub fn captions(mut self, value: bool) -> Self {
        self.captions = Some(value);
        self
    }
    /// Generates a contact-sheet thumbnail sprite PNG of a video preview: `true` for a 5x5 grid or an object setting grid layout and tile width.
    pub fn sprite(mut self, value: impl Into<ImageSprite>) -> Self {
        self.sprite = Some(value.into());
        self
    }
    /// Draws one page of a PDF or rendered document (1-based) as an image.
    pub fn page(mut self, value: u32) -> Self {
        self.page = Some(value);
        self
    }
    /// Selects PDF pages to extract into a PDF, in the order given, such as `1-3,5` (1-based, up to 200 pages). `last` is the last page, `5-` runs from page 5 to the last, and `last-1` reverses the document.
    pub fn pages(mut self, value: impl Into<String>) -> Self {
        self.pages = Some(value.into());
        self
    }
    /// Width in pixels, 1 to 10,000 after `dpr`, or `auto` to choose a width from browser hints.
    pub fn width(mut self, value: impl Into<ImageWidth>) -> Self {
        self.width = Some(value.into());
        self
    }
    /// The height in pixels, 1 to 10,000 after `dpr`.
    pub fn height(mut self, value: u32) -> Self {
        self.height = Some(value);
        self
    }
    /// Width to height, such as `16:9` or `1.5`. Sets the side you leave out; with neither side, keeps the largest crop of that shape, up to 16 megapixels. Without a `fit`, crops without enlarging.
    pub fn aspect_ratio(mut self, value: impl Into<String>) -> Self {
        self.aspect_ratio = Some(value.into());
        self
    }
    /// The pixel density, 1 to 3: multiplies the width, height and border width.
    pub fn dpr(mut self, value: f64) -> Self {
        self.dpr = Some(value);
        self
    }
    /// `false` serves the first frame of an animated GIF or WebP.
    pub fn anim(mut self, value: bool) -> Self {
        self.anim = Some(value);
        self
    }
    /// The background colour, such as `#ffffff`, for padding and transparency.
    pub fn background(mut self, value: impl Into<String>) -> Self {
        self.background = Some(value.into());
        self
    }
    /// What fills the space `fit=pad` adds, instead of `background`.
    pub fn pad_fill(mut self, value: impl Into<ImagePadFill>) -> Self {
        self.pad_fill = Some(value.into());
        self
    }
    /// The blur radius.
    pub fn blur(mut self, value: f64) -> Self {
        self.blur = Some(value);
        self
    }
    /// Detects faces and blurs each with this radius, 1 to 250.
    pub fn blur_faces(mut self, value: u32) -> Self {
        self.blur_faces = Some(value);
        self
    }
    /// Detects faces and pixelates each into blocks of this many pixels, 1 to 200.
    pub fn pixelate_faces(mut self, value: u32) -> Self {
        self.pixelate_faces = Some(value);
        self
    }
    /// Blurs regions found when the image was processed, before any other option applies. Text needs OCR and faces need face detection. Missing results are rejected. Detection can miss regions.
    pub fn redact(mut self, value: impl Into<ImageRedaction>) -> Self {
        self.redact = Some(value.into());
        self
    }
    /// A border drawn around the image.
    pub fn border(mut self, value: impl Into<ImageBorder>) -> Self {
        self.border = Some(value.into());
        self
    }
    /// The brightness factor.
    pub fn brightness(mut self, value: f64) -> Self {
        self.brightness = Some(value);
        self
    }
    /// The contrast factor.
    pub fn contrast(mut self, value: f64) -> Self {
        self.contrast = Some(value);
        self
    }
    /// The quality: 1 to 100, or a level. Lossy output defaults to `auto`, which is `high`.
    pub fn quality(mut self, value: impl Into<ImageQuality>) -> Self {
        self.quality = Some(value.into());
        self
    }
    /// How the image fits the `width` and `height`.
    pub fn fit(mut self, value: impl Into<ImageFit>) -> Self {
        self.fit = Some(value.into());
        self
    }
    /// With face gravity, crop from loosely (0) to tightly (1) around faces.
    pub fn zoom(mut self, value: f64) -> Self {
        self.zoom = Some(value);
        self
    }
    /// How to enlarge an image when the fit allows it.
    pub fn upscale(mut self, value: impl Into<ImageUpscale>) -> Self {
        self.upscale = Some(value.into());
        self
    }
    /// Prefer faster encoding when negotiating the output format.
    pub fn compression(mut self, value: impl Into<ImageCompression>) -> Self {
        self.compression = Some(value.into());
        self
    }
    /// Flips the image horizontally (`h`), vertically (`v`) or both (`hv`).
    pub fn flip(mut self, value: impl Into<ImageFlip>) -> Self {
        self.flip = Some(value.into());
        self
    }
    /// The gamma.
    pub fn gamma(mut self, value: f64) -> Self {
        self.gamma = Some(value);
        self
    }
    /// Hue rotation in degrees, -180 to 180.
    pub fn hue(mut self, value: f64) -> Self {
        self.hue = Some(value);
        self
    }
    /// Selective saturation adjustment on less-saturated colours, -100 to 100.
    pub fn vibrance(mut self, value: f64) -> Self {
        self.vibrance = Some(value);
        self
    }
    /// Darkens the edges radially, 0 to 100.
    pub fn vignette(mut self, value: f64) -> Self {
        self.vignette = Some(value);
        self
    }
    /// Pixelates the image into square blocks of this many pixels, 1 to 200.
    pub fn pixelate(mut self, value: u32) -> Self {
        self.pixelate = Some(value);
        self
    }
    /// Automatic tone or colour correction.
    pub fn auto_tone(mut self, value: impl Into<ImageAutoTone>) -> Self {
        self.auto_tone = Some(value.into());
        self
    }
    /// Arbitrary clockwise rotation in degrees, -360 to 360, expanding the canvas to fit.
    pub fn angle(mut self, value: f64) -> Self {
        self.angle = Some(value);
        self
    }
    /// Corner radius in pixels, 1 to 10,000 after `dpr`, or `max` for a circular or pill mask.
    pub fn radius(mut self, value: impl Into<ImageRadius>) -> Self {
        self.radius = Some(value.into());
        self
    }
    /// Converts the image to grayscale.
    pub fn grayscale(mut self, value: bool) -> Self {
        self.grayscale = Some(value);
        self
    }
    /// Applies a warm sepia tone.
    pub fn sepia(mut self, value: bool) -> Self {
        self.sepia = Some(value);
        self
    }
    /// Inverts image colours.
    pub fn invert(mut self, value: bool) -> Self {
        self.invert = Some(value);
        self
    }
    /// Tints the image towards this hex colour.
    pub fn tint(mut self, value: impl Into<String>) -> Self {
        self.tint = Some(value.into());
        self
    }
    /// Maps luminance from `dark` (shadows) to `light` (highlights).
    pub fn duotone(mut self, value: impl Into<ImageDuotone>) -> Self {
        self.duotone = Some(value.into());
        self
    }
    /// Blends the image towards a colour.
    pub fn colorize(mut self, value: impl Into<ImageColorize>) -> Self {
        self.colorize = Some(value.into());
        self
    }
    /// Draws an outline around opaque areas of the image.
    pub fn outline(mut self, value: impl Into<ImageOutline>) -> Self {
        self.outline = Some(value.into());
        self
    }
    /// Replaces pixels matching one colour with another.
    pub fn replace_color(mut self, value: impl Into<ImageReplaceColor>) -> Self {
        self.replace_color = Some(value.into());
        self
    }
    /// Makes pixels matching a colour transparent.
    pub fn make_transparent(mut self, value: impl Into<ImageMakeTransparent>) -> Self {
        self.make_transparent = Some(value.into());
        self
    }
    /// Fades one edge of the image smoothly to transparent.
    pub fn gradient_fade(mut self, value: impl Into<ImageGradientFade>) -> Self {
        self.gradient_fade = Some(value.into());
        self
    }
    /// Draws a drop shadow behind the image.
    pub fn shadow(mut self, value: impl Into<ImageDropShadow>) -> Self {
        self.shadow = Some(value.into());
        self
    }
    /// `foreground` removes the background.
    pub fn segment(mut self, value: impl Into<ImageSegment>) -> Self {
        self.segment = Some(value.into());
        self
    }
    /// Where to keep when cropping: a side, `face`, `auto`, or a point.
    pub fn gravity(mut self, value: impl Into<Gravity>) -> Self {
        self.gravity = Some(value.into());
        self
    }
    /// The clockwise rotation in degrees. With `pages` or `format: pdf`, turns the PDF's pages.
    pub fn rotate(mut self, value: u32) -> Self {
        self.rotate = Some(value);
        self
    }
    /// The saturation factor.
    pub fn saturation(mut self, value: f64) -> Self {
        self.saturation = Some(value);
        self
    }
    /// The sharpen amount.
    pub fn sharpen(mut self, value: f64) -> Self {
        self.sharpen = Some(value);
        self
    }
    /// Trims the edges: `border` trims a detected border, or give edges and sizes.
    pub fn trim(mut self, value: impl Into<Trim>) -> Self {
        self.trim = Some(value.into());
        self
    }
    /// Layers drawn over the image after every other option, in order, each over the last: images of the same project, such as a watermark, and text. At most 5.
    pub fn overlays(mut self, value: impl Into<Vec<ImageOverlay>>) -> Self {
        self.overlays = Some(value.into());
        self
    }
}
// </generated: image-transform-options>

/// Options for [`TextClient::classify`](crate::TextClient::classify).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ClassifyText {
    /// The text; must not be blank.
    pub text: String,
    /// The asset name; defaults to the `external_id`, else `text`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// CDN visibility, as for an asset upload.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visibility: Option<Visibility>,
    /// Processing options.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub processing_options: Option<ProcessingOptions>,
    /// Metadata entries by field ID.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metadata: Option<Map<String, Value>>,
    /// Tags for the asset, such as `["catalogue", "backpacks"]`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
    /// Short description for accessibility.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alt_text: Option<String>,
    /// Your identifier for who wrote the text. CalmLens only compares it with the authors of the
    /// posts in `context`, to tell which posts share a speaker.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author_id: Option<String>,
    /// Earlier posts in the conversation, oldest first, referenced by the assets they were
    /// uploaded as in this project (at most 20). CalmLens reads each post's text and author from
    /// its asset and uses the most recent 10 that fit in 8,000 characters; a post whose content
    /// was removed adds no text. A reference to an asset the project doesn't have counts for
    /// nothing and is listed in the asset's
    /// [`context.missing_items`](UsedModerationContext::missing_items); one whose content isn't
    /// retained (`retain_content: false`) fails with `context/content-not-retained`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<ModerationContext>,
    /// Your ID for the asset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub external_id: Option<String>,
    /// Replace the asset that holds `external_id` with this one once it is approved (allowed or
    /// limited): it then takes over the external ID with `previous_asset_id` naming the earlier
    /// version, which keeps it as `version_external_id`. Until then it holds the ID as
    /// `version_external_id`. Requires `external_id`. Without it, an external ID another asset
    /// holds fails with `asset/duplicate-external-id`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub overwrite: Option<bool>,
    /// When an asset already has this `external_id`, return that asset instead of being refused
    /// with `asset/duplicate-external-id`. Nothing is uploaded, moderated or charged for, and the
    /// asset isn't changed. Uploads sent at the same moment return the same asset. Needs
    /// `external_id`, and `assets:read` in the asset's folder.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub return_existing: Option<bool>,
    /// An open bundle to add the text to as one of its sub-assets; see [`SubmitAsset::parent_id`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    /// A link to the asset in your system.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub external_url: Option<String>,
    /// The folder.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub folder_id: Patch<String>,
    /// The folder to put the asset in, by its path from the project's root, instead of
    /// `folder_id`. With `create_if_missing`, the folders that don't exist yet are
    /// created, which needs `folders:create`; without it, a missing folder is refused with
    /// `folder/not-found`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<UploadFolder>,
    /// The uploader to apply.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uploader_id: Option<String>,
    /// The moderation policy to apply; see [`SubmitAsset::policy_id`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub policy_id: Option<String>,
    /// The `Idempotency-Key`. The SDK generates one when it is `None`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub idempotency_key: Option<String>,
}
impl ClassifyText {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            text: Default::default(),
            name: Default::default(),
            visibility: Default::default(),
            processing_options: Default::default(),
            metadata: Default::default(),
            tags: Default::default(),
            alt_text: Default::default(),
            author_id: Default::default(),
            context: Default::default(),
            external_id: Default::default(),
            overwrite: Default::default(),
            return_existing: Default::default(),
            parent_id: Default::default(),
            external_url: Default::default(),
            folder_id: Default::default(),
            folder: Default::default(),
            uploader_id: Default::default(),
            policy_id: Default::default(),
            idempotency_key: Default::default(),
        }
    }
}
impl ClassifyText {
    /// The asset name; defaults to the `external_id`, else `text`.
    pub fn name(mut self, value: impl Into<String>) -> Self {
        self.name = Some(value.into());
        self
    }
    /// CDN visibility, as for an asset upload.
    pub fn visibility(mut self, value: impl Into<Visibility>) -> Self {
        self.visibility = Some(value.into());
        self
    }
    /// Processing options.
    pub fn processing_options(mut self, value: impl Into<ProcessingOptions>) -> Self {
        self.processing_options = Some(value.into());
        self
    }
    /// Metadata entries by field ID.
    pub fn metadata(mut self, value: impl Into<Map<String, Value>>) -> Self {
        self.metadata = Some(value.into());
        self
    }
    /// Tags for the asset, such as `["catalogue", "backpacks"]`.
    pub fn tags(mut self, value: impl Into<Vec<String>>) -> Self {
        self.tags = Some(value.into());
        self
    }
    /// Short description for accessibility.
    pub fn alt_text(mut self, value: impl Into<String>) -> Self {
        self.alt_text = Some(value.into());
        self
    }
    /// Your identifier for who wrote the text. CalmLens only compares it with the authors of the
    /// posts in `context`, to tell which posts share a speaker.
    pub fn author_id(mut self, value: impl Into<String>) -> Self {
        self.author_id = Some(value.into());
        self
    }
    /// Earlier posts in the conversation, oldest first, referenced by the assets they were
    /// uploaded as in this project (at most 20). CalmLens reads each post's text and author from
    /// its asset and uses the most recent 10 that fit in 8,000 characters; a post whose content
    /// was removed adds no text. A reference to an asset the project doesn't have counts for
    /// nothing and is listed in the asset's
    /// [`context.missing_items`](UsedModerationContext::missing_items); one whose content isn't
    /// retained (`retain_content: false`) fails with `context/content-not-retained`.
    pub fn context(mut self, value: impl Into<ModerationContext>) -> Self {
        self.context = Some(value.into());
        self
    }
    /// Your ID for the asset.
    pub fn external_id(mut self, value: impl Into<String>) -> Self {
        self.external_id = Some(value.into());
        self
    }
    /// Replace the asset that holds `external_id` with this one once it is approved (allowed or
    /// limited): it then takes over the external ID with `previous_asset_id` naming the earlier
    /// version, which keeps it as `version_external_id`. Until then it holds the ID as
    /// `version_external_id`. Requires `external_id`. Without it, an external ID another asset
    /// holds fails with `asset/duplicate-external-id`.
    pub fn overwrite(mut self, value: bool) -> Self {
        self.overwrite = Some(value);
        self
    }
    /// When an asset already has this `external_id`, return that asset instead of being refused
    /// with `asset/duplicate-external-id`. Nothing is uploaded, moderated or charged for, and the
    /// asset isn't changed. Uploads sent at the same moment return the same asset. Needs
    /// `external_id`, and `assets:read` in the asset's folder.
    pub fn return_existing(mut self, value: bool) -> Self {
        self.return_existing = Some(value);
        self
    }
    /// An open bundle to add the text to as one of its sub-assets; see [`SubmitAsset::parent_id`].
    pub fn parent_id(mut self, value: impl Into<String>) -> Self {
        self.parent_id = Some(value.into());
        self
    }
    /// A link to the asset in your system.
    pub fn external_url(mut self, value: impl Into<String>) -> Self {
        self.external_url = Some(value.into());
        self
    }
    /// The folder.
    pub fn folder_id(mut self, value: impl Into<String>) -> Self {
        self.folder_id = Patch::Value(value.into());
        self
    }
    /// Clears `folder_id`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_folder_id(mut self) -> Self {
        self.folder_id = Patch::Null;
        self
    }
    /// The folder to put the asset in, by its path from the project's root, instead of
    /// `folder_id`. With `create_if_missing`, the folders that don't exist yet are
    /// created, which needs `folders:create`; without it, a missing folder is refused with
    /// `folder/not-found`.
    pub fn folder(mut self, value: impl Into<UploadFolder>) -> Self {
        self.folder = Some(value.into());
        self
    }
    /// The uploader to apply.
    pub fn uploader_id(mut self, value: impl Into<String>) -> Self {
        self.uploader_id = Some(value.into());
        self
    }
    /// The moderation policy to apply; see [`SubmitAsset::policy_id`].
    pub fn policy_id(mut self, value: impl Into<String>) -> Self {
        self.policy_id = Some(value.into());
        self
    }
    /// The `Idempotency-Key`. The SDK generates one when it is `None`.
    pub fn idempotency_key(mut self, value: impl Into<String>) -> Self {
        self.idempotency_key = Some(value.into());
        self
    }
}
impl ClassifyText {
    /// Moderates `text`.
    pub fn new(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            ..Self::blank()
        }
    }
}

/// Read/browse capability on folders, assets, and asset search for [`SignClientToken`].
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ClientTokenRead {
    /// Limit reading to this folder and its subfolders.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder_id: Option<String>,
    /// Limit reading to these file types, comma-separated (e.g. `image,video/mp4,.pdf`): asset types,
    /// MIME types or extensions, at most 20.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accept: Option<String>,
    /// Also list files that are still being checked or unavailable, with their status but without a
    /// preview, for someone who manages the files.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub include_unavailable: Option<bool>,
}
impl ClientTokenRead {
    /// Whole-project read/browse access; narrow it with `folder_id` and `accept`.
    pub fn new() -> Self {
        Self::default()
    }
    /// Limit reading to this folder and its subfolders.
    pub fn folder_id(mut self, value: impl Into<String>) -> Self {
        self.folder_id = Some(value.into());
        self
    }
    /// Limit reading to these file types, comma-separated (e.g. `image,video/mp4,.pdf`): asset types,
    /// MIME types or extensions, at most 20.
    pub fn accept(mut self, value: impl Into<String>) -> Self {
        self.accept = Some(value.into());
        self
    }
    /// Also list files that are still being checked or unavailable, with their status but without a
    /// preview, for someone who manages the files.
    pub fn include_unavailable(mut self, value: bool) -> Self {
        self.include_unavailable = Some(value);
        self
    }
}

/// Upload capability through one configured uploader for [`SignClientToken`].
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ClientTokenUpload {
    /// The uploader the token uploads through.
    pub uploader_id: String,
    /// Make the token single-use (defaults to `true`). Set `false` for reusable client upload tokens.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub single_use: Option<bool>,
    /// The external ID the uploaded asset gets. Must not be empty.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub external_id: Option<String>,
    /// An open bundle the upload joins as one of its sub-assets. Create the bundle on your server
    /// with [`SubmitAsset::bundle`], sign a token for each sub-asset, and complete the bundle with
    /// [`AssetsClient::complete_bundle`](crate::AssetsClient::complete_bundle) once the browser
    /// has uploaded them. Must not be empty.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    /// The asset's name, whatever the app sends: 1 to 1,024 characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// The asset's visibility, instead of the uploader's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visibility: Option<Visibility>,
    /// Processing options that override the uploader's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub processing_options: Option<ProcessingOptions>,
    /// The largest file the token uploads, in bytes, within the uploader's own limit.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_size_in_bytes: Option<u64>,
    /// The file types the token uploads, within the uploader's own: 1 to 20 asset types, MIME
    /// types or extensions, such as `image` or `image/jpeg`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allowed_content_types: Option<Vec<String>>,
    /// The asset's metadata by field ID, whatever the app sends: at most 100 fields and 8,192
    /// bytes as JSON. Whoever holds the token can read it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metadata: Option<Map<String, Value>>,
    /// The asset's tags, whatever the app sends: at most 100, of 1 to 256 characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
    /// The moderation policy for the upload, instead of the uploader's and the project's: 1 to 64
    /// characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub policy_id: Option<String>,
}
impl ClientTokenUpload {
    /// Upload access through `uploader_id` (single-use by default).
    pub fn new(uploader_id: impl Into<String>) -> Self {
        Self {
            uploader_id: uploader_id.into(),
            single_use: None,
            external_id: None,
            parent_id: None,
            name: None,
            visibility: None,
            processing_options: None,
            max_size_in_bytes: None,
            allowed_content_types: None,
            metadata: None,
            tags: None,
            policy_id: None,
        }
    }
    /// The asset's name, whatever the app sends: 1 to 1,024 characters.
    pub fn name(mut self, value: impl Into<String>) -> Self {
        self.name = Some(value.into());
        self
    }
    /// The asset's visibility, instead of the uploader's.
    pub fn visibility(mut self, value: impl Into<Visibility>) -> Self {
        self.visibility = Some(value.into());
        self
    }
    /// Processing options that override the uploader's.
    pub fn processing_options(mut self, value: impl Into<ProcessingOptions>) -> Self {
        self.processing_options = Some(value.into());
        self
    }
    /// The largest file the token uploads, in bytes, within the uploader's own limit.
    pub fn max_size_in_bytes(mut self, value: u64) -> Self {
        self.max_size_in_bytes = Some(value);
        self
    }
    /// The file types the token uploads, within the uploader's own: 1 to 20 asset types, MIME
    /// types or extensions, such as `image` or `image/jpeg`.
    pub fn allowed_content_types(mut self, value: impl Into<Vec<String>>) -> Self {
        self.allowed_content_types = Some(value.into());
        self
    }
    /// The asset's metadata by field ID, whatever the app sends: at most 100 fields and 8,192
    /// bytes as JSON. Whoever holds the token can read it.
    pub fn metadata(mut self, value: impl Into<Map<String, Value>>) -> Self {
        self.metadata = Some(value.into());
        self
    }
    /// The asset's tags, whatever the app sends: at most 100, of 1 to 256 characters.
    pub fn tags(mut self, value: impl Into<Vec<String>>) -> Self {
        self.tags = Some(value.into());
        self
    }
    /// The moderation policy for the upload, instead of the uploader's and the project's: 1 to 64
    /// characters.
    pub fn policy_id(mut self, value: impl Into<String>) -> Self {
        self.policy_id = Some(value.into());
        self
    }
    /// Whether the token can only upload one asset (`true` by default).
    pub fn single_use(mut self, value: bool) -> Self {
        self.single_use = Some(value);
        self
    }
    /// The external ID the uploaded asset gets. Must not be empty.
    pub fn external_id(mut self, value: impl Into<String>) -> Self {
        self.external_id = Some(value.into());
        self
    }
    /// An open bundle the upload joins as one of its sub-assets. Must not be empty.
    pub fn parent_id(mut self, value: impl Into<String>) -> Self {
        self.parent_id = Some(value.into());
        self
    }
}

/// Signed-in end-user identity for Discussions SSO and upload `author_id` attribution.
/// Whether a signed-in author is verified across all threads or specific thread keys.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ClientTokenAuthorVerified {
    /// Verified on every thread (when `true`) or none (`false`).
    All(bool),
    /// Verified only on these thread keys (1 to 50 non-empty keys).
    Threads(Vec<String>),
}

/// Signed-in user identity for `client_tokens.sign`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ClientTokenAuthor {
    /// Your user's ID, 1 to 256 characters: the same ID signs in as the same author.
    pub id: String,
    /// Display name readers see (required when signing in to CalmLens Comments).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// The user's picture's URL. Left out of the token when empty. CalmLens imports it once per
    /// URL, moderates it and serves it from its CDN; a picture the author uploaded themselves
    /// takes precedence.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<String>,
    /// An email address for reply emails. Left out of the token when empty.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
    /// Marks the author as verified on all threads or specific thread keys (1 to 50).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub verified: Option<ClientTokenAuthorVerified>,
    /// Whether your server has confirmed that this person is an adult. In a private thread, an
    /// adult's age-restricted message reaches the other members covered instead of being removed,
    /// and only members who are confirmed adults can open it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub age_confirmed: Option<bool>,
}
impl ClientTokenAuthor {
    /// Author identity for your user `id`; set optional fields with the methods below.
    pub fn new(id: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            name: None,
            avatar_url: None,
            email: None,
            verified: None,
            age_confirmed: None,
        }
    }
    /// Display name readers see.
    pub fn name(mut self, value: impl Into<String>) -> Self {
        self.name = Some(value.into());
        self
    }
    /// An avatar image URL.
    pub fn avatar_url(mut self, value: impl Into<String>) -> Self {
        self.avatar_url = Some(value.into());
        self
    }
    /// An email address for reply emails.
    pub fn email(mut self, value: impl Into<String>) -> Self {
        self.email = Some(value.into());
        self
    }
    /// Marks the author as verified across all threads or specific thread keys.
    pub fn verified(mut self, value: ClientTokenAuthorVerified) -> Self {
        self.verified = Some(value);
        self
    }
    /// Whether your server has confirmed that this person is an adult.
    pub fn age_confirmed(mut self, value: bool) -> Self {
        self.age_confirmed = Some(value);
        self
    }
}

/// Options for [`ClientTokensClient::sign`](crate::ClientTokensClient::sign).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SignClientToken {
    /// Grant read/browse access on `/folders`, `/assets`, and `/assets/search`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub read: Option<ClientTokenRead>,
    /// Grant upload access through one configured uploader.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub upload: Option<ClientTokenUpload>,
    /// Attach your signed-in user's identity for Discussions SSO and upload `author_id` attribution.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<ClientTokenAuthor>,
    /// How long the token lasts, in seconds, from 1 to 3600. Defaults to 600 (10 minutes).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_in: Option<u32>,
    /// Let uploads with the token, and posts by the author it signs in, skip the project's human
    /// check. For automated tests only: never set it on tokens for real visitors.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skip_human_check: Option<bool>,
    /// Allow renaming the files `read` lists and changing their alt text. The API key needs
    /// `assets:update`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub update: Option<bool>,
    /// Allow deleting the files `read` lists. The API key needs `assets:delete`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delete: Option<bool>,
}
impl SignClientToken {
    /// Empty options; add at least one of `read`, `upload`, or `author`.
    pub fn new() -> Self {
        Self::default()
    }
    /// Grant read/browse access on folders, assets, and asset search.
    pub fn read(mut self, value: ClientTokenRead) -> Self {
        self.read = Some(value);
        self
    }
    /// Grant upload access through one configured uploader.
    pub fn upload(mut self, value: ClientTokenUpload) -> Self {
        self.upload = Some(value);
        self
    }
    /// Attach your signed-in user's identity.
    pub fn author(mut self, value: ClientTokenAuthor) -> Self {
        self.author = Some(value);
        self
    }
    /// How long the token lasts, in seconds, from 1 to 3600. Defaults to 600.
    pub fn expires_in(mut self, value: u32) -> Self {
        self.expires_in = Some(value);
        self
    }
    /// Let uploads with the token, and posts by the author it signs in, skip the project's human
    /// check. For automated tests only: never set it on tokens for real visitors.
    pub fn skip_human_check(mut self, value: bool) -> Self {
        self.skip_human_check = Some(value);
        self
    }
    /// Allow renaming the files `read` lists and changing their alt text. The API key needs
    /// `assets:update`.
    pub fn update(mut self, value: bool) -> Self {
        self.update = Some(value);
        self
    }
    /// Allow deleting the files `read` lists. The API key needs `assets:delete`.
    pub fn delete(mut self, value: bool) -> Self {
        self.delete = Some(value);
        self
    }
}

/// A signed client token.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignedClientToken {
    /// The `clct_…` token to hand to `<CalmLensMediaPicker>`, `<CalmLensUploader>`, `<CalmLensComments>`, or `CalmLensAppClient`.
    pub token: String,
    /// When the token stops being accepted, in milliseconds since the Unix epoch.
    pub expires_at: u64,
}

/// Options for asset search.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SearchAssets {
    /// The natural-language query.
    pub query: String,
    /// How to match; defaults to `Hybrid`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<SearchMode>,
    /// How many of the best matches to return, 1 to 20 (the API's default is 10).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
    /// Only assets uploaded through this uploader.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uploader_id: Option<String>,
    /// Only assets in this folder (including its subfolders).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder_id: Option<String>,
    /// Only assets of these file types, comma-separated (such as `image,video/mp4,.pdf`): asset types,
    /// MIME types or extensions.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accept: Option<String>,
    /// Only assets with this moderation status or decision.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decision: Option<AssetModerationStatus>,
    /// The previous page's `next_cursor`; omit for the first page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
}
impl SearchAssets {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            query: Default::default(),
            mode: Default::default(),
            page_size: Default::default(),
            uploader_id: Default::default(),
            folder_id: Default::default(),
            accept: Default::default(),
            decision: Default::default(),
            cursor: Default::default(),
        }
    }
}
impl SearchAssets {
    /// Options with `query`; set the rest with the methods below.
    pub fn new(query: impl Into<String>) -> Self {
        Self {
            query: query.into(),
            ..Self::blank()
        }
    }
    /// Only assets uploaded through this uploader.
    pub fn uploader_id(mut self, value: impl Into<String>) -> Self {
        self.uploader_id = Some(value.into());
        self
    }
    /// Only assets in this folder (including its subfolders).
    pub fn folder_id(mut self, value: impl Into<String>) -> Self {
        self.folder_id = Some(value.into());
        self
    }
    /// Only assets of these file types, comma-separated (such as `image,video/mp4,.pdf`): asset types,
    /// MIME types or extensions.
    pub fn accept(mut self, value: impl Into<String>) -> Self {
        self.accept = Some(value.into());
        self
    }
    /// Only assets with this moderation status or decision.
    pub fn decision(mut self, value: impl Into<AssetModerationStatus>) -> Self {
        self.decision = Some(value.into());
        self
    }
    /// The previous page's `next_cursor`; omit for the first page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// How to match; defaults to `Hybrid`.
    pub fn mode(mut self, value: impl Into<SearchMode>) -> Self {
        self.mode = Some(value.into());
        self
    }
    /// How many of the best matches to return, 1 to 20 (the API's default is 10).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
}

/// One search result.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetSearchMatch {
    /// The asset.
    pub asset: Asset,
    /// The relevance score.
    pub score: f64,
    /// The fields that matched.
    #[serde(default)]
    pub matched_fields: Vec<SearchMatchField>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetSearchMatch, _>")]
    pub extra: HashMap<String, Value>,
}

/// Search results.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssetSearchResponse {
    /// The query.
    pub query: String,
    /// The results.
    #[serde(default)]
    pub items: Vec<AssetSearchMatch>,
    /// Whether semantic search is available.
    pub semantic_status: SemanticStatus,
    /// The cursor for the next page, or `None`.
    #[serde(default)]
    pub next_cursor: Option<String>,
    /// Whether another page follows.
    pub has_more: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AssetSearchResponse, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl AssetSearchResponse {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for AssetSearchResponse {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// An asset like the given one.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SimilarAsset {
    /// The asset.
    pub asset: Asset,
    /// How alike the two are in `Similar` mode, higher meaning closer; `None` in `Duplicates`
    /// mode.
    #[serde(default)]
    pub score: Option<f64>,
    /// How many of the 256 bits of the two perceptual hashes differ in `Duplicates` mode, from 0
    /// for the same picture; `None` in `Similar` mode.
    #[serde(default)]
    pub distance: Option<u32>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<SimilarAsset, _>")]
    pub extra: HashMap<String, Value>,
}

/// The project's assets most like an asset, closest first.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SimilarAssets {
    /// How the assets were compared.
    pub mode: SimilarAssetsMode,
    /// At most `page_size` assets; the given asset itself is never listed.
    #[serde(default)]
    pub items: Vec<SimilarAsset>,
    /// Whether the comparison could run.
    pub status: SimilarAssetsStatus,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<SimilarAssets, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl SimilarAssets {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for SimilarAssets {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// One page of child folders, with the folders above them.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct FolderPage {
    /// The folders on this page.
    #[serde(default)]
    pub items: Vec<Folder>,
    /// Folders above the listed or requested folders, for showing their paths.
    #[serde(default)]
    pub ancestors: Vec<Folder>,
    /// The cursor for the next page, or None.
    #[serde(default)]
    pub next_cursor: Option<String>,
    /// Whether another page follows.
    pub has_more: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<FolderPage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl FolderPage {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for FolderPage {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// Options for browsing folders.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListFolders {
    /// Lists immediate children of this folder; omit for project root.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    /// The previous page's `next_cursor`; omit for the first page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Page size from 1 to 100 (the API's default is 50).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
    /// The sort: one field, `name` (the default) or `createdAt`, descending when prefixed with
    /// `-`, such as `-createdAt`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort: Option<String>,
    /// Literal folder-name substring.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub search: Option<String>,
}
impl ListFolders {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Lists immediate children of this folder; omit for project root.
    pub fn parent_id(mut self, value: impl Into<String>) -> Self {
        self.parent_id = Some(value.into());
        self
    }
    /// The previous page's `next_cursor`; omit for the first page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Page size from 1 to 100 (the API's default is 50).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
    /// The sort: one field, `name` (the default) or `createdAt`, descending when prefixed with
    /// `-`, such as `-createdAt`.
    pub fn sort(mut self, value: impl Into<String>) -> Self {
        self.sort = Some(value.into());
        self
    }
    /// Literal folder-name substring.
    pub fn search(mut self, value: impl Into<String>) -> Self {
        self.search = Some(value.into());
        self
    }
}

string_enum! {
    /// An author's status. Refuse new content from `Suspended` and `Banned` authors in your app.
    AuthorStatus {
        /// No restriction.
        Active = "active",
        /// Watched, optionally until `status_until`.
        Watched = "watched",
        /// Suspended until `status_until`.
        Suspended = "suspended",
        /// Banned.
        Banned = "banned",
    }
}

/// An author's status when an upload that named them arrived.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UploadAuthor {
    /// The status. A status whose `status_until` has passed reads as `Active`.
    pub status: AuthorStatus,
    /// When the status ends, in milliseconds since the Unix epoch, or None.
    #[serde(default)]
    pub status_until: Option<u64>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<UploadAuthor, _>")]
    pub extra: HashMap<String, Value>,
}

/// The project's record of an `author_id` its uploads name: when CalmLens first and last saw
/// them, their strikes (uploads whose current decision blocks or purges them) and a status.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct Author {
    /// The `author_id` the uploads name.
    pub author_id: String,
    /// The status. A status whose `status_until` has passed reads as `Active`.
    pub status: AuthorStatus,
    /// When the status ends, in milliseconds since the Unix epoch, or None.
    #[serde(default)]
    pub status_until: Option<u64>,
    /// Why the status was set, or None.
    #[serde(default)]
    pub status_reason: Option<String>,
    /// Who set the status, or None.
    #[serde(default)]
    pub status_actor: Option<Actor>,
    /// When the status last changed, in milliseconds since the Unix epoch, or None.
    #[serde(default)]
    pub status_changed_at: Option<u64>,
    /// The author's uploads whose current decision blocks or purges them.
    pub strikes: u64,
    /// When the latest strike happened, in milliseconds since the Unix epoch, or None.
    #[serde(default)]
    pub last_strike_at: Option<u64>,
    /// When an upload first named the author, in milliseconds since the Unix epoch.
    pub first_seen_at: u64,
    /// When an upload last named the author, in milliseconds since the Unix epoch.
    pub last_seen_at: u64,
    /// The author's revision; send it with an update to refuse it if the author changed since.
    pub revision: u64,
    /// The profile CalmLens Discussions keeps for an author, or None when they have none.
    #[serde(default)]
    pub profile: Option<AuthorProfile>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<Author, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl Author {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for Author {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}
impl Author {
    /// An active author with `author_id`, e.g. for a mock response.
    pub fn new(author_id: impl Into<String>) -> Self {
        Self {
            author_id: author_id.into(),
            revision: 1,
            ..Self::default()
        }
    }
}

string_enum! {
    /// Where an author's profile picture came from.
    AuthorAvatarSource {
        /// The author uploaded it.
        Upload = "upload",
        /// Imported from your author token's `avatar_url`.
        Sso = "sso",
    }
}

string_enum! {
    /// Whether readers see a reader's profile picture.
    AuthorAvatarStatus {
        /// Still being checked.
        Pending = "pending",
        /// Readers see it.
        Allowed = "allowed",
        /// Readers don't see it.
        Blocked = "blocked",
    }
}

/// A reader's profile picture.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AuthorAvatar {
    /// The picture's upload, through the project's avatar uploader.
    pub asset_id: String,
    /// Where it came from.
    pub source: AuthorAvatarSource,
    /// Whether readers see it.
    pub status: AuthorAvatarStatus,
    /// Its CDN URL, when its status is `Allowed`.
    #[serde(default)]
    pub url: Option<String>,
}

/// The profile CalmLens Discussions keeps for an author: their display name, picture and
/// reply-email setting.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AuthorProfile {
    /// The name readers see.
    pub name: String,
    /// Their profile picture, or None when they have none.
    #[serde(default)]
    pub avatar: Option<AuthorAvatar>,
    /// The email address, or None.
    #[serde(default)]
    pub email: Option<String>,
    /// Whether they get an email when someone replies.
    pub reply_emails: bool,
    /// Their posts readers can see.
    pub published_posts: u64,
    /// When they first signed in or were imported, in milliseconds since the Unix epoch.
    pub created_at: u64,
}

/// One of an author's posts in their export.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ExportedPost {
    /// The post ID.
    pub id: String,
    /// Its thread's namespace.
    pub thread_namespace: String,
    /// Its thread's key.
    pub thread_key: String,
    /// Its thread's URL, or None.
    #[serde(default)]
    pub thread_url: Option<String>,
    /// The post it replies to, or None.
    #[serde(default)]
    pub parent_id: Option<String>,
    /// The text.
    pub body: String,
    /// Its pictures and videos.
    #[serde(default)]
    pub attachments: Vec<PostAttachment>,
    /// The status.
    pub status: PostStatus,
    /// Milliseconds since the Unix epoch.
    pub created_at: u64,
    /// When it was last edited, in milliseconds since the Unix epoch, or None.
    #[serde(default)]
    pub edited_at: Option<u64>,
    /// The post's revision.
    pub revision: u64,
}

/// A post an author liked, in their export.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ExportedLike {
    /// The post ID.
    pub post_id: String,
    /// When they liked it, in milliseconds since the Unix epoch.
    pub created_at: u64,
}

/// Everything CalmLens holds about an author: their record and profile, and their posts
/// (oldest first) and likes.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AuthorExport {
    /// The author, with their profile.
    pub author: Author,
    /// The author's posts, oldest first.
    #[serde(default)]
    pub posts: Vec<ExportedPost>,
    /// The posts the author liked.
    #[serde(default)]
    pub likes: Vec<ExportedLike>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AuthorExport, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}

/// A page of a project's authors, most recently seen first.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AuthorPage {
    /// The authors on this page.
    #[serde(default)]
    pub items: Vec<Author>,
    /// The cursor for the next page, or None.
    #[serde(default)]
    pub next_cursor: Option<String>,
    /// Whether another page follows.
    pub has_more: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AuthorPage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl AuthorPage {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for AuthorPage {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

string_enum! {
    /// What an author signal saw.
    AuthorSignalKind {
        /// Posting faster than a person could.
        Velocity = "velocity",
        /// The same content again and again.
        Repetition = "repetition",
    }
}

string_enum! {
    /// What an author signal did.
    AuthorSignalOutcome {
        /// Added a strike.
        Strike = "strike",
        /// Watched the author.
        Watch = "watch",
        /// Nothing.
        None = "none",
    }
}

/// A bot or spam signal CalmLens recorded on an author. Signals never change an upload's
/// decision.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AuthorSignal {
    /// What the signal saw.
    pub kind: AuthorSignalKind,
    /// The upload that raised the signal.
    pub asset_id: String,
    /// Why the signal was raised, such as how many copies of the same text it saw.
    pub reason: String,
    /// What the signal did.
    pub outcome: AuthorSignalOutcome,
    /// When the signal was recorded, in milliseconds since the Unix epoch.
    pub created_at: u64,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AuthorSignal, _>")]
    pub extra: HashMap<String, Value>,
}

/// The bot and spam signals CalmLens recorded on an author, newest first.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AuthorSignalList {
    /// The signals, newest first.
    #[serde(default)]
    pub items: Vec<AuthorSignal>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AuthorSignalList, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl AuthorSignalList {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for AuthorSignalList {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// Options for [`AuthorsClient::list_signals`](crate::AuthorsClient::list_signals).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListAuthorSignals {
    /// The author ID.
    pub author_id: String,
    /// Signals per group to return, 1 to 100 (the API's default is 50).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
}
impl ListAuthorSignals {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            author_id: Default::default(),
            page_size: Default::default(),
        }
    }
}
impl ListAuthorSignals {
    /// Options for author `author_id`; set the rest with the methods below.
    pub fn new(author_id: impl Into<String>) -> Self {
        Self {
            author_id: author_id.into(),
            ..Self::blank()
        }
    }
    /// Signals per group to return, 1 to 100 (the API's default is 50).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
}

/// Options for one page of a project's authors.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListAuthors {
    /// The previous page's `next_cursor`; omit for the first page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Authors per page, 1 to 100 (the API's default is 50).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
    /// Only authors with this stored status. A status whose `status_until` has passed still
    /// matches, so check each author's `status`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<AuthorStatus>,
    /// The sort: up to two of `lastSeenAt`, `createdAt`, `strikes` and `id`, comma-separated,
    /// each descending when prefixed with `-`, such as `-strikes,id`. Most recently seen first
    /// by default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort: Option<String>,
    /// Only the authors with this email address in their profile.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
}
impl ListAuthors {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The previous page's `next_cursor`; omit for the first page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Authors per page, 1 to 100 (the API's default is 50).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
    /// Only authors with this stored status.
    pub fn status(mut self, value: impl Into<AuthorStatus>) -> Self {
        self.status = Some(value.into());
        self
    }
    /// The sort: up to two of `lastSeenAt`, `createdAt`, `strikes` and `id`, comma-separated,
    /// each descending when prefixed with `-`, such as `-strikes,id`.
    pub fn sort(mut self, value: impl Into<String>) -> Self {
        self.sort = Some(value.into());
        self
    }
    /// Only the authors with this email address in their profile.
    pub fn email(mut self, value: impl Into<String>) -> Self {
        self.email = Some(value.into());
        self
    }
}

/// Identifies an author by the `author_id` your uploads name: any text, sent as one encoded
/// path segment.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AuthorId {
    /// The author ID.
    pub author_id: String,
}
impl AuthorId {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            author_id: Default::default(),
        }
    }
}
impl AuthorId {}
impl From<&str> for AuthorId {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for AuthorId {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for AuthorId {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}
impl AuthorId {
    /// Identifies author `author_id`.
    pub fn new(author_id: impl Into<String>) -> Self {
        Self {
            author_id: author_id.into(),
        }
    }
}

/// A new status for an author. Their later uploads follow it; uploads already decided don't
/// change.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpdateAuthor {
    /// The author ID.
    #[serde(skip_serializing)]
    pub author_id: String,
    /// The new status.
    pub status: AuthorStatus,
    /// When the status ends, in milliseconds since the Unix epoch: a future time for
    /// `Suspended`, optionally for `Watched`, and none for `Active` and `Banned`.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub status_until: Patch<u64>,
    /// Why, up to 500 characters.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub reason: Patch<String>,
    /// The author's `revision` you last read; the update is refused with `author/changed` if
    /// the author changed since.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<u64>,
}
impl UpdateAuthor {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            author_id: Default::default(),
            status: Default::default(),
            status_until: Default::default(),
            reason: Default::default(),
            revision: Default::default(),
        }
    }
}
impl UpdateAuthor {
    /// Options with `author_id`, `status`; set the rest with the methods below.
    pub fn new(author_id: impl Into<String>, status: impl Into<AuthorStatus>) -> Self {
        Self {
            author_id: author_id.into(),
            status: status.into(),
            status_until: Default::default(),
            reason: Default::default(),
            revision: Default::default(),
        }
    }
    /// When the status ends, in milliseconds since the Unix epoch.
    pub fn status_until(mut self, value: u64) -> Self {
        self.status_until = Patch::Value(value);
        self
    }
    /// Why, up to 500 characters.
    pub fn reason(mut self, value: impl Into<String>) -> Self {
        self.reason = Patch::Value(value.into());
        self
    }
    /// The author's `revision` you last read.
    pub fn revision(mut self, value: u64) -> Self {
        self.revision = Some(value);
        self
    }
}

/// A reader's new reply-email setting. Turn reply emails on only with the reader's consent.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpdateAuthorProfile {
    /// The reader's author ID.
    #[serde(skip_serializing)]
    pub author_id: String,
    /// Whether the reader gets an email when someone replies to their comments.
    pub reply_emails: bool,
}
impl UpdateAuthorProfile {
    /// Sets reader `author_id`'s reply emails on or off.
    pub fn new(author_id: impl Into<String>, reply_emails: bool) -> Self {
        Self {
            author_id: author_id.into(),
            reply_emails,
        }
    }
}

/// Implements `last_response()` and [`Responded`] for result models with a `last_response` slot.
macro_rules! responded_models {
    ($($name:ident),* $(,)?) => {
        $(
            impl $name {
                /// The HTTP response this result came from (status, request ID and headers), or
                /// `None` for one decoded or built by hand.
                pub fn last_response(&self) -> Option<&LastResponse> {
                    self.last_response.0.as_deref()
                }
            }
            impl Responded for $name {
                fn set_last_response(&mut self, response: LastResponse) {
                    self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
                }
            }
        )*
    };
}

string_enum! {
    /// Which posts wait for a moderator before they show.
    DiscussionPremoderation {
        /// None: posts show once moderation allows them.
        Off = "off",
        /// The posts of authors with fewer published posts than the project's
        /// `new_author_posts`.
        NewAuthors = "new-authors",
        /// Every post.
        All = "all",
    }
}

string_enum! {
    /// The order a thread's posts show in.
    DiscussionSort {
        /// Newest first.
        Newest = "newest",
        /// Oldest first.
        Oldest = "oldest",
        /// Most liked first.
        Top = "top",
    }
}

string_enum! {
    /// The color scheme of a project's Discussions and uploaders.
    SiteColorScheme {
        /// Follows the visitor's system setting.
        Auto = "auto",
        /// Light.
        Light = "light",
        /// Dark.
        Dark = "dark",
    }
}

/// The ways readers can sign in to post.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DiscussionSignIn {
    /// Your own sign-in, through author tokens your server signs.
    pub sso: bool,
    /// A code sent by email.
    pub email: bool,
}
impl DiscussionSignIn {
    /// Sign-in settings: `sso` for author tokens, `email` for email codes.
    pub fn new(sso: bool, email: bool) -> Self {
        Self { sso, email }
    }
}

/// Sign-in settings to change in a [`DiscussionSettingsPatch`]; [`Patch::Missing`] members are
/// unchanged.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DiscussionSignInPatch {
    /// Your own sign-in, through author tokens your server signs.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub sso: Patch<bool>,
    /// A code sent by email.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub email: Patch<bool>,
}
impl DiscussionSignInPatch {
    /// No changes; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Your own sign-in, through author tokens your server signs.
    pub fn sso(mut self, value: bool) -> Self {
        self.sso = Patch::Value(value);
        self
    }
    /// A code sent by email.
    pub fn email(mut self, value: bool) -> Self {
        self.email = Patch::Value(value);
        self
    }
}
impl From<DiscussionSignIn> for DiscussionSignInPatch {
    fn from(sign_in: DiscussionSignIn) -> Self {
        Self {
            sso: Patch::Value(sign_in.sso),
            email: Patch::Value(sign_in.email),
        }
    }
}

/// A theme's colours for one colour scheme. Colours are `#rrggbb`; `None` uses the default.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SiteThemePalette {
    /// Buttons, links and highlights.
    #[serde(default)]
    pub primary: Option<String>,
    /// Behind each comment, the comment box, the uploader's files and menus.
    #[serde(default)]
    pub surface: Option<String>,
}
impl SiteThemePalette {
    /// A palette with both colours left to the default; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Buttons, links and highlights, `#rrggbb`.
    pub fn primary(mut self, value: impl Into<String>) -> Self {
        self.primary = Some(value.into());
        self
    }
    /// Behind each comment, the comment box, the uploader's files and menus, `#rrggbb`.
    pub fn surface(mut self, value: impl Into<String>) -> Self {
        self.surface = Some(value.into());
        self
    }
}

/// How a project's comments and uploaders look. Widgets draw no background of their own.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SiteTheme {
    /// Which palette readers see: `light`, `dark`, or `auto` to follow the page and the
    /// visitor's system setting.
    pub color_scheme: SiteColorScheme,
    /// Colours in light mode.
    pub light: SiteThemePalette,
    /// Colours in dark mode.
    pub dark: SiteThemePalette,
    /// The corner radius in pixels, 0 to 24.
    #[serde(default)]
    pub radius: Option<u32>,
    /// A Google Fonts family name, such as `Lora`, which visitors' browsers load from Google
    /// Fonts; `None` uses the page's font.
    #[serde(default)]
    pub font_family: Option<String>,
}

/// Theme colours to change for one colour scheme in a [`SiteThemePatch`]; [`Patch::Missing`]
/// members are unchanged and [`Patch::Null`] returns a colour to the default.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SiteThemePalettePatch {
    /// Buttons, links and highlights, `#rrggbb`.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub primary: Patch<String>,
    /// Behind each comment, the comment box, the uploader's files and menus, `#rrggbb`.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub surface: Patch<String>,
}
impl SiteThemePalettePatch {
    /// No changes; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Buttons, links and highlights, `#rrggbb`.
    pub fn primary(mut self, value: impl Into<String>) -> Self {
        self.primary = Patch::Value(value.into());
        self
    }
    /// Clears `primary` back to the default (sends `null`).
    pub fn clear_primary(mut self) -> Self {
        self.primary = Patch::Null;
        self
    }
    /// Behind each comment, the comment box, the uploader's files and menus, `#rrggbb`.
    pub fn surface(mut self, value: impl Into<String>) -> Self {
        self.surface = Patch::Value(value.into());
        self
    }
    /// Clears `surface` back to the default (sends `null`).
    pub fn clear_surface(mut self) -> Self {
        self.surface = Patch::Null;
        self
    }
}
impl From<SiteThemePalette> for SiteThemePalettePatch {
    fn from(palette: SiteThemePalette) -> Self {
        Self {
            primary: palette.primary.map_or(Patch::Null, Patch::Value),
            surface: palette.surface.map_or(Patch::Null, Patch::Value),
        }
    }
}

/// Theme values to change in a [`ProjectSettingsPatch`];
/// [`Patch::Missing`] members are unchanged and [`Patch::Null`] returns a member to its default.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SiteThemePatch {
    /// Which palette readers see: `light`, `dark`, or `auto` to follow the page and the
    /// visitor's system setting.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub color_scheme: Patch<SiteColorScheme>,
    /// Colours in light mode to change.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub light: Patch<SiteThemePalettePatch>,
    /// Colours in dark mode to change.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub dark: Patch<SiteThemePalettePatch>,
    /// The corner radius in pixels, 0 to 24; `Patch::Null` uses the default.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub radius: Patch<u32>,
    /// A Google Fonts family name, such as `Lora`; `Patch::Null` uses the page's font.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub font_family: Patch<String>,
}
impl SiteThemePatch {
    /// No changes; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Which palette readers see: `light`, `dark`, or `auto` to follow the page and the
    /// visitor's system setting.
    pub fn color_scheme(mut self, value: impl Into<SiteColorScheme>) -> Self {
        self.color_scheme = Patch::Value(value.into());
        self
    }
    /// Colours in light mode to change.
    pub fn light(mut self, value: impl Into<SiteThemePalettePatch>) -> Self {
        self.light = Patch::Value(value.into());
        self
    }
    /// Clears `light`, returning the light palette to its defaults (sends `null`).
    pub fn clear_light(mut self) -> Self {
        self.light = Patch::Null;
        self
    }
    /// Colours in dark mode to change.
    pub fn dark(mut self, value: impl Into<SiteThemePalettePatch>) -> Self {
        self.dark = Patch::Value(value.into());
        self
    }
    /// Clears `dark`, returning the dark palette to its defaults (sends `null`).
    pub fn clear_dark(mut self) -> Self {
        self.dark = Patch::Null;
        self
    }
    /// The corner radius in pixels, 0 to 24.
    pub fn radius(mut self, value: u32) -> Self {
        self.radius = Patch::Value(value);
        self
    }
    /// Clears `radius`, back to the default: sends `null`, where leaving it out keeps the
    /// current value.
    pub fn clear_radius(mut self) -> Self {
        self.radius = Patch::Null;
        self
    }
    /// A Google Fonts family name, such as `Lora`, which visitors' browsers load from Google
    /// Fonts.
    pub fn font_family(mut self, value: impl Into<String>) -> Self {
        self.font_family = Patch::Value(value.into());
        self
    }
    /// Clears `font_family`, back to the default: sends `null`, where leaving it out keeps the
    /// current value.
    pub fn clear_font_family(mut self) -> Self {
        self.font_family = Patch::Null;
        self
    }
}
impl From<SiteTheme> for SiteThemePatch {
    fn from(theme: SiteTheme) -> Self {
        Self {
            color_scheme: Patch::Value(theme.color_scheme),
            light: Patch::Value(theme.light.into()),
            dark: Patch::Value(theme.dark.into()),
            radius: theme.radius.map_or(Patch::Null, Patch::Value),
            font_family: theme.font_family.map_or(Patch::Null, Patch::Value),
        }
    }
}

/// A project's CalmLens Discussions settings.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DiscussionSettings {
    /// Whether the project shows Discussions.
    pub enabled: bool,
    /// The ways readers can sign in.
    pub sign_in: DiscussionSignIn,
    /// Which posts wait for a moderator.
    pub premoderation: DiscussionPremoderation,
    /// With `NewAuthors` pre-moderation, how many published posts an author needs
    /// before theirs show without waiting.
    pub new_author_posts: u32,
    /// The order posts show in.
    pub sort: DiscussionSort,
    /// Whether readers can like posts.
    pub reactions: bool,
    /// Whether authors can get an email when someone replies.
    pub reply_emails: bool,
    /// Whether authors can upload their own profile picture.
    pub avatar_uploads: bool,
    /// Whether readers can attach pictures and videos to their posts, up to 4 each.
    /// Turning it on creates the project's attachment uploader.
    pub attachments: bool,
    /// Days after a thread's creation when it closes to new posts, or None to keep it open.
    #[serde(default)]
    pub close_after_days: Option<u32>,
    /// Whether the widget shows a "Comments by CalmLens" link under the thread. Turning it off
    /// needs a payment method in the organisation's billing; the link shows while there is none.
    pub branding: bool,
}

/// Discussions settings to change in a [`ProjectSettingsPatch`];
/// [`Patch::Missing`] members are unchanged and [`Patch::Null`] returns a member to its default.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DiscussionSettingsPatch {
    /// Whether the project shows Discussions.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub enabled: Patch<bool>,
    /// The ways readers can sign in.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub sign_in: Patch<DiscussionSignInPatch>,
    /// Which posts wait for a moderator.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub premoderation: Patch<DiscussionPremoderation>,
    /// With `NewAuthors` pre-moderation, published posts an author needs, 1 to 50.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub new_author_posts: Patch<u32>,
    /// The order posts show in.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub sort: Patch<DiscussionSort>,
    /// Whether readers can like posts.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub reactions: Patch<bool>,
    /// Whether authors can get an email when someone replies.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub reply_emails: Patch<bool>,
    /// Whether authors can upload their own profile picture.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub avatar_uploads: Patch<bool>,
    /// Whether readers can attach pictures and videos to their posts, up to 4 each.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub attachments: Patch<bool>,
    /// Days after a thread's creation when it closes, 1 to 3650; `Patch::Null` keeps threads
    /// open.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub close_after_days: Patch<u32>,
    /// Whether the widget shows the "Comments by CalmLens" link.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub branding: Patch<bool>,
}
impl DiscussionSettingsPatch {
    /// No changes; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Whether the project shows Discussions.
    pub fn enabled(mut self, value: bool) -> Self {
        self.enabled = Patch::Value(value);
        self
    }
    /// The ways readers can sign in.
    pub fn sign_in(mut self, value: impl Into<DiscussionSignInPatch>) -> Self {
        self.sign_in = Patch::Value(value.into());
        self
    }
    /// Which posts wait for a moderator.
    pub fn premoderation(mut self, value: impl Into<DiscussionPremoderation>) -> Self {
        self.premoderation = Patch::Value(value.into());
        self
    }
    /// With `NewAuthors` pre-moderation, published posts an author needs, 1 to 50.
    pub fn new_author_posts(mut self, value: u32) -> Self {
        self.new_author_posts = Patch::Value(value);
        self
    }
    /// The order posts show in.
    pub fn sort(mut self, value: impl Into<DiscussionSort>) -> Self {
        self.sort = Patch::Value(value.into());
        self
    }
    /// Whether readers can like posts.
    pub fn reactions(mut self, value: bool) -> Self {
        self.reactions = Patch::Value(value);
        self
    }
    /// Whether authors can get an email when someone replies.
    pub fn reply_emails(mut self, value: bool) -> Self {
        self.reply_emails = Patch::Value(value);
        self
    }
    /// Whether authors can upload their own profile picture.
    pub fn avatar_uploads(mut self, value: bool) -> Self {
        self.avatar_uploads = Patch::Value(value);
        self
    }
    /// Whether readers can attach pictures and videos to their posts, up to 4 each.
    pub fn attachments(mut self, value: bool) -> Self {
        self.attachments = Patch::Value(value);
        self
    }
    /// Days after a thread's creation when it closes, 1 to 3650.
    pub fn close_after_days(mut self, value: u32) -> Self {
        self.close_after_days = Patch::Value(value);
        self
    }
    /// Clears `close_after_days`, keeping threads open (sends `null`).
    pub fn clear_close_after_days(mut self) -> Self {
        self.close_after_days = Patch::Null;
        self
    }
    /// Whether the widget shows the "Comments by CalmLens" link; turning it off needs a payment
    /// method on file.
    pub fn branding(mut self, value: bool) -> Self {
        self.branding = Patch::Value(value);
        self
    }
}
impl From<DiscussionSettings> for DiscussionSettingsPatch {
    fn from(settings: DiscussionSettings) -> Self {
        Self {
            enabled: Patch::Value(settings.enabled),
            sign_in: Patch::Value(settings.sign_in.into()),
            premoderation: Patch::Value(settings.premoderation),
            new_author_posts: Patch::Value(settings.new_author_posts),
            sort: Patch::Value(settings.sort),
            reactions: Patch::Value(settings.reactions),
            reply_emails: Patch::Value(settings.reply_emails),
            avatar_uploads: Patch::Value(settings.avatar_uploads),
            attachments: Patch::Value(settings.attachments),
            close_after_days: settings.close_after_days.map_or(Patch::Null, Patch::Value),
            branding: Patch::Value(settings.branding),
        }
    }
}

string_enum! {
    /// How a project checks visitors are people before they post or start an upload
    /// through one of its uploaders. Server uploads with an API key are never checked.
    SiteHumanCheck {
        /// Never checks.
        Off = "off",
        /// Runs in the background and asks for a click only when needed.
        Invisible = "invisible",
        /// Always asks visitors to confirm they are people.
        Always = "always",
    }
}

string_enum! {
    /// Where a custom domain is in its setup.
    CustomDomainStatus {
        /// Waiting for its DNS record to point the hostname at CalmLens.
        PendingDns = "pending-dns",
        /// Its certificate is being issued.
        PendingCertificate = "pending-certificate",
        /// Serving the project's assets.
        Active = "active",
        /// Verification or the certificate couldn't complete; `problems` says why.
        Failed = "failed",
    }
}

string_enum! {
    /// The type of the DNS record a custom domain needs.
    DnsRecordType {
        /// A CNAME record.
        Cname = "CNAME",
        /// A TXT record.
        Txt = "TXT",
    }
}

/// A DNS record to add at a custom domain's DNS provider.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CustomDomainDnsRecord {
    /// The record type (`type` on the wire).
    #[serde(rename = "type")]
    pub record_type: DnsRecordType,
    /// The record's name.
    pub name: String,
    /// The record's value.
    pub value: String,
}

/// A domain of your own, such as `images.example.com`, that serves the project's assets in place
/// of the CalmLens CDN's.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CustomDomain {
    /// The custom domain ID.
    pub id: String,
    /// The project whose assets the domain serves.
    pub project_id: String,
    /// The hostname, a subdomain such as `images.example.com`.
    pub hostname: String,
    /// `PendingDns` until the DNS record points the hostname at CalmLens, `PendingCertificate`
    /// while its certificate is issued, `Active` once it serves assets, and `Failed` when
    /// verification or the certificate can't complete (see `problems`).
    pub status: CustomDomainStatus,
    /// The TXT record that proves you own the hostname. CalmLens routes nothing to the domain
    /// until it finds this record, and removes a domain whose record isn't found within three
    /// days.
    pub verification_record: CustomDomainDnsRecord,
    /// The CNAME record that points the hostname at CalmLens.
    pub dns_record: CustomDomainDnsRecord,
    /// What is holding up verification or the certificate; empty when nothing is.
    #[serde(default)]
    pub problems: Vec<String>,
    /// Whether the domain also serves Cloudinary-style delivery paths
    /// (`/image/upload/w_400/folder/name.jpg`), finding each asset by its external ID.
    pub cloudinary_paths: bool,
    /// Whether the domain serves the project's shared pages instead of its assets.
    pub shared_pages: bool,
    /// When the domain's status was last checked, in milliseconds since the Unix epoch, or
    /// `None`.
    #[serde(default)]
    pub checked_at: Option<u64>,
    /// Milliseconds since the Unix epoch.
    pub created_at: u64,
    /// Milliseconds since the Unix epoch.
    #[serde(default)]
    pub updated_at: Option<u64>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<CustomDomain, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl CustomDomain {
    /// A domain with `id` and `hostname`, waiting for its DNS record, e.g. for a mock response.
    pub fn new(id: impl Into<String>, hostname: impl Into<String>) -> Self {
        let hostname = hostname.into();
        Self {
            id: id.into(),
            status: CustomDomainStatus::PendingDns,
            verification_record: CustomDomainDnsRecord {
                record_type: DnsRecordType::Txt,
                name: format!("_calmlens-verification.{hostname}"),
                value: String::new(),
            },
            dns_record: CustomDomainDnsRecord {
                record_type: DnsRecordType::Cname,
                name: hostname.clone(),
                value: String::new(),
            },
            hostname,
            ..Self::default()
        }
    }
}

/// A page of a project's custom domains, newest first.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CustomDomainPage {
    /// The domains on this page.
    #[serde(default)]
    pub items: Vec<CustomDomain>,
    /// The cursor for the next page, or None.
    #[serde(default)]
    pub next_cursor: Option<String>,
    /// Whether another page follows.
    pub has_more: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<CustomDomainPage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}

responded_models!(CustomDomain, CustomDomainPage, AuthorExport);

/// Options for one page of a project's custom domains, newest first.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListCustomDomains {
    /// The previous page's `next_cursor`; omit for the first page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Domains per page, 1 to 100 (the API's default is 50).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
}
impl ListCustomDomains {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The previous page's `next_cursor`; omit for the first page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Domains per page, 1 to 100 (the API's default is 50).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
}

/// Options for adding a custom domain.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CreateCustomDomain {
    /// The hostname, a subdomain such as `images.example.com`. Apex domains (`example.com`)
    /// aren't supported, because they can't have a CNAME record.
    pub hostname: String,
    /// Also serve Cloudinary-style delivery paths, finding each asset by its external ID (the
    /// API's default is `false`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cloudinary_paths: Option<bool>,
    /// Serve the project's shared pages from the domain instead of its assets.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shared_pages: Option<bool>,
}
impl CreateCustomDomain {
    /// Options with `hostname`; set the rest with the methods below.
    pub fn new(hostname: impl Into<String>) -> Self {
        Self {
            hostname: hostname.into(),
            cloudinary_paths: None,
            shared_pages: None,
        }
    }
    /// Also serve Cloudinary-style delivery paths, finding each asset by its external ID.
    pub fn cloudinary_paths(mut self, value: bool) -> Self {
        self.cloudinary_paths = Some(value);
        self
    }
    /// Serve the project's shared pages from the domain instead of its assets.
    pub fn shared_pages(mut self, value: bool) -> Self {
        self.shared_pages = Some(value);
        self
    }
}

/// Identifies a custom domain.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CustomDomainId {
    /// The custom domain ID.
    pub domain_id: String,
}
impl CustomDomainId {
    /// Identifies custom domain `domain_id`.
    pub fn new(domain_id: impl Into<String>) -> Self {
        Self {
            domain_id: domain_id.into(),
        }
    }
}
impl From<&str> for CustomDomainId {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for CustomDomainId {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for CustomDomainId {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}

/// Changes to what a custom domain serves. Fields left out stay.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpdateCustomDomain {
    /// The custom domain ID.
    #[serde(skip_serializing)]
    pub domain_id: String,
    /// Whether the domain also serves Cloudinary-style delivery paths.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cloudinary_paths: Option<bool>,
    /// Serve the project's shared pages from the domain instead of its assets.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shared_pages: Option<bool>,
}
impl UpdateCustomDomain {
    /// Options with `domain_id`; set the changes with the methods below.
    pub fn new(domain_id: impl Into<String>) -> Self {
        Self {
            domain_id: domain_id.into(),
            cloudinary_paths: None,
            shared_pages: None,
        }
    }
    /// Whether the domain also serves Cloudinary-style delivery paths.
    pub fn cloudinary_paths(mut self, value: bool) -> Self {
        self.cloudinary_paths = Some(value);
        self
    }
    /// Serve the project's shared pages from the domain instead of its assets.
    pub fn shared_pages(mut self, value: bool) -> Self {
        self.shared_pages = Some(value);
        self
    }
}

string_enum! {
    /// Whether a shared page still opens.
    SharedPageStatus {
        /// The page opens.
        Active = "active",
        /// Its `expires_at` has passed.
        Expired = "expired",
    }
}

/// A folder, or chosen assets, that a [`SharedPage`] shows.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SharedPageSection {
    /// The section's heading; `None` to go by its folder's name, or have none.
    #[serde(default)]
    pub title: Option<String>,
    /// The folder shown, with what it holds when the page is opened; `None` for chosen assets.
    #[serde(default)]
    pub folder_id: Option<String>,
    /// Whether the folder's subfolders open too.
    pub include_subfolders: bool,
    /// The assets shown; `None` for a folder.
    #[serde(default)]
    pub asset_ids: Option<Vec<String>>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<SharedPageSection, _>")]
    pub extra: HashMap<String, Value>,
}

/// Where the files people send through a [`SharedPage`] go.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SharedPageCollection {
    /// The folder the files go into; `None` for the project's root.
    #[serde(default)]
    pub folder_id: Option<String>,
    /// How many files people have sent.
    pub file_count: u64,
    /// When the last file arrived, in milliseconds since the Unix epoch; `None` if none has.
    #[serde(default)]
    pub last_file_at: Option<u64>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<SharedPageCollection, _>")]
    pub extra: HashMap<String, Value>,
}

/// A page that shows files to people without an account, collects files from them, or both. It
/// shows only content that passed moderation.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SharedPage {
    /// The shared page ID.
    pub id: String,
    /// The project the page belongs to.
    pub project_id: String,
    /// The page to send to people, on your own domain when one serves the project's shared pages.
    pub url: String,
    /// The readable end of the page's address, such as `press-kit`; `None` for a random one.
    #[serde(default)]
    pub slug: Option<String>,
    /// `Active` while the page opens, `Expired` once `expires_at` has passed.
    pub status: SharedPageStatus,
    /// The page's heading.
    #[serde(default)]
    pub title: Option<String>,
    /// A message shown under the heading.
    #[serde(default)]
    pub message: Option<String>,
    /// The image across the top of the page.
    #[serde(default)]
    pub cover_asset_id: Option<String>,
    /// What the page shows, in order; empty for a page that only collects files.
    #[serde(default)]
    pub sections: Vec<SharedPageSection>,
    /// Where the files visitors send go; `None` when the page collects none. They stay private,
    /// unless they go into a folder the page shows.
    #[serde(default)]
    pub collect: Option<SharedPageCollection>,
    /// Whether visitors can download the uploaded files.
    pub allow_download: bool,
    /// How many downloads the page allows; `None` for no limit. The page still opens once they are used.
    #[serde(default)]
    pub max_downloads: Option<u64>,
    /// Whether the page's creator is emailed when it is first opened, first downloaded from and
    /// first sent a file. Always `false` for a page created with an API key.
    pub notify_creator: bool,
    /// Whether the page leaves out files flagged for the `ai-safety` category.
    pub exclude_ai_safety_flagged: bool,
    /// Who can open the page: email addresses, and domains such as `@example.com`. Each visitor
    /// confirms their address with a link sent to it. `None` for anyone with the link.
    #[serde(default)]
    pub allowed_emails: Option<Vec<String>>,
    /// Whether someone not in `allowed_emails` can ask for access in the page.
    pub allow_access_requests: bool,
    /// How many times the page has been opened.
    pub view_count: u64,
    /// How many downloads visitors have started.
    pub download_count: u64,
    /// When the page was last opened, in milliseconds since the Unix epoch; `None` if it hasn't been.
    #[serde(default)]
    pub last_viewed_at: Option<u64>,
    /// Whether the page asks for a password.
    pub password_protected: bool,
    /// When the page stops opening, in milliseconds since the Unix epoch; `None` for never.
    #[serde(default)]
    pub expires_at: Option<u64>,
    /// Milliseconds since the Unix epoch.
    pub created_at: u64,
    /// Milliseconds since the Unix epoch.
    #[serde(default)]
    pub updated_at: Option<u64>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<SharedPage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl SharedPage {
    /// An active page with `id` and `url`, e.g. for a mock response.
    pub fn new(id: impl Into<String>, url: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            url: url.into(),
            status: SharedPageStatus::Active,
            allow_download: true,
            ..Self::default()
        }
    }
}

/// A page of a project's shared pages, newest first.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SharedPagePage {
    /// The shared pages on this page.
    #[serde(default)]
    pub items: Vec<SharedPage>,
    /// The cursor for the next page, or None.
    #[serde(default)]
    pub next_cursor: Option<String>,
    /// Whether another page follows.
    pub has_more: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<SharedPagePage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}

responded_models!(SharedPage, SharedPagePage);

/// Options for one page of a project's shared pages, newest first.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListSharedPages {
    /// The previous page's `next_cursor`; omit for the first page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Pages to return, 1 to 100 (the API's default is 50).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
    /// Only pages that show this folder.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder_id: Option<String>,
}
impl ListSharedPages {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The previous page's `next_cursor`; omit for the first page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Pages to return, 1 to 100 (the API's default is 50).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
    /// Only pages that show this folder.
    pub fn folder_id(mut self, value: impl Into<String>) -> Self {
        self.folder_id = Some(value.into());
        self
    }
}

/// A folder ([`SharedPageSectionOptions::folder`]), or up to 100 assets
/// ([`SharedPageSectionOptions::assets`]), for a shared page to show.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SharedPageSectionOptions {
    /// The section's heading, up to 120 characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// The folder to show, including files added to it later.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder_id: Option<String>,
    /// Whether the folder's subfolders open too (the API's default is `true`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub include_subfolders: Option<bool>,
    /// The assets to show, up to 100.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset_ids: Option<Vec<String>>,
}
impl SharedPageSectionOptions {
    /// A section with nothing set; [`SharedPageSectionOptions::folder`] and
    /// [`SharedPageSectionOptions::assets`] say what it shows.
    pub fn new() -> Self {
        Self::default()
    }
    /// Shows folder `folder_id`, including files added to it later.
    pub fn folder(folder_id: impl Into<String>) -> Self {
        Self::default().folder_id(folder_id)
    }
    /// Shows up to 100 assets.
    pub fn assets(asset_ids: impl IntoIterator<Item = impl Into<String>>) -> Self {
        Self::default().asset_ids(asset_ids)
    }
    /// The section's heading, up to 120 characters.
    pub fn title(mut self, value: impl Into<String>) -> Self {
        self.title = Some(value.into());
        self
    }
    /// The folder to show, including files added to it later.
    pub fn folder_id(mut self, value: impl Into<String>) -> Self {
        self.folder_id = Some(value.into());
        self
    }
    /// Whether the folder's subfolders open too (the API's default is `true`).
    pub fn include_subfolders(mut self, value: bool) -> Self {
        self.include_subfolders = Some(value);
        self
    }
    /// The assets to show, up to 100.
    pub fn asset_ids(mut self, value: impl IntoIterator<Item = impl Into<String>>) -> Self {
        self.asset_ids = Some(value.into_iter().map(Into::into).collect());
        self
    }
}

/// Where to put the files people send through a shared page: the project's root unless
/// `folder_id` names a folder.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SharedPageCollectionOptions {
    /// The folder the files go into.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub folder_id: Patch<String>,
}
impl SharedPageCollectionOptions {
    /// Collects files into the project's root; set a folder with the method below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The folder the files go into.
    pub fn folder_id(mut self, value: impl Into<String>) -> Self {
        self.folder_id = Patch::Value(value.into());
        self
    }
}

/// Options for creating a page that shows files (`sections`), collects them (`collect`) or both.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CreateSharedPage {
    /// What the page shows, in order, up to 12 sections.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sections: Option<Vec<SharedPageSectionOptions>>,
    /// Where to put the files visitors send. They stay private, unless they go into a folder the
    /// page shows.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub collect: Patch<SharedPageCollectionOptions>,
    /// The page's heading, up to 120 characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// A message shown under the heading, up to 1,000 characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    /// A readable end for the page's address, such as `press-kit`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slug: Option<String>,
    /// An image of the project's to show across the top of the page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_asset_id: Option<String>,
    /// Whether visitors can download the uploaded files (the API's default is `true`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allow_download: Option<bool>,
    /// How many downloads the page allows, up to 1,000,000. No limit when missing.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub max_downloads: Patch<u64>,
    /// Ignored with an API key, which has nobody to email.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notify_creator: Option<bool>,
    /// Whether to leave out files flagged for the `ai-safety` category, for pages an AI will
    /// read.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exclude_ai_safety_flagged: Option<bool>,
    /// Who can open the page: up to 500 email addresses, and domains such as `@example.com`.
    /// Anyone with the link when missing.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub allowed_emails: Patch<Vec<String>>,
    /// Whether someone not in `allowed_emails` can ask for access.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allow_access_requests: Option<bool>,
    /// A password the page asks for, of 6 to 128 characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    /// When the page stops opening, in milliseconds since the Unix epoch: seven days from now
    /// when missing.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub expires_at: Patch<u64>,
}
impl CreateSharedPage {
    /// Options with nothing set; set what the page shows, collects or both with the methods
    /// below.
    pub fn new() -> Self {
        Self::default()
    }
    /// What the page shows, in order, up to 12 sections.
    pub fn sections(mut self, value: impl IntoIterator<Item = SharedPageSectionOptions>) -> Self {
        self.sections = Some(value.into_iter().collect());
        self
    }
    /// Where to put the files visitors send. They stay private, unless they go into a folder the
    /// page shows.
    pub fn collect(mut self, value: SharedPageCollectionOptions) -> Self {
        self.collect = Patch::Value(value);
        self
    }
    /// The page's heading, up to 120 characters.
    pub fn title(mut self, value: impl Into<String>) -> Self {
        self.title = Some(value.into());
        self
    }
    /// A message shown under the heading, up to 1,000 characters.
    pub fn message(mut self, value: impl Into<String>) -> Self {
        self.message = Some(value.into());
        self
    }
    /// A readable end for the page's address, such as `press-kit`.
    pub fn slug(mut self, value: impl Into<String>) -> Self {
        self.slug = Some(value.into());
        self
    }
    /// An image of the project's to show across the top of the page.
    pub fn cover_asset_id(mut self, value: impl Into<String>) -> Self {
        self.cover_asset_id = Some(value.into());
        self
    }
    /// Whether visitors can download the uploaded files (the API's default is `true`).
    pub fn allow_download(mut self, value: bool) -> Self {
        self.allow_download = Some(value);
        self
    }
    /// How many downloads the page allows, up to 1,000,000. No limit when missing.
    pub fn max_downloads(mut self, value: u64) -> Self {
        self.max_downloads = Patch::Value(value);
        self
    }
    /// Ignored with an API key, which has nobody to email.
    pub fn notify_creator(mut self, value: bool) -> Self {
        self.notify_creator = Some(value);
        self
    }
    /// Whether to leave out files flagged for the `ai-safety` category, for pages an AI will
    /// read.
    pub fn exclude_ai_safety_flagged(mut self, value: bool) -> Self {
        self.exclude_ai_safety_flagged = Some(value);
        self
    }
    /// Who can open the page: up to 500 email addresses, and domains such as `@example.com`.
    /// Anyone with the link when missing.
    pub fn allowed_emails(mut self, value: impl IntoIterator<Item = impl Into<String>>) -> Self {
        self.allowed_emails = Patch::Value(value.into_iter().map(Into::into).collect());
        self
    }
    /// Whether someone not in `allowed_emails` can ask for access.
    pub fn allow_access_requests(mut self, value: bool) -> Self {
        self.allow_access_requests = Some(value);
        self
    }
    /// A password the page asks for, of 6 to 128 characters.
    pub fn password(mut self, value: impl Into<String>) -> Self {
        self.password = Some(value.into());
        self
    }
    /// When the page stops opening, in milliseconds since the Unix epoch: seven days from now
    /// when missing.
    pub fn expires_at(mut self, value: u64) -> Self {
        self.expires_at = Patch::Value(value);
        self
    }
    /// Keeps the page open until it is deleted, instead of for seven days.
    pub fn never_expires(mut self) -> Self {
        self.expires_at = Patch::Null;
        self
    }
}

/// Identifies a shared page.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SharedPageId {
    /// The shared page ID.
    pub shared_page_id: String,
}
impl SharedPageId {
    /// Identifies shared page `shared_page_id`.
    pub fn new(shared_page_id: impl Into<String>) -> Self {
        Self {
            shared_page_id: shared_page_id.into(),
        }
    }
}
impl From<&str> for SharedPageId {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for SharedPageId {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for SharedPageId {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}

/// Changes to a shared page. Fields left out stay; `Patch::Null` clears a field.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpdateSharedPage {
    /// The shared page ID.
    #[serde(skip_serializing)]
    pub shared_page_id: String,
    /// What the page shows, replacing every section it has.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sections: Option<Vec<SharedPageSectionOptions>>,
    /// Where to put the files visitors send. They stay private, unless they go into a folder the
    /// page shows. `Patch::Null` stops collecting; files already sent stay in the project.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub collect: Patch<SharedPageCollectionOptions>,
    /// The page's heading, up to 120 characters.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub title: Patch<String>,
    /// The message shown under the heading, up to 1,000 characters.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub message: Patch<String>,
    /// The readable end of the page's address. The page stops opening at the old one;
    /// `Patch::Null` goes back to its random address.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub slug: Patch<String>,
    /// An image of the project's to show across the top of the page.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub cover_asset_id: Patch<String>,
    /// Whether visitors can download the uploaded files.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allow_download: Option<bool>,
    /// How many downloads the page allows, up to 1,000,000, counting those already made.
    /// `Patch::Null` removes the limit.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub max_downloads: Patch<u64>,
    /// Whether to email the page's creator. Stays `false` for a page created with an API key.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notify_creator: Option<bool>,
    /// Whether to leave out files flagged for the `ai-safety` category, for pages an AI will
    /// read.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exclude_ai_safety_flagged: Option<bool>,
    /// Who can open the page: up to 500 email addresses, and domains such as `@example.com`,
    /// replacing the whole list. `Patch::Null` opens it to anyone with the link.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub allowed_emails: Patch<Vec<String>>,
    /// Whether someone not in `allowed_emails` can ask for access.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allow_access_requests: Option<bool>,
    /// The password the page asks for. Everyone must enter a new one again; `Patch::Null` removes
    /// it.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub password: Patch<String>,
    /// When the page stops opening, in milliseconds since the Unix epoch.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub expires_at: Patch<u64>,
}
impl UpdateSharedPage {
    /// Options with `shared_page_id`; set the changes with the methods below.
    pub fn new(shared_page_id: impl Into<String>) -> Self {
        Self {
            shared_page_id: shared_page_id.into(),
            sections: None,
            collect: Patch::Missing,
            title: Patch::Missing,
            message: Patch::Missing,
            slug: Patch::Missing,
            cover_asset_id: Patch::Missing,
            allow_download: None,
            max_downloads: Patch::Missing,
            notify_creator: None,
            exclude_ai_safety_flagged: None,
            allowed_emails: Patch::Missing,
            allow_access_requests: None,
            password: Patch::Missing,
            expires_at: Patch::Missing,
        }
    }
    /// What the page shows, replacing every section it has.
    pub fn sections(mut self, value: impl IntoIterator<Item = SharedPageSectionOptions>) -> Self {
        self.sections = Some(value.into_iter().collect());
        self
    }
    /// Where to put the files visitors send. They stay private, unless they go into a folder the
    /// page shows. `Patch::Null` stops collecting; files already sent stay in the project.
    pub fn collect(mut self, value: SharedPageCollectionOptions) -> Self {
        self.collect = Patch::Value(value);
        self
    }
    /// The page's heading, up to 120 characters.
    pub fn title(mut self, value: impl Into<String>) -> Self {
        self.title = Patch::Value(value.into());
        self
    }
    /// The message shown under the heading, up to 1,000 characters.
    pub fn message(mut self, value: impl Into<String>) -> Self {
        self.message = Patch::Value(value.into());
        self
    }
    /// The readable end of the page's address. The page stops opening at the old one;
    /// `Patch::Null` goes back to its random address.
    pub fn slug(mut self, value: impl Into<String>) -> Self {
        self.slug = Patch::Value(value.into());
        self
    }
    /// An image of the project's to show across the top of the page.
    pub fn cover_asset_id(mut self, value: impl Into<String>) -> Self {
        self.cover_asset_id = Patch::Value(value.into());
        self
    }
    /// Whether visitors can download the uploaded files.
    pub fn allow_download(mut self, value: bool) -> Self {
        self.allow_download = Some(value);
        self
    }
    /// How many downloads the page allows, up to 1,000,000, counting those already made.
    /// `Patch::Null` removes the limit.
    pub fn max_downloads(mut self, value: u64) -> Self {
        self.max_downloads = Patch::Value(value);
        self
    }
    /// Whether to email the page's creator. Stays `false` for a page created with an API key.
    pub fn notify_creator(mut self, value: bool) -> Self {
        self.notify_creator = Some(value);
        self
    }
    /// Whether to leave out files flagged for the `ai-safety` category, for pages an AI will
    /// read.
    pub fn exclude_ai_safety_flagged(mut self, value: bool) -> Self {
        self.exclude_ai_safety_flagged = Some(value);
        self
    }
    /// Who can open the page: up to 500 email addresses, and domains such as `@example.com`,
    /// replacing the whole list. `Patch::Null` opens it to anyone with the link.
    pub fn allowed_emails(mut self, value: impl IntoIterator<Item = impl Into<String>>) -> Self {
        self.allowed_emails = Patch::Value(value.into_iter().map(Into::into).collect());
        self
    }
    /// Whether someone not in `allowed_emails` can ask for access.
    pub fn allow_access_requests(mut self, value: bool) -> Self {
        self.allow_access_requests = Some(value);
        self
    }
    /// The password the page asks for. Everyone must enter a new one again; `Patch::Null` removes
    /// it.
    pub fn password(mut self, value: impl Into<String>) -> Self {
        self.password = Patch::Value(value.into());
        self
    }
    /// When the page stops opening, in milliseconds since the Unix epoch.
    pub fn expires_at(mut self, value: u64) -> Self {
        self.expires_at = Patch::Value(value);
        self
    }
    /// Stops collecting files; files already sent stay in the project.
    pub fn clear_collect(mut self) -> Self {
        self.collect = Patch::Null;
        self
    }
    /// Removes the heading.
    pub fn clear_title(mut self) -> Self {
        self.title = Patch::Null;
        self
    }
    /// Removes the message.
    pub fn clear_message(mut self) -> Self {
        self.message = Patch::Null;
        self
    }
    /// Goes back to the page's random address.
    pub fn clear_slug(mut self) -> Self {
        self.slug = Patch::Null;
        self
    }
    /// Removes the cover image.
    pub fn clear_cover_asset_id(mut self) -> Self {
        self.cover_asset_id = Patch::Null;
        self
    }
    /// Removes the download limit.
    pub fn clear_max_downloads(mut self) -> Self {
        self.max_downloads = Patch::Null;
        self
    }
    /// Opens the page to anyone with the link.
    pub fn clear_allowed_emails(mut self) -> Self {
        self.allowed_emails = Patch::Null;
        self
    }
    /// Removes the password.
    pub fn clear_password(mut self) -> Self {
        self.password = Patch::Null;
        self
    }
    /// Keeps the page open until it is deleted.
    pub fn clear_expires_at(mut self) -> Self {
        self.expires_at = Patch::Null;
        self
    }
}

string_enum! {
    /// The status an imported post keeps.
    DiscussionImportStatus {
        /// Shown.
        Published = "published",
        /// Taken down by a moderator.
        Removed = "removed",
        /// Deleted by its author.
        Deleted = "deleted",
    }
}

/// The page an imported post is on: its thread, found by `key`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DiscussionImportThread {
    /// The thread's key, up to 256 characters: the same key the page's widget uses.
    pub key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    /// The namespace for the thread key.
    pub namespace: Option<String>,
    /// The page's URL; fills in a thread without one.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub url: Patch<String>,
    /// The page's title; fills in a thread without one.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub title: Patch<String>,
    /// Whether the thread is open or closed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<DiscussionThreadStatus>,
}
impl DiscussionImportThread {
    /// Sets the namespace for the thread key.
    pub fn namespace(mut self, value: impl Into<String>) -> Self {
        self.namespace = Some(value.into());
        self
    }
    /// The thread with `key`; set the rest with the methods below.
    pub fn new(key: impl Into<String>) -> Self {
        Self {
            key: key.into(),
            namespace: None,
            url: Patch::Missing,
            title: Patch::Missing,
            status: None,
        }
    }
    /// The page's URL.
    pub fn url(mut self, value: impl Into<String>) -> Self {
        self.url = Patch::Value(value.into());
        self
    }
    /// The page's title.
    pub fn title(mut self, value: impl Into<String>) -> Self {
        self.title = Patch::Value(value.into());
        self
    }
    /// The thread's status (`open` or `closed`).
    pub fn status(mut self, value: impl Into<DiscussionThreadStatus>) -> Self {
        self.status = Some(value.into());
        self
    }
}

/// The author of an imported post, found or created as the project's author by `id`, or by
/// `email` for a guest author without one.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DiscussionImportAuthor {
    /// The author's user ID on your site, 1 to 256 characters: the `user.id` your author
    /// tokens give, so their posts belong to the author who signs in with that account. `None`
    /// for a guest with an email address, whose posts belong to the author who signs in with
    /// that address by email code.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    /// The name readers see, up to 64 characters.
    pub name: String,
    /// Their email address, for reply emails; required without an `id`.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub email: Patch<String>,
}
impl DiscussionImportAuthor {
    /// The author `id` named `name`; set the rest with the methods below.
    pub fn new(id: impl Into<String>, name: impl Into<String>) -> Self {
        Self {
            id: Some(id.into()),
            name: name.into(),
            email: Patch::Missing,
        }
    }
    /// A guest named `name` known only by their `email` address: their posts belong to the
    /// author who signs in with that address by email code.
    pub fn guest(name: impl Into<String>, email: impl Into<String>) -> Self {
        Self {
            id: None,
            name: name.into(),
            email: Patch::Value(email.into()),
        }
    }
    /// An email address.
    pub fn email(mut self, value: impl Into<String>) -> Self {
        self.email = Patch::Value(value.into());
        self
    }
}

/// A picture or video URL to attach to an imported post.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DiscussionImportAttachment {
    /// Where to fetch the picture or video from (`http://` or `https://`).
    pub url: String,
}
impl DiscussionImportAttachment {
    /// An attachment fetched from `url`.
    pub fn new(url: impl Into<String>) -> Self {
        Self { url: url.into() }
    }
}

/// A post to import from another system.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DiscussionImportLine {
    /// The post's ID in the other system, 1 to 256 characters. A post imported before
    /// is skipped.
    pub id: String,
    /// The `id` of the post it replies to, imported in this batch or before.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub parent_id: Patch<String>,
    /// The thread it is on.
    pub thread: DiscussionImportThread,
    /// Its author.
    pub author: DiscussionImportAuthor,
    /// The text, up to 5,000 characters.
    pub body: String,
    /// Optional review headline (1 to 140 characters).
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub title: Patch<String>,
    /// Optional star rating (1 to 5).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rating: Option<u8>,
    /// Whether the author is marked as verified for this review.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub verified: Option<bool>,
    /// Up to 4 pictures or videos, fetched from their URLs and moderated with the post as
    /// one bundle.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attachments: Option<Vec<DiscussionImportAttachment>>,
    /// When it was posted, in milliseconds since the Unix epoch.
    pub created_at: u64,
    /// The status it keeps; `Published` when left out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<DiscussionImportStatus>,
}
impl DiscussionImportLine {
    /// The post `id` on `thread` by `author`, posted at `created_at`; set the rest with the
    /// methods below.
    pub fn new(
        id: impl Into<String>,
        thread: DiscussionImportThread,
        author: DiscussionImportAuthor,
        body: impl Into<String>,
        created_at: u64,
    ) -> Self {
        Self {
            id: id.into(),
            parent_id: Patch::Missing,
            thread,
            author,
            body: body.into(),
            title: Patch::Missing,
            rating: None,
            verified: None,
            attachments: None,
            created_at,
            status: None,
        }
    }
    /// The `id` of the post it replies to.
    pub fn parent_id(mut self, value: impl Into<String>) -> Self {
        self.parent_id = Patch::Value(value.into());
        self
    }
    /// Optional review headline.
    pub fn title(mut self, value: impl Into<String>) -> Self {
        self.title = Patch::Value(value.into());
        self
    }
    /// Optional star rating (1 to 5).
    pub fn rating(mut self, value: u8) -> Self {
        self.rating = Some(value);
        self
    }
    /// Marks the author as verified for this review.
    pub fn verified(mut self, value: bool) -> Self {
        self.verified = Some(value);
        self
    }
    /// Pictures or videos (up to 4) to fetch from their URLs and attach to the post.
    pub fn attachments(
        mut self,
        value: impl IntoIterator<Item = DiscussionImportAttachment>,
    ) -> Self {
        self.attachments = Some(value.into_iter().collect());
        self
    }
    /// The status it keeps.
    pub fn status(mut self, value: impl Into<DiscussionImportStatus>) -> Self {
        self.status = Some(value.into());
        self
    }
}

/// Up to 1,000 posts to import into a project, parents before their replies.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ImportDiscussions {
    /// The posts, 1 to 1,000, parents before their replies.
    pub posts: Vec<DiscussionImportLine>,
    /// Whether to moderate the imported posts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub classify: Option<bool>,
    /// Whether to correct posts imported before from their lines again, rather than skip
    /// them. An import never brings back a post that is down.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub update: Option<bool>,
}
impl ImportDiscussions {
    /// Imports `posts` into this project.
    pub fn new(posts: Vec<DiscussionImportLine>) -> Self {
        Self {
            posts,
            classify: None,
            update: None,
        }
    }
    /// Whether to moderate the imported posts.
    pub fn classify(mut self, value: bool) -> Self {
        self.classify = Some(value);
        self
    }
    /// Whether to correct posts imported before from their lines again, rather than skip
    /// them. An import never brings back a post that is down.
    pub fn update(mut self, value: bool) -> Self {
        self.update = Some(value);
        self
    }
}

/// An imported post that failed, with why.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DiscussionImportFailure {
    /// The post's `id` in the import.
    pub id: String,
    /// The error code, such as `post/parent-not-found`.
    pub code: String,
}

/// What an import did.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DiscussionImportResult {
    /// Posts imported.
    pub imported: u64,
    /// Posts imported before and corrected, with `update`.
    pub updated: u64,
    /// Posts skipped because they were imported before.
    pub skipped: u64,
    /// Posts that failed.
    #[serde(default)]
    pub failed: Vec<DiscussionImportFailure>,
    /// Fields this SDK version does not know.
    #[serde(
        flatten,
        deserialize_with = "extra_fields::<DiscussionImportResult, _>"
    )]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}

string_enum! {
    /// Whether a thread takes new posts.
    DiscussionThreadStatus {
        /// It takes new posts.
        Open = "open",
        /// It is closed to new posts.
        Closed = "closed",
    }
}

string_enum! {
    /// Who can read and post in a thread, set when it is created.
    DiscussionThreadVisibility {
        /// Every visitor.
        Public = "public",
        /// Only the thread's members.
        Private = "private",
    }
}

/// A project's discussion thread: one per key.
/// Counts of visible top-level ratings for each star value 1 to 5.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[non_exhaustive]
pub struct RatingCounts {
    /// Count of 1-star ratings.
    #[serde(rename = "1")]
    pub one: u64,
    /// Count of 2-star ratings.
    #[serde(rename = "2")]
    pub two: u64,
    /// Count of 3-star ratings.
    #[serde(rename = "3")]
    pub three: u64,
    /// Count of 4-star ratings.
    #[serde(rename = "4")]
    pub four: u64,
    /// Count of 5-star ratings.
    #[serde(rename = "5")]
    pub five: u64,
}

/// Aggregate rating summary for a thread.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct RatingSummary {
    /// Total number of visible top-level ratings.
    pub count: u64,
    /// Average star rating rounded to 1 decimal place (0 when unrated).
    pub average: f64,
    /// Distribution of ratings across 1 to 5 stars.
    pub counts: RatingCounts,
}

/// A page's discussion thread, found by its `key`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DiscussionThread {
    /// The thread ID.
    pub id: String,
    /// The owning project.
    pub project_id: String,
    /// The thread namespace.
    pub namespace: String,
    /// The thread key.
    pub key: String,
    /// The thread URL, or None.
    #[serde(default)]
    pub url: Option<String>,
    /// The thread title, or None.
    #[serde(default)]
    pub title: Option<String>,
    /// Whether it takes new posts.
    pub status: DiscussionThreadStatus,
    /// Its own pre-moderation, or None to use the project's.
    #[serde(default)]
    pub premoderation: Option<DiscussionPremoderation>,
    /// The posts readers can see.
    pub post_count: u64,
    /// Aggregate rating summary for visible top-level rated posts.
    pub rating_summary: RatingSummary,
    /// Milliseconds since the Unix epoch.
    pub created_at: u64,
    /// When the latest post readers can see was posted, in milliseconds since the Unix
    /// epoch, or None.
    #[serde(default)]
    pub last_post_at: Option<u64>,
    /// The thread's revision.
    pub revision: u64,
    /// Who can read and post in it; never changes.
    pub visibility: DiscussionThreadVisibility,
    /// A private thread's members, as author IDs; empty for a public thread.
    #[serde(default)]
    pub members: Vec<String>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<DiscussionThread, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}

/// A page of a project's discussion threads, newest first.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DiscussionThreadPage {
    /// The threads on this page.
    #[serde(default)]
    pub items: Vec<DiscussionThread>,
    /// The cursor for the next page, or None.
    #[serde(default)]
    pub next_cursor: Option<String>,
    /// Whether another page follows.
    pub has_more: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<DiscussionThreadPage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}

/// Options for one page of a project's discussion threads, newest first.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListThreads {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    /// The namespace for the thread key.
    pub namespace: Option<String>,
    /// The previous page's `next_cursor`; omit for the first page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Threads per page, 1 to 100 (the API's default is 50).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
    /// Only threads with this status.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<DiscussionThreadStatus>,
    /// Only the thread with this key.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    /// Look up up to 50 page keys at once.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub keys: Option<Vec<String>>,
    /// Only public or private threads.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visibility: Option<DiscussionThreadVisibility>,
    /// Only private threads with this author as a member.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub member_id: Option<String>,
}
impl ListThreads {
    /// Sets the namespace for the thread key.
    pub fn namespace(mut self, value: impl Into<String>) -> Self {
        self.namespace = Some(value.into());
        self
    }
    /// The first page of threads.
    pub fn new() -> Self {
        Self {
            namespace: None,
            cursor: None,
            page_size: None,
            status: None,
            key: None,
            keys: None,
            visibility: None,
            member_id: None,
        }
    }
    /// The previous page's `next_cursor`; omit for the first page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Threads per page, 1 to 100 (the API's default is 50).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
    /// Only threads with this status.
    pub fn status(mut self, value: impl Into<DiscussionThreadStatus>) -> Self {
        self.status = Some(value.into());
        self
    }
    /// Only the thread with this key.
    pub fn key(mut self, value: impl Into<String>) -> Self {
        self.key = Some(value.into());
        self
    }
    /// Look up threads matching any of these page keys (up to 50).
    pub fn keys<I, S>(mut self, values: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.keys = Some(values.into_iter().map(Into::into).collect());
        self
    }
    /// Only public or private threads.
    pub fn visibility(mut self, value: impl Into<DiscussionThreadVisibility>) -> Self {
        self.visibility = Some(value.into());
        self
    }
    /// Only private threads with this author as a member.
    pub fn member_id(mut self, value: impl Into<String>) -> Self {
        self.member_id = Some(value.into());
        self
    }
}

/// Options for creating a discussion thread before its first post. A private thread
/// ([`CreateThread::private`]) is only for its `members`: the widgets and SDKs show it to nobody
/// else. A public thread needs no creating, as its first post does that. A key that already has a
/// thread in its namespace is refused with `thread/already-exists`, whose `details.threadId` is the
/// existing thread's ID.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CreateThread {
    /// The thread key, up to 256 characters.
    pub key: String,
    /// The namespace for the thread key, up to 64 characters (the API's default is `default`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub namespace: Option<String>,
    /// Who can read and post in the thread (the API's default is `public`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visibility: Option<DiscussionThreadVisibility>,
    /// A private thread's members: 1 to 100 author IDs, each once. Required for a private thread and
    /// refused for a public one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub members: Option<Vec<String>>,
    /// The page's title, up to 300 characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// The page's http or https URL.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// The thread's own pre-moderation; without it the thread uses the project's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub premoderation: Option<DiscussionPremoderation>,
}
impl CreateThread {
    /// A public thread with `key`.
    pub fn new(key: impl Into<String>) -> Self {
        Self {
            key: key.into(),
            namespace: None,
            visibility: None,
            members: None,
            title: None,
            url: None,
            premoderation: None,
        }
    }
    /// A private thread with `key`, for the authors in `members` only.
    pub fn private<I, S>(key: impl Into<String>, members: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        Self::new(key)
            .visibility(DiscussionThreadVisibility::Private)
            .members(members)
    }
    /// The namespace for the thread key.
    pub fn namespace(mut self, value: impl Into<String>) -> Self {
        self.namespace = Some(value.into());
        self
    }
    /// Who can read and post in the thread.
    pub fn visibility(mut self, value: impl Into<DiscussionThreadVisibility>) -> Self {
        self.visibility = Some(value.into());
        self
    }
    /// A private thread's members: 1 to 100 author IDs, each once.
    pub fn members<I, S>(mut self, values: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.members = Some(values.into_iter().map(Into::into).collect());
        self
    }
    /// The page's title.
    pub fn title(mut self, value: impl Into<String>) -> Self {
        self.title = Some(value.into());
        self
    }
    /// The page's URL.
    pub fn url(mut self, value: impl Into<String>) -> Self {
        self.url = Some(value.into());
        self
    }
    /// The thread's own pre-moderation.
    pub fn premoderation(mut self, value: impl Into<DiscussionPremoderation>) -> Self {
        self.premoderation = Some(value.into());
        self
    }
}

/// Identifies a discussion thread.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ThreadId {
    /// The thread ID.
    pub thread_id: String,
}
impl ThreadId {
    /// Identifies thread `thread_id`.
    pub fn new(thread_id: impl Into<String>) -> Self {
        Self {
            thread_id: thread_id.into(),
        }
    }
}
impl From<&str> for ThreadId {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for ThreadId {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for ThreadId {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}

/// Changes to a discussion thread: close or reopen it, change its pre-moderation, title or URL, or
/// replace a private thread's members.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpdateThread {
    /// The thread ID.
    #[serde(skip_serializing)]
    pub thread_id: String,
    /// Open or close the thread.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<DiscussionThreadStatus>,
    /// The thread's own pre-moderation; `Patch::Null` uses the project's.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub premoderation: Patch<DiscussionPremoderation>,
    /// The page's title, up to 300 characters; `Patch::Null` clears it.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub title: Patch<String>,
    /// The page's http or https URL; `Patch::Null` clears it.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub url: Patch<String>,
    /// The thread's `revision` you last read; the update is refused with `thread/changed` if the
    /// thread changed since.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<u64>,
    /// A private thread's new members, replacing the current ones: up to 100 author IDs, each once.
    /// An empty list leaves nobody who can read it or post in it but your server.
    /// A public thread refuses them with `thread/not-private`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub members: Option<Vec<String>>,
}
impl UpdateThread {
    /// Options with `thread_id`; set the changes with the methods below.
    pub fn new(thread_id: impl Into<String>) -> Self {
        Self {
            thread_id: thread_id.into(),
            status: None,
            premoderation: Patch::Missing,
            title: Patch::Missing,
            url: Patch::Missing,
            revision: None,
            members: None,
        }
    }
    /// Replaces a private thread's members: up to 100 author IDs, each once. An empty list leaves
    /// nobody who can read it or post in it but your server.
    pub fn members<I, S>(mut self, values: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.members = Some(values.into_iter().map(Into::into).collect());
        self
    }
    /// Open or close the thread.
    pub fn status(mut self, value: impl Into<DiscussionThreadStatus>) -> Self {
        self.status = Some(value.into());
        self
    }
    /// The thread's own pre-moderation.
    pub fn premoderation(mut self, value: impl Into<DiscussionPremoderation>) -> Self {
        self.premoderation = Patch::Value(value.into());
        self
    }
    /// Clears `premoderation`, so the thread uses the project's setting.
    pub fn clear_premoderation(mut self) -> Self {
        self.premoderation = Patch::Null;
        self
    }
    /// The page's title.
    pub fn title(mut self, value: impl Into<String>) -> Self {
        self.title = Patch::Value(value.into());
        self
    }
    /// Clears `title`.
    pub fn clear_title(mut self) -> Self {
        self.title = Patch::Null;
        self
    }
    /// The page's URL.
    pub fn url(mut self, value: impl Into<String>) -> Self {
        self.url = Patch::Value(value.into());
        self
    }
    /// Clears `url`.
    pub fn clear_url(mut self) -> Self {
        self.url = Patch::Null;
        self
    }
    /// The thread's `revision` you last read.
    pub fn revision(mut self, value: u64) -> Self {
        self.revision = Some(value);
        self
    }
}

string_enum! {
    /// A post's status.
    PostStatus {
        /// Shown.
        Published = "published",
        /// Shown, with reduced reach: below published posts.
        Limited = "limited",
        /// Being moderated or waiting for a moderator; shown only to its author.
        Pending = "pending",
        /// Taken down by moderation or a moderator.
        Removed = "removed",
        /// Deleted by its author or an erasure.
        Deleted = "deleted",
    }
}

string_enum! {
    /// Who took a post down.
    PostRemovedBy {
        /// Moderation of the post's upload.
        Moderation = "moderation",
        /// A moderator.
        Moderator = "moderator",
    }
}

string_enum! {
    /// Where a post came from.
    PostSource {
        /// Posted through Discussions.
        Posted = "posted",
        /// Imported from another system.
        Imported = "imported",
    }
}

string_enum! {
    /// A reviewer's decision on a post.
    PostDecision {
        /// Show the post.
        Allowed = "allowed",
        /// Show the post below the others.
        Limited = "limited",
        /// Take the post down; its content is only for people confirmed as adults.
        AgeRestricted = "age-restricted",
        /// Take the post down.
        Blocked = "blocked",
    }
}

string_enum! {
    /// What a post attachment can be.
    PostAttachmentType {
        /// A picture.
        Image = "image",
        /// A video.
        Video = "video",
        /// An audio file, such as a voice message, in a private thread.
        Audio = "audio",
    }
}

/// A picture, video or, in a private thread, audio file attached to a post.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PostAttachment {
    /// Its upload: a sub-asset of the bundle the post was moderated as.
    pub asset_id: String,
    /// The attachment type (`type` on the wire).
    #[serde(rename = "type")]
    pub attachment_type: PostAttachmentType,
    /// Its CDN URL (`rendered`): the picture, or the video or audio in a format browsers play,
    /// served once the post's decision allows it.
    pub url: String,
    /// Its preview's CDN URL: a smaller picture, the video's poster frame or the audio's waveform.
    pub preview_url: String,
}

/// A post's author, as readers see them.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PostAuthor {
    /// The author ID.
    pub author_id: String,
    /// The name readers see; empty once the author is erased.
    pub name: String,
    /// The avatar image URL, or None.
    #[serde(default)]
    pub avatar_url: Option<String>,
}

/// Why a person removed a post, as their decision recorded it.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PostRemoval {
    /// Why, when the decision gave a reason.
    #[serde(default)]
    pub reason: Option<DecisionReason>,
    /// The categories the decision said the post breaks (empty when it named none).
    #[serde(default)]
    pub categories: Vec<ClassificationCategory>,
    /// The decision's note.
    #[serde(default)]
    pub note: Option<String>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<PostRemoval, _>")]
    pub extra: HashMap<String, Value>,
}

/// A discussion post, in any status.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DiscussionPost {
    /// The post ID.
    pub id: String,
    /// The project.
    pub project_id: String,
    /// The thread.
    pub thread_id: String,
    /// The post it replies to, or None.
    #[serde(default)]
    pub parent_id: Option<String>,
    /// How deep the reply is: 0 for a top-level post.
    pub depth: u32,
    /// The author.
    pub author: PostAuthor,
    /// The text.
    pub body: String,
    /// The text other people read, with strong swear words replaced with `****`, when the policy
    /// masks them: show it instead of `body` to everyone but the author. `None` when nothing in
    /// the post is masked.
    #[serde(default)]
    pub masked_body: Option<String>,
    /// Optional review headline.
    #[serde(default)]
    pub title: Option<String>,
    /// The title other people read, like `masked_body`.
    #[serde(default)]
    pub masked_title: Option<String>,
    /// Optional star rating (1 to 5).
    #[serde(default)]
    pub rating: Option<u8>,
    /// Whether the author was verified for this review.
    pub verified: bool,
    /// The status.
    pub status: PostStatus,
    /// Who took it down, or None.
    #[serde(default)]
    pub removed_by: Option<PostRemovedBy>,
    /// Why, for a post a person or API key removed.
    #[serde(default)]
    pub removal: Option<PostRemoval>,
    /// The upload that holds its text and attachments for moderation, or None.
    #[serde(default)]
    pub asset_id: Option<String>,
    /// Its pictures and videos, moderated with its text as one bundle.
    #[serde(default)]
    pub attachments: Vec<PostAttachment>,
    /// Whether a moderator featured it.
    pub featured: bool,
    /// Its likes.
    pub likes: u64,
    /// Its direct replies readers can see.
    pub reply_count: u64,
    /// Where it came from.
    pub source: PostSource,
    /// Milliseconds since the Unix epoch.
    pub created_at: u64,
    /// When its author last edited it, in milliseconds since the Unix epoch, or None.
    #[serde(default)]
    pub edited_at: Option<u64>,
    /// The post's revision.
    pub revision: u64,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<DiscussionPost, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}

/// A page of a project's discussion posts, newest first.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DiscussionPostPage {
    /// The posts on this page.
    #[serde(default)]
    pub items: Vec<DiscussionPost>,
    /// The cursor for the next page, or None.
    #[serde(default)]
    pub next_cursor: Option<String>,
    /// Whether another page follows.
    pub has_more: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<DiscussionPostPage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}

/// Options for one page of a project's discussion posts in any status, newest first.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListPosts {
    /// The previous page's `next_cursor`; omit for the first page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Posts per page, 1 to 100 (the API's default is 50).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
    /// Only posts in this thread.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thread_id: Option<String>,
    /// Only this author's posts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author_id: Option<String>,
    /// Only posts with this status.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<PostStatus>,
}
impl ListPosts {
    /// The first page of the project's posts; set the rest with the methods below.
    pub fn new() -> Self {
        Self {
            cursor: None,
            page_size: None,
            thread_id: None,
            author_id: None,
            status: None,
        }
    }
    /// The previous page's `next_cursor`; omit for the first page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Posts per page, 1 to 100 (the API's default is 50).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
    /// Only posts in this thread.
    pub fn thread_id(mut self, value: impl Into<String>) -> Self {
        self.thread_id = Some(value.into());
        self
    }
    /// Only this author's posts.
    pub fn author_id(mut self, value: impl Into<String>) -> Self {
        self.author_id = Some(value.into());
        self
    }
    /// Only posts with this status.
    pub fn status(mut self, value: impl Into<PostStatus>) -> Self {
        self.status = Some(value.into());
        self
    }
}

/// Identifies a discussion post.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PostId {
    /// The post ID.
    pub post_id: String,
}
impl PostId {
    /// Identifies post `post_id`.
    pub fn new(post_id: impl Into<String>) -> Self {
        Self {
            post_id: post_id.into(),
        }
    }
}
impl From<&str> for PostId {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for PostId {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for PostId {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}

/// Changes to a post for [`PostsClient::update`](crate::PostsClient::update).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpdatePost {
    /// The post ID.
    #[serde(skip_serializing)]
    pub post_id: String,
    /// Feature the post, or stop featuring it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub featured: Option<bool>,
    /// The post's `revision` you last read; the update is refused with `post/changed` if the
    /// post changed since.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<u64>,
}
impl UpdatePost {
    /// Options with `post_id`; set the changes with the methods below.
    pub fn new(post_id: impl Into<String>) -> Self {
        Self {
            post_id: post_id.into(),
            featured: None,
            revision: None,
        }
    }
    /// Feature the post, or stop featuring it.
    pub fn featured(mut self, value: bool) -> Self {
        self.featured = Some(value);
        self
    }
    /// The post's `revision` you last read.
    pub fn revision(mut self, value: u64) -> Self {
        self.revision = Some(value);
        self
    }
}

/// A reviewer's decision on a post for [`PostsClient::decide`](crate::PostsClient::decide).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DecidePost {
    /// The post ID.
    #[serde(skip_serializing)]
    pub post_id: String,
    /// The decision to record. The post's `status` follows it.
    pub decision: PostDecision,
    /// Why the reviewer made this decision, 1 to 1499 characters after trimming.
    pub note: String,
    /// The categories the reviewer says the post breaks, each at most once. Empty sends none.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub categories: Vec<ClassificationCategory>,
    /// Why, when no category says it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<DecisionReason>,
}
impl DecidePost {
    /// Records `decision` on post `post_id` with `note`.
    pub fn new(
        post_id: impl Into<String>,
        decision: impl Into<PostDecision>,
        note: impl Into<String>,
    ) -> Self {
        Self {
            post_id: post_id.into(),
            decision: decision.into(),
            note: note.into(),
            categories: Vec::new(),
            reason: None,
        }
    }
    /// The categories the reviewer says the post breaks.
    pub fn categories(
        mut self,
        value: impl IntoIterator<Item = impl Into<ClassificationCategory>>,
    ) -> Self {
        self.categories = value.into_iter().map(Into::into).collect();
        self
    }
    /// Why, when no category says it.
    pub fn reason(mut self, value: impl Into<DecisionReason>) -> Self {
        self.reason = Some(value.into());
        self
    }
}

responded_models!(
    DiscussionImportResult,
    DiscussionThread,
    DiscussionThreadPage,
    DiscussionPost,
    DiscussionPostPage,
);

string_enum! {
    /// What a hash list does with an image upload that matches one of its entries.
    HashListAction {
        /// Record the match.
        Flag = "flag",
        /// Record the match and block close matches.
        Block = "block",
    }
}

/// A hash list: PDQ hashes of images the project never wants again.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct HashList {
    /// The hash list ID.
    pub id: String,
    /// The owning project.
    pub project_id: String,
    /// The name.
    pub name: String,
    /// The description.
    #[serde(default)]
    pub description: Option<String>,
    /// What matches do.
    pub action: HashListAction,
    /// Milliseconds since the Unix epoch.
    pub created_at: u64,
    /// Milliseconds since the Unix epoch.
    #[serde(default)]
    pub updated_at: Option<u64>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<HashList, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl HashList {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for HashList {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}
impl HashList {
    /// A hash list with `id`, `name` and `action`, e.g. for a mock response.
    pub fn new(id: impl Into<String>, name: impl Into<String>, action: HashListAction) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            action,
            ..Self::default()
        }
    }
}

/// One hash in a hash list.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct HashListEntry {
    /// The entry ID.
    pub id: String,
    /// The owning project.
    pub project_id: String,
    /// The hash list.
    pub hash_list_id: String,
    /// The PDQ hash: 64 hexadecimal characters.
    pub hash: String,
    /// The hash's quality from 0 to 100, when known.
    #[serde(default)]
    pub quality: Option<i64>,
    /// A label, such as a report reference.
    #[serde(default)]
    pub label: Option<String>,
    /// The asset the hash was taken from.
    #[serde(default)]
    pub asset_id: Option<String>,
    /// Milliseconds since the Unix epoch.
    pub created_at: u64,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<HashListEntry, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl HashListEntry {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for HashListEntry {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// A page of a project's hash lists, newest first.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct HashListPage {
    /// The hash lists on this page.
    #[serde(default)]
    pub items: Vec<HashList>,
    /// The cursor for the next page, or None.
    #[serde(default)]
    pub next_cursor: Option<String>,
    /// Whether another page follows.
    pub has_more: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<HashListPage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl HashListPage {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for HashListPage {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// Options for one page of a project's hash lists.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListHashLists {
    /// The previous page's `next_cursor`; omit for the first page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Hash lists per page, 1 to 100 (the API's default is 50).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
    /// The sort: `createdAt` and `id`, comma-separated, each descending when prefixed with `-`,
    /// such as `-createdAt,id`. Newest first by default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort: Option<String>,
}
impl ListHashLists {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The previous page's `next_cursor`; omit for the first page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Hash lists per page, 1 to 100 (the API's default is 50).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
    /// The sort: `createdAt` and `id`, comma-separated, each descending when prefixed with `-`,
    /// such as `-createdAt,id`. Newest first by default.
    pub fn sort(mut self, value: impl Into<String>) -> Self {
        self.sort = Some(value.into());
        self
    }
}

/// A page of hash list entries, newest first.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct HashListEntryPage {
    /// The entries on this page.
    #[serde(default)]
    pub items: Vec<HashListEntry>,
    /// The cursor for the next page, or None.
    #[serde(default)]
    pub next_cursor: Option<String>,
    /// Whether another page follows.
    pub has_more: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<HashListEntryPage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl HashListEntryPage {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for HashListEntryPage {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// Identifies a hash list.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct HashListId {
    /// The hash list ID.
    pub hash_list_id: String,
}
impl HashListId {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            hash_list_id: Default::default(),
        }
    }
}
impl HashListId {}
impl From<&str> for HashListId {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for HashListId {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for HashListId {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}
impl HashListId {
    /// Identifies hash list `hash_list_id`.
    pub fn new(hash_list_id: impl Into<String>) -> Self {
        Self {
            hash_list_id: hash_list_id.into(),
        }
    }
}

/// Identifies an entry on a hash list.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct HashListEntryId {
    /// The hash list ID.
    pub hash_list_id: String,
    /// The entry ID.
    pub entry_id: String,
}
impl HashListEntryId {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            hash_list_id: Default::default(),
            entry_id: Default::default(),
        }
    }
}
impl HashListEntryId {
    /// Identifies entry `entry_id` on hash list `hash_list_id`.
    pub fn new(hash_list_id: impl Into<String>, entry_id: impl Into<String>) -> Self {
        Self {
            hash_list_id: hash_list_id.into(),
            entry_id: entry_id.into(),
        }
    }
}

/// Options for creating a hash list.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CreateHashList {
    /// The name.
    pub name: String,
    /// A description.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// What matches do: `Flag` records them, `Block` also blocks close matches.
    pub action: HashListAction,
}
impl CreateHashList {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            name: Default::default(),
            description: Default::default(),
            action: Default::default(),
        }
    }
}
impl CreateHashList {
    /// Options with `name`, `action`; set the rest with the methods below.
    pub fn new(name: impl Into<String>, action: impl Into<HashListAction>) -> Self {
        Self {
            name: name.into(),
            action: action.into(),
            description: Default::default(),
        }
    }
    /// A description.
    pub fn description(mut self, value: impl Into<String>) -> Self {
        self.description = Some(value.into());
        self
    }
}

/// Changes to a hash list. The new action applies to later uploads.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpdateHashList {
    /// The hash list ID.
    #[serde(skip_serializing)]
    pub hash_list_id: String,
    /// The new name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// The new description; `Patch::Null` clears it.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub description: Patch<String>,
    /// The new action.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action: Option<HashListAction>,
}
impl UpdateHashList {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            hash_list_id: Default::default(),
            name: Default::default(),
            description: Default::default(),
            action: Default::default(),
        }
    }
}
impl UpdateHashList {
    /// Options with `hash_list_id`; set the rest with the methods below.
    pub fn new(hash_list_id: impl Into<String>) -> Self {
        Self {
            hash_list_id: hash_list_id.into(),
            name: Default::default(),
            description: Default::default(),
            action: Default::default(),
        }
    }
    /// The new name.
    pub fn name(mut self, value: impl Into<String>) -> Self {
        self.name = Some(value.into());
        self
    }
    /// The new description; `Patch::Null` clears it.
    pub fn description(mut self, value: impl Into<String>) -> Self {
        self.description = Patch::Value(value.into());
        self
    }
    /// Clears `description`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_description(mut self) -> Self {
        self.description = Patch::Null;
        self
    }
    /// The new action.
    pub fn action(mut self, value: impl Into<HashListAction>) -> Self {
        self.action = Some(value.into());
        self
    }
}

/// Options for one page of a hash list's entries.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListHashListEntries {
    /// The hash list ID.
    pub hash_list_id: String,
    /// The cursor from a previous page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Entries per page, 1 to 100 (the API's default is 50).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
    /// The sort: `createdAt` and `id`, comma-separated, each descending when prefixed with `-`,
    /// such as `-createdAt,id`. Newest first by default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort: Option<String>,
}
impl ListHashListEntries {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            hash_list_id: Default::default(),
            cursor: Default::default(),
            page_size: Default::default(),
            sort: Default::default(),
        }
    }
}
impl ListHashListEntries {
    /// Options with `hash_list_id`; set the rest with the methods below.
    pub fn new(hash_list_id: impl Into<String>) -> Self {
        Self {
            hash_list_id: hash_list_id.into(),
            cursor: Default::default(),
            page_size: Default::default(),
            sort: Default::default(),
        }
    }
    /// The cursor from a previous page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Entries per page, 1 to 100 (the API's default is 50).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
    /// The sort: `createdAt` and `id`, comma-separated, each descending when prefixed with `-`,
    /// such as `-createdAt,id`. Newest first by default.
    pub fn sort(mut self, value: impl Into<String>) -> Self {
        self.sort = Some(value.into());
        self
    }
}

/// Adds a hash to a hash list: set `hash` (and optionally `quality`), or `asset_id` to use an
/// image asset's perceptual hash.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AddHashListEntry {
    /// The hash list ID.
    #[serde(skip_serializing)]
    pub hash_list_id: String,
    /// A PDQ hash: 64 hexadecimal characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hash: Option<String>,
    /// The hash's quality from 0 to 100.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quality: Option<i64>,
    /// An image asset whose perceptual hash to add.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset_id: Option<String>,
    /// A label, such as a report reference.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}
impl AddHashListEntry {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            hash_list_id: Default::default(),
            hash: Default::default(),
            quality: Default::default(),
            asset_id: Default::default(),
            label: Default::default(),
        }
    }
}
impl AddHashListEntry {
    /// Options with `hash_list_id`; set the rest with the methods below.
    pub fn new(hash_list_id: impl Into<String>) -> Self {
        Self {
            hash_list_id: hash_list_id.into(),
            hash: Default::default(),
            quality: Default::default(),
            asset_id: Default::default(),
            label: Default::default(),
        }
    }
    /// A PDQ hash: 64 hexadecimal characters.
    pub fn hash(mut self, value: impl Into<String>) -> Self {
        self.hash = Some(value.into());
        self
    }
    /// The hash's quality from 0 to 100.
    pub fn quality(mut self, value: i64) -> Self {
        self.quality = Some(value);
        self
    }
    /// An image asset whose perceptual hash to add.
    pub fn asset_id(mut self, value: impl Into<String>) -> Self {
        self.asset_id = Some(value.into());
        self
    }
    /// A label, such as a report reference.
    pub fn label(mut self, value: impl Into<String>) -> Self {
        self.label = Some(value.into());
        self
    }
}

/// Optional customer assertions for CDN delivery. Neither assertion is verified by CalmLens.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ViewerClaims {
    /// Viewer country; otherwise inferred from the connection reaching CalmLens.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub region: Option<String>,
    /// Your platform's confirmation that the viewer passed its age check. Defaults to false,
    /// including authenticated requests. Your platform confirms the viewer's age; viewer claims are
    /// assertions from your app, and CalmLens doesn't verify them. To control who loads an age-restricted asset, make it private and
    /// sign its URL only for viewers whose age your platform confirmed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub age_confirmed: Option<bool>,
}
impl ViewerClaims {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Viewer country; otherwise inferred from the connection reaching CalmLens.
    pub fn region(mut self, value: impl Into<String>) -> Self {
        self.region = Some(value.into());
        self
    }
    /// Your platform's confirmation that the viewer passed its age check. Defaults to false,
    /// including authenticated requests. Your platform confirms the viewer's age; viewer claims are
    /// assertions from your app, and CalmLens doesn't verify them. To control who loads an age-restricted asset, make it private and
    /// sign its URL only for viewers whose age your platform confirmed.
    pub fn age_confirmed(mut self, value: bool) -> Self {
        self.age_confirmed = Some(value);
        self
    }
}

string_enum! {
    /// A built-in moderation policy preset.
    PolicyPresetId {
        /// General.
        General = "general-community",
        /// Kids.
        Kids = "children-platform",
        /// Learning and support.
        LearningAndSupport = "education-support",
        /// Teen-safe.
        TeenSafe = "wholesome-community",
        /// Dating.
        Dating = "dating-app",
    }
}

string_enum! {
    /// How a policy relates to its built-in preset.
    PolicyPresetMode {
        /// The organisation's own preset policy with automatic updates on: it always has the
        /// latest preset settings.
        Live = "live",
        /// The organisation's own preset policy kept at `preset.version`. Only a pinned policy
        /// can switch automatic updates on.
        Pinned = "pinned",
        /// A policy made from the preset.
        Copy = "copy",
    }
}

/// A moderation policy. Policies belong to the organisation and its projects share them; each
/// project moderates with one, and an uploader can name another for its own uploads.
/// `revision` counts saved changes and guards every change, separately from the preset release in
/// `preset.version`.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct Policy {
    /// The policy ID.
    pub id: String,
    /// The display name.
    pub name: String,
    /// What the policy is for.
    pub description: String,
    /// What the policy does with each category, its allowances and restrictions.
    pub settings: PolicySettings,
    /// Changes with every saved change. Send it with each change; a policy changed since is
    /// refused with `policy/revision-conflict`.
    pub revision: u64,
    /// Where the policy started from a built-in preset, or `None`.
    #[serde(default)]
    pub preset: Option<PolicyPresetOrigin>,
    /// Projects this policy moderates, as their policy or through one of their uploaders.
    #[serde(default)]
    pub project_ids: Vec<String>,
    /// Milliseconds since the Unix epoch.
    pub created_at: u64,
    /// Milliseconds since the Unix epoch.
    #[serde(default)]
    pub updated_at: Option<u64>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<Policy, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl Policy {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for Policy {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// The built-in preset a policy started from.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PolicyPresetOrigin {
    /// The preset.
    pub id: PolicyPresetId,
    /// The preset release the policy is pinned to; resetting restores its settings.
    pub version: u64,
    /// The newest release of the preset. A `Pinned` or `Copy` policy on an older `version` can
    /// be upgraded to it with [`PoliciesClient::upgrade`](crate::PoliciesClient::upgrade).
    pub latest_version: u64,
    /// How the policy relates to the preset.
    pub mode: PolicyPresetMode,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<PolicyPresetOrigin, _>")]
    pub extra: HashMap<String, Value>,
}

/// What a policy does with each moderation category. Settings you send must define every
/// category.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PolicySettings {
    /// Each category's settings.
    #[serde(default)]
    pub category_settings: HashMap<ClassificationCategory, CategoryPolicySettings>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<PolicySettings, _>")]
    pub extra: HashMap<String, Value>,
}
impl PolicySettings {
    /// These settings with `category` set to `settings`.
    pub fn category(
        mut self,
        category: ClassificationCategory,
        settings: CategoryPolicySettings,
    ) -> Self {
        self.category_settings.insert(category, settings);
        self
    }
}

/// Changes to a policy's settings for [`UpdatePolicy::settings`], as a JSON Merge Patch
/// (RFC 7396): only the members you set change, a category's settings merge member by member,
/// lists (such as a category's `allowances`) are replaced whole, and `None` for a category in
/// `category_settings` sends `null`, which removes it. The patched settings must still define
/// every category. Convert complete [`PolicySettings`] with `From` to send every category.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PolicySettingsPatch {
    /// The changes to each category's settings, by category.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub category_settings:
        Patch<HashMap<ClassificationCategory, Option<CategoryPolicySettingsPatch>>>,
}
impl PolicySettingsPatch {
    /// A patch that changes nothing yet; add categories with [`category`](Self::category).
    pub fn new() -> Self {
        Self::default()
    }
    /// This patch with `category`'s settings changed as `settings` says.
    pub fn category(
        mut self,
        category: impl Into<ClassificationCategory>,
        settings: impl Into<CategoryPolicySettingsPatch>,
    ) -> Self {
        let mut categories = match std::mem::take(&mut self.category_settings) {
            Patch::Value(categories) => categories,
            _ => HashMap::new(),
        };
        categories.insert(category.into(), Some(settings.into()));
        self.category_settings = Patch::Value(categories);
        self
    }
}
impl From<PolicySettings> for PolicySettingsPatch {
    /// A patch that sets every category's action, allowances and restrictions.
    fn from(settings: PolicySettings) -> Self {
        Self {
            category_settings: Patch::Value(
                settings
                    .category_settings
                    .into_iter()
                    .map(|(category, settings)| (category, Some(settings.into())))
                    .collect(),
            ),
        }
    }
}

/// Changes to one category's settings in a [`PolicySettingsPatch`]; [`Patch::Missing`] members
/// are unchanged, and lists are replaced whole.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CategoryPolicySettingsPatch {
    /// What happens when the category's policy score reaches 0.5 and no rule decides it.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub action: Patch<FlaggedContentAction>,
    /// The category's allowances, replacing the current list.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub allowances: Patch<Vec<PolicyRule>>,
    /// The category's restrictions, replacing the current list.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub restrictions: Patch<Vec<PolicyRule>>,
    /// Profanity only: whether to hide strong swear words in text from the people it is shown to.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub mask: Patch<bool>,
    /// Whether content also joins the human review queue when the category's own action applies,
    /// whatever the action does with it meanwhile.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub review: Patch<bool>,
}
impl CategoryPolicySettingsPatch {
    /// A patch that changes nothing yet; set its members with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The category's new action.
    pub fn action(mut self, value: impl Into<FlaggedContentAction>) -> Self {
        self.action = Patch::Value(value.into());
        self
    }
    /// The category's allowances, replacing the current list.
    pub fn allowances(mut self, value: impl Into<Vec<PolicyRule>>) -> Self {
        self.allowances = Patch::Value(value.into());
        self
    }
    /// The category's restrictions, replacing the current list.
    pub fn restrictions(mut self, value: impl Into<Vec<PolicyRule>>) -> Self {
        self.restrictions = Patch::Value(value.into());
        self
    }
    /// Profanity only: whether to hide strong swear words in text from the people it is shown to.
    pub fn mask(mut self, value: bool) -> Self {
        self.mask = Patch::Value(value);
        self
    }
    /// Whether content also joins the human review queue when the category's own action applies,
    /// whatever the action does with it meanwhile.
    pub fn review(mut self, value: bool) -> Self {
        self.review = Patch::Value(value);
        self
    }
}
impl From<CategoryPolicySettings> for CategoryPolicySettingsPatch {
    /// A patch that sets the category's action, allowances and restrictions.
    fn from(settings: CategoryPolicySettings) -> Self {
        Self {
            action: Patch::Value(settings.action),
            allowances: Patch::Value(settings.allowances),
            restrictions: Patch::Value(settings.restrictions),
            mask: settings.mask.map_or(Patch::Missing, Patch::Value),
            review: settings.review.map_or(Patch::Missing, Patch::Value),
        }
    }
}
impl From<FlaggedContentAction> for CategoryPolicySettingsPatch {
    /// A patch that changes only the category's action.
    fn from(action: FlaggedContentAction) -> Self {
        Self::new().action(action)
    }
}

/// One category's action, allowances and restrictions.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CategoryPolicySettings {
    /// What happens when the category's policy score reaches 0.5 and no rule decides it.
    pub action: FlaggedContentAction,
    /// Contexts that let content through, or act on it more softly, when all of the category's
    /// content is one of their qualifiers.
    #[serde(default)]
    pub allowances: Vec<PolicyRule>,
    /// Conditions that act on at least one matching qualifying instance. They outweigh
    /// allowances.
    #[serde(default)]
    pub restrictions: Vec<PolicyRule>,
    /// Profanity only: whether strong swear words in text are hidden from the people it is shown
    /// to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mask: Option<bool>,
    /// Whether content also joins the human review queue when the category's own action applies,
    /// whatever the action does with it meanwhile.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review: Option<bool>,
    /// Fields this SDK version does not know.
    #[serde(
        flatten,
        deserialize_with = "extra_fields::<CategoryPolicySettings, _>"
    )]
    pub extra: HashMap<String, Value>,
}
impl CategoryPolicySettings {
    /// Settings that take `action`, with no allowances or restrictions.
    pub fn new(action: FlaggedContentAction) -> Self {
        Self {
            action,
            ..Self::default()
        }
    }
}

/// An allowance or restriction: its `when` qualifiers apply to the same instance, excluding
/// instances that also have an `unless` qualifier (restrictions only).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PolicyRule {
    /// A name for the rule.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// The qualifiers that must all apply.
    #[serde(default)]
    pub when: Vec<ModerationQualifier>,
    /// Qualifiers that exclude an instance (restrictions only).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unless: Option<Vec<ModerationQualifier>>,
    /// What happens to matching content.
    pub action: FlaggedContentAction,
    /// Whether matching content also joins the human review queue, whatever the action does with
    /// it meanwhile.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review: Option<bool>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<PolicyRule, _>")]
    pub extra: HashMap<String, Value>,
}
impl PolicyRule {
    /// A rule taking `action` when every `when` qualifier applies.
    pub fn new(when: Vec<ModerationQualifier>, action: FlaggedContentAction) -> Self {
        Self {
            when,
            action,
            ..Self::default()
        }
    }
}

/// A page of the organisation's policies.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PolicyPage {
    /// The policies on this page.
    #[serde(default)]
    pub items: Vec<Policy>,
    /// The cursor for the next page, or None.
    #[serde(default)]
    pub next_cursor: Option<String>,
    /// Whether another page follows.
    pub has_more: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<PolicyPage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl PolicyPage {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for PolicyPage {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// Options for one page of the organisation's policies.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListPolicies {
    /// The previous page's `next_cursor`; omit for the first page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Policies per page, 1 to 100 (the API's default is 50).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
    /// The sort: `createdAt` and `id`, comma-separated, each descending when prefixed with `-`,
    /// such as `-createdAt`. Oldest first by default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort: Option<String>,
}
impl ListPolicies {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The previous page's `next_cursor`; omit for the first page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Policies per page, 1 to 100 (the API's default is 50).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
    /// The sort: `createdAt` and `id`, comma-separated, each descending when prefixed with `-`,
    /// such as `-createdAt`. Oldest first by default.
    pub fn sort(mut self, value: impl Into<String>) -> Self {
        self.sort = Some(value.into());
        self
    }
}

/// Identifies a policy.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PolicyId {
    /// The policy ID.
    pub policy_id: String,
}
impl PolicyId {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            policy_id: Default::default(),
        }
    }
}
impl PolicyId {}
impl From<&str> for PolicyId {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for PolicyId {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for PolicyId {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}
impl PolicyId {
    /// Identifies policy `policy_id`.
    pub fn new(policy_id: impl Into<String>) -> Self {
        Self {
            policy_id: policy_id.into(),
        }
    }
}

/// Creates a policy from `settings` with a `name`, or a copy of the latest release of a built-in
/// preset with `preset_id` (whose name defaults to the preset's).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CreatePolicy {
    /// The display name; required with `settings`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// What the policy is for.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// The settings, defining every category. Send this or `preset_id`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settings: Option<PolicySettings>,
    /// The built-in preset to copy. Send this or `settings`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset_id: Option<PolicyPresetId>,
}
impl CreatePolicy {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The display name; required with `settings`.
    pub fn name(mut self, value: impl Into<String>) -> Self {
        self.name = Some(value.into());
        self
    }
    /// What the policy is for.
    pub fn description(mut self, value: impl Into<String>) -> Self {
        self.description = Some(value.into());
        self
    }
    /// The settings, defining every category. Send this or `preset_id`.
    pub fn settings(mut self, value: impl Into<PolicySettings>) -> Self {
        self.settings = Some(value.into());
        self
    }
    /// The built-in preset to copy. Send this or `settings`.
    pub fn preset_id(mut self, value: impl Into<PolicyPresetId>) -> Self {
        self.preset_id = Some(value.into());
        self
    }
}
impl CreatePolicy {
    /// A copy of the latest release of `preset`.
    pub fn from_preset(preset: PolicyPresetId) -> Self {
        Self {
            preset_id: Some(preset),
            ..Self::default()
        }
    }
    /// A policy named `name` with `settings`.
    pub fn with_settings(name: impl Into<String>, settings: PolicySettings) -> Self {
        Self {
            name: Some(name.into()),
            settings: Some(settings),
            ..Self::default()
        }
    }
}

/// Changes to a policy's name, description or settings; `None` fields are unchanged, and
/// `settings` merges into the current settings.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpdatePolicy {
    /// The policy ID.
    #[serde(skip_serializing)]
    pub policy_id: String,
    /// The policy's current revision.
    pub revision: u64,
    /// The new name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// The new description.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// The changes to the settings, as a JSON Merge Patch: only the members you set change.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settings: Option<PolicySettingsPatch>,
}
impl UpdatePolicy {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            policy_id: Default::default(),
            revision: Default::default(),
            name: Default::default(),
            description: Default::default(),
            settings: Default::default(),
        }
    }
}
impl UpdatePolicy {
    /// The new name.
    pub fn name(mut self, value: impl Into<String>) -> Self {
        self.name = Some(value.into());
        self
    }
    /// The new description.
    pub fn description(mut self, value: impl Into<String>) -> Self {
        self.description = Some(value.into());
        self
    }
    /// The changes to the settings, such as one category's action; complete
    /// [`PolicySettings`] convert into a patch that sets every category.
    pub fn settings(mut self, value: impl Into<PolicySettingsPatch>) -> Self {
        self.settings = Some(value.into());
        self
    }
}
impl UpdatePolicy {
    /// Changes nothing yet to policy `policy_id` at `revision`.
    pub fn new(policy_id: impl Into<String>, revision: u64) -> Self {
        Self {
            policy_id: policy_id.into(),
            revision,
            ..Self::blank()
        }
    }
}

/// Restores the settings of the preset release a `Pinned` or `Copy` policy is pinned to,
/// discarding its edits.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ResetPolicy {
    /// The policy ID.
    #[serde(skip_serializing)]
    pub policy_id: String,
    /// The policy's current revision.
    pub revision: u64,
    /// The pinned `preset.version` you reviewed.
    pub preset_version: u64,
}
impl ResetPolicy {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            policy_id: Default::default(),
            revision: Default::default(),
            preset_version: Default::default(),
        }
    }
}
impl ResetPolicy {
    /// Options with `policy_id`, `revision`, `preset_version`; set the rest with the methods below.
    pub fn new(policy_id: impl Into<String>, revision: u64, preset_version: u64) -> Self {
        Self {
            policy_id: policy_id.into(),
            revision,
            preset_version,
        }
    }
}

/// Moves a `Pinned` or `Copy` policy whose settings are unchanged from its preset release to the
/// latest release of the preset.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpgradePolicy {
    /// The policy ID.
    #[serde(skip_serializing)]
    pub policy_id: String,
    /// The policy's current revision.
    pub revision: u64,
    /// The `preset.latest_version` you reviewed.
    pub preset_version: u64,
}
impl UpgradePolicy {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            policy_id: Default::default(),
            revision: Default::default(),
            preset_version: Default::default(),
        }
    }
}
impl UpgradePolicy {
    /// Options with `policy_id`, `revision`, `preset_version`; set the rest with the methods below.
    pub fn new(policy_id: impl Into<String>, revision: u64, preset_version: u64) -> Self {
        Self {
            policy_id: policy_id.into(),
            revision,
            preset_version,
        }
    }
}

/// Switches automatic updates for the organisation's own preset policy. `enabled` turns a
/// `Pinned` policy `Live`, replacing its settings with the latest preset's; `false` pins a `Live`
/// policy at its current preset release.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SetPolicyAutomaticUpdates {
    /// The policy ID.
    #[serde(skip_serializing)]
    pub policy_id: String,
    /// Whether the policy follows its preset (`Live`).
    pub enabled: bool,
    /// The policy's current revision.
    pub revision: u64,
    /// The policy's `preset.latest_version`.
    pub preset_version: u64,
}
impl SetPolicyAutomaticUpdates {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            policy_id: Default::default(),
            enabled: Default::default(),
            revision: Default::default(),
            preset_version: Default::default(),
        }
    }
}
impl SetPolicyAutomaticUpdates {
    /// Options with `policy_id`, `enabled`, `revision`, `preset_version`; set the rest with the methods below.
    pub fn new(
        policy_id: impl Into<String>,
        enabled: bool,
        revision: u64,
        preset_version: u64,
    ) -> Self {
        Self {
            policy_id: policy_id.into(),
            enabled,
            revision,
            preset_version,
        }
    }
}

/// Chooses the policy the project moderates with.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AssignPolicy {
    /// One of the organisation's policies.
    pub policy_id: String,
}
impl AssignPolicy {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            policy_id: Default::default(),
        }
    }
}
impl AssignPolicy {}
impl AssignPolicy {
    /// Assigns policy `policy_id`.
    pub fn new(policy_id: impl Into<String>) -> Self {
        Self {
            policy_id: policy_id.into(),
        }
    }
}

string_enum! {
    /// Who can upload through an uploader from a browser or app.
    UploaderAccess {
        /// Needs an upload token signed by your server.
        Token = "token",
        /// Accepts the uploader ID alone; the uploader needs a daily upload limit.
        Anyone = "anyone",
    }
}

/// An uploader's settings for one file type. A field left out uses the uploader's own.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UploaderTypeSettings {
    /// The largest upload of this type the uploader accepts, in bytes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_size_in_bytes: Option<u64>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<UploaderTypeSettings, _>")]
    pub extra: HashMap<String, Value>,
}
impl UploaderTypeSettings {
    /// Settings with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The largest upload of this type the uploader accepts, in bytes.
    pub fn max_size_in_bytes(mut self, value: u64) -> Self {
        self.max_size_in_bytes = Some(value);
        self
    }
}

/// The rules for uploads from browsers and apps, addressed by its `key` in deploys that declare
/// uploaders in code.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct Uploader {
    /// The uploader ID.
    pub id: String,
    /// The owning project.
    pub project_id: String,
    /// Who created the uploader, when a person did.
    #[serde(default)]
    pub created_by_user_id: Option<String>,
    /// The key, unique in the project.
    pub key: String,
    /// Counts the uploader's changes; send it back to refuse a change made since you read it.
    pub revision: u64,
    /// The display name.
    pub name: String,
    /// Who can upload from a browser or app.
    pub access: UploaderAccess,
    /// Whether the uploader accepts uploads.
    pub enabled: bool,
    /// File types the uploader accepts, in any mix of asset types, MIME types and extensions,
    /// such as `image`, `image/png` or `.pdf`; `None` accepts any supported type.
    #[serde(default)]
    pub allowed_content_types: Option<Vec<String>>,
    /// The largest upload the uploader accepts, in bytes; `None` uses the standard upload limits.
    #[serde(default)]
    pub max_size_in_bytes: Option<u64>,
    /// Settings by file type, used instead of the uploader's own for uploads of that type; `None`
    /// uses the uploader's settings for every type.
    /// Each key is an asset type, a MIME type or an extension, such as `video` and `.pdf`, and the
    /// closest one to the file applies.
    #[serde(default)]
    pub by_type: Option<HashMap<String, UploaderTypeSettings>>,
    /// The folder uploads go into; `None` uses the project's default folder, or the project's root without one.
    #[serde(default)]
    pub folder_id: Option<String>,
    /// The moderation policy for uploads through the uploader; `None` uses the project's policy.
    #[serde(default)]
    pub policy_id: Option<String>,
    /// The visibility of uploaded assets.
    pub visibility: Visibility,
    /// Processing options for every upload through the uploader.
    #[serde(default)]
    pub processing_options: Option<ProcessingOptions>,
    /// Whether browser uploads see the moderation decision for their own upload.
    pub reveal_decision: bool,
    /// Whether uploads through the uploader may set `overwrite`, uploading a new version of the
    /// asset that holds their `external_id`.
    pub allow_overwrite: bool,
    /// The most uploads the uploader accepts from each client (IP address) per UTC day.
    #[serde(default)]
    pub daily_upload_limit: Option<u64>,
    /// Milliseconds since the Unix epoch.
    pub created_at: u64,
    /// Milliseconds since the Unix epoch.
    #[serde(default)]
    pub updated_at: Option<u64>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<Uploader, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl Uploader {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for Uploader {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// A page of the project's uploaders.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UploaderPage {
    /// The uploaders on this page.
    #[serde(default)]
    pub items: Vec<Uploader>,
    /// The cursor for the next page, or None.
    #[serde(default)]
    pub next_cursor: Option<String>,
    /// Whether another page follows.
    pub has_more: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<UploaderPage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl UploaderPage {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for UploaderPage {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// Options for one page of the project's uploaders.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ListUploaders {
    /// The previous page's `next_cursor`; omit for the first page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Uploaders per page, 1 to 100 (the API's default is 50).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_size: Option<u32>,
    /// The sort: `createdAt` and `id`, comma-separated, each descending when prefixed with `-`,
    /// such as `-createdAt`. Oldest first by default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort: Option<String>,
}
impl ListUploaders {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The previous page's `next_cursor`; omit for the first page.
    pub fn cursor(mut self, value: impl Into<String>) -> Self {
        self.cursor = Some(value.into());
        self
    }
    /// Uploaders per page, 1 to 100 (the API's default is 50).
    pub fn page_size(mut self, value: u32) -> Self {
        self.page_size = Some(value);
        self
    }
    /// The sort: `createdAt` and `id`, comma-separated, each descending when prefixed with `-`,
    /// such as `-createdAt`. Oldest first by default.
    pub fn sort(mut self, value: impl Into<String>) -> Self {
        self.sort = Some(value.into());
        self
    }
}

/// One uploader's whole definition, by `key`, for
/// [`UploadersClient::ensure`](crate::UploadersClient::ensure). The definition replaces
/// the stored uploader, so a field left out (`None` or [`Patch::Missing`]) takes its default rather
/// than keeping its stored value.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UploaderDefinition {
    /// The key, unique in the project: lowercase letters, digits and inner hyphens, at most 64
    /// characters.
    pub key: String,
    /// The `revision` you last read, which refuses an uploader changed since with
    /// `uploader/revision-conflict`. Send 0 to create it only if no uploader has this key;
    /// omit it to create or replace the uploader whatever its revision.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<u64>,
    /// The display name.
    pub name: String,
    /// Who can upload from a browser or app. Defaults to `token`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access: Option<UploaderAccess>,
    /// Whether the uploader accepts uploads. Defaults to `true`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
    /// File types the uploader accepts, in any mix of asset types, MIME types and extensions,
    /// such as `image`, `image/png` or `.pdf`. Empty or left out accepts any
    /// supported type.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub allowed_content_types: Patch<Vec<String>>,
    /// The largest upload the uploader accepts, in bytes. Left out uses the standard upload limits.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub max_size_in_bytes: Patch<u64>,
    /// Settings by file type, used instead of the uploader's own for uploads of that type. Left
    /// out uses the uploader's settings for every type.
    /// Each key is an asset type, a MIME type or an extension, such as `video` and `.pdf`, and the
    /// closest one to the file applies.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub by_type: Patch<HashMap<String, UploaderTypeSettings>>,
    /// The folder uploads go into. Left out uses the project's default folder, or the project's root without one.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub folder_id: Patch<String>,
    /// The moderation policy for uploads through the uploader, one of the organisation's policies.
    /// Left out uses the project's policy.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub policy_id: Patch<String>,
    /// The visibility of uploaded assets. Defaults to `private`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visibility: Option<Visibility>,
    /// Processing options for every upload through the uploader.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub processing_options: Patch<ProcessingOptions>,
    /// Whether browser uploads see the moderation decision for their own upload. Defaults to
    /// `false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reveal_decision: Option<bool>,
    /// Whether uploads through the uploader may set `overwrite`, uploading a new version of the
    /// asset that holds their `external_id`. Defaults to `false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allow_overwrite: Option<bool>,
    /// The most uploads the uploader accepts from each client (IP address) per UTC day. Required
    /// when `access` is `anyone`.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub daily_upload_limit: Patch<u64>,
}
impl UploaderDefinition {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            key: Default::default(),
            revision: Default::default(),
            name: Default::default(),
            access: Default::default(),
            enabled: Default::default(),
            allowed_content_types: Default::default(),
            max_size_in_bytes: Default::default(),
            by_type: Default::default(),
            folder_id: Default::default(),
            policy_id: Default::default(),
            visibility: Default::default(),
            processing_options: Default::default(),
            reveal_decision: Default::default(),
            allow_overwrite: Default::default(),
            daily_upload_limit: Default::default(),
        }
    }
}
impl UploaderDefinition {
    /// The `revision` you last read, which refuses an uploader changed since with
    /// `uploader/revision-conflict`. Send 0 to create it only if no uploader has this key;
    /// omit it to create or replace the uploader whatever its revision.
    pub fn revision(mut self, value: u64) -> Self {
        self.revision = Some(value);
        self
    }
    /// Who can upload from a browser or app. Defaults to `token`.
    pub fn access(mut self, value: impl Into<UploaderAccess>) -> Self {
        self.access = Some(value.into());
        self
    }
    /// Whether the uploader accepts uploads. Defaults to `true`.
    pub fn enabled(mut self, value: bool) -> Self {
        self.enabled = Some(value);
        self
    }
    /// File types the uploader accepts, in any mix of asset types, MIME types and extensions,
    /// such as `image`, `image/png` or `.pdf`. Empty or left out accepts any
    /// supported type.
    pub fn allowed_content_types(mut self, value: impl Into<Vec<String>>) -> Self {
        self.allowed_content_types = Patch::Value(value.into());
        self
    }
    /// Clears `allowed_content_types`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_allowed_content_types(mut self) -> Self {
        self.allowed_content_types = Patch::Null;
        self
    }
    /// The largest upload the uploader accepts, in bytes. Left out uses the standard upload limits.
    pub fn max_size_in_bytes(mut self, value: u64) -> Self {
        self.max_size_in_bytes = Patch::Value(value);
        self
    }
    /// Clears `max_size_in_bytes`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_max_size_in_bytes(mut self) -> Self {
        self.max_size_in_bytes = Patch::Null;
        self
    }
    /// Settings by file type, used instead of the uploader's own for uploads of that type.
    /// Each key is an asset type, a MIME type or an extension, such as `video` and `.pdf`, and the
    /// closest one to the file applies.
    pub fn by_type<I, S>(mut self, value: I) -> Self
    where
        I: IntoIterator<Item = (S, UploaderTypeSettings)>,
        S: Into<String>,
    {
        let settings = value.into_iter().map(|(key, value)| (key.into(), value));
        self.by_type = Patch::Value(settings.collect());
        self
    }
    /// Clears `by_type`, using the uploader's settings for every type.
    pub fn clear_by_type(mut self) -> Self {
        self.by_type = Patch::Null;
        self
    }
    /// The folder uploads go into. Left out uses the project's default folder, or the project's root without one.
    pub fn folder_id(mut self, value: impl Into<String>) -> Self {
        self.folder_id = Patch::Value(value.into());
        self
    }
    /// Clears `folder_id`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_folder_id(mut self) -> Self {
        self.folder_id = Patch::Null;
        self
    }
    /// The moderation policy for uploads through the uploader, one of the organisation's policies.
    /// Left out uses the project's policy.
    pub fn policy_id(mut self, value: impl Into<String>) -> Self {
        self.policy_id = Patch::Value(value.into());
        self
    }
    /// Clears `policy_id`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_policy_id(mut self) -> Self {
        self.policy_id = Patch::Null;
        self
    }
    /// The visibility of uploaded assets. Defaults to `private`.
    pub fn visibility(mut self, value: impl Into<Visibility>) -> Self {
        self.visibility = Some(value.into());
        self
    }
    /// Processing options for every upload through the uploader.
    pub fn processing_options(mut self, value: impl Into<ProcessingOptions>) -> Self {
        self.processing_options = Patch::Value(value.into());
        self
    }
    /// Clears `processing_options`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_processing_options(mut self) -> Self {
        self.processing_options = Patch::Null;
        self
    }
    /// Whether browser uploads see the moderation decision for their own upload. Defaults to
    /// `false`.
    pub fn reveal_decision(mut self, value: bool) -> Self {
        self.reveal_decision = Some(value);
        self
    }
    /// Whether uploads through the uploader may set `overwrite`, uploading a new version of the
    /// asset that holds their `external_id`. Defaults to `false`.
    pub fn allow_overwrite(mut self, value: bool) -> Self {
        self.allow_overwrite = Some(value);
        self
    }
    /// The most uploads the uploader accepts from each client (IP address) per UTC day. Required
    /// when `access` is `anyone`.
    pub fn daily_upload_limit(mut self, value: u64) -> Self {
        self.daily_upload_limit = Patch::Value(value);
        self
    }
    /// Clears `daily_upload_limit`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_daily_upload_limit(mut self) -> Self {
        self.daily_upload_limit = Patch::Null;
        self
    }
}
impl UploaderDefinition {
    /// An uploader `key` named `name`, with every other field at its default.
    pub fn new(key: impl Into<String>, name: impl Into<String>) -> Self {
        Self {
            key: key.into(),
            name: name.into(),
            ..Self::blank()
        }
    }
}

/// Options for [`UploadersClient::ensure`](crate::UploadersClient::ensure).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct EnsureUploaders {
    /// The uploaders, returned in the same order.
    pub uploaders: Vec<UploaderDefinition>,
}
impl EnsureUploaders {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            uploaders: Default::default(),
        }
    }
}
impl EnsureUploaders {
    /// Options with `uploaders`; set the rest with the methods below.
    pub fn new(uploaders: impl Into<Vec<UploaderDefinition>>) -> Self {
        Self {
            uploaders: uploaders.into(),
        }
    }
}

/// The stored uploaders from [`UploadersClient::ensure`](crate::UploadersClient::ensure).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct EnsureUploadersResponse {
    /// The stored uploaders, in the order they were sent.
    #[serde(default)]
    pub uploaders: Vec<Uploader>,
    /// Fields this SDK version does not know.
    #[serde(
        flatten,
        deserialize_with = "extra_fields::<EnsureUploadersResponse, _>"
    )]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl EnsureUploadersResponse {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for EnsureUploadersResponse {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// Identifies an uploader.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UploaderId {
    /// The uploader ID.
    pub uploader_id: String,
}
impl UploaderId {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            uploader_id: Default::default(),
        }
    }
}
impl UploaderId {}
impl From<&str> for UploaderId {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for UploaderId {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for UploaderId {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}
impl UploaderId {
    /// Identifies uploader `uploader_id`.
    pub fn new(uploader_id: impl Into<String>) -> Self {
        Self {
            uploader_id: uploader_id.into(),
        }
    }
}

/// Options for [`UploadersClient::create`](crate::UploadersClient::create).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CreateUploader {
    /// The key, unique in the project: lowercase letters, digits and inner hyphens, at most 64
    /// characters.
    pub key: String,
    /// The display name.
    pub name: String,
    /// Who can upload from a browser or app. Defaults to `token`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access: Option<UploaderAccess>,
    /// Whether the uploader accepts uploads. Defaults to `true`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
    /// File types the uploader accepts, in any mix of asset types, MIME types and extensions,
    /// such as `image`, `image/png` or `.pdf`. Empty or left out accepts any
    /// supported type.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub allowed_content_types: Patch<Vec<String>>,
    /// The largest upload the uploader accepts, in bytes. Left out uses the standard upload limits.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub max_size_in_bytes: Patch<u64>,
    /// Settings by file type, used instead of the uploader's own for uploads of that type. Left
    /// out uses the uploader's settings for every type.
    /// Each key is an asset type, a MIME type or an extension, such as `video` and `.pdf`, and the
    /// closest one to the file applies.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub by_type: Patch<HashMap<String, UploaderTypeSettings>>,
    /// The folder uploads go into. Left out uses the project's default folder, or the project's
    /// root without one.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub folder_id: Patch<String>,
    /// The moderation policy for uploads through the uploader, one of the organisation's policies.
    /// Left out uses the project's policy.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub policy_id: Patch<String>,
    /// The visibility of uploaded assets. Defaults to `private`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visibility: Option<Visibility>,
    /// Processing options for every upload through the uploader.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub processing_options: Patch<ProcessingOptions>,
    /// Whether browser uploads see the moderation decision for their own upload. Defaults to
    /// `false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reveal_decision: Option<bool>,
    /// Whether uploads through the uploader may set `overwrite`, uploading a new version of the
    /// asset that holds their `external_id`. Defaults to `false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allow_overwrite: Option<bool>,
    /// The most uploads the uploader accepts from each client (IP address) per UTC day. Required
    /// when `access` is `anyone`.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub daily_upload_limit: Patch<u64>,
}
impl CreateUploader {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            key: Default::default(),
            name: Default::default(),
            access: Default::default(),
            enabled: Default::default(),
            allowed_content_types: Default::default(),
            max_size_in_bytes: Default::default(),
            by_type: Default::default(),
            folder_id: Default::default(),
            policy_id: Default::default(),
            visibility: Default::default(),
            processing_options: Default::default(),
            reveal_decision: Default::default(),
            allow_overwrite: Default::default(),
            daily_upload_limit: Default::default(),
        }
    }
    /// Creates an uploader with key `key` and display name `name`; set the rest with the methods
    /// below.
    pub fn new(key: impl Into<String>, name: impl Into<String>) -> Self {
        Self {
            key: key.into(),
            name: name.into(),
            ..Self::blank()
        }
    }
    /// Who can upload from a browser or app. Defaults to `token`.
    pub fn access(mut self, value: impl Into<UploaderAccess>) -> Self {
        self.access = Some(value.into());
        self
    }
    /// Whether the uploader accepts uploads. Defaults to `true`.
    pub fn enabled(mut self, value: bool) -> Self {
        self.enabled = Some(value);
        self
    }
    /// File types the uploader accepts, in any mix of asset types, MIME types and extensions,
    /// such as `image`, `image/png` or `.pdf`.
    pub fn allowed_content_types<I, S>(mut self, value: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.allowed_content_types = Patch::Value(value.into_iter().map(Into::into).collect());
        self
    }
    /// Clears `allowed_content_types`, accepting any supported type.
    pub fn clear_allowed_content_types(mut self) -> Self {
        self.allowed_content_types = Patch::Null;
        self
    }
    /// The largest upload the uploader accepts, in bytes.
    pub fn max_size_in_bytes(mut self, value: u64) -> Self {
        self.max_size_in_bytes = Patch::Value(value);
        self
    }
    /// Clears `max_size_in_bytes`, using the standard upload limits.
    pub fn clear_max_size_in_bytes(mut self) -> Self {
        self.max_size_in_bytes = Patch::Null;
        self
    }
    /// Settings by file type, used instead of the uploader's own for uploads of that type.
    /// Each key is an asset type, a MIME type or an extension, such as `video` and `.pdf`, and the
    /// closest one to the file applies.
    pub fn by_type<I, S>(mut self, value: I) -> Self
    where
        I: IntoIterator<Item = (S, UploaderTypeSettings)>,
        S: Into<String>,
    {
        let settings = value.into_iter().map(|(key, value)| (key.into(), value));
        self.by_type = Patch::Value(settings.collect());
        self
    }
    /// Clears `by_type`, using the uploader's settings for every type.
    pub fn clear_by_type(mut self) -> Self {
        self.by_type = Patch::Null;
        self
    }
    /// The folder uploads go into.
    pub fn folder_id(mut self, value: impl Into<String>) -> Self {
        self.folder_id = Patch::Value(value.into());
        self
    }
    /// Clears `folder_id`, using the project's default folder (or root).
    pub fn clear_folder_id(mut self) -> Self {
        self.folder_id = Patch::Null;
        self
    }
    /// The moderation policy for uploads through the uploader.
    pub fn policy_id(mut self, value: impl Into<String>) -> Self {
        self.policy_id = Patch::Value(value.into());
        self
    }
    /// Clears `policy_id`, using the project's policy.
    pub fn clear_policy_id(mut self) -> Self {
        self.policy_id = Patch::Null;
        self
    }
    /// The visibility of uploaded assets. Defaults to `private`.
    pub fn visibility(mut self, value: impl Into<Visibility>) -> Self {
        self.visibility = Some(value.into());
        self
    }
    /// Processing options for every upload through the uploader.
    pub fn processing_options(mut self, value: impl Into<ProcessingOptions>) -> Self {
        self.processing_options = Patch::Value(value.into());
        self
    }
    /// Clears `processing_options`.
    pub fn clear_processing_options(mut self) -> Self {
        self.processing_options = Patch::Null;
        self
    }
    /// Whether browser uploads see the moderation decision for their own upload. Defaults to
    /// `false`.
    pub fn reveal_decision(mut self, value: bool) -> Self {
        self.reveal_decision = Some(value);
        self
    }
    /// Whether uploads through the uploader may set `overwrite`. Defaults to `false`.
    pub fn allow_overwrite(mut self, value: bool) -> Self {
        self.allow_overwrite = Some(value);
        self
    }
    /// The most uploads the uploader accepts from each client (IP address) per UTC day. Required
    /// when `access` is `anyone`.
    pub fn daily_upload_limit(mut self, value: u64) -> Self {
        self.daily_upload_limit = Patch::Value(value);
        self
    }
    /// Clears `daily_upload_limit`.
    pub fn clear_daily_upload_limit(mut self) -> Self {
        self.daily_upload_limit = Patch::Null;
        self
    }
}

/// Options for [`UploadersClient::update`](crate::UploadersClient::update).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpdateUploader {
    /// The uploader ID.
    #[serde(skip_serializing)]
    pub uploader_id: String,
    /// The `revision` you last read, which refuses an uploader changed since with
    /// `uploader/revision-conflict`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<u64>,
    /// The display name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Who can upload from a browser or app.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access: Option<UploaderAccess>,
    /// Whether the uploader accepts uploads.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
    /// File types the uploader accepts, in any mix of asset types, MIME types and extensions,
    /// such as `image`, `image/png` or `.pdf`; [`Patch::Null`] accepts any
    /// supported type.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub allowed_content_types: Patch<Vec<String>>,
    /// The largest upload the uploader accepts, in bytes; [`Patch::Null`] uses the standard
    /// upload limits.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub max_size_in_bytes: Patch<u64>,
    /// Settings by file type, used instead of the uploader's own for uploads of that type. A
    /// value replaces the settings for every type; [`Patch::Null`] clears them.
    /// Each key is an asset type, a MIME type or an extension, such as `video` and `.pdf`, and the
    /// closest one to the file applies.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub by_type: Patch<HashMap<String, UploaderTypeSettings>>,
    /// The folder uploads go into; [`Patch::Null`] uses the project's default folder (or root).
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub folder_id: Patch<String>,
    /// The moderation policy for uploads through the uploader; [`Patch::Null`] uses the project's
    /// policy.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub policy_id: Patch<String>,
    /// The visibility of uploaded assets.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visibility: Option<Visibility>,
    /// Processing options for every upload through the uploader; [`Patch::Null`] clears them.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub processing_options: Patch<ProcessingOptionsPatch>,
    /// Whether browser uploads see the moderation decision for their own upload.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reveal_decision: Option<bool>,
    /// Whether uploads through the uploader may set `overwrite`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allow_overwrite: Option<bool>,
    /// The most uploads the uploader accepts from each client (IP address) per UTC day;
    /// [`Patch::Null`] clears it.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub daily_upload_limit: Patch<u64>,
}
impl UpdateUploader {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            uploader_id: Default::default(),
            revision: Default::default(),
            name: Default::default(),
            access: Default::default(),
            enabled: Default::default(),
            allowed_content_types: Default::default(),
            max_size_in_bytes: Default::default(),
            by_type: Default::default(),
            folder_id: Default::default(),
            policy_id: Default::default(),
            visibility: Default::default(),
            processing_options: Default::default(),
            reveal_decision: Default::default(),
            allow_overwrite: Default::default(),
            daily_upload_limit: Default::default(),
        }
    }
    /// Options for updating uploader `uploader_id`; set the changes with the methods below.
    pub fn new(uploader_id: impl Into<String>) -> Self {
        Self {
            uploader_id: uploader_id.into(),
            ..Self::blank()
        }
    }
    /// The `revision` you last read.
    pub fn revision(mut self, value: u64) -> Self {
        self.revision = Some(value);
        self
    }
    /// The display name.
    pub fn name(mut self, value: impl Into<String>) -> Self {
        self.name = Some(value.into());
        self
    }
    /// Who can upload from a browser or app.
    pub fn access(mut self, value: impl Into<UploaderAccess>) -> Self {
        self.access = Some(value.into());
        self
    }
    /// Whether the uploader accepts uploads.
    pub fn enabled(mut self, value: bool) -> Self {
        self.enabled = Some(value);
        self
    }
    /// File types the uploader accepts, in any mix of asset types, MIME types and extensions,
    /// such as `image`, `image/png` or `.pdf`.
    pub fn allowed_content_types<I, S>(mut self, value: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.allowed_content_types = Patch::Value(value.into_iter().map(Into::into).collect());
        self
    }
    /// Clears `allowed_content_types`, accepting any supported type.
    pub fn clear_allowed_content_types(mut self) -> Self {
        self.allowed_content_types = Patch::Null;
        self
    }
    /// The largest upload the uploader accepts, in bytes.
    pub fn max_size_in_bytes(mut self, value: u64) -> Self {
        self.max_size_in_bytes = Patch::Value(value);
        self
    }
    /// Clears `max_size_in_bytes`, using the standard upload limits.
    pub fn clear_max_size_in_bytes(mut self) -> Self {
        self.max_size_in_bytes = Patch::Null;
        self
    }
    /// Settings by file type, used instead of the uploader's own for uploads of that type. Replaces
    /// the settings for every type.
    /// Each key is an asset type, a MIME type or an extension, such as `video` and `.pdf`, and the
    /// closest one to the file applies.
    pub fn by_type<I, S>(mut self, value: I) -> Self
    where
        I: IntoIterator<Item = (S, UploaderTypeSettings)>,
        S: Into<String>,
    {
        let settings = value.into_iter().map(|(key, value)| (key.into(), value));
        self.by_type = Patch::Value(settings.collect());
        self
    }
    /// Clears `by_type`, using the uploader's settings for every type.
    pub fn clear_by_type(mut self) -> Self {
        self.by_type = Patch::Null;
        self
    }
    /// The folder uploads go into.
    pub fn folder_id(mut self, value: impl Into<String>) -> Self {
        self.folder_id = Patch::Value(value.into());
        self
    }
    /// Clears `folder_id`, using the project's default folder (or root).
    pub fn clear_folder_id(mut self) -> Self {
        self.folder_id = Patch::Null;
        self
    }
    /// The moderation policy for uploads through the uploader.
    pub fn policy_id(mut self, value: impl Into<String>) -> Self {
        self.policy_id = Patch::Value(value.into());
        self
    }
    /// Clears `policy_id`, using the project's policy.
    pub fn clear_policy_id(mut self) -> Self {
        self.policy_id = Patch::Null;
        self
    }
    /// The visibility of uploaded assets.
    pub fn visibility(mut self, value: impl Into<Visibility>) -> Self {
        self.visibility = Some(value.into());
        self
    }
    /// Processing options for every upload through the uploader.
    pub fn processing_options(mut self, value: impl Into<ProcessingOptionsPatch>) -> Self {
        self.processing_options = Patch::Value(value.into());
        self
    }
    /// Clears `processing_options`.
    pub fn clear_processing_options(mut self) -> Self {
        self.processing_options = Patch::Null;
        self
    }
    /// Whether browser uploads see the moderation decision for their own upload.
    pub fn reveal_decision(mut self, value: bool) -> Self {
        self.reveal_decision = Some(value);
        self
    }
    /// Whether uploads through the uploader may set `overwrite`.
    pub fn allow_overwrite(mut self, value: bool) -> Self {
        self.allow_overwrite = Some(value);
        self
    }
    /// The most uploads the uploader accepts from each client (IP address) per UTC day.
    pub fn daily_upload_limit(mut self, value: u64) -> Self {
        self.daily_upload_limit = Patch::Value(value);
        self
    }
    /// Clears `daily_upload_limit`.
    pub fn clear_daily_upload_limit(mut self) -> Self {
        self.daily_upload_limit = Patch::Null;
        self
    }
}

string_enum! {
    /// How a [`RemoteUrlRule`] treats its domains.
    RemoteUrlRuleMode {
        /// Accept only these domains.
        Allow = "allow",
        /// Accept every public domain except these.
        Deny = "deny",
    }
}

/// Restricts the domains a project accepts when content is submitted by URL, including websites.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct RemoteUrlRule {
    /// How the rule treats its domains.
    pub mode: RemoteUrlRuleMode,
    /// The domains, such as `example.com`.
    #[serde(default)]
    pub domains: Vec<String>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<RemoteUrlRule, _>")]
    pub extra: HashMap<String, Value>,
}
impl RemoteUrlRule {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            mode: Default::default(),
            domains: Default::default(),
            extra: Default::default(),
        }
    }
}
impl RemoteUrlRule {
    /// The domains, such as `example.com`.
    pub fn domains(mut self, value: impl Into<Vec<String>>) -> Self {
        self.domains = value.into();
        self
    }
}
impl RemoteUrlRule {
    /// A rule treating `domains` as `mode` says.
    pub fn new(mode: RemoteUrlRuleMode, domains: Vec<String>) -> Self {
        Self {
            mode,
            domains,
            extra: HashMap::new(),
        }
    }
}

/// Which automated decisions are sampled into the human review queue. The default samples none.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HumanReviewSettings {
    /// The percentage of allowed decisions to sample.
    pub allowed_sample_percent: f64,
    /// The percentage of restricted decisions to sample.
    pub restricted_sample_percent: f64,
    /// Queues decisions whose policy score lies less than this many percentage points from the
    /// policy threshold; 0 turns it off.
    pub uncertainty_margin_percent: f64,
    /// Queues decisions whose report has evidence moderation couldn't assess.
    pub review_missing_evidence: bool,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<HumanReviewSettings, _>")]
    pub extra: HashMap<String, Value>,
}

/// Changes to which automated decisions are sampled into the human review queue. Fields left
/// `None` keep their current values.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct HumanReviewDefinition {
    /// The percentage of allowed decisions to sample.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allowed_sample_percent: Option<f64>,
    /// The percentage of restricted decisions to sample.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub restricted_sample_percent: Option<f64>,
    /// Queues decisions whose policy score lies less than this many percentage points from the
    /// policy threshold; 0 turns it off.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uncertainty_margin_percent: Option<f64>,
    /// Queues decisions whose report has evidence moderation couldn't assess.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review_missing_evidence: Option<bool>,
}
impl HumanReviewDefinition {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The percentage of allowed decisions to sample.
    pub fn allowed_sample_percent(mut self, value: f64) -> Self {
        self.allowed_sample_percent = Some(value);
        self
    }
    /// The percentage of restricted decisions to sample.
    pub fn restricted_sample_percent(mut self, value: f64) -> Self {
        self.restricted_sample_percent = Some(value);
        self
    }
    /// Queues decisions whose policy score lies less than this many percentage points from the
    /// policy threshold; 0 turns it off.
    pub fn uncertainty_margin_percent(mut self, value: f64) -> Self {
        self.uncertainty_margin_percent = Some(value);
        self
    }
    /// Queues decisions whose report has evidence moderation couldn't assess.
    pub fn review_missing_evidence(mut self, value: bool) -> Self {
        self.review_missing_evidence = Some(value);
        self
    }
}
impl From<HumanReviewSettings> for HumanReviewDefinition {
    /// Every current setting, e.g. to send a project's settings back with changes.
    fn from(settings: HumanReviewSettings) -> Self {
        Self {
            allowed_sample_percent: Some(settings.allowed_sample_percent),
            restricted_sample_percent: Some(settings.restricted_sample_percent),
            uncertainty_margin_percent: Some(settings.uncertainty_margin_percent),
            review_missing_evidence: Some(settings.review_missing_evidence),
        }
    }
}

string_enum! {
    /// The status an [`AuthorRules`] rule gives.
    AuthorRuleStatus {
        /// Hold the author's new uploads for human review.
        Watched = "watched",
        /// Suspend the author for the rule's `duration_days`.
        Suspended = "suspended",
    }
}

/// Preview. Gives authors a status automatically when they collect `strikes` strikes within
/// `window_days` days: they become `status` for `duration_days` days. Defaults to off, with 3
/// strikes in 30 days watching an author for 7 days.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AuthorRules {
    /// Whether the rule gives statuses automatically.
    pub enabled: bool,
    /// How many strikes within the window give the status, 1 to 100.
    pub strikes: u32,
    /// How many days back strikes count, 1 to 365.
    pub window_days: u32,
    /// The status the rule gives.
    pub status: AuthorRuleStatus,
    /// How many days the status lasts, 1 to 365.
    pub duration_days: u32,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AuthorRules, _>")]
    pub extra: HashMap<String, Value>,
}

string_enum! {
    /// What a bot or spam signal does to the author.
    AuthorSignalEffect {
        /// Give the author a strike, which the author rule counts.
        Strike = "strike",
        /// Watch the author for the signal's `duration_days`.
        Watch = "watch",
    }
}

/// The velocity signal: an author, or the visitor address their comments come from, posting
/// `uploads` uploads within `window_minutes` minutes.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct VelocitySignalRule {
    /// Whether the velocity signal is on.
    pub enabled: bool,
    /// How many uploads within the window give the signal, 5 to 1000.
    pub uploads: u32,
    /// How many minutes back uploads count, 1 to 1440.
    pub window_minutes: u32,
    /// What the signal does: give the author a strike, or watch them.
    pub effect: AuthorSignalEffect,
    /// How many days a watch lasts, 1 to 365.
    pub duration_days: u32,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<VelocitySignalRule, _>")]
    pub extra: HashMap<String, Value>,
}

/// The repetition signal: `copies` copies of the same or near-identical text or image within
/// `window_hours` hours.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct RepetitionSignalRule {
    /// Whether the repetition signal is on.
    pub enabled: bool,
    /// How many copies of the same text or image within the window give the signal, 2 to 100.
    pub copies: u32,
    /// How many hours back copies count, 1 to 168.
    pub window_hours: u32,
    /// Whether copies from other authors count too; `false` counts only the author's own repeats.
    pub across_authors: bool,
    /// What the signal does: give the author a strike, or watch them.
    pub effect: AuthorSignalEffect,
    /// How many days a watch lasts, 1 to 365.
    pub duration_days: u32,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<RepetitionSignalRule, _>")]
    pub extra: HashMap<String, Value>,
}

/// Preview. Bot and spam signals: what CalmLens does when an author posts faster than a person
/// plausibly could (`velocity`) or repeats the same content (`repetition`). A signal never changes
/// an upload's decision. Defaults to repetition on (5 copies in 24 hours watches the author for 7
/// days) and velocity off.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AuthorSignalRules {
    /// Posting faster than a person plausibly could.
    pub velocity: VelocitySignalRule,
    /// The same or near-identical text or image posted again and again.
    pub repetition: RepetitionSignalRule,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<AuthorSignalRules, _>")]
    pub extra: HashMap<String, Value>,
}

/// A project's settings, with every default filled in.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ProjectSettings {
    /// Whether new uploads retain their content.
    pub retain_content: bool,
    /// Whether the CDN refuses to serve assets whose moderation is still pending.
    pub block_unmoderated_assets: bool,
    /// How many days a deleted asset stays in the trash before it is deleted for good; 0 deletes
    /// assets at once.
    pub trash_retention_days: u32,
    /// Whether uploaded images keep their embedded metadata (EXIF, XMP and IPTC).
    pub store_sensitive_metadata: bool,
    /// Whether every audio and video upload that keeps its content gets an adaptive
    /// stream (HLS and MPEG-DASH).
    pub streaming_enabled: bool,
    /// Maximum resolution rung (`1080p`, `1440p`, or `2160p`) for new adaptive video
    /// streams.
    pub streaming_max_resolution: StreamMaxResolution,
    /// Preview. Whether every upload that keeps its content is tagged and described once it is
    /// allowed, limited or age-restricted, unless the upload's `processing_options` say otherwise.
    pub auto_tagging_enabled: bool,
    /// Whether audio speech and video frames and transcripts are indexed for AI search.
    pub ai_media_search_enabled: bool,
    /// The domains accepted when content is submitted by URL; `None` accepts every public domain.
    #[serde(default)]
    pub remote_url_rule: Option<RemoteUrlRule>,
    /// Which automated decisions are sampled into the human review queue.
    pub human_review: HumanReviewSettings,
    /// Preview. Gives authors a status automatically when they collect enough strikes.
    pub author_rules: AuthorRules,
    /// Preview. Bot and spam signals: what CalmLens does when an author posts like a bot.
    pub author_signals: AuthorSignalRules,
    /// Origins the project's pages load from, such as `https://example.com`. Requests from
    /// visitors are accepted only from these.
    #[serde(default)]
    pub origins: Vec<String>,
    /// The folder new uploads from the project's visitors go into, through its uploaders and
    /// discussions, unless an uploader names its own folder; `None` puts them in the project's
    /// root.
    #[serde(default)]
    pub default_folder_id: Option<String>,
    /// How the project checks visitors are people before they create a discussion post or start an
    /// upload through one of its uploaders. Server uploads with an API key are never checked.
    pub human_check: SiteHumanCheck,
    /// Whether the project's native mobile and desktop apps may call CalmLens: requests that send
    /// no `Origin` header are accepted.
    pub native_apps: bool,
    /// Permit uploads from any browser origin.
    pub allow_uploads_from_any_origin: bool,
    /// The project's CalmLens Discussions settings.
    pub discussions: DiscussionSettings,
    /// How the project's discussions and uploaders look.
    pub theme: SiteTheme,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<ProjectSettings, _>")]
    pub extra: HashMap<String, Value>,
}

/// A project's settings and the revision to send back with a change.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ProjectSettingsResource {
    /// The project.
    pub project_id: String,
    /// Counts changes to the project's settings and metadata fields, which share it.
    pub revision: u64,
    /// The uploader authors' profile pictures go through; `None` until the project has one.
    #[serde(default)]
    pub avatar_uploader_id: Option<String>,
    /// The uploader readers' post attachments go through, created when
    /// `discussions.attachments` is first turned on; `None` until then.
    #[serde(default)]
    pub attachment_uploader_id: Option<String>,
    /// The settings.
    pub settings: ProjectSettings,
    /// Fields this SDK version does not know.
    #[serde(
        flatten,
        deserialize_with = "extra_fields::<ProjectSettingsResource, _>"
    )]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl ProjectSettingsResource {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for ProjectSettingsResource {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// A project's complete settings, for
/// [`ProjectsClient::replace_settings`](crate::ProjectsClient::replace_settings). They replace the
/// stored settings, so a setting left out (`None` or [`Patch::Missing`]) returns to its default.
/// To change one setting, convert the [`ProjectSettings`] you read with `From` and change it.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ProjectSettingsDefinition {
    /// Retention default for new uploads.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retain_content: Option<bool>,
    /// Whether the CDN refuses to serve assets whose moderation is still pending. Defaults to
    /// `true`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub block_unmoderated_assets: Option<bool>,
    /// How many days, 0 to 365, a deleted asset stays in the trash before it is deleted for good;
    /// 0 deletes assets at once. Defaults to 30.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trash_retention_days: Option<u32>,
    /// Whether uploaded images keep their embedded metadata (EXIF, XMP and IPTC). Defaults to
    /// `false`. An upload's `processing_options.store_sensitive_metadata` overrides it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub store_sensitive_metadata: Option<bool>,
    /// Prepare an adaptive stream (HLS and MPEG-DASH) of every audio and video upload that
    /// keeps its content. Billed per started minute of media. Defaults to `false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub streaming_enabled: Option<bool>,
    /// Maximum resolution rung (`1080p`, `1440p`, or `2160p`) for new adaptive video
    /// streams. Defaults to `2160p`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub streaming_max_resolution: Option<StreamMaxResolution>,
    /// Preview. Tag and describe every upload that keeps its content once it is allowed, limited
    /// or age-restricted, unless the upload's `processing_options` say otherwise. Defaults to
    /// `false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_tagging_enabled: Option<bool>,
    /// Index audio speech and video frames and transcripts for AI search. Billed per indexed media
    /// unit. Defaults to `false`; images are always searchable.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ai_media_search_enabled: Option<bool>,
    /// The domains accepted when content is submitted by URL. Left out or null accepts every
    /// public domain.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub remote_url_rule: Patch<RemoteUrlRule>,
    /// Which automated decisions are sampled into the human review queue. Defaults to none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub human_review: Option<HumanReviewDefinition>,
    /// Preview. Gives authors a status automatically when they collect enough strikes within a
    /// window. Defaults to off, with 3 strikes in 30 days watching an author for 7 days.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author_rules: Option<AuthorRules>,
    /// Preview. Bot and spam signals. Defaults to repetition on (5 copies in 24 hours watches the
    /// author for 7 days) and velocity off.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author_signals: Option<AuthorSignalRules>,
    /// Origins the project's pages load from, such as `https://example.com`. Defaults to none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origins: Option<Vec<String>>,
    /// The folder new uploads from the project's visitors go into; `Patch::Null` puts them in the
    /// project's root.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub default_folder_id: Patch<String>,
    /// How the project checks visitors are people before they post or start an upload. Defaults to
    /// `off`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub human_check: Option<SiteHumanCheck>,
    /// Whether the project's native mobile and desktop apps may call CalmLens without an `Origin`
    /// header. Defaults to `false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native_apps: Option<bool>,
    /// Permit uploads from any browser origin.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allow_uploads_from_any_origin: Option<bool>,
    /// The project's CalmLens Discussions settings. Defaults to disabled.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub discussions: Option<DiscussionSettings>,
    /// How the project's discussions and uploaders look.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub theme: Option<SiteTheme>,
    /// Settings this SDK version does not know, kept when settings you read are sent back.
    #[serde(flatten)]
    pub extra: HashMap<String, Value>,
}
impl ProjectSettingsDefinition {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Retention default for new uploads.
    pub fn retain_content(mut self, value: bool) -> Self {
        self.retain_content = Some(value);
        self
    }
    /// Whether the CDN refuses to serve assets whose moderation is still pending. Defaults to
    /// `true`.
    pub fn block_unmoderated_assets(mut self, value: bool) -> Self {
        self.block_unmoderated_assets = Some(value);
        self
    }
    /// How many days, 0 to 365, a deleted asset stays in the trash before it is deleted for good;
    /// 0 deletes assets at once. Defaults to 30.
    pub fn trash_retention_days(mut self, value: u32) -> Self {
        self.trash_retention_days = Some(value);
        self
    }
    /// Whether uploaded images keep their embedded metadata (EXIF, XMP and IPTC). Defaults to
    /// `false`. An upload's `processing_options.store_sensitive_metadata` overrides it.
    pub fn store_sensitive_metadata(mut self, value: bool) -> Self {
        self.store_sensitive_metadata = Some(value);
        self
    }
    /// Prepare an adaptive stream (HLS and MPEG-DASH) of every audio and video upload that
    /// keeps its content. Billed per started minute of media. Defaults to `false`.
    pub fn streaming_enabled(mut self, value: bool) -> Self {
        self.streaming_enabled = Some(value);
        self
    }
    /// Maximum resolution rung (`1080p`, `1440p`, or `2160p`) for new adaptive video
    /// streams. Defaults to `2160p`.
    pub fn streaming_max_resolution(mut self, value: impl Into<StreamMaxResolution>) -> Self {
        self.streaming_max_resolution = Some(value.into());
        self
    }
    /// Preview. Tag and describe every upload that keeps its content once it is allowed, limited
    /// or age-restricted, unless the upload's `processing_options` say otherwise. Defaults to
    /// `false`.
    pub fn auto_tagging_enabled(mut self, value: bool) -> Self {
        self.auto_tagging_enabled = Some(value);
        self
    }
    /// Index audio speech and video frames and transcripts for AI search. Billed per indexed media
    /// unit. Defaults to `false`; images are always searchable.
    pub fn ai_media_search_enabled(mut self, value: bool) -> Self {
        self.ai_media_search_enabled = Some(value);
        self
    }
    /// The domains accepted when content is submitted by URL. Left out or null accepts every
    /// public domain.
    pub fn remote_url_rule(mut self, value: impl Into<RemoteUrlRule>) -> Self {
        self.remote_url_rule = Patch::Value(value.into());
        self
    }
    /// Clears `remote_url_rule`: sends `null`, where leaving it out keeps the current value.
    pub fn clear_remote_url_rule(mut self) -> Self {
        self.remote_url_rule = Patch::Null;
        self
    }
    /// Which automated decisions are sampled into the human review queue. Defaults to none.
    pub fn human_review(mut self, value: impl Into<HumanReviewDefinition>) -> Self {
        self.human_review = Some(value.into());
        self
    }
    /// Preview. Gives authors a status automatically when they collect enough strikes within a
    /// window. Defaults to off, with 3 strikes in 30 days watching an author for 7 days.
    pub fn author_rules(mut self, value: AuthorRules) -> Self {
        self.author_rules = Some(value);
        self
    }
    /// Preview. Bot and spam signals. Defaults to repetition on (5 copies in 24 hours watches the
    /// author for 7 days) and velocity off.
    pub fn author_signals(mut self, value: AuthorSignalRules) -> Self {
        self.author_signals = Some(value);
        self
    }
    /// Origins the project's pages load from, such as `https://example.com`.
    pub fn origins<I, S>(mut self, value: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.origins = Some(value.into_iter().map(Into::into).collect());
        self
    }
    /// The folder new uploads from the project's visitors go into.
    pub fn default_folder_id(mut self, value: impl Into<String>) -> Self {
        self.default_folder_id = Patch::Value(value.into());
        self
    }
    /// Clears `default_folder_id`, putting visitor uploads in the project's root (sends `null`).
    pub fn clear_default_folder_id(mut self) -> Self {
        self.default_folder_id = Patch::Null;
        self
    }
    /// How the project checks visitors are people before they post or start an upload.
    pub fn human_check(mut self, value: impl Into<SiteHumanCheck>) -> Self {
        self.human_check = Some(value.into());
        self
    }
    /// Whether the project's native mobile and desktop apps may call CalmLens without an `Origin`
    /// header.
    pub fn native_apps(mut self, value: bool) -> Self {
        self.native_apps = Some(value);
        self
    }
    /// Set or clear unrestricted browser upload access.
    pub fn allow_uploads_from_any_origin(mut self, value: bool) -> Self {
        self.allow_uploads_from_any_origin = Some(value);
        self
    }
    /// The project's CalmLens Discussions settings.
    pub fn discussions(mut self, value: DiscussionSettings) -> Self {
        self.discussions = Some(value);
        self
    }
    /// How the project's discussions and uploaders look.
    pub fn theme(mut self, value: SiteTheme) -> Self {
        self.theme = Some(value);
        self
    }
}
impl From<ProjectSettings> for ProjectSettingsDefinition {
    fn from(settings: ProjectSettings) -> Self {
        Self {
            retain_content: Some(settings.retain_content),
            block_unmoderated_assets: Some(settings.block_unmoderated_assets),
            trash_retention_days: Some(settings.trash_retention_days),
            store_sensitive_metadata: Some(settings.store_sensitive_metadata),
            streaming_enabled: Some(settings.streaming_enabled),
            streaming_max_resolution: Some(settings.streaming_max_resolution),
            auto_tagging_enabled: Some(settings.auto_tagging_enabled),
            ai_media_search_enabled: Some(settings.ai_media_search_enabled),
            remote_url_rule: settings.remote_url_rule.map_or(Patch::Null, Patch::Value),
            human_review: Some(settings.human_review.into()),
            author_rules: Some(settings.author_rules),
            author_signals: Some(settings.author_signals),
            origins: Some(settings.origins),
            default_folder_id: settings.default_folder_id.map_or(Patch::Null, Patch::Value),
            human_check: Some(settings.human_check),
            native_apps: Some(settings.native_apps),
            allow_uploads_from_any_origin: Some(settings.allow_uploads_from_any_origin),
            discussions: Some(settings.discussions),
            theme: Some(settings.theme),
            extra: settings.extra,
        }
    }
}

/// Changes to a project's settings for
/// [`ProjectsClient::update_settings`](crate::ProjectsClient::update_settings), as a JSON Merge Patch
/// (RFC 7396): [`Patch::Missing`] members are unchanged, [`Patch::Null`] returns a setting to its
/// default, objects merge member by member and lists are replaced whole.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ProjectSettingsPatch {
    /// Retention default for new uploads.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub retain_content: Patch<bool>,
    /// Whether the CDN refuses to serve assets whose moderation is still pending.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub block_unmoderated_assets: Patch<bool>,
    /// How many days, 0 to 365, a deleted asset stays in the trash before it is deleted for good.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub trash_retention_days: Patch<u32>,
    /// Whether uploaded images keep their embedded metadata (EXIF, XMP and IPTC).
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub store_sensitive_metadata: Patch<bool>,
    /// Prepare an adaptive stream (HLS and MPEG-DASH) of every audio and video upload that
    /// keeps its content. Billed per started minute of media.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub streaming_enabled: Patch<bool>,
    /// Maximum resolution rung (`1080p`, `1440p`, or `2160p`) for new adaptive video
    /// streams; [`Patch::Null`] returns it to `2160p`.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub streaming_max_resolution: Patch<StreamMaxResolution>,
    /// Preview. Tag and describe every upload that keeps its content once it is allowed, limited
    /// or age-restricted.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub auto_tagging_enabled: Patch<bool>,
    /// Index audio speech and video frames and transcripts for AI search. Billed per indexed media
    /// unit.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub ai_media_search_enabled: Patch<bool>,
    /// The domains accepted when content is submitted by URL; [`Patch::Null`] accepts every
    /// public domain.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub remote_url_rule: Patch<RemoteUrlRulePatch>,
    /// Which automated decisions are sampled into the human review queue.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub human_review: Patch<HumanReviewPatch>,
    /// Preview. Gives authors a status automatically when they collect enough strikes;
    /// [`Patch::Null`] returns it to its default.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub author_rules: Patch<AuthorRulesPatch>,
    /// Preview. Bot and spam signals; [`Patch::Null`] returns them to their defaults.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub author_signals: Patch<AuthorSignalRulesPatch>,
    /// Origins the project's pages load from; [`Patch::Null`] clears them.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub origins: Patch<Vec<String>>,
    /// The folder new uploads from the project's visitors go into; [`Patch::Null`] puts them in
    /// the project's root.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub default_folder_id: Patch<String>,
    /// How the project checks visitors are people before they post or start an upload;
    /// [`Patch::Null`] returns it to its default.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub human_check: Patch<SiteHumanCheck>,
    /// Whether the project's native mobile and desktop apps may call CalmLens without an `Origin`
    /// header; [`Patch::Null`] returns it to its default.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub native_apps: Patch<bool>,
    /// Permit uploads from any browser origin.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub allow_uploads_from_any_origin: Patch<bool>,
    /// Changes to the project's CalmLens Discussions settings; [`Patch::Null`] returns them to
    /// their defaults.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub discussions: Patch<DiscussionSettingsPatch>,
    /// Changes to how the project's discussions and uploaders look; [`Patch::Null`] returns them
    /// to their defaults.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub theme: Patch<SiteThemePatch>,
}
impl ProjectSettingsPatch {
    /// A patch that changes nothing yet; set its members with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Retention default for new uploads.
    pub fn retain_content(mut self, value: bool) -> Self {
        self.retain_content = Patch::Value(value);
        self
    }
    /// Whether the CDN refuses to serve assets whose moderation is still pending.
    pub fn block_unmoderated_assets(mut self, value: bool) -> Self {
        self.block_unmoderated_assets = Patch::Value(value);
        self
    }
    /// How many days, 0 to 365, a deleted asset stays in the trash before it is deleted for good.
    pub fn trash_retention_days(mut self, value: u32) -> Self {
        self.trash_retention_days = Patch::Value(value);
        self
    }
    /// Whether uploaded images keep their embedded metadata (EXIF, XMP and IPTC).
    pub fn store_sensitive_metadata(mut self, value: bool) -> Self {
        self.store_sensitive_metadata = Patch::Value(value);
        self
    }
    /// Whether audio and video uploads that keep their content get an adaptive stream.
    pub fn streaming_enabled(mut self, value: bool) -> Self {
        self.streaming_enabled = Patch::Value(value);
        self
    }
    /// Maximum resolution rung for new adaptive video streams.
    pub fn streaming_max_resolution(mut self, value: impl Into<StreamMaxResolution>) -> Self {
        self.streaming_max_resolution = Patch::Value(value.into());
        self
    }
    /// Clears `streaming_max_resolution` (sends `null`), returning it to `2160p`.
    pub fn clear_streaming_max_resolution(mut self) -> Self {
        self.streaming_max_resolution = Patch::Null;
        self
    }
    /// Preview. Whether uploads that keep their content are tagged and described.
    pub fn auto_tagging_enabled(mut self, value: bool) -> Self {
        self.auto_tagging_enabled = Patch::Value(value);
        self
    }
    /// Whether audio speech and video frames and transcripts are indexed for AI search.
    pub fn ai_media_search_enabled(mut self, value: bool) -> Self {
        self.ai_media_search_enabled = Patch::Value(value);
        self
    }
    /// The domains accepted when content is submitted by URL: a whole [`RemoteUrlRule`], or a
    /// [`RemoteUrlRulePatch`] of its members.
    pub fn remote_url_rule(mut self, value: impl Into<RemoteUrlRulePatch>) -> Self {
        self.remote_url_rule = Patch::Value(value.into());
        self
    }
    /// Clears `remote_url_rule` (sends `null`), accepting every public domain.
    pub fn clear_remote_url_rule(mut self) -> Self {
        self.remote_url_rule = Patch::Null;
        self
    }
    /// Changes to which automated decisions are sampled into the human review queue.
    pub fn human_review(mut self, value: impl Into<HumanReviewPatch>) -> Self {
        self.human_review = Patch::Value(value.into());
        self
    }
    /// Preview. The author rule: a whole [`AuthorRules`], or an [`AuthorRulesPatch`] of its
    /// members.
    pub fn author_rules(mut self, value: impl Into<AuthorRulesPatch>) -> Self {
        self.author_rules = Patch::Value(value.into());
        self
    }
    /// Clears `author_rules` (sends `null`), returning the rule to its default.
    pub fn clear_author_rules(mut self) -> Self {
        self.author_rules = Patch::Null;
        self
    }
    /// Preview. Bot and spam signals: a whole [`AuthorSignalRules`], or an
    /// [`AuthorSignalRulesPatch`] of its signals.
    pub fn author_signals(mut self, value: impl Into<AuthorSignalRulesPatch>) -> Self {
        self.author_signals = Patch::Value(value.into());
        self
    }
    /// Clears `author_signals` (sends `null`), returning the signals to their defaults.
    pub fn clear_author_signals(mut self) -> Self {
        self.author_signals = Patch::Null;
        self
    }
    /// Origins the project's pages load from, replacing the current list.
    pub fn origins<I, S>(mut self, value: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.origins = Patch::Value(value.into_iter().map(Into::into).collect());
        self
    }
    /// Clears `origins` (sends `null`).
    pub fn clear_origins(mut self) -> Self {
        self.origins = Patch::Null;
        self
    }
    /// The folder new uploads from the project's visitors go into.
    pub fn default_folder_id(mut self, value: impl Into<String>) -> Self {
        self.default_folder_id = Patch::Value(value.into());
        self
    }
    /// Clears `default_folder_id` (sends `null`), putting visitor uploads in the project's root.
    pub fn clear_default_folder_id(mut self) -> Self {
        self.default_folder_id = Patch::Null;
        self
    }
    /// How the project checks visitors are people before they post or start an upload.
    pub fn human_check(mut self, value: impl Into<SiteHumanCheck>) -> Self {
        self.human_check = Patch::Value(value.into());
        self
    }
    /// Clears `human_check` (sends `null`), returning it to its default.
    pub fn clear_human_check(mut self) -> Self {
        self.human_check = Patch::Null;
        self
    }
    /// Whether the project's native mobile and desktop apps may call CalmLens without an `Origin`
    /// header.
    pub fn native_apps(mut self, value: bool) -> Self {
        self.native_apps = Patch::Value(value);
        self
    }
    /// Set or clear unrestricted browser upload access.
    pub fn allow_uploads_from_any_origin(mut self, value: bool) -> Self {
        self.allow_uploads_from_any_origin = Patch::Value(value);
        self
    }
    /// Clears `native_apps` (sends `null`), returning it to its default.
    pub fn clear_native_apps(mut self) -> Self {
        self.native_apps = Patch::Null;
        self
    }
    /// Set or clear unrestricted browser upload access.
    pub fn clear_allow_uploads_from_any_origin(mut self) -> Self {
        self.allow_uploads_from_any_origin = Patch::Null;
        self
    }
    /// Changes to the project's CalmLens Discussions settings.
    pub fn discussions(mut self, value: impl Into<DiscussionSettingsPatch>) -> Self {
        self.discussions = Patch::Value(value.into());
        self
    }
    /// Clears `discussions` (sends `null`), returning them to their defaults.
    pub fn clear_discussions(mut self) -> Self {
        self.discussions = Patch::Null;
        self
    }
    /// Changes to how the project's discussions and uploaders look.
    pub fn theme(mut self, value: impl Into<SiteThemePatch>) -> Self {
        self.theme = Patch::Value(value.into());
        self
    }
    /// Clears `theme` (sends `null`), returning it to its defaults.
    pub fn clear_theme(mut self) -> Self {
        self.theme = Patch::Null;
        self
    }
}

/// Changes to a [`RemoteUrlRule`] in a [`ProjectSettingsPatch`]; [`Patch::Missing`] members are
/// unchanged.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct RemoteUrlRulePatch {
    /// How the rule treats its domains.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub mode: Patch<RemoteUrlRuleMode>,
    /// The domains, replacing the current list.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub domains: Patch<Vec<String>>,
}
impl From<RemoteUrlRule> for RemoteUrlRulePatch {
    /// A patch that sets the rule's mode and domains.
    fn from(rule: RemoteUrlRule) -> Self {
        Self {
            mode: Patch::Value(rule.mode),
            domains: Patch::Value(rule.domains),
        }
    }
}

/// Changes to the [`AuthorRules`] in a [`ProjectSettingsPatch`]; [`Patch::Missing`] members are
/// unchanged.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AuthorRulesPatch {
    /// Whether the rule gives statuses automatically.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub enabled: Patch<bool>,
    /// How many strikes within the window give the status, 1 to 100.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub strikes: Patch<u32>,
    /// How many days back strikes count, 1 to 365.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub window_days: Patch<u32>,
    /// The status the rule gives.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub status: Patch<AuthorRuleStatus>,
    /// How many days the status lasts, 1 to 365.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub duration_days: Patch<u32>,
}
impl AuthorRulesPatch {
    /// A patch that changes nothing yet; set its members with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Whether the rule gives statuses automatically.
    pub fn enabled(mut self, value: bool) -> Self {
        self.enabled = Patch::Value(value);
        self
    }
    /// How many strikes within the window give the status, 1 to 100.
    pub fn strikes(mut self, value: u32) -> Self {
        self.strikes = Patch::Value(value);
        self
    }
    /// How many days back strikes count, 1 to 365.
    pub fn window_days(mut self, value: u32) -> Self {
        self.window_days = Patch::Value(value);
        self
    }
    /// The status the rule gives.
    pub fn status(mut self, value: AuthorRuleStatus) -> Self {
        self.status = Patch::Value(value);
        self
    }
    /// How many days the status lasts, 1 to 365.
    pub fn duration_days(mut self, value: u32) -> Self {
        self.duration_days = Patch::Value(value);
        self
    }
}
impl From<AuthorRules> for AuthorRulesPatch {
    /// A patch that sets every member.
    fn from(value: AuthorRules) -> Self {
        Self {
            enabled: Patch::Value(value.enabled),
            strikes: Patch::Value(value.strikes),
            window_days: Patch::Value(value.window_days),
            status: Patch::Value(value.status),
            duration_days: Patch::Value(value.duration_days),
        }
    }
}

/// Changes to the [`VelocitySignalRule`] in an [`AuthorSignalRulesPatch`]; [`Patch::Missing`]
/// members are unchanged.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct VelocitySignalRulePatch {
    /// Whether the velocity signal is on.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub enabled: Patch<bool>,
    /// How many uploads within the window give the signal, 5 to 1000.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub uploads: Patch<u32>,
    /// How many minutes back uploads count, 1 to 1440.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub window_minutes: Patch<u32>,
    /// What the signal does: give the author a strike, or watch them.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub effect: Patch<AuthorSignalEffect>,
    /// How many days a watch lasts, 1 to 365.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub duration_days: Patch<u32>,
}
impl VelocitySignalRulePatch {
    /// A patch that changes nothing yet; set its members with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Whether the velocity signal is on.
    pub fn enabled(mut self, value: bool) -> Self {
        self.enabled = Patch::Value(value);
        self
    }
    /// How many uploads within the window give the signal, 5 to 1000.
    pub fn uploads(mut self, value: u32) -> Self {
        self.uploads = Patch::Value(value);
        self
    }
    /// How many minutes back uploads count, 1 to 1440.
    pub fn window_minutes(mut self, value: u32) -> Self {
        self.window_minutes = Patch::Value(value);
        self
    }
    /// What the signal does: give the author a strike, or watch them.
    pub fn effect(mut self, value: AuthorSignalEffect) -> Self {
        self.effect = Patch::Value(value);
        self
    }
    /// How many days a watch lasts, 1 to 365.
    pub fn duration_days(mut self, value: u32) -> Self {
        self.duration_days = Patch::Value(value);
        self
    }
}
impl From<VelocitySignalRule> for VelocitySignalRulePatch {
    /// A patch that sets every member.
    fn from(value: VelocitySignalRule) -> Self {
        Self {
            enabled: Patch::Value(value.enabled),
            uploads: Patch::Value(value.uploads),
            window_minutes: Patch::Value(value.window_minutes),
            effect: Patch::Value(value.effect),
            duration_days: Patch::Value(value.duration_days),
        }
    }
}

/// Changes to the [`RepetitionSignalRule`] in an [`AuthorSignalRulesPatch`]; [`Patch::Missing`]
/// members are unchanged.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct RepetitionSignalRulePatch {
    /// Whether the repetition signal is on.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub enabled: Patch<bool>,
    /// How many copies of the same text or image within the window give the signal, 2 to 100.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub copies: Patch<u32>,
    /// How many hours back copies count, 1 to 168.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub window_hours: Patch<u32>,
    /// Whether copies from other authors count too.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub across_authors: Patch<bool>,
    /// What the signal does: give the author a strike, or watch them.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub effect: Patch<AuthorSignalEffect>,
    /// How many days a watch lasts, 1 to 365.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub duration_days: Patch<u32>,
}
impl RepetitionSignalRulePatch {
    /// A patch that changes nothing yet; set its members with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Whether the repetition signal is on.
    pub fn enabled(mut self, value: bool) -> Self {
        self.enabled = Patch::Value(value);
        self
    }
    /// How many copies of the same text or image within the window give the signal, 2 to 100.
    pub fn copies(mut self, value: u32) -> Self {
        self.copies = Patch::Value(value);
        self
    }
    /// How many hours back copies count, 1 to 168.
    pub fn window_hours(mut self, value: u32) -> Self {
        self.window_hours = Patch::Value(value);
        self
    }
    /// Whether copies from other authors count too.
    pub fn across_authors(mut self, value: bool) -> Self {
        self.across_authors = Patch::Value(value);
        self
    }
    /// What the signal does: give the author a strike, or watch them.
    pub fn effect(mut self, value: AuthorSignalEffect) -> Self {
        self.effect = Patch::Value(value);
        self
    }
    /// How many days a watch lasts, 1 to 365.
    pub fn duration_days(mut self, value: u32) -> Self {
        self.duration_days = Patch::Value(value);
        self
    }
}
impl From<RepetitionSignalRule> for RepetitionSignalRulePatch {
    /// A patch that sets every member.
    fn from(value: RepetitionSignalRule) -> Self {
        Self {
            enabled: Patch::Value(value.enabled),
            copies: Patch::Value(value.copies),
            window_hours: Patch::Value(value.window_hours),
            across_authors: Patch::Value(value.across_authors),
            effect: Patch::Value(value.effect),
            duration_days: Patch::Value(value.duration_days),
        }
    }
}

/// Changes to the [`AuthorSignalRules`] in a [`ProjectSettingsPatch`]; [`Patch::Missing`] signals
/// are unchanged and a set signal merges member by member.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct AuthorSignalRulesPatch {
    /// Changes to the velocity signal.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub velocity: Patch<VelocitySignalRulePatch>,
    /// Changes to the repetition signal.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub repetition: Patch<RepetitionSignalRulePatch>,
}
impl AuthorSignalRulesPatch {
    /// A patch that changes nothing yet; set its members with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Changes to the velocity signal.
    pub fn velocity(mut self, value: impl Into<VelocitySignalRulePatch>) -> Self {
        self.velocity = Patch::Value(value.into());
        self
    }
    /// Changes to the repetition signal.
    pub fn repetition(mut self, value: impl Into<RepetitionSignalRulePatch>) -> Self {
        self.repetition = Patch::Value(value.into());
        self
    }
}
impl From<AuthorSignalRules> for AuthorSignalRulesPatch {
    /// A patch that sets every member.
    fn from(value: AuthorSignalRules) -> Self {
        Self {
            velocity: Patch::Value(value.velocity.into()),
            repetition: Patch::Value(value.repetition.into()),
        }
    }
}

/// Changes to which automated decisions are sampled into the human review queue, in a
/// [`ProjectSettingsPatch`]; [`Patch::Missing`] members are unchanged and [`Patch::Null`] returns
/// one to its default.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct HumanReviewPatch {
    /// The percentage of allowed decisions to sample.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub allowed_sample_percent: Patch<f64>,
    /// The percentage of restricted decisions to sample.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub restricted_sample_percent: Patch<f64>,
    /// Queues decisions whose policy score lies less than this many percentage points from the
    /// policy threshold; 0 turns it off.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub uncertainty_margin_percent: Patch<f64>,
    /// Queues decisions whose report has evidence moderation couldn't assess.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub review_missing_evidence: Patch<bool>,
}
impl HumanReviewPatch {
    /// A patch that changes nothing yet; set its members with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// The percentage of allowed decisions to sample.
    pub fn allowed_sample_percent(mut self, value: f64) -> Self {
        self.allowed_sample_percent = Patch::Value(value);
        self
    }
    /// The percentage of restricted decisions to sample.
    pub fn restricted_sample_percent(mut self, value: f64) -> Self {
        self.restricted_sample_percent = Patch::Value(value);
        self
    }
    /// Queues decisions whose policy score lies less than this many percentage points from the
    /// policy threshold; 0 turns it off.
    pub fn uncertainty_margin_percent(mut self, value: f64) -> Self {
        self.uncertainty_margin_percent = Patch::Value(value);
        self
    }
    /// Queues decisions whose report has evidence moderation couldn't assess.
    pub fn review_missing_evidence(mut self, value: bool) -> Self {
        self.review_missing_evidence = Patch::Value(value);
        self
    }
}

/// Options for [`ProjectsClient::update_settings`](crate::ProjectsClient::update_settings).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpdateProjectSettings {
    /// The `revision` you last read, which refuses settings or metadata fields changed since with
    /// `project-settings/revision-conflict`. Omit it to change them whatever their revision.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<u64>,
    /// The changes to make.
    pub settings: ProjectSettingsPatch,
    /// Needed when turning on `ai_media_search_enabled`: the most indexing units you accept for
    /// the project's existing media. A smaller value than the estimate is refused with
    /// `search/estimate-changed`, whose details give the estimate.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub search_indexing_budget_units: Option<f64>,
}
impl UpdateProjectSettings {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            revision: Default::default(),
            settings: Default::default(),
            search_indexing_budget_units: Default::default(),
        }
    }
}
impl UpdateProjectSettings {
    /// Changes the project's settings as `settings` says, whatever their revision.
    pub fn new(settings: impl Into<ProjectSettingsPatch>) -> Self {
        Self {
            settings: settings.into(),
            ..Self::blank()
        }
    }
    /// The `revision` you last read, which refuses settings or metadata fields changed since with
    /// `project-settings/revision-conflict`.
    pub fn revision(mut self, value: u64) -> Self {
        self.revision = Some(value);
        self
    }
    /// Needed when turning on `ai_media_search_enabled`: the most indexing units you accept for
    /// the project's existing media.
    pub fn search_indexing_budget_units(mut self, value: f64) -> Self {
        self.search_indexing_budget_units = Some(value);
        self
    }
}

/// Options for [`ProjectsClient::replace_settings`](crate::ProjectsClient::replace_settings).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ReplaceProjectSettings {
    /// The `revision` you last read, which refuses settings or metadata fields changed since with
    /// `project-settings/revision-conflict`. Omit it to replace them whatever their revision.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<u64>,
    /// The complete settings.
    pub settings: ProjectSettingsDefinition,
    /// Needed when turning on `ai_media_search_enabled`: the most indexing units you accept for
    /// the project's existing media. A smaller value than the estimate is refused with
    /// `search/estimate-changed`, whose details give the estimate.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub search_indexing_budget_units: Option<f64>,
}
impl ReplaceProjectSettings {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            revision: Default::default(),
            settings: Default::default(),
            search_indexing_budget_units: Default::default(),
        }
    }
}
impl ReplaceProjectSettings {
    /// The `revision` you last read, which refuses settings or metadata fields changed since with
    /// `project-settings/revision-conflict`. Omit it to replace them whatever their revision.
    pub fn revision(mut self, value: u64) -> Self {
        self.revision = Some(value);
        self
    }
    /// Needed when turning on `ai_media_search_enabled`: the most indexing units you accept for
    /// the project's existing media.
    pub fn search_indexing_budget_units(mut self, value: f64) -> Self {
        self.search_indexing_budget_units = Some(value);
        self
    }
}
impl ReplaceProjectSettings {
    /// Replaces the project's settings with `settings`, whatever their revision.
    pub fn new(settings: impl Into<ProjectSettingsDefinition>) -> Self {
        Self {
            settings: settings.into(),
            ..Self::blank()
        }
    }
}

string_enum! {
    /// The type of a metadata field's values.
    MetadataFieldType {
        /// Text.
        String = "string",
        /// A number.
        Number = "number",
        /// True or false.
        Boolean = "boolean",
        /// A date.
        Date = "date",
        /// A URL.
        Url = "url",
        /// One of the field's `allowed_values`.
        Select = "select",
    }
}

string_enum! {
    /// The icon the portal shows for a metadata field.
    MetadataFieldIcon {
        /// A tag.
        Tag = "tag",
        /// A hash sign.
        Hash = "hash",
        /// A person.
        User = "user",
        /// A folder.
        Folder = "folder",
        /// Stacked layers.
        Layers = "layers",
        /// A photo.
        Photo = "photo",
        /// A link.
        Link = "link",
    }
}

/// A metadata field the portal shows and filters by.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct MetadataField {
    /// The field ID, which assets' metadata values refer to.
    pub id: String,
    /// The display title.
    pub title: String,
    /// A description.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// The type of the field's values (`type` on the wire).
    #[serde(rename = "type")]
    pub field_type: MetadataFieldType,
    /// The values a `select` field takes, in display order. Only `select` fields take it, and need it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allowed_values: Option<Vec<String>>,
    /// The icon the portal shows.
    pub icon: MetadataFieldIcon,
    /// The color the portal shows, as `#rrggbb`.
    pub color: String,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<MetadataField, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl MetadataField {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            id: Default::default(),
            title: Default::default(),
            description: Default::default(),
            field_type: Default::default(),
            allowed_values: Default::default(),
            icon: Default::default(),
            color: Default::default(),
            extra: Default::default(),
            last_response: Default::default(),
        }
    }
}
impl MetadataField {
    /// A description.
    pub fn description(mut self, value: impl Into<String>) -> Self {
        self.description = Some(value.into());
        self
    }
    /// The values a `select` field takes, in display order.
    pub fn allowed_values(mut self, value: impl Into<Vec<String>>) -> Self {
        self.allowed_values = Some(value.into());
        self
    }
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for MetadataField {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}
impl MetadataField {
    /// A field without a description.
    pub fn new(
        id: impl Into<String>,
        title: impl Into<String>,
        field_type: impl Into<MetadataFieldType>,
        icon: impl Into<MetadataFieldIcon>,
        color: impl Into<String>,
    ) -> Self {
        Self {
            id: id.into(),
            title: title.into(),
            field_type: field_type.into(),
            icon: icon.into(),
            color: color.into(),
            ..Self::blank()
        }
    }
}

/// A metadata field definition for
/// [`MetadataFieldsClient::ensure`](crate::MetadataFieldsClient::ensure).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct MetadataFieldDefinition {
    /// The field ID, which assets' metadata values refer to.
    pub id: String,
    /// The display title.
    pub title: String,
    /// A description.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// The type of the field's values (`type` on the wire).
    #[serde(rename = "type")]
    pub field_type: MetadataFieldType,
    /// The values a `select` field takes, in display order. Only `select` fields take it, and need it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allowed_values: Option<Vec<String>>,
    /// The icon the portal shows; defaults to `tag`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<MetadataFieldIcon>,
    /// The color the portal shows, as `#rrggbb`; defaults to `#64748b`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}
impl MetadataFieldDefinition {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            id: Default::default(),
            title: Default::default(),
            description: Default::default(),
            field_type: Default::default(),
            allowed_values: Default::default(),
            icon: Default::default(),
            color: Default::default(),
        }
    }
    /// A field definition with `id`, `title` and `field_type`; `icon` defaults to `tag` and
    /// `color` defaults to `#64748b`.
    pub fn new(
        id: impl Into<String>,
        title: impl Into<String>,
        field_type: impl Into<MetadataFieldType>,
    ) -> Self {
        Self {
            id: id.into(),
            title: title.into(),
            field_type: field_type.into(),
            ..Self::blank()
        }
    }
    /// A description.
    pub fn description(mut self, value: impl Into<String>) -> Self {
        self.description = Some(value.into());
        self
    }
    /// The values a `select` field takes, in display order.
    pub fn allowed_values(mut self, value: impl Into<Vec<String>>) -> Self {
        self.allowed_values = Some(value.into());
        self
    }
    /// The icon the portal shows; defaults to `tag`.
    pub fn icon(mut self, value: impl Into<MetadataFieldIcon>) -> Self {
        self.icon = Some(value.into());
        self
    }
    /// The color the portal shows, as `#rrggbb`; defaults to `#64748b`.
    pub fn color(mut self, value: impl Into<String>) -> Self {
        self.color = Some(value.into());
        self
    }
}
impl From<MetadataField> for MetadataFieldDefinition {
    fn from(field: MetadataField) -> Self {
        Self {
            id: field.id,
            title: field.title,
            description: field.description,
            field_type: field.field_type,
            allowed_values: field.allowed_values,
            icon: Some(field.icon),
            color: Some(field.color),
        }
    }
}

/// Identifies a metadata field in [`MetadataFieldsClient::retrieve`](crate::MetadataFieldsClient::retrieve).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct MetadataFieldId {
    /// The field ID.
    pub field_id: String,
}
impl MetadataFieldId {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            field_id: Default::default(),
        }
    }
    /// Identifies field `field_id`.
    pub fn new(field_id: impl Into<String>) -> Self {
        Self {
            field_id: field_id.into(),
        }
    }
}
impl From<&str> for MetadataFieldId {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}
impl From<String> for MetadataFieldId {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}
impl From<&String> for MetadataFieldId {
    fn from(value: &String) -> Self {
        Self::new(value)
    }
}

/// Options for [`MetadataFieldsClient::create`](crate::MetadataFieldsClient::create).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct CreateMetadataField {
    /// The `revision` you last read, which refuses settings or metadata fields changed since with
    /// `project-settings/revision-conflict`. Omit it to create the field whatever the revision.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<u64>,
    /// The field ID, which assets' metadata values refer to.
    pub id: String,
    /// The display title.
    pub title: String,
    /// A description.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// The type of the field's values (`type` on the wire).
    #[serde(rename = "type")]
    pub field_type: MetadataFieldType,
    /// The values a `select` field takes, in display order. Only `select` fields take it, and need it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allowed_values: Option<Vec<String>>,
    /// The icon the portal shows; defaults to `tag`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<MetadataFieldIcon>,
    /// The color the portal shows, as `#rrggbb`; defaults to `#64748b`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}
impl CreateMetadataField {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            revision: Default::default(),
            id: Default::default(),
            title: Default::default(),
            description: Default::default(),
            field_type: Default::default(),
            allowed_values: Default::default(),
            icon: Default::default(),
            color: Default::default(),
        }
    }
    /// Creates a field with `id`, `title` and `field_type`; `icon` defaults to `tag` and `color`
    /// defaults to `#64748b`.
    pub fn new(
        id: impl Into<String>,
        title: impl Into<String>,
        field_type: impl Into<MetadataFieldType>,
    ) -> Self {
        Self {
            id: id.into(),
            title: title.into(),
            field_type: field_type.into(),
            ..Self::blank()
        }
    }
    /// The `revision` you last read, which refuses settings or metadata fields changed since with
    /// `project-settings/revision-conflict`.
    pub fn revision(mut self, value: u64) -> Self {
        self.revision = Some(value);
        self
    }
    /// A description.
    pub fn description(mut self, value: impl Into<String>) -> Self {
        self.description = Some(value.into());
        self
    }
    /// The values a `select` field takes, in display order.
    pub fn allowed_values(mut self, value: impl Into<Vec<String>>) -> Self {
        self.allowed_values = Some(value.into());
        self
    }
    /// The icon the portal shows; defaults to `tag`.
    pub fn icon(mut self, value: impl Into<MetadataFieldIcon>) -> Self {
        self.icon = Some(value.into());
        self
    }
    /// The color the portal shows, as `#rrggbb`; defaults to `#64748b`.
    pub fn color(mut self, value: impl Into<String>) -> Self {
        self.color = Some(value.into());
        self
    }
}

/// Options for [`MetadataFieldsClient::update`](crate::MetadataFieldsClient::update).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct UpdateMetadataField {
    /// The field ID.
    #[serde(skip_serializing)]
    pub field_id: String,
    /// The `revision` you last read, which refuses settings or metadata fields changed since with
    /// `project-settings/revision-conflict`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<u64>,
    /// The display title.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// A description; [`Patch::Null`] clears it.
    #[serde(default, skip_serializing_if = "Patch::is_missing")]
    pub description: Patch<String>,
    /// The type of the field's values (`type` on the wire).
    #[serde(rename = "type", default, skip_serializing_if = "Option::is_none")]
    pub field_type: Option<MetadataFieldType>,
    /// The values a `select` field takes, replacing the current list.
    /// Assets keep the values they hold.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allowed_values: Option<Vec<String>>,
    /// The icon the portal shows.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<MetadataFieldIcon>,
    /// The color the portal shows, as `#rrggbb`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}
impl UpdateMetadataField {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            field_id: Default::default(),
            revision: Default::default(),
            title: Default::default(),
            description: Default::default(),
            field_type: Default::default(),
            allowed_values: Default::default(),
            icon: Default::default(),
            color: Default::default(),
        }
    }
    /// Options for updating field `field_id`; set the changes with the methods below.
    pub fn new(field_id: impl Into<String>) -> Self {
        Self {
            field_id: field_id.into(),
            ..Self::blank()
        }
    }
    /// The `revision` you last read.
    pub fn revision(mut self, value: u64) -> Self {
        self.revision = Some(value);
        self
    }
    /// The display title.
    pub fn title(mut self, value: impl Into<String>) -> Self {
        self.title = Some(value.into());
        self
    }
    /// Sets the description.
    pub fn description(mut self, value: impl Into<String>) -> Self {
        self.description = Patch::Value(value.into());
        self
    }
    /// Clears `description` (sends `null`).
    pub fn clear_description(mut self) -> Self {
        self.description = Patch::Null;
        self
    }
    /// The type of the field's values.
    pub fn field_type(mut self, value: impl Into<MetadataFieldType>) -> Self {
        self.field_type = Some(value.into());
        self
    }
    /// The values a `select` field takes, replacing the current list.
    pub fn allowed_values(mut self, value: impl Into<Vec<String>>) -> Self {
        self.allowed_values = Some(value.into());
        self
    }
    /// The icon the portal shows.
    pub fn icon(mut self, value: impl Into<MetadataFieldIcon>) -> Self {
        self.icon = Some(value.into());
        self
    }
    /// The color the portal shows, as `#rrggbb`.
    pub fn color(mut self, value: impl Into<String>) -> Self {
        self.color = Some(value.into());
        self
    }
}

/// A project's metadata fields and the revision to send back with a change.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct MetadataFieldsResource {
    /// The project.
    pub project_id: String,
    /// Counts changes to the project's settings and metadata fields, which share it.
    pub revision: u64,
    /// The fields, in display order.
    #[serde(default)]
    pub fields: Vec<MetadataField>,
    /// Fields this SDK version does not know.
    #[serde(
        flatten,
        deserialize_with = "extra_fields::<MetadataFieldsResource, _>"
    )]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl MetadataFieldsResource {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for MetadataFieldsResource {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// Options for [`MetadataFieldsClient::ensure`](crate::MetadataFieldsClient::ensure).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct EnsureMetadataFields {
    /// The `revision` you last read, which refuses settings or metadata fields changed since with
    /// `project-settings/revision-conflict`. Omit it to change them whatever their revision.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<u64>,
    /// The fields to create or replace by ID; other fields are kept.
    pub fields: Vec<MetadataFieldDefinition>,
}
impl EnsureMetadataFields {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            revision: Default::default(),
            fields: Default::default(),
        }
    }
}
impl EnsureMetadataFields {
    /// Options with `fields`; set the rest with the methods below.
    pub fn new(fields: impl Into<Vec<MetadataFieldDefinition>>) -> Self {
        Self {
            fields: fields.into(),
            revision: Default::default(),
        }
    }
    /// The `revision` you last read, which refuses settings or metadata fields changed since with
    /// `project-settings/revision-conflict`. Omit it to change them whatever their revision.
    pub fn revision(mut self, value: u64) -> Self {
        self.revision = Some(value);
        self
    }
}

/// Options for [`MetadataFieldsClient::delete`](crate::MetadataFieldsClient::delete).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct DeleteMetadataField {
    /// The field ID.
    pub field_id: String,
    /// The `revision` you last read, which refuses settings or metadata fields changed since with
    /// `project-settings/revision-conflict`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<u64>,
}
impl DeleteMetadataField {
    /// Every field empty, for the constructors to fill in.
    #[allow(dead_code)]
    pub(crate) fn blank() -> Self {
        Self {
            field_id: Default::default(),
            revision: Default::default(),
        }
    }
}
impl DeleteMetadataField {
    /// The `revision` you last read, which refuses settings or metadata fields changed since with
    /// `project-settings/revision-conflict`.
    pub fn revision(mut self, value: u64) -> Self {
        self.revision = Some(value);
        self
    }
}
impl DeleteMetadataField {
    /// Deletes field `field_id`, whatever the revision.
    pub fn new(field_id: impl Into<String>) -> Self {
        Self {
            field_id: field_id.into(),
            revision: None,
        }
    }
}

string_enum! {
    /// Time period a project usage summary covers.
    ProjectUsagePeriodKind {
        /// Current billing period.
        Month = "month",
        /// Past year.
        Year = "year",
    }
}

string_enum! {
    /// A metered product dimension in [`ProjectUsage`].
    UsageMeter {
        /// Pages ingested from submitted websites.
        WebsiteIngestion = "website_ingestion",
        /// Links checked across content.
        LinkCheck = "link_check",
        /// Text classification tokens.
        TextClassificationTokens = "text_classification_tokens",
        /// Images classified.
        ImageClassification = "image_classification",
        /// Asset searches run.
        AssetSearch = "asset_search",
        /// Media indexed for AI search.
        AssetMediaSearchIndexing = "asset_media_search_indexing",
        /// Asset reads served.
        AssetRead = "asset_read",
        /// Asset storage in megabyte-hours.
        AssetStorageMbHours = "asset_storage_mb_hours",
        /// Images transformed via CDN.
        ImageTransformed = "image_transformed",
        /// Images processed with OCR.
        OcrClassification = "ocr_classification",
        /// Images processed with person detection.
        PersonDetection = "person_detection",
        /// Images processed with face detection.
        FaceDetection = "face_detection",
        /// Adaptive streaming encoding minutes.
        StreamEncodingMinutes = "stream_encoding_minutes",
        /// Hosted comment thread loads.
        CommentThreadLoad = "comment_thread_load",
    }
}

/// Options for [`ProjectsClient::retrieve_usage`](crate::ProjectsClient::retrieve_usage).
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct RetrieveProjectUsage {
    /// Time period to summarise: `month` for the current billing period (default), or `year` for
    /// the past year.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub period: Option<ProjectUsagePeriodKind>,
}
impl RetrieveProjectUsage {
    /// Options with nothing set; set them with the methods below.
    pub fn new() -> Self {
        Self::default()
    }
    /// Time period to summarise: `month` for the current billing period, or `year` for the past
    /// year.
    pub fn period(mut self, value: impl Into<ProjectUsagePeriodKind>) -> Self {
        self.period = Some(value.into());
        self
    }
}

/// One UTC day's usage for a meter in [`ProjectUsageMeter`].
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ProjectUsageDailyPoint {
    /// UTC day in `YYYY-MM-DD` format.
    pub date: String,
    /// Usage recorded on this UTC day.
    pub quantity: f64,
    /// Fields this SDK version does not know.
    #[serde(
        flatten,
        deserialize_with = "extra_fields::<ProjectUsageDailyPoint, _>"
    )]
    pub extra: HashMap<String, Value>,
}

/// One meter's total and daily usage over the requested period.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ProjectUsageMeter {
    /// The usage meter.
    pub meter: UsageMeter,
    /// Total usage for this meter over the period.
    pub quantity: f64,
    /// Daily usage totals over the period.
    #[serde(default)]
    pub daily: Vec<ProjectUsageDailyPoint>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<ProjectUsageMeter, _>")]
    pub extra: HashMap<String, Value>,
}

/// The window a [`ProjectUsage`] summary covers, in milliseconds since the Unix epoch.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ProjectUsagePeriod {
    /// Period kind: `month` or `year`.
    pub kind: ProjectUsagePeriodKind,
    /// Start of the period, in milliseconds since the Unix epoch.
    pub start: f64,
    /// End of the period, in milliseconds since the Unix epoch.
    pub end: f64,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<ProjectUsagePeriod, _>")]
    pub extra: HashMap<String, Value>,
}

/// A project's usage totals and daily counts over the requested period.
#[cfg_attr(
    feature = "strict-contract",
    macro_rules_attribute::macro_rules_derive(described)
)]
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ProjectUsage {
    /// The project.
    pub project_id: String,
    /// The window covered by this summary.
    pub period: ProjectUsagePeriod,
    /// When the totals were read, in milliseconds since the Unix epoch. Usage is committed in
    /// one-minute batches.
    pub updated_at: f64,
    /// Metered usage totals and daily counts.
    #[serde(default)]
    pub meters: Vec<ProjectUsageMeter>,
    /// Fields this SDK version does not know.
    #[serde(flatten, deserialize_with = "extra_fields::<ProjectUsage, _>")]
    pub extra: HashMap<String, Value>,
    /// The HTTP response this came from, read with `last_response()`.
    #[serde(skip)]
    pub(crate) last_response: ResponseSlot,
}
impl ProjectUsage {
    /// The HTTP response this result came from (status, request ID and headers), or `None`
    /// for one decoded or built by hand.
    pub fn last_response(&self) -> Option<&LastResponse> {
        self.last_response.0.as_deref()
    }
}
impl Responded for ProjectUsage {
    fn set_last_response(&mut self, response: LastResponse) {
        self.last_response = ResponseSlot(Some(std::sync::Arc::new(response)));
    }
}

/// Prepared asset representation to wait for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeliveryResource {
    /// Browser-safe file.
    Rendered,
    /// Poster, thumbnail or waveform.
    Preview,
    /// Adaptive stream.
    Hls,
}

impl Asset {
    /// The decision in force, including any human override.
    pub fn decision(&self) -> Option<&AssetModerationDecision> {
        self.classification.moderation.decision.as_ref()
    }

    /// True while classification is queued or running.
    pub fn is_processing(&self) -> bool {
        matches!(self.classification.status.as_str(), "queued" | "processing")
    }
}
