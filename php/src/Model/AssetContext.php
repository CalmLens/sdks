<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * The earlier posts CalmLens used to judge a reply.
 *
 * @property-read list<ContextItem> $items the references CalmLens used, oldest first
 * @property-read list<ContextItem>|null $missingItems references to assets the project doesn't have,
 *   which counted for nothing; absent when there are none
 */
final class AssetContext extends CalmLensObject
{
    protected const FIELDS = [
        'items' => [ContextItem::class],
        'missingItems' => [ContextItem::class],
    ];
}
