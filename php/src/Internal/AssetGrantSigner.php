<?php

declare(strict_types=1);

namespace CalmLens\Internal;

/**
 * Signs asset grants as the CDN verifies them (packages/shared/src/AssetUrlSigning.ts). A grant is
 * `sig_` and the base64url of its payload, `k1.{keyId}.{expiry in base-36 seconds}.{scope}.{assetId or
 * ext:externalId}`, followed by the first 16 bytes of its HMAC-SHA256. Both the key ID and the MAC
 * key come from the hex SHA-256 of the API key, so the CDN needs only that hash. Internal.
 */
final class AssetGrantSigner
{
    public const PREFIX = 'sig_';
    public const KEY_ID_CONTEXT = 'calmlens-asset-grant-key-id:v1:';
    public const MAC_CONTEXT = 'calmlens-asset-grant-key:v1';
    public const MAC_BYTES = 16;
    public const TRANSFORM_GRANT_CONTEXT = 'calmlens-asset-grant-transform:v1';
    public const TRANSFORM_GRANT_HASH_BYTES = 12;

    /**
     * Keeps every transform entry except `format=...` and integer `dpr=1|2|3` variants that
     * viewers may choose without re-signing.
     */
    public static function signedTransformSelector(string $selector): string
    {
        $protected = array_filter(explode(',', $selector), static fn (string $entry): bool =>
            !str_starts_with($entry, 'format=') && !in_array($entry, ['dpr=1', 'dpr=2', 'dpr=3'], true)
        );
        return implode(',', $protected);
    }

    /** Hash of `(resource, signedTransformSelector(selector))`, 16 base64url characters, for `t:` grants. */
    public static function transformHash(string $resource, string $selector): string
    {
        $message = self::TRANSFORM_GRANT_CONTEXT . "\n{$resource}\n" . self::signedTransformSelector($selector);
        return self::base64Url(substr(hash('sha256', $message, true), 0, self::TRANSFORM_GRANT_HASH_BYTES));
    }

    /**
     * A grant's scope as its payload carries it: `@<lens>` for only that lens's `rendered` and
     * `preview` images, `o` for every resource including the original, `t:<hash>` when bound to
     * a resource and normalized transform selector, else empty for every resource but the
     * original.
     */
    public static function scope(string $resource, ?string $lens, string $selector = '', bool $hasTransform = true): string
    {
        if ($lens !== null) {
            return '@' . $lens;
        }
        if ($resource === 'original') {
            return 'o';
        }
        if ($hasTransform && $selector !== '' && self::signedTransformSelector($selector) !== '') {
            return 't:' . self::transformHash($resource, $selector);
        }
        return '';
    }

    /**
     * The grant token for `$asset` (an asset ID or `ext:` and an external ID) until `$expirySeconds`.
     * `$scope` is what it grants: `@` and a lens for only that lens's rendered and preview images,
     * `o` for every resource with the original, or empty for all but the original.
     */
    public static function sign(#[\SensitiveParameter] string $apiKey, string $projectId, string $asset, string $scope, int $expirySeconds): string
    {
        $secret = hash('sha256', $apiKey);
        $payload = implode('.', ['k1', self::keyId($secret), base_convert((string) $expirySeconds, 10, 36), $scope, $asset]);
        $mac = substr(hash_hmac('sha256', self::MAC_CONTEXT . "\n$projectId\n$payload", $secret, true), 0, self::MAC_BYTES);
        return self::PREFIX . self::base64Url($payload . $mac);
    }

    /** The query parameter that carries a transform's signature. */
    public const TRANSFORM_SIGNATURE_PARAM = 's';
    public const TRANSFORM_MAC_CONTEXT = 'calmlens-transform:v1';

    /**
     * A transform's signature: the key's ID, then the first 12 bytes of an HMAC-SHA256 under its
     * signing secret over the project, asset segment, resource and filtered selector, each as the URL's path
     * writes it, base64url-encoded: 28 characters. It never expires.
     */
    public static function signTransform(#[\SensitiveParameter] string $apiKey, string $projectId, string $assetSegment, string $resource, string $selector): string
    {
        $secret = hash('sha256', $apiKey);
        $message = implode("\n", [self::TRANSFORM_MAC_CONTEXT, $projectId, $assetSegment, $resource, self::signedTransformSelector($selector)]);
        return self::keyId($secret) . self::base64Url(substr(hash_hmac('sha256', $message, $secret, true), 0, 12));
    }

    /**
     * `$url` with its transform signed (the `s` query parameter): the asset segment, resource and
     * filtered selector after `/assets/{$project}/`. A URL without a selector is returned as it is.
     */
    public static function signTransformedUrl(string $url, string $project, string $projectId, #[\SensitiveParameter] string $apiKey): string
    {
        [$path, $query] = explode('?', $url, 2) + [1 => ''];
        $prefix = '/assets/' . $project . '/';
        $at = strpos($path, $prefix);
        if ($at === false) {
            return $url;
        }
        $parts = explode('/', substr($path, $at + strlen($prefix)));
        if (count($parts) < 3) {
            return $url;
        }
        $param = self::TRANSFORM_SIGNATURE_PARAM . '=' . self::signTransform($apiKey, $projectId, $parts[0], $parts[1], implode('/', array_slice($parts, 2)));
        return $path . '?' . ($query === '' ? '' : $query . '&') . $param;
    }

    /** The key ID a grant names its signing key by: the base64url of 9 bytes of a hash of the key's hash. */
    private static function keyId(#[\SensitiveParameter] string $secret): string
    {
        return self::base64Url(substr(hash('sha256', self::KEY_ID_CONTEXT . $secret, true), 0, 9));
    }

    private static function base64Url(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }
}
