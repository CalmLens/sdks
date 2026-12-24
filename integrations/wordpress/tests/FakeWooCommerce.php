<?php

// The parts of WooCommerce that Reviews calls. A test loads it in its own process, since the plugin
// tells a shop by the WooCommerce class, which can't be undefined again.

use CalmLens\WordPress\Tests\FakeWordPress;

final class WooCommerce
{
    /** @var array<int, WC_Product> */
    public static array $products = [];
    /** @var array<int, WC_Order> */
    public static array $orders = [];
    /** @var list<array{timestamp: int, hook: string, args: array<mixed>}> */
    public static array $scheduled = [];
    /** @var list<array{to: string, headers: string, message: string}> */
    public static array $sent = [];
    /** @var list<array{int, int}> user and product IDs. */
    public static array $purchases = [];
}

class WC_Product
{
    public int $saves = 0;
    private int $reviewCount = 0;
    /** @var array<int, int> */
    private array $ratingCounts = [];
    private float $averageRating = 0;
    /** @var array<string, string> */
    private array $meta = [];

    public function get_review_count(string $context = 'view'): int
    {
        return $this->reviewCount;
    }

    public function set_review_count(int $count): void
    {
        $this->reviewCount = $count;
    }

    /** @return array<int, int> */
    public function get_rating_counts(string $context = 'view'): array
    {
        return $this->ratingCounts;
    }

    /** @param array<int, int> $counts */
    public function set_rating_counts(array $counts): void
    {
        $this->ratingCounts = $counts;
    }

    public function get_average_rating(string $context = 'view'): float
    {
        return $this->averageRating;
    }

    public function set_average_rating(float $average): void
    {
        $this->averageRating = $average;
    }

    public function get_meta(string $key): string
    {
        return $this->meta[$key] ?? '';
    }

    public function update_meta_data(string $key, string $value): void
    {
        $this->meta[$key] = $value;
    }

    public function save(): void
    {
        $this->saves++;
    }
}

final class WC_Order_Item_Product
{
    public function __construct(private readonly int $productId) {}

    public function get_product_id(): int
    {
        return $this->productId;
    }

    public function get_quantity(): int
    {
        return 1;
    }
}

final class WC_Order
{
    public string $status = 'completed';
    public int $created;
    /** @var list<int> product IDs whose item was refunded. */
    public array $refunded = [];
    /** @var array<string, string> */
    private array $meta = [];

    /** @param list<int> $productIds */
    public function __construct(private readonly int $id, private readonly array $productIds, private readonly string $email = 'riley@example.com')
    {
        $this->created = time();
        WooCommerce::$orders[$id] = $this;
    }

    public function get_id(): int
    {
        return $this->id;
    }

    public function has_status(string $status): bool
    {
        return $this->status === $status;
    }

    public function get_billing_email(): string
    {
        return $this->email;
    }

    public function get_billing_first_name(): string
    {
        return 'Riley';
    }

    public function get_billing_last_name(): string
    {
        return 'Okafor';
    }

    public function get_date_created(): DateTimeImmutable
    {
        return new DateTimeImmutable('@' . $this->created);
    }

    /** @return array<int, WC_Order_Item_Product> */
    public function get_items(): array
    {
        return array_map(static fn (int $id) => new WC_Order_Item_Product($id), $this->productIds);
    }

    public function get_qty_refunded_for_item(int $itemId): int
    {
        return in_array($this->productIds[$itemId], $this->refunded, true) ? -1 : 0;
    }

    public function get_meta(string $key): string
    {
        return $this->meta[$key] ?? '';
    }

    public function update_meta_data(string $key, string $value): void
    {
        $this->meta[$key] = $value;
    }

    public function save(): void {}

    public function add_order_note(string $note): void {}
}

/** The parts of WooCommerce's base email the plugin's email builds on; sends into WooCommerce::$sent. */
class WC_Email
{
    public string $id = '';
    public bool $customer_email = false;
    public string $title = '';
    public string $description = '';
    public string $template_base = '';
    public string $template_html = '';
    public string $template_plain = '';
    public string $recipient = '';
    public mixed $object = null;
    /** @var array<string, array<string, mixed>> */
    public array $form_fields = [];

    public function __construct()
    {
        $this->init_form_fields();
    }

    public function init_form_fields(): void
    {
        $this->form_fields = ['enabled' => ['default' => 'yes'], 'subject' => ['default' => '']];
    }

    public function get_option(string $key, mixed $empty = null): mixed
    {
        return get_option('woocommerce_' . $this->id . '_settings', [])[$key] ?? $this->form_fields[$key]['default'];
    }

    public function is_enabled(): bool
    {
        return $this->get_option('enabled') === 'yes';
    }

    public function setup_locale(): void {}

    public function restore_locale(): void {}

    public function get_recipient(): string
    {
        return $this->recipient;
    }

    public function get_subject(): string
    {
        return '';
    }

    public function get_heading(): string
    {
        return '';
    }

    public function get_additional_content(): string
    {
        return '';
    }

    public function get_content(): string
    {
        return $this->get_content_plain();
    }

    public function get_content_plain(): string
    {
        return '';
    }

    public function get_headers(): string
    {
        return '';
    }

    /** @return list<string> */
    public function get_attachments(): array
    {
        return [];
    }

    /** @param list<string> $attachments */
    public function send(string $to, string $subject, string $message, string $headers, array $attachments): bool
    {
        WooCommerce::$sent[] = ['to' => $to, 'headers' => $headers, 'message' => $message];
        return true;
    }
}

function WC(): object
{
    return new class {
        public function mailer(): object
        {
            return new class {
                /** @return array<string, WC_Email> */
                public function get_emails(): array
                {
                    return CalmLens\WordPress\ReviewRequests::registerEmail([]);
                }
            };
        }
    };
}

function wc_get_order(int $id): WC_Order|false
{
    return WooCommerce::$orders[$id] ?? false;
}

/**
 * @param array{billing_email: string} $query
 * @return list<WC_Order>
 */
function wc_get_orders(array $query): array
{
    return array_values(array_filter(
        WooCommerce::$orders,
        static fn (WC_Order $order) => $order->get_billing_email() === $query['billing_email'],
    ));
}

/** @param array<string, mixed> $args */
function wc_get_template_html(string $template, array $args, string $path, string $base): string
{
    extract($args);
    ob_start();
    include $base . $template;
    return (string) ob_get_clean();
}

/** @param array<mixed> $args */
function as_schedule_single_action(int $timestamp, string $hook, array $args = [], string $group = '', bool $unique = false): int
{
    WooCommerce::$scheduled[] = ['timestamp' => $timestamp, 'hook' => $hook, 'args' => $args];
    return count(WooCommerce::$scheduled);
}

function wc_get_product(int $id): WC_Product|false
{
    return WooCommerce::$products[$id] ?? false;
}

function wc_customer_bought_product(string $email, int $userId, int $productId): bool
{
    return in_array([$userId, $productId], WooCommerce::$purchases, true);
}

function get_comment_meta(int $id, string $key, bool $single = false): string
{
    return FakeWordPress::$commentMeta[$id][$key] ?? '';
}
