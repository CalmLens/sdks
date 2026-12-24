<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * CalmLens Reviews in place of WooCommerce's product reviews, for shops that turn it on. Products
 * show the `<calmlens-reviews>` element (`Plugin::element`), and their WooCommerce rating, rating
 * counts and review count follow CalmLens's, so stars, sorting, filters and structured data stay
 * right across the shop. WooCommerce's own reviews are never changed: turning this off, or the
 * plugin, puts their ratings back.
 */
final class Reviews
{
    /** The widget's thread namespace for reviews, apart from the site's comments. */
    public const THREAD_NAMESPACE = 'reviews';
    /** Product meta that marks a product whose rating came from CalmLens. */
    public const SYNCED_META = '_calmlens_reviews_synced';
    /** Under CommentCounts::CACHE_PREFIX, so uninstalling removes them together. */
    private const CACHE_PREFIX = CommentCounts::CACHE_PREFIX . 'r_';
    /** The daily pass over every product, and the batches that follow it. */
    public const SYNC_HOOK = 'calmlens_comments_sync_ratings';
    private const BATCH_HOOK = 'calmlens_comments_sync_ratings_batch';
    /** WooCommerce's options that `isSupported` reads. */
    private const SHOP_OPTIONS = ['woocommerce_enable_reviews', 'woocommerce_enable_review_rating', 'woocommerce_review_rating_verification_required'];
    /** Products one pass handles before leaving the rest to the next. */
    public const BATCH_SIZE = 200;

    public static function register(): void
    {
        add_action('init', [self::class, 'schedule']);
        add_action(self::SYNC_HOOK, [self::class, 'syncAll']);
        add_action(self::BATCH_HOOK, [self::class, 'syncAll']);
        add_action('template_redirect', [self::class, 'refreshViewedProduct']);
        add_filter('render_block_woocommerce/product-reviews', [self::class, 'renderReviewsBlock'], 10, 3);
        add_filter('woocommerce_structured_data_product', [self::class, 'structuredData'], 10, 2);
        add_action('add_option_' . Settings::REVIEWS, [self::class, 'syncSoon'], 10, 0);
        // Whatever turns the reviews on or off (`isEnabled`) also moves the ratings over or back.
        foreach ([Settings::REVIEWS, Settings::PROJECT_ID, ...self::SHOP_OPTIONS] as $option) {
            add_action('update_option_' . $option, [self::class, 'syncSoon'], 10, 0);
        }
    }

    public static function hasWooCommerce(): bool
    {
        return class_exists('WooCommerce', false);
    }

    /** Whether a post is a WooCommerce product. */
    public static function isProduct(?\WP_Post $post): bool
    {
        return $post !== null && $post->post_type === 'product' && self::hasWooCommerce();
    }

    /**
     * Whether the shop's settings let CalmLens show its reviews: WooCommerce's reviews and star
     * ratings are on, and anyone may leave one. CalmLens marks verified buyers but doesn't refuse
     * other reviewers, so a shop that takes reviews from buyers only keeps WooCommerce's.
     */
    public static function isSupported(): bool
    {
        return self::hasWooCommerce()
            && get_option('woocommerce_enable_reviews') === 'yes'
            && get_option('woocommerce_enable_review_rating') === 'yes'
            && get_option('woocommerce_review_rating_verification_required') !== 'yes';
    }

    /** Whether products show CalmLens Reviews. */
    public static function isEnabled(): bool
    {
        return (bool) get_option(Settings::REVIEWS, false) && Settings::hasProject() && self::isSupported();
    }

    /** Whether the shop marks buyers' reviews, with WooCommerce's "verified owner" label setting. */
    public static function showsVerifiedBuyers(): bool
    {
        return get_option('woocommerce_review_rating_verification_label') === 'yes';
    }

    /** Whether to mark the user as having bought the product. */
    public static function isVerifiedBuyer(\WP_User $user, \WP_Post $product): bool
    {
        return self::showsVerifiedBuyers()
            && (bool) wc_customer_bought_product($user->user_email, $user->ID, $product->ID);
    }

