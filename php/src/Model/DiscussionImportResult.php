<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * What an import did: how many posts it `imported`, how many imported before it `updated`
 * (with `update`) or `skipped`, and each post that `failed`, by its source ID, with the error code.
 *
 * @property-read int $imported
 * @property-read int $updated
 * @property-read int $skipped
 * @property-read list<DiscussionImportFailure> $failed
 */
final class DiscussionImportResult extends CalmLensObject
{
    protected const FIELDS = [
        'failed' => [DiscussionImportFailure::class],
    ];
}
