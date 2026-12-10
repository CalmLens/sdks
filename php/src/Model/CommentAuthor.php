<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Who wrote a comment: their commenter `id`, with an empty `name` once they are erased.
 *
 * @property-read string $id
 * @property-read string $name
 * @property-read null|string $avatarUrl
 */
final class CommentAuthor extends CalmLensObject
{
}
