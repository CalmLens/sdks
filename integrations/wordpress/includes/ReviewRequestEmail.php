<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * The email that asks a buyer to review what they bought, listed with the shop's other emails under
 * WooCommerce → Settings → Emails. Themes can override its templates in `woocommerce/emails/`.
 */
final class ReviewRequestEmail extends \WC_Email
{
    private const DEFAULT_DELAY_DAYS = 7;
    private const MAX_DELAY_DAYS = 60;

    /** @var list<\WP_Post> */
    private array $products = [];

    public function __construct()
    {
        $this->id = 'calmlens_review_request';
        $this->customer_email = true;
        // WooCommerce has a "Review request" of its own in the same list.
        $this->title = __('CalmLens review request', 'calmlens-comments');
        $this->description = __('Asks customers to review what they bought, once per order, after it is completed. Needs CalmLens Reviews on products (Settings → CalmLens Comments). Orders completed while this is off aren\'t asked about later.', 'calmlens-comments');
        $this->template_base = CALMLENS_COMMENTS_DIR . 'templates/';
        $this->template_html = 'emails/calmlens-review-request.php';
        $this->template_plain = 'emails/plain/calmlens-review-request.php';
        parent::__construct();
    }

    public function get_default_subject(): string
    {
        return __('How was your order from {site_title}?', 'calmlens-comments');
    }

    public function get_default_heading(): string
    {
        return __('How was your order?', 'calmlens-comments');
    }

    public function get_default_additional_content(): string
    {
        return '';
    }

    public function init_form_fields(): void
    {
        parent::init_form_fields();
        // Shops choose to send these, rather than finding out that they do.
        $this->form_fields['enabled']['default'] = 'no';
        $this->form_fields = array_slice($this->form_fields, 0, 1, true) + [
            'delay' => [
                'title' => __('Days after completion', 'calmlens-comments'),
                'type' => 'number',
                'description' => __('Leave enough time for the order to arrive and be used.', 'calmlens-comments'),
                'default' => (string) self::DEFAULT_DELAY_DAYS,
                'custom_attributes' => ['min' => '0', 'max' => (string) self::MAX_DELAY_DAYS, 'step' => '1'],
            ],
        ] + $this->form_fields;
    }

    public function delayDays(): int
    {
        $days = $this->get_option('delay', (string) self::DEFAULT_DELAY_DAYS);
        return is_numeric($days) ? max(0, min(self::MAX_DELAY_DAYS, (int) $days)) : self::DEFAULT_DELAY_DAYS;
    }

    /**
     * Sends the email; true when WordPress accepted it.
     *
     * @param list<\WP_Post> $products the products to ask about.
     */
    public function trigger(\WC_Order $order, array $products): bool
    {
        $this->setup_locale();
        $this->object = $order;
        $this->products = $products;
        $this->recipient = $order->get_billing_email();
        $sent = (bool) $this->send((string) $this->get_recipient(), $this->get_subject(), $this->get_content(), $this->get_headers(), $this->get_attachments());
        $this->restore_locale();
        return $sent;
    }

    /** Adds the headers mail apps' own unsubscribe buttons use (RFC 8058). */
    public function get_headers(): string
    {
        $headers = (string) parent::get_headers();
        if ($this->object instanceof \WC_Order) {
            $headers .= 'List-Unsubscribe: <' . esc_url_raw(ReviewRequests::unsubscribeUrl($this->object->get_billing_email())) . ">\r\n"
                . "List-Unsubscribe-Post: List-Unsubscribe=One-Click\r\n";
        }
        return $headers;
    }

    public function get_content_html(): string
    {
        return $this->render($this->template_html, false);
    }

    public function get_content_plain(): string
    {
        return $this->render($this->template_plain, true);
    }

    private function render(string $template, bool $plain): string
    {
        $order = $this->object instanceof \WC_Order ? $this->object : null;
        $items = $order === null ? [] : array_map(static fn (\WP_Post $product) => [
            'name' => html_entity_decode(wp_strip_all_tags(get_the_title($product)), ENT_QUOTES, 'UTF-8'),
            'url' => ReviewRequests::reviewUrl($order, $product),
        ], $this->products);
        if ($items === [] && $order !== null) {
            // WooCommerce's preview and test email: a sample order, whose products have no pages.
            $items = array_values(array_map(static fn ($item) => ['name' => wp_strip_all_tags($item->get_name()), 'url' => home_url('/')], $order->get_items()));
        }
        return wc_get_template_html($template, [
            'first_name' => $order?->get_billing_first_name() ?? '',
            'items' => $items,
            'unsubscribe_url' => $order === null ? '' : ReviewRequests::unsubscribeUrl($order->get_billing_email()),
            'email_heading' => $this->get_heading(),
            'additional_content' => $this->get_additional_content(),
            'sent_to_admin' => false,
            'plain_text' => $plain,
            'email' => $this,
        ], '', $this->template_base);
    }
}
