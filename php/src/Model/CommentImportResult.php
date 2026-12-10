<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * What an import did: how many comments it `imported`, how many it `skipped` as imported before,
 * and each comment that `failed`, by its source ID, with the error code.
 *
 * @property-read int $imported
 * @property-read int $skipped
 * @property-read list<CommentImportFailure> $failed
 */
final class CommentImportResult extends CalmLensObject
{
    protected const FIELDS = [
        'failed' => [CommentImportFailure::class],
    ];
}
