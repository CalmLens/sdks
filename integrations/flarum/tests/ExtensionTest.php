<?php

declare(strict_types=1);

namespace CalmLens\Flarum\Tests;

use CalmLens\Flarum\Forum;
use PHPUnit\Framework\TestCase;

/** The extension's helpers, and its files agreeing with each other so Flarum registers what the code uses. */
final class ExtensionTest extends TestCase
{
    private const ROOT = __DIR__ . '/../extension';

    private static function read(string $file): string
    {
        return (string) file_get_contents(self::ROOT . "/$file");
    }

    public function testReadsADiscussionsFirstPostWithItsTitle(): void
    {
        self::assertSame("A title\n\nThe post", Forum::text('The post', 'A title'));
        self::assertSame('A reply', Forum::text('A reply'));
    }

    public function testTheAdminScreenEditsEverySettingTheExtensionReads(): void
    {
        $admin = self::read('js/src/admin/extend.ts');
        foreach (Forum::SETTINGS as $setting) {
            self::assertStringContainsString("setting: '$setting'", $admin);
        }
        preg_match_all("/setting: '([\\w.]+)'/", $admin, $edited);
        self::assertEqualsCanonicalizing(array_values(Forum::SETTINGS), $edited[1]);
    }

    public function testEveryAdminLabelHasATranslation(): void
    {
        preg_match_all("/label\\('(\\w+)'\\)/", self::read('js/src/admin/extend.ts'), $used);
        $locale = self::read('locale/en.yml');
        self::assertNotSame([], $used[1]);
        foreach (array_unique($used[1]) as $key) {
            self::assertMatchesRegularExpression("/^ {6}$key: /m", $locale);
        }
    }

    public function testTheMigrationCreatesTheTableTheExtensionUses(): void
    {
        $migrations = glob(self::ROOT . '/migrations/*.php') ?: [];
        self::assertCount(1, $migrations);
        self::assertStringContainsString("createTableIfNotExists('" . Forum::TABLE . "'", (string) file_get_contents($migrations[0]));
    }

    public function testExtendPhpRegistersListenersAndHandlersThatExist(): void
    {
        $extend = self::read('extend.php');
        preg_match_all('/\[RecordReview::class, \'(\w+)\'\]/', $extend, $methods);
        self::assertSame(['approved', 'rejected', 'rejected'], $methods[1]);
        foreach (array_unique($methods[1]) as $method) {
            self::assertStringContainsString("public function $method(", self::read('src/Listener/RecordReview.php'));
        }
        foreach (['Api/WebhookHandler', 'Listener/CheckPost', 'Listener/RecordReview'] as $class) {
            self::assertFileExists(self::ROOT . "/src/$class.php");
        }
        self::assertStringContainsString("exemptRoute('calmlens.webhook')", $extend);
        self::assertStringContainsString("'calmlens.webhook', WebhookHandler::class", $extend);
    }

    public function testTheVersionMatchesComposerJson(): void
    {
        $manifest = json_decode(self::read('composer.json'), true, flags: JSON_THROW_ON_ERROR);
        self::assertSame($manifest['version'], Forum::VERSION);
    }
}
