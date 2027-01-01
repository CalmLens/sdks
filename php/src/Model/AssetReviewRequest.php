<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * An asset's review in the project's human review queue, as `assets->requestReview` returns it:
 * a new `reported` review, or the one already waiting for the asset.
 *
 * @property-read string $id
 * @property-read string $assetId
 * @property-read self::REASON_* $reason
 * @property-read self::STATUS_* $status
 * @property-read null|string $note
 * @property-read int $createdAt
 */
final class AssetReviewRequest extends CalmLensObject
{
    public const REASON_SAMPLED = 'sampled';
    public const REASON_UNCERTAIN = 'uncertain';
    public const REASON_REPORTED = 'reported';
    public const REASON_HELD = 'held';
    /** The policy sends content like it for review. */
    public const REASON_POLICY = 'policy';
    public const STATUS_PENDING = 'pending';
    public const STATUS_COMPLETED = 'completed';
}
