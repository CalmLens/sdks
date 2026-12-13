<?php

declare(strict_types=1);

namespace CalmLens\Phpbb\Tests;

use calmlens\moderation\forum;
use PHPUnit\Framework\TestCase;

/** The extension's helpers, and its files agreeing with each other so phpBB registers what the code uses. */
final class ExtensionTest extends TestCase
{
    private const EXTENSION = __DIR__ . '/../extension';

    private static function read(string $file): string
    {
        return (string) file_get_contents(self::EXTENSION . "/$file");
    }

    public function testReadsAPostAsMembersSeeIt(): void
    {
        self::assertSame("Fish & chips\n\nIt's <great>", forum::text('It&#39;s &lt;great&gt;', 'abc', 'Fish &amp; chips'));
        self::assertSame('A reply', forum::text('A reply', 'abc'));
    }

    public function testChecksImageAttachmentsByTheirType(): void
    {
        self::assertSame('image/jpeg', forum::image_type('image/jpg'));
        self::assertSame('image/png', forum::image_type('IMAGE/PNG; charset=binary'));
        self::assertNull(forum::image_type('application/pdf'));
    }

    public function testTheMigrationAddsEverySettingTheExtensionReads(): void
    {
        $migration = self::read('migrations/install.php');
        foreach (forum::CONFIG as $key) {
            self::assertStringContainsString("['config.add', ['$key',", $migration);
        }
        foreach (forum::SECRETS as $key) {
            self::assertStringContainsString("['config_text.add', ['$key',", $migration);
        }
    }

    public function testTheSettingsPageHasALabelForEveryLanguageKeyItUses(): void
    {
        $lang = [];
        define('IN_PHPBB', true);
        foreach (['common', 'info_acp_calmlens'] as $file) {
            include self::EXTENSION . "/language/en/$file.php";
        }
        preg_match_all("/lang\\('([A-Z_]+)'/", self::read('adm/style/calmlens_settings.html') . self::read('acp/main_module.php'), $used);
        foreach (['CHECK_IMAGES', 'HOLD_UNDECIDED', 'CHECK_MODERATORS'] as $setting) {
            $used[1][] = "CALMLENS_$setting";
            $used[1][] = "CALMLENS_{$setting}_EXPLAIN";
        }
        $core = ['COLON', 'YES', 'NO', 'SUBMIT', 'FORM_INVALID', 'CONFIG_UPDATED'];
        // `lang('CALMLENS_' ~ setting)` in the template's loop names the settings added above.
        $named = array_filter($used[1], static fn (string $key) => !str_ends_with($key, '_'));
        foreach (array_diff(array_unique($named), $core) as $key) {
            self::assertArrayHasKey($key, $lang);
        }
    }

    public function testServicesAndTheWebhookRouteNameClassesThatExist(): void
    {
        preg_match_all('/class: (calmlens\\\\moderation\\\\[\w\\\\]+)/', self::read('config/services.yml'), $classes);
        self::assertCount(3, $classes[1]);
        foreach ($classes[1] as $class) {
            self::assertFileExists(self::EXTENSION . '/' . str_replace('\\', '/', substr($class, strlen('calmlens\\moderation\\'))) . '.php');
        }
        self::assertStringContainsString('calmlens.moderation.controller.webhook:handle', self::read('config/routing.yml'));
        self::assertStringContainsString('calmlens.moderation.controller.webhook:', self::read('config/services.yml'));
    }

    public function testTheVersionMatchesTheExtensionsComposerJson(): void
    {
        $manifest = json_decode(self::read('composer.json'), true, flags: JSON_THROW_ON_ERROR);
        self::assertSame($manifest['version'], forum::VERSION);
        self::assertSame('calmlens/moderation', $manifest['name']);
    }
}
