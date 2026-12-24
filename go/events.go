package calmlens

import "encoding/json"

// EventType is an event's type.
type EventType string

// Event types.
const (
	EventAssetUploaded             EventType = "asset.uploaded"
	EventAssetClassified           EventType = "asset.classified"
	EventAssetAllowed              EventType = "asset.allowed"
	EventAssetLimited              EventType = "asset.limited"
	EventAssetAgeRestricted        EventType = "asset.age-restricted"
	EventAssetRegionRestricted     EventType = "asset.region-restricted"
	EventAssetBlocked              EventType = "asset.blocked"
	EventAssetPurged               EventType = "asset.purged"
	EventAssetRequirementNotMet    EventType = "asset.requirement-not-met"
	EventAssetFailed               EventType = "asset.failed"
	EventAssetProgressUpdated      EventType = "asset.progress-updated"
	EventAssetMediaReady           EventType = "asset.media-ready"
	EventAssetTagged               EventType = "asset.tagged"
	EventAssetDeleted              EventType = "asset.deleted"
	EventAssetContentRemoved       EventType = "asset.content-removed"
	EventAssetTrashed              EventType = "asset.trashed"
	EventAssetRestored             EventType = "asset.restored"
	EventAssetReplaced             EventType = "asset.replaced"
	EventAssetRetried              EventType = "asset.retried"
	EventAssetHashMatched          EventType = "asset.hash-matched"
	EventAssetReviewRequested      EventType = "asset.review-requested"
	EventAssetReported             EventType = "asset.reported"
	EventAssetReviewCompleted      EventType = "asset.review-completed"
	EventAuthorStatusChanged       EventType = "author.status-changed"
	EventAuthorSignalDetected      EventType = "author.signal-detected"
	EventAuthorProfileChanged      EventType = "author.profile-changed"
	EventAuthorDeleted             EventType = "author.deleted"
	EventPostCreated               EventType = "post.created"
	EventPostPublished             EventType = "post.published"
	EventPostDeleted               EventType = "post.deleted"
	EventPostRemoved               EventType = "post.removed"
	EventPostRestored              EventType = "post.restored"
	EventPostFeatured              EventType = "post.featured"
	EventPostUnfeatured            EventType = "post.unfeatured"
	EventThreadClosed              EventType = "thread.closed"
	EventThreadReopened            EventType = "thread.reopened"
	EventDiscussionImportCompleted EventType = "discussion.import-completed"
	EventUsageFreeUploadsExhausted EventType = "usage.free-uploads-exhausted"
	EventUsageUploadsPaused        EventType = "usage.uploads-paused"
	EventUploaderDailyLimitReached EventType = "uploader.daily-limit-reached"
	EventProjectMemberJoined       EventType = "project.member-joined"
	EventProjectMemberRemoved      EventType = "project.member-removed"
	EventProjectMemberLeft         EventType = "project.member-left"
	EventProjectMemberRoleChanged  EventType = "project.member-role-changed"
	EventProjectInvitationSent     EventType = "project.invitation-sent"
	EventProjectTransferred        EventType = "project.transferred"
	EventAPIKeyCreated             EventType = "api-key.created"
	EventAPIKeyRevoked             EventType = "api-key.revoked"
	EventAPIKeyDeleted             EventType = "api-key.deleted"
	EventConnectorDisabled         EventType = "connector.disabled"
	EventConnectionConnected       EventType = "connection.connected"
	EventConnectionDisconnected    EventType = "connection.disconnected"
	EventConnectionActionTaken     EventType = "connection.action-taken"
)

// Severity is how much an event needs attention.
type Severity string

// Event severities.
const (
	SeverityLow  Severity = "low"
	SeverityHigh Severity = "high"
)

// EventFactKey is the key of an event fact.
type EventFactKey string

