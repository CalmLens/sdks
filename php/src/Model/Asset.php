<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;
use CalmLens\Types;

/**
 * An uploaded asset: its content, classification and moderation decision.
 *
 * @phpstan-import-type MetadataValue from Types
 *
 * @property-read string $id
 * @property-read string $projectId
 * @property-read null|string $parentId
 * @property-read null|string $folderId
 * @property-read null|string $policyId the moderation policy chosen for this upload, if any
 * @property-read null|string $uploaderId
 *   its comments, or named on a server upload
 * @property-read int $createdAt
 * @property-read null|int $updatedAt
 * @property-read self::TYPE_* $type
 * @property-read string $name
 * @property-read null|string $externalId
 * @property-read null|string $externalUrl
 * @property-read null|int $trashedAt when the asset was deleted into the project's trash, in
 *   milliseconds since the Unix epoch; null unless it is in the trash
 * @property-read null|string $versionExternalId the external ID an overwrite upload takes over once
 *   approved, or that an earlier version held before a newer upload replaced it
 * @property-read null|string $previousAssetId the earlier version this asset replaced
 * @property-read null|string $replacedByAssetId the newer version that replaced this one
 * @property-read null|string $authorId
 * @property-read null|AssetContext $context
 * @property-read list<int> $parentPages
 * @property-read array<string, MetadataValue> $metadata
 * @property-read list<string> $tags
 * @property-read list<string> $autoTags tags automatic tagging gave the asset, kept apart from your own `tags`
 * @property-read null|string $altText a short description of the asset for people who can't see or hear it
 * @property-read null|self::AUTO_TAGGING_STATUS_* $autoTaggingStatus where automatic tagging is, when the
 *   asset asks for it: `pending` until it has a decision and its turn, `done` once `autoTags` and
 *   `altText` are written, `skipped` when it can't be tagged as it stands, or `failed`; null when
 *   automatic tagging is off for the asset
 * @property-read self::VISIBILITY_* $visibility
 * @property-read null|AssetBundle $bundle a bundle's state; null for every asset that isn't a
 *   bundle. A bundle's sub-assets are its children (`assets->listChildren`), each with the bundle as
 *   its `parentId`
 * @property-read AssetUpload $upload
 * @property-read AssetClassification $classification
 * @property-read AssetContent $content
 * @property-read null|UploadAuthor $author the author's status when the upload arrived, only on the
 *   asset an upload returns when it named an `authorId`; refuse new content from `suspended` or
 *   `banned` authors in your app
 * @property-read int $sequence the `resource->sequence` of the asset's latest event when it was
 *   read, or 0 before its first: an event with a higher `resource->sequence` happened after this state
 */
final class Asset extends CalmLensObject
{
    public function decision(): ?string
    {
        return $this->classification->moderation->decision;
    }

    public function isProcessing(): bool
    {
        return in_array($this->classification->status, ['queued', 'processing'], true);
    }


    public const TYPE_IMAGE = 'image';
    public const TYPE_VIDEO = 'video';
    public const TYPE_AUDIO = 'audio';
    public const TYPE_PLAINTEXT_DOCUMENT = 'plaintext-document';
    public const TYPE_MULTIMEDIA_DOCUMENT = 'multimedia-document';
    public const TYPE_WEBSITE = 'website';
    public const TYPE_FILE = 'file';
    /** Parts uploaded with its ID as their `parentId`, moderated together for one decision. */
    public const TYPE_BUNDLE = 'bundle';

    public const AUTO_TAGGING_STATUS_PENDING = 'pending';
    public const AUTO_TAGGING_STATUS_DONE = 'done';
    public const AUTO_TAGGING_STATUS_SKIPPED = 'skipped';
    public const AUTO_TAGGING_STATUS_FAILED = 'failed';

    public const VISIBILITY_PUBLIC = 'public';
    public const VISIBILITY_PRIVATE = 'private';

    protected const FIELDS = [
        'context' => AssetContext::class,
        'upload' => AssetUpload::class,
        'classification' => AssetClassification::class,
        'content' => AssetContent::class,
        'author' => UploadAuthor::class,
        'bundle' => AssetBundle::class,
    ];

    public function jsonSerialize(): mixed
    {
        $serialized = parent::jsonSerialize();
        if (is_array($serialized) && ($serialized['metadata'] ?? null) === []) {
            $serialized['metadata'] = new \stdClass();
        }
        return $serialized;
    }
}
