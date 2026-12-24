<?php
/**
 * Removes the plugin's settings, import state and cached comment counts. Comments in CalmLens stay.
 */

if (!defined('WP_UNINSTALL_PLUGIN')) {
    exit;
}

$calmlens_cleanup = static function (): void {
    global $wpdb;
    foreach (['calmlens_comments_project_id', 'calmlens_comments_api_key', 'calmlens_comments_import', 'calmlens_comments_reviews', 'calmlens_comments_link_secret', 'woocommerce_calmlens_review_request_settings'] as $option) {
        delete_option($option);
    }
    // WordPress has no function that deletes options or transients by prefix.
    // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
    $wpdb->query($wpdb->prepare(
        "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s OR option_name LIKE %s",
        // Unsubscribed addresses: without the secret above, nothing can match them again.
        $wpdb->esc_like('calmlens_comments_no_requests_') . '%',
        $wpdb->esc_like('_transient_calmlens_cc_') . '%',
        $wpdb->esc_like('_transient_timeout_calmlens_cc_') . '%',
    ));
};

if (is_multisite()) {
    foreach (get_sites(['fields' => 'ids', 'number' => 0]) as $calmlens_site) {
        switch_to_blog($calmlens_site);
        $calmlens_cleanup();
        restore_current_blog();
    }
} else {
    $calmlens_cleanup();
}
