<?php

namespace CalmLens\WordPress\Tests;

use CalmLens\WordPress\Admin;
use CalmLens\WordPress\Api;
use CalmLens\WordPress\Settings;
use PHPUnit\Framework\Attributes\RunInSeparateProcess;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/FakeWordPress.php';

final class AdminTest extends TestCase
{
    private function apiWithOrigins(array $origins, string $projectId = 'proj_abc'): Api
    {
        return new Api('https://api.example/v1/', 'clsk_live_secret', static function () use ($origins, $projectId) {
            return [
                'status' => 200,
                'body' => json_encode(['projectId' => $projectId, 'revision' => 1, 'settings' => ['origins' => $origins]], JSON_THROW_ON_ERROR),
            ];
        });
    }

    public function testAcceptsConnectionWhenSiteOriginIsListed(): void
    {
        $result = Admin::checkConnection(
            $this->apiWithOrigins(['https://blog.example.com']),
            'proj_abc',
            'https://Blog.Example.com/blog',
        );

        self::assertSame(['ok' => true, 'name' => 'proj_abc'], $result);
    }

    public function testAcceptsLoopbackWildcardPortOrigins(): void
    {
        $api = $this->apiWithOrigins(['http://localhost:*']);

        self::assertSame(['ok' => true, 'name' => 'proj_abc'], Admin::checkConnection($api, 'proj_abc', 'http://localhost:8080/wp'));
        self::assertSame(['ok' => true, 'name' => 'proj_abc'], Admin::checkConnection($api, 'proj_abc', 'http://localhost'));
    }

    public function testRefusesConnectionWhenOriginsIsEmpty(): void
    {
        $result = Admin::checkConnection(
            $this->apiWithOrigins([]),
            'proj_abc',
            'https://blog.example.com',
        );

        self::assertFalse($result['ok']);
        self::assertSame('project/origin-not-allowed', $result['code']);
        self::assertStringContainsString('https://blog.example.com', $result['message']);
    }

    public function testRefusesConnectionWhenSiteOriginIsNotInOriginsList(): void
    {
        $result = Admin::checkConnection(
            $this->apiWithOrigins(['https://other.example.com', 'https://blog.example.com:8443']),
            'proj_abc',
            'https://blog.example.com/subsite',
        );

        self::assertFalse($result['ok']);
        self::assertSame('project/origin-not-allowed', $result['code']);
        self::assertStringContainsString('https://blog.example.com', $result['message']);
    }

    public function testUsesStoredApiKeyAndEditableInputWhenConstantUndefined(): void
    {
        FakeWordPress::reset();
        FakeWordPress::$options[Settings::API_KEY] = 'clsk_stored';

        self::assertFalse(Settings::apiKeyFromConstant());
        self::assertSame('clsk_stored', Settings::apiKey());

        Admin::settings();
        self::assertCount(2, FakeWordPress::$registeredSettings);

        ob_start();
        Admin::page();
        $html = (string) ob_get_clean();

        self::assertStringContainsString('id="calmlens-api-key"', $html);
        self::assertStringNotContainsString('CALMLENS_COMMENTS_API_KEY', $html);
        self::assertStringContainsString('calmlens_comments_remove_key', $html);
    }

    #[RunInSeparateProcess]
    public function testConstantOverridesStoredApiKeyAndDisablesAdminInput(): void
    {
        FakeWordPress::reset();
        FakeWordPress::$options[Settings::API_KEY] = 'clsk_stored';
        define('CALMLENS_COMMENTS_API_KEY', 'clsk_from_wp_config');

        self::assertTrue(Settings::apiKeyFromConstant());
        self::assertSame('clsk_from_wp_config', Settings::apiKey());
        // Sanitizing an empty submission must keep the stored option rather than copying the constant into DB.
        self::assertSame('clsk_stored', Admin::sanitizeApiKey(''));

        Admin::settings();
        self::assertCount(1, FakeWordPress::$registeredSettings);
        self::assertSame(Settings::PROJECT_ID, FakeWordPress::$registeredSettings[0]['option']);

        ob_start();
        Admin::page();
        $html = (string) ob_get_clean();

        self::assertMatchesRegularExpression('/<input[^>]*id="calmlens-api-key"[^>]*disabled="disabled"/', $html);
        self::assertStringContainsString('CALMLENS_COMMENTS_API_KEY', $html);
        self::assertStringNotContainsString('calmlens_comments_remove_key', $html);
        self::assertMatchesRegularExpression('/<button[^>]*id="calmlens-test"[^>]*>\s*Test connection/', $html);
        self::assertStringNotContainsString('<button type="button" class="button" id="calmlens-test"  disabled="disabled"', $html);
    }
}
