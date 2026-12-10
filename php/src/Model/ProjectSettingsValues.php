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
 * @property-read null|RemoteUrlRule $remoteUrlRule
 * @property-read HumanReviewSettings $humanReview
 */
final class ProjectSettingsValues extends CalmLensObject
{
    protected const FIELDS = [
        'remoteUrlRule' => RemoteUrlRule::class,
        'humanReview' => HumanReviewSettings::class,
    ];
}
