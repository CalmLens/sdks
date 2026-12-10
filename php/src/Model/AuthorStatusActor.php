<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Who last set an author's status: a `user`, an `api-key`, `automated` moderation or CalmLens
 * itself (`system`).
 *
 * @property-read self::TYPE_* $type
 * @property-read null|string $id
 */
final class AuthorStatusActor extends CalmLensObject
{
    public const TYPE_USER = 'user';
    public const TYPE_API_KEY = 'api-key';
    public const TYPE_AUTOMATED = 'automated';
    public const TYPE_SYSTEM = 'system';
}
