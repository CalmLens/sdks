<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * An asset's moderation: the `decision` in force, who made it (`decidedBy`), the automated
 * decision (`automated`), the latest reviewer's decision that applied (`review`) and its `history`.
 * `flaggedCategories` are the categories the decision in force applies for: the reviewer's when a
 * reviewer's decision is in force, otherwise `automated->flaggedCategories`.
 *
 * @property-read null|self::DECISION_* $decision
 * @property-read list<AssetHistoryEntry> $history
 * @property-read null|self::DECIDED_BY_* $decidedBy
 * @property-read list<Category::*> $flaggedCategories
 * @property-read bool $masked whether strong swear words are hidden from the people it is shown to; `content->maskedText` has them replaced
 * @property-read null|AutomatedModeration $automated
 * @property-read null|ReviewDecision $review
 * @property-read null|PendingReview $pendingReview
 * @property-read list<RegionRestriction> $regions
 * @property-read null|RawModeration $raw
 * @property-read null|ModerationTimeline $timeline
 */
final class Moderation extends CalmLensObject
{
    public const DECISION_ALLOWED = 'allowed';
    public const DECISION_LIMITED = 'limited';
    public const DECISION_AGE_RESTRICTED = 'age-restricted';
    public const DECISION_BLOCKED = 'blocked';
    public const DECISION_PURGED = 'purged';

    public const DECIDED_BY_AUTOMATED = 'automated';
    public const DECIDED_BY_REVIEWER = 'reviewer';

    protected const FIELDS = [
        'history' => [AssetHistoryEntry::class],
        'automated' => AutomatedModeration::class,
        'review' => ReviewDecision::class,
        'pendingReview' => PendingReview::class,
        'regions' => [RegionRestriction::class],
        'raw' => RawModeration::class,
        'timeline' => ModerationTimeline::class,
    ];
}
