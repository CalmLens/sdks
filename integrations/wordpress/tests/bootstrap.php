<?php

// The plugin's logic runs without WordPress; the classes that call WordPress are loaded but not run.
define('ABSPATH', __DIR__ . '/');

require __DIR__ . '/../vendor/autoload.php';

/** As WordPress defines it, for the import's text. */
function wp_strip_all_tags(string $text): string
{
    return trim(strip_tags((string) preg_replace('@<(script|style)[^>]*?>.*?</\\1>@si', '', $text)));
}
