<?php

namespace CalmLens\WordPress\Tests;

use CalmLens\WordPress\Api;
use CalmLens\WordPress\Plugin;
use CalmLens\WordPress\Reviews;
use CalmLens\WordPress\WordPressComments;
use PHPUnit\Framework\Attributes\PreserveGlobalState;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/FakeWordPress.php';

/** WooCommerce products show CalmLens Reviews when the shop turns them on. */
#[RunTestsInSeparateProcesses]
#[PreserveGlobalState(false)]
final class ReviewsTest extends TestCase
{
    private const PRODUCT = 14;

    protected function setUp(): void
    {
        require_once __DIR__ . '/FakeWooCommerce.php';
        FakeWordPress::reset();
        FakeWordPress::$options += [
            'calmlens_comments_api_key' => 'clsk_test_0123456789abcdef',
            'calmlens_comments_reviews' => '1',
            'woocommerce_enable_reviews' => 'yes',
            'woocommerce_enable_review_rating' => 'yes',
            'woocommerce_review_rating_verification_required' => 'no',
            'woocommerce_review_rating_verification_label' => 'yes',
        ];
    }

    private static function product(): \WP_Post
    {
        $post = FakeWordPress::post(self::PRODUCT);
        $post->post_type = 'product';
        \WooCommerce::$products[self::PRODUCT] = new \WC_Product();
        return $post;
    }

    /** The `author` claims of the token the product's element signs its user in with. */
    private static function author(\WP_Post $post): array
    {
        self::assertSame(1, preg_match('/getToken=async\(\)=>"clct_([^.]+)\./', Plugin::element($post), $match));
        return json_decode(base64_decode(strtr($match[1], '-_', '+/')), true, flags: JSON_THROW_ON_ERROR)['a'];
    }

    public function testShowsReviewsOnProductsAndCommentsOnPosts(): void
    {
        $product = self::product();

        self::assertTrue(Plugin::isActiveFor($product));
        self::assertStringContainsString('<calmlens-reviews project-id="proj_abc" thread="14"', Plugin::element($product));
        self::assertStringContainsString('<calmlens-comments ', Plugin::element(FakeWordPress::post(1)));
    }

    public function testKeepsWooCommerceReviewsWhenOffOrWhenOnlyBuyersMayReview(): void
    {
        $product = self::product();
        FakeWordPress::$options['woocommerce_review_rating_verification_required'] = 'yes';
        self::assertFalse(Plugin::isActiveFor($product));

        FakeWordPress::$options['woocommerce_review_rating_verification_required'] = 'no';
        FakeWordPress::$options['woocommerce_enable_review_rating'] = 'no';
        self::assertFalse(Plugin::isActiveFor($product));

        FakeWordPress::$options['woocommerce_enable_review_rating'] = 'yes';
        FakeWordPress::$options['calmlens_comments_reviews'] = '';
        self::assertFalse(Plugin::isActiveFor($product));
    }

    public function testVerifiesOnlyBuyersOfTheProduct(): void
    {
        $product = self::product();
        FakeWordPress::$userId = 7;
        \WooCommerce::$purchases = [[7, 99], [8, self::PRODUCT]];
        self::assertArrayNotHasKey('v', self::author($product));

        \WooCommerce::$purchases = [[7, self::PRODUCT]];
        self::assertSame(['14'], self::author($product)['v']);

        FakeWordPress::$options['woocommerce_review_rating_verification_label'] = 'no';
        self::assertArrayNotHasKey('v', self::author($product));
    }

    public function testImportsReviewsWithTheirStarsAndVerifiedBuyers(): void
    {
        self::product();
        FakeWordPress::post(1);
        FakeWordPress::comment(10, self::PRODUCT);
        FakeWordPress::comment(11, self::PRODUCT, parent: 10);
        FakeWordPress::comment(12, self::PRODUCT);
        FakeWordPress::comment(13, 1);
        FakeWordPress::$commentMeta = [
            10 => ['rating' => '4', 'verified' => '1'],
            11 => ['rating' => '5', 'verified' => '1'],
            12 => ['rating' => '0', 'verified' => '0'],
            13 => ['rating' => '3'],
        ];

        $lines = array_column(WordPressComments::importLines([10, 11, 12, 13]), null, 'id');

        self::assertSame('reviews', $lines['10']['thread']['namespace']);
        self::assertSame(4, $lines['10']['rating']);
        self::assertTrue($lines['10']['verified']);
        // A reply, a review without stars and a post's comment have no rating.
        foreach (['11', '12', '13'] as $id) {
            self::assertArrayNotHasKey('rating', $lines[$id]);
            self::assertArrayNotHasKey('verified', $lines[$id]);
        }
        self::assertSame('reviews', $lines['11']['thread']['namespace']);
        self::assertArrayNotHasKey('namespace', $lines['13']['thread']);
    }

    public function testProductRatingFollowsCalmLensOnceItHasAReview(): void
    {
        self::product();
        $product = \WooCommerce::$products[self::PRODUCT];
        $product->set_review_count(2);
        $product->set_rating_counts([5 => 2]);
        $product->set_average_rating(5);
        $none = ['count' => 0, 'average' => 0.0, 'counts' => []];

        // Before an import, the shop keeps the stars it has.
        Reviews::apply(self::PRODUCT, $none);
        self::assertSame(0, $product->saves);

        $summary = ['count' => 3, 'average' => 2.67, 'counts' => [1 => 1, 3 => 1, 4 => 1]];
        Reviews::apply(self::PRODUCT, $summary);
        self::assertSame(3, $product->get_review_count());
        self::assertSame(2.67, $product->get_average_rating());
        self::assertSame([1 => 1, 3 => 1, 4 => 1], $product->get_rating_counts());

        // Saving clears WooCommerce's caches, so an unchanged rating isn't saved again.
        Reviews::apply(self::PRODUCT, $summary);
        self::assertSame(1, $product->saves);

        // Moderators removed every review.
        Reviews::apply(self::PRODUCT, $none);
        self::assertSame(0, $product->get_review_count());
        self::assertSame(0.0, $product->get_average_rating());
    }

    public function testReadsRatingsOfReviewThreads(): void
    {
        $url = '';
        $api = new Api('https://api.example/v1', 'clsk_x', static function (string $method, string $requested) use (&$url): array {
            $url = $requested;
            return ['status' => 200, 'body' => '{"counts":{"14":4},"ratings":{"14":{"count":3,"average":2.67,"counts":{"1":1,"2":0,"3":1,"4":1,"5":0}}}}'];
        });

        $ratings = $api->reviewRatings('proj_abc', ['14'], 'https://shop.example');

        self::assertStringEndsWith('/discussions/proj_abc/post-counts?thread=14&namespace=reviews', $url);
        self::assertSame([14 => ['count' => 3, 'average' => 2.67, 'counts' => [1 => 1, 3 => 1, 4 => 1]]], $ratings);
    }
}
