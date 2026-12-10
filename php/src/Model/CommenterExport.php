<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Everything CalmLens Comments holds about a commenter: their details, their comments (oldest
 * first) and their likes.
 *
 * @property-read Commenter $commenter
 * @property-read list<CommenterExportComment> $comments
 * @property-read list<CommenterExportLike> $likes
 */
final class CommenterExport extends CalmLensObject
{
    protected const FIELDS = [
        'commenter' => Commenter::class,
        'comments' => [CommenterExportComment::class],
        'likes' => [CommenterExportLike::class],
    ];
}
