<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A page that shows files to people without an account (`sections`), collects files from them
 * (`collect`), or both. It shows only content that passed moderation. `slug` is the readable end of
 * its address, or `null` for a random one. `collect` is `null` when the page collects nothing,
 * `expiresAt` when it never expires, and `maxDownloads` when it has no download limit.
 * `allowedEmails` holds who can open it, addresses and domains such as `@example.com`, or `null` for
 * anyone with the link. `viewCount` and `downloadCount` count the times the page was opened and the
 * downloads started, and `lastViewedAt` is `null` until it is opened. `notifyCreator` is always
 * `false` for a page created with an API key.
 *
 * @property-read string $id
 * @property-read string $projectId
 * @property-read string $url
 * @property-read null|string $slug
 * @property-read self::STATUS_* $status
 * @property-read null|string $title
 * @property-read null|string $message
 * @property-read null|string $coverAssetId
 * @property-read list<SharedPageSection> $sections
 * @property-read null|SharedPageCollection $collect
 * @property-read bool $allowDownload
 * @property-read null|int $maxDownloads
 * @property-read bool $notifyCreator
 * @property-read bool $excludeAiSafetyFlagged
 * @property-read null|list<string> $allowedEmails
 * @property-read bool $allowAccessRequests
 * @property-read int $viewCount
 * @property-read int $downloadCount
 * @property-read null|int $lastViewedAt
 * @property-read bool $passwordProtected
 * @property-read null|int $expiresAt
 * @property-read int $createdAt
 * @property-read null|int $updatedAt
 */
final class SharedPage extends CalmLensObject
{
    public const STATUS_ACTIVE = 'active';
    public const STATUS_EXPIRED = 'expired';

    protected const FIELDS = [
        'sections' => [SharedPageSection::class],
        'collect' => SharedPageCollection::class,
    ];
}
