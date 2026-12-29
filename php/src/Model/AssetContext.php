<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * What CalmLens used to read the content: your description of it, and the earlier posts in its conversation.
 *
 * @property-read string|null $description what the content is and where it appears, in your words; absent when none was sent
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
