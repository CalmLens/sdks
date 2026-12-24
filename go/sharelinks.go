package calmlens

import (
	"context"
	"encoding/json"
)

// ---- Share links ----------------------------------------------------------------------------

// ShareLinkStatus is whether a share link still opens.
type ShareLinkStatus string

// Share link statuses.
const (
	// ShareLinkStatusActive is a link that opens.
	ShareLinkStatusActive ShareLinkStatus = "active"
	// ShareLinkStatusExpired is a link whose ExpiresAt has passed.
	ShareLinkStatusExpired ShareLinkStatus = "expired"
)

// ShareLink is a page that shows a folder, or chosen assets, to anyone who has its URL. It shows
// only content that passed moderation.
type ShareLink struct {
	responseJSON
	ID        string `json:"id"`
	ProjectID string `json:"projectId"`
	// URL is the page to send to people.
	URL    string          `json:"url"`
	Status ShareLinkStatus `json:"status"`
	// Title is the page's heading, and Message is shown under it.
	Title   *string `json:"title"`
	Message *string `json:"message"`
	// FolderID is the shared folder, whose current contents the page shows; nil for chosen assets.
	FolderID *string `json:"folderId"`
	// IncludeSubfolders is whether a shared folder's subfolders open too.
	IncludeSubfolders bool `json:"includeSubfolders"`
	// AssetIDs are the shared assets; nil for a folder.
	AssetIDs []string `json:"assetIds"`
	// AllowDownload is whether visitors can download the uploaded files.
	AllowDownload bool `json:"allowDownload"`
	// MaxDownloads is how many downloads the link allows, after which the page still opens; nil for no
	// limit.
	MaxDownloads *int `json:"maxDownloads"`
	// NotifyCreator is whether the link's creator is emailed when it is first opened and first
	// downloaded from. It is always false for a link created with an API key.
	NotifyCreator bool `json:"notifyCreator"`
	// ExcludeAISafetyFlagged is whether the page leaves out files flagged for the ai-safety category.
	ExcludeAISafetyFlagged bool `json:"excludeAiSafetyFlagged"`
	// ViewCount counts the times the page has been opened, and DownloadCount the downloads started.
	ViewCount     int `json:"viewCount"`
	DownloadCount int `json:"downloadCount"`
	// LastViewedAt is when the page was last opened, in milliseconds since the Unix epoch; nil if it
	// hasn't been.
	LastViewedAt      *int64 `json:"lastViewedAt"`
	PasswordProtected bool   `json:"passwordProtected"`
	// ExpiresAt is when the link stops opening, in milliseconds since the Unix epoch; nil for never.
	ExpiresAt *int64 `json:"expiresAt"`
	CreatedAt int64  `json:"createdAt"`
	UpdatedAt *int64 `json:"updatedAt"`
	APIResource
}

// ShareLinkPage is one page of a project's share links.
type ShareLinkPage struct {
	responseJSON
	Items      []ShareLink `json:"items"`
	HasMore    bool        `json:"hasMore"`
	NextCursor *string     `json:"nextCursor"`
	APIResource
}

// ListShareLinksOptions selects a page of a project's share links, newest first, or only a
// folder's with FolderID. Cursor is the previous page's NextCursor; PageSize is 1 to 100 (0 for
// the API's default of 50).
type ListShareLinksOptions struct {
	Cursor   string `json:"cursor,omitempty"`
	PageSize int    `json:"pageSize,omitempty"`
	FolderID string `json:"folderId,omitempty"`
	Params   `json:"-"`
}

