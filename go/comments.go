package calmlens

import (
	"context"
	"encoding/json"
)

// ---- Sites ----------------------------------------------------------------------------------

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

// SiteColorScheme is the light or dark look of a site's comments and uploaders.
type SiteColorScheme string

// Color schemes.
const (
	// SiteColorSchemeAuto follows the visitor's system setting.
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

// SiteTheme is how a site's comments and uploaders look. A nil color, Radius or FontFamily uses
// the default or the page's font.
type SiteTheme struct {
	responseJSON
	ColorScheme SiteColorScheme `json:"colorScheme"`
	// Primary, Background and Surface are hex colors such as "#2563eb". The widgets work out
	// text and border colors from them.
	Primary    *string `json:"primary"`
	Background *string `json:"background"`
	Surface    *string `json:"surface"`
	// Radius is the corner radius in pixels, 0 to 24.
	Radius *int `json:"radius"`
	// FontFamily is a Google Fonts family name, such as "Lora", which visitors' browsers load
	// from Google Fonts. Nil uses the page's font and loads nothing.
	FontFamily *string `json:"fontFamily"`
}

// SiteThemeUpdate is the theme values to change; fields left unset stay as they are (or take
// their default on a new site). calmlens.Null clears a color, Radius or FontFamily.
type SiteThemeUpdate struct {
	ColorScheme SiteColorScheme `json:"colorScheme"`
	Primary     Patch[string]   `json:"primary"`
	Background  Patch[string]   `json:"background"`
	Surface     Patch[string]   `json:"surface"`
	Radius      Patch[int]      `json:"radius"`
	FontFamily  Patch[string]   `json:"fontFamily"`
}

// MarshalJSON encodes only the values that are set.
func (o SiteThemeUpdate) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.ColorScheme != "" {
		body["colorScheme"] = o.ColorScheme
	}
	o.Primary.put(body, "primary")
	o.Background.put(body, "background")
	o.Surface.put(body, "surface")
	o.Radius.put(body, "radius")
	o.FontFamily.put(body, "fontFamily")
	return json.Marshal(body)
}

// CommentSettings is how CalmLens Comments works on a site.
type CommentSettings struct {
	responseJSON
	// Enabled is whether the site's threads accept and show comments.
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
	// CloseAfterDays closes threads this many days after they start, nil to keep them open.
	CloseAfterDays *int `json:"closeAfterDays"`
}

// CommentSettingsUpdate is the comments settings to change; fields left unset stay as they are
// (or take their default on a new site). SignIn replaces the whole object.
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
	CloseAfterDays       Patch[int]           `json:"closeAfterDays"`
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
	o.CloseAfterDays.put(body, "closeAfterDays")
	return json.Marshal(body)
}

// SiteHumanCheck is how a site checks visitors are people before they post a comment or start
// an upload through one of its uploaders. Server uploads with an API key are never checked.
type SiteHumanCheck string

// Human check modes.
const (
	// SiteHumanCheckOff never checks visitors.
	SiteHumanCheckOff SiteHumanCheck = "off"
	// SiteHumanCheckInvisible runs in the background and asks for a click only when needed.
	SiteHumanCheckInvisible SiteHumanCheck = "invisible"
	// SiteHumanCheckAlways always asks visitors to confirm they are people.
	SiteHumanCheckAlways SiteHumanCheck = "always"
)

// Site is a website or app the project serves to its visitors.
type Site struct {
	responseJSON
	ID        string `json:"id"`
	ProjectID string `json:"projectId"`
	Name      string `json:"name"`
	// Origins are the scheme, host and port its pages load from, such as
	// "https://dailybugle.example".
	Origins []string `json:"origins"`
	// DefaultFolderID is the folder new uploads from the site's visitors go into, through its
	// uploaders and comments, unless an uploader names its own folder; nil puts them in the
	// project's root.
	DefaultFolderID *string         `json:"defaultFolderId"`
	Comments        CommentSettings `json:"comments"`
	// Theme is how the site's comments and uploaders look.
	Theme SiteTheme `json:"theme"`
	// HumanCheck is how the site checks visitors are people before they post a comment or start
	// an upload through one of its uploaders.
	HumanCheck SiteHumanCheck `json:"humanCheck"`
	// AvatarUploaderID is the uploader commenters' profile pictures go through; nil until the
	// site has one.
	AvatarUploaderID *string `json:"avatarUploaderId"`
	CreatedAt        int64   `json:"createdAt"`
	UpdatedAt        *int64  `json:"updatedAt"`
	// Revision increases with every update; send it in UpdateSiteOptions.Revision to refuse an
	// update when the site changed since you read it.
	Revision int `json:"revision"`
	APIResource
}

