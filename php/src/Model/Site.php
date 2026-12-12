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
 * @property-read self::HUMAN_CHECK_* $humanCheck how the site checks visitors are people before they
 *   post a comment or start an upload through one of its uploaders: `off`, `invisible` (runs in the
 *   background and asks for a click only when needed) or `always`. Server uploads with an API key are
 *   never checked.
 * @property-read bool $nativeApps whether the site's native and React Native apps, which send no
 *   `Origin`, may upload and comment
 * @property-read CommentSettings $comments
 * @property-read SiteTheme $theme how the site's comments and uploaders look
 * @property-read null|string $avatarUploaderId the uploader commenters' profile pictures go through;
 *   null until the site has one
 * @property-read null|string $attachmentUploaderId the uploader readers' comment attachments go
 *   through; null until `comments.attachments` is first turned on
 * @property-read int $createdAt
 * @property-read null|int $updatedAt
 * @property-read int $revision
 */
final class Site extends CalmLensObject
{
    public const HUMAN_CHECK_OFF = 'off';
    public const HUMAN_CHECK_INVISIBLE = 'invisible';
    public const HUMAN_CHECK_ALWAYS = 'always';

    protected const FIELDS = [
        'comments' => CommentSettings::class,
        'theme' => SiteTheme::class,
    ];
}
