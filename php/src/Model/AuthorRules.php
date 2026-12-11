<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Preview. Gives authors a status automatically: an author who collects `strikes` strikes within
 * `windowDays` days becomes `status` for `durationDays` days. The default is off, with 3 strikes in
 * 30 days watching an author for 7 days.
 *
 * @property-read bool $enabled whether the rule gives statuses
 * @property-read int $strikes how many strikes within the window give the status, 1 to 100
 * @property-read int $windowDays how many days back strikes count, 1 to 365
 * @property-read self::STATUS_* $status the status the rule gives: `watched` holds the author's new
 *   uploads for human review, `suspended` suspends the author
 * @property-read int $durationDays how many days the status lasts, 1 to 365
 */
final class AuthorRules extends CalmLensObject
{
    public const STATUS_WATCHED = 'watched';
    public const STATUS_SUSPENDED = 'suspended';
}
