<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A comment on a project's thread, in any status: `published`, `limited` (shown below published
 * comments), `pending`, `removed` (by moderation or a moderator, as `removedBy` says) or `deleted`.
 *
 * @property-read string $id
 * @property-read string $projectId
 * @property-read string $threadId
 * @property-read null|string $parentId
 * @property-read int $depth
 * @property-read CommentAuthor $author
 * @property-read string $body
 * @property-read list<CommentAttachment> $attachments its pictures and videos, moderated with its text as one bundle
 * @property-read self::STATUS_* $status
 * @property-read null|self::REMOVED_BY_* $removedBy
 * @property-read null|string $assetId
 * @property-read bool $featured
 * @property-read int $likes
 * @property-read int $replyCount
 * @property-read self::SOURCE_* $source
 * @property-read int $createdAt
 * @property-read null|int $editedAt
 */
final class Comment extends CalmLensObject
{
    public const STATUS_PUBLISHED = 'published';
    public const STATUS_LIMITED = 'limited';
    public const STATUS_PENDING = 'pending';
    public const STATUS_REMOVED = 'removed';
    public const STATUS_DELETED = 'deleted';
    public const REMOVED_BY_MODERATION = 'moderation';
    public const REMOVED_BY_MODERATOR = 'moderator';
    public const SOURCE_POSTED = 'posted';
    public const SOURCE_IMPORTED = 'imported';

    protected const FIELDS = [
        'author' => CommentAuthor::class,
        'attachments' => [CommentAttachment::class],
    ];
}
