// Package calmlens provides a server-side client for the CalmLens public API.
//
// Create a client with NewServerClient and call the services on it (Assets, Text, Folders, Events
// and CDN). Every method returns *Error on failure. Webhook deliveries are verified with
// VerifyWebhookRequest, ParseWebhookEvent or VerifyWebhookSignature. The calmlenstest
// sub-package provides an in-memory client for tests.
//
// Every enum, such as ModerationStatus or EventType, is a named string type with a constant for
// each value. A value the API adds after this SDK still decodes, as its string, so give switch
// statements on an enum a default case.
package calmlens

import (
	"encoding/json"
	"io"
	"time"
)

// JSON is a decoded JSON object. The SDK uses it only where the API allows arbitrary values
// (Raw fields and Error.Details); numbers decoded by the SDK are json.Number, so large
// integers keep their precision.
type JSON = map[string]any

// ClassificationStatus is where an asset is in the processing pipeline.
type ClassificationStatus string

// Processing status values of AssetClassification.Status: where the asset is in the pipeline.
// ClassificationStatusQueued assets wait for their content (a multipart upload still receiving
// parts) or their turn; an asset is settled once it is ClassificationStatusCompleted or
// ClassificationStatusFailed.
const (
	ClassificationStatusQueued     ClassificationStatus = "queued"
	ClassificationStatusProcessing ClassificationStatus = "processing"
	ClassificationStatusCompleted  ClassificationStatus = "completed"
	ClassificationStatusFailed     ClassificationStatus = "failed"
)

// ModerationStatus is an asset's moderation status, pending until it is decided.
type ModerationStatus string

// Moderation status values, as event facts and filters report them. AssetModeration.Decision
// holds the matching ModerationDecision, and is nil while the asset is pending.
const (
	ModerationStatusPending ModerationStatus = "pending"
	// ModerationStatusAllowed assets are delivered normally.
	ModerationStatusAllowed ModerationStatus = "allowed"
	// ModerationStatusLimited assets are delivered exactly like allowed ones, but marked so your
	// app can reduce their reach: keep them out of recommendations, trending and notifications,
	// rank them lower or collapse them behind a "show" control.
	ModerationStatusLimited ModerationStatus = "limited"
	// ModerationStatusAgeRestricted assets are delivered only through signed URLs or API keys,
	// like private assets, so your backend decides who sees them.
	ModerationStatusAgeRestricted ModerationStatus = "age-restricted"
	// ModerationStatusBlocked assets are not delivered; their content is kept.
	ModerationStatusBlocked ModerationStatus = "blocked"
	// ModerationStatusPurged assets are not delivered and their stored content was deleted.
	ModerationStatusPurged ModerationStatus = "purged"
)

// ModerationDecision is a moderation decision: what happens to an asset.
type ModerationDecision string

// Reviewer decision values of AssetReview.Decision.
const (
	ModerationDecisionAllowed       ModerationDecision = "allowed"
	ModerationDecisionLimited       ModerationDecision = "limited"
	ModerationDecisionAgeRestricted ModerationDecision = "age-restricted"
	ModerationDecisionBlocked       ModerationDecision = "blocked"
	ModerationDecisionPurged        ModerationDecision = "purged"
)

// ContentStatus is whether an asset's content is stored.
type ContentStatus string

// Content status values of AssetContent.Status: whether CalmLens holds the asset's content
// (source, preview and extracted text). ContentStatusTemporary content is kept only until
// processing finishes.
const (
	ContentStatusTemporary ContentStatus = "temporary"
	ContentStatusStored    ContentStatus = "stored"
	ContentStatusRemoved   ContentStatus = "removed"
)

// ContentRemovalReason is why an asset's content was removed.
type ContentRemovalReason string

// Content removal reasons of AssetContent.RemovalReason.
const (
	// ContentRemovalReasonPolicy means the project's policy purged the content.
	ContentRemovalReasonPolicy ContentRemovalReason = "policy"
	// ContentRemovalReasonRetention means processing finished and retainContent was off.
	ContentRemovalReasonRetention ContentRemovalReason = "retention"
	// ContentRemovalReasonRequested means the content was removed through the API or portal.
	ContentRemovalReasonRequested ContentRemovalReason = "requested"
	// ContentRemovalReasonParentRemoved means it was removed with its parent asset's content.
	ContentRemovalReasonParentRemoved ContentRemovalReason = "parent-removed"
	// ContentRemovalReasonDisposed means it was disposed of after a safety hold.
	ContentRemovalReasonDisposed ContentRemovalReason = "disposed"
)

// AssetFailureReason is why processing an asset failed.
type AssetFailureReason string

// Processing failure reasons of AssetClassification.FailureReason.
const (
	// AssetFailureReasonFileTooLarge means the file is larger than processing allows.
	AssetFailureReasonFileTooLarge AssetFailureReason = "file-too-large"
	// AssetFailureReasonDurationLimit means the audio or video is longer than processing allows.
	AssetFailureReasonDurationLimit AssetFailureReason = "duration-limit"
	// AssetFailureReasonResolutionLimit means the video is larger than 4096 × 2160 pixels.
	AssetFailureReasonResolutionLimit AssetFailureReason = "resolution-limit"
	// AssetFailureReasonUnsupportedFormat means the file format is not supported.
	AssetFailureReasonUnsupportedFormat AssetFailureReason = "unsupported-format"
	// AssetFailureReasonUndecodableContent means the content could not be decoded.
	AssetFailureReasonUndecodableContent AssetFailureReason = "undecodable-content"
	// AssetFailureReasonMultipleTracks means the audio or video has more than one audio or video track.
	AssetFailureReasonMultipleTracks AssetFailureReason = "multiple-tracks"
	// AssetFailureReasonTypeMismatch means the content does not match the asset's type.
	AssetFailureReasonTypeMismatch AssetFailureReason = "type-mismatch"
	// AssetFailureReasonFreeUploadTextLimit means the upload has more text than free uploads
	// allow before billing is set up.
	AssetFailureReasonFreeUploadTextLimit AssetFailureReason = "free-upload-text-limit"
	// AssetFailureReasonMediaLimit means the organisation has analysed its daily allowance of long
	// audio and video; retry later.
	AssetFailureReasonMediaLimit AssetFailureReason = "media-limit"
	// AssetFailureReasonUploadsPaused means analysing the asset would pass a limit on the
	// organisation's usage, such as a spend limit, while uploads are paused.
	AssetFailureReasonUploadsPaused AssetFailureReason = "uploads-paused"
	// AssetFailureReasonTooManyItems means a document holds more embedded images or audio and
	// video files than can be moderated.
	AssetFailureReasonTooManyItems AssetFailureReason = "too-many-items"
	// AssetFailureReasonWebsiteUnavailable means a website refused its page with an HTTP error, or
	// showed a bot check instead of its content.
	AssetFailureReasonWebsiteUnavailable AssetFailureReason = "website-unavailable"
	// AssetFailureReasonBundleExpired means the bundle wasn't completed within an hour of being
	// created, so its sub-assets were deleted.
	AssetFailureReasonBundleExpired AssetFailureReason = "bundle-expired"
	// AssetFailureReasonProcessingError means processing failed for another reason; retrying may succeed.
	AssetFailureReasonProcessingError AssetFailureReason = "processing-error"
)

// Visibility is whether an asset is served without a signed URL.
type Visibility string

// Asset visibility values.
const (
	VisibilityPrivate Visibility = "private"
	VisibilityPublic  Visibility = "public"
)

// AssetType is the kind of content an asset holds.
type AssetType string

// Asset type values.
const (
	AssetTypeImage              AssetType = "image"
	AssetTypeVideo              AssetType = "video"
	AssetTypeAudio              AssetType = "audio"
	AssetTypePlaintextDocument  AssetType = "plaintext-document"
	AssetTypeMultimediaDocument AssetType = "multimedia-document"
	AssetTypeWebsite            AssetType = "website"
	AssetTypeFile               AssetType = "file"
	// AssetTypeBundle is a bundle: sub-assets uploaded with its ID as their ParentID, moderated together
	// and given one decision. Create one with Assets.Create and SubmitAssetOptions.Type, or with
	// Assets.CreateBundle.
	AssetTypeBundle AssetType = "bundle"
)

// BundleStatus is where a bundle is in taking sub-assets.
type BundleStatus string

// Values of AssetBundle.Status.
const (
	// BundleStatusOpen is a bundle that takes sub-assets until it is completed or expires.
	BundleStatusOpen BundleStatus = "open"
	// BundleStatusCompleted is a bundle completed with Assets.CompleteBundle: it takes no more
	// sub-assets and is moderated as a whole.
	BundleStatusCompleted BundleStatus = "completed"
	// BundleStatusExpired is a bundle that wasn't completed in time: it failed with
	// AssetFailureReasonBundleExpired and its sub-assets were deleted.
	BundleStatusExpired BundleStatus = "expired"
)

// AssetBundle is the state of a bundle (an asset of type AssetTypeBundle).
type AssetBundle struct {
	responseJSON
	// Status is a BundleStatus constant.
	Status BundleStatus `json:"status"`
	// ExpiresAt is when an open bundle expires unless it is completed, in milliseconds since the
	// Unix epoch.
	ExpiresAt int64 `json:"expiresAt"`
}

// AutoTaggingStatus is where automatic tagging is for an asset.
type AutoTaggingStatus string

// Values of Asset.AutoTaggingStatus.
const (
	// AutoTaggingStatusPending means the asset waits for its decision before it is tagged.
	AutoTaggingStatusPending AutoTaggingStatus = "pending"
	// AutoTaggingStatusDone means automatic tagging gave the asset its AutoTags and AltText.
	AutoTaggingStatusDone AutoTaggingStatus = "done"
	// AutoTaggingStatusSkipped means the asset wasn't tagged: its decision withholds it, its
	// content isn't kept, or tagging doesn't describe its type.
	AutoTaggingStatusSkipped AutoTaggingStatus = "skipped"
	// AutoTaggingStatusFailed means automatic tagging failed.
	AutoTaggingStatusFailed AutoTaggingStatus = "failed"
)

// ModerationAction is what a policy does with content.
type ModerationAction string

// Policy action values for category results and policy rules.
const (
	ModerationActionAllow       ModerationAction = "allow"
	ModerationActionLimit       ModerationAction = "limit"
	ModerationActionAgeRestrict ModerationAction = "age-restrict"
	ModerationActionBlock       ModerationAction = "block"
	ModerationActionPurge       ModerationAction = "purge"
)

// Asset is a moderated asset. Optional fields are nil when absent.
type Asset struct {
	responseJSON
	ID        string `json:"id"`
	ProjectID string `json:"projectId"`
	Name      string `json:"name"`
	// Type is one of the AssetType constants.
	Type     AssetType `json:"type"`
	ParentID *string   `json:"parentId"`
	// ParentPages are the pages of the parent document a child shows, numbered from 1; empty when
	// its page isn't known or it has no parent document.
	ParentPages []int   `json:"parentPages"`
	FolderID    *string `json:"folderId"`
	// UploaderID is the uploader the asset was uploaded through, if any.
	UploaderID *string `json:"uploaderId"`
	// PolicyID is the moderation policy chosen for this upload or in its token; nil when the
	// uploader's or the project's applies.
	PolicyID    *string `json:"policyId"`
	CreatedAt   int64   `json:"createdAt"`
	UpdatedAt   *int64  `json:"updatedAt"`
	ExternalID  *string `json:"externalId"`
	ExternalURL *string `json:"externalUrl"`
	// TrashedAt is when the asset was deleted into the project's trash, in milliseconds since
	// the Unix epoch; nil unless it is in the trash. Assets.Restore brings it back.
	TrashedAt *int64 `json:"trashedAt"`
	// VersionExternalID is the external ID of the asset's version chain: the one an overwrite
	// upload takes over once approved, or the one an earlier version held; nil otherwise.
	VersionExternalID *string `json:"versionExternalId"`
	// PreviousAssetID is the earlier version this asset replaced; nil for a first version.
	PreviousAssetID *string `json:"previousAssetId"`
	// ReplacedByAssetID is the newer version that replaced this one; nil for the current one.
	ReplacedByAssetID *string        `json:"replacedByAssetId"`
	Metadata          map[string]any `json:"metadata"`
	// AuthorID is who wrote the content, as given when it was submitted.
	AuthorID *string `json:"authorId"`
	// Context holds the earlier posts CalmLens used, oldest first, and the ones it couldn't
	// find. It is nil when none were given or none counted, and once the content is removed.
	Context *UsedModerationContext `json:"context"`
	Tags    []string               `json:"tags"`
	// AutoTags are the tags automatic tagging gave the asset, kept apart from Tags. Empty until it
	// runs, when it is off, and while the asset's content is withheld.
	AutoTags []string `json:"autoTags"`
	// AltText is a short description of the asset for people who can't see or hear it, written by
	// automatic tagging or set by you. Nil when there is none and while the content is withheld.
	AltText *string `json:"altText"`
	// AutoTaggingStatus is where automatic tagging is for the asset (an AutoTaggingStatus
	// constant); nil when automatic tagging is off for it.
	AutoTaggingStatus *AutoTaggingStatus `json:"autoTaggingStatus"`
	// Visibility is VisibilityPrivate or VisibilityPublic.
	Visibility Visibility `json:"visibility"`
	// Bundle is the bundle's state for an asset of type AssetTypeBundle; nil for every other asset.
	// A bundle's sub-assets are its children (Assets.ListChildren).
	Bundle *AssetBundle `json:"bundle"`
	// Processing is where the asset is in the pipeline.
	Upload AssetUpload `json:"upload"`
	// Moderation is the moderation decision and report.
	Classification AssetClassification `json:"classification"`
	// Content describes the asset's content and whether CalmLens still holds it.
	Content AssetContent `json:"content"`
	// Author is the author's status when the upload arrived, set only on the asset an upload
	// returns when it named an authorId. Refuse new content from AuthorStatusSuspended or
	// AuthorStatusBanned authors in your app.
	Author *UploadAuthor `json:"author,omitempty"`
	// Sequence is the Resource.Sequence of the latest event about the asset when it was read, or
	// 0 before its first. An event with a higher Resource.Sequence happened after this state, so
	// it may describe a later one; one with an equal or lower sequence is already reflected here.
	Sequence int64 `json:"sequence"`
	APIResource
}

// AssetUpload tracks receipt of source content.
type AssetUpload struct {
	responseJSON
	Status        UploadStatus `json:"status"`
	UpdatedAt     *int64       `json:"updatedAt"`
	PartsReceived *int         `json:"partsReceived"`
	// ExpiresAt is when an unfinished multipart upload stops taking parts and is removed with what
	// it stored, in milliseconds since the Unix epoch; nil once it is complete.
	ExpiresAt *int64 `json:"expiresAt"`
}

