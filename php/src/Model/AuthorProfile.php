<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * The profile hosted Comments keeps for an author: their display name, picture and reply-email
 * setting.
 *
 * @property-read string $name
 * @property-read null|AuthorAvatar $avatar their profile picture; null when they have none
 * @property-read null|string $email
 * @property-read bool $replyEmails
 * @property-read int $publishedPosts
 * @property-read int $createdAt
 */
final class AuthorProfile extends CalmLensObject
{
    protected const FIELDS = [
        'avatar' => AuthorAvatar::class,
    ];
}
