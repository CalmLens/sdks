package calmlens

import (
	"context"
	"encoding/json"
	"net/url"
	"strconv"
)

// UploaderAccess is who can upload with an uploader.
type UploaderAccess string

// Values of Uploader.Access.
const (
	// UploaderAccessToken needs an upload token signed by your server.
	UploaderAccessToken UploaderAccess = "token"
	// UploaderAccessAnyone accepts the uploader ID alone, and needs a DailyUploadLimit.
	UploaderAccessAnyone UploaderAccess = "anyone"
)

// Uploader holds the rules for uploads made from browsers and apps. Key identifies it within
// the project, and Revision changes with every saved change.
type Uploader struct {
	responseJSON
	ID              string  `json:"id"`
	ProjectID       string  `json:"projectId"`
	CreatedByUserID *string `json:"createdByUserId"`
	Key             string  `json:"key"`
	Revision        int     `json:"revision"`
	Name            string  `json:"name"`
	// Access is UploaderAccessToken or UploaderAccessAnyone.
	Access UploaderAccess `json:"access"`
	// Enabled is whether the uploader accepts uploads.
	Enabled bool `json:"enabled"`
	// AllowedContentTypes are the file types the uploader accepts, in any mix of asset types, MIME
	// types and extensions, such as "image", "image/png" or ".pdf"; nil accepts any supported type.
	AllowedContentTypes []string `json:"allowedContentTypes"`
	// MaxSizeInBytes is the largest upload the uploader accepts; nil uses the standard limits.
	MaxSizeInBytes *int64 `json:"maxSizeInBytes"`
	// ByType holds settings by file type, such as "video" and ".pdf", used instead of the uploader's
	// own for uploads of that type: each key is an asset type, a MIME type or an extension, and the
	// closest one to the file applies. Nil uses the uploader's for every type.
	ByType map[string]UploaderTypeSettings `json:"byType"`
	// FolderID is the folder uploads go into; nil uses the project's default folder, or the project's root without one.
	FolderID *string `json:"folderId"`
	// PolicyID is the moderation policy for uploads through the uploader; nil uses the project's.
	PolicyID *string `json:"policyId"`
	// Visibility of uploaded assets: VisibilityPrivate or VisibilityPublic.
	Visibility Visibility `json:"visibility"`
	// ProcessingOptions apply to every upload through the uploader.
	ProcessingOptions *ProcessingOptions `json:"processingOptions"`
	// RevealDecision is whether browser uploads see the moderation decision for their own upload.
	RevealDecision bool `json:"revealDecision"`
	// AllowOverwrite is whether uploads through the uploader may set Overwrite, uploading a new
	// version of the asset that holds their external ID.
	AllowOverwrite bool `json:"allowOverwrite"`
	// DailyUploadLimit is the most uploads the uploader accepts from each client (IP address) per
	// UTC day.
	DailyUploadLimit *int  `json:"dailyUploadLimit"`
	CreatedAt        int64 `json:"createdAt"`
	// UpdatedAt is when it last changed; nil when the API leaves it out.
	UpdatedAt *int64 `json:"updatedAt,omitempty"`
	APIResource
}

// UploaderTypeSettings are an uploader's settings for one file type. A field left nil uses the
// uploader's own.
type UploaderTypeSettings struct {
	responseJSON
	// MaxSizeInBytes is the largest upload of this type the uploader accepts.
	MaxSizeInBytes *int64 `json:"maxSizeInBytes,omitempty"`
}

// ListUploadersOptions selects a page of the project's uploaders. Cursor is the previous
// page's NextCursor; PageSize is 1 to 100 (0 for the API's default). Sort works as in
// ListAssetsOptions, except that uploaders list oldest first by default.
type ListUploadersOptions struct {
	Cursor   string `json:"cursor,omitempty"`
	PageSize int    `json:"pageSize,omitempty"`
	Sort     string `json:"sort,omitempty"`
	Params   `json:"-"`
}

// UploaderPage is one page of the project's uploaders.
type UploaderPage struct {
	responseJSON
	Items      []Uploader `json:"items"`
	HasMore    bool       `json:"hasMore"`
	NextCursor *string    `json:"nextCursor"`
	APIResource
}

// UploaderDefinition is one uploader's whole definition, addressed by Key. Key and Name are
// required; fields left unset take their defaults, so the stored uploader matches what was sent.
type UploaderDefinition struct {
	Key string `json:"key"`
	// Revision is the revision you last read. An uploader changed since is refused with
	// CodeUploaderRevisionConflict; Ptr(0) creates it only if no uploader has this key. Nil
	// creates or replaces the uploader whatever its revision.
	Revision *int   `json:"revision"`
	Name     string `json:"name"`
	// Access is UploaderAccessToken (the default) or UploaderAccessAnyone, which needs a
	// DailyUploadLimit.
	Access UploaderAccess `json:"access"`
	// Enabled is whether the uploader accepts uploads (default true).
	Enabled *bool `json:"enabled"`
	// AllowedContentTypes are the file types the uploader accepts, in any mix of asset types, MIME
	// types and extensions, such as "image", "image/png" or ".pdf". Empty accepts any supported type.
	AllowedContentTypes []string `json:"allowedContentTypes"`
	// MaxSizeInBytes is the largest upload the uploader accepts; nil uses the standard limits.
	MaxSizeInBytes *int64 `json:"maxSizeInBytes"`
	// ByType holds settings by file type, such as "video" and ".pdf", used instead of the uploader's
	// own for uploads of that type: each key is an asset type, a MIME type or an extension, and the
	// closest one to the file applies. Nil uses the uploader's for every type.
	ByType map[string]UploaderTypeSettings `json:"byType"`
	// FolderID is the folder uploads go into; unset or null uses the project's default folder, or the project's root without one.
	FolderID Patch[string] `json:"folderId"`
	// PolicyID is the moderation policy for uploads through the uploader; unset or null uses the
	// project's.
	PolicyID Patch[string] `json:"policyId"`
	// Visibility of uploaded assets: VisibilityPrivate (the default) or VisibilityPublic.
	Visibility Visibility `json:"visibility"`
	// ProcessingOptions apply to every upload through the uploader.
	ProcessingOptions *ProcessingOptions `json:"processingOptions"`
	// RevealDecision is whether browser uploads see the moderation decision for their own upload
	// (default false).
	RevealDecision *bool `json:"revealDecision"`
	// AllowOverwrite is whether uploads through the uploader may set Overwrite, uploading a new
	// version of the asset that holds their external ID (default false).
	AllowOverwrite *bool `json:"allowOverwrite"`
	// DailyUploadLimit is the most uploads the uploader accepts from each client (IP address) per
	// UTC day.
	DailyUploadLimit *int `json:"dailyUploadLimit"`
}

