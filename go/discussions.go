package calmlens

import (
	"context"
	"encoding/json"
	"strings"
)

// ---- Discussions & themes ------------------------------------------------------------------------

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
	// SSO signs authors in with a client token your server signs for its signed-in user
	// (ClientTokens.Sign).
	SSO bool `json:"sso"`
	// Email signs authors in with a code sent to their email address.
	Email bool `json:"email"`
}

// DiscussionSignInUpdate changes how authors sign in to participate in discussions; fields left
// unset stay as they are.
type DiscussionSignInUpdate struct {
	// SSO signs authors in with a client token your server signs for its signed-in user
	// (ClientTokens.Sign).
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

// DiscussionSignInPatch changes how authors sign in; Null returns a field to its default.
type DiscussionSignInPatch struct {
	SSO   Patch[bool]
	Email Patch[bool]
}

// MarshalJSON encodes only the fields that are set.
func (p DiscussionSignInPatch) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	p.SSO.put(body, "sso")
	p.Email.put(body, "email")
	return json.Marshal(body)
}

// DiscussionSettingsPatch changes some discussion settings; Null returns a setting to its default.
type DiscussionSettingsPatch struct {
	Enabled        Patch[bool]
	SignIn         Patch[DiscussionSignInPatch]
	Premoderation  Patch[DiscussionPremoderation]
	NewAuthorPosts Patch[int]
	Sort           Patch[DiscussionSort]
	Reactions      Patch[bool]
	ReplyEmails    Patch[bool]
	AvatarUploads  Patch[bool]
	Attachments    Patch[bool]
	CloseAfterDays Patch[int]
	Branding       Patch[bool]
}

// MarshalJSON encodes only the fields that are set.
func (p DiscussionSettingsPatch) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	p.Enabled.put(body, "enabled")
	p.SignIn.put(body, "signIn")
	p.Premoderation.put(body, "premoderation")
	p.NewAuthorPosts.put(body, "newAuthorPosts")
	p.Sort.put(body, "sort")
	p.Reactions.put(body, "reactions")
	p.ReplyEmails.put(body, "replyEmails")
	p.AvatarUploads.put(body, "avatarUploads")
	p.Attachments.put(body, "attachments")
	p.CloseAfterDays.put(body, "closeAfterDays")
	p.Branding.put(body, "branding")
	return json.Marshal(body)
}

// SiteThemePalettePatch changes a theme palette's colours; Null returns a colour to its default.
type SiteThemePalettePatch struct {
	Primary Patch[string]
	Surface Patch[string]
}

// MarshalJSON encodes only the fields that are set.
func (p SiteThemePalettePatch) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	p.Primary.put(body, "primary")
	p.Surface.put(body, "surface")
	return json.Marshal(body)
}

// SiteThemePatch changes some theme settings; Null returns a setting to its default.
type SiteThemePatch struct {
	ColorScheme Patch[SiteColorScheme]
	Light       Patch[SiteThemePalettePatch]
	Dark        Patch[SiteThemePalettePatch]
	Radius      Patch[int]
	FontFamily  Patch[string]
}

// MarshalJSON encodes only the fields that are set.
func (p SiteThemePatch) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	p.ColorScheme.put(body, "colorScheme")
	p.Light.put(body, "light")
	p.Dark.put(body, "dark")
	p.Radius.put(body, "radius")
	p.FontFamily.put(body, "fontFamily")
	return json.Marshal(body)
}

// ---- Discussion imports ------------------------------------------------------------------------

// DiscussionImportThread is the page an imported post belongs to: the thread with Key, created
// on first use. URL and Title fill in a thread that has none.
type DiscussionImportThread struct {
	Namespace string                 `json:"namespace,omitempty"`
	Key       string                 `json:"key"`
	URL       Patch[string]          `json:"url"`
	Title     Patch[string]          `json:"title"`
	Status    DiscussionThreadStatus `json:"status,omitempty"`
}