// Registered fact keys. Each event type documents which keys it carries; FactTest marks a test
// send. Who caused an event is its Actor, not a fact. Webhook, Slack and email deliveries and the
// public events feed leave out facts that hold personal or account data (names, email addresses,
// the project owner's ID), so those keys never appear on events you receive from them.
const (
	FactAssetName                EventFactKey = "asset-name"
	FactAssetType                EventFactKey = "asset-type"
	FactFileFormat               EventFactKey = "file-format"
	FactModerationStatus         EventFactKey = "moderation-status"
	FactFlaggedCategories        EventFactKey = "flagged-categories"
	FactNote                     EventFactKey = "note"
	FactPreviousStatus           EventFactKey = "previous-status"
	FactFailureReason            EventFactKey = "failure-reason"
	FactBatchID                  EventFactKey = "batch-id"
	FactLimit                    EventFactKey = "limit"
	FactUsed                     EventFactKey = "used"
	FactOrganisationID           EventFactKey = "organisation-id"
	FactOrganisationName         EventFactKey = "organisation-name"
	FactPreviousOrganisationID   EventFactKey = "previous-organisation-id"
	FactPreviousOrganisationName EventFactKey = "previous-organisation-name"
	FactMethod                   EventFactKey = "method"
	FactAPIKeysRevoked           EventFactKey = "api-keys-revoked"
	FactConnectorsPaused         EventFactKey = "connectors-paused"
	FactMemberUserID             EventFactKey = "member-user-id"
	FactMemberName               EventFactKey = "member-name"
	FactRole                     EventFactKey = "role"
	FactConnectorID              EventFactKey = "connector-id"
	FactConnectorName            EventFactKey = "connector-name"
	FactConnectorType            EventFactKey = "connector-type"
	FactConsecutiveFailures      EventFactKey = "consecutive-failures"
	FactLastError                EventFactKey = "last-error"
	FactResumesAt                EventFactKey = "resumes-at"
	FactReason                   EventFactKey = "reason"
	FactUploaderID               EventFactKey = "uploader-id"
	FactUploaderName             EventFactKey = "uploader-name"
	FactDailyLimit               EventFactKey = "daily-limit"
	FactPreviousRole             EventFactKey = "previous-role"
	FactKeyID                    EventFactKey = "key-id"
	FactKeyName                  EventFactKey = "key-name"
	FactCompletedSections        EventFactKey = "completed-sections"
	FactTotalSections            EventFactKey = "total-sections"
	FactAppliedToAsset           EventFactKey = "applied-to-asset"
	FactAutomatedStatus          EventFactKey = "automated-status"
	FactChildAsset               EventFactKey = "child-asset"
	FactChildStatus              EventFactKey = "child-status"
	FactCreatedByName            EventFactKey = "created-by-name"
	FactDecision                 EventFactKey = "decision"
	FactDeletedByName            EventFactKey = "deleted-by-name"
	FactDistance                 EventFactKey = "distance"
	FactHashListID               EventFactKey = "hash-list-id"
	FactHashListName             EventFactKey = "hash-list-name"
	FactInviteeEmail             EventFactKey = "invitee-email"
	FactMatchAction              EventFactKey = "match-action"
	FactParentAsset              EventFactKey = "parent-asset"
	FactReplacedByAssetID        EventFactKey = "replaced-by-asset-id"
	FactRegion                   EventFactKey = "region"
	FactReviewID                 EventFactKey = "review-id"
	FactReviewReason             EventFactKey = "review-reason"
	FactReviewerName             EventFactKey = "reviewer-name"
	FactReviewerCategories       EventFactKey = "reviewer-categories"
	FactReporterID               EventFactKey = "reporter-id"
	FactRevokedByName            EventFactKey = "revoked-by-name"
	FactRule                     EventFactKey = "rule"
	FactStatus                   EventFactKey = "status"
	FactUncertainCategories      EventFactKey = "uncertain-categories"
	FactAuthorID                 EventFactKey = "author-id"
	FactStatusUntil              EventFactKey = "status-until"
	FactStrikes                  EventFactKey = "strikes"
	FactRevision                 EventFactKey = "revision"
	FactSignal                   EventFactKey = "signal"
	FactOutcome                  EventFactKey = "outcome"
	FactAssetID                  EventFactKey = "asset-id"
	FactExternalID               EventFactKey = "external-id"
	FactChanges                  EventFactKey = "changes"
	FactSource                   EventFactKey = "source"
	FactName                     EventFactKey = "name"
	FactAvatarURL                EventFactKey = "avatar-url"
	FactReplyEmails              EventFactKey = "reply-emails"
	FactDeletedBy                EventFactKey = "deleted-by"
	FactThreadID                 EventFactKey = "thread-id"
	FactThreadNamespace          EventFactKey = "thread-namespace"
	FactThreadKey                EventFactKey = "thread-key"
	FactPostID                   EventFactKey = "post-id"
	FactParentID                 EventFactKey = "parent-id"
	FactPostCount                EventFactKey = "post-count"
	FactPostCountSequence        EventFactKey = "post-count-sequence"
	FactAttachmentCount          EventFactKey = "attachment-count"
	FactRemovedBy                EventFactKey = "removed-by"
	FactRemovalReason            EventFactKey = "removal-reason"
	FactRemovalCategories        EventFactKey = "removal-categories"
	FactImported                 EventFactKey = "imported"
	FactSkipped                  EventFactKey = "skipped"
	FactFailed                   EventFactKey = "failed"
	FactConnectionID             EventFactKey = "connection-id"
	FactPlatform                 EventFactKey = "platform"
	FactConnectionName           EventFactKey = "connection-name"
	FactActions                  EventFactKey = "actions"
	FactChannelID                EventFactKey = "channel-id"
	FactMessageURL               EventFactKey = "message-url"
	FactTimedOutUntil            EventFactKey = "timed-out-until"
	FactTest                     EventFactKey = "test"
	FactFeature                  EventFactKey = "feature"
	FactUnmetReason              EventFactKey = "unmet-reason"
)