// AssetClassification contains progress and results for each capability.
type AssetClassification struct {
	responseJSON
	Status ClassificationStatus `json:"status"`
	// FailureReason is why processing failed (an AssetFailureReason constant) while Status is
	// ClassificationStatusFailed; nil otherwise.
	FailureReason *AssetFailureReason `json:"failureReason"`
	UpdatedAt     *int64              `json:"updatedAt"`
	CompletedAt   *int64              `json:"completedAt"`
	// Progress is how far long audio or video analysed in sections has got; nil for other assets.
	Progress *ClassificationProgress `json:"progress"`
	// TestInput is whether the results came from one of the project's test inputs rather than
	// analysing the content. Never use test results, such as age ranges, for real decisions.
	TestInput  bool            `json:"testInput"`
	Moderation AssetModeration `json:"moderation"`
	// OCR holds where OCR found text, and personal information within it, in an image. Nil until
	// OCR has run, and when it wasn't requested. Each feature result below is nil in the same way.
	OCR             *OCRResult             `json:"ocr"`
	PersonDetection *PersonDetectionResult `json:"personDetection"`
	FaceDetection   *FaceDetectionResult   `json:"faceDetection"`
	// LinkDetection holds QR codes and web links found in the image.
	LinkDetection *LinkDetectionResult `json:"linkDetection"`
	// AIGeneratedDetection holds what the image's provenance metadata says about AI use.
	AIGeneratedDetection *AIGeneratedDetectionResult `json:"aiGeneratedDetection,omitempty"`
}

// OCRResult is the result of OCR: Status ResultEvaluated with the TextRegions it found, or
// ResultNotEvaluated with a Reason.
type OCRResult struct {
	responseJSON
	// Status is ResultEvaluated or ResultNotEvaluated; other values may be added.
	Status ResultStatus `json:"status"`
	// Reason explains a ResultNotEvaluated result: ReasonNotSupported, ReasonUnavailable or
	// ReasonInChildren.
	Reason ResultReason `json:"reason,omitempty"`
	// TextRegions are where OCR found text in the image; empty when it found none.
	TextRegions []TextRegion `json:"textRegions,omitempty"`
}

// ClassificationProgress is how far sectioned analysis of long audio or video has got.
type ClassificationProgress struct {
	responseJSON
	// CompletedSections is the number of sections analysed so far.
	CompletedSections int `json:"completedSections"`
	// TotalSections is the number of sections the media is analysed in.
	TotalSections int `json:"totalSections"`
}

// AssetHistoryEntryType is what an AssetHistoryEntry records.
type AssetHistoryEntryType string

// Values of AssetHistoryEntry.Type.
const (
	// AssetHistoryModerated is the automated decision, always the first entry once moderation
	// decides.
	AssetHistoryModerated AssetHistoryEntryType = "moderated"
	// AssetHistoryReviewRequested is the asset joining the human review queue.
	AssetHistoryReviewRequested AssetHistoryEntryType = "review-requested"
	// AssetHistoryReported is a report from your app (AssetsService.RequestReview).
	AssetHistoryReported AssetHistoryEntryType = "reported"
	// AssetHistoryDecided is a reviewer's decision, from the portal, the API or an appeal.
	AssetHistoryDecided AssetHistoryEntryType = "decided"
	// AssetHistoryContentRemoved is the asset's stored content being deleted.
	AssetHistoryContentRemoved AssetHistoryEntryType = "content-removed"
)

// AssetHistoryEntry is something that happened to an asset's moderation, oldest first in
// AssetModeration.History. Type says which fields it has:
//
//   - AssetHistoryModerated: Decision, Source and Categories (the flagged categories).
//   - AssetHistoryReviewRequested: ReviewID, Reason ("sampled", "uncertain" or "reported") and
//     UncertainCategories.
//   - AssetHistoryReported: ReviewID (the review the report joined), Note and ReporterID.
//   - AssetHistoryDecided: Decision, PreviousDecision, Applied (false when the decision was
//     confirmed without changing it), Note, Categories (those the reviewer said it breaks),
//     Reason (a DecisionReason, when they gave one), ReviewID and AppealID.
//   - AssetHistoryContentRemoved: Reason ("policy" for a purge or "requested").
type AssetHistoryEntry struct {
	responseJSON
	Type AssetHistoryEntryType `json:"type"`
	// At is when it happened, in unix milliseconds.
	At    int64             `json:"at"`
	Actor AssetHistoryActor `json:"actor"`
	// Decision is the automated or reviewer's decision.
	Decision *ModerationDecision `json:"decision,omitempty"`
	// PreviousDecision is the decision a reviewer judged; nil for an undecided asset.
	PreviousDecision *ModerationDecision `json:"previousDecision,omitempty"`
	Applied          *bool               `json:"applied,omitempty"`
	// Source is what made the automated decision, one of the DecisionSource constants.
	Source     *DecisionSource `json:"source,omitempty"`
	Categories []Category      `json:"categories,omitempty"`
	// Reason is why the asset joined the queue, why its content was removed or why a reviewer
	// restricted it.
	Reason              *AssetHistoryReason `json:"reason,omitempty"`
	UncertainCategories []Category          `json:"uncertainCategories,omitempty"`
	ReviewID            *string             `json:"reviewId,omitempty"`
	AppealID            *string             `json:"appealId,omitempty"`
	Note                *string             `json:"note,omitempty"`
	// ReporterID is your identifier for who reported the asset, when the report gave one.
	ReporterID *string `json:"reporterId,omitempty"`
}

// AssetHistoryReason is why an asset joined the review queue (sampled, uncertain, reported, held
// when it arrived, or policy when the policy sends content like it for review), why its content
// was removed (policy for a purge, or requested) or why a reviewer restricted it.
type AssetHistoryReason string

const (
	AssetHistoryReasonSampled   AssetHistoryReason = "sampled"
	AssetHistoryReasonUncertain AssetHistoryReason = "uncertain"
	AssetHistoryReasonReported  AssetHistoryReason = "reported"
	AssetHistoryReasonHeld      AssetHistoryReason = "held"
	AssetHistoryReasonPolicy    AssetHistoryReason = "policy"
	AssetHistoryReasonRequested AssetHistoryReason = "requested"
	// The reasons of an AssetHistoryDecided entry are the DecisionReason values.
	AssetHistoryReasonFake       AssetHistoryReason = "fake"
	AssetHistoryReasonOffTopic   AssetHistoryReason = "off-topic"
	AssetHistoryReasonDuplicate  AssetHistoryReason = "duplicate"
	AssetHistoryReasonMisleading AssetHistoryReason = "misleading"
	AssetHistoryReasonLegal      AssetHistoryReason = "legal"
	AssetHistoryReasonOther      AssetHistoryReason = "other"
)

// DecisionReason is why a reviewer restricts an asset or post, when no moderation category says it.
type DecisionReason string

// Reasons for a reviewer's decision.
const (
	DecisionReasonFake       DecisionReason = "fake"
	DecisionReasonOffTopic   DecisionReason = "off-topic"
	DecisionReasonDuplicate  DecisionReason = "duplicate"
	DecisionReasonMisleading DecisionReason = "misleading"
	DecisionReasonLegal      DecisionReason = "legal"
	DecisionReasonOther      DecisionReason = "other"
)

// AssetHistoryActor is who did what an AssetHistoryEntry records.
type AssetHistoryActor struct {
	responseJSON
	// Type is ActorUser, ActorAPIKey, ActorAutomated or ActorSystem.
	Type ActorType `json:"type"`
	// ID is the user's or API key's ID; nil for ActorAutomated and ActorSystem.
	ID *string `json:"id"`
	// Name is a member's display name or the API key's name, as it was then; nil for
	// ActorAutomated and ActorSystem.
	Name *string `json:"name"`
}

// AssetModeration holds content-safety findings and the decision in force.
type AssetModeration struct {
	responseJSON
	// History is what happened to the asset's moderation, oldest first: the automated decision,
	// queue entries, reports, reviewer decisions and content removals. It lasts as long as the
	// asset and holds at most 500 entries; once full, reports and queue entries stop being added.
	History  []AssetHistoryEntry `json:"history"`
	Decision *ModerationDecision `json:"decision"`
	// DecidedBy is who made the decision in force: ModerationDeciderAutomated or
	// ModerationDeciderReviewer; nil while nothing has decided.
	DecidedBy *ModerationDecider `json:"decidedBy"`
	// FlaggedCategories are the categories the decision in force applies for: the reviewer's
	// categories when a reviewer's decision is in force, otherwise Automated.FlaggedCategories.
	FlaggedCategories []Category `json:"flaggedCategories"`
	// Masked is whether strong swear words in a text asset are hidden from the people it is shown
	// to; AssetContent.MaskedText has them replaced.
	Masked bool `json:"masked"`
	// Automated is what automated moderation decided; nil until it decides. A later applied
	// review takes precedence in Decision.
	Automated *AssetAutomatedModeration `json:"automated"`
	// Review is the latest reviewer's decision that applied, copied from its history entry; nil
	// until a reviewer's decision applies.
	Review *AssetReviewDecision `json:"review"`
	// PendingReview is the review the human review queue is waiting for, set with the automated
	// decision that joined the queue; nil when no review is waiting.
	PendingReview *AssetPendingReview `json:"pendingReview"`
	Regions       []RegionalDecision  `json:"regions"`
	// Raw is nil until moderation decides.
	Raw *ModerationRaw `json:"raw"`
	// Timeline is the audio or video asset's findings timeline, listed by
	// AssetsService.ListTimeline; nil for assets without one.
	Timeline *ModerationTimeline `json:"timeline"`
}

// ModerationDecider is who made the decision in force, the value of AssetModeration.DecidedBy.
type ModerationDecider string

const (
	ModerationDeciderAutomated ModerationDecider = "automated"
	ModerationDeciderReviewer  ModerationDecider = "reviewer"
)

// AssetAutomatedModeration is what automated moderation decided for an asset.
type AssetAutomatedModeration struct {
	responseJSON
	// Decision is the status automated moderation decided (ModerationDecisionAllowed,
	// ModerationDecisionLimited, ModerationDecisionAgeRestricted, ModerationDecisionBlocked or
	// ModerationDecisionPurged).
	Decision ModerationDecision `json:"decision"`
	// Source is what made the decision, one of the DecisionSource constants.
	Source *DecisionSource `json:"source"`
	// Policy is the policy that made the decision, as it was then.
	Policy *DecisionPolicy `json:"policy"`
	// Rule names the mandatory rule that decided the asset, when Source is
	// DecisionSourceMandatoryRule.
	Rule                *string                          `json:"rule"`
	ExplanationComplete *bool                            `json:"explanationComplete"`
	Categories          map[Category]CategoryPolicyScore `json:"categories"`
	// FlaggedCategories are the categories the automated decision applies for.
	FlaggedCategories []Category `json:"flaggedCategories"`
}

// AssetReviewDecision is a reviewer's decision that applied to an asset, as its history entry
// records it.
type AssetReviewDecision struct {
	responseJSON
	Decision   ModerationDecision `json:"decision"`
	Categories []Category         `json:"categories"`
	// Reason is why, when the reviewer gave a reason.
	Reason *DecisionReason `json:"reason,omitempty"`
	Note   *string         `json:"note"`
	// At is when the reviewer decided, in unix milliseconds.
	At       int64             `json:"at"`
	Actor    AssetHistoryActor `json:"actor"`
	ReviewID *string           `json:"reviewId"`
	// AppealID is set when the decision settled an appeal.
	AppealID *string `json:"appealId"`
}

// DecisionPolicy is the policy that made a decision: its ID, its revision then and, for a policy
// from a built-in preset, the preset release it used.
type DecisionPolicy struct {
	responseJSON
	ID       string `json:"id"`
	Revision int    `json:"revision"`
	// Preset is nil for a policy not made from a preset.
	Preset *DecisionPolicyPreset `json:"preset"`
}

// DecisionPolicyPreset is the built-in preset release a decision's policy used.
type DecisionPolicyPreset struct {
	responseJSON
	ID      PolicyPresetID `json:"id"`
	Version int            `json:"version"`
}

// AssetPendingReview is a review the human review queue is waiting for.
type AssetPendingReview struct {
	responseJSON
	// RequestedAt is when the asset joined the queue, in Unix milliseconds.
	RequestedAt int64 `json:"requestedAt"`
	// Reason is why the asset joined the queue: a PendingReviewReason constant,
	// such as PendingReviewReasonSampled, PendingReviewReasonUncertain or PendingReviewReasonPolicy.
	Reason PendingReviewReason `json:"reason"`
	// UncertainCategories are the categories that made the decision uncertain.
	UncertainCategories []Category `json:"uncertainCategories"`
}

// ModerationTimeline summarises an audio or video asset's findings timeline.
type ModerationTimeline struct {
	responseJSON
	// SegmentCount is the number of segments AssetsService.ListTimeline lists.
	SegmentCount int `json:"segmentCount"`
}

// ModerationRaw contains detection findings before policy evaluation.
type ModerationRaw struct {
	responseJSON
	Categories map[Category]CategoryResult `json:"categories"`
	// HashMatches are the hash list entries an image matched; empty when none did.
	HashMatches []HashMatch `json:"hashMatches"`
}

// HashMatchSource is where a hash match came from.
type HashMatchSource string

// HashMatchSourceHashList is the HashMatch.Source of a match against a project hash list.
const HashMatchSourceHashList HashMatchSource = "hash-list"

// HashMatch is a hash list entry an image matched.
type HashMatch struct {
	responseJSON
	// Source is where the matching hash came from, such as HashMatchSourceHashList.
	Source HashMatchSource `json:"source"`
	// HashListID is the matching hash list and HashListEntryID its matching entry.
	HashListID      string `json:"hashListId"`
	HashListEntryID string `json:"hashListEntryId"`
	// Distance is the number of bits that differ between the hashes; 0 is the same picture.
	Distance int `json:"distance"`
	// Action is what this match did: HashListActionBlock when it was close enough for a block
	// list to block, otherwise HashListActionFlag.
	Action HashListAction `json:"action"`
}

// AssetContent describes an asset's content: its format and properties, and whether CalmLens
// holds it.
type AssetContent struct {
	responseJSON
	// Status is one of the ContentStatus constants.
	Status ContentStatus `json:"status"`
	// RemovalReason is why the content was removed (a ContentRemovalReason constant); nil
	// while the content is held.
	RemovalReason *ContentRemovalReason `json:"removalReason"`
	// UpdatedAt is when Status last changed, in unix milliseconds.
	UpdatedAt  *int64      `json:"updatedAt"`
	SafetyHold *SafetyHold `json:"safetyHold"`
	// Format is the MIME type of the content.
	Format *string `json:"format"`
	// Extension is the file extension of the content.
	Extension   *string    `json:"extension"`
	SizeInBytes *int64     `json:"sizeInBytes"`
	Checksums   *Checksums `json:"checksums"`
	// Width and Height are the uploaded file's size in pixels, for images and video; nil when
	// unknown or not applicable.
	Width  *int `json:"width"`
	Height *int `json:"height"`
	// DurationSeconds is the length of audio or video; nil when unknown or not applicable.
	DurationSeconds *float64 `json:"durationSeconds"`
	// PageCount is the number of pages or slides in a document; nil when unknown or not applicable.
	PageCount *int `json:"pageCount"`
	// PerceptualHash matches visually similar images, for image assets.
	PerceptualHash *string `json:"perceptualHash"`
	// PerceptualHashQuality is how much detail PerceptualHash captured, from 0 to 100. Hashes
	// below 50 come from flat or featureless images and match less reliably.
	PerceptualHashQuality *int `json:"perceptualHashQuality"`
	// Metadata is the metadata embedded in an uploaded image, such as its capture time, camera
	// and software. It is read-only and separate from the asset's own Metadata; nil when the
	// image declares none, for other asset types, once the content is removed and while the
	// asset is held.
	Metadata      *FileMetadata  `json:"metadata"`
	ExtractedText *ExtractedText `json:"extractedText"`
	// MaskedText is the text to show other people, with each masked word replaced with ****;
	// ExtractedText keeps the original. It is nil when nothing is masked.
	MaskedText *string `json:"maskedText"`
	// Rendered is the displayable file CalmLens serves at ResourceRendered; nil when the asset
	// has none (yet), once the content is removed and while a safety hold is on.
	Rendered *AssetRendered `json:"rendered"`
	// HLS is the adaptive stream of video or audio asked for, which CalmLens serves at
	// ResourceHLS and the embed page plays once its Status is ready. Nil when none was asked for,
	// once the content is removed, while a hold is on and while the asset is blocked with no stream
	// prepared.
	HLS *AssetHls `json:"hls"`
	// Captions are captions of the speech in audio or video, made from the transcript moderation
	// makes, which CalmLens serves as WebVTT at ResourceCaptions. Nil when there is no speech to
	// caption, when the content isn't kept, once it is removed and while the asset is held.
	Captions *AssetCaptions `json:"captions"`
	// Preview is the still image CalmLens serves at ResourcePreview; nil when the asset has none
	// (yet), once the content is removed and while a safety hold is on.
	Preview *AssetPreview `json:"preview"`
}

