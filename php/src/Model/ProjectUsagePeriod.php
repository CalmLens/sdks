<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * The billing period or year covered by a usage summary.
 *
 * @property-read 'month'|'year' $kind
 * @property-read int|float $start
 * @property-read int|float $end
 */
final class ProjectUsagePeriod extends CalmLensObject {}