// SitePage is one page of a project's sites.
type SitePage struct {
	responseJSON
	Items      []Site  `json:"items"`
	HasMore    bool    `json:"hasMore"`
	NextCursor *string `json:"nextCursor"`
	APIResource
}

// ListSitesOptions selects a page of a project's sites, newest first. Cursor is the previous
// page's NextCursor; PageSize is 1 to 100 (0 for the API's default of 50).
type ListSitesOptions struct {
	Cursor   string `json:"cursor,omitempty"`
	PageSize int    `json:"pageSize,omitempty"`
	Params   `json:"-"`
}

// CreateSiteOptions creates a site. Origins are up to 20 origins such as
// "https://dailybugle.example", without a path. Comments settings and theme values left unset
// take their defaults.
type CreateSiteOptions struct {
	Name    string   `json:"name"`
	Origins []string `json:"origins"`
	// DefaultFolderID is the folder new uploads from the site's visitors go into; nil puts them
	// in the project's root.
	DefaultFolderID *string                `json:"defaultFolderId,omitempty"`
	Comments        *CommentSettingsUpdate `json:"comments,omitempty"`
	Theme           *SiteThemeUpdate       `json:"theme,omitempty"`
	// HumanCheck is how the site checks visitors are people; empty takes the default,
	// SiteHumanCheckInvisible.
	HumanCheck SiteHumanCheck `json:"humanCheck,omitempty"`
	Params     `json:"-"`
}

// SiteIDOptions identifies a site.
type SiteIDOptions struct {
	SiteID string
	Params `json:"-"`
}