// AssetRenderedKind is what kind of file AssetRendered is.
type AssetRenderedKind string

// AssetRendered kinds.
const (
	AssetRenderedKindImage AssetRenderedKind = "image"
	AssetRenderedKindPDF   AssetRenderedKind = "pdf"
	AssetRenderedKindVideo AssetRenderedKind = "video"
	AssetRenderedKindAudio AssetRenderedKind = "audio"
)

// AssetRendered is the displayable file CalmLens serves for an asset: an image (an uploaded
// image or a website's screenshot), a PDF (a document or presentation), or browser-safe video or
// audio.
type AssetRendered struct {
	responseJSON
	// Kind is one of the AssetRenderedKind constants.
	Kind AssetRenderedKind `json:"kind"`
	// Format is the MIME type of the rendered file.
	Format string `json:"format"`
	// Width and Height are in pixels, when known.
	Width  *int `json:"width"`
	Height *int `json:"height"`
	// Peaks are an audio waveform's normalised peak levels, for rendered audio.
	Peaks []float64 `json:"peaks,omitempty"`
}

// AssetHls is the adaptive (HLS) stream of audio or video asked for, with fragmented MP4 (CMAF)
// segments, served at ResourceHLS once it is ready.
type AssetHls struct {
	responseJSON
	// Status is preparing until the stream is saved, ready once Renditions lists it, and
	// unavailable when it won't be prepared: see Reason.
	Status HLSStatus `json:"status"`
	// Reason says why an unavailable stream isn't prepared: allowance-used, billing-required,
	// spend-limit, processing-failed or content-not-kept. Nil otherwise.
	Reason *HLSReason `json:"reason"`
	// Renditions lists every rendition, video from the largest down, then audio; empty until the
	// stream is ready.
	Renditions []AssetHlsRendition `json:"renditions"`
}

// AssetCaptions are captions of the speech in audio or video, served as WebVTT at
// ResourceCaptions.
type AssetCaptions struct {
	responseJSON
	// Language is the spoken language as a BCP 47 code, such as "en", when it was detected;
	// otherwise nil.
	Language *string `json:"language"`
}

// AssetHlsRenditionKind is what an AssetHlsRendition carries.
type AssetHlsRenditionKind string

// AssetHlsRendition kinds.
const (
	// AssetHlsRenditionKindVideo is a picture size; video renditions carry no sound and play with
	// the audio rendition.
	AssetHlsRenditionKindVideo AssetHlsRenditionKind = "video"
	AssetHlsRenditionKindAudio AssetHlsRenditionKind = "audio"
)

// AssetHlsRendition is one rendition of the adaptive stream, as the HLS master playlist lists it.
type AssetHlsRendition struct {
	responseJSON
	// Kind is one of the AssetHlsRenditionKind constants.
	Kind AssetHlsRenditionKind `json:"kind"`
	// Width and Height are the picture size in pixels; nil for audio.
	Width  *int `json:"width"`
	Height *int `json:"height"`
	// Bandwidth is the peak bit rate in bits per second, counting the audio a video rendition
	// plays with.
	Bandwidth int `json:"bandwidth"`
	// Codecs are the rendition's codecs as RFC 6381 names, such as "avc1.64001f".
	Codecs string `json:"codecs"`
}

// AssetPreview is the still image that stands for an asset: the image itself, a document's
// first page or slide, a website's first screen, a video's poster frame or an audio waveform.
type AssetPreview struct {
	responseJSON
	// Width and Height are in pixels, when known.
	Width  *int `json:"width"`
	Height *int `json:"height"`
	// Thumbhash is a ThumbHash placeholder to render while the preview loads; nil until
	// processing makes it.
	Thumbhash *string `json:"thumbhash"`
	// AverageColor is the preview's average colour; nil until processing makes it.
	AverageColor *string `json:"averageColor"`
}

// Checksums holds digests of the uploaded content. Each is nil when not computed.
type Checksums struct {
	responseJSON
	MD5    *string `json:"md5,omitempty"`
	SHA1   *string `json:"sha1,omitempty"`
	SHA256 *string `json:"sha256,omitempty"`
	SHA384 *string `json:"sha384,omitempty"`
	SHA512 *string `json:"sha512,omitempty"`
}

// SafetyHoldReason is why content is held.
type SafetyHoldReason string

// SafetyHoldReasonSuspectedIllegalContent is the SafetyHold.Reason for suspected illegal
// content.
const SafetyHoldReasonSuspectedIllegalContent SafetyHoldReason = "suspected-illegal-content"

// SafetyHold is a delivery restriction for suspected illegal content. Held content cannot be
// viewed, changed or deleted through normal asset operations.
type SafetyHold struct {
	responseJSON
	// PlacedAt is when the hold was placed, in unix milliseconds.
	PlacedAt int64            `json:"placedAt"`
	Reason   SafetyHoldReason `json:"reason"`
	// DisposedAt is when the held content was disposed of, in unix milliseconds.
	DisposedAt *int64 `json:"disposedAt,omitempty"`
}

// ExtractedTextType is the form of an asset's extracted text.
type ExtractedTextType string

// ExtractedText types.
const (
	// ExtractedTextString is small text stored inline in Content.
	ExtractedTextString ExtractedTextType = "string"
	// ExtractedTextDocument is larger text stored separately under ID.
	ExtractedTextDocument ExtractedTextType = "document"
)

// ExtractedText is the text extracted from an asset: Content is set for ExtractedTextString
// and ID for ExtractedTextDocument.
type ExtractedText struct {
	responseJSON
	Type    ExtractedTextType `json:"type"`
	Content *string           `json:"content,omitempty"`
	ID      *string           `json:"id,omitempty"`
}

// FileMetadata is the descriptive metadata embedded in an uploaded image. Each text field is
// nil when the file doesn't record it.
type FileMetadata struct {
	responseJSON
	// CapturedAt is when the picture was taken, as the file records it: an ISO 8601 date and
	// time, such as "2026-05-01T12:30:00+01:00". It includes the UTC offset only when the file
	// records one; without it, the time is the camera's local time.
	CapturedAt *string `json:"capturedAt"`
	// CameraMake is the camera manufacturer, such as "Canon".
	CameraMake *string `json:"cameraMake"`
	// CameraModel is the camera or phone model, such as "EOS R5".
	CameraModel *string `json:"cameraModel"`
	// LensModel is the lens model.
	LensModel *string `json:"lensModel"`
	// Software is the software that created or last edited the file.
	Software *string `json:"software"`
	// Creator is the creator or artist the file names. It is sensitive, so it is recorded only when
	// StoreSensitiveMetadata is on.
	Creator *string `json:"creator"`
	// Copyright is the copyright notice the file declares.
	Copyright *string `json:"copyright"`
	// DigitalSourceType is the IPTC digital source type the file declares, such as
	// "digitalCapture" for a camera photo or "trainedAlgorithmicMedia" for generated media.
	// Files can declare any value, so treat it as a claim.
	DigitalSourceType *string `json:"digitalSourceType"`
	// ContainsLocation is whether the uploaded file embedded GPS coordinates, whatever
	// StoreSensitiveMetadata is set to.
	ContainsLocation bool `json:"containsLocation"`
	// Location is where the picture was taken, from its GPS coordinates. It is sensitive, so it is
	// recorded only when StoreSensitiveMetadata is on; nil otherwise.
	Location *FileMetadataLocation `json:"location"`
}

// FileMetadataLocation is a GPS position in decimal degrees.
type FileMetadataLocation struct {
	responseJSON
	// Latitude is from -90 to 90.
	Latitude float64 `json:"latitude"`
	// Longitude is from -180 to 180.
	Longitude float64 `json:"longitude"`
}

// ProcessingOptions changes how one upload is processed. Unset (nil) fields are omitted
// from the request and use the project defaults.
type ProcessingOptions struct {
	responseJSON
	// RetainContent overrides whether content is kept after processing.
	// When nil, it inherits the uploader or project setting.
	RetainContent *bool `json:"retainContent,omitempty"`
	// StoreSensitiveMetadata overrides the project's storeSensitiveMetadata setting for this
	// upload. When false, embedded image metadata (EXIF, XMP and IPTC) is removed from the file
	// before it is stored, and Content.Metadata leaves out the creator and location. When true, the
	// image is stored as uploaded.
	StoreSensitiveMetadata *bool `json:"storeSensitiveMetadata,omitempty"`
	// DetectRepeats counts this upload towards the project's repeated content signal, which
	// watches or gives a strike to an author who sends the same or near-identical content again
	// and again. Off unless true; needs an author ID.
	DetectRepeats *bool `json:"detectRepeats,omitempty"`
	// Features chooses optional analyses. Link detection runs unless turned off here; every other
	// feature is off unless enabled here.
	Features *ProcessingFeatures `json:"features,omitempty"`
}

// ProcessingFeatures holds the optional analyses to run, keyed by feature. A nil feature is
// not sent and keeps its default: link detection runs, the others stay off.
type ProcessingFeatures struct {
	responseJSON
	// OCR stores extracted text on the image asset and adds text moderation.
	OCR *OCRFeatureOptions `json:"ocr,omitempty"`
	// PersonDetection (preview) locates people; results are in AssetClassification.PersonDetection.
	PersonDetection *PersonDetectionFeatureOptions `json:"personDetection,omitempty"`
	// FaceDetection (preview) locates faces; results are in AssetClassification.FaceDetection.
	FaceDetection *FaceDetectionFeatureOptions `json:"faceDetection,omitempty"`
	// LinkDetection finds QR codes and web links in images (free), and moderates QR code text.
	// It runs unless set with Enabled false; results are in AssetClassification.LinkDetection.
	// With OCR on, links in the extracted text are listed too.
	LinkDetection *LinkDetectionFeatureOptions `json:"linkDetection,omitempty"`
	// Streaming prepares an adaptive (HLS) stream of audio or video once it is decided
	// and made browser-safe, served at ResourceHLS and played by ResourceEmbed. It needs
	// RetainContent and is billed per started minute of media. Left nil, the
	// project's streaming setting decides; Enabled false turns it off for this upload.
	Streaming *StreamingFeatureOptions `json:"streaming,omitempty"`
	// AutoTagging (preview) describes the asset with AutoTags and an AltText caption once it is
	// allowed, limited or age-restricted. It needs RetainContent and never changes the moderation
	// decision. Left nil, the project's automatic tagging setting decides; Enabled false turns it
	// off for this upload.
	AutoTagging *AutoTaggingFeatureOptions `json:"autoTagging,omitempty"`
}

// AutoTaggingFeatureOptions configures automatic tagging (preview).
type AutoTaggingFeatureOptions struct {
	responseJSON
	Enabled bool `json:"enabled"`
}

// StreamMaxResolution is the highest resolution rung an adaptive video stream encodes.
type StreamMaxResolution string

// Values of StreamMaxResolution.
const (
	// StreamMaxResolution1080p caps adaptive video streams at 1080p.
	StreamMaxResolution1080p StreamMaxResolution = "1080p"
	// StreamMaxResolution1440p caps adaptive video streams at 1440p.
	StreamMaxResolution1440p StreamMaxResolution = "1440p"
	// StreamMaxResolution2160p caps adaptive video streams at 2160p.
	StreamMaxResolution2160p StreamMaxResolution = "2160p"
)

// StreamingFeatureOptions configures streaming.
type StreamingFeatureOptions struct {
	responseJSON
	Enabled bool `json:"enabled"`
	// MaxResolution caps the adaptive video stream at 1080p, 1440p or 2160p. Left empty,
	// the project's StreamingMaxResolution setting decides (default 2160p).
	MaxResolution StreamMaxResolution `json:"maxResolution,omitempty"`
}

// OCRFeatureOptions configures OCR.
type OCRFeatureOptions struct {
	responseJSON
	Enabled bool `json:"enabled"`
}

// PersonDetectionFeatureOptions configures person detection (preview).
type PersonDetectionFeatureOptions struct {
	responseJSON
	Enabled bool `json:"enabled"`
}

// LinkDetectionFeatureOptions configures link detection.
type LinkDetectionFeatureOptions struct {
	responseJSON
	Enabled bool `json:"enabled"`
}

// FaceDetectionFeatureOptions configures face detection (preview).
type FaceDetectionFeatureOptions struct {
	responseJSON
	Enabled bool `json:"enabled"`
	// AgeEstimation also estimates an age range for each face (default false).
	AgeEstimation *bool `json:"ageEstimation,omitempty"`
	// Require is a face rule for the upload: an image that doesn't meet it keeps its moderation
	// decision but isn't delivered. It applies to uploads and uploader definitions;
	// AssetsService.ClassifyFeatures doesn't accept it.
	Require *FaceRequirement `json:"require,omitempty"`
}

// FaceRequirement is how many faces an uploaded image must show. Set Min, Max or both, each from
// 0 to 100.
type FaceRequirement struct {
	responseJSON
	Min *int `json:"min,omitempty"`
	Max *int `json:"max,omitempty"`
	// IfNotEvaluated applies when faces can't be detected (default FaceRequirementRefuse).
	IfNotEvaluated FaceRequirementFallback `json:"ifNotEvaluated,omitempty"`
}

// FaceRequirementFallback is what a face rule does when faces can't be detected.
type FaceRequirementFallback string

// Values of FaceRequirementFallback.
const (
	// FaceRequirementRefuse counts the rule as not met.
	FaceRequirementRefuse FaceRequirementFallback = "refuse"
	// FaceRequirementAccept counts the rule as met.
	FaceRequirementAccept FaceRequirementFallback = "accept"
)

// RequirementStatus is whether an asset met its upload's rule.
type RequirementStatus string

// Values of RequirementStatus.
const (
	RequirementMet    RequirementStatus = "met"
	RequirementNotMet RequirementStatus = "not-met"
)

// UnmetReason is why an asset didn't meet its upload's rule.
type UnmetReason string

// Values of UnmetReason.
const (
	UnmetReasonTooFew       UnmetReason = "too-few"
	UnmetReasonTooMany      UnmetReason = "too-many"
	UnmetReasonNotEvaluated UnmetReason = "not-evaluated"
)

// ProcessingOptionsPatch updates an uploader's processing options in a PATCH request; Null clears
// a field back to its default.
type ProcessingOptionsPatch struct {
	RetainContent          Patch[bool]
	StoreSensitiveMetadata Patch[bool]
	DetectRepeats          Patch[bool]
	Features               Patch[ProcessingFeaturesPatch]
}

