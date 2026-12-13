package calmlens

import (
	"context"
	"encoding/json"
)

// ---- Platform settings ----------------------------------------------------------------------------------

// CommentPremoderation is which comments wait for a moderator before they appear.
type CommentPremoderation string

// Pre-moderation settings.
const (
	// CommentPremoderationOff publishes comments once moderation allows them.
	CommentPremoderationOff CommentPremoderation = "off"
	// CommentPremoderationNewCommenters holds new commenters' comments for a moderator.
	CommentPremoderationNewCommenters CommentPremoderation = "new-commenters"
	// CommentPremoderationAll holds every comment for a moderator.
	CommentPremoderationAll CommentPremoderation = "all"
)

// CommentSort is the order the comments widget shows comments in.
type CommentSort string

// Comment sorts.
const (
	CommentSortNewest CommentSort = "newest"
	CommentSortOldest CommentSort = "oldest"
	CommentSortTop    CommentSort = "top"
)

// SiteColorScheme is which palette readers see: light, dark, or auto to follow the page and the
// visitor's system setting.
type SiteColorScheme string

// Color schemes.
const (
	// SiteColorSchemeAuto follows the page and the visitor's system setting.
	SiteColorSchemeAuto  SiteColorScheme = "auto"
	SiteColorSchemeLight SiteColorScheme = "light"
	SiteColorSchemeDark  SiteColorScheme = "dark"
)

// CommentSignIn is how readers sign in to comment.
type CommentSignIn struct {
	responseJSON
	// SSO signs readers in with a token your server signs for its signed-in user
	// (CommenterTokens.Sign).
	SSO bool `json:"sso"`
	// Email signs readers in with a code sent to their email address.
	Email bool `json:"email"`
}

// SiteThemePalette is a theme's colours for one colour scheme. Each is a hex color such as
// "#5b4cf5", or nil for the scheme's default; the widgets work out text and border colors from
// them.
type SiteThemePalette struct {
	responseJSON
	// Primary colours buttons, links and highlights.
	Primary *string `json:"primary"`
	// Surface is behind each comment, the comment box, the uploader's files and menus.
	Surface *string `json:"surface"`
}

// SiteThemePaletteUpdate is a whole palette to set: both colours, each a hex color or nil for the
// scheme's default.
type SiteThemePaletteUpdate struct {
	// Primary colours buttons, links and highlights.
	Primary *string `json:"primary"`
	// Surface is behind each comment, the comment box, the uploader's files and menus.
	Surface *string `json:"surface"`
}

// SiteTheme is how a project's comments and uploaders look. A nil color, Radius or FontFamily uses
// the default or the page's font. The widgets draw no background of their own.
type SiteTheme struct {
	responseJSON
	ColorScheme SiteColorScheme `json:"colorScheme"`
	// Light is the colours in light mode.
	Light SiteThemePalette `json:"light"`
	// Dark is the colours in dark mode.
	Dark SiteThemePalette `json:"dark"`
	// Radius is the corner radius in pixels, 0 to 24.
	Radius *int `json:"radius"`
	// FontFamily is a Google Fonts family name, such as "Lora", which visitors' browsers load
	// from Google Fonts. Nil uses the page's font and loads nothing.
	FontFamily *string `json:"fontFamily"`
}

// SiteThemeUpdate is the theme values to change; fields left unset stay as they are (or take
// their default on a new project). A palette given replaces that whole palette, and
// calmlens.Null clears Radius or FontFamily.
type SiteThemeUpdate struct {
	ColorScheme SiteColorScheme `json:"colorScheme"`
	// Light replaces the colours in light mode.
	Light *SiteThemePaletteUpdate `json:"light"`
	// Dark replaces the colours in dark mode.
	Dark       *SiteThemePaletteUpdate `json:"dark"`
	Radius     Patch[int]              `json:"radius"`
	FontFamily Patch[string]           `json:"fontFamily"`
}

// MarshalJSON encodes only the values that are set.
func (o SiteThemeUpdate) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.ColorScheme != "" {
		body["colorScheme"] = o.ColorScheme
	}
	if o.Light != nil {
		body["light"] = o.Light
	}
	if o.Dark != nil {
		body["dark"] = o.Dark
	}
	o.Radius.put(body, "radius")
	o.FontFamily.put(body, "fontFamily")
	return json.Marshal(body)
}

