<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A project's settings, with its `revision` and managed system uploader IDs.
 *
 * @property-read string $projectId
 * @property-read int $revision
 * @property-read ProjectSettingsValues $settings
 * @property-read null|string $avatarUploaderId
 * @property-read null|string $attachmentUploaderId
 */
final class ProjectSettingsResource extends CalmLensObject
{
    protected const FIELDS = [
        'settings' => ProjectSettingsValues::class,
    ];
}
