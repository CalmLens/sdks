<?php

namespace CalmLens\WordPress\Tests;

use CalmLens\WordPress\Api;
use CalmLens\WordPress\ApiException;
use PHPUnit\Framework\TestCase;

final class ApiTest extends TestCase
{
    /** @var list<array{method: string, url: string, headers: array<string, string>, body: ?string}> */
    private array $sent = [];

    private function api(int $status, string $body): Api
    {
        return new Api('https://api.example/v1/', 'clsk_live_secret', function (string $method, string $url, array $headers, ?string $requestBody) use ($status, $body) {
            $this->sent[] = ['method' => $method, 'url' => $url, 'headers' => $headers, 'body' => $requestBody];
            return ['status' => $status, 'body' => $body];
        });
    }

    public function testAsksForCountsFromTheSiteOriginWithoutTheApiKey(): void
    {
        $counts = $this->api(200, '{"counts":{"7":3,"a b":1}}')->commentCounts('site_x', ['7', 'a b'], 'https://blog.example');

        self::assertSame(['7' => 3, 'a b' => 1], $counts);
        self::assertSame('https://api.example/v1/comment-sites/site_x/comment-counts?thread=7&thread=a%20b', $this->sent[0]['url']);
        self::assertSame('https://blog.example', $this->sent[0]['headers']['Origin']);
        self::assertArrayNotHasKey('X-Api-Key', $this->sent[0]['headers']);
    }

    public function testImportsWithTheApiKey(): void
    {
        $result = $this->api(200, '{"imported":1,"skipped":0,"failed":[]}')->importComments('site_x', [['id' => '1']], true);

        self::assertSame(1, $result['imported']);
        self::assertSame(['POST', 'https://api.example/v1/sites/site_x/comment-imports'], [$this->sent[0]['method'], $this->sent[0]['url']]);
        self::assertSame('clsk_live_secret', $this->sent[0]['headers']['X-Api-Key']);
        self::assertSame(['comments' => [['id' => '1']], 'classify' => true], json_decode($this->sent[0]['body'], true));
    }

    public function testRaisesTheApiErrorCode(): void
    {
        try {
            $this->api(404, '{"code":"site/not-found","message":"Not found"}')->getSite('site_x');
            self::fail('Expected an error');
        } catch (ApiException $error) {
            self::assertSame(['site/not-found', 404], [$error->errorCode, $error->status]);
        }
    }
}
