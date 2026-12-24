<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * @property-read bool $enabled
 * @property-read null|bool $ageEstimation
 * @property-read null|FaceRequirement $require
 */
final class FaceDetectionSetting extends CalmLensObject
{
    protected const FIELDS = [
        'require' => FaceRequirement::class,
    ];
}
