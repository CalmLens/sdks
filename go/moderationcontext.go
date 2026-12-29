package calmlens

// ModerationContextItem is an earlier post in the conversation: the asset it was uploaded as,
// in the same project. CalmLens reads the post's text and author from that asset.
type ModerationContextItem struct {
	responseJSON
	AssetID string `json:"assetId"`
}

// ModerationContext is what surrounds the content: a description of it, the earlier posts in its
// conversation, or both.
type ModerationContext struct {
	responseJSON
	// Description says what the content is, who made it and where it appears, in your own words, up
	// to 1,000 characters. It isn't moderated and sets no rules. Write it on your server, without
	// text your users wrote.
	Description string `json:"description,omitempty"`
	// Items are the earlier posts, oldest first.
	Items []ModerationContextItem `json:"items,omitempty"`
}

// UsedModerationContext is the context CalmLens used to read an asset: your description, the most recent 10
// earlier posts sent whose text fit in 8,000 characters, oldest first, with the posts it
// couldn't find.
type UsedModerationContext struct {
	responseJSON
	// Description is your description of the content, empty when none was sent.
	Description string                  `json:"description,omitempty"`
	Items       []ModerationContextItem `json:"items"`
	// MissingItems are the earlier posts sent that the project doesn't have, such as posts
	// deleted since, in the order sent. They count for nothing. It is empty when every post sent
	// was found.
	MissingItems []ModerationContextItem `json:"missingItems,omitempty"`
}