// EventFact is one registered fact of an event. URL, when present, is a stable link that opens
// the fact's item in the CalmLens portal.
//
// Value is any JSON value because its type depends on Key and the event type (a string,
// number, boolean, string list or null); numbers are json.Number. Read it with Text, Int64,
// Bool or Strings, or decode every fact at once with EventFacts.Decode.
type EventFact struct {
	responseJSON
	Key   EventFactKey `json:"key"`
	Value any          `json:"value"`
	URL   *string      `json:"url,omitempty"`
}

// Text returns a string value.
func (f EventFact) Text() (string, bool) {
	value, ok := f.Value.(string)
	return value, ok
}

// Int64 returns an integer value without losing precision.
func (f EventFact) Int64() (int64, bool) {
	switch value := f.Value.(type) {
	case json.Number:
		n, err := value.Int64()
		return n, err == nil
	case int64:
		return value, true
	case int:
		return int64(value), true
	}
	return 0, false
}

// Bool returns a boolean value.
func (f EventFact) Bool() (bool, bool) {
	value, ok := f.Value.(bool)
	return value, ok
}

// Strings returns a string list value, such as FactFlaggedCategories.
func (f EventFact) Strings() ([]string, bool) {
	switch value := f.Value.(type) {
	case []string:
		return value, true
	case []any:
		result := make([]string, len(value))
		for i, item := range value {
			text, ok := item.(string)
			if !ok {
				return nil, false
			}
			result[i] = text
		}
		return result, true
	}
	return nil, false
}

// EventFacts is the list of facts of an event.
type EventFacts []EventFact

// MarshalJSON encodes nil EventFacts as an empty JSON array rather than null.
func (f EventFacts) MarshalJSON() ([]byte, error) {
	if f == nil {
		return []byte("[]"), nil
	}
	return json.Marshal([]EventFact(f))
}

// Get returns the fact with key.
func (facts EventFacts) Get(key EventFactKey) (EventFact, bool) {
	for _, fact := range facts {
		if fact.Key == key {
			return fact, true
		}
	}
	return EventFact{}, false
}

// GetEventFact returns the value of one of event's facts by key, the first when the key repeats,
// or nil when the event doesn't carry it. A fact's URL, when it has one, is on the fact in
// event.Facts.
func GetEventFact(event *Event, key EventFactKey) any {
	if event == nil {
		return nil
	}
	fact, _ := event.Facts.Get(key)
	return fact.Value
}

// GetEventFacts returns event's facts as values by key, such as
// {"flagged-categories": ["hate"]}. A key the event repeats keeps its first value, as
// GetEventFact reads it.
func GetEventFacts(event *Event) map[EventFactKey]any {
	values := map[EventFactKey]any{}
	if event == nil {
		return values
	}
	for _, fact := range event.Facts {
		if _, seen := values[fact.Key]; !seen {
			values[fact.Key] = fact.Value
		}
	}
	return values
}