    /**
     * The import line fields of a comment on a product: a review's stars and verified buyer.
     * Replies have neither.
     *
     * @return array{rating?: int, verified?: bool}
     */
    public static function importFields(int $commentId, int $parent): array
    {
        if ($parent > 0) {
            return [];
        }
        $fields = [];
        $rating = (int) get_comment_meta($commentId, 'rating', true);
        if ($rating >= 1 && $rating <= 5) {
            $fields['rating'] = $rating;
        }
        if ((int) get_comment_meta($commentId, 'verified', true) === 1) {
            $fields['verified'] = true;
        }
        return $fields;
    }

    /**
     * Block themes show reviews with WooCommerce's Product Reviews block. Its older form renders the
     * comments template, which `Plugin::commentsTemplate` has already replaced.
     */
    public static function renderReviewsBlock(string $content, array $block, ?\WP_Block $instance = null): string
    {
        $post = get_post((int) ($instance->context['postId'] ?? 0) ?: null);
        if ($content === '' || str_contains($content, '<calmlens-reviews') || !self::isProduct($post) || !Plugin::isActiveFor($post)) {
            return $content;
        }
        Plugin::enqueueFor($post);
        return Plugin::element($post);
    }

    /** WooCommerce's markup lists its own reviews, which the page no longer shows; the rating stays. */
    public static function structuredData(array $markup, \WC_Product $product): array
    {
        if (Plugin::isActiveFor(get_post($product->get_id()))) {
            unset($markup['review']);
        }
        return $markup;
    }

    /** Brings a product's rating up to date before its page renders, at most every few minutes. */
    public static function refreshViewedProduct(): void
    {
        $post = is_singular('product') ? get_post() : null;
        if ($post === null || !Plugin::isActiveFor($post) || get_transient(CommentCounts::FAILURE_KEY) !== false) {
            return;
        }
        $summary = get_transient(self::CACHE_PREFIX . $post->ID);
        if (!is_array($summary)) {
            $summary = self::fetch([$post->ID])[$post->ID] ?? null;
        }
        if ($summary !== null) {
            self::apply($post->ID, $summary);
        }
    }

    /**
     * Drops products' cached ratings after an import and brings the shop up to date soon after.
     *
     * @param list<int|string> $productIds
     */
    public static function forget(array $productIds): void
    {
        foreach (array_unique(array_map('strval', $productIds)) as $id) {
            delete_transient(self::CACHE_PREFIX . $id);
        }
        self::syncSoon();
    }

    /** Runs the daily pass while the option is on; turning it off runs one more, which restores ratings. */
    public static function schedule(): void
    {
        if (self::hasWooCommerce() && get_option(Settings::REVIEWS, false) && !wp_next_scheduled(self::SYNC_HOOK)) {
            wp_schedule_event(time() + DAY_IN_SECONDS, 'daily', self::SYNC_HOOK);
        }
    }

    public static function syncSoon(): void
    {
        if (self::hasWooCommerce() && !wp_next_scheduled(self::BATCH_HOOK, [0])) {
            wp_schedule_single_event(time(), self::BATCH_HOOK, [0]);
        }
    }

    /**
     * Brings a batch of products up to date, in order of ID after `$after`, and leaves the rest to
     * another event. When reviews are off, puts WooCommerce's ratings back instead.
     */
    public static function syncAll(int $after = 0): void
    {
        if (!self::hasWooCommerce()) {
            return;
        }
        $enabled = self::isEnabled();
        $ids = self::productIds($after, !$enabled);
        if ($enabled) {
            foreach (array_chunk($ids, Api::COUNTS_MAX_THREADS) as $chunk) {
                $summaries = self::fetch($chunk);
                if ($summaries === null) {
                    // CalmLens can't be reached: the next daily pass tries again.
                    return;
                }
                foreach ($summaries as $id => $summary) {
                    self::apply($id, $summary);
                }
            }
        } else {
            array_map([self::class, 'restore'], $ids);
        }
        if (count($ids) === self::BATCH_SIZE) {
            wp_schedule_single_event(time(), self::BATCH_HOOK, [end($ids)]);
        } elseif (!get_option(Settings::REVIEWS, false)) {
            wp_clear_scheduled_hook(self::SYNC_HOOK);
        }
    }

