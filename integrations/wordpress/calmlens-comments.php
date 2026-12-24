<?php
/**
 * Plugin Name:       CalmLens Comments
 * Plugin URI:        https://calmlens.com/comments
 * Description:       Moderated comment threads from CalmLens in place of WordPress's comments, with your users signed in and your existing comments imported.
 * Version:           0.62.1
 * Requires at least: 6.5
 * Requires PHP:      8.2
 * Author:            CalmLens
 * Author URI:        https://calmlens.com
 * License:           MIT
 * License URI:       https://opensource.org/licenses/MIT
 * Text Domain:       calmlens-comments
 */

if (!defined('ABSPATH')) {
    exit;
}

define('CALMLENS_COMMENTS_VERSION', '0.62.1');
define('CALMLENS_COMMENTS_FILE', __FILE__);
define('CALMLENS_COMMENTS_DIR', plugin_dir_path(__FILE__));
/** The `<calmlens-comments>` element's script; define CALMLENS_COMMENTS_SCRIPT_URL in wp-config.php to load another. */
define('CALMLENS_COMMENTS_DEFAULT_SCRIPT_URL', 'https://cdn.calmlens.com/v1/embed/comments.js');
/** The element's stylesheet, which it needs on the page; define CALMLENS_COMMENTS_STYLE_URL to load another. */
define('CALMLENS_COMMENTS_DEFAULT_STYLE_URL', 'https://cdn.calmlens.com/v1/embed/comments.css');

/** The `<calmlens-reviews>` element's script and stylesheet, for WooCommerce products. */
define('CALMLENS_COMMENTS_DEFAULT_REVIEWS_SCRIPT_URL', 'https://cdn.calmlens.com/v1/embed/reviews.js');
define('CALMLENS_COMMENTS_DEFAULT_REVIEWS_STYLE_URL', 'https://cdn.calmlens.com/v1/embed/reviews.css');

foreach (['Api', 'ClientToken', 'CommentCounts', 'ImportLine', 'Importer', 'Privacy', 'Settings', 'Reviews', 'ReviewRequests', 'WooCommerceReviewRequests', 'Plugin', 'WordPressComments', 'Admin'] as $calmlens_class) {
    require_once CALMLENS_COMMENTS_DIR . 'includes/' . $calmlens_class . '.php';
}

register_activation_hook(__FILE__, static function (): void {
    // The key is read only where it's needed, so it isn't loaded with every page.
    add_option(CalmLens\WordPress\Settings::API_KEY, '', '', false);
});

register_deactivation_hook(__FILE__, static function (): void {
    CalmLens\WordPress\Reviews::deactivate();
    CalmLens\WordPress\ReviewRequests::deactivate();
});

CalmLens\WordPress\Plugin::register();
CalmLens\WordPress\Reviews::register();
CalmLens\WordPress\ReviewRequests::register();
CalmLens\WordPress\WooCommerceReviewRequests::register();
if (is_admin()) {
    CalmLens\WordPress\Admin::register();
}
if (defined('WP_CLI') && WP_CLI) {
    require_once CALMLENS_COMMENTS_DIR . 'includes/Cli.php';
    WP_CLI::add_command('calmlens-comments', CalmLens\WordPress\Cli::class);
}
