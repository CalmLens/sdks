<?php

declare(strict_types=1);

namespace CalmLens\Moderation\Tests;

use PHPUnit\Framework\TestCase;

/** The add-on's XenForo data files agree with its code, so an install registers every option, route and extension it uses. */
final class AddOnDataTest extends TestCase
{
    private const ADDON = __DIR__ . '/../addon';

    private static function xml(string $file): \SimpleXMLElement
    {
        $xml = simplexml_load_file(self::ADDON . "/_data/$file");
        self::assertNotFalse($xml, "$file is not well-formed");
        return $xml;
    }

    public function testEveryOptionTheCodeReadsIsRegisteredWithItsPhrases(): void
    {
        preg_match_all('/options\(\)->(calmlens\w+)|\$options->(calmlens\w+)/', (string) file_get_contents(self::ADDON . '/Forum.php'), $matches);
        $read = array_values(array_unique(array_filter([...$matches[1], ...$matches[2]])));
        $options = array_map(static fn ($option) => (string) $option['option_id'], iterator_to_array(self::xml('options.xml')->option, false));
        $phrases = array_map(static fn ($phrase) => (string) $phrase['title'], iterator_to_array(self::xml('phrases.xml')->phrase, false));

        self::assertCount(7, $read);
        foreach ($read as $option) {
            self::assertContains($option, $options);
            self::assertContains("option.$option", $phrases);
        }
    }

    public function testEveryClassExtensionExtendsTheClassItIsRegisteredFor(): void
    {
        $extensions = iterator_to_array(self::xml('class_extensions.xml')->extension, false);
        self::assertNotSame([], $extensions);
        foreach ($extensions as $extension) {
            $to = (string) $extension['to_class'];
            $file = self::ADDON . '/' . str_replace('\\', '/', substr($to, strlen('CalmLens\\Moderation\\'))) . '.php';
            self::assertFileExists($file);
            $short = substr((string) $extension['from_class'], strrpos((string) $extension['from_class'], '\\') + 1);
            self::assertMatchesRegularExpression("/class $short extends XFCP_$short\\b/", (string) file_get_contents($file));
        }
    }

    public function testTheWebhookRouteAndJobsNameClassesThatExist(): void
    {
        $controller = (string) self::xml('routes.xml')->route['controller'];
        self::assertSame('CalmLens\Moderation:Webhook', $controller);
        self::assertFileExists(self::ADDON . '/Pub/Controller/Webhook.php');
        preg_match_all("/'CalmLens\\\\Moderation:(\\w+)'/", (string) file_get_contents(self::ADDON . '/Forum.php')
            . file_get_contents(self::ADDON . '/Pub/Controller/Webhook.php'), $jobs);
        $names = array_values(array_unique($jobs[1]));
        sort($names);
        self::assertSame(['ApplyDecision', 'CheckPost', 'RecordReview'], $names);
        foreach ($jobs[1] as $job) {
            self::assertFileExists(self::ADDON . "/Job/$job.php");
        }
    }

    public function testTheVersionMatchesTheAddOnJson(): void
    {
        $addon = json_decode((string) file_get_contents(self::ADDON . '/addon.json'), true, flags: JSON_THROW_ON_ERROR);
        [$major, $minor, $patch] = array_map('intval', explode('.', $addon['version_string']));
        self::assertSame($major * 1000000 + $minor * 10000 + $patch * 100 + 70, $addon['version_id']);
        self::assertSame("'{$addon['version_string']}'", self::constant('VERSION'));
    }

    private static function constant(string $name): string
    {
        preg_match("/const $name = ('[^']*')/", (string) file_get_contents(self::ADDON . '/Forum.php'), $match);
        return $match[1] ?? '';
    }
}
