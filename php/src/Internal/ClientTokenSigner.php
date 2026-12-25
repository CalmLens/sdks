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
    private const MIME_PATTERN = '/^[a-z0-9][a-z0-9!#$&^_.+-]*\/(\*|[a-z0-9][a-z0-9!#$&^_.+-]*)$/D';
    private const MAX_AUTHOR_ID_LENGTH = 256;
    private const MAX_EMAIL_LENGTH = 320;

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

        $readClaims = null;
        if (array_key_exists('read', $options) && $options['read'] !== null && $options['read'] !== false) {
            $readClaims = self::buildReadClaims($options['read']);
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

        // As JSON.stringify writes it: raw UTF-8, with `/`, `<>&` and the line separators unescaped.
        try {
            $json = json_encode($claims, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_LINE_TERMINATORS);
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
                Values::invalid('read.accept must be comma-separated MIME types or patterns such as image/* or video/mp4');
            }
            $claims['t'] = $read['accept'];
        }
        return $claims;
    }

    /** @return array{u: string, n?: string, x?: string, p?: string} */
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
        return $claims;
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
        $types = array_values(array_unique(array_filter(
            array_map(fn (string $type) => strtolower(trim($type)), explode(',', $accept)),
            fn (string $type) => $type !== '',
        )));
        if ($types === [] || count($types) > self::ACCEPT_MAX_TYPES) {
            return false;
        }
        foreach ($types as $type) {
            if (preg_match(self::MIME_PATTERN, $type) !== 1) {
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