// UpdateSiteOptions changes a site. Fields left unset (nil) are unchanged, and Comments and Theme
// change only the values they set. Send the Revision you last read to refuse the update with
// site/changed if the site changed since.
type UpdateSiteOptions struct {
	SiteID  string   `json:"siteId"`
	Name    *string  `json:"name"`
	Origins []string `json:"origins"`
	// DefaultFolderID changes the folder new uploads from the site's visitors go into:
	// Set(folderID), or Null to put them in the project's root.
	DefaultFolderID Patch[string]          `json:"defaultFolderId"`
	Comments        *CommentSettingsUpdate `json:"comments"`
	Theme           *SiteThemeUpdate       `json:"theme"`
	// HumanCheck changes how the site checks visitors are people; empty leaves it unchanged.
	HumanCheck SiteHumanCheck `json:"humanCheck"`
	Revision   *int           `json:"revision"`
	Params     `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set, without SiteID. A non-nil
// empty Origins removes every origin.
func (o UpdateSiteOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Name != nil {
		body["name"] = *o.Name
	}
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
	if o.Revision != nil {
		body["revision"] = *o.Revision
	}
	return json.Marshal(body)
}

// ListSiteAssetsOptions selects a page of the assets that came from one site. The other fields
// work as in ListAssetsOptions.
type ListSiteAssetsOptions struct {
	SiteID   string  `json:"siteId"`
	Cursor   string  `json:"cursor,omitempty"`
	PageSize int     `json:"pageSize,omitempty"`
	Sort     string  `json:"sort,omitempty"`
	Filter   *string `json:"filter,omitempty"`
	// Trashed lists only the site's assets in the project's trash; otherwise they are left out.
	Trashed bool `json:"trashed,omitempty"`
	// UploaderID lists only the assets uploaded through this uploader.
	UploaderID string `json:"uploaderId,omitempty"`
	Params     `json:"-"`
}

// ListSiteAuthorsOptions selects a page of the authors with uploads on one site. The other
// fields work as in ListAuthorsOptions.
type ListSiteAuthorsOptions struct {
	SiteID   string       `json:"siteId"`
	Cursor   string       `json:"cursor,omitempty"`
	PageSize int          `json:"pageSize,omitempty"`
	Status   AuthorStatus `json:"status,omitempty"`
	Sort     string       `json:"sort,omitempty"`
	Params   `json:"-"`
}

// ListSiteUploadersOptions selects a page of one site's uploaders. The other fields work as in
// ListUploadersOptions.
type ListSiteUploadersOptions struct {
	SiteID   string `json:"siteId"`
	Cursor   string `json:"cursor,omitempty"`
	PageSize int    `json:"pageSize,omitempty"`
	Sort     string `json:"sort,omitempty"`
	Params   `json:"-"`
}

// ---- Comment imports ------------------------------------------------------------------------

// CommentImportThread is the page an imported comment belongs to: the thread with Key, created
// on first use. URL and Title fill in a thread that has none.
type CommentImportThread struct {
	Key   string        `json:"key"`
	URL   Patch[string] `json:"url"`
	Title Patch[string] `json:"title"`
}

// MarshalJSON encodes Key and the fields that are set.
func (o CommentImportThread) MarshalJSON() ([]byte, error) {
	body := map[string]any{"key": o.Key}
	o.URL.put(body, "url")
	o.Title.put(body, "title")
	return json.Marshal(body)
}

// CommentImportAuthor is an imported comment's author, by their ID in the other comment system:
// each ID becomes one commenter of the site.
type CommentImportAuthor struct {
	ID    string        `json:"id"`
	Name  string        `json:"name"`
	Email Patch[string] `json:"email"`
}

// MarshalJSON encodes ID, Name and the fields that are set.
func (o CommentImportAuthor) MarshalJSON() ([]byte, error) {
	body := map[string]any{"id": o.ID, "name": o.Name}
	o.Email.put(body, "email")
	return json.Marshal(body)
}

// CommentImportLine is one comment to import. ID is its ID in the other comment system;
// ParentID, for a reply, is its parent's, which must be imported first. Status is
// CommentStatusPublished (the default when empty), CommentStatusRemoved or
// CommentStatusDeleted; CreatedAt is in Unix milliseconds.
type CommentImportLine struct {
	ID        string              `json:"id"`
	ParentID  Patch[string]       `json:"parentId"`
	Thread    CommentImportThread `json:"thread"`
	Author    CommentImportAuthor `json:"author"`
	Body      string              `json:"body"`
	CreatedAt int64               `json:"createdAt"`
	Status    CommentStatus       `json:"status"`
}

// MarshalJSON encodes the line, leaving out ParentID and Status when unset.
func (o CommentImportLine) MarshalJSON() ([]byte, error) {
	body := map[string]any{"id": o.ID, "thread": o.Thread, "author": o.Author, "body": o.Body, "createdAt": o.CreatedAt}
	o.ParentID.put(body, "parentId")
	if o.Status != "" {
		body["status"] = o.Status
	}
	return json.Marshal(body)
}

// ImportCommentsOptions imports up to 1,000 comments into a site, parents before their
// replies. Classify moderates the imported comments like new ones.
type ImportCommentsOptions struct {
	SiteID   string              `json:"siteId"`
	Comments []CommentImportLine `json:"comments"`
	Classify *bool               `json:"classify,omitempty"`
	Params   `json:"-"`
}

// CommentImportFailure is a comment an import couldn't add, by its source ID, with the error
// code why, such as "comment/parent-not-found".
type CommentImportFailure struct {
	responseJSON
	ID   string `json:"id"`
	Code string `json:"code"`
}

// CommentImportResult counts an import's comments: Imported were added, Skipped were imported
// before, and Failed couldn't be added.
type CommentImportResult struct {
	responseJSON
	Imported int                    `json:"imported"`
	Skipped  int                    `json:"skipped"`
	Failed   []CommentImportFailure `json:"failed"`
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

// CommentThread is the comments of one page of a site, found by its Key.
type CommentThread struct {
	responseJSON
	ID        string              `json:"id"`
	ProjectID string              `json:"projectId"`
	SiteID    string              `json:"siteId"`
	Key       string              `json:"key"`
	URL       *string             `json:"url"`
	Title     *string             `json:"title"`
	Status    CommentThreadStatus `json:"status"`
	// Premoderation overrides the site's pre-moderation; nil uses the site's.
	Premoderation *CommentPremoderation `json:"premoderation"`
	// CommentCount counts the comments readers can see.
	CommentCount int   `json:"commentCount"`
	CreatedAt    int64 `json:"createdAt"`
	// LastCommentAt is when the latest comment readers can see was posted, nil without one.
	LastCommentAt *int64 `json:"lastCommentAt"`
	Revision      int    `json:"revision"`
	APIResource
}

// CommentThreadPage is one page of a site's comment threads.
type CommentThreadPage struct {
	responseJSON
	Items      []CommentThread `json:"items"`
	HasMore    bool            `json:"hasMore"`
	NextCursor *string         `json:"nextCursor"`
	APIResource
}

// ListCommentThreadsOptions selects a page of a site's threads, newest first. Status and Key
// keep only matching threads; Cursor and PageSize work as in ListSitesOptions.
type ListCommentThreadsOptions struct {
	SiteID   string              `json:"siteId"`
	Cursor   string              `json:"cursor,omitempty"`
	PageSize int                 `json:"pageSize,omitempty"`
	Status   CommentThreadStatus `json:"status,omitempty"`
	Key      string              `json:"key,omitempty"`
	Params   `json:"-"`
}

// CommentThreadIDOptions identifies a comment thread.
type CommentThreadIDOptions struct {
	ThreadID string
	Params   `json:"-"`
}

// UpdateCommentThreadOptions closes or reopens a thread, or changes its pre-moderation, title or
// URL. Fields left unset are unchanged; calmlens.Null clears Premoderation (to use the site's),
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

// CommentAuthor is the commenter who wrote a comment: ID is their commenter ID, and Name is
// empty once they have been erased.
type CommentAuthor struct {
	responseJSON
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	AvatarURL *string `json:"avatarUrl"`
}

// Comment is a comment on a site's thread, in any status.
type Comment struct {
	responseJSON
	ID       string `json:"id"`
	SiteID   string `json:"siteId"`
	ThreadID string `json:"threadId"`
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
	AssetID  *string `json:"assetId"`
	Featured bool    `json:"featured"`
	Likes    int     `json:"likes"`
	// ReplyCount counts the direct replies readers can see.
	ReplyCount int           `json:"replyCount"`
	Source     CommentSource `json:"source"`
	CreatedAt  int64         `json:"createdAt"`
	EditedAt   *int64        `json:"editedAt"`
	APIResource
}

// CommentPage is one page of a site's comments.
type CommentPage struct {
	responseJSON
	Items      []Comment `json:"items"`
	HasMore    bool      `json:"hasMore"`
	NextCursor *string   `json:"nextCursor"`
	APIResource
}

// ListCommentsOptions selects a page of a site's comments in any status, newest first. ThreadID,
// CommenterID and Status keep only matching comments; Cursor and PageSize work as in
// ListSitesOptions.
type ListCommentsOptions struct {
	SiteID      string        `json:"siteId"`
	Cursor      string        `json:"cursor,omitempty"`
	PageSize    int           `json:"pageSize,omitempty"`
	ThreadID    string        `json:"threadId,omitempty"`
	CommenterID string        `json:"commenterId,omitempty"`
	Status      CommentStatus `json:"status,omitempty"`
	Params      `json:"-"`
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

// ---- Commenters -----------------------------------------------------------------------------

// CommenterAvatarSource is where a commenter's profile picture came from.
type CommenterAvatarSource string

// Commenter avatar sources.
const (
	// CommenterAvatarSourceUpload is a picture the commenter uploaded.
	CommenterAvatarSourceUpload CommenterAvatarSource = "upload"
	// CommenterAvatarSourceSSO is a picture imported from your commenter token's AvatarURL.
	CommenterAvatarSourceSSO CommenterAvatarSource = "sso"
)

// CommenterAvatarStatus is whether readers see a commenter's profile picture.
type CommenterAvatarStatus string

// Commenter avatar statuses.
const (
	// CommenterAvatarStatusPending is a picture still being checked.
	CommenterAvatarStatusPending CommenterAvatarStatus = "pending"
	// CommenterAvatarStatusAllowed is a picture readers see.
	CommenterAvatarStatusAllowed CommenterAvatarStatus = "allowed"
	// CommenterAvatarStatusBlocked is a picture readers don't see.
	CommenterAvatarStatusBlocked CommenterAvatarStatus = "blocked"
)

// CommenterAvatar is a commenter's profile picture.
type CommenterAvatar struct {
	responseJSON
	// AssetID is the picture's upload, through the site's avatar uploader.
	AssetID string                `json:"assetId"`
	Source  CommenterAvatarSource `json:"source"`
	Status  CommenterAvatarStatus `json:"status"`
	// URL is its CDN URL, when its status is allowed.
	URL *string `json:"url"`
}

// Commenter is a person who comments on a site. Their ID is also their authorId in Authors.
type Commenter struct {
	responseJSON
	ID     string `json:"id"`
	SiteID string `json:"siteId"`
	// ExternalID is your user's ID for a commenter signed in with a commenter token, nil
	// otherwise.
	ExternalID *string `json:"externalId"`
	Name       string  `json:"name"`
	// Avatar is their profile picture, nil when they have none.
	Avatar      *CommenterAvatar `json:"avatar"`
	Email       *string          `json:"email"`
	ReplyEmails bool             `json:"replyEmails"`
	// PublishedComments counts their comments readers can see.
	PublishedComments int   `json:"publishedComments"`
	CreatedAt         int64 `json:"createdAt"`
	LastSeenAt        int64 `json:"lastSeenAt"`
	APIResource
}

// CommenterPage is one page of a site's commenters.
type CommenterPage struct {
	responseJSON
	Items      []Commenter `json:"items"`
	HasMore    bool        `json:"hasMore"`
	NextCursor *string     `json:"nextCursor"`
	APIResource
}

// ListCommentersOptions selects a page of a site's commenters, newest first. Cursor and
// PageSize work as in ListSitesOptions.
type ListCommentersOptions struct {
	SiteID   string `json:"siteId"`
	Cursor   string `json:"cursor,omitempty"`
	PageSize int    `json:"pageSize,omitempty"`
	Params   `json:"-"`
}

// CommenterIDOptions identifies a commenter.
type CommenterIDOptions struct {
	CommenterID string
	Params      `json:"-"`
}

// CommenterExportComment is one of an exported commenter's comments, with its thread's key and
// URL.
type CommenterExportComment struct {
	responseJSON
	ID        string        `json:"id"`
	ThreadKey string        `json:"threadKey"`
	ThreadURL *string       `json:"threadUrl"`
	ParentID  *string       `json:"parentId"`
	Body      string        `json:"body"`
	Status    CommentStatus `json:"status"`
	CreatedAt int64         `json:"createdAt"`
	EditedAt  *int64        `json:"editedAt"`
}

// CommenterExportLike is a comment an exported commenter liked, and when.
type CommenterExportLike struct {
	responseJSON
	CommentID string `json:"commentId"`
	CreatedAt int64  `json:"createdAt"`
}

// CommenterExport is everything CalmLens Comments holds about a commenter: their profile, their
// comments (oldest first) and their likes.
type CommenterExport struct {
	responseJSON
	Commenter Commenter                `json:"commenter"`
	Comments  []CommenterExportComment `json:"comments"`
	Likes     []CommenterExportLike    `json:"likes"`
	APIResource
}

// ---- Services -------------------------------------------------------------------------------

// SitesService manages sites: the websites and apps the project serves to its visitors, each
// with the origins its pages load from and its CalmLens Comments settings.
type SitesService struct{ c *ServerClient }

// List returns one page of the project's sites, newest first. Use ListAll to iterate over every
// page.
func (s *SitesService) List(ctx context.Context, options ListSitesOptions) (*SitePage, error) {
	ctx, paramsErr := withCall(ctx, "sites.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	params, err := query(options)
	if err != nil {
		return nil, err
	}
	var result SitePage
	if err := s.c.request(ctx, "GET", s.c.project("sites"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Create adds a website or app with the origins its pages load from. A project has up to 50
// sites.
func (s *SitesService) Create(ctx context.Context, options CreateSiteOptions) (*Site, error) {
	ctx, paramsErr := withCall(ctx, "sites.create", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result Site
	if err := s.c.request(ctx, "POST", s.c.project("sites"), nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Retrieve returns a site.
func (s *SitesService) Retrieve(ctx context.Context, options SiteIDOptions) (*Site, error) {
	ctx, paramsErr := withCall(ctx, "sites.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.siteRequest(ctx, "GET", options.SiteID, nil)
}

// Update changes a site's name, origins or comments settings; comments settings left unset stay.
func (s *SitesService) Update(ctx context.Context, options UpdateSiteOptions) (*Site, error) {
	ctx, paramsErr := withCall(ctx, "sites.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.siteRequest(ctx, "PATCH", options.SiteID, options)
}

// Delete deletes a site with its threads, comments and commenters. Their uploads stay in the
// project.
func (s *SitesService) Delete(ctx context.Context, options SiteIDOptions) error {
	ctx, paramsErr := withCall(ctx, "sites.delete", options.Params)
	if paramsErr != nil {
		return paramsErr
	}
	path, err := resourcePath("sites", options.SiteID, "")
	if err != nil {
		return err
	}
	return s.c.request(ctx, "DELETE", path, nil, nil, nil)
}

// ListAssets returns one page of the assets that came from a site: uploaded through its
// uploaders, attached to its comments, or named with the site on a server upload.
func (s *SitesService) ListAssets(ctx context.Context, options ListSiteAssetsOptions) (*AssetPage, error) {
	ctx, paramsErr := withCall(ctx, "sites.listAssets", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result AssetPage
	if err := s.c.projectSiteListRequest(ctx, options.SiteID, "/assets", options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ListAuthors returns one page of the authors with uploads on a site, each with its Site counts.
// An author's status and strikes stay project-wide, so a ban applies on every site.
func (s *SitesService) ListAuthors(ctx context.Context, options ListSiteAuthorsOptions) (*AuthorPage, error) {
	ctx, paramsErr := withCall(ctx, "sites.listAuthors", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result AuthorPage
	if err := s.c.projectSiteListRequest(ctx, options.SiteID, "/authors", options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ListUploaders returns one page of a site's uploaders, oldest first unless options.Sort says
// otherwise.
func (s *SitesService) ListUploaders(ctx context.Context, options ListSiteUploadersOptions) (*UploaderPage, error) {
	ctx, paramsErr := withCall(ctx, "sites.listUploaders", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result UploaderPage
	if err := s.c.projectSiteListRequest(ctx, options.SiteID, "/uploaders", options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ImportComments imports up to 1,000 comments from another comment system, parents before their
// replies. Comments imported before are skipped, so a failed import can be sent again.
func (s *SitesService) ImportComments(ctx context.Context, options ImportCommentsOptions) (*CommentImportResult, error) {
	ctx, paramsErr := withCall(ctx, "sites.importComments", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("sites", options.SiteID, "/comment-imports")
	if err != nil {
		return nil, err
	}
	body := struct {
		Comments []CommentImportLine `json:"comments"`
		Classify *bool               `json:"classify,omitempty"`
	}{options.Comments, options.Classify}
	var result CommentImportResult
	if err = s.c.request(ctx, "POST", path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

func (s *SitesService) siteRequest(ctx context.Context, method, id string, body any) (*Site, error) {
	path, err := resourcePath("sites", id, "")
	if err != nil {
		return nil, err
	}
	var result Site
	if err = s.c.request(ctx, method, path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// projectSiteListRequest gets a page of one of a site's project-scoped lists
// (/projects/:projectId/sites/:siteId + suffix), sending options as the query without siteId.
func (c *ServerClient) projectSiteListRequest(ctx context.Context, siteID, suffix string, options, result any) error {
	escaped, err := segment(siteID)
	if err != nil {
		return err
	}
	params, err := query(options)
	if err != nil {
		return err
	}
	params.Del("siteId")
	return c.request(ctx, "GET", c.project("sites/"+escaped+suffix), params, nil, result)
}

// siteListRequest gets a page of one of a site's lists (suffix), sending options as the query
// without siteId.
func (c *ServerClient) siteListRequest(ctx context.Context, siteID, suffix string, options, result any) error {
	path, err := resourcePath("sites", siteID, suffix)
	if err != nil {
		return err
	}
	params, err := query(options)
	if err != nil {
		return err
	}
	params.Del("siteId")
	return c.request(ctx, "GET", path, params, nil, result)
}

// CommentThreadsService manages a site's comment threads: one per page that shows comments,
// found by its key.
type CommentThreadsService struct{ c *ServerClient }

// List returns one page of a site's threads, newest first. Use ListAll to iterate over every
// page.
func (s *CommentThreadsService) List(ctx context.Context, options ListCommentThreadsOptions) (*CommentThreadPage, error) {
	ctx, paramsErr := withCall(ctx, "commentThreads.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result CommentThreadPage
	if err := s.c.siteListRequest(ctx, options.SiteID, "/comment-threads", options, &result); err != nil {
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

// CommentsService moderates a site's comments, in any status.
type CommentsService struct{ c *ServerClient }

// List returns one page of a site's comments, newest first. Use ListAll to iterate over every
// page.
func (s *CommentsService) List(ctx context.Context, options ListCommentsOptions) (*CommentPage, error) {
	ctx, paramsErr := withCall(ctx, "comments.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result CommentPage
	if err := s.c.siteListRequest(ctx, options.SiteID, "/comments", options, &result); err != nil {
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

// CommentersService manages the people who comment on a site. A commenter's ID is also their
// authorId in Authors, which holds their strikes and status.
type CommentersService struct{ c *ServerClient }

// List returns one page of a site's commenters, newest first. Use ListAll to iterate over every
// page.
func (s *CommentersService) List(ctx context.Context, options ListCommentersOptions) (*CommenterPage, error) {
	ctx, paramsErr := withCall(ctx, "commenters.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result CommenterPage
	if err := s.c.siteListRequest(ctx, options.SiteID, "/commenters", options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Retrieve returns a commenter.
func (s *CommentersService) Retrieve(ctx context.Context, options CommenterIDOptions) (*Commenter, error) {
	ctx, paramsErr := withCall(ctx, "commenters.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("commenters", options.CommenterID, "")
	if err != nil {
		return nil, err
	}
	var result Commenter
	if err = s.c.request(ctx, "GET", path, nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Export returns everything CalmLens Comments holds about a commenter: their profile, comments
// and likes, such as for a data access request.
func (s *CommentersService) Export(ctx context.Context, options CommenterIDOptions) (*CommenterExport, error) {
	ctx, paramsErr := withCall(ctx, "commenters.export", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("commenters", options.CommenterID, "/export")
	if err != nil {
		return nil, err
	}
	var result CommenterExport
	if err = s.c.request(ctx, "GET", path, nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// DeleteAvatar removes a commenter's profile picture, so readers see their initial. A picture
// from your commenter token comes back only when the token brings a new AvatarURL.
func (s *CommentersService) DeleteAvatar(ctx context.Context, options CommenterIDOptions) (*Commenter, error) {
	ctx, paramsErr := withCall(ctx, "commenters.deleteAvatar", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("commenters", options.CommenterID, "/avatar")
	if err != nil {
		return nil, err
	}
	var result Commenter
	if err = s.c.request(ctx, "DELETE", path, nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Delete erases a commenter: their profile, likes and author record are deleted, and their
// comments become deleted placeholders, so replies to them keep their place.
func (s *CommentersService) Delete(ctx context.Context, options CommenterIDOptions) error {
	ctx, paramsErr := withCall(ctx, "commenters.delete", options.Params)
	if paramsErr != nil {
		return paramsErr
	}
	path, err := resourcePath("commenters", options.CommenterID, "")
	if err != nil {
		return err
	}
	return s.c.request(ctx, "DELETE", path, nil, nil, nil)
}
