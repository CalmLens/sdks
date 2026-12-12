<?php

declare(strict_types=1);

namespace CalmLens\Internal;

use CalmLens\Model\UploadToken;
use CalmLens\UploadTokens;

/** @internal */
final class UploadTokenSigner
{
    /**
     * Signs an upload token with a fixed clock (`now`, epoch milliseconds) and nonce, as
     * `UploadTokens::sign` and `Testing\MockServerClient::signUploadToken` do.
     */
    public static function sign(#[\SensitiveParameter] string $apiKey, array $options, int $now, string $nonce): UploadToken
    {
        Values::knownOptions($options, 'uploadTokens.sign');
        $uploaderId = $options['uploaderId'] ?? null;
        Values::segment($uploaderId);
        $ttl = $options['expiresIn'] ?? UploadTokens::DEFAULT_EXPIRES_IN;
        if (!is_int($ttl) || $ttl < 1) {
            Values::invalid('expiresIn must be a whole number of seconds, at least 1');
        }
        if (array_key_exists('externalId', $options) && (!is_string($options['externalId']) || $options['externalId'] === '')) {
            Values::invalid('externalId must be non-empty');
        }
        if (array_key_exists('authorId', $options) && (!is_string($options['authorId']) || $options['authorId'] === '')) {
            Values::invalid('authorId must be non-empty');
        }
        if (array_key_exists('parentId', $options) && (!is_string($options['parentId']) || $options['parentId'] === '')) {
            Values::invalid('parentId must be non-empty');
        }
        $expiresAt = $now + $ttl * 1000;
        $claims = ['v' => 1, 'u' => $uploaderId, 'k' => substr($apiKey, 0, str_starts_with($apiKey, 'clsk_') ? 13 : 8), 'e' => $expiresAt, 'n' => $nonce];
        if (isset($options['externalId'])) {
            $claims['x'] = $options['externalId'];
        }
        if (isset($options['authorId'])) {
            $claims['a'] = $options['authorId'];
        }
        if (isset($options['parentId'])) {
            $claims['p'] = $options['parentId'];
        }
        // As JSON.stringify writes it: raw UTF-8, with `/` unescaped.
        $body = rtrim(strtr(base64_encode(Values::json($claims)), '+/', '-_'), '=');
        $signature = hash_hmac('sha256', UploadTokens::SIGNING_CONTEXT . $body, hash('sha256', $apiKey));
        return UploadToken::constructFrom(['token' => UploadTokens::PREFIX . $body . '.' . $signature, 'expiresAt' => $expiresAt]);
    }
}
