<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A site's CalmLens Discussions settings: whether discussions are on, how authors sign in, which
 * posts wait for a moderator, their order and how the widget looks.
 *
 * @property-read bool $enabled
 * @property-read DiscussionSignIn $signIn
 * @property-read self::PREMODERATION_* $premoderation
 * @property-read int $newAuthorPosts
 * @property-read self::SORT_* $sort
 * @property-read bool $reactions
 * @property-read bool $replyEmails
 * @property-read bool $avatarUploads whether authors can upload their own profile picture
 * @property-read bool $attachments whether readers can attach pictures and videos to their posts,
 *     up to 4 each; turning it on creates the site's attachment uploader
 * @property-read null|int $closeAfterDays
 * @property-read bool $branding whether the widget shows a "Comments by CalmLens" link under the
 *     thread; turning it off needs a payment method in the organisation's billing
 */
final class DiscussionSettings extends CalmLensObject
{
    public const PREMODERATION_OFF = 'off';
    public const PREMODERATION_NEW_AUTHORS = 'new-authors';
    public const PREMODERATION_ALL = 'all';
    public const SORT_NEWEST = 'newest';
    public const SORT_OLDEST = 'oldest';
    public const SORT_TOP = 'top';

    protected const FIELDS = [
        'signIn' => DiscussionSignIn::class,
    ];
}
