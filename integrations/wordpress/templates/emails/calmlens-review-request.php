<?php
/**
 * The review request email. Copy to `woocommerce/emails/calmlens-review-request.php` in your theme to change it.
 *
 * @version 1.0.0
 */

if (!defined('ABSPATH')) {
    exit;
}

/**
 * @var string $first_name
 * @var list<array{name: string, url: string}> $items
 * @var string $unsubscribe_url
 * @var string $email_heading
 * @var string $additional_content
 * @var bool $plain_text
 * @var WC_Email $email
 */

// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- WooCommerce's hook, which prints its email header.
do_action('woocommerce_email_header', $email_heading, $email);
?>
<p><?php
if ($first_name !== '') {
    /* translators: %s: the customer's first name */
    echo esc_html(sprintf(__('Hi %s,', 'calmlens-comments'), $first_name));
} else {
    esc_html_e('Hi,', 'calmlens-comments');
}
?></p>
<p><?php esc_html_e('Would you take a minute to review what you bought? Good or bad, it helps other customers choose.', 'calmlens-comments'); ?></p>
<?php foreach ($items as $calmlens_item) : ?>
    <p><a class="link" href="<?php echo esc_url($calmlens_item['url']); ?>"><?php
        /* translators: %s: the product's name */
        echo esc_html(sprintf(__('Review %s', 'calmlens-comments'), $calmlens_item['name']));
    ?></a></p>
<?php endforeach; ?>
<?php
if ($additional_content !== '') {
    echo wp_kses_post(wpautop(wptexturize($additional_content)));
}
?>
<p><small><?php esc_html_e('The links sign you in to review as yourself, so keep this email to yourself.', 'calmlens-comments'); ?></small></p>
<p><small><a class="link" href="<?php echo esc_url($unsubscribe_url); ?>"><?php esc_html_e('Stop review requests from this shop', 'calmlens-comments'); ?></a></small></p>
<?php
// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- WooCommerce's hook, which prints its email footer.
do_action('woocommerce_email_footer', $email);
