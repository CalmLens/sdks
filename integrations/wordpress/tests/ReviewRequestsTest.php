<?php

namespace CalmLens\WordPress\Tests;

use CalmLens\WordPress\Plugin;
use CalmLens\WordPress\ReviewRequests;
use CalmLens\WordPress\WooCommerceReviewRequests;
use PHPUnit\Framework\Attributes\PreserveGlobalState;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/FakeWordPress.php';

/** Buyers are asked for reviews by email, and its links open a verified review. */
#[RunTestsInSeparateProcesses]
#[PreserveGlobalState(false)]
final class ReviewRequestsTest extends TestCase
{
    private const KETTLE = 14;
    private const MUG = 15;

    protected function setUp(): void
    {
        require_once __DIR__ . '/FakeWooCommerce.php';
        if (!defined('CALMLENS_COMMENTS_DIR')) {
            define('CALMLENS_COMMENTS_DIR', dirname(__DIR__) . '/');
        }
        if (!defined('ABSPATH')) {
            define('ABSPATH', '/');
        }
        if (!defined('DAY_IN_SECONDS')) {
            define('DAY_IN_SECONDS', 86400);
        }
        FakeWordPress::reset();
        FakeWordPress::$options += [
            'calmlens_comments_api_key' => 'clsk_test_0123456789abcdef',
            'calmlens_comments_reviews' => '1',
            'woocommerce_enable_reviews' => 'yes',
            'woocommerce_enable_review_rating' => 'yes',
            'woocommerce_review_rating_verification_required' => 'no',
            'woocommerce_review_rating_verification_label' => 'yes',
            'woocommerce_calmlens_review_request_settings' => ['enabled' => 'yes', 'delay' => '3'],
        ];
        foreach ([self::KETTLE, self::MUG] as $id) {
            FakeWordPress::post($id)->post_type = 'product';
        }
    }

    /** @return list<string> the review links in the last email. */
    private static function links(): array
    {
        preg_match_all('/\S+calmlens_review=\S+/', end(\WooCommerce::$sent)['message'], $match);
        return $match[0];
    }

    /** Opens a link's query on a product, and returns the author its page signs in. */
    private static function open(string $link, int $productId): ?array
    {
        parse_str((string) parse_url($link, PHP_URL_QUERY), $_GET);
        $token = Plugin::clientToken(FakeWordPress::$posts[$productId]);
        return $token === null ? null
            : json_decode(base64_decode(strtr(substr(explode('.', $token)[0], 5), '-_', '+/')), true, flags: JSON_THROW_ON_ERROR)['a'];
    }

    public function testQueuesTheEmailForTheChosenDaysAfterCompletion(): void
    {
        new \WC_Order(1, [self::KETTLE]);
        ReviewRequests::schedule(1);

        self::assertCount(1, \WooCommerce::$scheduled);
        self::assertSame([1], \WooCommerce::$scheduled[0]['args']);
        self::assertEqualsWithDelta(time() + 3 * 86400, \WooCommerce::$scheduled[0]['timestamp'], 5);
    }

    public function testQueuesNothingWhenOffOrForAnOldOrder(): void
    {
        $order = new \WC_Order(1, [self::KETTLE]);
        // Off until the shop turns it on.
        unset(FakeWordPress::$options['woocommerce_calmlens_review_request_settings']);
        ReviewRequests::schedule(1);
        FakeWordPress::$options['woocommerce_calmlens_review_request_settings'] = ['enabled' => 'yes'];
        $order->created = time() - 91 * 86400;
        ReviewRequests::schedule(1);

        self::assertSame([], \WooCommerce::$scheduled);
    }

    public function testAsksOncePerOrderAndProduct(): void
    {
        new \WC_Order(1, [self::KETTLE]);
        new \WC_Order(2, [self::KETTLE, self::MUG]);
        ReviewRequests::send(1);
        ReviewRequests::send(1);
        self::assertCount(1, \WooCommerce::$sent);
        self::assertSame('riley@example.com', \WooCommerce::$sent[0]['to']);

        ReviewRequests::send(2);
        self::assertCount(1, self::links());
        self::assertStringContainsString('p=' . self::MUG, self::links()[0]);
    }

    public function testLeavesOutRefundsAndProductsClosedToReviews(): void
    {
        $order = new \WC_Order(1, [self::KETTLE, self::MUG]);
        $order->refunded = [self::KETTLE];
        FakeWordPress::$posts[self::MUG]->comment_status = 'closed';
        ReviewRequests::send(1);
        self::assertSame([], \WooCommerce::$sent);

        // Refunded after the email was queued.
        $refunded = new \WC_Order(2, [self::MUG]);
        FakeWordPress::$posts[self::MUG]->comment_status = 'open';
        $refunded->status = 'refunded';
        ReviewRequests::send(2);
        self::assertSame([], \WooCommerce::$sent);
    }

