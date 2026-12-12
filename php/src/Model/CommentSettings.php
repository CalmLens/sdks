<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A site's CalmLens Comments settings: whether comments are on, how commenters sign in, which
 * comments wait for a moderator, their order and how the widget looks.
 *
 * @property-read bool $enabled
 * @property-read CommentSignIn $signIn
 * @property-read self::PREMODERATION_* $premoderation
 * @property-read int $newCommenterComments
 * @property-read self::SORT_* $sort
 * @property-read bool $reactions
 * @property-read bool $replyEmails
 * @property-read bool $avatarUploads whether commenters can upload their own profile picture
 * @property-read bool $attachments whether readers can attach pictures and videos to their comments,
 *     up to 4 each; turning it on creates the site's attachment uploader
 * @property-read null|int $closeAfterDays
 * @property-read bool $branding whether the widget shows a "Comments by CalmLens" link under the
 *     thread; turning it off needs a payment method in the organisation's billing
 */
final class CommentSettings extends CalmLensObject
{
    public const PREMODERATION_OFF = 'off';
    public const PREMODERATION_NEW_COMMENTERS = 'new-commenters';
    public const PREMODERATION_ALL = 'all';
    public const SORT_NEWEST = 'newest';
    public const SORT_OLDEST = 'oldest';
    public const SORT_TOP = 'top';

    protected const FIELDS = [
        'signIn' => CommentSignIn::class,
    ];
}