// MarshalJSON encodes only the fields that are set.
func (p ProcessingOptionsPatch) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	p.RetainContent.put(body, "retainContent")
	p.StoreSensitiveMetadata.put(body, "storeSensitiveMetadata")
	p.DetectRepeats.put(body, "detectRepeats")
	p.Features.put(body, "features")
	return json.Marshal(body)
}

// ProcessingFeaturesPatch updates individual processing features in a PATCH request; Null clears
// a feature back to its default.
type ProcessingFeaturesPatch struct {
	OCR             Patch[OCRFeatureOptions]
	PersonDetection Patch[PersonDetectionFeatureOptions]
	FaceDetection   Patch[FaceDetectionFeatureOptions]
	LinkDetection   Patch[LinkDetectionFeatureOptions]
	Streaming       Patch[StreamingFeatureOptions]
	AutoTagging     Patch[AutoTaggingFeatureOptions]
}

// MarshalJSON encodes only the fields that are set.
func (p ProcessingFeaturesPatch) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	p.OCR.put(body, "ocr")
	p.PersonDetection.put(body, "personDetection")
	p.FaceDetection.put(body, "faceDetection")
	p.LinkDetection.put(body, "linkDetection")
	p.Streaming.put(body, "streaming")
	p.AutoTagging.put(body, "autoTagging")
	return json.Marshal(body)
}

// CategoryPolicyScore is how strongly a category meets the policy, from 0 to 1, and the action
// the policy takes: allow, limit, age-restrict, block or purge.
type CategoryPolicyScore struct {
	responseJSON
	Score    float64                         `json:"score"`
	Action   ModerationAction                `json:"action"`
	Source   *CategoryPolicySource           `json:"source,omitempty"`
	Settings *CategoryPolicySettingsSnapshot `json:"settings,omitempty"`
	// Review is set when the category's action or a rule that applied sends the content for human
	// review.
	Review bool `json:"review,omitempty"`
}

// CategoryPolicySource identifies the deciding rules, or that the policy score stayed below 50%.
type CategoryPolicySource struct {
	responseJSON
	// Kind is "allowance", "restriction", "default" or "below-threshold".
	Kind CategoryPolicySourceKind `json:"kind"`
	// Indexes are the deciding allowance or restriction rules, the decisive rule first; empty
	// for the other kinds.
	Indexes []int `json:"indexes,omitempty"`
	// ConditionScore is the evidence that triggered the deciding rules, from 0 to 1: a
	// restriction's same-content presence or the allowances' coverage. A rule with unless
	// qualifiers, or several when qualifiers, is assessed as a whole, so its qualifiers can be
	// missing from Raw. Nil for the other kinds.
	ConditionScore *float64 `json:"conditionScore,omitempty"`
}

// PolicyRuleSnapshot records a rule in force when the asset was decided.
type PolicyRuleSnapshot struct {
	responseJSON
	Name   string           `json:"name,omitempty"`
	When   []Qualifier      `json:"when"`
	Unless []Qualifier      `json:"unless,omitempty"`
	Action ModerationAction `json:"action"`
	// Review is whether matching content also joins the human review queue, whatever the action
	// does with it meanwhile. Nil is the default, off.
	Review *bool `json:"review,omitempty"`
}

// CategoryPolicySettingsSnapshot preserves settings independently of later policy edits.
type CategoryPolicySettingsSnapshot struct {
	responseJSON
	// Action is the category's default action.
	Action       ModerationAction     `json:"action"`
	Allowances   []PolicyRuleSnapshot `json:"allowances"`
	Restrictions []PolicyRuleSnapshot `json:"restrictions"`
	// Review is whether content also joined the human review queue when the category's own action
	// applied.
	Review *bool `json:"review,omitempty"`
}

// DecisionSource is what decided an asset's moderation status.
type DecisionSource string

// Values of AssetAutomatedModeration.Source.
const (
	DecisionSourcePolicy   DecisionSource = "policy"
	DecisionSourceChildren DecisionSource = "children"
	// DecisionSourceHashList is a block from a hash list match.
	DecisionSourceHashList      DecisionSource = "hash-list"
	DecisionSourceMandatoryRule DecisionSource = "mandatory-rule"
)

// RegionalDecision records a stricter outcome in a served jurisdiction.
type RegionalDecision struct {
	responseJSON
	Region Region `json:"region"`
	// Status is the asset's status for viewers in Region: ModerationStatusLimited,
	// ModerationStatusAgeRestricted, ModerationStatusBlocked or ModerationStatusPurged.
	Status   ModerationDecision `json:"status"`
	Rule     string             `json:"rule"`
	Category Category           `json:"category,omitempty"`
}

// ProcessingFeatureResults holds the results of optional processing features, keyed by feature.
// A feature that wasn't requested is nil.
type ProcessingFeatureResults struct {
	PersonDetection      *PersonDetectionResult      `json:"personDetection,omitempty"`
	FaceDetection        *FaceDetectionResult        `json:"faceDetection,omitempty"`
	LinkDetection        *LinkDetectionResult        `json:"linkDetection,omitempty"`
	AIGeneratedDetection *AIGeneratedDetectionResult `json:"aiGeneratedDetection,omitempty"`
}

// LinkDetectionResult is the result of link detection.
type LinkDetectionResult struct {
	responseJSON
	// Status is ResultEvaluated or ResultNotEvaluated; other values may be added.
	Status ResultStatus `json:"status"`
	// Reason explains a ResultNotEvaluated result: ReasonNotSupported, ReasonUnavailable or ReasonInChildren.
	Reason  ResultReason     `json:"reason,omitempty"`
	QRCodes []DetectedQRCode `json:"qrCodes,omitempty"`
	Links   []DetectedLink   `json:"links,omitempty"`
}

// DetectedQRCode is a decoded QR code.
type DetectedQRCode struct {
	responseJSON
	// Value is the text the QR code holds, such as a URL.
	Value string      `json:"value"`
	Box   BoundingBox `json:"box"`
}

// DetectedLink is a web link found in text or an image.
type DetectedLink struct {
	responseJSON
	// URL is the link, with https:// added when the content left it out.
	URL string `json:"url"`
	// Source is "qr-code" or "text" (found in text or OCR-extracted image text).
	Source DetectedLinkSource `json:"source"`
}

// AIGeneratedDetectionResult is what an image's provenance metadata says about AI use.
type AIGeneratedDetectionResult struct {
	responseJSON
	// Status is ResultEvaluated or ResultNotEvaluated; other values may be added.
	Status string `json:"status"`
	// Reason explains a ResultNotEvaluated result: ReasonNotSupported, ReasonUnavailable or ReasonInChildren.
	Reason string `json:"reason,omitempty"`
	// Provenance is "ai-generated", "ai-edited" or "unknown" (no AI provenance in the file,
	// which does not mean a person made it).
	Provenance string             `json:"provenance,omitempty"`
	Signals    []ProvenanceSignal `json:"signals,omitempty"`
}

// ProvenanceSignal is provenance metadata found in an image file.
type ProvenanceSignal struct {
	responseJSON
	// Kind is "c2pa", "iptc-digital-source-type" or "generator-metadata".
	Kind string `json:"kind"`
	// Value is what it says, such as the digital source type or the generator's name.
	Value string `json:"value"`
}

// TextRegion is where OCR found text in an image.
type TextRegion struct {
	responseJSON
	Box BoundingBox `json:"box"`
	// PersonalInformation reports whether the region is personal information, such as an email
	// address, phone number or card number, rather than a paragraph of text.
	PersonalInformation bool `json:"personalInformation"`
}

// PersonDetectionResult is the result of person detection (preview).
type PersonDetectionResult struct {
	responseJSON
	// Status is ResultEvaluated or ResultNotEvaluated; other values may be added.
	Status ResultStatus `json:"status"`
	// Reason explains a ResultNotEvaluated result: ReasonNotSupported, ReasonUnavailable or ReasonInChildren.
	Reason ResultReason     `json:"reason,omitempty"`
	People []DetectedPerson `json:"people,omitempty"`
}

// FaceDetectionResult is the result of face detection (preview).
type FaceDetectionResult struct {
	responseJSON
	// Status is ResultEvaluated or ResultNotEvaluated; other values may be added.
	Status ResultStatus `json:"status"`
	// Reason explains a ResultNotEvaluated result: ReasonNotSupported, ReasonUnavailable or ReasonInChildren.
	Reason ResultReason   `json:"reason,omitempty"`
	Faces  []DetectedFace `json:"faces,omitempty"`
	// Requirement is how the image compares with its upload's face rule, empty without one.
	Requirement RequirementStatus `json:"requirement,omitempty"`
	// UnmetReason is set when Requirement is RequirementNotMet.
	UnmetReason UnmetReason `json:"unmetReason,omitempty"`
}

// DetectedPerson is a person located in an image.
type DetectedPerson struct {
	responseJSON
	Box BoundingBox `json:"box"`
	// Confidence is the detection confidence from 0 to 1.
	Confidence float64 `json:"confidence"`
}

// DetectedFace is a face located in an image.
type DetectedFace struct {
	responseJSON
	Box BoundingBox `json:"box"`
	// Confidence is the detection confidence from 0 to 1.
	Confidence float64 `json:"confidence"`
	// AgeRange is set when the request asked for age estimation.
	AgeRange *AgeRange `json:"ageRange,omitempty"`
}

