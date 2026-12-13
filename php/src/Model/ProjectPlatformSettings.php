<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Project settings for browser origins, native apps, discussions and uploaders.
 *
 * @property-read string $projectId
 * @property-read list<string> $origins
 * @property-read null|string $defaultFolderId the folder uploads from the project go into when neither the
 *   uploader nor the upload names one
 * @property-read self::HUMAN_CHECK_* $humanCheck how the project checks visitors are people before they
 *   post or start an upload through one of its uploaders: `off`, `invisible` (runs in the
 *   background and asks for a click only when needed) or `always`. Server uploads with an API key are
 *   never checked.
 * @property-read bool $nativeApps whether the project's native and React Native apps, which send no
 *   `Origin`, may upload and post
 * @property-read DiscussionSettings $discussions
 * @property-read SiteTheme $theme how the project's discussions and uploaders look
 * @property-read null|string $avatarUploaderId the uploader authors' profile pictures go through;
 *   null until the project has one
 * @property-read null|string $attachmentUploaderId the uploader authors' post attachments go
 *   through; null until `discussions.attachments` is first turned on
 * @property-read int $createdAt
 * @property-read null|int $updatedAt
 * @property-read int $revision
 */
final class ProjectPlatformSettings extends CalmLensObject
{
    public const HUMAN_CHECK_OFF = 'off';
    public const HUMAN_CHECK_INVISIBLE = 'invisible';
    public const HUMAN_CHECK_ALWAYS = 'always';

    protected const FIELDS = [
        'discussions' => DiscussionSettings::class,
        'theme' => SiteTheme::class,
    ];
}
