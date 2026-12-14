<?php

namespace Drupal\Tests\calmlens\Unit;

use CalmLens\ClientTokens;
use Drupal\calmlens\CalmLens;
use Drupal\calmlens\CommentsElement;
use PHPUnit\Framework\TestCase;

final class CommentsElementTest extends TestCase
{
    private const API_KEY = 'clsk_test_0123456789abcdef';

    /** @return array<string, mixed> the claims of a client token */
    private static function claims(string $token): array
    {
        self::assertStringStartsWith('clct_', $token);
        [$body] = explode('.', substr($token, strlen('clct_')));
        return json_decode((string) base64_decode(strtr($body, '-_', '+/')), true, flags: JSON_THROW_ON_ERROR);
    }

    public function testAVisitorGetsTheThreadWithoutAToken(): void
    {
        $attributes = CommentsElement::attributes('proj_abc', 'node-12', 'https://example.com/node/12', 'Hello', null, new ClientTokens(self::API_KEY, 'proj_abc'));
        self::assertSame(['project-id' => 'proj_abc', 'thread' => 'node-12', 'url' => 'https://example.com/node/12', 'page-title' => 'Hello'], $attributes);
    }

    public function testASignedInUserGetsATokenForTheirDrupalAccount(): void
    {
        $attributes = CommentsElement::attributes('proj_abc', 'node-12', 'https://example.com/node/12', 'Hello',
            ['id' => 5, 'name' => ' Ada ', 'email' => 'ada@example.com'], new ClientTokens(self::API_KEY, 'proj_abc'));
        $claims = self::claims($attributes['token']);
        self::assertSame('proj_abc', $claims['p']);
        self::assertSame(['u' => 'drupal-user-5', 'n' => 'Ada', 'm' => 'ada@example.com'], $claims['a']);
        self::assertLessThanOrEqual((time() + CommentsElement::TOKEN_SECONDS) * 1000 + 1000, $claims['e']);
    }

    public function testAnotherApiUrlIsPassedToTheElement(): void
    {
        $attributes = CommentsElement::attributes('proj_abc', 'node-1', 'u', 't', null, null, 'http://localhost:6201/v1');
        self::assertSame('http://localhost:6201/v1', $attributes['base-url']);
        self::assertArrayNotHasKey('base-url', CommentsElement::attributes('proj_abc', 'node-1', 'u', 't', null, null, CalmLens::DEFAULT_BASE_URL));
    }
}
