<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * @property-read array{
 *     sexual: PolicyCategorySetting, violence: PolicyCategorySetting, 'self-harm': PolicyCategorySetting,
 *     harassment: PolicyCategorySetting, hate: PolicyCategorySetting, 'criminal-activity': PolicyCategorySetting,
 *     'personal-information': PolicyCategorySetting, profanity: PolicyProfanitySetting, spam: PolicyCategorySetting,
 *     'ai-safety': PolicyCategorySetting,
 * } $categorySettings
 */
final class PolicySettings extends CalmLensObject
{
    protected const FIELDS = [
        'categorySettings' => ['*' => PolicyCategorySetting::class, 'profanity' => PolicyProfanitySetting::class],
    ];
}
