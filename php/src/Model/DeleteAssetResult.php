<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * What `assets->delete` returns.
 *
 * @property-read null|Asset $asset the asset in the trash, with its `trashedAt`, or null once it is
 *   deleted for good
 */
final class DeleteAssetResult extends CalmLensObject
{
    protected const FIELDS = [
        'asset' => Asset::class,
    ];
}
