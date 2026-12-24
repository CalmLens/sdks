<?php
/**
 * The page WooCommerce's review request email links to, while products show CalmLens Reviews.
 *
 * @version 1.0.0
 */

if (!defined('ABSPATH')) {
    exit;
}

/** @var WC_Order $order */
$calmlens_products = CalmLens\WordPress\ReviewRequests::reviewableProducts($order);
?>
<div class="woocommerce">
    <h1><?php esc_html_e('Review your order', 'calmlens-comments'); ?></h1>
    <?php if ($calmlens_products === []) : ?>
        <p><?php esc_html_e('Nothing in this order can be reviewed.', 'calmlens-comments'); ?></p>
    <?php else : ?>
        <p><?php esc_html_e('Choose a product to leave your review on its page.', 'calmlens-comments'); ?></p>
        <ul>
            <?php foreach ($calmlens_products as $calmlens_product) : ?>
                <li><a href="<?php echo esc_url(get_permalink($calmlens_product) . '#reviews'); ?>"><?php echo esc_html(html_entity_decode(wp_strip_all_tags(get_the_title($calmlens_product)), ENT_QUOTES, 'UTF-8')); ?></a></li>
            <?php endforeach; ?>
        </ul>
    <?php endif; ?>
</div>
