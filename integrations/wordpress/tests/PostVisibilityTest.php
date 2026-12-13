<?php

namespace CalmLens\WordPress\Tests;

use CalmLens\WordPress\Plugin;
use CalmLens\WordPress\WordPressComments;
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
}