// MarshalJSON encodes the definition with only the fields that are set.
func (d UploaderDefinition) MarshalJSON() ([]byte, error) {
	body := map[string]any{"key": d.Key, "name": d.Name}
	if d.Revision != nil {
		body["revision"] = *d.Revision
	}
	putUploaderCreateFields(body, d.Access, d.Enabled, d.AllowedContentTypes, d.MaxSizeInBytes, d.ByType, d.FolderID, d.PolicyID, d.Visibility, d.ProcessingOptions, d.RevealDecision, d.AllowOverwrite, d.DailyUploadLimit)
	return json.Marshal(body)
}

func putUploaderCreateFields(body map[string]any, access UploaderAccess, enabled *bool, allowed []string, maxSize *int64, byType map[string]UploaderTypeSettings, folderID, policyID Patch[string], visibility Visibility, processing *ProcessingOptions, revealDecision, allowOverwrite *bool, dailyLimit *int) {
	if access != "" {
		body["access"] = access
	}
	if enabled != nil {
		body["enabled"] = *enabled
	}
	if allowed != nil {
		body["allowedContentTypes"] = allowed
	}
	if maxSize != nil {
		body["maxSizeInBytes"] = *maxSize
	}
	if byType != nil {
		body["byType"] = byType
	}
	folderID.put(body, "folderId")
	policyID.put(body, "policyId")
	if visibility != "" {
		body["visibility"] = visibility
	}
	if processing != nil {
		body["processingOptions"] = processing
	}
	if revealDecision != nil {
		body["revealDecision"] = *revealDecision
	}
	if allowOverwrite != nil {
		body["allowOverwrite"] = *allowOverwrite
	}
	if dailyLimit != nil {
		body["dailyUploadLimit"] = *dailyLimit
	}
}

// CreateUploaderOptions creates a new uploader in the project. Key and Name are required; fields
// left unset take their defaults.
type CreateUploaderOptions struct {
	Key                 string
	Name                string
	Access              UploaderAccess
	Enabled             *bool
	AllowedContentTypes []string
	MaxSizeInBytes      *int64
	ByType              map[string]UploaderTypeSettings
	FolderID            Patch[string]
	PolicyID            Patch[string]
	Visibility          Visibility
	ProcessingOptions   *ProcessingOptions
	RevealDecision      *bool
	AllowOverwrite      *bool
	DailyUploadLimit    *int
	Params              `json:"-"`
}

// MarshalJSON encodes the request body with only the fields that are set.
func (o CreateUploaderOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{"key": o.Key, "name": o.Name}
	putUploaderCreateFields(body, o.Access, o.Enabled, o.AllowedContentTypes, o.MaxSizeInBytes, o.ByType, o.FolderID, o.PolicyID, o.Visibility, o.ProcessingOptions, o.RevealDecision, o.AllowOverwrite, o.DailyUploadLimit)
	return json.Marshal(body)
}

// UpdateUploaderOptions updates an existing uploader. Fields left unset are unchanged; Null
// clears a nullable field. ByType replaces the settings for every file type. Send Revision to
// refuse concurrent edits.
type UpdateUploaderOptions struct {
	UploaderID          string `json:"uploaderId"`
	Revision            *int
	Name                *string
	Access              UploaderAccess
	Enabled             *bool
	AllowedContentTypes Patch[[]string]
	MaxSizeInBytes      Patch[int64]
	ByType              Patch[map[string]UploaderTypeSettings]
	FolderID            Patch[string]
	PolicyID            Patch[string]
	Visibility          Visibility
	ProcessingOptions   Patch[ProcessingOptionsPatch]
	RevealDecision      *bool
	AllowOverwrite      *bool
	DailyUploadLimit    Patch[int]
	Params              `json:"-"`
}

// MarshalJSON encodes only the fields that are set, without UploaderID.
func (o UpdateUploaderOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Revision != nil {
		body["revision"] = *o.Revision
	}
	if o.Name != nil {
		body["name"] = *o.Name
	}
	if o.Access != "" {
		body["access"] = o.Access
	}
	if o.Enabled != nil {
		body["enabled"] = *o.Enabled
	}
	o.AllowedContentTypes.put(body, "allowedContentTypes")
	o.MaxSizeInBytes.put(body, "maxSizeInBytes")
	o.ByType.put(body, "byType")
	o.FolderID.put(body, "folderId")
	o.PolicyID.put(body, "policyId")
	if o.Visibility != "" {
		body["visibility"] = o.Visibility
	}
	o.ProcessingOptions.put(body, "processingOptions")
	if o.RevealDecision != nil {
		body["revealDecision"] = *o.RevealDecision
	}
	if o.AllowOverwrite != nil {
		body["allowOverwrite"] = *o.AllowOverwrite
	}
	o.DailyUploadLimit.put(body, "dailyUploadLimit")
	return json.Marshal(body)
}

// EnsureUploadersOptions are the uploaders to create or replace, at most 50 per request.
type EnsureUploadersOptions struct {
	Uploaders []UploaderDefinition `json:"uploaders"`
	Params    `json:"-"`
}

// EnsureUploadersResponse holds the stored uploaders, in the order they were sent.
type EnsureUploadersResponse struct {
	responseJSON
	Uploaders []Uploader `json:"uploaders"`
	APIResource
}

// UploaderIDOptions identifies an uploader.
type UploaderIDOptions struct {
	UploaderID string
	Params     `json:"-"`
}

// UploadersService manages the project's uploaders: the rules for uploads from browsers
// and apps. Ensure creates or replaces uploaders by key, for deploys that declare them in code.
type UploadersService struct{ c *ServerClient }

