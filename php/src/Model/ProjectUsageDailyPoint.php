<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * One UTC day's usage for a meter.
 *
 * @property-read string $date
 * @property-read int|float $quantity
 */
final class ProjectUsageDailyPoint extends CalmLensObject {}
