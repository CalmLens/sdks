<?php

namespace CalmLens\WordPress\Tests;

use CalmLens\WordPress\Admin;
use CalmLens\WordPress\Api;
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
}
