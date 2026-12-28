<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Internal\Session;
use CalmLens\Internal\Values;
use Psr\Http\Client\ClientInterface;
use Psr\Log\LoggerInterface;

/**
 * @phpstan-import-type RequestOptions from Types
 */
final class ServerClient
{
    public const DEFAULT_BASE_URL = 'https://api.calmlens.com/v1';
    public const DEFAULT_CDN_BASE_URL = 'https://cdn.calmlens.com/v1';
    /** Seconds each API request attempt may take, reading the response included. */
    public const DEFAULT_TIMEOUT = 120;
    /** Seconds each attempt may take to connect. */
    public const DEFAULT_CONNECT_TIMEOUT = 10;
    /** Seconds each binary upload attempt may take: none unless set. */
    public const DEFAULT_UPLOAD_TIMEOUT = null;
    public const DEFAULT_MAX_RETRIES = 2;
    /** The largest API response body the client reads (32 MiB). */
    public const DEFAULT_MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
    /** Content larger than this many bytes that the client can read again is uploaded in parts of this size (8 MiB). */
    public const DEFAULT_PART_SIZE_BYTES = 8 * 1024 * 1024;
    /** The smallest and largest `partSizeBytes`: every part but the last is at least 5 MiB. */
    public const MIN_PART_SIZE_BYTES = 5 * 1024 * 1024;
    public const MAX_PART_SIZE_BYTES = 64 * 1024 * 1024;
    /** `lenses->ensure` sends new definitions in consecutive requests of at most this many. */
    public const ENSURE_LENSES_BATCH_SIZE = 100;

    public readonly Assets $assets;
    public readonly Folders $folders;
    public readonly Authors $authors;
    public readonly Projects $projects;
    public readonly Discussions $discussions;
    public readonly Domains $domains;
    public readonly SharedPages $sharedPages;
    public readonly Threads $threads;
    public readonly Posts $posts;
    public readonly HashLists $hashLists;
    public readonly Policies $policies;
    public readonly Lenses $lenses;
    public readonly Uploaders $uploaders;
    public readonly MetadataFields $metadataFields;
    public readonly Events $events;
    public readonly Text $text;
    public readonly Cdn $cdn;
    public readonly ClientTokens $clientTokens;
    private Session $session;
    public readonly string $projectId;

    /**
     * @param ?ClientInterface $httpClient the PSR-18 client that sends requests; by default the one
     *   installed (found with php-http/discovery), such as Guzzle. The timeouts below apply per
     *   attempt when it is Guzzle; configure another client's timeouts on that client. The SDK never
     *   follows redirects, which could send the API key elsewhere: it turns them off in Guzzle and
     *   Symfony HttpClient, and another client must be configured not to follow them.
     * @param ?string $apiKey the API key; `CALMLENS_API_KEY` when not passed.
     * @param ?string $projectId the project the client works in; `CALMLENS_PROJECT_ID` when not passed.
     * @param ?string $baseUrl the API's base URL; `CALMLENS_BASE_URL`, or the default, when not passed.
     * @param ?array{name: string, version?: string, url?: string} $appInfo your application, added to
     *   the user agent as ` name/version (url)`.
     * @param ?LoggerInterface $logger a PSR-3 logger for each request's outcome (info) and retries
     *   (debug); `CALMLENS_LOG=info` or `debug` logs to standard error instead. Logs never hold the
     *   API key, bodies, queries or a CDN URL's asset segment.
     * @param ?\Closure(array{operation: ?string, method: string, path: string, attempt: int, delayMs: ?int,
     *   status: ?int, requestId: ?string, errorCode: ?string, durationMs: float,
     *   serverTiming: ?array{totalMs: float, phases: array<string, float>, cold: bool},
     *   clientOverheadMs: ?float}): void $onAttempt called after each request attempt, every duration in
     *   milliseconds: `delayMs` the wait before the next one (null for the last) and the error code the attempt failed
     *   with; `operation` is null for `request()`. `serverTiming` is the server's own time from the
     *   response's `Server-Timing` header (null without a response or the header), and
     *   `clientOverheadMs` the rest of `durationMs`: the network, TLS, sending the request body and
     *   this machine.
     * @param float $timeout seconds each API request attempt may take, reading the response included.
     * @param ?float $uploadTimeout seconds each binary upload attempt (file content and multipart
     *   parts) may take; none by default, since files may be large. Text uploads use `timeout`.
     * @param int $maxRetries retries after a retryable failure, for reads and for requests carrying
     *   an Idempotency-Key, unless their body is a one-shot stream.
     * @param int $maxResponseBytes the largest API response body the client reads.
     * @param int $partSizeBytes content larger than this (bytes, base64 or a seekable stream or
     *   file with a known size) is uploaded by `assets->create` and `assets->classify` as a
     *   multipart upload in parts of this size, from 5 MiB to 64 MiB (default 8 MiB). Each part is
     *   retried on its own, and repeating the call with the same `idempotencyKey` resumes an
     *   interrupted upload. One-shot streams and text go in one request.
     */
    public function __construct(
        #[\SensitiveParameter] ?string $apiKey = null,
        ?string $projectId = null,
        ?string $baseUrl = null,
        string $cdnBaseUrl = self::DEFAULT_CDN_BASE_URL,
        int|float $timeout = self::DEFAULT_TIMEOUT,
        int|float $connectTimeout = self::DEFAULT_CONNECT_TIMEOUT,
        int|float $maxRetries = self::DEFAULT_MAX_RETRIES,
        ?ClientInterface $httpClient = null,
        int|float $maxResponseBytes = self::DEFAULT_MAX_RESPONSE_BYTES,
        int|float|null $uploadTimeout = self::DEFAULT_UPLOAD_TIMEOUT,
        int|float $partSizeBytes = self::DEFAULT_PART_SIZE_BYTES,
        ?array $appInfo = null,
        ?LoggerInterface $logger = null,
        ?\Closure $onAttempt = null,
    ) {
        $apiKey ??= self::env('CALMLENS_API_KEY');
        $projectId ??= self::env('CALMLENS_PROJECT_ID');
        $baseUrl ??= self::env('CALMLENS_BASE_URL') ?? self::DEFAULT_BASE_URL;
        if ($apiKey === null || $projectId === null) {
            Values::invalid('Pass apiKey and projectId, or set CALMLENS_API_KEY and CALMLENS_PROJECT_ID', 'sdk/invalid-config');
        }
        if (!preg_match('/^[\x21-\x7e]+$/D', $apiKey) || $projectId === '' || in_array($projectId, ['.', '..'], true)) {
            Values::invalid('Invalid API key or project ID', 'sdk/invalid-config');
        }
        $this->projectId = $projectId;
        $this->session = new Session($apiKey, $projectId, Values::url($baseUrl), Values::url($cdnBaseUrl),
            compact('timeout', 'connectTimeout', 'maxRetries', 'maxResponseBytes', 'uploadTimeout'), $httpClient,
            self::appInfo($appInfo), $logger, $onAttempt);
        if (!is_int($partSizeBytes) || $partSizeBytes < self::MIN_PART_SIZE_BYTES || $partSizeBytes > self::MAX_PART_SIZE_BYTES) {
            Values::invalid('partSizeBytes must be an integer from 5 MiB (5242880) to 64 MiB (67108864)', 'sdk/invalid-config');
        }
        $this->session->partSizeBytes = $partSizeBytes;
        $this->assets = new Assets($this->session);
        $this->folders = new Folders($this->session);
        $this->authors = new Authors($this->session);
        $this->projects = new Projects($this->session);
        $this->discussions = new Discussions($this->session);
        $this->domains = new Domains($this->session);
        $this->sharedPages = new SharedPages($this->session);
        $this->threads = new Threads($this->session);
        $this->posts = new Posts($this->session);
        $this->hashLists = new HashLists($this->session);
        $this->policies = new Policies($this->session);
        $this->lenses = new Lenses($this->session);
        $this->uploaders = new Uploaders($this->session);
        $this->metadataFields = new MetadataFields($this->session);
        $this->events = new Events($this->session, $this->assets);
        $this->text = new Text($this->assets);
        $this->cdn = new Cdn($this->session, $apiKey);
        $this->clientTokens = new ClientTokens($apiKey, $this->projectId);
    }

