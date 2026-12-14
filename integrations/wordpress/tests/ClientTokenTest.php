<?php

namespace CalmLens\WordPress\Tests;

use CalmLens\WordPress\ClientToken;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class ClientTokenTest extends TestCase
{
    /** Tokens the TypeScript `signClientToken` signed, from fixtures/client-token.ts. */
    public static function typeScriptTokens(): iterable
    {
        $fixtures = json_decode(file_get_contents(__DIR__ . '/fixtures/client-token.json'), true, flags: JSON_THROW_ON_ERROR);
        foreach ($fixtures as $fixture) {
            yield $fixture['name'] => [$fixture['input'], $fixture['token']];
        }
    }

    #[DataProvider('typeScriptTokens')]
    public function testSignsTheSameBytesAsTheTypeScriptSigner(array $input, string $expected): void
    {
        $token = ClientToken::sign($input['apiKey'], $input['projectId'], $input['author'], $input['expiresInSeconds'] ?? null, $input['now']);

        self::assertSame($expected, $token);
    }
}