// CommentSettings is how CalmLens Comments works on a project.
type CommentSettings struct {
	responseJSON
	// Enabled is whether the project's threads accept and show comments.
	Enabled bool          `json:"enabled"`
	SignIn  CommentSignIn `json:"signIn"`
	// Premoderation is which comments wait for a moderator before they appear.
	Premoderation CommentPremoderation `json:"premoderation"`
	// NewCommenterComments is how many published comments a commenter needs before they are no
	// longer new.
	NewCommenterComments int         `json:"newCommenterComments"`
	Sort                 CommentSort `json:"sort"`
	Reactions            bool        `json:"reactions"`
	ReplyEmails          bool        `json:"replyEmails"`
	// AvatarUploads is whether commenters can upload their own profile picture.
	AvatarUploads bool `json:"avatarUploads"`
	// Attachments is whether readers can attach pictures and videos to their comments, up to 4
	// each. Turning it on creates the project's attachment uploader.
	Attachments bool `json:"attachments"`
	// CloseAfterDays closes threads this many days after they start, nil to keep them open.
	CloseAfterDays *int `json:"closeAfterDays"`
	// Branding is whether the widget shows a "Comments by CalmLens" link under the thread. Turning
	// it off needs a payment method in the organisation's billing; the link shows while there is none.
	Branding bool `json:"branding"`
}

// CommentSettingsUpdate is the comments settings to change; fields left unset stay as they are
// (or take their default on a new project). SignIn replaces the whole object.
// CloseAfterDays: calmlens.Null[int]() keeps threads open.
type CommentSettingsUpdate struct {
	Enabled              *bool                `json:"enabled"`
	SignIn               *CommentSignIn       `json:"signIn"`
	Premoderation        CommentPremoderation `json:"premoderation"`
	NewCommenterComments *int                 `json:"newCommenterComments"`
	Sort                 CommentSort          `json:"sort"`
	Reactions            *bool                `json:"reactions"`
	ReplyEmails          *bool                `json:"replyEmails"`
	AvatarUploads        *bool                `json:"avatarUploads"`
	Attachments          *bool                `json:"attachments"`
	CloseAfterDays       Patch[int]           `json:"closeAfterDays"`
	Branding             *bool                `json:"branding"`
}

// MarshalJSON encodes only the settings that are set.
func (o CommentSettingsUpdate) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Enabled != nil {
		body["enabled"] = *o.Enabled
	}
	if o.SignIn != nil {
		body["signIn"] = o.SignIn
	}
	if o.Premoderation != "" {
		body["premoderation"] = o.Premoderation
	}
	if o.NewCommenterComments != nil {
		body["newCommenterComments"] = *o.NewCommenterComments
	}
	if o.Sort != "" {
		body["sort"] = o.Sort
	}
	if o.Reactions != nil {
		body["reactions"] = *o.Reactions
	}
	if o.ReplyEmails != nil {
		body["replyEmails"] = *o.ReplyEmails
	}
	if o.AvatarUploads != nil {
		body["avatarUploads"] = *o.AvatarUploads
	}
	if o.Attachments != nil {
		body["attachments"] = *o.Attachments
	}
	o.CloseAfterDays.put(body, "closeAfterDays")
	if o.Branding != nil {
		body["branding"] = *o.Branding
	}
	return json.Marshal(body)
}

// ProjectHumanCheck is how a project checks visitors are people before they post a comment or start
// an upload through one of its uploaders. Server uploads with an API key are never checked.
type ProjectHumanCheck string

// Human check modes.
const (
	// ProjectHumanCheckOff never checks visitors.
	ProjectHumanCheckOff ProjectHumanCheck = "off"
	// ProjectHumanCheckInvisible runs in the background and asks for a click only when needed.
	ProjectHumanCheckInvisible ProjectHumanCheck = "invisible"
	// ProjectHumanCheckAlways always asks visitors to confirm they are people.
	ProjectHumanCheckAlways ProjectHumanCheck = "always"
)