// BoundingBox is a position and size as fractions of the image width and height, from 0 to 1.
type BoundingBox struct {
	responseJSON
	Left   float64 `json:"left"`
	Top    float64 `json:"top"`
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

// AgeRange is an estimated age range in years. Estimates can be off by several years.
type AgeRange struct {
	responseJSON
	Low  int `json:"low"`
	High int `json:"high"`
}

// SegmentSource is the kind of media a segment classifies.
type SegmentSource string

// Media segment sources.
const (
	SegmentSourceFrame     SegmentSource = "frame"
	SegmentSourceSpeech    SegmentSource = "speech"
	SegmentSourceFrameText SegmentSource = "frame-text"
	SegmentSourceClip      SegmentSource = "clip"
)

// MediaClassificationSegment is one analysed time range of audio or video.
type MediaClassificationSegment struct {
	responseJSON
	// Source is one of the SegmentSource constants.
	Source       SegmentSource               `json:"source"`
	StartSeconds float64                     `json:"startSeconds"`
	EndSeconds   float64                     `json:"endSeconds"`
	Categories   map[Category]CategoryResult `json:"categories"`
}

// Category is a moderation category.
type Category string

// Moderation categories, the keys of ModerationRaw.Categories.
const (
	CategoryPersonalInformation Category = "personal-information"
	CategoryProfanity           Category = "profanity"
	CategorySexual              Category = "sexual"
	CategoryViolence            Category = "violence"
	CategorySelfHarm            Category = "self-harm"
	CategoryHarassment          Category = "harassment"
	CategoryHate                Category = "hate"
	CategoryCriminalActivity    Category = "criminal-activity"
	CategorySpam                Category = "spam"
	CategoryAISafety            Category = "ai-safety"
)

// ResultStatus is whether a result was evaluated.
type ResultStatus string

// Result status values of categories, qualifiers and processing features.
const (
	ResultEvaluated    ResultStatus = "evaluated"
	ResultPartial      ResultStatus = "partial"
	ResultNotEvaluated ResultStatus = "not-evaluated"
)

// ResultReason is why a result was not evaluated.
type ResultReason string

// Reasons for a ResultNotEvaluated result.
const (
	// ReasonNotSupported means this processing path cannot assess the signal.
	ReasonNotSupported ResultReason = "not-supported"
	// ReasonUnavailable means assessment was attempted but produced no usable result.
	ReasonUnavailable ResultReason = "unavailable"
	// ReasonInChildren means a processing feature ran on a document's or website's images, each a
	// child asset with its own result: list them with Assets.ListChildren.
	ReasonInChildren ResultReason = "in-children"
)

// Likelihood is how likely content matches a category or qualifier.
type Likelihood string

// Likelihood values, from least to most likely.
const (
	LikelihoodVeryUnlikely Likelihood = "very-unlikely"
	LikelihoodUnlikely     Likelihood = "unlikely"
	LikelihoodPossible     Likelihood = "possible"
	LikelihoodLikely       Likelihood = "likely"
	LikelihoodVeryLikely   Likelihood = "very-likely"
)

// CategoryResult is the result for one moderation category.
type CategoryResult struct {
	responseJSON
	// Status is ResultEvaluated, ResultPartial or ResultNotEvaluated; other values may be added.
	Status ResultStatus `json:"status"`
	// Score is nil when coverage is unknown; never treat absence as a safe zero.
	Score *float64 `json:"score"`
	// Likelihood is one of the Likelihood constants; empty when not evaluated.
	Likelihood Likelihood `json:"likelihood,omitempty"`
	// Reason explains a ResultNotEvaluated result: ReasonNotSupported or ReasonUnavailable.
	Reason ResultReason `json:"reason,omitempty"`
	// Qualifiers holds results for the category's qualifiers, keyed by a Qualifier constant.
	Qualifiers map[Qualifier]QualifierResult `json:"qualifiers"`
}

// QualifierResult is the result for one qualifier of a category, such as QualifierSexualNudity.
type QualifierResult struct {
	responseJSON
	// Status is ResultEvaluated or ResultNotEvaluated; other values may be added.
	Status ResultStatus `json:"status"`
	// SomeScore is the confidence that some of the content is this qualifier, from 0 to 1; nil
	// when not evaluated.
	SomeScore *float64 `json:"someScore,omitempty"`
	// AllScore is the confidence that the content is only this qualifier, from 0 to 1. It
	// never exceeds SomeScore.
	AllScore *float64 `json:"allScore,omitempty"`
	// Likelihood is one of the Likelihood constants; empty when not evaluated.
	Likelihood Likelihood `json:"likelihood,omitempty"`
	// Reason explains a ResultNotEvaluated result: ReasonNotSupported or ReasonUnavailable.
	Reason ResultReason `json:"reason,omitempty"`
}

// ListAssetsOptions selects a page of assets. Cursor is the previous page's NextCursor; PageSize
// is 1 to 100 (0 for the API's default of 50). Sort is a comma-separated list of "createdAt" and
// "id", each descending when prefixed with "-" (the default is "-createdAt"). Filter is an RSQL
// expression over the asset's fields, with nested fields by path, such as
// "classification.moderation.decision==allowed;folderId==fldr_…"; "folderId==null" selects assets
// at the root.
type ListAssetsOptions struct {
	Cursor   string  `json:"cursor,omitempty"`
	PageSize int     `json:"pageSize,omitempty"`
	Sort     string  `json:"sort,omitempty"`
	Filter   *string `json:"filter,omitempty"`
	// Trashed lists only the assets in the project's trash; otherwise they are left out.
	Trashed bool `json:"trashed,omitempty"`
	// UploaderID lists only the assets uploaded through this uploader.
	UploaderID string `json:"uploaderId,omitempty"`
	// FolderID lists only the assets inside this folder (and its subfolders).
	FolderID string `json:"folderId,omitempty"`
	// Accept limits results to these file types, comma-separated (e.g. "image,video/mp4,.pdf"): asset
	// types, MIME types or extensions.
	Accept string `json:"accept,omitempty"`
	Params `json:"-"`
}

// AssetPage is one page of assets. NextCursor is nil on the last page.
type AssetPage struct {
	responseJSON
	Items      []Asset `json:"items"`
	HasMore    bool    `json:"hasMore"`
	NextCursor *string `json:"nextCursor"`
	APIResource
}

// AssetIDOptions identifies an asset.
type AssetIDOptions struct {
	AssetID string
	Params  `json:"-"`
}

// DetectionFeatures are the optional analyses available after upload.
type DetectionFeatures struct {
	PersonDetection *PersonDetectionFeatureOptions `json:"personDetection,omitempty"`
	FaceDetection   *FaceDetectionFeatureOptions   `json:"faceDetection,omitempty"`
}

// ClassifyFeaturesOptions requests person detection, face detection or both.
type ClassifyFeaturesOptions struct {
	AssetID  string            `json:"assetId"`
	Features DetectionFeatures `json:"features"`
	Params   `json:"-"`
}

// DeleteAssetOptions identifies the asset AssetsService.Delete deletes.
type DeleteAssetOptions struct {
	AssetID string
	// Permanent deletes the asset for good at once, from the trash or not, instead of moving it
	// into the project's trash. It needs the assets:trash permission too.
	Permanent bool `json:"permanent,omitempty"`
	Params    `json:"-"`
}

// RetrieveAssetOptions identifies the asset AssetsService.Retrieve returns. WaitFor
// AssetWaitForDecision holds the response until the asset is settled (Classification.Status
// completed or failed), or until WaitTimeout (the API takes 1 to MaxAssetWaitTimeout seconds;
// 0 for the API's default of 30) have passed, when it returns the asset as it then is.
type RetrieveAssetOptions struct {
	AssetID string
	WaitFor AssetWaitFor `json:"waitFor,omitempty"`
	// WaitTimeout is the server hold. Use whole seconds from 1s to 30s, or zero for the default.
	WaitTimeout time.Duration `json:"waitTimeout,omitempty"`
	// IncludeTrashed also returns the asset while it is in the project's trash, with its
	// TrashedAt. It needs the assets:trash permission. Otherwise a trashed asset is
	// CodeAssetNotFound, as if deleted.
	IncludeTrashed bool `json:"includeTrashed,omitempty"`
	Params         `json:"-"`
}

// AssetWaitFor is what AssetsService.Retrieve waits for.
type AssetWaitFor string

// AssetWaitForDecision waits for the asset's decision.
const AssetWaitForDecision AssetWaitFor = "decision"

// MaxAssetWaitTimeout is the longest RetrieveAssetOptions.WaitTimeout in seconds the API accepts.
const MaxAssetWaitTimeout = 30

// RetrieveAssetByExternalIDOptions selects the asset AssetsService.RetrieveByExternalID returns.
type RetrieveAssetByExternalIDOptions struct {
	// ExternalID is the externalId the asset was uploaded or updated with.
	ExternalID string
	Params     `json:"-"`
}

// RequestAssetReviewOptions sends an asset to the human review queue with
// AssetsService.RequestReview. Note, when not empty, is shown to reviewers: 1 to 1499 characters
// after trimming.
type RequestAssetReviewOptions struct {
	AssetID string `json:"-"`
	Note    string `json:"note,omitempty"`
	// ReporterID is your identifier for who reported the asset, up to 256 characters, kept with
	// the report in the asset's history. CalmLens never looks it up: use an opaque ID, not
	// personal data.
	ReporterID string `json:"reporterId,omitempty"`
	Params     `json:"-"`
}

// AssetReviewRequest is an asset's review in the human review queue, as
// AssetsService.RequestReview returns it.
type AssetReviewRequest struct {
	responseJSON
	// ID is the review's ID, such as "rev_…".
	ID string `json:"id"`
	// AssetID is the reviewed asset.
	AssetID string `json:"assetId"`
	// Reason is why the asset waits for the review: PendingReviewReasonReported for a request,
	// or the reason of the sampled or uncertain review already waiting.
	Reason PendingReviewReason `json:"reason"`
	// Status is ReviewRequestStatusPending until a reviewer decides, then
	// ReviewRequestStatusCompleted.
	Status ReviewRequestStatus `json:"status"`
	// Note is the request's note, or nil without one.
	Note *string `json:"note"`
	// CreatedAt is when the review was requested, in Unix milliseconds.
	CreatedAt int64 `json:"createdAt"`
	APIResource
}

// ReviewRequestStatus is whether a review in the human review queue has been decided.
type ReviewRequestStatus string

const (
	// ReviewRequestStatusPending is a review waiting for a reviewer.
	ReviewRequestStatusPending ReviewRequestStatus = "pending"
	// ReviewRequestStatusCompleted is a review a reviewer has decided.
	ReviewRequestStatusCompleted ReviewRequestStatus = "completed"
)

// DecideAssetOptions records a reviewer's decision with AssetsService.Decide. Decision is
// ModerationDecisionAllowed, ...Limited, ...AgeRestricted, ...Blocked or ...Purged; Note (1 to
// 1499 characters after trimming) says why and joins the asset's review history. Purging
// permanently deletes the stored content, so it needs ConfirmPurge.
type DecideAssetOptions struct {
	AssetID  string             `json:"-"`
	Decision ModerationDecision `json:"decision"`
	Note     string             `json:"note"`
	// Categories are those the reviewer says the asset breaks, each at most once. They are kept
	// in the asset's history and sent as the decision event's reviewer-categories fact.
	Categories []Category `json:"categories,omitempty"`
	// Reason is why, when no category says it.
	Reason       DecisionReason `json:"reason,omitempty"`
	ConfirmPurge bool           `json:"confirmPurge,omitempty"`
	Params       `json:"-"`
}

// WaitForDecisionOptions selects the asset AssetsService.WaitForDecision waits for.
type WaitForDecisionOptions struct {
	AssetID string
	// Timeout is how long to wait for a decision: nil means DefaultDecisionTimeout, zero checks
	// once and negative values are rejected.
	Timeout *time.Duration
	Params  `json:"-"`
}

// ListAssetChildrenOptions selects a page of an asset's children. Sort works as in
// ListAssetsOptions.
type ListAssetChildrenOptions struct {
	AssetID  string
	Cursor   string
	PageSize int
	Sort     string
	Params   `json:"-"`
}

// ListAssetVersionsOptions selects a page of an asset's versions; AssetID may name any version.
type ListAssetVersionsOptions struct {
	AssetID  string
	Cursor   string
	PageSize int
	Params   `json:"-"`
}

// SimilarAssetsMode is how Assets.FindSimilar compares assets.
type SimilarAssetsMode string

// Similar asset modes.
const (
	// SimilarAssetsModeSimilar finds images, video, audio and text uploads that look, sound or
	// read alike, from the natural-language search index.
	SimilarAssetsModeSimilar SimilarAssetsMode = "similar"
	// SimilarAssetsModeDuplicates finds images that are the same picture, resized, recompressed or
	// lightly edited, by their perceptual hash.
	SimilarAssetsModeDuplicates SimilarAssetsMode = "duplicates"
)

// SimilarAssetsStatus says whether Assets.FindSimilar could compare the asset.
type SimilarAssetsStatus string

// Similar asset statuses; other values may be added.
const (
	// SimilarAssetsStatusReady means the comparison ran.
	SimilarAssetsStatusReady SimilarAssetsStatus = "ready"
	// SimilarAssetsStatusIndexing means the asset isn't in the search index yet.
	SimilarAssetsStatusIndexing SimilarAssetsStatus = "indexing"
	// SimilarAssetsStatusNotSupported means the asset can't be compared in this mode.
	SimilarAssetsStatusNotSupported SimilarAssetsStatus = "not-supported"
	// SimilarAssetsStatusUnavailable means the search index is not available.
	SimilarAssetsStatusUnavailable SimilarAssetsStatus = "unavailable"
)

// FindSimilarAssetsOptions selects the asset Assets.FindSimilar compares and how.
type FindSimilarAssetsOptions struct {
	AssetID string `json:"assetId"`
	// Mode is SimilarAssetsModeSimilar (the default when empty) or SimilarAssetsModeDuplicates.
	Mode SimilarAssetsMode `json:"mode,omitempty"`
	// PageSize is how many of the closest assets to return, 1 to 20; 0 means 10.
	PageSize int `json:"pageSize,omitempty"`
	Params   `json:"-"`
}

// SimilarAssets are the project's assets most like the given one, closest first.
type SimilarAssets struct {
	responseJSON
	// Mode is how the assets were compared.
	Mode SimilarAssetsMode `json:"mode"`
	// Items are at most PageSize assets; the given asset itself is never listed.
	Items  []SimilarAsset      `json:"items"`
	Status SimilarAssetsStatus `json:"status"`
	APIResource
}

// SimilarAsset is an asset like the given one.
type SimilarAsset struct {
	responseJSON
	Asset Asset `json:"asset"`
	// Score is how alike the two are in SimilarAssetsModeSimilar, higher meaning closer; nil in
	// SimilarAssetsModeDuplicates.
	Score *float64 `json:"score"`
	// Distance is how many of the 256 bits of the two perceptual hashes differ in
	// SimilarAssetsModeDuplicates, from 0 for the same picture; nil in SimilarAssetsModeSimilar.
	Distance *int `json:"distance"`
}

// ListAssetTimelineOptions selects a page of an audio or video asset's findings timeline.
type ListAssetTimelineOptions struct {
	AssetID  string
	Cursor   string
	PageSize int
	Params   `json:"-"`
}

// AssetTimelinePage is one page of an audio or video asset's findings timeline, in time order.
type AssetTimelinePage struct {
	responseJSON
	Items      []MediaClassificationSegment `json:"items"`
	HasMore    bool                         `json:"hasMore"`
	NextCursor *string                      `json:"nextCursor"`
	APIResource
}

// Content accepts exactly one representation. Use pointer strings to distinguish empty text/base64.
// Type is the MIME type or file extension; PlainText content without one is text/plain, and
// every other representation, and a multipart Part, needs one.
// Data is streamed without buffering; supply SizeInBytes for multipart streams. A Data
// reader that implements io.Seeker (such as *os.File) can be rewound, so the upload can be
// retried; other readers are sent once. PlainText, Base64 and Bytes always send their real
// length. PartNumber numbers a multipart part (a first Part without one is part 1). Which types
// and sizes an upload may have is the API's to decide: it answers with CodeUploadUnsupportedType
// or CodeUploadTooLarge.
type Content struct {
	Type        string
	PlainText   *string
	Base64      *string
	Bytes       []byte
	Data        io.Reader
	SizeInBytes *int64
	PartNumber  int
	IsFinal     bool
	// SHA256 is the SHA-256 checksum of these bytes, as 64 hexadecimal characters: the API refuses
	// other bytes with CodeUploadChecksumMismatch. PlainText takes none.
	SHA256 string
}

// SubmitAssetOptions describes an asset to create or classify. Supply exactly one of
// Content, Part (first part of a multipart upload) or URL, or set Type to AssetTypeBundle for an
// open bundle, which has none of them.
type SubmitAssetOptions struct {
	// Type is AssetTypeBundle to create an open bundle, with no Content, Part or URL of its own:
	// upload its sub-assets with ParentID set to its ID, then complete it with Assets.CompleteBundle (or
	// do all three with Assets.CreateBundle). A bundle not completed within an hour expires. Leave
	// Type empty for any other upload: CalmLens types it from its content.
	Type              AssetType          `json:"type,omitempty"`
	Name              string             `json:"name"`
	Content           *Content           `json:"-"`
	Part              *Content           `json:"-"`
	URL               string             `json:"url,omitempty"`
	ProcessingOptions *ProcessingOptions `json:"processingOptions,omitempty"`
	// Visibility is VisibilityPrivate (the default) or VisibilityPublic.
	Visibility Visibility     `json:"visibility,omitempty"`
	Metadata   map[string]any `json:"metadata,omitempty"`
	// Tags are tags for the asset, such as []string{"catalogue", "backpacks"}, which it keeps in
	// Asset.Tags.
	Tags []string `json:"tags,omitempty"`
	// AltText is a short description of the asset for accessibility.
	AltText *string `json:"altText,omitempty"`
	// AuthorID is your identifier for who wrote the content. CalmLens only compares it with the
	// authors of the posts in Context, to tell which posts share a speaker.
	AuthorID *string `json:"authorId,omitempty"`
	// Context references earlier posts in the conversation, oldest first, by the assets they were
	// uploaded as in this project (at most 20). CalmLens moderates only the content and reads each
	// referenced post's text and author from its asset to tell who the content addresses, what it
	// refers to and whether it quotes, reports, counters or mocks something. It uses the most
	// recent 10 that fit in 8,000 characters, reading up to 2,000 of each; a post whose content
	// was removed adds no text. A reference to an asset the project doesn't have counts for
	// nothing and is listed in the asset's Context.MissingItems; one to an asset whose content
	// isn't retained (ProcessingOptions.RetainContent) fails with CodeContextContentNotRetained.
	Context    *ModerationContext `json:"context,omitempty"`
	ExternalID *string            `json:"externalId,omitempty"`
	// Overwrite uploads a new version of the asset that has ExternalID, instead of failing with
	// CodeAssetDuplicateExternalID. The upload is a new asset; once it is approved it takes over
	// the external ID and the earlier asset becomes a previous version (its ReplacedByAssetID).
	// Needs ExternalID.
	Overwrite bool `json:"overwrite,omitempty"`
	// ReturnExisting returns the asset that already has ExternalID instead of failing with
	// CodeAssetDuplicateExternalID. Nothing is uploaded, moderated or charged for, and the asset
	// isn't changed. Uploads sent at the same moment return the same asset. Needs ExternalID, and
	// assets:read in the asset's folder.
	ReturnExisting bool `json:"returnExisting,omitempty"`
	// ParentID is an open bundle (an asset of type AssetTypeBundle) to add this upload to as one
	// of its sub-assets. A sub-asset takes the bundle's folder and visibility and has no ExternalID of its
	// own; it is queued, and decided with the bundle once the bundle is completed
	// (Assets.CompleteBundle).
	ParentID    *string `json:"parentId,omitempty"`
	ExternalURL *string `json:"externalUrl,omitempty"`
	FolderID    *string `json:"folderId,omitempty"`
	// Folder is the folder to put the asset in, by its path from the project's root, instead of
	// FolderID. With CreateIfMissing, the folders that don't exist yet are created, which needs
	// folders:create; without it, a missing folder is refused with CodeFolderNotFound.
	Folder *UploadFolder `json:"folder,omitempty"`
	// UploaderID applies an uploader: its folder, visibility, file types, size limit,
	// moderation policy and processing options apply to the upload. ProcessingOptions, when
	// set, replace the uploader's.
	UploaderID *string `json:"uploaderId,omitempty"`
	// PolicyID is one of your organisation's moderation policies to moderate this upload with,
	// instead of the uploader's and the project's. An unknown policy is refused with
	// CodePolicyNotFound.
	PolicyID *string `json:"policyId,omitempty"`
	// TotalSizeInBytes declares the size of the whole file when starting a multipart upload
	// (Part), so CalmLens can reject an upload that could never complete before storing it.
	TotalSizeInBytes *int64 `json:"totalSizeInBytes,omitempty"`
	// TotalSHA256 is the SHA-256 checksum of the whole file, as 64 hexadecimal characters, when
	// starting a multipart upload (Part). CalmLens checks it once every part has arrived and removes a
	// file that doesn't match.
	TotalSHA256 string `json:"-"`
	// ParallelParts starts a multipart upload (Part) that takes its later parts in any order and
	// several at once. It needs TotalSizeInBytes, and every part but the last must be the size of
	// the first. The upload completes with whichever part arrives last.
	ParallelParts bool `json:"-"`
	Params        `json:"-"`
}

// UploadFolder names a folder by its path, such as users/123.
type UploadFolder struct {
	// Path is the folder names from the project's root down, separated by slashes: up to 10 levels.
	// Names match exactly, including their case.
	Path string `json:"path"`
	// CreateIfMissing creates the folders in Path that don't exist yet.
	CreateIfMissing bool `json:"createIfMissing,omitempty"`
}

// CreateBundleOptions describes a bundle for Assets.CreateBundle: the bundle's own fields, which
// work as in SubmitAssetOptions, and its sub-assets.
type CreateBundleOptions struct {
	Name              string
	ProcessingOptions *ProcessingOptions
	// Visibility is VisibilityPrivate (the default) or VisibilityPublic; the sub-assets take it.
	Visibility  Visibility
	Metadata    map[string]any
	Tags        []string
	AltText     *string
	AuthorID    *string
	Context     *ModerationContext
	ExternalID  *string
	ExternalURL *string
	// FolderID is the bundle's folder; the sub-assets take it.
	FolderID *string
	// Folder is the bundle's folder by its path, instead of FolderID, as in SubmitAssetOptions.
	Folder     *UploadFolder
	UploaderID *string
	// PolicyID works as in SubmitAssetOptions; the sub-assets take it.
	PolicyID *string
	// SubAssets are the bundle's sub-assets, uploaded in order: 1 to 20 of them.
	SubAssets []BundleSubAsset
	// Params.IdempotencyKey, when set, gives each step a key derived from it.
	Params `json:"-"`
}

// BundleSubAsset is one sub-asset of Assets.CreateBundle: exactly one of Content or URL, with the fields a
// sub-asset may have, which work as in SubmitAssetOptions. A sub-asset takes its bundle's folder and
// visibility, has no ExternalID of its own, and takes the bundle's AuthorID unless it names its
// own.
type BundleSubAsset struct {
	Name              string
	Content           *Content
	URL               string
	ProcessingOptions *ProcessingOptions
	Metadata          map[string]any
	Tags              []string
	AltText           *string
	AuthorID          *string
	Context           *ModerationContext
	ExternalURL       *string
}

// UpdateAssetOptions changes an asset. Fields left unset are unchanged: a nil Name keeps
// the name, and a zero Patch keeps its field. Use Set(value) to change a field and
// Null[T]() to clear it, such as ExternalID: calmlens.Null[string]().
type UpdateAssetOptions struct {
	AssetID     string                `json:"assetId"`
	Name        *string               `json:"name"`
	ExternalID  Patch[string]         `json:"externalId"`
	ExternalURL Patch[string]         `json:"externalUrl"`
	Metadata    Patch[map[string]any] `json:"metadata"`
	Tags        Patch[[]string]       `json:"tags"`
	// AutoTags replaces the tags automatic tagging gave the asset; Null clears them.
	AutoTags Patch[[]string] `json:"autoTags"`
	// AltText replaces the asset's alt text; Null clears it.
	AltText Patch[string] `json:"altText"`
	// Visibility is VisibilityPrivate or VisibilityPublic.
	Visibility Patch[Visibility] `json:"visibility"`
	Params     `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set, without AssetID.
func (o UpdateAssetOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Name != nil {
		body["name"] = *o.Name
	}
	o.ExternalID.put(body, "externalId")
	o.ExternalURL.put(body, "externalUrl")
	o.Metadata.put(body, "metadata")
	o.Tags.put(body, "tags")
	o.AutoTags.put(body, "autoTags")
	o.AltText.put(body, "altText")
	o.Visibility.put(body, "visibility")
	return json.Marshal(body)
}

// UploadAssetPartOptions sends part 2 or later of a multipart upload.
type UploadAssetPartOptions struct {
	AssetID string
	Part    Content
	// Wait says whether this upload's final part waits for the moderation decision (true) or
	// returns with the asset queued (false), overriding the choice saved when the upload started.
	// Leave it nil to use the saved choice (Classify waits, Create doesn't).
	Wait   *bool
	Params `json:"-"`
}

// AssetBatchOperation is what Assets.Batch does to every asset.
type AssetBatchOperation string

const (
	// AssetBatchOperationDelete deletes each asset with its child assets: into the project's
	// trash, or for good when the project keeps no trash. An asset already in the trash acts as
	// deleted: it fails the whole batch with CodeAssetNotFound.
	AssetBatchOperationDelete AssetBatchOperation = "delete"
	// AssetBatchOperationDeletePermanently deletes each asset with its child assets for good at
	// once, from the trash or not. It needs the assets:trash permission too.
	AssetBatchOperationDeletePermanently AssetBatchOperation = "delete-permanently"
	// AssetBatchOperationRestore brings each asset back from the trash.
	AssetBatchOperationRestore AssetBatchOperation = "restore"
	// AssetBatchOperationRemoveContent removes each asset's stored content and keeps the record.
	AssetBatchOperationRemoveContent AssetBatchOperation = "remove-content"
	// AssetBatchOperationAddTags adds BatchAssetsOptions.Tags, keeping each asset's others.
	AssetBatchOperationAddTags AssetBatchOperation = "add-tags"
	// AssetBatchOperationRemoveTags removes BatchAssetsOptions.Tags, keeping each asset's others.
	AssetBatchOperationRemoveTags AssetBatchOperation = "remove-tags"
	// AssetBatchOperationMove moves each asset into BatchAssetsOptions.FolderID.
	AssetBatchOperationMove AssetBatchOperation = "move"
	// AssetBatchOperationSetVisibility sets each asset's Visibility to BatchAssetsOptions.Visibility.
	AssetBatchOperationSetVisibility AssetBatchOperation = "set-visibility"
	// AssetBatchOperationUpdateMetadata sets each entry of BatchAssetsOptions.Metadata by field
	// ID; an entry whose value is nil removes that key.
	AssetBatchOperationUpdateMetadata AssetBatchOperation = "update-metadata"
	// AssetBatchOperationAutoTag has each asset ask for automatic tagging, as an upload with
	// automatic tagging on does: an asset not yet described gets its AutoTags and AltText once it
	// is decided (its AutoTaggingStatus is pending until then). A child asset, or one already
	// described, is left as it is.
	AssetBatchOperationAutoTag AssetBatchOperation = "auto-tag"
)

// AssetBatchMaxAssets is the most assets the API takes in one Assets.Batch request.
const AssetBatchMaxAssets = 500

// BatchAssetsOptions selects 1 to 500 assets and the operation to run on them.
type BatchAssetsOptions struct {
	AssetIDs  []string
	Operation AssetBatchOperation
	// Tags are the 1 to 50 tags AssetBatchOperationAddTags and AssetBatchOperationRemoveTags
	// add or remove. Other operations take none.
	Tags []string
	// FolderID is the folder AssetBatchOperationMove moves the assets into: Set(folderID), or
	// Null for the project's root. Other operations take none.
	FolderID Patch[string]
	// Visibility is the visibility AssetBatchOperationSetVisibility applies (VisibilityPublic or
	// VisibilityPrivate). Other operations take none.
	Visibility Visibility
	// Metadata are the 1 to 100 entries AssetBatchOperationUpdateMetadata sets by field ID; a nil
	// value removes that key. Other operations take none.
	Metadata map[string]any
	Params   `json:"-"`
}

// BatchStatus is the status of a batch operation.
type BatchStatus string

// BatchStatusQueued is BatchAssetsResponse.Status once a batch operation is queued.
const BatchStatusQueued BatchStatus = "queued"

// BatchAssetsResponse confirms that a batch operation is queued. BatchID names the batch: the
// asset.deleted and asset.content-removed events it causes carry it as their FactBatchID fact.
type BatchAssetsResponse struct {
	responseJSON
	BatchID string `json:"batchId"`
	// Status is BatchStatusQueued.
	Status BatchStatus `json:"status"`
	// AssetCount is the number of distinct assets the operation runs on.
	AssetCount int `json:"assetCount"`
	APIResource
}

// MoveAssetOptions moves an asset; a nil FolderID without a Folder moves it to the root.
type MoveAssetOptions struct {
	AssetID  string
	FolderID *string
	// Folder is the folder to move the asset to, by its path from the project's root, instead of
	// FolderID. It works as in SubmitAssetOptions.
	Folder *UploadFolder
	Params `json:"-"`
}

// CDNResource is a resource beneath an asset's CDN URL.
type CDNResource string

// CDN resources.
const (
	// ResourceOriginal is the asset's original file. It takes no Lens, Transform or TransformOptions.
	ResourceOriginal CDNResource = "original"
	// ResourceRendered is the asset's displayable file (an image in the best format
	// the client accepts, a PDF, or browser-safe video or audio), and the resource asset URLs
	// default to. It takes a Lens, Transform or
	// TransformOptions only when it is an image; the CDN refuses them otherwise with
	// transform/invalid.
	ResourceRendered CDNResource = "rendered"
	// ResourcePreview is a still image that stands for the asset, such as a document's first page
	// or an audio waveform. It takes a Lens, Transform or TransformOptions.
	ResourcePreview CDNResource = "preview"
	// ResourceHLS is the adaptive stream of audio or video, its HLS master playlist at
	// hls/index.m3u8, once Content.HLS.Status is ready; beneath a signed asset URL, its grant covers every
	// playlist and segment beneath hls/. It takes no Lens, Transform or TransformOptions.
	ResourceHLS CDNResource = "hls"
	// ResourceDASH is the adaptive MPEG-DASH stream of audio or video, its manifest at
	// dash/manifest.mpd, once Content.HLS.Status is ready; beneath a signed asset URL, its grant
	// covers every segment beneath dash/. It takes no Lens, Transform or TransformOptions.
	ResourceDASH CDNResource = "dash"
	// ResourceCaptions is WebVTT captions of the speech in audio or video, at captions.vtt, once
	// Content.Captions is set. It takes no Lens, Transform or TransformOptions.
	ResourceCaptions CDNResource = "captions"
	// ResourceEmbed is an HTML page that shows the asset, for an iframe: a player for
	// audio and video, or the viewer for its type. It takes no Lens, Transform or
	// TransformOptions.
	ResourceEmbed CDNResource = "embed"
	// ResourcePlaceholder is a small blurred PNG to show in place of an asset the viewer may not
	// see. A public asset's is served whatever the decision; a private asset's needs a signed URL
	// or download permission. It returns asset/not-available until the asset's preview is made,
	// shortly after upload, and for purged assets, removed or held content and assets blocked in
	// the viewer's region. It takes no Lens, Transform or TransformOptions, and needs no age
	// confirmation.
	ResourcePlaceholder CDNResource = "placeholder"
	// ResourceInfo is the asset's display info as JSON (AssetInfo): its type, size, rendered file,
	// preview and stream, and whether the viewer its claims describe can see it. CDN.GetAssetInfo
	// fetches it. It takes no Lens, Transform or TransformOptions.
	ResourceInfo CDNResource = "info"
)

// Folder is an asset folder.
type Folder struct {
	responseJSON
	ID        string  `json:"id"`
	ProjectID string  `json:"projectId"`
	ParentID  *string `json:"parentId"`
	Name      string  `json:"name"`
	CreatedAt int64   `json:"createdAt"`
	UpdatedAt *int64  `json:"updatedAt"`
	APIResource
}

// FolderIDOptions identifies a folder.
type FolderIDOptions struct {
	FolderID string
	Params   `json:"-"`
}

// CreateFolderOptions creates a folder, optionally inside ParentID.
type CreateFolderOptions struct {
	Name     string  `json:"name"`
	ParentID *string `json:"parentId,omitempty"`
	Params   `json:"-"`
}

// UpdateFolderOptions renames a folder.
type UpdateFolderOptions struct {
	FolderID string  `json:"-"`
	Name     *string `json:"name,omitempty"`
	Params   `json:"-"`
}

// MoveFolderOptions moves a folder; a nil ParentID moves it to the root.
type MoveFolderOptions struct {
	FolderID string
	ParentID *string
	Params   `json:"-"`
}

// AuthorStatus is how CalmLens treats an author's later uploads.
type AuthorStatus string

// Author statuses.
const (
	// AuthorStatusActive is an author in good standing.
	AuthorStatusActive AuthorStatus = "active"
	// AuthorStatusWatched holds the author's uploads for review.
	AuthorStatusWatched AuthorStatus = "watched"
	// AuthorStatusSuspended is an author your app refuses content from until StatusUntil.
	AuthorStatusSuspended AuthorStatus = "suspended"
	// AuthorStatusBanned is an author your app refuses content from.
	AuthorStatusBanned AuthorStatus = "banned"
)

// UploadAuthor is an author's status when an upload that named them arrived.
type UploadAuthor struct {
	responseJSON
	// Status is the author's status; a status whose StatusUntil has passed reads as
	// AuthorStatusActive.
	Status AuthorStatus `json:"status"`
	// StatusUntil is when a suspension or watch ends (Unix milliseconds), nil when it doesn't.
	StatusUntil *int64 `json:"statusUntil"`
}

// Author is the project's record of an authorId its uploads name.
type Author struct {
	responseJSON
	// AuthorID is the authorId the uploads name.
	AuthorID string `json:"authorId"`
	// Status is the author's current status; a status whose StatusUntil has passed reads as
	// AuthorStatusActive.
	Status AuthorStatus `json:"status"`
	// StatusUntil is when a suspension or watch ends (Unix milliseconds), nil when it doesn't.
	StatusUntil *int64 `json:"statusUntil"`
	// StatusReason is the reason given with the status, if any.
	StatusReason *string `json:"statusReason"`
	// StatusActor is who set the status, nil when nobody has.
	StatusActor *Actor `json:"statusActor"`
	// StatusChangedAt is when the status last changed, nil when it never has.
	StatusChangedAt *int64 `json:"statusChangedAt"`
	// Strikes counts the author's uploads whose current decision blocks or purges them.
	Strikes int `json:"strikes"`
	// LastStrikeAt is when the latest strike was recorded, nil without strikes.
	LastStrikeAt *int64 `json:"lastStrikeAt"`
	FirstSeenAt  int64  `json:"firstSeenAt"`
	LastSeenAt   int64  `json:"lastSeenAt"`
	// Revision increases with every update; send it in UpdateAuthorOptions.Revision to refuse an
	// update when the author changed since you read it.
	Revision int `json:"revision"`
	// Profile is the profile hosted Discussions keeps for an author who signed in to participate in
	// discussions, nil for authors that only your uploads name.
	Profile *AuthorProfile `json:"profile"`
	APIResource
}

// AuthorProfile is the profile hosted Discussions keeps for an author: their display name, picture
// and reply-email setting.
type AuthorProfile struct {
	responseJSON
	Name string `json:"name"`
	// Avatar is their profile picture, nil when they have none.
	Avatar      *AuthorAvatar `json:"avatar"`
	Email       *string       `json:"email"`
	ReplyEmails bool          `json:"replyEmails"`
	// PublishedPosts counts their posts readers can see.
	PublishedPosts int   `json:"publishedPosts"`
	CreatedAt      int64 `json:"createdAt"`
}

// AuthorAvatarSource is where an author's profile picture came from.
type AuthorAvatarSource string

// Author avatar sources.
const (
	// AuthorAvatarSourceUpload is a picture the author uploaded.
	AuthorAvatarSourceUpload AuthorAvatarSource = "upload"
	// AuthorAvatarSourceSSO is a picture imported from your author token's AvatarURL.
	AuthorAvatarSourceSSO AuthorAvatarSource = "sso"
)

// AuthorAvatarStatus is whether readers see a profile picture.
type AuthorAvatarStatus string

// Author avatar statuses.
const (
	// AuthorAvatarStatusPending is a picture still being checked.
	AuthorAvatarStatusPending AuthorAvatarStatus = "pending"
	// AuthorAvatarStatusAllowed is a picture readers see.
	AuthorAvatarStatusAllowed AuthorAvatarStatus = "allowed"
	// AuthorAvatarStatusBlocked is a picture readers don't see.
	AuthorAvatarStatusBlocked AuthorAvatarStatus = "blocked"
)

// AuthorAvatar is a reader's profile picture.
type AuthorAvatar struct {
	responseJSON
	// AssetID is the picture's upload, through the project's avatar uploader.
	AssetID string             `json:"assetId"`
	Source  AuthorAvatarSource `json:"source"`
	Status  AuthorAvatarStatus `json:"status"`
	// URL is its CDN URL, when its status is allowed.
	URL *string `json:"url"`
}

// ExportedPost is one of an exported author's discussion posts, with its thread's key and URL.
type ExportedPost struct {
	responseJSON
	ID              string           `json:"id"`
	ThreadNamespace string           `json:"threadNamespace"`
	ThreadKey       string           `json:"threadKey"`
	ThreadURL       *string          `json:"threadUrl"`
	ParentID        *string          `json:"parentId"`
	Body            string           `json:"body"`
	Attachments     []PostAttachment `json:"attachments"`
	Status          PostStatus       `json:"status"`
	CreatedAt       int64            `json:"createdAt"`
	EditedAt        *int64           `json:"editedAt"`
	Revision        int              `json:"revision"`
}

// ExportedLike is a post an exported author liked, and when.
type ExportedLike struct {
	responseJSON
	PostID    string `json:"postId"`
	CreatedAt int64  `json:"createdAt"`
}

// AuthorExport is everything CalmLens holds about an author: their record and profile, and their
// posts (oldest first) and likes.
type AuthorExport struct {
	responseJSON
	Author Author         `json:"author"`
	Posts  []ExportedPost `json:"posts"`
	Likes  []ExportedLike `json:"likes"`
	APIResource
}

// AuthorPage is one page of a project's authors.
type AuthorPage struct {
	responseJSON
	Items      []Author `json:"items"`
	HasMore    bool     `json:"hasMore"`
	NextCursor *string  `json:"nextCursor"`
	APIResource
}

// AuthorSignalKind is what made CalmLens record a bot or spam signal on an author.
type AuthorSignalKind string

// Author signal kinds.
const (
	// AuthorSignalKindVelocity is posting faster than a person could.
	AuthorSignalKindVelocity AuthorSignalKind = "velocity"
	// AuthorSignalKindRepetition is posting the same content again and again.
	AuthorSignalKindRepetition AuthorSignalKind = "repetition"
)

// AuthorSignalOutcome is what a signal did to the author.
type AuthorSignalOutcome string

// Author signal outcomes.
const (
	// AuthorSignalOutcomeStrike gave the author a strike.
	AuthorSignalOutcomeStrike AuthorSignalOutcome = "strike"
	// AuthorSignalOutcomeWatch started watching the author.
	AuthorSignalOutcomeWatch AuthorSignalOutcome = "watch"
	// AuthorSignalOutcomeNone did nothing more: the author was already watched, suspended or
	// banned.
	AuthorSignalOutcomeNone AuthorSignalOutcome = "none"
)

// AuthorSignal is a bot or spam signal CalmLens recorded on an author. Signals never change an
// upload's decision.
type AuthorSignal struct {
	responseJSON
	Kind AuthorSignalKind `json:"kind"`
	// AssetID is the upload that gave the signal.
	AssetID string `json:"assetId"`
	// Reason is what CalmLens saw.
	Reason string `json:"reason"`
	// Outcome is what the signal did to the author.
	Outcome AuthorSignalOutcome `json:"outcome"`
	// CreatedAt is when the signal was given (Unix milliseconds).
	CreatedAt int64 `json:"createdAt"`
}

// AuthorSignalList is an author's signals, newest first.
type AuthorSignalList struct {
	responseJSON
	Items []AuthorSignal `json:"items"`
	APIResource
}

// ListAuthorsOptions selects a page of a project's authors. Cursor is the previous page's
// NextCursor; PageSize is 1 to 100 (0 for the API's default of 50). Status keeps the authors
// whose stored status it is, so check each author's Status. Sort takes up to two of lastSeenAt,
// createdAt, strikes and id, each with an optional "-" for descending; the default is
// "-lastSeenAt".
type ListAuthorsOptions struct {
	Cursor   string       `json:"cursor,omitempty"`
	PageSize int          `json:"pageSize,omitempty"`
	Status   AuthorStatus `json:"status,omitempty"`
	Sort     string       `json:"sort,omitempty"`
	// Email lists only the authors with this email address in their profile.
	Email  string `json:"email,omitempty"`
	Params `json:"-"`
}

// AuthorIDOptions identifies an author by the authorId the project's uploads name: any text,
// sent as one encoded path segment.
type AuthorIDOptions struct {
	AuthorID string
	Params   `json:"-"`
}

// ListAuthorSignalsOptions selects the bot and spam signals recorded on an author. PageSize is 1
// to 100 (0 for the API's default of 50).
type ListAuthorSignalsOptions struct {
	AuthorID string `json:"authorId"`
	PageSize int    `json:"pageSize,omitempty"`
	Params   `json:"-"`
}

// UpdateAuthorOptions sets an author's status. StatusUntil (Unix milliseconds) must be a future
// time for AuthorStatusSuspended, may be one for AuthorStatusWatched and is refused for
// AuthorStatusActive and AuthorStatusBanned; unset or calmlens.Null[int64]() sends none. Reason
// is up to 500 characters; unset or null leaves the status without one. Send the Revision you
// last read to refuse the update with author/changed if the author changed since.
type UpdateAuthorOptions struct {
	AuthorID    string        `json:"authorId"`
	Status      AuthorStatus  `json:"status"`
	StatusUntil Patch[int64]  `json:"statusUntil"`
	Reason      Patch[string] `json:"reason"`
	Revision    *int          `json:"revision"`
	Params      `json:"-"`
}

// MarshalJSON encodes the request body: Status and the other fields that are set, without
// AuthorID.
func (o UpdateAuthorOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{"status": o.Status}
	o.StatusUntil.put(body, "statusUntil")
	o.Reason.put(body, "reason")
	if o.Revision != nil {
		body["revision"] = *o.Revision
	}
	return json.Marshal(body)
}

// UpdateAuthorProfileOptions changes an author's profile: ReplyEmails is whether they get an email
// when someone replies to their posts. Turn it on only with their consent.
type UpdateAuthorProfileOptions struct {
	AuthorID    string `json:"authorId"`
	ReplyEmails bool   `json:"replyEmails"`
	Params      `json:"-"`
}

// MarshalJSON encodes the request body: ReplyEmails, without AuthorID.
func (o UpdateAuthorProfileOptions) MarshalJSON() ([]byte, error) {
	return json.Marshal(map[string]any{"replyEmails": o.ReplyEmails})
}

// HashListAction is what a match against a hash list does.
type HashListAction string

// Hash list actions: what a match against the list does.
const (
	// HashListActionFlag records matches on the asset.
	HashListActionFlag HashListAction = "flag"
	// HashListActionBlock also blocks close matches.
	HashListActionBlock HashListAction = "block"
)

// HashList holds perceptual (PDQ) hashes of images the project never wants again. Image uploads
// are compared with every list in the project.
type HashList struct {
	responseJSON
	ID          string  `json:"id"`
	ProjectID   string  `json:"projectId"`
	Name        string  `json:"name"`
	Description *string `json:"description"`
	// Action is HashListActionFlag or HashListActionBlock.
	Action    HashListAction `json:"action"`
	CreatedAt int64          `json:"createdAt"`
	UpdatedAt *int64         `json:"updatedAt"`
	APIResource
}

// HashListEntry is one hash in a hash list.
type HashListEntry struct {
	responseJSON
	ID         string `json:"id"`
	ProjectID  string `json:"projectId"`
	HashListID string `json:"hashListId"`
	// Hash is the 256-bit PDQ hash as 64 hexadecimal characters.
	Hash string `json:"hash"`
	// Quality is the PDQ quality of Hash from 0 to 100, nil when unknown.
	Quality *int    `json:"quality"`
	Label   *string `json:"label"`
	// AssetID is the asset the hash was taken from, when the entry was added from an asset
	// (AddHashListEntryOptions.AssetID).
	AssetID   *string `json:"assetId"`
	CreatedAt int64   `json:"createdAt"`
	APIResource
}

// HashListPage is one page of a project's hash lists.
type HashListPage struct {
	responseJSON
	Items      []HashList `json:"items"`
	HasMore    bool       `json:"hasMore"`
	NextCursor *string    `json:"nextCursor"`
	APIResource
}

// HashListEntryPage is one page of a hash list's entries.
type HashListEntryPage struct {
	responseJSON
	Items      []HashListEntry `json:"items"`
	HasMore    bool            `json:"hasMore"`
	NextCursor *string         `json:"nextCursor"`
	APIResource
}

// ListHashListsOptions selects a page of a project's hash lists. Cursor is the previous page's
// NextCursor; PageSize is 1 to 100 (0 for the API's default of 50). Sort works as in
// ListAssetsOptions: newest first by default.
type ListHashListsOptions struct {
	Cursor   string `json:"cursor,omitempty"`
	PageSize int    `json:"pageSize,omitempty"`
	Sort     string `json:"sort,omitempty"`
	Params   `json:"-"`
}

// HashListIDOptions identifies a hash list.
type HashListIDOptions struct {
	HashListID string
	Params     `json:"-"`
}

// HashListEntryIDOptions identifies an entry on a hash list.
type HashListEntryIDOptions struct {
	HashListID string
	EntryID    string
	Params     `json:"-"`
}

// CreateHashListOptions creates a hash list. Action is HashListActionFlag or
// HashListActionBlock.
type CreateHashListOptions struct {
	Name        string         `json:"name"`
	Description *string        `json:"description,omitempty"`
	Action      HashListAction `json:"action"`
	Params      `json:"-"`
}

// UpdateHashListOptions renames a hash list or changes what its matches do. Fields left unset
// are unchanged; Description: calmlens.Null[string]() clears the description. A new Action
// applies to later uploads.
type UpdateHashListOptions struct {
	HashListID  string          `json:"hashListId"`
	Name        *string         `json:"name"`
	Description Patch[string]   `json:"description"`
	Action      *HashListAction `json:"action"`
	Params      `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set, without HashListID.
func (o UpdateHashListOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Name != nil {
		body["name"] = *o.Name
	}
	o.Description.put(body, "description")
	if o.Action != nil {
		body["action"] = *o.Action
	}
	return json.Marshal(body)
}

// ListHashListEntriesOptions selects a page of a hash list's entries. Sort works as in
// ListAssetsOptions: newest first by default.
type ListHashListEntriesOptions struct {
	HashListID string
	Cursor     string
	PageSize   int
	Sort       string
	Params     `json:"-"`
}

// AddHashListEntryOptions adds a hash to a list: either Hash (64 hexadecimal characters, with
// an optional Quality from 0 to 100) or AssetID, an image asset whose perceptual hash is used.
// Adding a hash already in the list returns its existing entry.
type AddHashListEntryOptions struct {
	HashListID string  `json:"hashListId"`
	Hash       string  `json:"hash"`
	Quality    *int    `json:"quality"`
	AssetID    string  `json:"assetId"`
	Label      *string `json:"label"`
	Params     `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set, without HashListID.
func (o AddHashListEntryOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Hash != "" {
		body["hash"] = o.Hash
	}
	if o.Quality != nil {
		body["quality"] = *o.Quality
	}
	if o.AssetID != "" {
		body["assetId"] = o.AssetID
	}
	if o.Label != nil {
		body["label"] = *o.Label
	}
	return json.Marshal(body)
}

// LensType is the asset type a lens applies to.
type LensType string

// Lens types: the asset type a lens applies to.
const (
	LensTypeImage    LensType = "image"
	LensTypeVideo    LensType = "video"
	LensTypeAudio    LensType = "audio"
	LensTypeDocument LensType = "document"
	LensTypeWebsite  LensType = "website"
)

// EnsureLensOptions is a lens definition.
type EnsureLensOptions struct {
	// Identifier is used in CDN URLs after "@": lowercase letters, numbers and hyphens.
	Identifier  string  `json:"identifier"`
	Name        string  `json:"name"`
	Description *string `json:"description"`
	// Type is one of the LensType constants.
	Type LensType `json:"type"`
	// Active is whether the CDN serves the lens. Nil means true.
	Active *bool `json:"active,omitempty"`
	// RenderOnUpload is whether to render each image through the lens as soon as it is uploaded and allowed, so
	// the CDN has it ready. At most five lenses per project do this, the oldest first. Nil leaves
	// it as it is: off for a new lens.
	RenderOnUpload *bool `json:"renderOnUpload,omitempty"`
	// Transform holds the options, applied in one pass, that produce the derived asset:
	// ImageTransformOptions, or any other value that encodes as a JSON object with the same
	// option names. Lenses decoded from the API hold map[string]any with json.Number numbers.
	// The CDN serves files made with the lens's current transform.
	Transform any `json:"transform"`
	Params    `json:"-"`
}

// EnsureLensesOptions is a batch of lens definitions.
type EnsureLensesOptions struct {
	Lenses []EnsureLensOptions `json:"lenses"`
	Params `json:"-"`
}

// Lens is a stored lens: a named CDN transformation. The CDN serves files made with its current
// definition.
type Lens struct {
	responseJSON
	ID        string  `json:"id"`
	ProjectID *string `json:"projectId"`
	// Identifier is used in CDN URLs after "@".
	Identifier  string  `json:"identifier"`
	Name        string  `json:"name"`
	Description *string `json:"description"`
	// Type is one of the LensType constants.
	Type LensType `json:"type"`
	// Active is whether the CDN serves the lens.
	Active bool `json:"active"`
	// RenderOnUpload is whether each image is rendered through the lens as soon as it is uploaded
	// and allowed.
	RenderOnUpload bool `json:"renderOnUpload"`
	// Transform holds the options that produce the derived asset, as map[string]any with
	// json.Number numbers.
	Transform any    `json:"transform"`
	CreatedAt int64  `json:"createdAt"`
	UpdatedAt *int64 `json:"updatedAt"`
	APIResource
}

// ListLensesOptions selects a page of the project's lenses. Cursor is the previous page's
// NextCursor; PageSize is 1 to 100 (0 for the API's default of 50). Sort works as in
// ListAssetsOptions: newest first by default.
type ListLensesOptions struct {
	Cursor   string `json:"cursor,omitempty"`
	PageSize int    `json:"pageSize,omitempty"`
	Sort     string `json:"sort,omitempty"`
	Params   `json:"-"`
}

// LensPage is one page of the project's lenses. The built-in lenses are always available and
// aren't listed.
type LensPage struct {
	responseJSON
	Items      []Lens  `json:"items"`
	HasMore    bool    `json:"hasMore"`
	NextCursor *string `json:"nextCursor"`
	APIResource
}

// CreateLensOptions is a new lens; its Identifier must be new to the project. Fields work as in
// EnsureLensOptions; a nil Description, Active, RenderOnUpload or Transform is left out.
type CreateLensOptions struct {
	Identifier     string   `json:"identifier"`
	Name           string   `json:"name"`
	Description    *string  `json:"description,omitempty"`
	Type           LensType `json:"type"`
	Active         *bool    `json:"active,omitempty"`
	RenderOnUpload *bool    `json:"renderOnUpload,omitempty"`
	Transform      any      `json:"transform,omitempty"`
	Params         `json:"-"`
}

// LensIDOptions identifies a lens.
type LensIDOptions struct {
	LensID string
	Params `json:"-"`
}

// UpdateLensOptions changes a lens. Fields left unset are unchanged; Description:
// calmlens.Null[string]() clears the description and Transform: calmlens.Null[any]() the
// transform.
type UpdateLensOptions struct {
	LensID      string        `json:"lensId"`
	Name        *string       `json:"name"`
	Description Patch[string] `json:"description"`
	// Type is one of the LensType constants.
	Type *LensType `json:"type"`
	// Active is whether the CDN serves the lens.
	Active *bool `json:"active"`
	// RenderOnUpload is whether to render each image through the lens as soon as it is uploaded and allowed.
	RenderOnUpload *bool      `json:"renderOnUpload"`
	Transform      Patch[any] `json:"transform"`
	Params         `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set, without LensID.
func (o UpdateLensOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Name != nil {
		body["name"] = *o.Name
	}
	o.Description.put(body, "description")
	if o.Type != nil {
		body["type"] = *o.Type
	}
	if o.Active != nil {
		body["active"] = *o.Active
	}
	if o.RenderOnUpload != nil {
		body["renderOnUpload"] = *o.RenderOnUpload
	}
	o.Transform.put(body, "transform")
	return json.Marshal(body)
}

// ActorType is who caused an event.
type ActorType string

// Values of Actor.Type.
const (
	// ActorUser is a person in the portal, or an assistant acting for one.
	ActorUser ActorType = "user"
	// ActorAPIKey is an API key of its own.
	ActorAPIKey ActorType = "api-key"
	// ActorAutomated is automated moderation.
	ActorAutomated ActorType = "automated"
	// ActorSystem is CalmLens itself, such as when it pauses uploads.
	ActorSystem ActorType = "system"
)

// Actor is who caused an event.
type Actor struct {
	responseJSON
	// Type is ActorUser, ActorAPIKey, ActorAutomated or ActorSystem.
	Type ActorType `json:"type"`
	// ID is the user's or API key's ID; nil for ActorAutomated and ActorSystem, and when the ID
	// was not recorded.
	ID *string `json:"id"`
}

// Event is an entry in the project event feed, in the shape Events.List returns and webhook
// connectors deliver.
type Event struct {
	responseJSON
	ID        string `json:"id"`
	ProjectID string `json:"projectId"`
	// Actor is who caused the event.
	Actor Actor `json:"actor"`
	// Type is one of the EventType constants.
	Type EventType `json:"type"`
	// Severity is SeverityLow or SeverityHigh.
	Severity    Severity `json:"severity"`
	Title       string   `json:"title"`
	Description *string  `json:"description"`
	// Resource is the asset, membership or API key the event is about, and the event's place in
	// that resource's sequence; nil for events about no resource. Deliveries can arrive out of
	// order: see IsNewerEvent.
	Resource  *EventResource `json:"resource"`
	Facts     EventFacts     `json:"facts"`
	CreatedAt int64          `json:"createdAt"`
}

// EventResourceKind is what kind of resource an event is about. Kinds added after this SDK
// version parse too, so compare against the constants rather than switching exhaustively.
type EventResourceKind string

// Values of EventResource.Kind.
const (
	EventResourceKindAsset  EventResourceKind = "asset"
	EventResourceKindMember EventResourceKind = "member"
	EventResourceKindAPIKey EventResourceKind = "api-key"
	EventResourceKindAuthor EventResourceKind = "author"
	EventResourceKindPost   EventResourceKind = "post"
	EventResourceKindThread EventResourceKind = "thread"
)

// EventResource is the resource an event is about.
type EventResource struct {
	responseJSON
	// Kind is one of the EventResourceKind constants.
	Kind EventResourceKind `json:"kind"`
	// ID is the asset's ID, the membership's ID (mem_…) or the API key's ID.
	ID string `json:"id"`
	// ExternalID is the asset's externalId when the event was recorded, if any; nil for other kinds.
	ExternalID *string `json:"externalId,omitempty"`
	// Sequence increases with each event about the resource, starting at 1. An asset's Sequence
	// is the Sequence of its latest event.
	Sequence int64 `json:"sequence"`
}

// ListEventsOptions reads events after Cursor, a previous page's NextCursor, or from Since, a
// time in unix milliseconds (0 reads every event kept, 90 days), oldest first, with the first
// page returned at once; send one of them, not both. Without either, the feed starts from the
// beginning (Since 0). PageSize is 1 to 100 (0 for the API's default of 50). Types (EventType
// constants) and AssetID narrow the feed to those event types or one asset's events. A cursor
// belongs to the filters it was issued with, so pass the same Types and AssetID with each Cursor.
type ListEventsOptions struct {
	Cursor   string      `json:"cursor,omitempty"`
	Since    *int64      `json:"since,omitempty"`
	PageSize int         `json:"pageSize,omitempty"`
	Types    []EventType `json:"types,omitempty"`
	AssetID  string      `json:"assetId,omitempty"`
	Params   `json:"-"`
}

// EventsPage is one page of the event feed, oldest first. Unlike other pages, NextCursor is
// never empty: keep it to poll for later events.
type EventsPage struct {
	responseJSON
	Items      []Event `json:"items"`
	NextCursor string  `json:"nextCursor"`
	HasMore    bool    `json:"hasMore"`
	// ExcludedTypes are the event types (EventType constants) this feed never includes, because
	// the API key lacks the permission to see them. Give the key that permission to receive them.
	ExcludedTypes []EventType `json:"excludedTypes"`
	APIResource
}

// Ptr conveniently supplies optional scalar fields.
func Ptr[T any](value T) *T { return &value }

// ClassifyTextOptions moderates plain text. Name defaults to ExternalID when that is set, else
// to "text".
type ClassifyTextOptions struct {
	Text string
	Name string
	// Visibility works as in SubmitAssetOptions.
	Visibility        Visibility
	ProcessingOptions *ProcessingOptions
	Metadata          map[string]any
	// Tags work as in SubmitAssetOptions.
	Tags []string
	// AltText works as in SubmitAssetOptions.
	AltText *string
	// AuthorID and Context work as in SubmitAssetOptions.
	AuthorID   *string
	Context    *ModerationContext
	ExternalID *string
	// Overwrite works as in SubmitAssetOptions.
	Overwrite bool
	// ReturnExisting works as in SubmitAssetOptions.
	ReturnExisting bool
	// ParentID works as in SubmitAssetOptions: the open bundle the text joins as a sub-asset.
	ParentID    *string
	ExternalURL *string
	FolderID    *string
	// Folder works as in SubmitAssetOptions.
	Folder *UploadFolder
	// ProjectID works as in SubmitAssetOptions.
	UploaderID *string
	// PolicyID works as in SubmitAssetOptions.
	PolicyID *string
	Params   `json:"-"`
}

// SearchMode is how Assets.Search matches.
type SearchMode string

// Search modes.
const (
	SearchModeKeyword  SearchMode = "keyword"
	SearchModeSemantic SearchMode = "semantic"
	SearchModeHybrid   SearchMode = "hybrid"
)

// SemanticStatus is whether semantic search could run.
type SemanticStatus string

// Semantic search status values of AssetSearchResponse.SemanticStatus.
const (
	SemanticStatusDisabled    SemanticStatus = "disabled"
	SemanticStatusReady       SemanticStatus = "ready"
	SemanticStatusIndexing    SemanticStatus = "indexing"
	SemanticStatusUnavailable SemanticStatus = "unavailable"
)

// MatchedField is an asset field a search matched.
type MatchedField string

// Matched fields of AssetSearchMatch.MatchedFields.
const (
	MatchedFieldName             MatchedField = "name"
	MatchedFieldID               MatchedField = "id"
	MatchedFieldExternalID       MatchedField = "externalId"
	MatchedFieldTags             MatchedField = "tags"
	MatchedFieldAutoTags         MatchedField = "autoTags"
	MatchedFieldAltText          MatchedField = "altText"
	MatchedFieldType             MatchedField = "type"
	MatchedFieldContentFormat    MatchedField = "content.format"
	MatchedFieldContentExtension MatchedField = "content.extension"
	MatchedFieldModerationStatus MatchedField = "classification.moderation.decision"
	MatchedFieldExtractedText    MatchedField = "content.extractedText"
	MatchedFieldVisual           MatchedField = "visual"
	MatchedFieldTranscript       MatchedField = "transcript"
)

// SearchAssetsOptions searches assets. Mode is one of the SearchMode constants (default
// SearchModeHybrid).
type SearchAssetsOptions struct {
	Query string     `json:"query"`
	Mode  SearchMode `json:"mode,omitempty"`
	// PageSize is how many of the best matches to return, 1 to 20 (0 for the API's default of 10).
	PageSize int `json:"pageSize,omitempty"`
	// UploaderID searches only the assets uploaded through this uploader.
	UploaderID string `json:"uploaderId,omitempty"`
	// FolderID searches only the assets inside this folder (and its subfolders).
	FolderID string `json:"folderId,omitempty"`
	// Accept limits results to these file types, comma-separated (e.g. "image,video/mp4,.pdf"): asset
	// types, MIME types or extensions.
	Accept string `json:"accept,omitempty"`
	// Decision limits results to assets with this moderation status or decision
	// (ModerationStatusAllowed, ModerationStatusLimited, ModerationStatusAgeRestricted,
	// ModerationStatusBlocked, ModerationStatusPurged or ModerationStatusPending).
	Decision ModerationStatus `json:"decision,omitempty"`
	// Cursor is the NextCursor returned by the previous search page.
	Cursor string `json:"cursor,omitempty"`
	Params `json:"-"`
}

// AssetSearchMatch is one search result.
type AssetSearchMatch struct {
	responseJSON
	Asset         Asset          `json:"asset"`
	Score         float64        `json:"score"`
	MatchedFields []MatchedField `json:"matchedFields"`
}

// AssetSearchResponse holds search results. SemanticStatus is one of the SemanticStatus
// constants.
type AssetSearchResponse struct {
	responseJSON
	Query          string             `json:"query"`
	Items          []AssetSearchMatch `json:"items"`
	SemanticStatus SemanticStatus     `json:"semanticStatus"`
	NextCursor     *string            `json:"nextCursor"`
	HasMore        bool               `json:"hasMore"`
	APIResource
}

// ListFoldersOptions selects a page of immediate children or searches folder names. Cursor is
// the previous page's NextCursor; PageSize is 1 to 100 (0 for the API's default of 50).
// Sort is one field, "name" (the default) or "createdAt", descending when prefixed with "-".
type ListFoldersOptions struct {
	ParentID *string `json:"parentId,omitempty"`
	Cursor   string  `json:"cursor,omitempty"`
	PageSize int     `json:"pageSize,omitempty"`
	Sort     string  `json:"sort,omitempty"`
	Search   string  `json:"search,omitempty"`
	Params   `json:"-"`
}

// FolderPage is one page of folders, with the folders above the listed or requested ones in
// Ancestors.
type FolderPage struct {
	responseJSON
	Items      []Folder `json:"items"`
	Ancestors  []Folder `json:"ancestors"`
	HasMore    bool     `json:"hasMore"`
	NextCursor *string  `json:"nextCursor"`
	APIResource
}

// ViewerClaims are optional customer assertions that a CDN URL carries in its
// viewerClaims query. Region is the viewer's country (an ISO 3166-1 alpha-2 code such as "DE");
// age confirmation defaults to false. The defaults (no region, AgeConfirmed nil or false) are
// left out of URLs, so default URLs stay cacheable.
//
// AgeConfirmed is your platform's confirmation that the viewer passed its age check. Your
// platform confirms the viewer's age; viewer claims are assertions from your app, and CalmLens
// doesn't verify them. Set it only where your app has already decided the viewer may
// see age-restricted content.
type ViewerClaims struct {
	Region       string `json:"region,omitempty"`
	AgeConfirmed *bool  `json:"ageConfirmed,omitempty"`
}

// UploadStatus is whether an asset's upload has finished.
type UploadStatus string

const (
	// UploadStatusUploading is a multipart upload still receiving parts.
	UploadStatusUploading UploadStatus = "uploading"
	// UploadStatusCompleted is an upload whose content has all arrived.
	UploadStatusCompleted UploadStatus = "completed"
)

// HLSStatus is whether an asset's adaptive stream can be played.
type HLSStatus string

const (
	HLSStatusPreparing   HLSStatus = "preparing"
	HLSStatusReady       HLSStatus = "ready"
	HLSStatusUnavailable HLSStatus = "unavailable"
)

// HLSReason is why an asset's adaptive stream is unavailable.
type HLSReason string

const (
	HLSReasonAllowanceUsed    HLSReason = "allowance-used"
	HLSReasonBillingRequired  HLSReason = "billing-required"
	HLSReasonContentNotKept   HLSReason = "content-not-kept"
	HLSReasonProcessingFailed HLSReason = "processing-failed"
	HLSReasonSpendLimit       HLSReason = "spend-limit"
)

// PendingReviewReason is why an asset waits for a human review.
type PendingReviewReason string

const (
	// PendingReviewReasonSampled is a decision sampled for review.
	PendingReviewReasonSampled PendingReviewReason = "sampled"
	// PendingReviewReasonUncertain is a decision close to a policy threshold or missing evidence.
	PendingReviewReasonUncertain PendingReviewReason = "uncertain"
	// PendingReviewReasonReported is a review requested with AssetsService.RequestReview, such as
	// for an asset one of your app's users reported.
	PendingReviewReasonReported PendingReviewReason = "reported"
	// PendingReviewReasonHeld is an upload held for review when it arrived, such as one from a
	// watched author.
	PendingReviewReasonHeld PendingReviewReason = "held"
	// PendingReviewReasonPolicy is content the policy sends for review.
	PendingReviewReasonPolicy PendingReviewReason = "policy"
)

// CategoryPolicySourceKind is what set a category's policy action.
type CategoryPolicySourceKind string

const (
	// CategoryPolicySourceDefault is the category's default action.
	CategoryPolicySourceDefault CategoryPolicySourceKind = "default"
	// CategoryPolicySourceBelowThreshold is a score below the category's threshold.
	CategoryPolicySourceBelowThreshold CategoryPolicySourceKind = "below-threshold"
	// CategoryPolicySourceAllowance is an allowance rule.
	CategoryPolicySourceAllowance CategoryPolicySourceKind = "allowance"
	// CategoryPolicySourceRestriction is a restriction rule.
	CategoryPolicySourceRestriction CategoryPolicySourceKind = "restriction"
)

// DetectedLinkSource is where link detection found a link.
type DetectedLinkSource string

const (
	// DetectedLinkSourceText is a link in text (a text upload or text read from an image with OCR).
	DetectedLinkSourceText DetectedLinkSource = "text"
	// DetectedLinkSourceQRCode is a link in a QR code.
	DetectedLinkSourceQRCode DetectedLinkSource = "qr-code"
)

// Region is a jurisdiction with its own regional delivery rules.
type Region string

const (
	RegionAT Region = "AT"
	RegionAU Region = "AU"
	RegionBR Region = "BR"
	RegionDE Region = "DE"
	RegionFR Region = "FR"
	RegionGB Region = "GB"
)
