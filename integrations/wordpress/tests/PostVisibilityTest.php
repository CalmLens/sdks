<?php

namespace CalmLens\WordPress\Tests;

use CalmLens\WordPress\Plugin;
use CalmLens\WordPress\WordPressComments;
use PHPUnit\Framework\Attributes\PreserveGlobalState;
use PHPUnit\Framework\Attributes\RunInSeparateProcess;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/FakeWordPress.php';

/** Only readers who can read a post see or post to its thread, and only public posts are imported. */
final class PostVisibilityTest extends TestCase
{
    protected function setUp(): void
    {
        FakeWordPress::reset();
    }

    public function testShowsTheThreadOnAPublicPostWithCommentsOpen(): void
    {
        self::assertTrue(Plugin::isActiveFor(FakeWordPress::post(1)));
        self::assertFalse(Plugin::isActiveFor(FakeWordPress::post(2, commentStatus: 'closed')));
    }

    public function testKeepsClosedPublishedPostsActiveWhenTheyHaveComments(): void
    {
        FakeWordPress::$remoteHandler = static fn () => [
            'response' => ['code' => 200],
            'body' => '{"counts":{"10":3,"11":0}}',
        ];
        // A closed published post with CalmLens comments stays active even if WordPress's own count is 0.
        self::assertTrue(Plugin::isActiveFor(FakeWordPress::post(10, commentStatus: 'closed')));
        self::assertFalse(Plugin::isActiveFor(FakeWordPress::post(11, commentStatus: 'closed')));
        // A closed post with WordPress comments falls back to them when CalmLens can't be reached.
        FakeWordPress::$transients = [];
        FakeWordPress::$remoteHandler = static fn () => ['response' => ['code' => 503], 'body' => '{}'];
        self::assertTrue(Plugin::isActiveFor(FakeWordPress::post(12, commentStatus: 'closed', commentCount: 2)));
        // Draft, private, future and password-protected posts stay inactive even with comments.
        FakeWordPress::$remoteRequests = [];
        self::assertFalse(Plugin::isActiveFor(FakeWordPress::post(13, 'private', commentStatus: 'closed', commentCount: 2)));
        self::assertFalse(Plugin::isActiveFor(FakeWordPress::post(14, 'draft', commentStatus: 'closed', commentCount: 2)));
        self::assertFalse(Plugin::isActiveFor(FakeWordPress::post(15, 'future', commentStatus: 'closed', commentCount: 2)));
        self::assertFalse(Plugin::isActiveFor(FakeWordPress::post(16, password: 'secret', commentStatus: 'closed', commentCount: 2)));
        self::assertSame([], FakeWordPress::$remoteRequests);
    }

    public function testPrimeCountsBatchesSecondaryQueriesAsWellAsMainQuery(): void
    {
        FakeWordPress::$remoteHandler = static fn () => [
            'response' => ['code' => 200],
            'body' => '{"counts":{"21":4,"22":7}}',
        ];
        $posts = [FakeWordPress::post(21), FakeWordPress::post(22)];
        $secondaryQuery = new \WP_Query(mainQuery: false);

        self::assertSame($posts, Plugin::primeCounts($posts, $secondaryQuery));
        self::assertCount(1, FakeWordPress::$remoteRequests);
        self::assertStringContainsString('thread=21&thread=22', FakeWordPress::$remoteRequests[0]);
        self::assertSame(4, Plugin::commentsNumber(0, 21));
        self::assertSame(7, Plugin::commentsNumber(0, 22));
        // Reading both counts afterwards uses the primed transient cache with no extra requests.
        self::assertCount(1, FakeWordPress::$remoteRequests);

        // Admin queries and single-post results do not trigger batch priming.
        FakeWordPress::$remoteRequests = [];
        FakeWordPress::$isAdmin = true;
        Plugin::primeCounts([FakeWordPress::post(23), FakeWordPress::post(24)], $secondaryQuery);
        FakeWordPress::$isAdmin = false;
        Plugin::primeCounts([FakeWordPress::post(25)], $secondaryQuery);
        self::assertSame([], FakeWordPress::$remoteRequests);
    }

    public function testHidesThreadOfAPasswordProtectedPostUntilThePasswordIsEntered(): void
    {
        $post = FakeWordPress::post(1, password: 'secret');

        self::assertFalse(Plugin::isActiveFor($post));
        FakeWordPress::$passwordEntered = true;
        self::assertTrue(Plugin::isActiveFor($post));
    }

    public function testHidesTheThreadOfPrivateAndDraftPosts(): void
    {
        self::assertFalse(Plugin::isActiveFor(FakeWordPress::post(1, 'private')));
        self::assertFalse(Plugin::isActiveFor(FakeWordPress::post(2, 'draft')));
        self::assertFalse(Plugin::isActiveFor(FakeWordPress::post(3, 'future')));
    }

    public function testImportsOnlyCommentsOnPublicPostsWithoutAPassword(): void
    {
        FakeWordPress::post(1);
        FakeWordPress::post(2, 'private');
        FakeWordPress::post(3, 'draft');
        FakeWordPress::post(4, password: 'secret');
        // The admin running the import may have entered the password: it is still left out.
        FakeWordPress::$passwordEntered = true;
        foreach ([1, 2, 3, 4] as $postId) {
            FakeWordPress::comment($postId * 10, $postId);
        }

        $lines = WordPressComments::importLines([10, 20, 30, 40]);

        self::assertSame(['10'], array_column($lines, 'id'));
        self::assertSame('1', $lines[0]['thread']['key']);
    }

    /** In its own process, since a class can't be undefined again. */
    #[RunInSeparateProcess]
    #[PreserveGlobalState(false)]
    public function testLeavesWooCommerceProductReviewsToWooCommerce(): void
    {
        $product = FakeWordPress::post(1, commentCount: 2);
        $product->post_type = 'product';
        $other = FakeWordPress::post(2, commentCount: 2);
        $other->post_type = 'product';
        FakeWordPress::comment(10, 1);
        // Another plugin's "product" posts take comments like any post.
        self::assertTrue(Plugin::isActiveFor($product));
        self::assertCount(1, WordPressComments::importLines([10]));

        eval('final class WooCommerce {}');
        FakeWordPress::$transients = [];
        FakeWordPress::$remoteRequests = [];

        self::assertFalse(Plugin::isActiveFor($product));
        self::assertSame([], WordPressComments::importLines([10]));
        self::assertSame(2, Plugin::commentsNumber(2, 1));
        Plugin::primeCounts([$product, $other], new \WP_Query());
        self::assertSame([], FakeWordPress::$remoteRequests);
        self::assertTrue(Plugin::isActiveFor(FakeWordPress::post(3)));
    }

    public function testImportsClosedPostsWithClosedThreadStatus(): void
    {
        FakeWordPress::post(1, commentStatus: 'open', commentCount: 1);
        FakeWordPress::post(2, commentStatus: 'closed', commentCount: 1);
        FakeWordPress::comment(10, 1);
        FakeWordPress::comment(20, 2);

        $lines = WordPressComments::importLines([10, 20]);

        self::assertCount(2, $lines);
        self::assertArrayNotHasKey('status', $lines[0]['thread']);
        self::assertSame('closed', $lines[1]['thread']['status']);
    }
}
