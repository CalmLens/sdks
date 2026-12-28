package calmlens

import (
	"context"
	"encoding/json"
)

// ---- Shared pages ----------------------------------------------------------------------------

// SharedPageStatus is whether a shared page still opens.
type SharedPageStatus string

// Shared page statuses.
const (
	// SharedPageStatusActive is a page that opens.
	SharedPageStatusActive SharedPageStatus = "active"
	// SharedPageStatusExpired is a page whose ExpiresAt has passed.
	SharedPageStatusExpired SharedPageStatus = "expired"
)

// SharedPageSection is a folder, or chosen assets, that a shared page shows.
type SharedPageSection struct {
	responseJSON
	// Title is the section's heading; nil to go by its folder's name, or have none.
	Title *string `json:"title"`
	// FolderID is the folder shown, with what it holds when the page is opened; nil for chosen assets.
	FolderID *string `json:"folderId"`
	// IncludeSubfolders is whether the folder's subfolders open too.
	IncludeSubfolders bool `json:"includeSubfolders"`
	// AssetIDs are the assets shown; nil for a folder.
	AssetIDs []string `json:"assetIds"`
}

// SharedPageCollection is where the files people send through a shared page go.
type SharedPageCollection struct {
	responseJSON
	// FolderID is the folder the files go into; nil for the project's root.
	FolderID *string `json:"folderId"`
	// FileCount is how many files people have sent.
	FileCount int `json:"fileCount"`
	// LastFileAt is when the last file arrived, in milliseconds since the Unix epoch; nil if none has.
	LastFileAt *int64 `json:"lastFileAt"`
}

// SharedPage is a page that shows files to people without an account, collects files from them, or
// both. It shows only content that passed moderation.
type SharedPage struct {
	responseJSON
	ID        string `json:"id"`
	ProjectID string `json:"projectId"`
	// URL is the page to send to people, on your own domain when one serves the project's shared pages.
	URL string `json:"url"`
	// Slug is the readable end of the page's address, such as press-kit; nil for a random one.
	Slug   *string          `json:"slug"`
	Status SharedPageStatus `json:"status"`
	// Title is the page's heading, and Message is shown under it.
	Title   *string `json:"title"`
	Message *string `json:"message"`
	// CoverAssetID is the image across the top of the page; nil for none.
	CoverAssetID *string `json:"coverAssetId"`
	// Sections are what the page shows, in order; empty for a page that only collects files.
	Sections []SharedPageSection `json:"sections"`
	// Collect is set when visitors can send files through the page. They stay private, unless they go
	// into a folder the page shows.
	Collect *SharedPageCollection `json:"collect"`
	// AllowDownload is whether visitors can download the uploaded files.
	AllowDownload bool `json:"allowDownload"`
	// MaxDownloads is how many downloads the page allows, after which it still opens; nil for no limit.
	MaxDownloads *int `json:"maxDownloads"`
	// NotifyCreator is whether the page's creator is emailed when it is first opened, first downloaded
	// from and first sent a file. It is always false for a page created with an API key.
	NotifyCreator bool `json:"notifyCreator"`
	// ExcludeAISafetyFlagged is whether the page leaves out files flagged for the ai-safety category.
	ExcludeAISafetyFlagged bool `json:"excludeAiSafetyFlagged"`
	// AllowedEmails are who can open the page: email addresses, and domains such as "@example.com".
	// Each visitor confirms their address with a link sent to it. Nil for anyone with the link.
	AllowedEmails []string `json:"allowedEmails"`
	// AllowAccessRequests is whether someone not in AllowedEmails can ask for access in the page.
	AllowAccessRequests bool `json:"allowAccessRequests"`
	// ViewCount counts the times the page has been opened, and DownloadCount the downloads started.
	ViewCount     int `json:"viewCount"`
	DownloadCount int `json:"downloadCount"`
	// LastViewedAt is when the page was last opened, in milliseconds since the Unix epoch; nil if it
	// hasn't been.
	LastViewedAt      *int64 `json:"lastViewedAt"`
	PasswordProtected bool   `json:"passwordProtected"`
	// ExpiresAt is when the page stops opening, in milliseconds since the Unix epoch; nil for never.
	ExpiresAt *int64 `json:"expiresAt"`
	CreatedAt int64  `json:"createdAt"`
	UpdatedAt *int64 `json:"updatedAt"`
	APIResource
}

// SharedPagePage is one page of a project's shared pages.
type SharedPagePage struct {
	responseJSON
	Items      []SharedPage `json:"items"`
	HasMore    bool         `json:"hasMore"`
	NextCursor *string      `json:"nextCursor"`
	APIResource
}