// CreateShareLinkOptions shares a folder (FolderID) or up to 100 assets (AssetIDs): set one of the
// two. IncludeSubfolders and AllowDownload are true when nil. The link opens for seven days
// unless ExpiresAt, in milliseconds since the Unix epoch, says otherwise; Null keeps it open until
// it is deleted. MaxDownloads limits how many downloads it allows, up to 1,000,000. NotifyCreator is
// ignored with an API key, which has nobody to email. ExcludeAISafetyFlagged leaves out files flagged
// for the ai-safety category, for pages an AI will read.
type CreateShareLinkOptions struct {
	FolderID               string       `json:"folderId"`
	IncludeSubfolders      *bool        `json:"includeSubfolders"`
	AssetIDs               []string     `json:"assetIds"`
	Title                  string       `json:"title"`
	Message                string       `json:"message"`
	AllowDownload          *bool        `json:"allowDownload"`
	MaxDownloads           Patch[int]   `json:"maxDownloads"`
	NotifyCreator          *bool        `json:"notifyCreator"`
	ExcludeAISafetyFlagged *bool        `json:"excludeAiSafetyFlagged"`
	Password               string       `json:"password"`
	ExpiresAt              Patch[int64] `json:"expiresAt"`
	Params                 `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set.
func (o CreateShareLinkOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	for key, value := range map[string]string{
		"folderId": o.FolderID, "title": o.Title, "message": o.Message, "password": o.Password,
	} {
		if value != "" {
			body[key] = value
		}
	}
	if o.IncludeSubfolders != nil {
		body["includeSubfolders"] = *o.IncludeSubfolders
	}
	if o.AssetIDs != nil {
		body["assetIds"] = o.AssetIDs
	}
	if o.AllowDownload != nil {
		body["allowDownload"] = *o.AllowDownload
	}
	o.MaxDownloads.put(body, "maxDownloads")
	if o.NotifyCreator != nil {
		body["notifyCreator"] = *o.NotifyCreator
	}
	if o.ExcludeAISafetyFlagged != nil {
		body["excludeAiSafetyFlagged"] = *o.ExcludeAISafetyFlagged
	}
	o.ExpiresAt.put(body, "expiresAt")
	return json.Marshal(body)
}

// ShareLinkIDOptions identifies a share link.
type ShareLinkIDOptions struct {
	ShareLinkID string
	Params      `json:"-"`
}

// UpdateShareLinkOptions changes a share link. Fields left unset are unchanged; Null removes the
// title, message, download limit, password or expiry.
type UpdateShareLinkOptions struct {
	ShareLinkID            string        `json:"shareLinkId"`
	Title                  Patch[string] `json:"title"`
	Message                Patch[string] `json:"message"`
	AllowDownload          *bool         `json:"allowDownload"`
	MaxDownloads           Patch[int]    `json:"maxDownloads"`
	NotifyCreator          *bool         `json:"notifyCreator"`
	ExcludeAISafetyFlagged *bool         `json:"excludeAiSafetyFlagged"`
	Password               Patch[string] `json:"password"`
	ExpiresAt              Patch[int64]  `json:"expiresAt"`
	Params                 `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set, without ShareLinkID.
func (o UpdateShareLinkOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	o.Title.put(body, "title")
	o.Message.put(body, "message")
	if o.AllowDownload != nil {
		body["allowDownload"] = *o.AllowDownload
	}
	o.MaxDownloads.put(body, "maxDownloads")
	if o.NotifyCreator != nil {
		body["notifyCreator"] = *o.NotifyCreator
	}
	if o.ExcludeAISafetyFlagged != nil {
		body["excludeAiSafetyFlagged"] = *o.ExcludeAISafetyFlagged
	}
	o.Password.put(body, "password")
	o.ExpiresAt.put(body, "expiresAt")
	return json.Marshal(body)
}

// ShareLinksService manages the project's share links: pages that show a folder, or chosen
// assets, to anyone with the link.
type ShareLinksService struct{ c *ServerClient }

// List returns one page of the project's share links, newest first. Use ListAll to iterate over
// every page.
func (s *ShareLinksService) List(ctx context.Context, options ListShareLinksOptions) (*ShareLinkPage, error) {
	ctx, paramsErr := withCall(ctx, "shareLinks.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	params, err := query(options)
	if err != nil {
		return nil, err
	}
	var result ShareLinkPage
	if err := s.c.request(ctx, "GET", s.c.project("share-links"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Create shares a folder or chosen assets. Send the returned URL to people.
func (s *ShareLinksService) Create(ctx context.Context, options CreateShareLinkOptions) (*ShareLink, error) {
	ctx, paramsErr := withCall(ctx, "shareLinks.create", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result ShareLink
	if err := s.c.request(ctx, "POST", s.c.project("share-links"), nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Retrieve returns a share link with its current status.
func (s *ShareLinksService) Retrieve(ctx context.Context, options ShareLinkIDOptions) (*ShareLink, error) {
	ctx, paramsErr := withCall(ctx, "shareLinks.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.shareLinkRequest(ctx, "GET", options.ShareLinkID, nil)
}

// Update changes a share link's text, downloads, password or expiry. Its URL stays the same.
func (s *ShareLinksService) Update(ctx context.Context, options UpdateShareLinkOptions) (*ShareLink, error) {
	ctx, paramsErr := withCall(ctx, "shareLinks.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.shareLinkRequest(ctx, "PATCH", options.ShareLinkID, options)
}

// Delete stops sharing: the page and its files no longer open. The assets stay.
func (s *ShareLinksService) Delete(ctx context.Context, options ShareLinkIDOptions) error {
	ctx, paramsErr := withCall(ctx, "shareLinks.delete", options.Params)
	if paramsErr != nil {
		return paramsErr
	}
	path, err := resourcePath("share-links", options.ShareLinkID, "")
	if err != nil {
		return err
	}
	return s.c.request(ctx, "DELETE", path, nil, nil, nil)
}

func (s *ShareLinksService) shareLinkRequest(ctx context.Context, method, id string, body any) (*ShareLink, error) {
	path, err := resourcePath("share-links", id, "")
	if err != nil {
		return nil, err
	}
	var result ShareLink
	if err = s.c.request(ctx, method, path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}
