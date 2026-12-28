<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Where the files people send through a shared page go: `folderId`, or the project's root when it is
 * `null`. They stay private, unless they go into a folder the page shows. `lastFileAt` is `null`
 * until a file arrives.
 *
 * @property-read null|string $folderId
 * @property-read int $fileCount
 * @property-read null|int $lastFileAt
 */
final class SharedPageCollection extends CalmLensObject
{
}
