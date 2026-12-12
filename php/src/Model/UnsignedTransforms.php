<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * The transform options a delivery URL may carry without a signature: these widths and heights,
 * any `dpr` of 1, 2 or 3, and any `format`. Other options, such as `fit` or `quality`, need a URL
 * signed with one of the project's API keys, or a lens.
 *
 * @property-read list<int> $widths the widths in pixels, before `dpr`, an unsigned URL may ask for
 * @property-read list<int> $heights the heights in pixels, before `dpr`, an unsigned URL may ask for
 */
final class UnsignedTransforms extends CalmLensObject
{
}
