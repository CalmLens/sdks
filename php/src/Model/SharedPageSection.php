<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A folder, or chosen assets, that a shared page shows. `folderId` is `null` for chosen assets, and
 * `assetIds` for a folder. A `title` of `null` goes by the folder's name, or shows none.
 *
 * @property-read null|string $title
 * @property-read null|string $folderId
 * @property-read bool $includeSubfolders
 * @property-read null|list<string> $assetIds
 */
final class SharedPageSection extends CalmLensObject
{
}
