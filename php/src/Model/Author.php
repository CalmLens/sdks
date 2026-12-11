<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * The project's record of an `authorId` its uploads name: when CalmLens first and last saw them,
 * their strikes (uploads whose current decision blocks or purges them) and their status. A status
 * with a `statusUntil` ends at that time. A reader of hosted Comments is an author too, with a
 * `profile`.
 *
 * @property-read string $authorId
 * @property-read self::STATUS_* $status
 * @property-read null|int $statusUntil
 * @property-read null|string $statusReason
 * @property-read null|AuthorStatusActor $statusActor
 * @property-read null|int $statusChangedAt
 * @property-read int $strikes
 * @property-read null|int $lastStrikeAt
 * @property-read int $firstSeenAt
 * @property-read int $lastSeenAt
 * @property-read int $revision
 * @property-read null|AuthorSiteActivity $site the author's activity on one site, when listed for that site
 * @property-read null|AuthorProfile $profile a reader's hosted Comments profile; null for an author only uploads name
 */
final class Author extends CalmLensObject
{
    public const STATUS_ACTIVE = 'active';
    public const STATUS_WATCHED = 'watched';
    public const STATUS_SUSPENDED = 'suspended';
    public const STATUS_BANNED = 'banned';

    protected const FIELDS = [
        'statusActor' => AuthorStatusActor::class,
        'site' => AuthorSiteActivity::class,
        'profile' => AuthorProfile::class,
    ];
}
