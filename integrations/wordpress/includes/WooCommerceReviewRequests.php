<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * WooCommerce has a review request email of its own (from 10.8, off unless the shop turns it on). The
 * page it links to saves WooCommerce reviews, which products don't show while CalmLens Reviews are
 * on. So the email isn't sent then, its page leads customers already holding a link to the products'
 * CalmLens Reviews, and the shop is told why.
 */
final class WooCommerceReviewRequests
{
    /** The email's ID in WooCommerce, which is also the name of the feature that adds it. */
    private const EMAIL_ID = 'customer_review_request';
    private const PAGE_TEMPLATE = 'order/customer-review-order.php';

    public static function register(): void
    {
        // WooCommerce asks this both when it queues the email and when it sends it.
        add_filter('woocommerce_email_enabled_' . self::EMAIL_ID, [self::class, 'emailEnabled']);
        add_filter('wc_get_template', [self::class, 'pageTemplate'], 10, 2);
        add_action('admin_notices', [self::class, 'notice']);
    }

    public static function emailEnabled(mixed $enabled): bool
    {
        return (bool) $enabled && !Reviews::isEnabled();
    }

    /** WooCommerce has checked by now that the visitor may review the order. */
    public static function pageTemplate(string $path, string $name): string
    {
        return $name === self::PAGE_TEMPLATE && Reviews::isEnabled()
            ? CALMLENS_COMMENTS_DIR . 'templates/order/calmlens-review-order.php'
            : $path;
    }

    /** Whether the shop turned WooCommerce's email on and CalmLens is why it isn't sent. */
    public static function isReplaced(): bool
    {
        $settings = get_option('woocommerce_' . self::EMAIL_ID . '_settings', []);
        return Reviews::isEnabled()
            && is_array($settings) && ($settings['enabled'] ?? 'no') === 'yes'
            && class_exists(\Automattic\WooCommerce\Utilities\FeaturesUtil::class)
            && \Automattic\WooCommerce\Utilities\FeaturesUtil::feature_is_enabled(self::EMAIL_ID);
    }

    /** Shown where a shop would look for the email: WooCommerce's email settings and the plugin's own. */
    public static function notice(): void
    {
        $screen = get_current_screen()?->id;
        // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- only picks the page the notice shows on.
        $isEmailSettings = $screen === 'woocommerce_page_wc-settings' && isset($_GET['tab']) && sanitize_key(wp_unslash($_GET['tab'])) === 'email';
        if ((!$isEmailSettings && $screen !== 'settings_page_calmlens-comments') || !current_user_can('manage_woocommerce') || !self::isReplaced()) {
            return;
        }
        $sent = ReviewRequests::isEnabled();
        printf(
            '<div class="notice notice-%s"><p>%s <a href="%s">%s</a></p></div>',
            $sent ? 'info' : 'warning',
            $sent
                ? esc_html__('WooCommerce\'s own review request email isn\'t sent while products show CalmLens Reviews. CalmLens\'s is sent instead.', 'calmlens-comments')
                : esc_html__('WooCommerce\'s own review request email isn\'t sent while products show CalmLens Reviews, because the reviews it collects wouldn\'t show. To keep asking customers for reviews, turn on CalmLens\'s email.', 'calmlens-comments'),
            esc_url(ReviewRequests::settingsUrl()),
            esc_html__('Review request email settings', 'calmlens-comments'),
        );
    }
}