// IsTest reports whether the facts mark a test send ({Key: FactTest, Value: true}).
func (facts EventFacts) IsTest() bool {
	fact, ok := facts.Get(FactTest)
	if !ok {
		return false
	}
	value, ok := fact.Bool()
	return ok && value
}

// Decode copies fact values into out, a pointer to a struct whose json tags are fact keys,
// such as *AssetClassifiedFacts. Facts without a matching field are ignored.
func (facts EventFacts) Decode(out any) error {
	values := make(map[EventFactKey]any, len(facts))
	for _, fact := range facts {
		values[fact.Key] = fact.Value
	}
	data, err := json.Marshal(values)
	if err != nil {
		return argumentError("Could not encode event facts", err)
	}
	if err = decodeJSON(data, out); err != nil {
		return &Error{Code: CodeSDKInvalidResponse, Message: "Event facts do not match the requested type", Cause: err}
	}
	return nil
}

// AssetUploadedFacts are the facts of EventAssetUploaded.
type AssetUploadedFacts struct {
	AssetName  *string    `json:"asset-name"`
	AssetType  *AssetType `json:"asset-type"`
	FileFormat *string    `json:"file-format"`
}

// AssetClassifiedFacts are the facts of EventAssetClassified. FlaggedCategories are the parent
// policy categories whose findings decided the status (empty when nothing was acted on), and
// ModerationStatus is the status the policy decided (a ModerationStatus constant other than
// pending); a reviewer's earlier decision on the asset keeps precedence.
type AssetClassifiedFacts struct {
	AssetName         *string          `json:"asset-name"`
	AssetType         *AssetType       `json:"asset-type"`
	FlaggedCategories []Category       `json:"flagged-categories"`
	ModerationStatus  ModerationStatus `json:"moderation-status"`
}

// AssetDecisionFacts are the facts of EventAssetAllowed, EventAssetLimited,
// EventAssetAgeRestricted, EventAssetBlocked and EventAssetPurged, one event per moderation
// status. The event's Actor says who set it: ActorAutomated moderation, an ActorUser (a reviewer
// in the portal, or an assistant acting for one) or an ActorAPIKey through the API.
// FlaggedCategories, when present, are the parent policy categories whose findings decided the
// status. Note is set only for reviewer decisions.
type AssetDecisionFacts struct {
	AssetName         *string    `json:"asset-name"`
	AssetType         *AssetType `json:"asset-type"`
	FlaggedCategories []Category `json:"flagged-categories"`
	Note              *string    `json:"note"`
}

// AssetRequirementNotMetFacts are the facts of EventAssetRequirementNotMet, sent instead of the
// decision's own event when an image doesn't meet its upload's rule and isn't blocked or purged.
// Feature is "face-detection"; other values may be added. ModerationStatus is the asset's decision.
type AssetRequirementNotMetFacts struct {
	AssetName         *string          `json:"asset-name"`
	AssetType         *AssetType       `json:"asset-type"`
	FlaggedCategories []Category       `json:"flagged-categories"`
	Note              *string          `json:"note"`
	Feature           string           `json:"feature"`
	UnmetReason       UnmetReason      `json:"unmet-reason"`
	ModerationStatus  ModerationStatus `json:"moderation-status"`
}

// AssetFailedFacts are the facts of EventAssetFailed.
type AssetFailedFacts struct {
	AssetName *string    `json:"asset-name"`
	AssetType *AssetType `json:"asset-type"`
	// PreviousStatus is the classification status (a ClassificationStatus constant) before the failure.
	PreviousStatus *string `json:"previous-status"`
	// FailureReason is why processing failed (an AssetFailureReason constant).
	FailureReason AssetFailureReason `json:"failure-reason"`
}

// AssetProgressUpdatedFacts are the facts of EventAssetProgressUpdated, sent while long audio or
// video analysed in sections finishes more of them. CompletedSections and TotalSections match the
// asset's AssetClassification.Progress.
type AssetProgressUpdatedFacts struct {
	AssetName         *string    `json:"asset-name"`
	AssetType         *AssetType `json:"asset-type"`
	CompletedSections int64      `json:"completed-sections"`
	TotalSections     int64      `json:"total-sections"`
}