// ListSharedPagesOptions selects a page of a project's shared pages, newest first, or only those
// with a section for FolderID. Cursor is the previous page's NextCursor; PageSize is 1 to 100 (0 for
// the API's default of 50).
type ListSharedPagesOptions struct {
	Cursor   string `json:"cursor,omitempty"`
	PageSize int    `json:"pageSize,omitempty"`
	FolderID string `json:"folderId,omitempty"`
	Params   `json:"-"`
}

// SharedPageSectionOptions is a folder (FolderID), or up to 100 assets (AssetIDs), to show: set one
// of the two. IncludeSubfolders is true when nil.
type SharedPageSectionOptions struct {
	Title             string   `json:"title"`
	FolderID          string   `json:"folderId"`
	IncludeSubfolders *bool    `json:"includeSubfolders"`
	AssetIDs          []string `json:"assetIds"`
}

// MarshalJSON encodes only the fields that are set.
func (o SharedPageSectionOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Title != "" {
		body["title"] = o.Title
	}
	if o.FolderID != "" {
		body["folderId"] = o.FolderID
	}
	if o.IncludeSubfolders != nil {
		body["includeSubfolders"] = *o.IncludeSubfolders
	}
	if o.AssetIDs != nil {
		body["assetIds"] = o.AssetIDs
	}
	return json.Marshal(body)
}

// SharedPageCollectionOptions is where to put the files people send: FolderID, or the project's root
// when it is left unset or Null.
type SharedPageCollectionOptions struct {
	FolderID Patch[string] `json:"folderId"`
}

// MarshalJSON encodes only the fields that are set.
func (o SharedPageCollectionOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	o.FolderID.put(body, "folderId")
	return json.Marshal(body)
}

// CreateSharedPageOptions is a page that shows Sections, collects files (Collect) or both. Slug
// gives it a readable address, such as press-kit. AllowDownload is true when nil. The page opens for
// seven days unless ExpiresAt, in milliseconds since the Unix epoch, says otherwise; Null keeps it
// open until it is deleted. AllowedEmails limits it to those addresses and domains
// ("@example.com"), and AllowAccessRequests lets others ask. MaxDownloads limits how many downloads
// it allows, up to 1,000,000. NotifyCreator is ignored with an API key, which has nobody to email.
// ExcludeAISafetyFlagged leaves out files flagged for the ai-safety category, for pages an AI will
// read.
type CreateSharedPageOptions struct {
	Sections               []SharedPageSectionOptions         `json:"sections"`
	Collect                Patch[SharedPageCollectionOptions] `json:"collect"`
	Title                  string                             `json:"title"`
	Message                string                             `json:"message"`
	Slug                   string                             `json:"slug"`
	CoverAssetID           string                             `json:"coverAssetId"`
	AllowDownload          *bool                              `json:"allowDownload"`
	MaxDownloads           Patch[int]                         `json:"maxDownloads"`
	NotifyCreator          *bool                              `json:"notifyCreator"`
	ExcludeAISafetyFlagged *bool                              `json:"excludeAiSafetyFlagged"`
	AllowedEmails          Patch[[]string]                    `json:"allowedEmails"`
	AllowAccessRequests    *bool                              `json:"allowAccessRequests"`
	Password               string                             `json:"password"`
	ExpiresAt              Patch[int64]                       `json:"expiresAt"`
	Params                 `json:"-"`
}

// putSharedPageFlags adds the options that are on or off and set.
func putSharedPageFlags(body map[string]any, allowDownload, notifyCreator, excludeAISafetyFlagged, allowAccessRequests *bool) {
	for key, value := range map[string]*bool{
		"allowDownload": allowDownload, "notifyCreator": notifyCreator,
		"excludeAiSafetyFlagged": excludeAISafetyFlagged, "allowAccessRequests": allowAccessRequests,
	} {
		if value != nil {
			body[key] = *value
		}
	}
}

// MarshalJSON encodes the request body: only the fields that are set.
func (o CreateSharedPageOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	for key, value := range map[string]string{
		"title": o.Title, "message": o.Message, "slug": o.Slug, "coverAssetId": o.CoverAssetID, "password": o.Password,
	} {
		if value != "" {
			body[key] = value
		}
	}
	if o.Sections != nil {
		body["sections"] = o.Sections
	}
	o.Collect.put(body, "collect")
	o.MaxDownloads.put(body, "maxDownloads")
	putSharedPageFlags(body, o.AllowDownload, o.NotifyCreator, o.ExcludeAISafetyFlagged, o.AllowAccessRequests)
	o.AllowedEmails.put(body, "allowedEmails")
	o.ExpiresAt.put(body, "expiresAt")
	return json.Marshal(body)
}

