//! Build filters for asset listings. Pass expressions directly to the list option's filter method.
use crate::models::AssetModerationDecision;
use std::marker::PhantomData;

/// Typed asset list selectors and logical groups.
pub struct AssetFilter;
/// A scalar filter field.
pub struct Field<T>(&'static str, PhantomData<T>);
/// An array filter field with membership operators.
pub struct Tags<T>(&'static str, PhantomData<T>);

fn encode(value: impl std::fmt::Display) -> String {
    format!(
        "\"{}\"",
        value.to_string().replace('\\', "\\\\").replace('"', "\\\"")
    )
}
macro_rules! membership {
    () => {
        /// Matches any listed value.
        pub fn one_of(&self, first: T, more: &[T]) -> String {
            format!(
                "{}=in=({})",
                self.0,
                std::iter::once(&first)
                    .chain(more)
                    .map(encode)
                    .collect::<Vec<_>>()
                    .join(",")
            )
        }
        /// Excludes all listed values.
        pub fn none_of(&self, first: T, more: &[T]) -> String {
            format!(
                "{}=out=({})",
                self.0,
                std::iter::once(&first)
                    .chain(more)
                    .map(encode)
                    .collect::<Vec<_>>()
                    .join(",")
            )
        }
    };
}
impl<T: std::fmt::Display> Tags<T> {
    membership!();
}
impl<T: std::fmt::Display> Field<T> {
    membership!();
    /// Matches the given value, including wildcard patterns.
    pub fn eq(&self, v: impl Into<T>) -> String {
        format!("{}=={}", self.0, encode(v.into()))
    }
    /// Excludes the given value.
    pub fn ne(&self, v: impl Into<T>) -> String {
        format!("{}!={}", self.0, encode(v.into()))
    }
    /// Less than the supplied value.
    pub fn lt(&self, v: impl Into<T>) -> String {
        format!("{}<{}", self.0, encode(v.into()))
    }
    /// Less than or equal to the supplied value.
    pub fn lte(&self, v: impl Into<T>) -> String {
        format!("{}<={}", self.0, encode(v.into()))
    }
    /// Greater than the supplied value.
    pub fn gt(&self, v: impl Into<T>) -> String {
        format!("{}>{}", self.0, encode(v.into()))
    }
    /// Greater than or equal to the supplied value.
    pub fn gte(&self, v: impl Into<T>) -> String {
        format!("{}>={}", self.0, encode(v.into()))
    }
    /// Matches a missing value for a nullable field.
    pub fn missing(&self) -> String {
        format!("{}==null", self.0)
    }
}
impl AssetFilter {
    /// Require both expressions.
    pub fn and(a: String, b: String) -> String {
        format!("({a};{b})")
    }
    /// Require either expression.
    pub fn or(a: String, b: String) -> String {
        format!("({a},{b})")
    }
    // BEGIN GENERATED ASSET FIELDS
    /// Filter by `id`.
    pub fn id() -> Field<String> {
        Field("id", PhantomData)
    }
    /// Filter by `parentId`.
    pub fn parent_id() -> Field<String> {
        Field("parentId", PhantomData)
    }
    /// Filter by `folderId`.
    pub fn folder_id() -> Field<String> {
        Field("folderId", PhantomData)
    }
    /// Filter by `uploaderId`.
    pub fn uploader_id() -> Field<String> {
        Field("uploaderId", PhantomData)
    }
    /// Filter by `createdAt`.
    pub fn created_at() -> Field<i64> {
        Field("createdAt", PhantomData)
    }
    /// Filter by `updatedAt`.
    pub fn updated_at() -> Field<i64> {
        Field("updatedAt", PhantomData)
    }
    /// Filter by `type`.
    pub fn asset_type() -> Field<String> {
        Field("type", PhantomData)
    }
    /// Filter by `name`.
    pub fn name() -> Field<String> {
        Field("name", PhantomData)
    }
    /// Filter by `externalId`.
    pub fn external_id() -> Field<String> {
        Field("externalId", PhantomData)
    }
    /// Filter by `externalUrl`.
    pub fn external_url() -> Field<String> {
        Field("externalUrl", PhantomData)
    }
    /// Filter by `authorId`.
    pub fn author_id() -> Field<String> {
        Field("authorId", PhantomData)
    }
    /// Filter by `tags`.
    pub fn tags() -> Tags<String> {
        Tags("tags", PhantomData)
    }
    /// Filter by `autoTags`.
    pub fn auto_tags() -> Tags<String> {
        Tags("autoTags", PhantomData)
    }
    /// Filter by `altText`.
    pub fn alt_text() -> Field<String> {
        Field("altText", PhantomData)
    }
    /// Filter by `autoTaggingStatus`.
    pub fn auto_tagging_status() -> Field<String> {
        Field("autoTaggingStatus", PhantomData)
    }
    /// Filter by `visibility`.
    pub fn visibility() -> Field<String> {
        Field("visibility", PhantomData)
    }
    /// Filter by `upload.status`.
    pub fn upload_status() -> Field<String> {
        Field("upload.status", PhantomData)
    }
    /// Filter by `upload.updatedAt`.
    pub fn upload_updated_at() -> Field<i64> {
        Field("upload.updatedAt", PhantomData)
    }
    /// Filter by `classification.status`.
    pub fn classification_status() -> Field<String> {
        Field("classification.status", PhantomData)
    }
    /// Filter by `classification.updatedAt`.
    pub fn classification_updated_at() -> Field<i64> {
        Field("classification.updatedAt", PhantomData)
    }
    /// Filter by `classification.completedAt`.
    pub fn classification_completed_at() -> Field<i64> {
        Field("classification.completedAt", PhantomData)
    }
    /// Filter by `classification.moderation.decision`.
    pub fn decision() -> Field<AssetModerationDecision> {
        Field("classification.moderation.decision", PhantomData)
    }
    /// Filter by `content.status`.
    pub fn content_status() -> Field<String> {
        Field("content.status", PhantomData)
    }
    /// Filter by `content.removalReason`.
    pub fn content_removal_reason() -> Field<String> {
        Field("content.removalReason", PhantomData)
    }
    /// Filter by `content.updatedAt`.
    pub fn content_updated_at() -> Field<i64> {
        Field("content.updatedAt", PhantomData)
    }
    /// Filter by `content.format`.
    pub fn content_format() -> Field<String> {
        Field("content.format", PhantomData)
    }
    /// Filter by `content.extension`.
    pub fn content_extension() -> Field<String> {
        Field("content.extension", PhantomData)
    }
    /// Filter by `content.sizeInBytes`.
    pub fn content_size_in_bytes() -> Field<i64> {
        Field("content.sizeInBytes", PhantomData)
    }
    /// Filter by `trashedAt`.
    pub fn trashed_at() -> Field<i64> {
        Field("trashedAt", PhantomData)
    }
    /// Filter by `previousAssetId`.
    pub fn previous_asset_id() -> Field<String> {
        Field("previousAssetId", PhantomData)
    }
    /// Filter by `versionExternalId`.
    pub fn version_external_id() -> Field<String> {
        Field("versionExternalId", PhantomData)
    }
    // END GENERATED ASSET FIELDS
}
