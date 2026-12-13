<?php

namespace CalmLens\WordPress\Tests;

use CalmLens\WordPress\CommenterToken;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class CommenterTokenTest extends TestCase
{
    /** Tokens the TypeScript `signCommenterToken` signed, from fixtures/commenter-token.ts. */
    public static function typeScriptTokens(): iterable
    {
        $fixtures = json_decode(file_get_contents(__DIR__ . '/fixtures/commenter-token.json'), true, flags: JSON_THROW_ON_ERROR);
        foreach ($fixtures as $fixture) {
            yield $fixture['name'] => [$fixture['input'], $fixture['token']];
        }
    }

    #[DataProvider('typeScriptTokens')]
    public function testSignsTheSameBytesAsTheTypeScriptSigner(array $input, string $expected): void
    {
        $token = CommenterToken::sign($input['apiKey'], $input['projectId'], $input['user'], $input['expiresInSeconds'] ?? null, $input['now']);

        self::assertSame($expected, $token);
    }
}