// SharedPageIDOptions identifies a shared page.
type SharedPageIDOptions struct {
	SharedPageID string
	Params       `json:"-"`
}

// UpdateSharedPageOptions changes a shared page. Fields left unset are unchanged; Null stops it
// collecting files, or removes the title, message, readable address, cover, download limit, email
// list, password or expiry. Sections replaces them all.
type UpdateSharedPageOptions struct {
	SharedPageID           string                             `json:"sharedPageId"`
	Sections               []SharedPageSectionOptions         `json:"sections"`
	Collect                Patch[SharedPageCollectionOptions] `json:"collect"`
	Title                  Patch[string]                      `json:"title"`
	Message                Patch[string]                      `json:"message"`
	Slug                   Patch[string]                      `json:"slug"`
	CoverAssetID           Patch[string]                      `json:"coverAssetId"`
	AllowDownload          *bool                              `json:"allowDownload"`
	MaxDownloads           Patch[int]                         `json:"maxDownloads"`
	NotifyCreator          *bool                              `json:"notifyCreator"`
	ExcludeAISafetyFlagged *bool                              `json:"excludeAiSafetyFlagged"`
	AllowedEmails          Patch[[]string]                    `json:"allowedEmails"`
	AllowAccessRequests    *bool                              `json:"allowAccessRequests"`
	Password               Patch[string]                      `json:"password"`
	ExpiresAt              Patch[int64]                       `json:"expiresAt"`
	Params                 `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set, without SharedPageID.
func (o UpdateSharedPageOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	if o.Sections != nil {
		body["sections"] = o.Sections
	}
	o.Collect.put(body, "collect")
	o.Title.put(body, "title")
	o.Message.put(body, "message")
	o.Slug.put(body, "slug")
	o.CoverAssetID.put(body, "coverAssetId")
	o.MaxDownloads.put(body, "maxDownloads")
	putSharedPageFlags(body, o.AllowDownload, o.NotifyCreator, o.ExcludeAISafetyFlagged, o.AllowAccessRequests)
	o.AllowedEmails.put(body, "allowedEmails")
	o.Password.put(body, "password")
	o.ExpiresAt.put(body, "expiresAt")
	return json.Marshal(body)
}

// SharedPagesService manages the project's shared pages: pages that show files to people
// without an account, collect files from them, or both.
type SharedPagesService struct{ c *ServerClient }

// List returns one page of the project's shared pages, newest first. Use ListAll to iterate over
// every page.
func (s *SharedPagesService) List(ctx context.Context, options ListSharedPagesOptions) (*SharedPagePage, error) {
	ctx, paramsErr := withCall(ctx, "sharedPages.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	params, err := query(options)
	if err != nil {
		return nil, err
	}
	var result SharedPagePage
	if err := s.c.request(ctx, "GET", s.c.project("shared-pages"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Create makes a page that shows files, collects them, or both. Send the returned URL to people.
func (s *SharedPagesService) Create(ctx context.Context, options CreateSharedPageOptions) (*SharedPage, error) {
	ctx, paramsErr := withCall(ctx, "sharedPages.create", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result SharedPage
	if err := s.c.request(ctx, "POST", s.c.project("shared-pages"), nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Retrieve returns a shared page with its current status.
func (s *SharedPagesService) Retrieve(ctx context.Context, options SharedPageIDOptions) (*SharedPage, error) {
	ctx, paramsErr := withCall(ctx, "sharedPages.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.sharedPageRequest(ctx, "GET", options.SharedPageID, nil)
}

// Update changes a shared page. Its URL stays the same unless its Slug changes.
func (s *SharedPagesService) Update(ctx context.Context, options UpdateSharedPageOptions) (*SharedPage, error) {
	ctx, paramsErr := withCall(ctx, "sharedPages.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.sharedPageRequest(ctx, "PATCH", options.SharedPageID, options)
}

// Delete takes a page down: it and its files no longer open. The assets stay.
func (s *SharedPagesService) Delete(ctx context.Context, options SharedPageIDOptions) error {
	ctx, paramsErr := withCall(ctx, "sharedPages.delete", options.Params)
	if paramsErr != nil {
		return paramsErr
	}
	path, err := resourcePath("shared-pages", options.SharedPageID, "")
	if err != nil {
		return err
	}
	return s.c.request(ctx, "DELETE", path, nil, nil, nil)
}

func (s *SharedPagesService) sharedPageRequest(ctx context.Context, method, id string, body any) (*SharedPage, error) {
	path, err := resourcePath("shared-pages", id, "")
	if err != nil {
		return nil, err
	}
	var result SharedPage
	if err = s.c.request(ctx, method, path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}
