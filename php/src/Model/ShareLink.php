<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A page that shows a folder, or chosen assets, to anyone who has its `url`. It shows only content
 * that passed moderation. `folderId` is `null` when the link shares chosen assets, and `assetIds`
 * when it shares a folder; `expiresAt` is `null` when the link never expires, and `maxDownloads` when
 * it has no download limit. `viewCount` and `downloadCount` count the times the page was opened and the
 * downloads started, and `lastViewedAt` is `null` until it is opened. `notifyCreator` is always `false`
 * for a link created with an API key.
 *
 * @property-read string $id
 * @property-read string $projectId
 * @property-read string $url
 * @property-read self::STATUS_* $status
 * @property-read null|string $title
 * @property-read null|string $message
 * @property-read null|string $folderId
 * @property-read bool $includeSubfolders
 * @property-read null|list<string> $assetIds
 * @property-read bool $allowDownload
 * @property-read null|int $maxDownloads
 * @property-read bool $notifyCreator
 * @property-read bool $excludeAiSafetyFlagged
 * @property-read int $viewCount
 * @property-read int $downloadCount
 * @property-read null|int $lastViewedAt
 * @property-read bool $passwordProtected
 * @property-read null|int $expiresAt
 * @property-read int $createdAt
 * @property-read null|int $updatedAt
 */
final class ShareLink extends CalmLensObject
{
    public const STATUS_ACTIVE = 'active';
    public const STATUS_EXPIRED = 'expired';
}
