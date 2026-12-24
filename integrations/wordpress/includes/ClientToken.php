<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Signs client tokens, which sign a WordPress user in to CalmLens Comments without a second
 * account. The format matches the JS SDK's `clientTokens.sign` byte for byte: `clct_`, the
 * base64url JSON claims, `.`, and the HMAC-SHA256 (keyed with the hex SHA-256 of the API key) of
 * "calmlens-client-token:v1:" and the claims.
 */
final class ClientToken
{
    public const PREFIX = 'clct_';
    public const DEFAULT_TTL_SECONDS = 600;
    public const MAX_TTL_SECONDS = 3600;
    private const SIGNING_CONTEXT = 'calmlens-client-token:v1:';

    /**
     * @param array{id: string, name?: ?string, avatarUrl?: ?string, email?: ?string, verified?: list<string>} $author `verified` lists the review threads
     *        the author is a verified buyer in.
     * @param ?int $now milliseconds since the Unix epoch; the current time when null.
     */
    public static function sign(
        #[\SensitiveParameter] string $apiKey,
        string $projectId,
        array $author,
        ?int $expiresInSeconds = null,
        ?int $now = null,
    ): string {
        $ttl = min($expiresInSeconds ?? self::DEFAULT_TTL_SECONDS, self::MAX_TTL_SECONDS);
        $now ??= (int) floor(microtime(true) * 1000);
        $authorClaims = ['u' => $author['id']];
        if (isset($author['name'])) {
            $authorClaims['n'] = $author['name'];
        }
        if (($author['avatarUrl'] ?? '') !== '') {
            $authorClaims['a'] = $author['avatarUrl'];
        }
        if (($author['email'] ?? '') !== '') {
            $authorClaims['m'] = $author['email'];
        }
        if (($author['verified'] ?? []) !== []) {
            $authorClaims['v'] = $author['verified'];
        }
        $claims = [
            'v' => 1,
            'p' => $projectId,
            'k' => self::keyPrefix($apiKey),
            'e' => $now + $ttl * 1000,
            'a' => $authorClaims,
        ];
        $body = self::base64Url(self::json($claims));
        $signature = hash_hmac('sha256', self::SIGNING_CONTEXT . $body, hash('sha256', $apiKey));
        return self::PREFIX . $body . '.' . $signature;
    }

    /** The prefix that identifies the API key: 13 characters of a `clsk_` key, otherwise 8. */
    public static function keyPrefix(#[\SensitiveParameter] string $apiKey): string
    {
        return substr($apiKey, 0, str_starts_with($apiKey, 'clsk_') ? 13 : 8);
    }

    /** JSON as JavaScript's `JSON.stringify` writes it: no escaped slashes, Unicode or line separators. */
    private static function json(array $claims): string
    {
        return json_encode(
            $claims,
            JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_LINE_TERMINATORS
            | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR,
        );
    }

    private static function base64Url(string $value): string
    {
        return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
    }
}
