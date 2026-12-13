<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A page's comments on a project, found by its `key`. `premoderation` overrides the project's when set.
 *
 * @property-read string $id
 * @property-read string $projectId
 * @property-read string $namespace
 * @property-read string $key
 * @property-read null|string $url
 * @property-read null|string $title
 * @property-read self::STATUS_* $status
 * @property-read null|CommentSettings::PREMODERATION_* $premoderation
 * @property-read int $commentCount
 * @property-read int $createdAt
 * @property-read null|int $lastCommentAt
 * @property-read int $revision
 */
final class CommentThread extends CalmLensObject
{
    public const STATUS_OPEN = 'open';
    public const STATUS_CLOSED = 'closed';
}
