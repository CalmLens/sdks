<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A post on a project's thread, in any status: `published`, `limited` (shown below published
 * posts), `pending`, `removed` (by moderation or a moderator, as `removedBy` says) or `deleted`.
 *
 * @property-read string $id
 * @property-read string $projectId
 * @property-read string $threadId
 * @property-read null|string $parentId
 * @property-read int $depth
 * @property-read PostAuthor $author
 * @property-read string $body
 * @property-read null|string $maskedBody the text other people read when the policy hides swear words: show it
 *     instead of `body` to everyone but the author. Null when nothing in the post is masked.
 * @property-read null|string $title
 * @property-read null|string $maskedTitle the title other people read, like `maskedBody`
 * @property-read null|int $rating
 * @property-read bool $verified
 * @property-read list<PostAttachment> $attachments its pictures and videos, moderated with its text as one bundle
 * @property-read self::STATUS_* $status
 * @property-read null|self::REMOVED_BY_* $removedBy
 * @property-read null|PostRemoval $removal why, for a post a person or API key removed
 * @property-read null|string $assetId
 * @property-read bool $featured
 * @property-read int $likes
 * @property-read int $replyCount
 * @property-read self::SOURCE_* $source
 * @property-read int $createdAt
 * @property-read null|int $editedAt
 * @property-read int $revision
 */
final class DiscussionPost extends CalmLensObject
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
        'author' => PostAuthor::class,
        'removal' => PostRemoval::class,
        'attachments' => [PostAttachment::class],
    ];
}