// UsageFreeUploadsExhaustedFacts are the facts of EventUsageFreeUploadsExhausted.
// OrganisationID, the organisation whose free uploads were used, stays in the portal and is empty
// on webhook deliveries.
type UsageFreeUploadsExhaustedFacts struct {
	Limit          int64  `json:"limit"`
	Used           int64  `json:"used"`
	OrganisationID string `json:"organisation-id"`
}

// ProjectMemberJoinedFacts are the facts of EventProjectMemberJoined. Role is "admin",
// "configurator", "editor", "viewer" or "custom"; other values may be added. MemberName stays in
// the portal and is nil on webhook deliveries.
type ProjectMemberJoinedFacts struct {
	MemberUserID string  `json:"member-user-id"`
	MemberName   *string `json:"member-name"`
	Role         string  `json:"role"`
}

// ConnectorType is the kind of a connector, the value of FactConnectorType.
type ConnectorType string

// Values of FactConnectorType. ConnectorDisabledFacts.
const (
	ConnectorTypeInApp   ConnectorType = "in-app"
	ConnectorTypeWebhook ConnectorType = "webhook"
	ConnectorTypeSlack   ConnectorType = "slack"
	ConnectorTypeDiscord ConnectorType = "discord"
	ConnectorTypeEmail   ConnectorType = "email"
)

// ConnectorDisabledFacts are the facts of EventConnectorDisabled, sent when deliveries to a
// connector kept failing and it was turned off. ConnectorType is a ConnectorType constant.
// LastError stays in the portal and is nil on webhook deliveries.
type ConnectorDisabledFacts struct {
	ConnectorID         string        `json:"connector-id"`
	ConnectorName       string        `json:"connector-name"`
	ConnectorType       ConnectorType `json:"connector-type"`
	ConsecutiveFailures int64         `json:"consecutive-failures"`
	LastError           *string       `json:"last-error"`
}

// ConnectionFacts are the facts of EventConnectionConnected and EventConnectionDisconnected:
// the connection, its platform (such as "discord") and the server or channel's name there.
// Reason, on connection.disconnected, is "disconnected" (from the portal), "bot-removed",
// "missing-permissions", "token-revoked" or "api-key-revoked".
type ConnectionFacts struct {
	ConnectionID   string `json:"connection-id"`
	Platform       string `json:"platform"`
	ConnectionName string `json:"connection-name"`
	Reason         string `json:"reason,omitempty"`
}

// ConnectionActionTakenFacts are the facts of EventConnectionActionTaken, sent when CalmLens's
// bot removed a message: Actions holds "message-deleted", and "member-timed-out" when it timed
// out the author. ChannelID, ThreadID and AuthorID are the platform's IDs; ThreadID and
// MessageURL are nil when there are none, and TimedOutUntil (unix milliseconds) is nil when the
// author wasn't timed out.
type ConnectionActionTakenFacts struct {
	ConnectionID   string   `json:"connection-id"`
	Platform       string   `json:"platform"`
	ConnectionName string   `json:"connection-name"`
	Actions        []string `json:"actions"`
	ChannelID      string   `json:"channel-id"`
	ThreadID       *string  `json:"thread-id"`
	AuthorID       string   `json:"author-id"`
	MessageURL     *string  `json:"message-url"`
	TimedOutUntil  *int64   `json:"timed-out-until"`
}

// AuthorStatusChangedFacts are the facts of EventAuthorStatusChanged, sent when an author's
// status or its end changed. Status and PreviousStatus are AuthorStatus constants; StatusUntil
// is when the new status ends (unix milliseconds), nil when it doesn't; Strikes is the author's
// strike count at the change.
type AuthorStatusChangedFacts struct {
	AuthorID       string       `json:"author-id"`
	Status         AuthorStatus `json:"status"`
	PreviousStatus AuthorStatus `json:"previous-status"`
	StatusUntil    *int64       `json:"status-until"`
	Reason         *string      `json:"reason"`
	Strikes        int64        `json:"strikes"`
	Revision       int64        `json:"revision"`
}

