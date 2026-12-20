<?php

declare(strict_types=1);

namespace CalmLens;

/** Build expressions for the asset list's filter option. */
final class AssetFilter
{
    public static function allOf(string $first, string $second, string ...$rest): string
    {
        return '(' . implode(';', [$first, $second, ...$rest]) . ')';
    }

    public static function anyOf(string $first, string $second, string ...$rest): string
    {
        return '(' . implode(',', [$first, $second, ...$rest]) . ')';
    }

    // BEGIN GENERATED ASSET FIELDS
    /** @return AssetField<string> */
    public static function id(): AssetField { return new AssetField('id'); }
    /** @return AssetField<string|null> */
    public static function parentId(): AssetField { return new AssetField('parentId'); }
    /** @return AssetField<string|null> */
    public static function folderId(): AssetField { return new AssetField('folderId'); }
    /** @return AssetField<string|null> */
    public static function uploaderId(): AssetField { return new AssetField('uploaderId'); }
    /** @return AssetField<int> */
    public static function createdAt(): AssetField { return new AssetField('createdAt'); }
    /** @return AssetField<int> */
    public static function updatedAt(): AssetField { return new AssetField('updatedAt'); }
    /** @return AssetField<string> */
    public static function type(): AssetField { return new AssetField('type'); }
    /** @return AssetField<string> */
    public static function name(): AssetField { return new AssetField('name'); }
    /** @return AssetField<string|null> */
    public static function externalId(): AssetField { return new AssetField('externalId'); }
    /** @return AssetField<string|null> */
    public static function externalUrl(): AssetField { return new AssetField('externalUrl'); }
    /** @return AssetField<string|null> */
    public static function authorId(): AssetField { return new AssetField('authorId'); }
    /** @return AssetTags<string> */
    public static function tags(): AssetTags { return new AssetTags('tags'); }
    /** @return AssetTags<string> */
    public static function autoTags(): AssetTags { return new AssetTags('autoTags'); }
    /** @return AssetField<string|null> */
    public static function altText(): AssetField { return new AssetField('altText'); }
    /** @return AssetField<string|null> */
    public static function autoTaggingStatus(): AssetField { return new AssetField('autoTaggingStatus'); }
    /** @return AssetField<string|null> */
    public static function visibility(): AssetField { return new AssetField('visibility'); }
    /** @return AssetField<string> */
    public static function uploadStatus(): AssetField { return new AssetField('upload.status'); }
    /** @return AssetField<int|null> */
    public static function uploadUpdatedAt(): AssetField { return new AssetField('upload.updatedAt'); }
    /** @return AssetField<string> */
    public static function classificationStatus(): AssetField { return new AssetField('classification.status'); }
    /** @return AssetField<int|null> */
    public static function classificationUpdatedAt(): AssetField { return new AssetField('classification.updatedAt'); }
    /** @return AssetField<int|null> */
    public static function classificationCompletedAt(): AssetField { return new AssetField('classification.completedAt'); }
    /** @return AssetField<'allowed'|'limited'|'age-restricted'|'blocked'|'purged'|null> */
    public static function decision(): AssetField { return new AssetField('classification.moderation.decision'); }
    /** @return AssetField<string> */
    public static function contentStatus(): AssetField { return new AssetField('content.status'); }
    /** @return AssetField<string|null> */
    public static function contentRemovalReason(): AssetField { return new AssetField('content.removalReason'); }
    /** @return AssetField<int|null> */
    public static function contentUpdatedAt(): AssetField { return new AssetField('content.updatedAt'); }
    /** @return AssetField<string|null> */
    public static function contentFormat(): AssetField { return new AssetField('content.format'); }
    /** @return AssetField<string|null> */
    public static function contentExtension(): AssetField { return new AssetField('content.extension'); }
    /** @return AssetField<int|null> */
    public static function contentSizeInBytes(): AssetField { return new AssetField('content.sizeInBytes'); }
    /** @return AssetField<int|null> */
    public static function trashedAt(): AssetField { return new AssetField('trashedAt'); }
    /** @return AssetField<string|null> */
    public static function previousAssetId(): AssetField { return new AssetField('previousAssetId'); }
    /** @return AssetField<string|null> */
    public static function versionExternalId(): AssetField { return new AssetField('versionExternalId'); }
    // END GENERATED ASSET FIELDS
}
