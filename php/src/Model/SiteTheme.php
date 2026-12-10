<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * How a site's comments and uploaders look. Each value left null keeps the default; the widgets work
 * out text and border colours from these so they always read clearly.
 *
 * @property-read self::COLOR_SCHEME_* $colorScheme
 * @property-read null|string $primary
 * @property-read null|string $background
 * @property-read null|string $surface
 * @property-read null|int $radius
 * @property-read null|string $fontFamily
 */
final class SiteTheme extends CalmLensObject
{
    public const COLOR_SCHEME_AUTO = 'auto';
    public const COLOR_SCHEME_LIGHT = 'light';
    public const COLOR_SCHEME_DARK = 'dark';
}
