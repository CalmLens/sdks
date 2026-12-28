<?php

declare(strict_types=1);

namespace CalmLens\Internal;

use CalmLens\ClientTokens;
use CalmLens\Model\ClientToken;

/** @internal */
final class ClientTokenSigner
{
    private const ACCEPT_MAX_LENGTH = 500;
    private const ACCEPT_MAX_TYPES = 20;
    private const MAX_AUTHOR_ID_LENGTH = 256;
    private const MAX_EMAIL_LENGTH = 320;
    private const MAX_NAME_LENGTH = 1024;
    private const MAX_METADATA_ITEMS = 100;
    private const MAX_METADATA_BYTES = 8192;
    private const MAX_TAGS = 100;
    private const MAX_TAG_LENGTH = 256;
    private const MAX_POLICY_ID_LENGTH = 64;
    private const JSON_FLAGS = JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_LINE_TERMINATORS;

    /**
     * Signs a client token with a fixed clock (`now`, epoch milliseconds) and `nonce`, as
     * `ClientTokens::sign` and `Testing\MockServerClient::signClientToken` do.
     */
    public static function sign(#[\SensitiveParameter] string $apiKey, array $options, int $now, string $nonce): ClientToken
    {
        Values::knownOptions(array_diff_key($options, ['projectId' => true]), 'clientTokens.sign');
        $projectId = $options['projectId'] ?? null;
        if (!is_string($projectId) || $projectId === '') {
            Values::invalid('projectId is required');
        }
        $ttl = array_key_exists('expiresIn', $options) && $options['expiresIn'] !== null
            ? $options['expiresIn']
            : ClientTokens::DEFAULT_EXPIRES_IN;
        if (!is_int($ttl) || $ttl < 1 || $ttl > ClientTokens::MAX_EXPIRES_IN) {
            Values::invalid('expiresIn must be a whole number of seconds, 1 to ' . ClientTokens::MAX_EXPIRES_IN);
        }

        $skipHumanCheck = $options['skipHumanCheck'] ?? false;
        if (!is_bool($skipHumanCheck)) {
            Values::invalid('skipHumanCheck must be a boolean');
        }
        $update = $options['update'] ?? false;
        $delete = $options['delete'] ?? false;
        if (!is_bool($update) || !is_bool($delete)) {
            Values::invalid('update and delete must be booleans');
        }

        $readClaims = null;
        if (array_key_exists('read', $options) && $options['read'] !== null && $options['read'] !== false) {
            $readClaims = self::buildReadClaims($options['read']);
        }
        if ($readClaims === null && ($update || $delete)) {
            Values::invalid('update and delete need read, which sets the files they reach');
        }

        $uploadClaims = null;
        if (array_key_exists('upload', $options) && $options['upload'] !== null) {
            $uploadClaims = self::buildUploadClaims($options['upload'], $nonce);
        }

        $authorClaims = null;
        if (array_key_exists('author', $options) && $options['author'] !== null) {
            $authorClaims = self::buildAuthorClaims($options['author']);
        }

        if ($readClaims === null && $uploadClaims === null && $authorClaims === null) {
            Values::invalid('Pass at least one capability: read, upload, or author');
        }

        $expiresAt = $now + $ttl * 1000;
        $claims = [
            'v' => 1,
            'p' => $projectId,
            'k' => substr($apiKey, 0, str_starts_with($apiKey, 'clsk_') ? 13 : 8),
            'e' => $expiresAt,
        ];
        if ($readClaims !== null) {
            $claims['r'] = (object) $readClaims;
        }
        if ($uploadClaims !== null) {
            $claims['u'] = $uploadClaims;
        }
        if ($authorClaims !== null) {
            $claims['a'] = $authorClaims;
        }
        if ($skipHumanCheck) {
            $claims['h'] = true;
        }
        if ($update) {
            $claims['w'] = true;
        }
        if ($delete) {
            $claims['d'] = true;
        }

        // As JSON.stringify writes it: raw UTF-8, with `/`, `<>&` and the line separators unescaped.
        try {
            $json = json_encode($claims, self::JSON_FLAGS);
        } catch (\JsonException $error) {
            Values::invalid($error->getMessage());
        }
        $body = rtrim(strtr(base64_encode($json), '+/', '-_'), '=');
        $signature = hash_hmac('sha256', ClientTokens::SIGNING_CONTEXT . $body, hash('sha256', $apiKey));
        return ClientToken::constructFrom(['token' => ClientTokens::PREFIX . $body . '.' . $signature, 'expiresAt' => $expiresAt]);
    }

    /** @return array{f?: string, t?: string} */
    private static function buildReadClaims(mixed $read): array
    {
        if ($read === true) {
            return [];
        }
        if (!is_array($read) || ($read !== [] && array_is_list($read))) {
            Values::invalid('read must be true or an associative array');
        }
        $claims = [];
        if (array_key_exists('folderId', $read) && $read['folderId'] !== null) {
            Values::segment($read['folderId']);
            $claims['f'] = $read['folderId'];
        }
        if (array_key_exists('accept', $read) && $read['accept'] !== null) {
            if (!is_string($read['accept']) || !self::validAccept($read['accept'])) {
                Values::invalid('read.accept must be comma-separated file types such as image, video/mp4 or .pdf');
            }
            $claims['t'] = $read['accept'];
        }
        if (!is_bool($read['includeUnavailable'] ?? false)) {
            Values::invalid('read.includeUnavailable must be a boolean');
        }
        if ($read['includeUnavailable'] ?? false) {
            $claims['s'] = true;
        }
        return $claims;
    }

    /** @return array<string, mixed> */
    private static function buildUploadClaims(mixed $upload, string $nonce): array
    {
        if (!is_array($upload) || ($upload !== [] && array_is_list($upload))) {
            Values::invalid('upload must be an associative array');
        }
        $uploaderId = $upload['uploaderId'] ?? null;
        Values::segment($uploaderId);
        $singleUse = array_key_exists('singleUse', $upload) && $upload['singleUse'] !== null
            ? $upload['singleUse']
            : true;
        if (!is_bool($singleUse)) {
            Values::invalid('upload.singleUse must be a boolean');
        }
        if (array_key_exists('externalId', $upload) && $upload['externalId'] !== null
            && (!is_string($upload['externalId']) || $upload['externalId'] === '')) {
            Values::invalid('upload.externalId must be a non-empty string');
        }
        if (array_key_exists('parentId', $upload) && $upload['parentId'] !== null
            && (!is_string($upload['parentId']) || $upload['parentId'] === '')) {
            Values::invalid('upload.parentId must be a non-empty string');
        }
        $claims = ['u' => $uploaderId];
        if ($singleUse !== false) {
            $claims['n'] = $nonce;
        }
        if (isset($upload['externalId'])) {
            $claims['x'] = $upload['externalId'];
        }
        if (isset($upload['parentId'])) {
            $claims['p'] = $upload['parentId'];
        }
        return $claims + self::buildAssetClaims($upload);
    }

    /**
     * The claims for what an upload token fixes for its asset, whatever the app sends, and what it
     * allows within the uploader's own limits.
     *
     * @return array<string, mixed>
     */
    private static function buildAssetClaims(array $upload): array
    {
        $claims = [];
        if (isset($upload['name'])) {
            self::isText($upload['name'], self::MAX_NAME_LENGTH) || Values::invalid('upload.name must be a string of 1 to 1024 characters');
            $claims['l'] = $upload['name'];
        }
        if (isset($upload['visibility'])) {
            in_array($upload['visibility'], ['public', 'private'], true) || Values::invalid('upload.visibility must be public or private');
            $claims['v'] = $upload['visibility'];
        }
        if (isset($upload['processingOptions'])) {
            self::isMap($upload['processingOptions']) || Values::invalid('upload.processingOptions must be an associative array');
            $claims['o'] = (object) $upload['processingOptions'];
        }
        if (isset($upload['maxSizeInBytes'])) {
            is_int($upload['maxSizeInBytes']) && $upload['maxSizeInBytes'] > 0 || Values::invalid('upload.maxSizeInBytes must be a positive integer');
            $claims['s'] = $upload['maxSizeInBytes'];
        }
        if (isset($upload['allowedContentTypes'])) {
            $types = $upload['allowedContentTypes'];
            is_array($types) && array_filter($types, is_string(...)) === $types && self::validAccept(implode(',', $types))
                || Values::invalid('upload.allowedContentTypes must be 1 to 20 file types such as image, video/mp4 or .pdf');
            $claims['c'] = implode(',', $types);
        }
        if (isset($upload['metadata'])) {
            $metadata = $upload['metadata'];
            self::isMap($metadata) && count($metadata) <= self::MAX_METADATA_ITEMS && !array_filter(array_keys($metadata), static fn ($key) => trim((string) $key) === '')
                && strlen((string) json_encode((object) $metadata, self::JSON_FLAGS & ~JSON_THROW_ON_ERROR)) <= self::MAX_METADATA_BYTES
                || Values::invalid('upload.metadata must be an associative array of at most 100 fields and 8192 bytes as JSON');
            $claims['m'] = (object) $metadata;
        }
        if (isset($upload['tags'])) {
            $tags = $upload['tags'];
            is_array($tags) && array_is_list($tags) && count($tags) <= self::MAX_TAGS
                && array_filter($tags, static fn ($tag) => !self::isText($tag, self::MAX_TAG_LENGTH)) === []
                || Values::invalid('upload.tags must be a list of at most 100 tags of 1 to 256 characters');
            $claims['g'] = $tags;
        }
        if (isset($upload['policyId'])) {
            self::isText($upload['policyId'], self::MAX_POLICY_ID_LENGTH) || Values::invalid('upload.policyId must be a string of 1 to 64 characters');
            $claims['y'] = $upload['policyId'];
        }
        return $claims;
    }

    private static function isMap(mixed $value): bool
    {
        return is_array($value) && ($value === [] || !array_is_list($value));
    }

    /** Whether `$value` is a string with more than whitespace, at most `$longest` characters. */
    private static function isText(mixed $value, int $longest): bool
    {
        return is_string($value) && trim($value) !== '' && self::utf16Length($value) <= $longest;
    }

    /** @return array{u: string, n?: string, a?: string, m?: string, g?: true} */
    private static function buildAuthorClaims(mixed $author): array
    {
        if (!is_array($author) || ($author !== [] && array_is_list($author))) {
            Values::invalid('author must be an associative array');
        }
        $id = $author['id'] ?? null;
        if (!is_string($id) || $id === '' || self::utf16Length($id) > self::MAX_AUTHOR_ID_LENGTH) {
            Values::invalid('author.id must be a string of 1 to 256 characters');
        }
        $claims = ['u' => $id];
        if (array_key_exists('name', $author) && $author['name'] !== null) {
            if (!is_string($author['name'])) {
                Values::invalid('author.name must be a string');
            }
            $claims['n'] = $author['name'];
        }
        $avatarUrl = self::optionalText($author, 'avatarUrl');
        if ($avatarUrl !== null) {
            $claims['a'] = $avatarUrl;
        }
        $email = self::optionalText($author, 'email');
        if ($email !== null) {
            if (strlen($email) > self::MAX_EMAIL_LENGTH || preg_match('/^[^\s@]+@[^\s@]+$/uD', $email) !== 1) {
                Values::invalid('author.email must be an email address');
            }
            $claims['m'] = $email;
        }
        $ageConfirmed = $author['ageConfirmed'] ?? null;
        if ($ageConfirmed !== null && !is_bool($ageConfirmed)) {
            Values::invalid('author.ageConfirmed must be a boolean');
        }
        if ($ageConfirmed === true) {
            $claims['g'] = true;
        }
        if (array_key_exists('verified', $author) && $author['verified'] !== null) {
            $verified = $author['verified'];
            if (is_bool($verified)) {
                $claims['v'] = $verified;
            } elseif (is_array($verified) && array_is_list($verified) && count($verified) >= 1 && count($verified) <= 50) {
                foreach ($verified as $key) {
                    if (!is_string($key) || $key === '') {
                        Values::invalid('author.verified must be a boolean or a list of 1 to 50 non-empty thread keys');
                    }
                }
                $claims['v'] = $verified;
            } else {
                Values::invalid('author.verified must be a boolean or a list of 1 to 50 non-empty thread keys');
            }
        }
        return $claims;
    }

    private static function validAccept(string $accept): bool
    {
        if (self::utf16Length($accept) > self::ACCEPT_MAX_LENGTH) {
            return false;
        }
        $types = FileTypes::parseList($accept);
        if ($types === [] || count($types) > self::ACCEPT_MAX_TYPES) {
            return false;
        }
        foreach ($types as $type) {
            if (!FileTypes::isValid($type)) {
                return false;
            }
        }
        return true;
    }

    /** `$author[$key]` when it is a non-empty string; null when it is absent, null or empty. */
    private static function optionalText(array $author, string $key): ?string
    {
        $value = $author[$key] ?? null;
        if ($value === null || $value === '') {
            return null;
        }
        if (!is_string($value)) {
            Values::invalid("author.$key must be a string");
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
