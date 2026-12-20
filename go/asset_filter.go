package calmlens

import (
	"fmt"
	"strings"
)

// AssetFilter builds expressions for ListAssetsOptions.Filter. Pass the result to Ptr.
var AssetFilter assetFields

type assetFields struct{}
type assetField[T any] struct{ name string }
type tagField[T any] struct{ name string }

func filterValue(value any) string {
	switch v := value.(type) {
	case string:
		return `"` + strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(v) + `"`
	case ModerationDecision:
		return filterValue(string(v))
	default:
		return fmt.Sprint(v)
	}
}
func assetValues[T any](first T, rest []T) string {
	values := []string{filterValue(first)}
	for _, v := range rest {
		values = append(values, filterValue(v))
	}
	return "(" + strings.Join(values, ",") + ")"
}
func (f assetField[T]) Eq(v T) string   { return f.name + "==" + filterValue(v) }
func (f assetField[T]) Ne(v T) string   { return f.name + "!=" + filterValue(v) }
func (f assetField[T]) Lt(v T) string   { return f.name + "<" + filterValue(v) }
func (f assetField[T]) Lte(v T) string  { return f.name + "<=" + filterValue(v) }
func (f assetField[T]) Gt(v T) string   { return f.name + ">" + filterValue(v) }
func (f assetField[T]) Gte(v T) string  { return f.name + ">=" + filterValue(v) }
func (f assetField[T]) Missing() string { return f.name + "==null" }
func (f assetField[T]) OneOf(first T, rest ...T) string {
	return f.name + "=in=" + assetValues(first, rest)
}
func (f assetField[T]) NoneOf(first T, rest ...T) string {
	return f.name + "=out=" + assetValues(first, rest)
}
func (f tagField[T]) OneOf(first T, rest ...T) string {
	return f.name + "=in=" + assetValues(first, rest)
}
func (f tagField[T]) NoneOf(first T, rest ...T) string {
	return f.name + "=out=" + assetValues(first, rest)
}
func (assetFields) And(a, b string, rest ...string) string {
	return "(" + strings.Join(append([]string{a, b}, rest...), ";") + ")"
}
func (assetFields) Or(a, b string, rest ...string) string {
	return "(" + strings.Join(append([]string{a, b}, rest...), ",") + ")"
}

// BEGIN GENERATED ASSET FIELDS
func (assetFields) ID() assetField[string]          { return assetField[string]{name: "id"} }
func (assetFields) ParentID() assetField[string]    { return assetField[string]{name: "parentId"} }
func (assetFields) FolderID() assetField[string]    { return assetField[string]{name: "folderId"} }
func (assetFields) UploaderID() assetField[string]  { return assetField[string]{name: "uploaderId"} }
func (assetFields) CreatedAt() assetField[int64]    { return assetField[int64]{name: "createdAt"} }
func (assetFields) UpdatedAt() assetField[int64]    { return assetField[int64]{name: "updatedAt"} }
func (assetFields) Type() assetField[string]        { return assetField[string]{name: "type"} }
func (assetFields) Name() assetField[string]        { return assetField[string]{name: "name"} }
func (assetFields) ExternalID() assetField[string]  { return assetField[string]{name: "externalId"} }
func (assetFields) ExternalURL() assetField[string] { return assetField[string]{name: "externalUrl"} }
func (assetFields) AuthorID() assetField[string]    { return assetField[string]{name: "authorId"} }
func (assetFields) Tags() tagField[string]          { return tagField[string]{name: "tags"} }
func (assetFields) AutoTags() tagField[string]      { return tagField[string]{name: "autoTags"} }
func (assetFields) AltText() assetField[string]     { return assetField[string]{name: "altText"} }
func (assetFields) AutoTaggingStatus() assetField[string] {
	return assetField[string]{name: "autoTaggingStatus"}
}
func (assetFields) Visibility() assetField[string] { return assetField[string]{name: "visibility"} }
func (assetFields) UploadStatus() assetField[string] {
	return assetField[string]{name: "upload.status"}
}
func (assetFields) UploadUpdatedAt() assetField[int64] {
	return assetField[int64]{name: "upload.updatedAt"}
}
func (assetFields) ClassificationStatus() assetField[string] {
	return assetField[string]{name: "classification.status"}
}
func (assetFields) ClassificationUpdatedAt() assetField[int64] {
	return assetField[int64]{name: "classification.updatedAt"}
}
func (assetFields) ClassificationCompletedAt() assetField[int64] {
	return assetField[int64]{name: "classification.completedAt"}
}
func (assetFields) Decision() assetField[ModerationDecision] {
	return assetField[ModerationDecision]{name: "classification.moderation.decision"}
}
func (assetFields) ContentStatus() assetField[string] {
	return assetField[string]{name: "content.status"}
}
func (assetFields) ContentRemovalReason() assetField[string] {
	return assetField[string]{name: "content.removalReason"}
}
func (assetFields) ContentUpdatedAt() assetField[int64] {
	return assetField[int64]{name: "content.updatedAt"}
}
func (assetFields) ContentFormat() assetField[string] {
	return assetField[string]{name: "content.format"}
}
func (assetFields) ContentExtension() assetField[string] {
	return assetField[string]{name: "content.extension"}
}
func (assetFields) ContentSizeInBytes() assetField[int64] {
	return assetField[int64]{name: "content.sizeInBytes"}
}
func (assetFields) TrashedAt() assetField[int64] { return assetField[int64]{name: "trashedAt"} }
func (assetFields) PreviousAssetID() assetField[string] {
	return assetField[string]{name: "previousAssetId"}
}
func (assetFields) VersionExternalID() assetField[string] {
	return assetField[string]{name: "versionExternalId"}
}

// END GENERATED ASSET FIELDS
