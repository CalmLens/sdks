<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * @property-read bool $enabled
 * @property-read null|self::MAX_RESOLUTION_* $maxResolution
 */
final class StreamingFeatureSetting extends CalmLensObject
{
    public const MAX_RESOLUTION_1080P = '1080p';
    public const MAX_RESOLUTION_1440P = '1440p';
    public const MAX_RESOLUTION_2160P = '2160p';
}
