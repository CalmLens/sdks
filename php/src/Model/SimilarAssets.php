<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Assets like a given one, from `assets->findSimilar`.
 *
 * @property-read self::MODE_* $mode how the assets were compared
 * @property-read list<SimilarAsset> $items the closest assets, closest first
 * @property-read self::STATUS_* $status whether the asset could be compared
 */
final class SimilarAssets extends CalmLensObject
{
    public const MODE_SIMILAR = 'similar';
    public const MODE_DUPLICATES = 'duplicates';

    public const STATUS_READY = 'ready';
    public const STATUS_INDEXING = 'indexing';
    public const STATUS_NOT_SUPPORTED = 'not-supported';
    public const STATUS_UNAVAILABLE = 'unavailable';

    protected const FIELDS = [
        'items' => [SimilarAsset::class],
    ];
}
