<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * The latest reviewer's decision that applied to an asset (`moderation->review`), copied from its
 * `decided` history entry. `appealId` is set when the decision settled an appeal.
 *
 * @property-read self::DECISION_* $decision
 * @property-read list<Category::*> $categories
 * @property-read null|self::REASON_* $reason why, when the reviewer gave a reason
 * @property-read null|string $note
 * @property-read int $at
 * @property-read AssetHistoryActor $actor
 * @property-read null|string $reviewId
 * @property-read null|string $appealId
 */
final class ReviewDecision extends CalmLensObject
{
    public const DECISION_ALLOWED = 'allowed';
    public const DECISION_LIMITED = 'limited';
    public const DECISION_AGE_RESTRICTED = 'age-restricted';
    public const DECISION_BLOCKED = 'blocked';
    public const DECISION_PURGED = 'purged';
    public const REASON_FAKE = 'fake';
    public const REASON_OFF_TOPIC = 'off-topic';
    public const REASON_DUPLICATE = 'duplicate';
    public const REASON_MISLEADING = 'misleading';
    public const REASON_LEGAL = 'legal';
    public const REASON_OTHER = 'other';

    protected const FIELDS = [
        'actor' => AssetHistoryActor::class,
    ];
}
