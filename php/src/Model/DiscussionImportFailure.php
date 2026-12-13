<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A post an import couldn't import: its source `id` and the error `code`, such as
 * `post/parent-not-found`.
 *
 * @property-read string $id
 * @property-read string $code
 */
final class DiscussionImportFailure extends CalmLensObject
{
}
