<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Someone who comments on a site. `externalId` is your user's ID when they signed in with a
 * commenter token. Their strikes and status are on their author record (`authorId` is their `id`).
 *
 * @property-read string $id
 * @property-read string $siteId
 * @property-read null|string $externalId
 * @property-read string $name
 * @property-read null|CommenterAvatar $avatar their profile picture; null when they have none
 * @property-read null|string $email
 * @property-read bool $replyEmails
 * @property-read int $publishedComments
 * @property-read int $createdAt
 * @property-read int $lastSeenAt
 */
final class Commenter extends CalmLensObject
{
    protected const FIELDS = [
        'avatar' => CommenterAvatar::class,
    ];
}
