<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Something that happened to an asset's moderation, as `type` says: the automated decision
 * (`moderated`), joining the human review queue (`review-requested`), a report (`reported`), a
 * reviewer's decision (`decided`) or its content being deleted (`content-removed`). Each type has
 * its own fields; the others read as null.
 *
 * - `moderated`: `decision`, `source` and the `categories` that decided it.
 * - `review-requested`: `reviewId`, `reason` (`sampled`, `uncertain`, `reported`, `held`, or
 *   `policy` when the policy sends content like it for review) and `uncertainCategories`.
 * - `reported`: `reviewId`, `note` and your `reporterId`.
 * - `decided`: `decision`, `previousDecision`, whether it was `applied`, `note`, the reviewer's
 *   `categories` and `reason` (when they gave one), `reviewId` and `appealId`.
 * - `content-removed`: `reason` (`policy` for a purge, or `requested`).
 *
 * @property-read self::TYPE_* $type
 * @property-read int $at
 * @property-read AssetHistoryActor $actor
 * @property-read null|self::DECISION_* $decision
 * @property-read null|self::DECISION_* $previousDecision
 * @property-read null|self::SOURCE_* $source
 * @property-read null|list<Category::*> $categories
 * @property-read null|string $reviewId
 * @property-read null|self::REASON_* $reason
 * @property-read null|list<Category::*> $uncertainCategories
 * @property-read null|string $note
 * @property-read null|string $reporterId
 * @property-read null|bool $applied
 * @property-read null|string $appealId
 */
final class AssetHistoryEntry extends CalmLensObject
{
    public const TYPE_MODERATED = 'moderated';
    public const TYPE_REVIEW_REQUESTED = 'review-requested';
    public const TYPE_REPORTED = 'reported';
    public const TYPE_DECIDED = 'decided';
    public const TYPE_CONTENT_REMOVED = 'content-removed';
    public const DECISION_ALLOWED = 'allowed';
    public const DECISION_LIMITED = 'limited';
    public const DECISION_AGE_RESTRICTED = 'age-restricted';
    public const DECISION_BLOCKED = 'blocked';
    public const DECISION_PURGED = 'purged';
    public const SOURCE_POLICY = 'policy';
    public const SOURCE_CHILDREN = 'children';
    public const SOURCE_HASH_LIST = 'hash-list';
    public const SOURCE_MANDATORY_RULE = 'mandatory-rule';
    public const REASON_SAMPLED = 'sampled';
    public const REASON_UNCERTAIN = 'uncertain';
    public const REASON_REPORTED = 'reported';
    public const REASON_HELD = 'held';
    public const REASON_POLICY = 'policy';
    public const REASON_REQUESTED = 'requested';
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
