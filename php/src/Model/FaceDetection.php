<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * @property-read self::STATUS_* $status
 * @property-read null|list<DetectedFace> $faces
 * @property-read null|self::REASON_* $reason
 * @property-read null|self::REQUIREMENT_* $requirement whether the upload's face rule was met; null without one
 * @property-read null|self::UNMET_REASON_* $unmetReason why the rule was not met
 */
final class FaceDetection extends CalmLensObject
{
    public const STATUS_EVALUATED = 'evaluated';
    public const STATUS_NOT_EVALUATED = 'not-evaluated';

    public const REASON_NOT_SUPPORTED = 'not-supported';
    public const REASON_UNAVAILABLE = 'unavailable';
    public const REASON_IN_CHILDREN = 'in-children';

    public const REQUIREMENT_MET = 'met';
    public const REQUIREMENT_NOT_MET = 'not-met';

    public const UNMET_REASON_TOO_FEW = 'too-few';
    public const UNMET_REASON_TOO_MANY = 'too-many';
    public const UNMET_REASON_NOT_EVALUATED = 'not-evaluated';

    protected const FIELDS = [
        'faces' => [DetectedFace::class],
    ];
}
