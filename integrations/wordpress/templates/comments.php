<?php
/**
 * The comment area CalmLens Comments puts in place of the theme's.
 */

if (!defined('ABSPATH')) {
    exit;
}

echo CalmLens\WordPress\Plugin::element(get_post()); // phpcs:ignore WordPress.Security.EscapeOutput -- attributes are escaped as it builds them.
