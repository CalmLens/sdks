<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * How many faces an uploaded image needs to be delivered: `min`, `max` or both.
 *
 * @property-read null|int $min
 * @property-read null|int $max
 * @property-read null|self::IF_NOT_EVALUATED_* $ifNotEvaluated
 */
final class FaceRequirement extends CalmLensObject
{
    public const IF_NOT_EVALUATED_REFUSE = 'refuse';
    public const IF_NOT_EVALUATED_ACCEPT = 'accept';
}
