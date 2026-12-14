<?php

namespace CalmLens\WordPress\Tests;

use CalmLens\WordPress\Api;
use CalmLens\WordPress\ApiException;
use PHPUnit\Framework\TestCase;

final class ApiTest extends TestCase
{
    /** @var list<array{method: string, url: string, headers: array<string, string>, body: ?string, timeout: int}> */
    private array $sent = [];

    private function api(int $status, string $body): Api
    {
        return new Api('https://api.example/v1/', 'clsk_live_secret', function (string $method, string $url, array $headers, ?string $requestBody, int $timeout) use ($status, $body) {
            $this->sent[] = ['method' => $method, 'url' => $url, 'headers' => $headers, 'body' => $requestBody, 'timeout' => $timeout];
            return ['status' => $status, 'body' => $body];
        });
    }

    public function testAsksForCountsFromTheSiteOriginWithoutTheApiKey(): void
    {
        $counts = $this->api(200, '{"counts":{"7":3,"a b":1}}')->postCounts('proj_x', ['7', 'a b'], 'https://blog.example');

        self::assertSame(['7' => 3, 'a b' => 1], $counts);
        self::assertSame('https://api.example/v1/discussions/proj_x/post-counts?thread=7&thread=a%20b', $this->sent[0]['url']);
        self::assertSame('https://blog.example', $this->sent[0]['headers']['Origin']);
        self::assertArrayNotHasKey('X-Api-Key', $this->sent[0]['headers']);
        // Pages wait on it as they render, so it gives up quickly.
        self::assertSame(Api::COUNTS_TIMEOUT, $this->sent[0]['timeout']);
    }

    public function testImportsWithTheApiKey(): void
    {
        $result = $this->api(200, '{"imported":1,"skipped":0,"failed":[]}')->importDiscussions('proj_x', [['id' => '1']], true);

        self::assertSame(1, $result['imported']);
        self::assertSame(['POST', 'https://api.example/v1/projects/proj_x/discussion-imports'], [$this->sent[0]['method'], $this->sent[0]['url']]);
        self::assertSame('clsk_live_secret', $this->sent[0]['headers']['X-Api-Key']);
        self::assertSame(['posts' => [['id' => '1']], 'classify' => true], json_decode($this->sent[0]['body'], true));
    }

    public function testSendsUpdateAndGivesImportsLongerToAnswer(): void
    {
        $this->api(200, '{"imported":0,"updated":1,"skipped":0,"failed":[]}')->importDiscussions('proj_x', [['id' => '1']], false, true);

        self::assertSame(['posts' => [['id' => '1']], 'update' => true], json_decode($this->sent[0]['body'], true));
        self::assertSame(Api::IMPORT_TIMEOUT, $this->sent[0]['timeout']);
    }

    public function testOnlyTimeoutsThrottlingAndServerErrorsAreWorthRetrying(): void
    {
        self::assertTrue((new ApiException('network/failed', 'Timed out'))->isRetryable());
        self::assertTrue((new ApiException('http/504', 'Gateway timeout', 504))->isRetryable());
        self::assertTrue((new ApiException('rate-limit/exceeded', 'Slow down', 429))->isRetryable());
        self::assertFalse((new ApiException('auth/invalid-key', 'Invalid key', 401))->isRetryable());
        self::assertFalse((new ApiException('validation/too-big', 'Too big', 400))->isRetryable());
    }

    public function testFetchesProjectSettingsWithTheApiKey(): void
    {
        $settings = $this->api(200, '{"projectId":"proj_x","revision":1,"settings":{"origins":["https://blog.example"]}}')->getProjectSettings('proj_x');

        self::assertSame('proj_x', $settings['projectId']);
        self::assertSame(['GET', 'https://api.example/v1/projects/proj_x/settings'], [$this->sent[0]['method'], $this->sent[0]['url']]);
        self::assertSame('clsk_live_secret', $this->sent[0]['headers']['X-Api-Key']);
    }

    public function testRaisesTheApiErrorCode(): void
    {
        try {
            $this->api(404, '{"code":"project/not-found","message":"Not found"}')->getProjectSettings('proj_x');
            self::fail('Expected an error');
        } catch (ApiException $error) {
            self::assertSame(['project/not-found', 404], [$error->errorCode, $error->status]);
        }
    }
}
