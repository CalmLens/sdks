<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Everything CalmLens holds about an author: their record and profile, and a reader's comments
 * (oldest first) and likes.
 *
 * @property-read Author $author
 * @property-read list<ExportedComment> $comments
 * @property-read list<ExportedLike> $likes
 */
final class AuthorExport extends CalmLensObject
{
    protected const FIELDS = [
        'author' => Author::class,
        'comments' => [ExportedComment::class],
        'likes' => [ExportedLike::class],
    ];
}