// MarshalJSON encodes Key and the fields that are set.
func (o DiscussionImportThread) MarshalJSON() ([]byte, error) {
	body := map[string]any{"key": o.Key}
	if o.Namespace != "" {
		body["namespace"] = o.Namespace
	}
	if o.Status != "" {
		body["status"] = o.Status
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
	Title       Patch[string]                `json:"title"`
	Rating      *int                         `json:"rating,omitempty"`
	Verified    *bool                        `json:"verified,omitempty"`
	Attachments []DiscussionImportAttachment `json:"attachments,omitempty"`
	CreatedAt   int64                        `json:"createdAt"`
	Status      PostStatus                   `json:"status"`
}

// MarshalJSON encodes the line, leaving out optional fields when unset.
func (o DiscussionImportLine) MarshalJSON() ([]byte, error) {
	body := map[string]any{"id": o.ID, "thread": o.Thread, "author": o.Author, "body": o.Body, "createdAt": o.CreatedAt}
	o.ParentID.put(body, "parentId")
	o.Title.put(body, "title")
	if o.Rating != nil {
		body["rating"] = *o.Rating
	}
	if o.Verified != nil {
		body["verified"] = *o.Verified
	}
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

// DiscussionThreadVisibility is who can read and post in a thread. It is set when the thread is
// created and never changes.
type DiscussionThreadVisibility string

// Thread visibilities.
const (
	// DiscussionThreadVisibilityPublic is open to every visitor.
	DiscussionThreadVisibilityPublic DiscussionThreadVisibility = "public"
	// DiscussionThreadVisibilityPrivate is only for the thread's Members.
	DiscussionThreadVisibilityPrivate DiscussionThreadVisibility = "private"
)

// RatingCounts holds the number of published/limited top-level ratings for each star value 1..5.
type RatingCounts struct {
	responseJSON
	One   int `json:"1"`
	Two   int `json:"2"`
	Three int `json:"3"`
	Four  int `json:"4"`
	Five  int `json:"5"`
}

// RatingSummary summarises the visible ratings on a thread.
type RatingSummary struct {
	responseJSON
	Count   int          `json:"count"`
	Average float64      `json:"average"`
	Counts  RatingCounts `json:"counts"`
}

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
	PostCount int `json:"postCount"`
	// RatingSummary summarises visible top-level star ratings on the thread.
	RatingSummary RatingSummary `json:"ratingSummary"`
	CreatedAt     int64         `json:"createdAt"`
	// LastPostAt is when the latest post readers can see was posted, nil without one.
	LastPostAt *int64 `json:"lastPostAt"`
	Revision   int    `json:"revision"`
	// Visibility is private for a thread only its Members can read and post in.
	Visibility DiscussionThreadVisibility `json:"visibility"`
	// Members are a private thread's members, as author IDs; empty for a public thread.
	Members []string `json:"members"`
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
// keep only matching threads, Visibility only public or private ones, and MemberID only private
// threads with that author as a member; Cursor and PageSize work as in ListPostsOptions.
type ListThreadsOptions struct {
	Namespace string                 `json:"namespace,omitempty"`
	Cursor    string                 `json:"cursor,omitempty"`
	PageSize  int                    `json:"pageSize,omitempty"`
	Status    DiscussionThreadStatus `json:"status,omitempty"`
	Key       string                 `json:"key,omitempty"`
	Keys      []string               `json:"keys,omitempty"`
	// Visibility keeps only public or private threads.
	Visibility DiscussionThreadVisibility `json:"visibility,omitempty"`
	// MemberID keeps only private threads with this author as a member.
	MemberID string `json:"memberId,omitempty"`
	Params   `json:"-"`
}

// CreateThreadOptions creates a discussion thread before its first post. A private thread is only
// for the authors in Members: the widgets and SDKs show it to nobody else. A public thread needs no
// creating, as its first post does that. Creating a Key that already has a thread in its Namespace
// fails with CodeThreadAlreadyExists, whose Details hold the existing thread's threadId.
type CreateThreadOptions struct {
	// Key identifies the thread within its Namespace, up to 256 characters.
	Key string `json:"key"`
	// Namespace groups keys, up to 64 characters; empty uses "default".
	Namespace string `json:"namespace,omitempty"`
	// Visibility is who can read and post in the thread; empty makes it public.
	Visibility DiscussionThreadVisibility `json:"visibility,omitempty"`
	// Members are a private thread's members: 1 to 100 author IDs, each once. Required for a
	// private thread and refused for a public one.
	Members []string `json:"members,omitzero"`
	// Title is the page's title, up to 300 characters.
	Title string `json:"title,omitempty"`
	// URL is the page's http or https URL.
	URL string `json:"url,omitempty"`
	// Premoderation overrides the project's pre-moderation; empty uses the project's.
	Premoderation DiscussionPremoderation `json:"premoderation,omitempty"`
	Params        `json:"-"`
}

// ThreadIDOptions identifies a discussion thread.
type ThreadIDOptions struct {
	ThreadID string
	Params   `json:"-"`
}

// UpdateThreadOptions closes or reopens a thread, changes its pre-moderation, title or URL, or
// replaces a private thread's members. Fields left unset are unchanged; calmlens.Null clears Premoderation (to use the project's),
// Title or URL. Send the Revision you last read to refuse the update with CodeThreadChanged if
// the thread changed since.
type UpdateThreadOptions struct {
	ThreadID      string                         `json:"threadId"`
	Status        *DiscussionThreadStatus        `json:"status"`
	Premoderation Patch[DiscussionPremoderation] `json:"premoderation"`
	Title         Patch[string]                  `json:"title"`
	URL           Patch[string]                  `json:"url"`
	Revision      *int                           `json:"revision"`
	// Members replaces a private thread's members: up to 100 author IDs, each once. An empty slice
	// leaves nobody who can read it or post in it but your server, and nil leaves them unchanged. A
	// public thread refuses it with CodeThreadNotPrivate.
	Members []string `json:"members"`
	Params  `json:"-"`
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
	if o.Revision != nil {
		body["revision"] = *o.Revision
	}
	if o.Members != nil {
		body["members"] = o.Members
	}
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
	// PostAttachmentTypeAudio is an audio file, such as a voice message, in a private thread.
	PostAttachmentTypeAudio PostAttachmentType = "audio"
)

// PostAttachment is a picture, video or, in a private thread, audio file attached to a post.
type PostAttachment struct {
	responseJSON
	// AssetID is its upload, a sub-asset of the bundle the post was moderated as.
	AssetID string             `json:"assetId"`
	Type    PostAttachmentType `json:"type"`
	// URL is its CDN URL: the picture, or the video or audio in a format browsers play, served once the
	// post's decision allows it.
	URL string `json:"url"`
	// PreviewURL is its preview's CDN URL: a smaller picture, the video's poster frame or the audio's waveform.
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

// PostRemoval is why a person removed a post, as their decision recorded it.
type PostRemoval struct {
	responseJSON
	// Reason is nil when the decision gave no reason.
	Reason *DecisionReason `json:"reason"`
	// Categories are those the decision said the post breaks.
	Categories []Category `json:"categories"`
	Note       *string    `json:"note"`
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
	Depth    int        `json:"depth"`
	Author   PostAuthor `json:"author"`
	Body     string     `json:"body"`
	Title    *string    `json:"title"`
	Rating   *int       `json:"rating"`
	Verified bool       `json:"verified"`
	Status   PostStatus `json:"status"`
	// RemovedBy is what took a removed post down, nil otherwise.
	RemovedBy *PostRemovedBy `json:"removedBy"`
	// Removal is why, for a post a person or API key removed.
	Removal *PostRemoval `json:"removal"`
	// MaskedBody is the text other people read, with strong swear words replaced with ****, when
	// the policy masks them: show it instead of Body to everyone but the author. It is nil when
	// nothing in the post is masked.
	MaskedBody *string `json:"maskedBody"`
	// MaskedTitle is the title other people read, like MaskedBody.
	MaskedTitle *string `json:"maskedTitle"`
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
	Revision   int        `json:"revision"`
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

// UpdatePostOptions features a post or stops featuring it. Fields left unset are unchanged. Send the Revision you last read to refuse the update with CodePostChanged if the post
// changed since.
type UpdatePostOptions struct {
	PostID   string `json:"postId"`
	Featured *bool  `json:"featured"`
	Revision *int   `json:"revision"`
	Params   `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set, without PostID.
func (o UpdatePostOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Featured != nil {
		body["featured"] = *o.Featured
	}
	if o.Revision != nil {
		body["revision"] = *o.Revision
	}
	return json.Marshal(body)
}

// DecidePostOptions records a reviewer's decision on a post with PostsService.Decide. Decision is
// ModerationDecisionAllowed, ...Limited, ...AgeRestricted or ...Blocked; Note (1 to 1499
// characters after trimming) says why.
type DecidePostOptions struct {
	PostID   string             `json:"-"`
	Decision ModerationDecision `json:"decision"`
	Note     string             `json:"note"`
	// Categories are those the reviewer says the post breaks, each at most once.
	Categories []Category `json:"categories,omitempty"`
	// Reason is why, when no category says it.
	Reason DecisionReason `json:"reason,omitempty"`
	Params `json:"-"`
}

// ---- Services -------------------------------------------------------------------------------

// DiscussionsService imports posts from another discussion system.
type DiscussionsService struct{ c *ServerClient }

// Import imports up to 1,000 posts from another discussion system, parents before their
// replies. Posts imported before are skipped, so a failed import can be sent again, or
// corrected with Update.
func (s *DiscussionsService) Import(ctx context.Context, options ImportDiscussionsOptions) (*DiscussionImportResult, error) {
	ctx, paramsErr := withCall(ctx, "discussions.import", options.Params)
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
	params, err := query(options)
	if err != nil {
		return nil, err
	}
	params.Del("keys")
	if len(options.Keys) > 0 {
		params.Set("keys", strings.Join(options.Keys, ","))
	}
	var result DiscussionThreadPage
	if err := s.c.request(ctx, "GET", s.c.project("threads"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Create creates a discussion thread: a public one, or a private one only its Members can read and
// post in.
func (s *ThreadsService) Create(ctx context.Context, options CreateThreadOptions) (*DiscussionThread, error) {
	ctx, paramsErr := withCall(ctx, "threads.create", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result DiscussionThread
	if err := s.c.request(ctx, "POST", s.c.project("threads"), nil, options, &result); err != nil {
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

// Update closes or reopens a thread, changes its pre-moderation, title or URL, or replaces a private
// thread's members.
func (s *ThreadsService) Update(ctx context.Context, options UpdateThreadOptions) (*DiscussionThread, error) {
	ctx, paramsErr := withCall(ctx, "threads.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.threadRequest(ctx, "PATCH", options.ThreadID, options)
}

// Delete deletes a thread for good, with its posts, their likes and their uploads. Nobody can read
// it or post in it once this returns; what it held is deleted in the background soon after.
func (s *ThreadsService) Delete(ctx context.Context, options ThreadIDOptions) error {
	ctx, paramsErr := withCall(ctx, "threads.delete", options.Params)
	if paramsErr != nil {
		return paramsErr
	}
	path, err := resourcePath("threads", options.ThreadID, "")
	if err != nil {
		return err
	}
	return s.c.request(ctx, "DELETE", path, nil, nil, nil)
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
	return s.postRequest(ctx, "GET", options.PostID, "", nil)
}

// Update features a post, or stops featuring it.
func (s *PostsService) Update(ctx context.Context, options UpdatePostOptions) (*DiscussionPost, error) {
	ctx, paramsErr := withCall(ctx, "posts.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.postRequest(ctx, "PATCH", options.PostID, "", options)
}

// Decide takes a post down, limits it or brings it back, by recording a reviewer's decision on its
// asset as AssetsService.Decide does. The post's Status follows the decision.
func (s *PostsService) Decide(ctx context.Context, options DecidePostOptions) (*DiscussionPost, error) {
	ctx, paramsErr := withCall(ctx, "posts.decide", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.postRequest(ctx, "POST", options.PostID, "/decisions", options)
}

func (s *PostsService) postRequest(ctx context.Context, method, id, suffix string, body any) (*DiscussionPost, error) {
	path, err := resourcePath("posts", id, suffix)
	if err != nil {
		return nil, err
	}
	var result DiscussionPost
	if err = s.c.request(ctx, method, path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}
