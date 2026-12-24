<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Asks buyers for reviews by email, some days after their order is completed. The email
 * (`ReviewRequestEmail`) is turned on and worded under WooCommerce → Settings → Emails. Its links
 * open the product with the buyer signed in to CalmLens as a verified buyer of the order's products,
 * so guests can review without an account.
 */
final class ReviewRequests
{
    /** The email's key in WooCommerce, which its settings address uses in lower case. */
    public const EMAIL_KEY = 'CalmLens_Review_Request';
    /** Order meta: when the order's buyer was asked. */
    public const SENT_META = '_calmlens_review_request_sent';
    /** The secret that signs the links, made on first use, so changing the API key doesn't break them. */
    public const SECRET = 'calmlens_comments_link_secret';
    /** Options named after a hash of each address that unsubscribed. */
    public const OPT_OUT_PREFIX = 'calmlens_comments_no_requests_';
    public const LINK_PARAMETER = 'calmlens_review';
    public const UNSUBSCRIBE_PARAMETER = 'calmlens_unsubscribe';
    private const SEND_HOOK = 'calmlens_comments_send_review_request';
    private const ACTION_GROUP = 'calmlens-comments';
    private const LINK_TTL_DAYS = 60;
    /** An order placed longer ago isn't asked about, such as when a shop imports or tidies up old orders. */
    private const MAX_ORDER_AGE_DAYS = 90;

    public static function register(): void
    {
        add_filter('woocommerce_email_classes', [self::class, 'registerEmail']);
        add_action('woocommerce_order_status_completed', [self::class, 'schedule']);
        add_action(self::SEND_HOOK, [self::class, 'send']);
        add_action('template_redirect', [self::class, 'handleLink'], 1);
        add_action('before_woocommerce_init', static function (): void {
            if (class_exists(\Automattic\WooCommerce\Utilities\FeaturesUtil::class)) {
                \Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility('custom_order_tables', CALMLENS_COMMENTS_FILE);
            }
        });
    }

    /**
     * @param array<string, \WC_Email> $emails
     * @return array<string, \WC_Email>
     */
    public static function registerEmail(array $emails): array
    {
        // Loaded here because it extends a class WooCommerce loads only when it needs its emails.
        require_once __DIR__ . '/ReviewRequestEmail.php';
        $emails[self::EMAIL_KEY] = new ReviewRequestEmail();
        return $emails;
    }

    /** The email's page in WooCommerce's settings. */
    public static function settingsUrl(): string
    {
        return admin_url('admin.php?page=wc-settings&tab=email&section=' . strtolower(self::EMAIL_KEY));
    }

    /** The email with its current settings. */
    private static function email(): ?ReviewRequestEmail
    {
        $email = WC()->mailer()->get_emails()[self::EMAIL_KEY] ?? null;
        return $email instanceof ReviewRequestEmail ? $email : null;
    }

    /** Whether completed orders lead to an email. */
    public static function isEnabled(): bool
    {
        return Reviews::isEnabled() && Settings::apiKey() !== '' && self::email()?->is_enabled() === true;
    }

    /** Queues the email when an order is completed, so turning it on asks nobody about earlier orders. */
    public static function schedule(int $orderId): void
    {
        $order = wc_get_order($orderId);
        if (!$order instanceof \WC_Order || !self::isEnabled() || !self::canAsk($order)) {
            return;
        }
        $delay = (self::email()?->delayDays() ?? 0) * DAY_IN_SECONDS;
        as_schedule_single_action(time() + $delay, self::SEND_HOOK, [$orderId], self::ACTION_GROUP, true);
    }

    /** Sends an order's email, unless something since it was queued means it shouldn't. */
    public static function send(int $orderId): void
    {
        $order = wc_get_order($orderId);
        if (!$order instanceof \WC_Order || !self::isEnabled() || !self::canAsk($order)) {
            return;
        }
        $products = self::productsToAsk($order);
        if ($products === []) {
            return;
        }
        if (self::email()?->trigger($order, $products) !== true) {
            // Shown as failed under WooCommerce → Status → Scheduled Actions.
            throw new \RuntimeException('The review request could not be sent.');
        }
        $order->update_meta_data(self::SENT_META, (string) time());
        $order->save();
        $order->add_order_note(__('Review request emailed to the customer.', 'calmlens-comments'));
    }

