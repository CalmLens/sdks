<?php

namespace CalmLens\WordPress;

/**
 * Signs commenter tokens, which sign a WordPress user in to CalmLens Comments without a second
 * account. The format matches the JS SDK's `signCommenterToken` byte for byte: `clct_`, the
 * base64url JSON claims, `.`, and the HMAC-SHA256 (keyed with the hex SHA-256 of the API key) of
 * "calmlens-commenter-token:v1:" and the claims.
 */
final class CommenterToken
{
    public const PREFIX = 'clct_';
    public const DEFAULT_TTL_SECONDS = 600;
    public const MAX_TTL_SECONDS = 3600;
    private const SIGNING_CONTEXT = 'calmlens-commenter-token:v1:';

    /**
     * @param array{id: string, name: string, avatarUrl?: ?string, email?: ?string} $user
     * @param ?int $now milliseconds since the Unix epoch; the current time when null.
     */
    public static function sign(
        #[\SensitiveParameter] string $apiKey,
        string $projectId,
        array $user,
        ?int $expiresInSeconds = null,
        ?int $now = null,
    ): string {
        $ttl = min($expiresInSeconds ?? self::DEFAULT_TTL_SECONDS, self::MAX_TTL_SECONDS);
        $now ??= (int) floor(microtime(true) * 1000);
        $claims = [
            'v' => 1,
            'p' => $projectId,
            'k' => self::keyPrefix($apiKey),
            'e' => $now + $ttl * 1000,
            'u' => $user['id'],
            'n' => $user['name'],
        ];
        if (($user['avatarUrl'] ?? '') !== '') {
            $claims['a'] = $user['avatarUrl'];
        }
        if (($user['email'] ?? '') !== '') {
            $claims['m'] = $user['email'];
        }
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
