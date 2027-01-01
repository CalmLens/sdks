<?php

declare(strict_types=1);

namespace CalmLens\Model;

/**
 * What a policy does with profanity.
 *
 * @property-read list<PolicyRule> $allowances
 * @property-read list<PolicyRule> $restrictions
 * @property-read self::ACTION_* $action
 * @property-read null|bool $review whether content also joins the human review queue when the category's own action applies, whatever the action does with it meanwhile
 * @property-read null|bool $mask whether strong swear words in text are hidden from the people it is shown to
 */
final class PolicyProfanitySetting extends PolicyCategorySetting
{
}
