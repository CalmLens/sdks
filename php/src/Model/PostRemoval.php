<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Why a person removed a post, as their decision recorded it.
 *
 * @property-read null|self::REASON_* $reason
 * @property-read list<Category::*> $categories the categories the decision said the post breaks
 * @property-read null|string $note
 */
final class PostRemoval extends CalmLensObject
{
    public const REASON_FAKE = 'fake';
    public const REASON_OFF_TOPIC = 'off-topic';
    public const REASON_DUPLICATE = 'duplicate';
    public const REASON_MISLEADING = 'misleading';
    public const REASON_LEGAL = 'legal';
    public const REASON_OTHER = 'other';
}