// AuthorSignalDetectedFacts are the facts of EventAuthorSignalDetected, sent when CalmLens
// recorded a bot or spam signal on an author (see Authors.ListSignals). Signal is an
// AuthorSignalKind constant and Outcome an AuthorSignalOutcome constant; AssetID is the upload
// that gave the signal.
type AuthorSignalDetectedFacts struct {
	AuthorID string              `json:"author-id"`
	Signal   AuthorSignalKind    `json:"signal"`
	Reason   string              `json:"reason"`
	Outcome  AuthorSignalOutcome `json:"outcome"`
	AssetID  string              `json:"asset-id"`
}

// AuthorProfileChangedFacts are the facts of EventAuthorProfileChanged, sent when a reader's name,
// picture or reply-email setting changed. Changes lists what changed ("name", "avatar",
// "reply-emails"); Source is what changed it ("sign-in", "reader" or "project"); Name, AvatarURL
// and ReplyEmails are the profile after the change.
type AuthorProfileChangedFacts struct {
	AuthorID    string   `json:"author-id"`
	Changes     []string `json:"changes"`
	Source      string   `json:"source"`
	Name        string   `json:"name"`
	AvatarURL   *string  `json:"avatar-url"`
	ReplyEmails bool     `json:"reply-emails"`
}

// AuthorDeletedFacts are the facts of EventAuthorDeleted, sent when an author was deleted, with
// a reader's profile and comments.
type AuthorDeletedFacts struct {
	AuthorID  string `json:"author-id"`
	DeletedBy string `json:"deleted-by"`
}

// PostFacts are the facts of EventPostCreated, EventPostPublished, EventPostDeleted,
// EventPostRemoved, EventPostRestored, EventPostFeatured and EventPostUnfeatured: the post, its
// thread (ThreadKey is your key for the page) and the author ID of whoever wrote it. ParentID, on
// post.created, is the post it replies to, nil for a top-level post. Status, on
// post.created, post.published and post.restored, is the post's status ("published",
// "limited", "pending" or "removed"). RemovedBy, on post.removed, is "moderation" or
// "moderator". PostCount, on every one but post.featured and post.unfeatured, is the thread's post
// count after the change, as readers see it, and PostCountSequence is a monotonic thread counter
// that increases whenever that count changes so out-of-order deliveries can order PostCount updates
// safely. AttachmentCount, on post.created and post.published, is how many attachments the post carries.
type PostFacts struct {
	ThreadID        string  `json:"thread-id"`
	ThreadNamespace string  `json:"thread-namespace"`
	ThreadKey       string  `json:"thread-key"`
	PostID          string  `json:"post-id"`
	AuthorID        string  `json:"author-id"`
	ParentID        *string `json:"parent-id,omitempty"`
	Status          string  `json:"status,omitempty"`
	RemovedBy       string  `json:"removed-by,omitempty"`
	// RemovalReason and RemovalCategories, on post.removed, are why a person removed the post.
	RemovalReason     *DecisionReason `json:"removal-reason,omitempty"`
	RemovalCategories []Category      `json:"removal-categories,omitempty"`
	// PostCount is nil on post.featured and post.unfeatured, which don't change the count.
	PostCount *int64 `json:"post-count,omitempty"`
	// PostCountSequence is nil on post.featured and post.unfeatured, which don't change the count.
	PostCountSequence *int64 `json:"post-count-sequence,omitempty"`
	// AttachmentCount is set on post.created and post.published.
	AttachmentCount *int64 `json:"attachment-count,omitempty"`
}

// ThreadFacts are the facts of EventThreadClosed and EventThreadReopened.
type ThreadFacts struct {
	ThreadID        string `json:"thread-id"`
	ThreadNamespace string `json:"thread-namespace"`
	ThreadKey       string `json:"thread-key"`
}

// DiscussionImportCompletedFacts are the facts of EventDiscussionImportCompleted, sent when a
// batch of posts imported into a project finished: how many were imported, skipped as imported
// before, or failed.
type DiscussionImportCompletedFacts struct {
	Imported int64 `json:"imported"`
	Skipped  int64 `json:"skipped"`
	Failed   int64 `json:"failed"`
}

