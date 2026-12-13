<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A theme's colours for one colour scheme. Each is a hex colour such as `#5b4cf5`, or null for the
 * default.
 *
 * @property-read null|string $primary buttons, links and highlights
 * @property-read null|string $surface behind each comment, the comment box, the uploader's files and menus
 */
final class SiteThemePalette extends CalmLensObject
{
}