    /** Removes queued emails, when the plugin is deactivated. */
    public static function deactivate(): void
    {
        if (function_exists('as_unschedule_all_actions')) {
            // By hook alone: with a group, it would match only actions without an order ID.
            as_unschedule_all_actions(self::SEND_HOOK);
        }
    }

    /** Whether the order is one its buyer may be asked about: completed, recent, not asked, not unsubscribed. */
    private static function canAsk(\WC_Order $order): bool
    {
        $created = $order->get_date_created();
        return $order->has_status('completed')
            && $order->get_meta(self::SENT_META) === ''
            && is_email($order->get_billing_email()) !== false
            && $created !== null && $created->getTimestamp() > time() - self::MAX_ORDER_AGE_DAYS * DAY_IN_SECONDS
            && !self::hasOptedOut($order->get_billing_email());
    }

    /**
     * The order's products that take reviews and that its buyer hasn't been asked about before.
     *
     * @return list<\WP_Post>
     */
    private static function productsToAsk(\WC_Order $order): array
    {
        $asked = [];
        $orders = wc_get_orders(['billing_email' => $order->get_billing_email(), 'type' => 'shop_order', 'limit' => 100]);
        foreach (is_array($orders) ? $orders : [] as $earlier) {
            if ($earlier->get_id() !== $order->get_id() && $earlier->get_meta(self::SENT_META) !== '') {
                $asked = [...$asked, ...self::boughtProductIds($earlier)];
            }
        }
        return array_values(array_filter(
            self::reviewableProducts($order),
            static fn (\WP_Post $product) => !in_array($product->ID, $asked, true),
        ));
    }

    /**
     * The order's products that take CalmLens Reviews.
     *
     * @return list<\WP_Post>
     */
    public static function reviewableProducts(\WC_Order $order): array
    {
        $products = [];
        foreach (self::boughtProductIds($order) as $id) {
            $post = get_post($id);
            if ($post instanceof \WP_Post && comments_open($post) && Plugin::isActiveFor($post)) {
                $products[] = $post;
            }
        }
        return $products;
    }

    /**
     * The products an order's buyer kept: a variation counts as its product, and an item refunded
     * in full is left out.
     *
     * @return list<int>
     */
    private static function boughtProductIds(\WC_Order $order): array
    {
        $ids = [];
        foreach ($order->get_items() as $itemId => $item) {
            if ($item instanceof \WC_Order_Item_Product && $item->get_quantity() + $order->get_qty_refunded_for_item($itemId) > 0) {
                $ids[] = $item->get_product_id();
            }
        }
        return array_values(array_unique($ids));
    }

    /** The address of a product's reviews that signs the order's buyer in. */
    public static function reviewUrl(\WC_Order $order, \WP_Post $product): string
    {
        $claims = $order->get_id() . '-' . (time() + self::LINK_TTL_DAYS * DAY_IN_SECONDS);
        return add_query_arg(self::LINK_PARAMETER, $claims . '-' . self::sign('review', $claims), (string) get_permalink($product)) . '#reviews';
    }

    public static function unsubscribeUrl(string $email): string
    {
        $hash = self::emailHash($email);
        return add_query_arg(self::UNSUBSCRIBE_PARAMETER, $hash . '-' . self::sign('unsubscribe', $hash), home_url('/'));
    }

