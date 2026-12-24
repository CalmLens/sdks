<?php
/**
 * The review request email as plain text. Copy to `woocommerce/emails/plain/calmlens-review-request.php` in your theme to change it.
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

// Plain text isn't HTML, so names are stripped of tags rather than escaped.
// phpcs:disable WordPress.Security.EscapeOutput.OutputNotEscaped
echo wp_strip_all_tags($email_heading) . "\n\n";
if ($first_name !== '') {
    /* translators: %s: the customer's first name */
    echo wp_strip_all_tags(sprintf(__('Hi %s,', 'calmlens-comments'), $first_name)) . "\n\n";
} else {
    echo wp_strip_all_tags(__('Hi,', 'calmlens-comments')) . "\n\n";
}
echo wp_strip_all_tags(__('Would you take a minute to review what you bought? Good or bad, it helps other customers choose.', 'calmlens-comments')) . "\n\n";
foreach ($items as $calmlens_item) {
    echo wp_strip_all_tags($calmlens_item['name']) . "\n" . esc_url_raw($calmlens_item['url']) . "\n\n";
}
if ($additional_content !== '') {
    echo wp_strip_all_tags(wptexturize($additional_content)) . "\n\n";
}
echo wp_strip_all_tags(__('The links sign you in to review as yourself, so keep this email to yourself.', 'calmlens-comments')) . "\n\n";
echo wp_strip_all_tags(__('Stop review requests from this shop', 'calmlens-comments')) . ': ' . esc_url_raw($unsubscribe_url) . "\n";
// phpcs:enable WordPress.Security.EscapeOutput.OutputNotEscaped