// ProjectPlatformSettings configures web and native clients.
type ProjectPlatformSettings struct {
	responseJSON
	ProjectID string `json:"projectId"`
	// Origins are the scheme, host and port its pages load from, such as
	// "https://dailybugle.example".
	Origins []string `json:"origins"`
	// DefaultFolderID is the folder new uploads from the project's visitors go into, through its
	// uploaders and comments, unless an uploader names its own folder; nil puts them in the
	// project's root.
	DefaultFolderID *string         `json:"defaultFolderId"`
	Comments        CommentSettings `json:"comments"`
	// Theme is how the project's comments and uploaders look.
	Theme SiteTheme `json:"theme"`
	// HumanCheck is how the project checks visitors are people before they post a comment or start
	// an upload through one of its uploaders.
	HumanCheck ProjectHumanCheck `json:"humanCheck"`
	// NativeApps is whether the project's native and React Native apps, which send no Origin, may
	// upload and comment.
	NativeApps bool `json:"nativeApps"`
	// AvatarUploaderID is the uploader commenters' profile pictures go through; nil until the
	// project has one.
	AvatarUploaderID *string `json:"avatarUploaderId"`
	// AttachmentUploaderID is the uploader readers' comment attachments go through, created when
	// Comments.Attachments is first turned on; nil until then.
	AttachmentUploaderID *string `json:"attachmentUploaderId"`
	CreatedAt            int64   `json:"createdAt"`
	UpdatedAt            *int64  `json:"updatedAt"`
	// Revision increases with every update; send it in UpdatePlatformSettingsOptions.Revision to refuse an
	// update when the project changed since you read it.
	Revision int `json:"revision"`
	APIResource
}

