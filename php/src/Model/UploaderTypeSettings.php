<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * An uploader's settings for one file type. One left out uses the uploader's own.
 *
 * @property-read null|int $maxSizeInBytes
 */
final class UploaderTypeSettings extends CalmLensObject
{
}
