<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Who wrote a post: their `authorId`, with an empty `name` once they are erased.
 *
 * @property-read string $authorId
 * @property-read string $name
 * @property-read null|string $avatarUrl
 */
final class PostAuthor extends CalmLensObject
{
}
