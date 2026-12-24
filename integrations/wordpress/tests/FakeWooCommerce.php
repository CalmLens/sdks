<?php

// The parts of WooCommerce that Reviews calls. A test loads it in its own process, since the plugin
// tells a shop by the WooCommerce class, which can't be undefined again.

use CalmLens\WordPress\Tests\FakeWordPress;

final class WooCommerce
{
    /** @var array<int, WC_Product> */
    public static array $products = [];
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
