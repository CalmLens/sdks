<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * One of an exported author's comments, with its thread's key and URL.
 *
 * @property-read string $id
 * @property-read string $threadNamespace
 * @property-read string $threadKey
 * @property-read null|string $threadUrl
 * @property-read null|string $parentId
 * @property-read string $body
 * @property-read list<CommentAttachment> $attachments its pictures and videos, moderated with its text as one bundle
 * @property-read Comment::STATUS_* $status
 * @property-read int $createdAt
 * @property-read null|int $editedAt
 */
final class ExportedComment extends CalmLensObject
{
    protected const FIELDS = [
        'attachments' => [CommentAttachment::class],
    ];
}
