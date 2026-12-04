<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * What automated moderation decided for an asset (`moderation->automated`): its `decision`, what
 * made it (`source`, with the mandatory `rule` when the source is `mandatory-rule`), the `policy`
 * as it was then, each category's score and action (`categories`) and the categories it applies
 * for (`flaggedCategories`). A reviewer's decision that applies later takes precedence in
 * `moderation->decision`.
 *
 * @property-read self::DECISION_* $decision
 * @property-read null|self::SOURCE_* $source
 * @property-read null|ModerationPolicy $policy
 * @property-read null|string $rule
 * @property-read null|bool $explanationComplete
 * @property-read null|array<Category::*, CategoryModeration> $categories
 * @property-read list<Category::*> $flaggedCategories
 */
final class AutomatedModeration extends CalmLensObject
{
    public const DECISION_ALLOWED = 'allowed';
    public const DECISION_LIMITED = 'limited';
    public const DECISION_AGE_RESTRICTED = 'age-restricted';
    public const DECISION_BLOCKED = 'blocked';
    public const DECISION_PURGED = 'purged';

    public const SOURCE_POLICY = 'policy';
    public const SOURCE_CHILDREN = 'children';
    public const SOURCE_HASH_LIST = 'hash-list';
    public const SOURCE_MANDATORY_RULE = 'mandatory-rule';

    protected const FIELDS = [
        'policy' => ModerationPolicy::class,
        'categories' => ['*' => CategoryModeration::class],
    ];
}