    /** Puts every product's WooCommerce rating back and stops the daily pass, when the plugin is deactivated. */
    public static function deactivate(): void
    {
        wp_clear_scheduled_hook(self::SYNC_HOOK);
        wp_unschedule_hook(self::BATCH_HOOK);
        if (!self::hasWooCommerce()) {
            return;
        }
        $after = 0;
        do {
            $ids = self::productIds($after, true);
            array_map([self::class, 'restore'], $ids);
            $after = $ids === [] ? 0 : end($ids);
        } while (count($ids) === self::BATCH_SIZE);
    }

    /**
     * Sets a product's WooCommerce rating from CalmLens's. A product CalmLens has never had a review
     * of keeps WooCommerce's, so a shop keeps its stars until it imports its reviews.
     *
     * @param array{count: int, average: float, counts: array<int, int>} $summary
     */
    public static function apply(int $productId, array $summary): void
    {
        $product = wc_get_product($productId);
        if (!$product instanceof \WC_Product) {
            return;
        }
        $synced = $product->get_meta(self::SYNCED_META) === '1';
        if ($summary['count'] === 0 && !$synced) {
            return;
        }
        $average = number_format($summary['average'], 2, '.', '');
        if (
            $synced && $product->get_review_count('edit') === $summary['count']
            && $product->get_rating_counts('edit') == $summary['counts']
            && (float) $product->get_average_rating('edit') === (float) $average
        ) {
            // Saving clears WooCommerce's caches, so only a change is saved.
            return;
        }
        $product->set_review_count($summary['count']);
        $product->set_rating_counts($summary['counts']);
        $product->set_average_rating((float) $average);
        $product->update_meta_data(self::SYNCED_META, '1');
        $product->save();
    }

    /** Has WooCommerce work a product's rating out from its own reviews again. */
    private static function restore(int $productId): void
    {
        delete_post_meta($productId, self::SYNCED_META);
        delete_transient(self::CACHE_PREFIX . $productId);
        clean_post_cache($productId);
        // WooCommerce recounts on this function's `wp_update_comment_count` action.
        wp_update_comment_count_now($productId);
    }

    /**
     * Fetches products' ratings, at most `Api::COUNTS_MAX_THREADS`, and caches them. Null when
     * CalmLens can't be reached, which pages then don't ask again for a few minutes.
     *
     * @param list<int> $productIds
     * @return ?array<int, array{count: int, average: float, counts: array<int, int>}>
     */
    private static function fetch(array $productIds): ?array
    {
        if ($productIds === []) {
            return [];
        }
        try {
            $ratings = Settings::api()->reviewRatings(Settings::projectId(), array_map('strval', $productIds), Plugin::origin());
        } catch (\Throwable) {
            set_transient(CommentCounts::FAILURE_KEY, true, CommentCounts::FAILURE_TTL_SECONDS);
            return null;
        }
        foreach ($ratings as $id => $summary) {
            set_transient(self::CACHE_PREFIX . $id, $summary, CommentCounts::TTL_SECONDS);
        }
        return $ratings;
    }

    /** @return list<int> the next products after an ID, or only those whose rating came from CalmLens. */
    private static function productIds(int $after, bool $syncedOnly): array
    {
        global $wpdb;
        // WP_Query can't page by ID, and offsets would skip products as their mark is removed.
        // phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
        $ids = $syncedOnly
            ? $wpdb->get_col($wpdb->prepare(
                "SELECT DISTINCT post_id FROM {$wpdb->postmeta} WHERE meta_key = %s AND post_id > %d ORDER BY post_id LIMIT %d",
                self::SYNCED_META,
                $after,
                self::BATCH_SIZE,
            ))
            : $wpdb->get_col($wpdb->prepare(
                "SELECT ID FROM {$wpdb->posts} WHERE post_type = 'product' AND post_status = 'publish' AND ID > %d ORDER BY ID LIMIT %d",
                $after,
                self::BATCH_SIZE,
            ));
        // phpcs:enable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
        return array_map('intval', $ids);
    }
}
