<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * An author's status when an upload that named them arrived. A status with a `statusUntil` ends at
 * that time.
 *
 * @property-read Author::STATUS_* $status
 * @property-read null|int $statusUntil
 */
final class UploadAuthor extends CalmLensObject
{
}
