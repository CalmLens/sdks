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
