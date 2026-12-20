<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Aggregate rating summary for visible top-level rated posts on a thread.
 *
 * @property-read int $count
 * @property-read float|int $average
 * @property-read array{'1'?: int, '2'?: int, '3'?: int, '4'?: int, '5'?: int} $counts
 */
final class RatingSummary extends CalmLensObject
{
}
