<?php
/**
 * Plugin Name: CalmLens Comments example setup
 * Description: Loads the comments element built into wp-content/calmlens-widget, and sends the plugin's server requests for a CalmLens API on this computer to the address Docker reaches it at.
 */

if (!defined('ABSPATH')) {
    exit;
}

// `bun build-widget.ts` builds the element from the repository's JavaScript SDK.
foreach (['CALMLENS_COMMENTS_SCRIPT_URL' => 'comments.js', 'CALMLENS_COMMENTS_STYLE_URL' => 'comments.css'] as $calmlens_constant => $calmlens_file) {
    $calmlens_path = WP_CONTENT_DIR . '/calmlens-widget/' . $calmlens_file;
    if (!defined($calmlens_constant) && is_file($calmlens_path)) {
        define($calmlens_constant, content_url('calmlens-widget/' . $calmlens_file) . '?v=' . filemtime($calmlens_path));
    }
}

/*
 * The browser reaches a local CalmLens API at localhost, which inside the container is the
 * container itself, so WordPress's own requests (comment counts, the import) go to
 * CALMLENS_EXAMPLE_SERVER_API_URL instead.
 */
add_filter('pre_http_request', static function ($response, array $args, string $url) {
    if (!defined('CALMLENS_COMMENTS_API_URL') || !defined('CALMLENS_EXAMPLE_SERVER_API_URL')) {
        return $response;
    }
    $from = rtrim((string) CALMLENS_COMMENTS_API_URL, '/') . '/';
    $to = rtrim((string) CALMLENS_EXAMPLE_SERVER_API_URL, '/') . '/';
    if ($from === $to || !str_starts_with($url, $from)) {
        return $response;
    }
    return wp_remote_request($to . substr($url, strlen($from)), $args);
}, 10, 3);
