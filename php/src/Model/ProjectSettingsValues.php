<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * @property-read bool $retainContent
 * @property-read bool $blockUnmoderatedAssets
 * @property-read bool $storeSensitiveMetadata
 * @property-read bool $streamingEnabled
 * @property-read self::STREAMING_MAX_RESOLUTION_* $streamingMaxResolution
 * @property-read bool $autoTaggingEnabled
 * @property-read bool $aiMediaSearchEnabled
 * @property-read int $trashRetentionDays days a deleted asset stays in the trash, where it can be
 *   restored, before it is deleted for good (0 to 365); 0 deletes assets at once
 * @property-read list<string> $origins
 * @property-read null|string $defaultFolderId
 * @property-read null|RemoteUrlRule $remoteUrlRule
 * @property-read HumanReviewSettings $humanReview
 * @property-read AuthorRules $authorRules Preview. Gives authors a status automatically when they
 *   collect enough strikes.
 * @property-read AuthorSignalRules $authorSignals Preview. What CalmLens does when an author posts
 *   like a bot.
 * @property-read self::HUMAN_CHECK_* $humanCheck
 * @property-read bool $nativeApps
 * @property-read bool $allowUploadsFromAnyOrigin
 * @property-read DiscussionSettings $discussions
 * @property-read SiteTheme $theme
 */
final class ProjectSettingsValues extends CalmLensObject
{
    public const HUMAN_CHECK_OFF = 'off';
    public const HUMAN_CHECK_INVISIBLE = 'invisible';
    public const HUMAN_CHECK_ALWAYS = 'always';

    public const STREAMING_MAX_RESOLUTION_1080P = '1080p';
    public const STREAMING_MAX_RESOLUTION_1440P = '1440p';
    public const STREAMING_MAX_RESOLUTION_2160P = '2160p';

    protected const FIELDS = [
        'remoteUrlRule' => RemoteUrlRule::class,
        'humanReview' => HumanReviewSettings::class,
        'authorRules' => AuthorRules::class,
        'authorSignals' => AuthorSignalRules::class,
        'discussions' => DiscussionSettings::class,
        'theme' => SiteTheme::class,
    ];
}
