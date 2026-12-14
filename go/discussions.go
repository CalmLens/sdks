package calmlens

import (
	"context"
	"encoding/json"
)

// ---- Platform settings ----------------------------------------------------------------------------------

// DiscussionPremoderation is which posts wait for a moderator before they appear.
type DiscussionPremoderation string

// Pre-moderation settings.
const (
	// DiscussionPremoderationOff publishes posts once moderation allows them.
	DiscussionPremoderationOff DiscussionPremoderation = "off"
	// DiscussionPremoderationNewAuthors holds new authors' posts for a moderator.
	DiscussionPremoderationNewAuthors DiscussionPremoderation = "new-authors"
	// DiscussionPremoderationAll holds every post for a moderator.
	DiscussionPremoderationAll DiscussionPremoderation = "all"
)

// DiscussionSort is the order the widget shows posts in.
type DiscussionSort string

// Discussion sorts.
const (
	DiscussionSortNewest DiscussionSort = "newest"
	DiscussionSortOldest DiscussionSort = "oldest"
	DiscussionSortTop    DiscussionSort = "top"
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

// DiscussionSignIn is how authors sign in to participate in discussions.
type DiscussionSignIn struct {
	responseJSON
	// SSO signs authors in with a token your server signs for its signed-in user
	// (AuthorTokens.Sign).
	SSO bool `json:"sso"`
	// Email signs authors in with a code sent to their email address.
	Email bool `json:"email"`
}

// DiscussionSignInUpdate changes how authors sign in to participate in discussions; fields left
// unset stay as they are.
type DiscussionSignInUpdate struct {
	// SSO signs authors in with a token your server signs for its signed-in user
	// (AuthorTokens.Sign).
	SSO *bool `json:"sso,omitempty"`
	// Email signs authors in with a code sent to their email address.
	Email *bool `json:"email,omitempty"`
}

// SiteThemePalette is a theme's colours for one colour scheme. Each is a hex color such as
// "#5b4cf5", or nil for the scheme's default; the widgets work out text and border colors from
// them.
type SiteThemePalette struct {
	responseJSON
	// Primary colours buttons, links and highlights.
	Primary *string `json:"primary"`
	// Surface is behind each post, the composer, the uploader's files and menus.
	Surface *string `json:"surface"`
}

// SiteThemePaletteUpdate is a whole palette to set: both colours, each a hex color or nil for the
// scheme's default.
type SiteThemePaletteUpdate struct {
	// Primary colours buttons, links and highlights.
	Primary *string `json:"primary"`
	// Surface is behind each post, the composer, the uploader's files and menus.
	Surface *string `json:"surface"`
}

// SiteTheme is how a project's discussions and uploaders look. A nil color, Radius or FontFamily uses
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

// DiscussionSettings is how CalmLens Discussions works on a project.
type DiscussionSettings struct {
	responseJSON
	// Enabled is whether the project's threads accept and show posts.
	Enabled bool             `json:"enabled"`
	SignIn  DiscussionSignIn `json:"signIn"`
	// Premoderation is which posts wait for a moderator before they appear.
	Premoderation DiscussionPremoderation `json:"premoderation"`
	// NewAuthorPosts is how many published posts an author needs before they are no
	// longer new.
	NewAuthorPosts int            `json:"newAuthorPosts"`
	Sort           DiscussionSort `json:"sort"`
	Reactions      bool           `json:"reactions"`
	ReplyEmails    bool           `json:"replyEmails"`
	// AvatarUploads is whether authors can upload their own profile picture.
	AvatarUploads bool `json:"avatarUploads"`
	// Attachments is whether authors can attach pictures and videos to their posts, up to 4
	// each. Turning it on creates the project's attachment uploader.
	Attachments bool `json:"attachments"`
	// CloseAfterDays closes threads this many days after they start, nil to keep them open.
	CloseAfterDays *int `json:"closeAfterDays"`
	// Branding is whether the widget shows a "Comments by CalmLens" link under the thread. Turning
	// it off needs a payment method in the organisation's billing; the link shows while there is none.
	Branding bool `json:"branding"`
}

// DiscussionSettingsUpdate is the discussion settings to change; fields left unset stay as they are
// (or take their default on a new project).
// CloseAfterDays: calmlens.Null[int]() keeps threads open.
type DiscussionSettingsUpdate struct {
	Enabled        *bool                   `json:"enabled"`
	SignIn         *DiscussionSignInUpdate `json:"signIn"`
	Premoderation  DiscussionPremoderation `json:"premoderation"`
	NewAuthorPosts *int                    `json:"newAuthorPosts"`
	Sort           DiscussionSort          `json:"sort"`
	Reactions      *bool                   `json:"reactions"`
	ReplyEmails    *bool                   `json:"replyEmails"`
	AvatarUploads  *bool                   `json:"avatarUploads"`
	Attachments    *bool                   `json:"attachments"`
	CloseAfterDays Patch[int]              `json:"closeAfterDays"`
	Branding       *bool                   `json:"branding"`
}

// MarshalJSON encodes only the settings that are set.
func (o DiscussionSettingsUpdate) MarshalJSON() ([]byte, error) {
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
	if o.NewAuthorPosts != nil {
		body["newAuthorPosts"] = *o.NewAuthorPosts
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

// ProjectHumanCheck is how a project checks visitors are people before they post or start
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
	// uploaders and discussions, unless an uploader names its own folder; nil puts them in the
	// project's root.
	DefaultFolderID *string            `json:"defaultFolderId"`
	Discussions     DiscussionSettings `json:"discussions"`
	// Theme is how the project's discussions and uploaders look.
	Theme SiteTheme `json:"theme"`
	// HumanCheck is how the project checks visitors are people before they post or start
	// an upload through one of its uploaders.
	HumanCheck ProjectHumanCheck `json:"humanCheck"`
	// NativeApps is whether the project's native and React Native apps, which send no Origin, may
	// upload and post.
	NativeApps bool `json:"nativeApps"`
	// AvatarUploaderID is the uploader authors' profile pictures go through; nil until the
	// project has one.
	AvatarUploaderID *string `json:"avatarUploaderId"`
	// AttachmentUploaderID is the uploader post attachments go through, created when
	// Discussions.Attachments is first turned on; nil until then.
	AttachmentUploaderID *string `json:"attachmentUploaderId"`
	CreatedAt            int64   `json:"createdAt"`
	UpdatedAt            *int64  `json:"updatedAt"`
	// Revision increases with every update; send it in UpdatePlatformSettingsOptions.Revision to refuse an
	// update when the project changed since you read it.
	Revision int `json:"revision"`
	APIResource
}

// UpdatePlatformSettingsOptions changes a project. Fields left unset (nil) are unchanged, and Discussions and Theme
// change only the values they set. Send the Revision you last read to refuse the update with
// project/platform-settings-changed if the project changed since.
type UpdatePlatformSettingsOptions struct {
	Origins []string `json:"origins"`
	// DefaultFolderID changes the folder new uploads from the project's visitors go into:
	// Set(folderID), or Null to put them in the project's root.
	DefaultFolderID Patch[string]             `json:"defaultFolderId"`
	Discussions     *DiscussionSettingsUpdate `json:"discussions"`
	Theme           *SiteThemeUpdate          `json:"theme"`
	// HumanCheck changes how the project checks visitors are people; empty leaves it unchanged.
	HumanCheck ProjectHumanCheck `json:"humanCheck"`
	// NativeApps turns the project's native apps on or off; nil leaves it unchanged.
	NativeApps *bool `json:"nativeApps"`
	Revision   *int  `json:"revision"`
	Params     `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set. A non-nil
// empty Origins removes every origin.
func (o UpdatePlatformSettingsOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Origins != nil {
		body["origins"] = o.Origins
	}
	o.DefaultFolderID.put(body, "defaultFolderId")
	if o.Discussions != nil {
		body["discussions"] = o.Discussions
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

// ---- Discussion imports ------------------------------------------------------------------------

// DiscussionImportThread is the page an imported post belongs to: the thread with Key, created
// on first use. URL and Title fill in a thread that has none.
type DiscussionImportThread struct {
	Namespace string        `json:"namespace,omitempty"`
	Key       string        `json:"key"`
	URL       Patch[string] `json:"url"`
	Title     Patch[string] `json:"title"`
}

// MarshalJSON encodes Key and the fields that are set.
func (o DiscussionImportThread) MarshalJSON() ([]byte, error) {
	body := map[string]any{"key": o.Key}
	if o.Namespace != "" {
		body["namespace"] = o.Namespace
	}
	o.URL.put(body, "url")
	o.Title.put(body, "title")
	return json.Marshal(body)
}

// DiscussionImportAuthor is an imported post's author. ID is the author's user ID on your project,
// the user.id your author tokens give: their posts then belong to that author, sharing strikes and
// status with your uploads. Leave it empty for a guest with an email address, whose posts then
// belong to the author who signs in with that address by email code. Email is their email address,
// for reply emails; required without an ID.
type DiscussionImportAuthor struct {
	ID    string        `json:"id,omitempty"`
	Name  string        `json:"name"`
	Email Patch[string] `json:"email"`
}

// MarshalJSON encodes Name, ID when it isn't empty and the fields that are set.
func (o DiscussionImportAuthor) MarshalJSON() ([]byte, error) {
	body := map[string]any{"name": o.Name}
	if o.ID != "" {
		body["id"] = o.ID
	}
	o.Email.put(body, "email")
	return json.Marshal(body)
}

// DiscussionImportAttachment is a picture or video URL to attach to an imported post.
type DiscussionImportAttachment struct {
	URL string `json:"url"`
}

// DiscussionImportLine is one post to import. ID is its ID in the other discussion system;
// ParentID, for a reply, is its parent's, which must be imported first. Status is
// PostStatusPublished (the default when empty), PostStatusRemoved or
// PostStatusDeleted; CreatedAt is in Unix milliseconds. Attachments holds up to 4 pictures
// or videos to fetch from their URLs and moderate with the post as one bundle.
type DiscussionImportLine struct {
	ID          string                       `json:"id"`
	ParentID    Patch[string]                `json:"parentId"`
	Thread      DiscussionImportThread       `json:"thread"`
	Author      DiscussionImportAuthor       `json:"author"`
	Body        string                       `json:"body"`
	Attachments []DiscussionImportAttachment `json:"attachments,omitempty"`
	CreatedAt   int64                        `json:"createdAt"`
	Status      PostStatus                   `json:"status"`
}

// MarshalJSON encodes the line, leaving out ParentID, Attachments and Status when unset.
func (o DiscussionImportLine) MarshalJSON() ([]byte, error) {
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

// ImportDiscussionsOptions imports up to 1,000 posts into a project, parents before their
// replies. Classify moderates the imported posts like new ones. Update corrects posts
// imported before from their lines again, rather than skipping them.
type ImportDiscussionsOptions struct {
	Posts    []DiscussionImportLine `json:"posts"`
	Classify *bool                  `json:"classify,omitempty"`
	Update   *bool                  `json:"update,omitempty"`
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

// DiscussionImportFailure is a post an import couldn't add, by its source ID, with the error
// code why, such as "post/parent-not-found".
type DiscussionImportFailure struct {
	responseJSON
	ID   string `json:"id"`
	Code string `json:"code"`
}

// DiscussionImportResult counts an import's posts: Imported were added, Updated were imported
// before and corrected, Skipped were imported before (unchanged), and Failed couldn't be added.
type DiscussionImportResult struct {
	responseJSON
	Imported int `json:"imported"`
	// Updated is how many posts imported before were corrected (with Update).
	Updated int                       `json:"updated"`
	Skipped int                       `json:"skipped"`
	Failed  []DiscussionImportFailure `json:"failed"`
	APIResource
}

// ---- Discussion threads ------------------------------------------------------------------------

// DiscussionThreadStatus is whether a thread takes new posts.
type DiscussionThreadStatus string

// Thread statuses.
const (
	DiscussionThreadStatusOpen   DiscussionThreadStatus = "open"
	DiscussionThreadStatusClosed DiscussionThreadStatus = "closed"
)

// DiscussionThread is the discussion of one page of a project, found by its Key.
type DiscussionThread struct {
	responseJSON
	ID        string                 `json:"id"`
	ProjectID string                 `json:"projectId"`
	Namespace string                 `json:"namespace"`
	Key       string                 `json:"key"`
	URL       *string                `json:"url"`
	Title     *string                `json:"title"`
	Status    DiscussionThreadStatus `json:"status"`
	// Premoderation overrides the project's pre-moderation; nil uses the project's.
	Premoderation *DiscussionPremoderation `json:"premoderation"`
	// PostCount counts the posts readers can see.
	PostCount int   `json:"postCount"`
	CreatedAt int64 `json:"createdAt"`
	// LastPostAt is when the latest post readers can see was posted, nil without one.
	LastPostAt *int64 `json:"lastPostAt"`
	Revision   int    `json:"revision"`
	APIResource
}

// DiscussionThreadPage is one page of a project's discussion threads.
type DiscussionThreadPage struct {
	responseJSON
	Items      []DiscussionThread `json:"items"`
	HasMore    bool               `json:"hasMore"`
	NextCursor *string            `json:"nextCursor"`
	APIResource
}

// ListThreadsOptions selects a page of a project's threads, newest first. Status and Key
// keep only matching threads; Cursor and PageSize work as in ListPostsOptions.
type ListThreadsOptions struct {
	Namespace string                 `json:"namespace,omitempty"`
	Cursor    string                 `json:"cursor,omitempty"`
	PageSize  int                    `json:"pageSize,omitempty"`
	Status    DiscussionThreadStatus `json:"status,omitempty"`
	Key       string                 `json:"key,omitempty"`
	Params    `json:"-"`
}

// ThreadIDOptions identifies a discussion thread.
type ThreadIDOptions struct {
	ThreadID string
	Params   `json:"-"`
}

// UpdateThreadOptions closes or reopens a thread, or changes its pre-moderation, title or
// URL. Fields left unset are unchanged; calmlens.Null clears Premoderation (to use the project's),
// Title or URL.
type UpdateThreadOptions struct {
	ThreadID      string                         `json:"threadId"`
	Status        *DiscussionThreadStatus        `json:"status"`
	Premoderation Patch[DiscussionPremoderation] `json:"premoderation"`
	Title         Patch[string]                  `json:"title"`
	URL           Patch[string]                  `json:"url"`
	Params        `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set, without ThreadID.
func (o UpdateThreadOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Status != nil {
		body["status"] = *o.Status
	}
	o.Premoderation.put(body, "premoderation")
	o.Title.put(body, "title")
	o.URL.put(body, "url")
	return json.Marshal(body)
}

// ---- Discussion posts --------------------------------------------------------------------------

// PostStatus is a post's status.
type PostStatus string

// Post statuses.
const (
	// PostStatusPublished is shown.
	PostStatusPublished PostStatus = "published"
	// PostStatusLimited is shown with reduced reach, below published posts.
	PostStatusLimited PostStatus = "limited"
	// PostStatusPending is being moderated or waiting for a moderator; only its author sees
	// it.
	PostStatusPending PostStatus = "pending"
	// PostStatusRemoved was taken down by moderation or a moderator.
	PostStatusRemoved PostStatus = "removed"
	// PostStatusDeleted was deleted by its author or an erasure.
	PostStatusDeleted PostStatus = "deleted"
)

// PostRemovedBy is what took a removed post down.
type PostRemovedBy string

// What removes posts.
const (
	PostRemovedByModeration PostRemovedBy = "moderation"
	PostRemovedByModerator  PostRemovedBy = "moderator"
)

// PostSource is how a post arrived.
type PostSource string

// Post sources.
const (
	PostSourcePosted   PostSource = "posted"
	PostSourceImported PostSource = "imported"
)

// PostAttachmentType is what a post attachment can be.
type PostAttachmentType string

// Post attachment types.
const (
	PostAttachmentTypeImage PostAttachmentType = "image"
	PostAttachmentTypeVideo PostAttachmentType = "video"
)

// PostAttachment is a picture or video attached to a post.
type PostAttachment struct {
	responseJSON
	// AssetID is its upload, a sub-asset of the bundle the post was moderated as.
	AssetID string             `json:"assetId"`
	Type    PostAttachmentType `json:"type"`
	// URL is its CDN URL: the picture, or the video as browser-safe MP4, served once the
	// post's decision allows it.
	URL string `json:"url"`
	// PreviewURL is its preview's CDN URL: a smaller picture, or the video's poster frame.
	PreviewURL string `json:"previewUrl"`
}

// PostAuthor is the author who wrote a post: AuthorID is their author ID, and Name is
// empty once they have been erased.
type PostAuthor struct {
	responseJSON
	AuthorID  string  `json:"authorId"`
	Name      string  `json:"name"`
	AvatarURL *string `json:"avatarUrl"`
}

// DiscussionPost is a post on a project's thread, in any status.
type DiscussionPost struct {
	responseJSON
	ID        string `json:"id"`
	ProjectID string `json:"projectId"`
	ThreadID  string `json:"threadId"`
	// ParentID is the post this one replies to, nil for a top-level post.
	ParentID *string `json:"parentId"`
	// Depth is 0 for a top-level post and one more for each reply level.
	Depth  int        `json:"depth"`
	Author PostAuthor `json:"author"`
	Body   string     `json:"body"`
	Status PostStatus `json:"status"`
	// RemovedBy is what took a removed post down, nil otherwise.
	RemovedBy *PostRemovedBy `json:"removedBy"`
	// AssetID is the upload CalmLens moderated the post as, nil for one it didn't.
	AssetID *string `json:"assetId"`
	// Attachments are the post's pictures and videos, moderated with its text as one bundle.
	Attachments []PostAttachment `json:"attachments"`
	Featured    bool             `json:"featured"`
	Likes       int              `json:"likes"`
	// ReplyCount counts the direct replies readers can see.
	ReplyCount int        `json:"replyCount"`
	Source     PostSource `json:"source"`
	CreatedAt  int64      `json:"createdAt"`
	EditedAt   *int64     `json:"editedAt"`
	APIResource
}

// DiscussionPostPage is one page of a project's discussion posts.
type DiscussionPostPage struct {
	responseJSON
	Items      []DiscussionPost `json:"items"`
	HasMore    bool             `json:"hasMore"`
	NextCursor *string          `json:"nextCursor"`
	APIResource
}

// ListPostsOptions selects a page of a project's posts in any status, newest first. ThreadID,
// AuthorID and Status keep only matching posts; Cursor and PageSize work as in ListThreadsOptions.
type ListPostsOptions struct {
	Cursor   string     `json:"cursor,omitempty"`
	PageSize int        `json:"pageSize,omitempty"`
	ThreadID string     `json:"threadId,omitempty"`
	AuthorID string     `json:"authorId,omitempty"`
	Status   PostStatus `json:"status,omitempty"`
	Params   `json:"-"`
}

// PostIDOptions identifies a discussion post.
type PostIDOptions struct {
	PostID string
	Params `json:"-"`
}

// UpdatePostOptions features a post, or changes its Status: PostStatusRemoved takes it
// down, and PostStatusPublished restores one a moderator took down. Fields left unset are
// unchanged.
type UpdatePostOptions struct {
	PostID   string      `json:"postId"`
	Featured *bool       `json:"featured"`
	Status   *PostStatus `json:"status"`
	Params   `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set, without PostID.
func (o UpdatePostOptions) MarshalJSON() ([]byte, error) {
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

// ProjectsService manages platform settings, picker tokens and discussion imports.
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

// ImportDiscussions imports up to 1,000 posts from another discussion system, parents before their
// replies. Posts imported before are skipped, so a failed import can be sent again, or
// corrected with Update.
func (s *ProjectsService) ImportDiscussions(ctx context.Context, options ImportDiscussionsOptions) (*DiscussionImportResult, error) {
	ctx, paramsErr := withCall(ctx, "projects.importDiscussions", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path := s.c.project("discussion-imports")
	body := struct {
		Posts    []DiscussionImportLine `json:"posts"`
		Classify *bool                  `json:"classify,omitempty"`
		Update   *bool                  `json:"update,omitempty"`
	}{options.Posts, options.Classify, options.Update}
	var result DiscussionImportResult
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

func (c *ServerClient) projectDiscussionsList(ctx context.Context, suffix string, options, result any) error {
	path := c.project(suffix)
	params, err := query(options)
	if err != nil {
		return err
	}
	return c.request(ctx, "GET", path, params, nil, result)
}

// ThreadsService manages a project's discussion threads: one per page that hosts discussions,
// found by its key.
type ThreadsService struct{ c *ServerClient }

// List returns one page of a project's threads, newest first. Use ListAll to iterate over every
// page.
func (s *ThreadsService) List(ctx context.Context, options ListThreadsOptions) (*DiscussionThreadPage, error) {
	ctx, paramsErr := withCall(ctx, "threads.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result DiscussionThreadPage
	if err := s.c.projectDiscussionsList(ctx, "threads", options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Retrieve returns a discussion thread.
func (s *ThreadsService) Retrieve(ctx context.Context, options ThreadIDOptions) (*DiscussionThread, error) {
	ctx, paramsErr := withCall(ctx, "threads.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.threadRequest(ctx, "GET", options.ThreadID, nil)
}

// Update closes or reopens a thread, or changes its pre-moderation, title or URL.
func (s *ThreadsService) Update(ctx context.Context, options UpdateThreadOptions) (*DiscussionThread, error) {
	ctx, paramsErr := withCall(ctx, "threads.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.threadRequest(ctx, "PATCH", options.ThreadID, options)
}

func (s *ThreadsService) threadRequest(ctx context.Context, method, id string, body any) (*DiscussionThread, error) {
	path, err := resourcePath("threads", id, "")
	if err != nil {
		return nil, err
	}
	var result DiscussionThread
	if err = s.c.request(ctx, method, path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// PostsService moderates a project's discussion posts, in any status.
type PostsService struct{ c *ServerClient }

// List returns one page of a project's posts, newest first. Use ListAll to iterate over every
// page.
func (s *PostsService) List(ctx context.Context, options ListPostsOptions) (*DiscussionPostPage, error) {
	ctx, paramsErr := withCall(ctx, "posts.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result DiscussionPostPage
	if err := s.c.projectDiscussionsList(ctx, "posts", options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Retrieve returns a discussion post.
func (s *PostsService) Retrieve(ctx context.Context, options PostIDOptions) (*DiscussionPost, error) {
	ctx, paramsErr := withCall(ctx, "posts.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.postRequest(ctx, "GET", options.PostID, nil)
}

// Update features a post, takes it down (PostStatusRemoved) or restores one a moderator
// took down (PostStatusPublished). Taking it down doesn't change its upload's decision or
// give its author a strike.
func (s *PostsService) Update(ctx context.Context, options UpdatePostOptions) (*DiscussionPost, error) {
	ctx, paramsErr := withCall(ctx, "posts.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.postRequest(ctx, "PATCH", options.PostID, options)
}

func (s *PostsService) postRequest(ctx context.Context, method, id string, body any) (*DiscussionPost, error) {
	path, err := resourcePath("posts", id, "")
	if err != nil {
		return nil, err
	}
	var result DiscussionPost
	if err = s.c.request(ctx, method, path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}
