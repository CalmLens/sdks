<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Everything CalmLens holds about an author: their record and profile, and their discussion posts
 * (oldest first) and likes.
 *
 * @property-read Author $author
 * @property-read list<ExportedPost> $posts
 * @property-read list<ExportedLike> $likes
 */
final class AuthorExport extends CalmLensObject
{
    protected const FIELDS = [
        'author' => Author::class,
        'posts' => [ExportedPost::class],
        'likes' => [ExportedLike::class],
    ];
}