    /**
     * The buyer whose emailed link opened this product's page, as the author to sign in, or null.
     * Their author is separate from any account they have in the shop: a link in a forwarded email
     * must not open that account's comments and profile.
     *
     * @return ?array{id: string, name: string, email: string, verified: list<string>}
     */
    public static function linkedBuyer(\WP_Post $product): ?array
    {
        $claims = self::verified('review', self::parameter(self::LINK_PARAMETER));
        if ($claims === null || preg_match('/^(\d+)-(\d+)$/', $claims, $match) !== 1 || (int) $match[2] < time()) {
            return null;
        }
        $order = wc_get_order((int) $match[1]);
        if (!$order instanceof \WC_Order || !$order->has_status('completed') || !in_array($product->ID, self::boughtProductIds($order), true)) {
            return null;
        }
        // Reviews are public, so only the initial of the last name.
        $initial = mb_substr(trim($order->get_billing_last_name()), 0, 1);
        $name = trim($order->get_billing_first_name()) . ($initial === '' ? '' : " $initial.");
        return [
            'id' => 'wp-buyer-' . self::emailHash($order->get_billing_email()),
            'name' => trim($name) !== '' ? trim($name) : __('Customer', 'calmlens-comments'),
            'email' => $order->get_billing_email(),
            'verified' => Reviews::showsVerifiedBuyers() ? [(string) $product->ID] : [],
        ];
    }

    public static function handleLink(): void
    {
        if (self::parameter(self::LINK_PARAMETER) !== '') {
            nocache_headers();
        }
        $unsubscribe = self::parameter(self::UNSUBSCRIBE_PARAMETER);
        if ($unsubscribe === '') {
            return;
        }
        $title = __('Review request emails', 'calmlens-comments');
        $hash = self::verified('unsubscribe', $unsubscribe);
        nocache_headers();
        if ($hash === null) {
            wp_die(esc_html__('This unsubscribe link isn’t valid. Open the link in the email again.', 'calmlens-comments'), esc_html($title), ['response' => 400]);
        }
        // Only a POST unsubscribes: mail scanners open links. Mail apps' own unsubscribe buttons POST here too.
        if (isset($_SERVER['REQUEST_METHOD']) && sanitize_text_field(wp_unslash($_SERVER['REQUEST_METHOD'])) === 'POST') {
            update_option(self::OPT_OUT_PREFIX . $hash, '1', false);
            wp_die(esc_html__('You’re unsubscribed. This shop won’t email you to ask for reviews.', 'calmlens-comments'), esc_html($title), ['response' => 200]);
        }
        wp_die(
            '<p>' . esc_html__('Stop emails from this shop that ask you to review what you bought?', 'calmlens-comments') . '</p>'
                . '<form method="post"><button type="submit" class="button">' . esc_html__('Unsubscribe', 'calmlens-comments') . '</button></form>',
            esc_html($title),
            ['response' => 200],
        );
    }

    public static function hasOptedOut(string $email): bool
    {
        return (bool) get_option(self::OPT_OUT_PREFIX . self::emailHash($email), false);
    }

    private static function parameter(string $name): string
    {
        // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- the value is itself signed, and opened from an email.
        return isset($_GET[$name]) && is_string($_GET[$name]) ? sanitize_text_field(wp_unslash($_GET[$name])) : '';
    }

    /** The claims of a signed value, or null when the signature isn't this site's for that purpose. */
    private static function verified(string $purpose, string $value): ?string
    {
        $at = strrpos($value, '-');
        if ($at === false) {
            return null;
        }
        $claims = substr($value, 0, $at);
        return hash_equals(self::sign($purpose, $claims), substr($value, $at + 1)) ? $claims : null;
    }

    private static function sign(string $purpose, string $claims): string
    {
        return hash_hmac('sha256', "$purpose:$claims", self::secret());
    }

    private static function emailHash(string $email): string
    {
        return substr(self::sign('email', strtolower(trim($email))), 0, 32);
    }

    private static function secret(): string
    {
        $secret = (string) get_option(self::SECRET, '');
        if ($secret === '') {
            // Two requests may both get here; the option keeps the first one's.
            add_option(self::SECRET, bin2hex(random_bytes(32)), '', false);
            $secret = (string) get_option(self::SECRET, '');
        }
        return $secret;
    }
}