// List returns one page of the project's uploaders, oldest first unless options.Sort says
// otherwise. Use ListAll to iterate over every page.
func (s *UploadersService) List(ctx context.Context, options ListUploadersOptions) (*UploaderPage, error) {
	ctx, paramsErr := withCall(ctx, "uploaders.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	params, err := query(options)
	if err != nil {
		return nil, err
	}
	var result UploaderPage
	if err = s.c.request(ctx, "GET", s.c.project("uploaders"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ListAll iterates over every uploader of the project, starting at options.Cursor.
func (s *UploadersService) ListAll(options ListUploadersOptions) *Iterator[Uploader] {
	return newIterator(options.Cursor, func(ctx context.Context, cursor string) ([]Uploader, string, bool, error) {
		options.Cursor = cursor
		page, err := s.List(ctx, options)
		if err != nil {
			return nil, "", false, err
		}
		return page.Items, cursorOf(page.NextCursor), page.HasMore, nil
	})
}

// Retrieve returns an uploader by ID.
func (s *UploadersService) Retrieve(ctx context.Context, options UploaderIDOptions) (*Uploader, error) {
	ctx, paramsErr := withCall(ctx, "uploaders.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("uploaders", options.UploaderID, "")
	if err != nil {
		return nil, err
	}
	var result Uploader
	if err := s.c.request(ctx, "GET", path, nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Create creates a new uploader in the project. Its key must be unique within the project.
func (s *UploadersService) Create(ctx context.Context, options CreateUploaderOptions) (*Uploader, error) {
	ctx, paramsErr := withCall(ctx, "uploaders.create", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result Uploader
	if err := s.c.request(ctx, "POST", s.c.project("uploaders"), nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Update updates an existing uploader.
func (s *UploadersService) Update(ctx context.Context, options UpdateUploaderOptions) (*Uploader, error) {
	ctx, paramsErr := withCall(ctx, "uploaders.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("uploaders", options.UploaderID, "")
	if err != nil {
		return nil, err
	}
	var result Uploader
	if err := s.c.request(ctx, "PATCH", path, nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Ensure creates each uploader, or replaces it with the definition sent, by key. An unchanged uploader
// keeps its revision, so deploys can send their uploaders every time. Every uploader is checked before
// any is saved.
func (s *UploadersService) Ensure(ctx context.Context, options EnsureUploadersOptions) (*EnsureUploadersResponse, error) {
	ctx, paramsErr := withCall(ctx, "uploaders.ensure", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result EnsureUploadersResponse
	if err := s.c.request(ctx, "PUT", s.c.project("uploaders"), nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Delete deletes an uploader. Browsers can no longer upload through it; assets already
// uploaded stay.
func (s *UploadersService) Delete(ctx context.Context, options UploaderIDOptions) error {
	ctx, paramsErr := withCall(ctx, "uploaders.delete", options.Params)
	if paramsErr != nil {
		return paramsErr
	}
	path, err := resourcePath("uploaders", options.UploaderID, "")
	if err != nil {
		return err
	}
	return s.c.request(ctx, "DELETE", path, nil, nil, nil)
}

// RemoteURLRule restricts the domains a project accepts when content is submitted by URL.
type RemoteURLRule struct {
	responseJSON
	// Mode is "allow", which accepts only Domains, or "deny", which accepts every domain except
	// Domains.
	Mode RemoteURLRuleMode `json:"mode"`
	// Domains are bare lowercase domains such as example.com.
	Domains []string `json:"domains"`
}

// HumanReviewSettings say which automated decisions are sampled into the human review queue. The
// zero value samples none, which is the default.
type HumanReviewSettings struct {
	responseJSON
	AllowedSamplePercent    float64 `json:"allowedSamplePercent"`
	RestrictedSamplePercent float64 `json:"restrictedSamplePercent"`
	// UncertaintyMarginPercent queues decisions with a moderated category whose policy score lies
	// less than this many percentage points from the policy threshold. 0 turns it off.
	UncertaintyMarginPercent float64 `json:"uncertaintyMarginPercent"`
	// ReviewMissingEvidence queues decisions with evidence that couldn't be assessed.
	ReviewMissingEvidence bool `json:"reviewMissingEvidence"`
}

// HumanReviewSettingsInput is the human review sampling an update stores: fields left nil return
// to their defaults (0 and false, sampling nothing). See HumanReviewSettings for each field.
type HumanReviewSettingsInput struct {
	AllowedSamplePercent     *float64 `json:"allowedSamplePercent,omitempty"`
	RestrictedSamplePercent  *float64 `json:"restrictedSamplePercent,omitempty"`
	UncertaintyMarginPercent *float64 `json:"uncertaintyMarginPercent,omitempty"`
	ReviewMissingEvidence    *bool    `json:"reviewMissingEvidence,omitempty"`
}

// ProjectSettings are a project's settings with defaults filled in. The project's policy and
// metadata fields have their own endpoints.
type ProjectSettings struct {
	responseJSON
	RetainContent bool `json:"retainContent"`
	// BlockUnmoderatedAssets makes the CDN refuse assets whose moderation is still pending.
	BlockUnmoderatedAssets bool `json:"blockUnmoderatedAssets"`
	// StoreSensitiveMetadata keeps embedded image metadata (EXIF, XMP and IPTC) on uploads.
	StoreSensitiveMetadata bool `json:"storeSensitiveMetadata"`
	// StreamingEnabled prepares an adaptive stream of audio and video uploads that keep
	// their content.
	StreamingEnabled bool `json:"streamingEnabled"`
	// StreamingMaxResolution caps new adaptive video streams at 1080p, 1440p or 2160p.
	StreamingMaxResolution StreamMaxResolution `json:"streamingMaxResolution"`
	// AutoTaggingEnabled (preview) tags and describes every upload that keeps its content once
	// it is allowed, limited or age-restricted, unless the upload's ProcessingFeatures.AutoTagging
	// says otherwise.
	AutoTaggingEnabled bool `json:"autoTaggingEnabled"`
	// AIMediaSearchEnabled indexes audio speech and video frames and transcripts for AI search.
	AIMediaSearchEnabled bool `json:"aiMediaSearchEnabled"`
	// RemoteURLRule restricts the domains accepted by URL; nil accepts every public domain.
	RemoteURLRule *RemoteURLRule      `json:"remoteUrlRule"`
	HumanReview   HumanReviewSettings `json:"humanReview"`
	// TrashRetentionDays is how many days (0 to 365) a deleted asset stays in the project's
	// trash, where Assets.Restore can bring it back, before it is deleted for good. With 0,
	// Assets.Delete deletes for good at once.
	TrashRetentionDays int `json:"trashRetentionDays"`
	// AuthorRules (preview) give authors a status automatically when they collect enough strikes.
	AuthorRules AuthorRules `json:"authorRules"`
	// AuthorSignals (preview) say what CalmLens does when an author posts like a bot.
	AuthorSignals AuthorSignalRules `json:"authorSignals"`
	// Origins are the scheme, host and port the project's pages load from, such as
	// "https://dailybugle.example".
	Origins []string `json:"origins"`
	// DefaultFolderID is the folder new uploads from the project's visitors go into, through its
	// uploaders and discussions, unless an uploader names its own folder; nil puts them in the
	// project's root.
	DefaultFolderID *string `json:"defaultFolderId"`
	// HumanCheck is how the project checks visitors are people before they post or start
	// an upload through one of its uploaders.
	HumanCheck ProjectHumanCheck `json:"humanCheck"`
	// NativeApps is whether the project's native and React Native apps, which send no Origin, may
	// upload and post.
	NativeApps                bool               `json:"nativeApps"`
	AllowUploadsFromAnyOrigin bool               `json:"allowUploadsFromAnyOrigin"`
	Discussions               DiscussionSettings `json:"discussions"`
	// Theme is how the project's discussions and uploaders look.
	Theme SiteTheme `json:"theme"`
}

// AuthorRules (preview) give authors a status automatically: an author who collects Strikes
// strikes within WindowDays days becomes Status for DurationDays days. The default is off, with 3
// strikes in 30 days watching an author for 7 days.
type AuthorRules struct {
	responseJSON
	// Enabled says whether the rule gives statuses.
	Enabled bool `json:"enabled"`
	// Strikes is how many strikes within the window give the status, 1 to 100.
	Strikes int `json:"strikes"`
	// WindowDays is how many days back strikes count, 1 to 365.
	WindowDays int `json:"windowDays"`
	// Status is the status the rule gives.
	Status AuthorRuleStatus `json:"status"`
	// DurationDays is how many days the status lasts, 1 to 365.
	DurationDays int `json:"durationDays"`
}

// AuthorRuleStatus is the status an AuthorRules rule gives.
type AuthorRuleStatus string

// Author rule statuses.
const (
	// AuthorRuleStatusWatched holds the author's new uploads for human review.
	AuthorRuleStatusWatched AuthorRuleStatus = "watched"
	// AuthorRuleStatusSuspended suspends the author for the rule's DurationDays.
	AuthorRuleStatusSuspended AuthorRuleStatus = "suspended"
)

// AuthorSignalRules (preview) say what CalmLens does when an author posts faster than a person
// plausibly could (Velocity) or repeats the same content (Repetition). A signal never changes an
// upload's decision. The default has repetition on (5 copies in 24 hours watch the author for 7
// days) and velocity off.
type AuthorSignalRules struct {
	responseJSON
	Velocity   VelocitySignalRule   `json:"velocity"`
	Repetition RepetitionSignalRule `json:"repetition"`
}

// VelocitySignalRule is the velocity signal: an author, or the visitor address their comments come
// from, posting Uploads uploads within WindowMinutes minutes.
type VelocitySignalRule struct {
	responseJSON
	Enabled bool `json:"enabled"`
	// Uploads is how many uploads within the window give the signal, 5 to 1000.
	Uploads int `json:"uploads"`
	// WindowMinutes is how many minutes back uploads count, 1 to 1440.
	WindowMinutes int `json:"windowMinutes"`
	// Effect is what the signal does: give the author a strike, or watch them.
	Effect AuthorSignalEffect `json:"effect"`
	// DurationDays is how many days a watch lasts, 1 to 365.
	DurationDays int `json:"durationDays"`
}

// RepetitionSignalRule is the repetition signal: Copies copies of the same or near-identical text
// or image within WindowHours hours.
type RepetitionSignalRule struct {
	responseJSON
	Enabled bool `json:"enabled"`
	// Copies is how many copies within the window give the signal, 2 to 100.
	Copies int `json:"copies"`
	// WindowHours is how many hours back copies count, 1 to 168.
	WindowHours int `json:"windowHours"`
	// AcrossAuthors counts copies from other authors too; false counts only the author's own.
	AcrossAuthors bool `json:"acrossAuthors"`
	// Effect is what the signal does: give the author a strike, or watch them.
	Effect AuthorSignalEffect `json:"effect"`
	// DurationDays is how many days a watch lasts, 1 to 365.
	DurationDays int `json:"durationDays"`
}

// AuthorSignalEffect is what a bot or spam signal does to the author.
type AuthorSignalEffect string

// Author signal effects.
const (
	// AuthorSignalEffectStrike gives the author a strike, which AuthorRules count.
	AuthorSignalEffectStrike AuthorSignalEffect = "strike"
	// AuthorSignalEffectWatch watches the author for the signal's DurationDays.
	AuthorSignalEffectWatch AuthorSignalEffect = "watch"
)

// AuthorRulesPatch changes some of the author rule. See AuthorRules for each field.
type AuthorRulesPatch struct {
	Enabled      Patch[bool]
	Strikes      Patch[int]
	WindowDays   Patch[int]
	Status       Patch[AuthorRuleStatus]
	DurationDays Patch[int]
}

// MarshalJSON encodes only the fields that are set.
func (p AuthorRulesPatch) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	p.Enabled.put(body, "enabled")
	p.Strikes.put(body, "strikes")
	p.WindowDays.put(body, "windowDays")
	p.Status.put(body, "status")
	p.DurationDays.put(body, "durationDays")
	return json.Marshal(body)
}

// AuthorSignalRulesPatch changes some of the bot and spam signals; each signal changes only the
// fields it sets. See AuthorSignalRules.
type AuthorSignalRulesPatch struct {
	Velocity   Patch[VelocitySignalRulePatch]
	Repetition Patch[RepetitionSignalRulePatch]
}

// MarshalJSON encodes only the fields that are set.
func (p AuthorSignalRulesPatch) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	p.Velocity.put(body, "velocity")
	p.Repetition.put(body, "repetition")
	return json.Marshal(body)
}

// VelocitySignalRulePatch changes some of the velocity signal. See VelocitySignalRule for each
// field.
type VelocitySignalRulePatch struct {
	Enabled       Patch[bool]
	Uploads       Patch[int]
	WindowMinutes Patch[int]
	Effect        Patch[AuthorSignalEffect]
	DurationDays  Patch[int]
}

// MarshalJSON encodes only the fields that are set.
func (p VelocitySignalRulePatch) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	p.Enabled.put(body, "enabled")
	p.Uploads.put(body, "uploads")
	p.WindowMinutes.put(body, "windowMinutes")
	p.Effect.put(body, "effect")
	p.DurationDays.put(body, "durationDays")
	return json.Marshal(body)
}

// RepetitionSignalRulePatch changes some of the repetition signal. See RepetitionSignalRule for
// each field.
type RepetitionSignalRulePatch struct {
	Enabled       Patch[bool]
	Copies        Patch[int]
	WindowHours   Patch[int]
	AcrossAuthors Patch[bool]
	Effect        Patch[AuthorSignalEffect]
	DurationDays  Patch[int]
}

// MarshalJSON encodes only the fields that are set.
func (p RepetitionSignalRulePatch) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	p.Enabled.put(body, "enabled")
	p.Copies.put(body, "copies")
	p.WindowHours.put(body, "windowHours")
	p.AcrossAuthors.put(body, "acrossAuthors")
	p.Effect.put(body, "effect")
	p.DurationDays.put(body, "durationDays")
	return json.Marshal(body)
}

// ProjectSettingsResource is a project's settings and the revision to send back with a change.
type ProjectSettingsResource struct {
	responseJSON
	ProjectID string `json:"projectId"`
	// Revision counts changes to the project's settings and metadata fields, starting at 1.
	Revision int `json:"revision"`
	// AvatarUploaderID is the uploader authors' profile pictures go through; nil until the
	// project has one.
	AvatarUploaderID *string `json:"avatarUploaderId"`
	// AttachmentUploaderID is the uploader post attachments go through, created when
	// Discussions.Attachments is first turned on; nil until then.
	AttachmentUploaderID *string         `json:"attachmentUploaderId"`
	Settings             ProjectSettings `json:"settings"`
	APIResource
}

// ProjectSettingsInput is the complete settings an update stores: fields left unset return to
// their defaults. See ProjectSettings for what each one does.
type ProjectSettingsInput struct {
	// RetainContent defaults to true.
	RetainContent *bool `json:"retainContent"`
	// BlockUnmoderatedAssets defaults to true.
	BlockUnmoderatedAssets *bool `json:"blockUnmoderatedAssets"`
	// StoreSensitiveMetadata defaults to false.
	StoreSensitiveMetadata *bool `json:"storeSensitiveMetadata"`
	// StreamingEnabled defaults to false.
	StreamingEnabled *bool `json:"streamingEnabled"`
	// StreamingMaxResolution defaults to 2160p.
	StreamingMaxResolution StreamMaxResolution `json:"streamingMaxResolution"`
	// AutoTaggingEnabled defaults to false.
	AutoTaggingEnabled *bool `json:"autoTaggingEnabled"`
	// AIMediaSearchEnabled defaults to false. Turning it on needs
	// ReplaceProjectSettingsOptions.SearchIndexingBudgetUnits.
	AIMediaSearchEnabled *bool `json:"aiMediaSearchEnabled"`
	// RemoteURLRule defaults to null, which accepts every public domain.
	RemoteURLRule Patch[RemoteURLRule] `json:"remoteUrlRule"`
	// HumanReview defaults to sampling nothing.
	HumanReview *HumanReviewSettingsInput `json:"humanReview"`
	// TrashRetentionDays defaults to 30.
	TrashRetentionDays *int `json:"trashRetentionDays"`
	// AuthorRules (preview) defaults to off, with 3 strikes in 30 days watching an author for 7
	// days.
	AuthorRules *AuthorRules `json:"authorRules"`
	// AuthorSignals (preview) defaults to repetition on (5 copies in 24 hours watch the author for
	// 7 days) and velocity off (30 uploads in 10 minutes watch the author for 1 day).
	AuthorSignals             *AuthorSignalRules  `json:"authorSignals"`
	Origins                   []string            `json:"origins"`
	DefaultFolderID           Patch[string]       `json:"defaultFolderId"`
	HumanCheck                ProjectHumanCheck   `json:"humanCheck"`
	NativeApps                *bool               `json:"nativeApps"`
	AllowUploadsFromAnyOrigin *bool               `json:"allowUploadsFromAnyOrigin"`
	Discussions               *DiscussionSettings `json:"discussions"`
	Theme                     *SiteTheme          `json:"theme"`
}

// MarshalJSON encodes the settings with only the fields that are set.
func (s ProjectSettingsInput) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if s.RetainContent != nil {
		body["retainContent"] = *s.RetainContent
	}
	if s.BlockUnmoderatedAssets != nil {
		body["blockUnmoderatedAssets"] = *s.BlockUnmoderatedAssets
	}
	if s.StoreSensitiveMetadata != nil {
		body["storeSensitiveMetadata"] = *s.StoreSensitiveMetadata
	}
	if s.StreamingEnabled != nil {
		body["streamingEnabled"] = *s.StreamingEnabled
	}
	if s.StreamingMaxResolution != "" {
		body["streamingMaxResolution"] = s.StreamingMaxResolution
	}
	if s.AutoTaggingEnabled != nil {
		body["autoTaggingEnabled"] = *s.AutoTaggingEnabled
	}
	if s.AIMediaSearchEnabled != nil {
		body["aiMediaSearchEnabled"] = *s.AIMediaSearchEnabled
	}
	s.RemoteURLRule.put(body, "remoteUrlRule")
	if s.HumanReview != nil {
		body["humanReview"] = s.HumanReview
	}
	if s.TrashRetentionDays != nil {
		body["trashRetentionDays"] = *s.TrashRetentionDays
	}
	if s.AuthorRules != nil {
		body["authorRules"] = s.AuthorRules
	}
	if s.AuthorSignals != nil {
		body["authorSignals"] = s.AuthorSignals
	}
	if s.Origins != nil {
		body["origins"] = s.Origins
	}
	s.DefaultFolderID.put(body, "defaultFolderId")
	if s.HumanCheck != "" {
		body["humanCheck"] = s.HumanCheck
	}
	if s.AllowUploadsFromAnyOrigin != nil {
		body["allowUploadsFromAnyOrigin"] = *s.AllowUploadsFromAnyOrigin
	}
	if s.NativeApps != nil {
		body["nativeApps"] = *s.NativeApps
	}
	if s.Discussions != nil {
		body["discussions"] = s.Discussions
	}
	if s.Theme != nil {
		body["theme"] = s.Theme
	}
	return json.Marshal(body)
}

// ReplaceProjectSettingsOptions replaces the project's settings.
type ReplaceProjectSettingsOptions struct {
	// Revision is the revision you last read. Settings or metadata fields changed since are
	// refused with CodeProjectSettingsRevisionConflict; 0 replaces them whatever their revision.
	Revision int                  `json:"revision,omitempty"`
	Settings ProjectSettingsInput `json:"settings"`
	// SearchIndexingBudgetUnits is needed when turning on AIMediaSearchEnabled: the most indexing
	// units you accept for the project's existing media. A value below the estimate is refused
	// with CodeSearchEstimateChanged, whose details give the estimate.
	SearchIndexingBudgetUnits *float64 `json:"searchIndexingBudgetUnits,omitempty"`
	Params                    `json:"-"`
}

// UpdateProjectSettingsOptions changes some of the project's settings, leaving the rest as they
// are. Revision and SearchIndexingBudgetUnits work as in ReplaceProjectSettingsOptions.
type UpdateProjectSettingsOptions struct {
	Revision                  int                  `json:"revision,omitempty"`
	Settings                  ProjectSettingsPatch `json:"settings"`
	SearchIndexingBudgetUnits *float64             `json:"searchIndexingBudgetUnits,omitempty"`
	Params                    `json:"-"`
}

// ProjectSettingsPatch is a JSON Merge Patch of the project's settings: fields left unset are
// unchanged, Null returns a setting to its default, and a set list replaces the whole list.
// HumanReview, AuthorRules, AuthorSignals, Discussions and Theme change only the fields they set.
// See ProjectSettings for what each one does.
type ProjectSettingsPatch struct {
	RetainContent          Patch[bool]
	BlockUnmoderatedAssets Patch[bool]
	StoreSensitiveMetadata Patch[bool]
	StreamingEnabled       Patch[bool]
	StreamingMaxResolution Patch[StreamMaxResolution]
	AutoTaggingEnabled     Patch[bool]
	// AIMediaSearchEnabled needs UpdateProjectSettingsOptions.SearchIndexingBudgetUnits to turn on.
	AIMediaSearchEnabled Patch[bool]
	// RemoteURLRule changes the fields it sets; Null accepts every public domain.
	RemoteURLRule Patch[RemoteURLRulePatch]
	HumanReview   Patch[HumanReviewSettingsPatch]
	// TrashRetentionDays is 0 to 365; Null returns it to 30.
	TrashRetentionDays Patch[int]
	// AuthorRules (preview) changes the fields it sets; Null returns the rule to its default.
	AuthorRules Patch[AuthorRulesPatch]
	// AuthorSignals (preview) changes the fields it sets in each signal; Null returns both signals
	// to their defaults.
	AuthorSignals             Patch[AuthorSignalRulesPatch]
	Origins                   Patch[[]string]
	DefaultFolderID           Patch[string]
	HumanCheck                Patch[ProjectHumanCheck]
	NativeApps                Patch[bool]
	AllowUploadsFromAnyOrigin Patch[bool]
	Discussions               Patch[DiscussionSettingsPatch]
	Theme                     Patch[SiteThemePatch]
}

// MarshalJSON encodes only the fields that are set.
func (p ProjectSettingsPatch) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	p.RetainContent.put(body, "retainContent")
	p.BlockUnmoderatedAssets.put(body, "blockUnmoderatedAssets")
	p.StoreSensitiveMetadata.put(body, "storeSensitiveMetadata")
	p.StreamingEnabled.put(body, "streamingEnabled")
	p.StreamingMaxResolution.put(body, "streamingMaxResolution")
	p.AutoTaggingEnabled.put(body, "autoTaggingEnabled")
	p.AIMediaSearchEnabled.put(body, "aiMediaSearchEnabled")
	p.RemoteURLRule.put(body, "remoteUrlRule")
	p.HumanReview.put(body, "humanReview")
	p.TrashRetentionDays.put(body, "trashRetentionDays")
	p.AuthorRules.put(body, "authorRules")
	p.AuthorSignals.put(body, "authorSignals")
	p.Origins.put(body, "origins")
	p.DefaultFolderID.put(body, "defaultFolderId")
	p.HumanCheck.put(body, "humanCheck")
	p.NativeApps.put(body, "nativeApps")
	p.AllowUploadsFromAnyOrigin.put(body, "allowUploadsFromAnyOrigin")
	p.Discussions.put(body, "discussions")
	p.Theme.put(body, "theme")
	return json.Marshal(body)
}

// RemoteURLRulePatch changes some of the remote URL rule. See RemoteURLRule for each field.
type RemoteURLRulePatch struct {
	Mode    Patch[RemoteURLRuleMode]
	Domains Patch[[]string]
}

// MarshalJSON encodes only the fields that are set.
func (p RemoteURLRulePatch) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	p.Mode.put(body, "mode")
	p.Domains.put(body, "domains")
	return json.Marshal(body)
}

// HumanReviewSettingsPatch changes some of the human review settings; Null returns one to its
// default. See HumanReviewSettings for each field.
type HumanReviewSettingsPatch struct {
	AllowedSamplePercent     Patch[float64]
	RestrictedSamplePercent  Patch[float64]
	UncertaintyMarginPercent Patch[float64]
	ReviewMissingEvidence    Patch[bool]
}

// MarshalJSON encodes only the fields that are set.
func (p HumanReviewSettingsPatch) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	p.AllowedSamplePercent.put(body, "allowedSamplePercent")
	p.RestrictedSamplePercent.put(body, "restrictedSamplePercent")
	p.UncertaintyMarginPercent.put(body, "uncertaintyMarginPercent")
	p.ReviewMissingEvidence.put(body, "reviewMissingEvidence")
	return json.Marshal(body)
}

// ProjectsService reads, changes and replaces the project's settings.
type ProjectsService struct{ c *ServerClient }

// RetrieveProjectSettingsOptions holds the per-call Params of ProjectsService.RetrieveSettings.
type RetrieveProjectSettingsOptions struct {
	Params `json:"-"`
}

// RetrieveSettings returns the project's settings, with every default filled in, and the revision
// to send back with a change.
func (s *ProjectsService) RetrieveSettings(ctx context.Context, options RetrieveProjectSettingsOptions) (*ProjectSettingsResource, error) {
	ctx, paramsErr := withCall(ctx, "projects.retrieveSettings", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result ProjectSettingsResource
	if err := s.c.request(ctx, "GET", s.c.project("settings"), nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// RetrieveProjectUsageOptions chooses the period for ProjectsService.RetrieveUsage.
type RetrieveProjectUsageOptions struct {
	// Period is ProjectUsagePeriodMonth (current billing period, default) or
	// ProjectUsagePeriodYear (past year).
	Period ProjectUsagePeriodKind `json:"period,omitempty"`
	Params `json:"-"`
}

// ProjectUsagePeriodKind is the window a ProjectUsage summary covers.
type ProjectUsagePeriodKind string

// Values of ProjectUsagePeriodKind.
const (
	// ProjectUsagePeriodMonth is the current billing period.
	ProjectUsagePeriodMonth ProjectUsagePeriodKind = "month"
	// ProjectUsagePeriodYear is the past year.
	ProjectUsagePeriodYear ProjectUsagePeriodKind = "year"
)

// UsageMeter identifies a metered product dimension in ProjectUsage.
type UsageMeter string

// Values of UsageMeter.
const (
	UsageMeterWebsiteIngestion         UsageMeter = "website_ingestion"
	UsageMeterLinkCheck                UsageMeter = "link_check"
	UsageMeterTextClassificationTokens UsageMeter = "text_classification_tokens"
	UsageMeterImageClassification      UsageMeter = "image_classification"
	UsageMeterAssetSearch              UsageMeter = "asset_search"
	UsageMeterAssetMediaSearchIndexing UsageMeter = "asset_media_search_indexing"
	UsageMeterAssetRead                UsageMeter = "asset_read"
	UsageMeterAssetStorageMBHours      UsageMeter = "asset_storage_mb_hours"
	UsageMeterImageTransformed         UsageMeter = "image_transformed"
	UsageMeterOCRClassification        UsageMeter = "ocr_classification"
	UsageMeterPersonDetection          UsageMeter = "person_detection"
	UsageMeterFaceDetection            UsageMeter = "face_detection"
	UsageMeterStreamEncodingMinutes    UsageMeter = "stream_encoding_minutes"
	UsageMeterCommentThreadLoad        UsageMeter = "comment_thread_load"
)

// ProjectUsageDailyPoint is one UTC day's usage for a meter.
type ProjectUsageDailyPoint struct {
	responseJSON
	Date     string  `json:"date"`
	Quantity float64 `json:"quantity"`
}

// ProjectUsageMeter is one meter's total and daily usage over the requested period.
type ProjectUsageMeter struct {
	responseJSON
	Meter    UsageMeter               `json:"meter"`
	Quantity float64                  `json:"quantity"`
	Daily    []ProjectUsageDailyPoint `json:"daily"`
}

// ProjectUsagePeriod is the window a ProjectUsage summary covers, in Unix milliseconds.
type ProjectUsagePeriod struct {
	responseJSON
	Kind  ProjectUsagePeriodKind `json:"kind"`
	Start float64                `json:"start"`
	End   float64                `json:"end"`
}

// ProjectUsage is a project's usage totals and daily counts over a period.
type ProjectUsage struct {
	responseJSON
	ProjectID string              `json:"projectId"`
	Period    ProjectUsagePeriod  `json:"period"`
	UpdatedAt float64             `json:"updatedAt"`
	Meters    []ProjectUsageMeter `json:"meters"`
	APIResource
}

// RetrieveUsage returns the project's usage totals and daily counts for the current billing
// period ("month") or the past year ("year").
func (s *ProjectsService) RetrieveUsage(ctx context.Context, options RetrieveProjectUsageOptions) (*ProjectUsage, error) {
	ctx, paramsErr := withCall(ctx, "projects.retrieveUsage", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	params, err := query(options)
	if err != nil {
		return nil, err
	}
	var result ProjectUsage
	if err := s.c.request(ctx, "GET", s.c.project("usage"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ReplaceSettings replaces the project's settings: settings left out return to their defaults.
// Unchanged settings keep their revision.
func (s *ProjectsService) ReplaceSettings(ctx context.Context, options ReplaceProjectSettingsOptions) (*ProjectSettingsResource, error) {
	ctx, paramsErr := withCall(ctx, "projects.replaceSettings", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result ProjectSettingsResource
	if err := s.c.request(ctx, "PUT", s.c.project("settings"), nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// UpdateSettings changes some of the project's settings, leaving the rest as they are. The patched
// settings are checked whole. Unchanged settings keep their revision.
func (s *ProjectsService) UpdateSettings(ctx context.Context, options UpdateProjectSettingsOptions) (*ProjectSettingsResource, error) {
	ctx, paramsErr := withCall(ctx, "projects.updateSettings", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result ProjectSettingsResource
	if err := s.c.request(ctx, "PATCH", s.c.project("settings"), nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// MetadataField is a metadata field the portal shows and filters by.
type MetadataField struct {
	responseJSON
	ID          string `json:"id"`
	Title       string `json:"title"`
	Description string `json:"description,omitempty"`
	// Type is "string", "number", "boolean", "date", "url" or "select".
	Type MetadataFieldType `json:"type"`
	// AllowedValues are the values a "select" field takes, in display order. Only "select" fields
	// take it, and need it.
	AllowedValues []string `json:"allowedValues,omitempty"`
	// Icon is "tag", "hash", "user", "folder", "layers", "photo" or "link" (defaults to "tag").
	Icon MetadataFieldIcon `json:"icon"`
	// Color is a hex color such as "#2563eb" (defaults to "#64748b").
	Color string `json:"color"`
	APIResource
}

// MarshalJSON omits unset Description, AllowedValues, Icon and Color so create and ensure apply defaults.
func (f MetadataField) MarshalJSON() ([]byte, error) {
	body := map[string]any{
		"id":    f.ID,
		"title": f.Title,
		"type":  f.Type,
	}
	if f.Description != "" {
		body["description"] = f.Description
	}
	if f.AllowedValues != nil {
		body["allowedValues"] = f.AllowedValues
	}
	if f.Icon != "" {
		body["icon"] = f.Icon
	}
	if f.Color != "" {
		body["color"] = f.Color
	}
	return json.Marshal(body)
}

// MetadataFieldsResource is a project's metadata fields, in display order, and the revision to
// send back with a change. It shares that revision with the project's settings.
type MetadataFieldsResource struct {
	responseJSON
	ProjectID string          `json:"projectId"`
	Revision  int             `json:"revision"`
	Fields    []MetadataField `json:"fields"`
	APIResource
}

// MetadataFieldIDOptions identifies a metadata field.
type MetadataFieldIDOptions struct {
	FieldID string
	Params  `json:"-"`
}

// CreateMetadataFieldOptions creates a metadata field definition. Icon defaults to "tag" and
// Color defaults to "#64748b".
type CreateMetadataFieldOptions struct {
	// Revision is the revision you last read. Settings or metadata fields changed since are
	// refused with CodeProjectSettingsRevisionConflict; 0 changes them whatever their revision.
	Revision    int               `json:"revision,omitempty"`
	ID          string            `json:"id"`
	Title       string            `json:"title"`
	Description string            `json:"description,omitempty"`
	Type        MetadataFieldType `json:"type"`
	// AllowedValues are the values a "select" field takes, in display order. Only "select" fields
	// take it, and need it.
	AllowedValues []string          `json:"allowedValues,omitzero"`
	Icon          MetadataFieldIcon `json:"icon,omitempty"`
	Color         string            `json:"color,omitempty"`
	Params        `json:"-"`
}

// UpdateMetadataFieldOptions updates a metadata field definition. Fields left unset are unchanged;
// Null clears Description. Send Revision to refuse concurrent edits.
type UpdateMetadataFieldOptions struct {
	FieldID     string `json:"fieldId"`
	Revision    int
	Title       *string
	Description Patch[string]
	Type        MetadataFieldType
	// AllowedValues replaces the values a "select" field takes. Assets keep the values they hold.
	AllowedValues []string
	Icon          MetadataFieldIcon
	Color         *string
	Params        `json:"-"`
}

// MarshalJSON encodes only the fields that are set, without FieldID.
func (o UpdateMetadataFieldOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Revision != 0 {
		body["revision"] = o.Revision
	}
	if o.Title != nil {
		body["title"] = *o.Title
	}
	o.Description.put(body, "description")
	if o.Type != "" {
		body["type"] = o.Type
	}
	if o.AllowedValues != nil {
		body["allowedValues"] = o.AllowedValues
	}
	if o.Icon != "" {
		body["icon"] = o.Icon
	}
	if o.Color != nil {
		body["color"] = *o.Color
	}
	return json.Marshal(body)
}

// EnsureMetadataFieldsOptions are the fields to create, or replace by ID.
type EnsureMetadataFieldsOptions struct {
	// Revision is the revision you last read. Settings or metadata fields changed since are
	// refused with CodeProjectSettingsRevisionConflict; 0 changes them whatever their revision.
	Revision int             `json:"revision,omitempty"`
	Fields   []MetadataField `json:"fields"`
	Params   `json:"-"`
}

// DeleteMetadataFieldOptions identifies a metadata field to delete. Revision works as in
// EnsureMetadataFieldsOptions.
type DeleteMetadataFieldOptions struct {
	FieldID  string
	Revision int
	Params   `json:"-"`
}

// MetadataFieldsService manages the project's metadata fields.
type MetadataFieldsService struct{ c *ServerClient }

// ListMetadataFieldsOptions holds the per-call Params of MetadataFieldsService.List.
type ListMetadataFieldsOptions struct {
	Params `json:"-"`
}

// List returns the project's metadata fields in display order.
func (s *MetadataFieldsService) List(ctx context.Context, options ListMetadataFieldsOptions) (*MetadataFieldsResource, error) {
	ctx, paramsErr := withCall(ctx, "metadataFields.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result MetadataFieldsResource
	if err := s.c.request(ctx, "GET", s.c.project("metadata-fields"), nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Retrieve returns one metadata field definition by ID.
func (s *MetadataFieldsService) Retrieve(ctx context.Context, options MetadataFieldIDOptions) (*MetadataField, error) {
	ctx, paramsErr := withCall(ctx, "metadataFields.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	escaped, err := segment(options.FieldID)
	if err != nil {
		return nil, err
	}
	var result MetadataField
	if err := s.c.request(ctx, "GET", s.c.project("metadata-fields/"+escaped), nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Create creates a metadata field definition in the project.
func (s *MetadataFieldsService) Create(ctx context.Context, options CreateMetadataFieldOptions) (*MetadataField, error) {
	ctx, paramsErr := withCall(ctx, "metadataFields.create", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result MetadataField
	if err := s.c.request(ctx, "POST", s.c.project("metadata-fields"), nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Update updates a metadata field definition.
func (s *MetadataFieldsService) Update(ctx context.Context, options UpdateMetadataFieldOptions) (*MetadataField, error) {
	ctx, paramsErr := withCall(ctx, "metadataFields.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	escaped, err := segment(options.FieldID)
	if err != nil {
		return nil, err
	}
	var result MetadataField
	if err := s.c.request(ctx, "PATCH", s.c.project("metadata-fields/"+escaped), nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Ensure creates each field, or replaces it with the definition sent, by ID. Other fields are kept
// and new ones are added at the end. Unchanged fields keep their revision.
func (s *MetadataFieldsService) Ensure(ctx context.Context, options EnsureMetadataFieldsOptions) (*MetadataFieldsResource, error) {
	ctx, paramsErr := withCall(ctx, "metadataFields.ensure", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result MetadataFieldsResource
	if err := s.c.request(ctx, "PUT", s.c.project("metadata-fields"), nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Delete deletes a metadata field definition. Assets keep the metadata values they hold.
func (s *MetadataFieldsService) Delete(ctx context.Context, options DeleteMetadataFieldOptions) error {
	ctx, paramsErr := withCall(ctx, "metadataFields.delete", options.Params)
	if paramsErr != nil {
		return paramsErr
	}
	escaped, err := segment(options.FieldID)
	if err != nil {
		return err
	}
	params := url.Values{}
	if options.Revision != 0 {
		params.Set("revision", strconv.Itoa(options.Revision))
	}
	return s.c.request(ctx, "DELETE", s.c.project("metadata-fields/"+escaped), params, nil, nil)
}

// RemoteURLRuleMode is how a RemoteURLRule uses its domains.
type RemoteURLRuleMode string

const (
	// RemoteURLRuleAllow accepts only the rule's domains.
	RemoteURLRuleAllow RemoteURLRuleMode = "allow"
	// RemoteURLRuleDeny accepts every domain except the rule's.
	RemoteURLRuleDeny RemoteURLRuleMode = "deny"
)

// MetadataFieldType is the kind of value a metadata field holds.
type MetadataFieldType string

const (
	MetadataFieldTypeString  MetadataFieldType = "string"
	MetadataFieldTypeNumber  MetadataFieldType = "number"
	MetadataFieldTypeBoolean MetadataFieldType = "boolean"
	MetadataFieldTypeDate    MetadataFieldType = "date"
	MetadataFieldTypeURL     MetadataFieldType = "url"
	MetadataFieldTypeSelect  MetadataFieldType = "select"
)

// MetadataFieldIcon is the icon the portal shows for a metadata field.
type MetadataFieldIcon string

const (
	MetadataFieldIconTag    MetadataFieldIcon = "tag"
	MetadataFieldIconHash   MetadataFieldIcon = "hash"
	MetadataFieldIconUser   MetadataFieldIcon = "user"
	MetadataFieldIconFolder MetadataFieldIcon = "folder"
	MetadataFieldIconLayers MetadataFieldIcon = "layers"
	MetadataFieldIconPhoto  MetadataFieldIcon = "photo"
	MetadataFieldIconLink   MetadataFieldIcon = "link"
)
