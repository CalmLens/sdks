<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Project usage totals and daily counts over the requested period.
 *
 * @property-read string $projectId
 * @property-read ProjectUsagePeriod $period
 * @property-read int|float $updatedAt
 * @property-read list<ProjectUsageMeter> $meters
 */
final class ProjectUsage extends CalmLensObject
{
    protected const FIELDS = [
        'period' => ProjectUsagePeriod::class,
        'meters' => [ProjectUsageMeter::class],
    ];
}
