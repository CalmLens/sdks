<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * How a site's comments and uploaders look. Each value left null keeps the default; the widgets work
 * out text and border colours from these so they always read clearly. The widgets draw no background
 * of their own.
 *
 * @property-read self::COLOR_SCHEME_* $colorScheme which palette readers see: `light`, `dark`, or
 *   `auto` to follow the page and the visitor's system setting
 * @property-read SiteThemePalette $light colours in light mode
 * @property-read SiteThemePalette $dark colours in dark mode
 * @property-read null|int $radius
 * @property-read null|string $fontFamily
 */
final class SiteTheme extends CalmLensObject
{
    public const COLOR_SCHEME_AUTO = 'auto';
    public const COLOR_SCHEME_LIGHT = 'light';
    public const COLOR_SCHEME_DARK = 'dark';

    protected const FIELDS = [
        'light' => SiteThemePalette::class,
        'dark' => SiteThemePalette::class,
    ];
}
