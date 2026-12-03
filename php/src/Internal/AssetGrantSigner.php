<?php

declare(strict_types=1);

namespace CalmLens\Internal;

/**
 * Signs asset grants as the CDN verifies them (packages/shared/src/AssetUrlSigning.ts). A grant is
 * `sig_` and the base64url of its payload, `k1.{keyId}.{expiry in base-36 seconds}.{o|}.{assetId or
 * ext:externalId}`, followed by the first 16 bytes of its HMAC-SHA256. Both the key ID and the MAC
 * key come from the hex SHA-256 of the API key, so the CDN needs only that hash. Internal.
 */
final class AssetGrantSigner
{
    public const PREFIX = 'sig_';
    public const KEY_ID_CONTEXT = 'calmlens-asset-grant-key-id:v1:';
    public const MAC_CONTEXT = 'calmlens-asset-grant-key:v1';
    public const MAC_BYTES = 16;

    /** The grant token for `$asset` (an asset ID or `ext:` and an external ID) until `$expirySeconds`. */
    public static function sign(#[\SensitiveParameter] string $apiKey, string $projectId, string $asset, bool $original, int $expirySeconds): string
    {
        $secret = hash('sha256', $apiKey);
        $payload = implode('.', ['k1', self::keyId($secret), base_convert((string) $expirySeconds, 10, 36), $original ? 'o' : '', $asset]);
        $mac = substr(hash_hmac('sha256', self::MAC_CONTEXT . "\n$projectId\n$payload", $secret, true), 0, self::MAC_BYTES);
        return self::PREFIX . self::base64Url($payload . $mac);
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