// AssetRemovedFacts are the facts of EventAssetDeleted, EventAssetContentRemoved,
// EventAssetTrashed, EventAssetRestored and EventAssetRetried. BatchID, on the events an
// Assets.Batch operation causes, is its BatchAssetsResponse.BatchID; nil otherwise.
type AssetRemovedFacts struct {
	AssetName *string    `json:"asset-name"`
	AssetType *AssetType `json:"asset-type"`
	BatchID   *string    `json:"batch-id"`
}

// AssetReplacedFacts are the facts of EventAssetReplaced, sent when a newer upload with the
// asset's external ID was approved and took it over. ReplacedByAssetID is that newer version,
// as in the asset's ReplacedByAssetID.
type AssetReplacedFacts struct {
	AssetName         *string    `json:"asset-name"`
	AssetType         *AssetType `json:"asset-type"`
	ReplacedByAssetID string     `json:"replaced-by-asset-id"`
}

// UsageUploadsPausedFacts are the facts of EventUsageUploadsPaused. Reason is "spend-limit",
// "usage-cap", "project-budget" or "payment-failed"; other values may be added. ResumesAt is when
// uploads resume at the latest, in unix milliseconds (the end of the billing period, or sooner if
// the limit is raised), or nil while an unpaid invoice pauses uploads.
type UsageUploadsPausedFacts struct {
	Reason    string `json:"reason"`
	ResumesAt *int64 `json:"resumes-at"`
}

// UploaderDailyLimitReachedFacts are the facts of EventUploaderDailyLimitReached.
type UploaderDailyLimitReachedFacts struct {
	UploaderID   string `json:"uploader-id"`
	UploaderName string `json:"uploader-name"`
	DailyLimit   int64  `json:"daily-limit"`
}

// ProjectMemberRemovedFacts are the facts of EventProjectMemberRemoved, when someone removed a
// member, and EventProjectMemberLeft, when a member left. Role is the role the member held.
// MemberName stays in the portal and is nil on webhook deliveries.
type ProjectMemberRemovedFacts struct {
	MemberUserID string  `json:"member-user-id"`
	MemberName   *string `json:"member-name"`
	Role         string  `json:"role"`
}

// ProjectMemberRoleChangedFacts are the facts of EventProjectMemberRoleChanged.
type ProjectMemberRoleChangedFacts struct {
	MemberUserID string  `json:"member-user-id"`
	MemberName   *string `json:"member-name"`
	PreviousRole string  `json:"previous-role"`
	Role         string  `json:"role"`
}

// ProjectInvitationSentFacts are the facts of EventProjectInvitationSent.
type ProjectInvitationSentFacts struct {
	Role string `json:"role"`
}

// TransferMethod is how a project was transferred, the value of FactMethod.
type TransferMethod string

// Values of FactMethod on EventProjectTransferred.
const (
	// TransferMethodHandover is a project an owner of the receiving organisation accepted from
	// another organisation.
	TransferMethodHandover TransferMethod = "handover"
	// TransferMethodMove is a project someone who owns both organisations moved.
	TransferMethodMove TransferMethod = "move"
)

// ProjectTransferredFacts are the facts of EventProjectTransferred, sent when the project moved
// to another organisation. Method is TransferMethodHandover or TransferMethodMove; a handover
// revokes APIKeysRevoked of the project's API keys and pauses ConnectorsPaused of its connectors.
type ProjectTransferredFacts struct {
	PreviousOrganisationID   string         `json:"previous-organisation-id"`
	PreviousOrganisationName string         `json:"previous-organisation-name"`
	OrganisationID           string         `json:"organisation-id"`
	OrganisationName         string         `json:"organisation-name"`
	Method                   TransferMethod `json:"method"`
	APIKeysRevoked           int64          `json:"api-keys-revoked"`
	ConnectorsPaused         int64          `json:"connectors-paused"`
}

// APIKeyCreatedFacts are the facts of EventAPIKeyCreated.
type APIKeyCreatedFacts struct {
	KeyID   string  `json:"key-id"`
	KeyName *string `json:"key-name"`
	Role    string  `json:"role"`
}

// APIKeyRevokedFacts are the facts of EventAPIKeyRevoked, when a key was revoked (kept but no
// longer usable), and EventAPIKeyDeleted, when it was deleted.
type APIKeyRevokedFacts struct {
	KeyID   string  `json:"key-id"`
	KeyName *string `json:"key-name"`
}