    public function __debugInfo(): array { return ['projectId' => $this->projectId]; }

    /** An environment variable's value, or null when it is unset or empty. */
    private static function env(string $name): ?string
    {
        $value = getenv($name);
        return is_string($value) && $value !== '' ? $value : null;
    }

    /** `appInfo` as the user agent suffix ` name/version (url)`, or null. */
    private static function appInfo(?array $appInfo): ?string
    {
        if ($appInfo === null) {
            return null;
        }
        $token = '/^[!#$%&\'*+.^_`|~0-9A-Za-z-]+$/D';
        $unknown = array_diff(array_map('strval', array_keys($appInfo)), ['name', 'version', 'url']);
        $name = $appInfo['name'] ?? null;
        $version = $appInfo['version'] ?? null;
        $url = $appInfo['url'] ?? null;
        if ($unknown !== [] || !is_string($name) || !preg_match($token, $name)
            || ($version !== null && (!is_string($version) || !preg_match($token, $version)))
            || ($url !== null && (!is_string($url) || !preg_match('#^https?://[\x21-\x7e]+$#D', $url) || str_contains($url, ')')))) {
            Values::invalid('appInfo takes a name, and an optional version and http(s) url, without spaces', 'sdk/invalid-config');
        }
        return $name . ($version === null ? '' : "/$version") . ($url === null ? '' : " ($url)");
    }

    /**
     * Sends an API request the SDK has no method for, with the client's API key, retries, timeouts
     * and error mapping, and returns the response with its body as received (`body`, JSON or not,
     * such as the `text/plain` of a health check), which `json()` decodes. `$path` is
     * beneath the base URL, such as `'/projects/' . $client->projectId . '/assets'`; `$query` becomes
     * the query string and an array or object `$body` the JSON body. Reads, and writes with an
     * `idempotencyKey`, are retried like the SDK's own.
     *
     * @param array<string, mixed> $query
     * @param array<string, mixed> $requestOptions
     */
    public function request(string $method, string $path, array $query = [], array|object|null $body = null, array $requestOptions = []): ApiResponse
    {
        $method = strtoupper($method);
        if (!preg_match('/^[A-Z]+$/D', $method) || !str_starts_with($path, '/') || str_starts_with($path, '//') || preg_match('/[\s?#]/', $path)) {
            Values::invalid('Pass an HTTP method and a path beneath the base URL, starting with /, without a query');
        }
        $this->session->operation = null;
        $this->session->request($method, $path, query: $query, body: $body, options: $requestOptions, unparsed: true);
        return $this->session->lastResponse ?? throw new \LogicException('A raw request ended without a response');
    }
}
