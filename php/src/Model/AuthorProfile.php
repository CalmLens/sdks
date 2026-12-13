<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * The profile hosted Comments keeps for a reader: the project they comment on, their display name,
 * picture and reply-email setting. `externalId` is your user's ID when they signed in with a
 * commenter token.
 *
 * @property-read string $projectId
 * @property-read null|string $externalId
 * @property-read string $name
 * @property-read null|AuthorAvatar $avatar their profile picture; null when they have none
 * @property-read null|string $email
 * @property-read bool $replyEmails
 * @property-read int $publishedComments
 * @property-read int $createdAt
 */
final class AuthorProfile extends CalmLensObject
{
    protected const FIELDS = [
        'avatar' => AuthorAvatar::class,
    ];
}
