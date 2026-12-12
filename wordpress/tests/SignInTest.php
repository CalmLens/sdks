<?php

namespace CalmLens\WordPress\Tests;

use CalmLens\WordPress\Plugin;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/FakeWordPress.php';

/** The comment area follows WordPress's sign-in, logout included. */
final class SignInTest extends TestCase
{
    protected function setUp(): void
    {
        FakeWordPress::reset();
        FakeWordPress::$options['calmlens_comments_api_key'] = 'clsk_test_0123456789abcdef';
    }

    /** The value the element's `getToken` resolves to, read from the script after it. */
    private static function getTokenValue(string $html): mixed
    {
        self::assertMatchesRegularExpression('/<calmlens-comments [^>]*><\/calmlens-comments><script>/', $html);
        self::assertSame(1, preg_match('/previousElementSibling\.getToken=async\(\)=>(.*?);<\/script>/', $html, $match));
        return json_decode($match[1], flags: JSON_THROW_ON_ERROR);
    }

    public function testGivesASignedInUserATokenForTheirCommenterId(): void
    {
        FakeWordPress::$userId = 7;

        $token = self::getTokenValue(Plugin::element(FakeWordPress::post(1)));

        self::assertIsString($token);
        $claims = json_decode(base64_decode(strtr(explode('.', substr($token, 5))[0], '-_', '+/')), true);
        self::assertSame('wp-user-7', $claims['u']);
        self::assertSame('site_abc', $claims['s']);
    }

    public function testTellsTheWidgetAVisitorIsSignedOutSoItEndsAnEarlierUsersSession(): void
    {
        $html = Plugin::element(FakeWordPress::post(1));

        self::assertNull(self::getTokenValue($html));
        self::assertStringNotContainsString(' token=', $html);
    }
}
