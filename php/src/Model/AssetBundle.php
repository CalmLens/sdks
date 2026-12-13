<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A bundle's state: `open` while it takes sub-assets, `completed` once `assets->completeBundle` closed it
 * for its decision, or `expired` when it wasn't completed in time.
 *
 * @property-read self::STATUS_* $status
 * @property-read int $expiresAt when an open bundle expires, in milliseconds since the Unix epoch
 */
final class AssetBundle extends CalmLensObject
{
    public const STATUS_OPEN = 'open';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_EXPIRED = 'expired';
}
