<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * The bot and spam signals CalmLens recorded on an author, from `authors->listSignals`.
 *
 * @property-read list<AuthorSignal> $items the signals, newest first
 */
final class AuthorSignalList extends CalmLensObject
{
    protected const FIELDS = [
        'items' => [AuthorSignal::class],
    ];
}