    public function testTheLinkSignsAGuestInAsAVerifiedBuyerOfTheOrdersProducts(): void
    {
        $order = new \WC_Order(1, [self::KETTLE]);
        ReviewRequests::send(1);
        [$link] = self::links();

        $author = self::open($link, self::KETTLE);
        self::assertStringStartsWith('wp-buyer-', $author['u']);
        self::assertSame('Riley O.', $author['n']);
        self::assertSame('riley@example.com', $author['m']);
        self::assertSame(['14'], $author['v']);

        self::assertNull(self::open($link, self::MUG), 'a product that isn’t in the order');
        self::assertNull(self::open(str_replace('calmlens_review=1-', 'calmlens_review=2-', $link), self::KETTLE), 'an altered link');
        $order->status = 'refunded';
        self::assertNull(self::open($link, self::KETTLE), 'a refunded order');
    }

    public function testTheLinkStopsWorkingAfterItsExpiry(): void
    {
        new \WC_Order(1, [self::KETTLE]);
        $claims = '1-' . (time() - 1);
        ReviewRequests::unsubscribeUrl('riley@example.com');
        $signature = hash_hmac('sha256', "review:$claims", FakeWordPress::$options[ReviewRequests::SECRET]);
        self::assertNull(self::open("https://shop.example/?calmlens_review=$claims-$signature", self::KETTLE));

        $claims = '1-' . (time() + 60);
        $signature = hash_hmac('sha256', "review:$claims", FakeWordPress::$options[ReviewRequests::SECRET]);
        self::assertNotNull(self::open("https://shop.example/?calmlens_review=$claims-$signature", self::KETTLE));
    }

    public function testASignedInUserReviewsAsThemselves(): void
    {
        new \WC_Order(1, [self::KETTLE]);
        ReviewRequests::send(1);
        FakeWordPress::$userId = 7;

        $author = self::open(self::links()[0], self::KETTLE);
        self::assertSame('wp-user-7', $author['u']);
        self::assertArrayNotHasKey('v', $author);
    }

    public function testUnsubscribesOnlyOnPostAndForEveryLaterOrder(): void
    {
        new \WC_Order(1, [self::KETTLE]);
        new \WC_Order(2, [self::MUG]);
        ReviewRequests::send(1);
        self::assertSame(1, preg_match('/List-Unsubscribe: <([^>]+)>/', \WooCommerce::$sent[0]['headers'], $match));
        parse_str((string) parse_url($match[1], PHP_URL_QUERY), $_GET);

        // A mail scanner opening the link.
        $_SERVER['REQUEST_METHOD'] = 'GET';
        self::assertSame(200, self::handleLink());
        self::assertFalse(ReviewRequests::hasOptedOut('riley@example.com'));

        $_SERVER['REQUEST_METHOD'] = 'POST';
        self::assertSame(200, self::handleLink());
        self::assertTrue(ReviewRequests::hasOptedOut('Riley@Example.com'));
        ReviewRequests::send(2);
        self::assertCount(1, \WooCommerce::$sent);

        $_GET[ReviewRequests::UNSUBSCRIBE_PARAMETER] = 'someone-else';
        self::assertSame(400, self::handleLink());
    }

    public function testWooCommercesOwnRequestStopsOnlyWhileProductsShowCalmLensReviews(): void
    {
        self::assertFalse(WooCommerceReviewRequests::emailEnabled(true));

        FakeWordPress::$options['calmlens_comments_reviews'] = '';
        self::assertTrue(WooCommerceReviewRequests::emailEnabled(true));
        self::assertFalse(WooCommerceReviewRequests::emailEnabled(false));
        self::assertSame('/woo.php', WooCommerceReviewRequests::pageTemplate('/woo.php', 'order/customer-review-order.php'));
    }

    public function testWooCommercesReviewPageLeadsToTheProductsCalmLensReviews(): void
    {
        $order = new \WC_Order(1, [self::KETTLE, self::MUG]);
        $order->refunded = [self::MUG];
        // Asking about the order doesn't take its products off the page.
        ReviewRequests::send(1);

        ob_start();
        include WooCommerceReviewRequests::pageTemplate('/woo.php', 'order/customer-review-order.php');
        preg_match_all('/href="([^"]+)"/', (string) ob_get_clean(), $match);
        self::assertSame([get_permalink(FakeWordPress::$posts[self::KETTLE]) . '#reviews'], $match[1]);

        self::assertSame('/woo.php', WooCommerceReviewRequests::pageTemplate('/woo.php', 'order/order-details.php'));
    }

    /** The status of the page the link shows. */
    private static function handleLink(): int
    {
        try {
            ReviewRequests::handleLink();
        } catch (\RuntimeException $response) {
            return $response->getCode();
        }
        self::fail('The link showed no page.');
    }
}
