<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * @property-read bool $retainContent
 * @property-read bool $blockUnmoderatedAssets
 * @property-read bool $storeSensitiveMetadata
 * @property-read bool $streamingEnabled
 * @property-read bool $autoTaggingEnabled
 * @property-read bool $aiMediaSearchEnabled
 * @property-read int $trashRetentionDays days a deleted asset stays in the trash, where it can be
 *   restored, before it is deleted for good (0 to 365); 0 deletes assets at once
 * @property-read null|RemoteUrlRule $remoteUrlRule
 * @property-read UnsignedTransforms $unsignedTransforms the widths and heights a delivery URL may
 *   ask for without a signature; by default the widths 320, 640, 960, 1280, 1920 and 2560 and no heights
 * @property-read HumanReviewSettings $humanReview
 * @property-read AuthorRules $authorRules Preview. Gives authors a status automatically when they
 *   collect enough strikes.
 * @property-read AuthorSignalRules $authorSignals Preview. What CalmLens does when an author posts
 *   like a bot.
 */
final class ProjectSettingsValues extends CalmLensObject
{
    protected const FIELDS = [
        'remoteUrlRule' => RemoteUrlRule::class,
        'unsignedTransforms' => UnsignedTransforms::class,
        'humanReview' => HumanReviewSettings::class,
        'authorRules' => AuthorRules::class,
        'authorSignals' => AuthorSignalRules::class,
    ];
}
