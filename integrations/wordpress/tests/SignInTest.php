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
        self::assertMatchesRegularExpression('/<calmlens-comments [^>]*>.*<\/calmlens-comments><script>/', $html);
        self::assertSame(1, preg_match('/e\.getToken=async\(\)=>(.*?);/', $html, $match));
        return json_decode($match[1], flags: JSON_THROW_ON_ERROR);
    }

    public function testGivesASignedInUserATokenForTheirAuthorId(): void
    {
        FakeWordPress::$userId = 7;

        $token = self::getTokenValue(Plugin::element(FakeWordPress::post(1)));

        self::assertIsString($token);
        self::assertStringStartsWith('clct_', $token);
        $claims = json_decode(base64_decode(strtr(explode('.', substr($token, 5))[0], '-_', '+/')), true);
        self::assertSame('wp-user-7', $claims['a']['u']);
        self::assertSame('proj_abc', $claims['p']);
    }

    public function testTellsTheWidgetAVisitorIsSignedOutSoItEndsAnEarlierUsersSession(): void
    {
        $html = Plugin::element(FakeWordPress::post(1));

        self::assertNull(self::getTokenValue($html));
        self::assertStringNotContainsString(' token=', $html);
    }

    public function testAsksGravatarFor404SoDefaultPlaceholdersAreNotBilledAndRespectsShowAvatars(): void
    {
        FakeWordPress::$userId = 7;
        FakeWordPress::$avatarUrl = 'https://secure.gravatar.com/avatar/abc';

        $token = self::getTokenValue(Plugin::element(FakeWordPress::post(1)));
        self::assertIsString($token);
        $claims = json_decode(base64_decode(strtr(explode('.', substr($token, 5))[0], '-_', '+/')), true);
        self::assertSame(['default' => '404'], FakeWordPress::$avatarArgs);
        self::assertSame('https://secure.gravatar.com/avatar/abc?d=404', $claims['a']['a']);

        FakeWordPress::$avatarArgs = null;
        FakeWordPress::$options['show_avatars'] = '0';
        $noAvatarToken = self::getTokenValue(Plugin::element(FakeWordPress::post(1)));
        self::assertIsString($noAvatarToken);
        $noAvatarClaims = json_decode(base64_decode(strtr(explode('.', substr($noAvatarToken, 5))[0], '-_', '+/')), true);
        self::assertNull(FakeWordPress::$avatarArgs);
        self::assertArrayNotHasKey('a', $noAvatarClaims['a']);
    }
}
