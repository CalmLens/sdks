<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * An author's activity on one site: their strikes there and when CalmLens first and last saw them on it.
 *
 * @property-read string $siteId
 * @property-read int $strikes
 * @property-read int $firstSeenAt
 * @property-read int $lastSeenAt
 */
final class AuthorSiteActivity extends CalmLensObject
{
}
