<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * An asset like the given one.
 *
 * @property-read Asset $asset
 * @property-read null|int|float $score how alike the two are in `similar` mode, higher meaning
 *   closer; null in `duplicates` mode
 * @property-read null|int $distance how many of the 256 bits of the two perceptual hashes differ in
 *   `duplicates` mode, 0 for the same picture; null in `similar` mode
 */
final class SimilarAsset extends CalmLensObject
{
    protected const FIELDS = [
        'asset' => Asset::class,
    ];
}
