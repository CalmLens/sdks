<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A page's discussion on a project, found by its `key`. `premoderation` overrides the project's when set.
 *
 * @property-read string $id
 * @property-read string $projectId
 * @property-read string $namespace
 * @property-read string $key
 * @property-read null|string $url
 * @property-read null|string $title
 * @property-read self::STATUS_* $status
 * @property-read null|DiscussionSettings::PREMODERATION_* $premoderation
 * @property-read int $postCount
 * @property-read RatingSummary $ratingSummary
 * @property-read int $createdAt
 * @property-read null|int $lastPostAt
 * @property-read int $revision
 */
final class DiscussionThread extends CalmLensObject
{
    public const STATUS_OPEN = 'open';
    public const STATUS_CLOSED = 'closed';

    protected const FIELDS = [
        'ratingSummary' => RatingSummary::class,
    ];
}
