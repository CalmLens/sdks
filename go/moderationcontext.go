package calmlens

// ModerationContextItem is an earlier post in the conversation: the asset it was uploaded as,
// in the same project. CalmLens reads the post's text and author from that asset.
type ModerationContextItem struct {
	responseJSON
	AssetID string `json:"assetId"`
}

// ModerationContext holds earlier posts in the conversation, oldest first.
type ModerationContext struct {
	responseJSON
	Items []ModerationContextItem `json:"items"`
}

// UsedModerationContext is the context CalmLens used to read an asset: the most recent 10
// earlier posts sent whose text fit in 8,000 characters, oldest first, with the posts it
// couldn't find.
type UsedModerationContext struct {
	responseJSON
	Items []ModerationContextItem `json:"items"`
	// MissingItems are the earlier posts sent that the project doesn't have, such as posts
	// deleted since, in the order sent. They count for nothing. It is empty when every post sent
	// was found.
	MissingItems []ModerationContextItem `json:"missingItems,omitempty"`
}
