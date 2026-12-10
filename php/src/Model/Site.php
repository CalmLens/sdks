<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A website or app the project serves to its visitors: the origins its pages load from, and its
 * CalmLens Comments settings. Send `revision` back with an update to avoid overwriting another.
 *
 * @property-read string $id
 * @property-read string $projectId
 * @property-read string $name
 * @property-read list<string> $origins
 * @property-read null|string $defaultFolderId the folder uploads from the site go into when neither the
 *   uploader nor the upload names one
 * @property-read CommentSettings $comments
 * @property-read null|string $avatarUploaderId the uploader commenters' profile pictures go through;
 *   null until the site has one
 * @property-read int $createdAt
 * @property-read null|int $updatedAt
 * @property-read int $revision
 */
final class Site extends CalmLensObject
{
    protected const FIELDS = [
        'comments' => CommentSettings::class,
    ];
}