// UpdatePlatformSettingsOptions changes a project. Fields left unset (nil) are unchanged, and Comments and Theme
// change only the values they set. Send the Revision you last read to refuse the update with
// project/platform-settings-changed if the project changed since.
type UpdatePlatformSettingsOptions struct {
	Origins []string `json:"origins"`
	// DefaultFolderID changes the folder new uploads from the project's visitors go into:
	// Set(folderID), or Null to put them in the project's root.
	DefaultFolderID Patch[string]          `json:"defaultFolderId"`
	Comments        *CommentSettingsUpdate `json:"comments"`
	Theme           *SiteThemeUpdate       `json:"theme"`
	// HumanCheck changes how the project checks visitors are people; empty leaves it unchanged.
	HumanCheck ProjectHumanCheck `json:"humanCheck"`
	// NativeApps turns the project's native apps on or off; nil leaves it unchanged.
	NativeApps *bool `json:"nativeApps"`
	Revision   *int  `json:"revision"`
	Params     `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set, . A non-nil
// empty Origins removes every origin.
func (o UpdatePlatformSettingsOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Origins != nil {
		body["origins"] = o.Origins
	}
	o.DefaultFolderID.put(body, "defaultFolderId")
	if o.Comments != nil {
		body["comments"] = o.Comments
	}
	if o.Theme != nil {
		body["theme"] = o.Theme
	}
	if o.HumanCheck != "" {
		body["humanCheck"] = o.HumanCheck
	}
	if o.NativeApps != nil {
		body["nativeApps"] = *o.NativeApps
	}
	if o.Revision != nil {
		body["revision"] = *o.Revision
	}
	return json.Marshal(body)
}

// ---- Comment imports ------------------------------------------------------------------------

// CommentImportThread is the page an imported comment belongs to: the thread with Key, created
// on first use. URL and Title fill in a thread that has none.
type CommentImportThread struct {
	Namespace string        `json:"namespace,omitempty"`
	Key       string        `json:"key"`
	URL       Patch[string] `json:"url"`
	Title     Patch[string] `json:"title"`
}

// MarshalJSON encodes Key and the fields that are set.
func (o CommentImportThread) MarshalJSON() ([]byte, error) {
	body := map[string]any{"key": o.Key}
	if o.Namespace != "" {
		body["namespace"] = o.Namespace
	}
	o.URL.put(body, "url")
	o.Title.put(body, "title")
	return json.Marshal(body)
}

// CommentImportAuthor is an imported comment's author. ID is the author's user ID on your project,
// the user.id your commenter tokens give: their comments then belong to the reader who signs in
// with that account. Leave it empty for a guest with an email address, whose comments then belong
// to the reader who signs in with that address by email code. Email is their email address, for
// reply emails; required without an ID.
type CommentImportAuthor struct {
	ID    string        `json:"id,omitempty"`
	Name  string        `json:"name"`
	Email Patch[string] `json:"email"`
}

// MarshalJSON encodes Name, ID when it isn't empty and the fields that are set.
func (o CommentImportAuthor) MarshalJSON() ([]byte, error) {
	body := map[string]any{"name": o.Name}
	if o.ID != "" {
		body["id"] = o.ID
	}
	o.Email.put(body, "email")
	return json.Marshal(body)
}

// CommentImportAttachment is a picture or video URL to attach to an imported comment.
type CommentImportAttachment struct {
	URL string `json:"url"`
}

// CommentImportLine is one comment to import. ID is its ID in the other comment system;
// ParentID, for a reply, is its parent's, which must be imported first. Status is
// CommentStatusPublished (the default when empty), CommentStatusRemoved or
// CommentStatusDeleted; CreatedAt is in Unix milliseconds. Attachments holds up to 4 pictures
// or videos to fetch from their URLs and moderate with the comment as one bundle.
type CommentImportLine struct {
	ID          string                    `json:"id"`
	ParentID    Patch[string]             `json:"parentId"`
	Thread      CommentImportThread       `json:"thread"`
	Author      CommentImportAuthor       `json:"author"`
	Body        string                    `json:"body"`
	Attachments []CommentImportAttachment `json:"attachments,omitempty"`
	CreatedAt   int64                     `json:"createdAt"`
	Status      CommentStatus             `json:"status"`
}

// MarshalJSON encodes the line, leaving out ParentID, Attachments and Status when unset.
func (o CommentImportLine) MarshalJSON() ([]byte, error) {
	body := map[string]any{"id": o.ID, "thread": o.Thread, "author": o.Author, "body": o.Body, "createdAt": o.CreatedAt}
	o.ParentID.put(body, "parentId")
	if o.Attachments != nil {
		body["attachments"] = o.Attachments
	}
	if o.Status != "" {
		body["status"] = o.Status
	}
	return json.Marshal(body)
}

// ImportCommentsOptions imports up to 1,000 comments into a project, parents before their
// replies. Classify moderates the imported comments like new ones. Update corrects comments
// imported before from their lines again, rather than skipping them.
type ImportCommentsOptions struct {
	Comments []CommentImportLine `json:"comments"`
	Classify *bool               `json:"classify,omitempty"`
	Update   *bool               `json:"update,omitempty"`
	Params   `json:"-"`
}

// CreatePickerTokenOptions configures a picker token. ExpiresInSeconds is its lifetime (10
// minutes when nil); FolderID limits the picker to that folder and its subfolders; Accept limits
// it to file types, as MIME types or patterns such as "image/*,video/mp4", comma-separated.
type CreatePickerTokenOptions struct {
	ExpiresInSeconds *int    `json:"expiresInSeconds,omitempty"`
	FolderID         *string `json:"folderId,omitempty"`
	Accept           *string `json:"accept,omitempty"`
	Params           `json:"-"`
}

// PickerToken is a short-lived, read-only token the media picker sends to list one project's
// assets, with when it expires in Unix milliseconds.
type PickerToken struct {
	responseJSON
	Token     string `json:"token"`
	ExpiresAt int64  `json:"expiresAt"`
	APIResource
}

// CommentImportFailure is a comment an import couldn't add, by its source ID, with the error
// code why, such as "comment/parent-not-found".
type CommentImportFailure struct {
	responseJSON
	ID   string `json:"id"`
	Code string `json:"code"`
}

// CommentImportResult counts an import's comments: Imported were added, Updated were imported
// before and corrected, Skipped were imported before (unchanged), and Failed couldn't be added.
type CommentImportResult struct {
	responseJSON
	Imported int `json:"imported"`
	// Updated is how many comments imported before were corrected (with Update).
	Updated int                    `json:"updated"`
	Skipped int                    `json:"skipped"`
	Failed  []CommentImportFailure `json:"failed"`
	APIResource
}

// ---- Comment threads ------------------------------------------------------------------------

// CommentThreadStatus is whether a thread takes new comments.
type CommentThreadStatus string

// Thread statuses.
const (
	CommentThreadStatusOpen   CommentThreadStatus = "open"
	CommentThreadStatusClosed CommentThreadStatus = "closed"
)

// CommentThread is the comments of one page of a project, found by its Key.
type CommentThread struct {
	responseJSON
	ID        string              `json:"id"`
	ProjectID string              `json:"projectId"`
	Namespace string              `json:"namespace"`
	Key       string              `json:"key"`
	URL       *string             `json:"url"`
	Title     *string             `json:"title"`
	Status    CommentThreadStatus `json:"status"`
	// Premoderation overrides the project's pre-moderation; nil uses the project's.
	Premoderation *CommentPremoderation `json:"premoderation"`
	// CommentCount counts the comments readers can see.
	CommentCount int   `json:"commentCount"`
	CreatedAt    int64 `json:"createdAt"`
	// LastCommentAt is when the latest comment readers can see was posted, nil without one.
	LastCommentAt *int64 `json:"lastCommentAt"`
	Revision      int    `json:"revision"`
	APIResource
}

// CommentThreadPage is one page of a project's comment threads.
type CommentThreadPage struct {
	responseJSON
	Items      []CommentThread `json:"items"`
	HasMore    bool            `json:"hasMore"`
	NextCursor *string         `json:"nextCursor"`
	APIResource
}

// ListCommentThreadsOptions selects a page of a project's threads, newest first. Status and Key
// keep only matching threads; Cursor and PageSize work as in ListCommentsOptions.
type ListCommentThreadsOptions struct {
	Namespace string              `json:"namespace,omitempty"`
	Cursor    string              `json:"cursor,omitempty"`
	PageSize  int                 `json:"pageSize,omitempty"`
	Status    CommentThreadStatus `json:"status,omitempty"`
	Key       string              `json:"key,omitempty"`
	Params    `json:"-"`
}

// CommentThreadIDOptions identifies a comment thread.
type CommentThreadIDOptions struct {
	ThreadID string
	Params   `json:"-"`
}

// UpdateCommentThreadOptions closes or reopens a thread, or changes its pre-moderation, title or
// URL. Fields left unset are unchanged; calmlens.Null clears Premoderation (to use the project's),
// Title or URL.
type UpdateCommentThreadOptions struct {
	ThreadID      string                      `json:"threadId"`
	Status        *CommentThreadStatus        `json:"status"`
	Premoderation Patch[CommentPremoderation] `json:"premoderation"`
	Title         Patch[string]               `json:"title"`
	URL           Patch[string]               `json:"url"`
	Params        `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set, without ThreadID.
func (o UpdateCommentThreadOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Status != nil {
		body["status"] = *o.Status
	}
	o.Premoderation.put(body, "premoderation")
	o.Title.put(body, "title")
	o.URL.put(body, "url")
	return json.Marshal(body)
}

// ---- Comments -------------------------------------------------------------------------------

// CommentStatus is a comment's status.
type CommentStatus string

// Comment statuses.
const (
	// CommentStatusPublished is shown.
	CommentStatusPublished CommentStatus = "published"
	// CommentStatusLimited is shown with reduced reach, below published comments.
	CommentStatusLimited CommentStatus = "limited"
	// CommentStatusPending is being moderated or waiting for a moderator; only its author sees
	// it.
	CommentStatusPending CommentStatus = "pending"
	// CommentStatusRemoved was taken down by moderation or a moderator.
	CommentStatusRemoved CommentStatus = "removed"
	// CommentStatusDeleted was deleted by its author or an erasure.
	CommentStatusDeleted CommentStatus = "deleted"
)

// CommentRemovedBy is what took a removed comment down.
type CommentRemovedBy string

// What removes comments.
const (
	CommentRemovedByModeration CommentRemovedBy = "moderation"
	CommentRemovedByModerator  CommentRemovedBy = "moderator"
)

// CommentSource is how a comment arrived.
type CommentSource string

// Comment sources.
const (
	CommentSourcePosted   CommentSource = "posted"
	CommentSourceImported CommentSource = "imported"
)

// CommentAttachmentType is what a comment attachment can be.
type CommentAttachmentType string

// Comment attachment types.
const (
	CommentAttachmentTypeImage CommentAttachmentType = "image"
	CommentAttachmentTypeVideo CommentAttachmentType = "video"
)

// CommentAttachment is a picture or video attached to a comment.
type CommentAttachment struct {
	responseJSON
	// AssetID is its upload, a sub-asset of the bundle the comment was moderated as.
	AssetID string                `json:"assetId"`
	Type    CommentAttachmentType `json:"type"`
	// URL is its CDN URL: the picture, or the video as browser-safe MP4, served once the
	// comment's decision allows it.
	URL string `json:"url"`
	// PreviewURL is its preview's CDN URL: a smaller picture, or the video's poster frame.
	PreviewURL string `json:"previewUrl"`
}

// CommentAuthor is the reader who wrote a comment: ID is their author ID, and Name is
// empty once they have been erased.
type CommentAuthor struct {
	responseJSON
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	AvatarURL *string `json:"avatarUrl"`
}

// Comment is a comment on a project's thread, in any status.
type Comment struct {
	responseJSON
	ID        string `json:"id"`
	ProjectID string `json:"projectId"`
	ThreadID  string `json:"threadId"`
	// ParentID is the comment this one replies to, nil for a top-level comment.
	ParentID *string `json:"parentId"`
	// Depth is 0 for a top-level comment and one more for each reply level.
	Depth  int           `json:"depth"`
	Author CommentAuthor `json:"author"`
	Body   string        `json:"body"`
	Status CommentStatus `json:"status"`
	// RemovedBy is what took a removed comment down, nil otherwise.
	RemovedBy *CommentRemovedBy `json:"removedBy"`
	// AssetID is the upload CalmLens moderated the comment as, nil for one it didn't.
	AssetID *string `json:"assetId"`
	// Attachments are the comment's pictures and videos, moderated with its text as one bundle.
	Attachments []CommentAttachment `json:"attachments"`
	Featured    bool                `json:"featured"`
	Likes       int                 `json:"likes"`
	// ReplyCount counts the direct replies readers can see.
	ReplyCount int           `json:"replyCount"`
	Source     CommentSource `json:"source"`
	CreatedAt  int64         `json:"createdAt"`
	EditedAt   *int64        `json:"editedAt"`
	APIResource
}

// CommentPage is one page of a project's comments.
type CommentPage struct {
	responseJSON
	Items      []Comment `json:"items"`
	HasMore    bool      `json:"hasMore"`
	NextCursor *string   `json:"nextCursor"`
	APIResource
}

// ListCommentsOptions selects a page of a project's comments in any status, newest first. ThreadID,
// AuthorID (a reader's author ID) and Status keep only matching comments; Cursor and PageSize work as in
// ListCommentsOptions.
type ListCommentsOptions struct {
	Cursor   string        `json:"cursor,omitempty"`
	PageSize int           `json:"pageSize,omitempty"`
	ThreadID string        `json:"threadId,omitempty"`
	AuthorID string        `json:"authorId,omitempty"`
	Status   CommentStatus `json:"status,omitempty"`
	Params   `json:"-"`
}

// CommentIDOptions identifies a comment.
type CommentIDOptions struct {
	CommentID string
	Params    `json:"-"`
}

// UpdateCommentOptions features a comment, or changes its Status: CommentStatusRemoved takes it
// down, and CommentStatusPublished restores one a moderator took down. Fields left unset are
// unchanged.
type UpdateCommentOptions struct {
	CommentID string         `json:"commentId"`
	Featured  *bool          `json:"featured"`
	Status    *CommentStatus `json:"status"`
	Params    `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set, without CommentID.
func (o UpdateCommentOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Featured != nil {
		body["featured"] = *o.Featured
	}
	if o.Status != nil {
		body["status"] = *o.Status
	}
	return json.Marshal(body)
}

// ---- Services -------------------------------------------------------------------------------

// ProjectsService manages platform settings, picker tokens and comment imports.
type ProjectsService struct{ c *ServerClient }

type GetPlatformSettingsOptions struct {
	Params `json:"-"`
}

func (s *ProjectsService) GetPlatformSettings(ctx context.Context, options GetPlatformSettingsOptions) (*ProjectPlatformSettings, error) {
	return s.settingsRequest(ctx, "projects.getPlatformSettings", "GET", options.Params, nil)
}
func (s *ProjectsService) UpdatePlatformSettings(ctx context.Context, options UpdatePlatformSettingsOptions) (*ProjectPlatformSettings, error) {
	return s.settingsRequest(ctx, "projects.updatePlatformSettings", "PATCH", options.Params, options)
}
func (s *ProjectsService) settingsRequest(ctx context.Context, op, method string, params Params, body any) (*ProjectPlatformSettings, error) {
	ctx, err := withCall(ctx, op, params)
	if err != nil {
		return nil, err
	}
	var result ProjectPlatformSettings
	if err = s.c.request(ctx, method, s.c.project("platform-settings"), nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ImportComments imports up to 1,000 comments from another comment system, parents before their
// replies. Comments imported before are skipped, so a failed import can be sent again, or
// corrected with Update.
func (s *ProjectsService) ImportComments(ctx context.Context, options ImportCommentsOptions) (*CommentImportResult, error) {
	ctx, paramsErr := withCall(ctx, "projects.importComments", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path := s.c.project("comment-imports")
	body := struct {
		Comments []CommentImportLine `json:"comments"`
		Classify *bool               `json:"classify,omitempty"`
		Update   *bool               `json:"update,omitempty"`
	}{options.Comments, options.Classify, options.Update}
	var result CommentImportResult
	if err := s.c.request(ctx, "POST", path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// CreatePickerToken creates a short-lived, read-only token that lets the media picker on one of
// the project's pages list the project's allowed assets and folders, without an API key in the browser.
// The token acts for the API key that created it: the key needs assets:read (in the folder, when
// you limit the token to one), and the picker stops listing once the key is revoked or loses it.
// Create one per editor session on your server.
func (s *ProjectsService) CreatePickerToken(ctx context.Context, options CreatePickerTokenOptions) (*PickerToken, error) {
	ctx, paramsErr := withCall(ctx, "projects.createPickerToken", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path := s.c.project("picker-tokens")
	body := struct {
		ExpiresInSeconds *int    `json:"expiresInSeconds,omitempty"`
		FolderID         *string `json:"folderId,omitempty"`
		Accept           *string `json:"accept,omitempty"`
	}{options.ExpiresInSeconds, options.FolderID, options.Accept}
	var result PickerToken
	if err := s.c.request(ctx, "POST", path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

func (c *ServerClient) projectCommentsList(ctx context.Context, suffix string, options, result any) error {
	path := c.project(suffix)
	params, err := query(options)
	if err != nil {
		return err
	}
	return c.request(ctx, "GET", path, params, nil, result)
}

// CommentThreadsService manages a project's comment threads: one per page that shows comments,
// found by its key.
type CommentThreadsService struct{ c *ServerClient }

// List returns one page of a project's threads, newest first. Use ListAll to iterate over every
// page.
func (s *CommentThreadsService) List(ctx context.Context, options ListCommentThreadsOptions) (*CommentThreadPage, error) {
	ctx, paramsErr := withCall(ctx, "commentThreads.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result CommentThreadPage
	if err := s.c.projectCommentsList(ctx, "comment-threads", options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Retrieve returns a comment thread.
func (s *CommentThreadsService) Retrieve(ctx context.Context, options CommentThreadIDOptions) (*CommentThread, error) {
	ctx, paramsErr := withCall(ctx, "commentThreads.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.threadRequest(ctx, "GET", options.ThreadID, nil)
}

// Update closes or reopens a thread, or changes its pre-moderation, title or URL.
func (s *CommentThreadsService) Update(ctx context.Context, options UpdateCommentThreadOptions) (*CommentThread, error) {
	ctx, paramsErr := withCall(ctx, "commentThreads.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.threadRequest(ctx, "PATCH", options.ThreadID, options)
}

func (s *CommentThreadsService) threadRequest(ctx context.Context, method, id string, body any) (*CommentThread, error) {
	path, err := resourcePath("comment-threads", id, "")
	if err != nil {
		return nil, err
	}
	var result CommentThread
	if err = s.c.request(ctx, method, path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// CommentsService moderates a project's comments, in any status.
type CommentsService struct{ c *ServerClient }

// List returns one page of a project's comments, newest first. Use ListAll to iterate over every
// page.
func (s *CommentsService) List(ctx context.Context, options ListCommentsOptions) (*CommentPage, error) {
	ctx, paramsErr := withCall(ctx, "comments.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result CommentPage
	if err := s.c.projectCommentsList(ctx, "comments", options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Retrieve returns a comment.
func (s *CommentsService) Retrieve(ctx context.Context, options CommentIDOptions) (*Comment, error) {
	ctx, paramsErr := withCall(ctx, "comments.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.commentRequest(ctx, "GET", options.CommentID, nil)
}

// Update features a comment, takes it down (CommentStatusRemoved) or restores one a moderator
// took down (CommentStatusPublished). Taking it down doesn't change its upload's decision or
// give its author a strike.
func (s *CommentsService) Update(ctx context.Context, options UpdateCommentOptions) (*Comment, error) {
	ctx, paramsErr := withCall(ctx, "comments.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.commentRequest(ctx, "PATCH", options.CommentID, options)
}

func (s *CommentsService) commentRequest(ctx context.Context, method, id string, body any) (*Comment, error) {
	path, err := resourcePath("comments", id, "")
	if err != nil {
		return nil, err
	}
	var result Comment
	if err = s.c.request(ctx, method, path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}
