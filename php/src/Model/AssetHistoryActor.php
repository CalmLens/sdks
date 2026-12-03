<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Who did what an asset history entry records: a `user` (or an assistant acting for one), an
 * `api-key`, `automated` moderation or CalmLens itself (`system`), with their name as it was then.
 *
 * @property-read self::TYPE_* $type
 * @property-read null|string $id
 * @property-read null|string $name
 */
final class AssetHistoryActor extends CalmLensObject
{
    public const TYPE_USER = 'user';
    public const TYPE_API_KEY = 'api-key';
    public const TYPE_AUTOMATED = 'automated';
    public const TYPE_SYSTEM = 'system';
}
