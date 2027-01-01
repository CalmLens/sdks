<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * @property-read int $requestedAt
 * @property-read self::REASON_* $reason
 * @property-read list<Category::*> $uncertainCategories
 */
final class PendingReview extends CalmLensObject
{
    public const REASON_SAMPLED = 'sampled';
    public const REASON_UNCERTAIN = 'uncertain';
    public const REASON_REPORTED = 'reported';
    public const REASON_HELD = 'held';
    /** The policy sends content like it for review. */
    public const REASON_POLICY = 'policy';
}
