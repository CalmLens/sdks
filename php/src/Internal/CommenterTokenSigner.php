<?php

declare(strict_types=1);

namespace CalmLens\Internal;

use CalmLens\CommenterTokens;
use CalmLens\Model\CommenterToken;

/** @internal */
final class CommenterTokenSigner
{
    /**
     * Signs a commenter token with a fixed clock (`now`, epoch milliseconds), as
     * `CommenterTokens::sign` and `Testing\MockServerClient::signCommenterToken` do. Everything is
     * checked before signing.
     */
    public static function sign(#[\SensitiveParameter] string $apiKey, array $options, int $now): CommenterToken
    {
        Values::knownOptions(array_diff_key($options, ['projectId' => true]), 'commenterTokens.sign');
        $projectId = $options['projectId'] ?? null;
        if (!is_string($projectId) || $projectId === '') {
            Values::invalid('projectId is required');
        }
        $user = $options['user'] ?? null;
        if (!is_array($user) || ($user !== [] && array_is_list($user))) {
            Values::invalid('user is required');
        }
        $id = $user['id'] ?? null;
        // Counted in UTF-16 code units, as the API counts them.
        if (!is_string($id) || $id === '' || self::utf16Length($id) > 256) {
            Values::invalid('user.id must be a string of 1 to 256 characters');
        }
        if (!is_string($user['name'] ?? null)) {
            Values::invalid('user.name must be a string');
        }
        $ttl = $options['expiresInSeconds'] ?? CommenterTokens::DEFAULT_EXPIRES_IN;
        if (!is_int($ttl) || $ttl < 1 || $ttl > CommenterTokens::MAX_EXPIRES_IN) {
            Values::invalid('expiresInSeconds must be a whole number of seconds, 1 to ' . CommenterTokens::MAX_EXPIRES_IN);
        }
        $avatarUrl = self::optionalText($user, 'avatarUrl');
        $email = self::optionalText($user, 'email');
        // One `@` with text either side, no whitespace, at most 320 characters.
        if ($email !== null && (strlen($email) > 320 || preg_match('/^[^\s@]+@[^\s@]+$/uD', $email) !== 1)) {
            Values::invalid('user.email must be an email address');
        }
        $expiresAt = $now + $ttl * 1000;
        $claims = ['v' => 1, 'p' => $projectId, 'k' => substr($apiKey, 0, str_starts_with($apiKey, 'clsk_') ? 13 : 8), 'e' => $expiresAt,
            'u' => $id, 'n' => $user['name']];
        if ($avatarUrl !== null) {
            $claims['a'] = $avatarUrl;
        }
        if ($email !== null) {
            $claims['m'] = $email;
        }
        // As JSON.stringify writes it: raw UTF-8, with `/` and the line separators unescaped.
        try {
            $json = json_encode($claims, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_LINE_TERMINATORS);
        } catch (\JsonException $error) {
            Values::invalid($error->getMessage());
        }
        $body = rtrim(strtr(base64_encode($json), '+/', '-_'), '=');
        $signature = hash_hmac('sha256', CommenterTokens::SIGNING_CONTEXT . $body, hash('sha256', $apiKey));
        return CommenterToken::constructFrom(['token' => CommenterTokens::PREFIX . $body . '.' . $signature, 'expiresAt' => $expiresAt]);
    }

    /** `$user[$key]` when it is a non-empty string; null when it is absent, null or empty. */
    private static function optionalText(array $user, string $key): ?string
    {
        $value = $user[$key] ?? null;
        if ($value === null || $value === '') {
            return null;
        }
        if (!is_string($value)) {
            Values::invalid("user.$key must be a string");
        }
        return $value;
    }

    private static function utf16Length(string $value): int
    {
        $length = 0;
        foreach (preg_split('//u', $value, -1, PREG_SPLIT_NO_EMPTY) ?: [] as $character) {
            $length += strlen($character) === 4 ? 2 : 1;
        }
        return $length;
    }
}
