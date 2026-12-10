<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * @property-read list<Uploader> $uploaders
 */
final class EnsuredUploaders extends CalmLensObject
{
    protected const FIELDS = [
        'uploaders' => [Uploader::class],
    ];
}
