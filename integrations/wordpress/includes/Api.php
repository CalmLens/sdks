<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

// An error's message is data here: whatever shows one escapes it (the settings page sets it as text).
// phpcs:disable WordPress.Security.EscapeOutput.ExceptionNotEscaped

/** An API request that failed, with the API's error code (or `network/failed`) and HTTP status. */
final class ApiException extends \RuntimeException
{
    public function __construct(public readonly string $errorCode, string $message, public readonly int $status = 0)
    {
        parent::__construct($message !== '' ? $message : $errorCode);
    }

    /**
     * Whether sending the same request again may succeed: a network failure or timeout, throttling
     * or a server error. A refused key or request needs fixing first.
     */
    public function isRetryable(): bool
    {
        return $this->errorCode === 'network/failed' || in_array($this->status, [408, 429, 500, 502, 503, 504], true);
    }
}

/**
 * The CalmLens API requests the plugin makes. The transport sends one request and returns its
 * status and body; WordPress's is `Api::wordPressTransport()`, and tests pass their own.
 */
final class Api
{
    public const DEFAULT_BASE_URL = 'https://api.calmlens.com/v1';
    /** The most thread keys one comment-counts request may ask for. */
    public const COUNTS_MAX_THREADS = 50;

    /**
     * How long a comment-counts request may take, in seconds: pages wait for it while they render,
     * so a slow or unreachable API mustn't hold them up.
     */
    public const COUNTS_TIMEOUT = 3;

    /** How long an import request may take, in seconds: each batch is one request. */
    public const IMPORT_TIMEOUT = 120;

    /** @var callable(string, string, array<string, string>, ?string, int): array{status: int, body: string} */
    private $transport;

    /**
     * @param callable(string $method, string $url, array<string, string> $headers, ?string $body, int $timeout): array{status: int, body: string} $transport
     */
    public function __construct(
        private readonly string $baseUrl,
        #[\SensitiveParameter] private readonly string $apiKey,
        callable $transport,
    ) {
        $this->transport = $transport;
    }

    /** `GET /projects/:projectId/settings`: the project settings, which also checks the API key can read them. */
    public function getProjectSettings(string $projectId): array
    {
        return $this->request('GET', '/projects/' . rawurlencode($projectId) . '/settings');
    }

    /** `GET /projects/:projectId/authors?email=...`: finds authors whose profile carries this email address. */
    public function listAuthorsByEmail(string $projectId, string $email, ?string $cursor = null): array
    {
        $query = 'email=' . rawurlencode(strtolower(trim($email)));
        if ($cursor !== null && $cursor !== '') {
            $query .= '&cursor=' . rawurlencode($cursor);
        }
        return $this->request('GET', '/projects/' . rawurlencode($projectId) . '/authors?' . $query);
    }

    /** `GET /projects/:projectId/authors/:authorId/export`: everything CalmLens holds about the author. */
    public function exportAuthor(string $projectId, string $authorId): array
    {
        return $this->request('GET', '/projects/' . rawurlencode($projectId) . '/authors/' . rawurlencode($authorId) . '/export');
    }

    /** `DELETE /projects/:projectId/authors/:authorId`: erases the author's profile, likes and post text. */
    public function deleteAuthor(string $projectId, string $authorId): array
    {
        return $this->request('DELETE', '/projects/' . rawurlencode($projectId) . '/authors/' . rawurlencode($authorId));
    }

    /**
     * `POST /projects/:projectId/discussion-imports`: imports up to 1,000 posts, parents first. Posts
     * imported before are skipped, or with `$update` take their text and status from the lines.
     *
     * @param list<array<string, mixed>> $posts
     * @return array{imported: int, updated: int, skipped: int, failed: list<array{id: string, code: string}>}
     */
    public function importDiscussions(string $projectId, array $posts, bool $classify = false, bool $update = false): array
    {
        $body = ['posts' => $posts];
        if ($classify) {
            $body['classify'] = true;
        }
        if ($update) {
            $body['update'] = true;
        }
        return $this->request('POST', '/projects/' . rawurlencode($projectId) . '/discussion-imports', $body, timeout: self::IMPORT_TIMEOUT);
    }

    /**
     * The widget's counts endpoint, which needs no API key but must be asked from one of the
     * project's origins.
     *
     * @param list<string> $threadKeys at most `COUNTS_MAX_THREADS`.
     * @return array<array-key, int> post counts by thread key (PHP turns numeric keys into integers); threads with no posts may be missing.
     */
    public function postCounts(string $projectId, array $threadKeys, string $origin): array
    {
        $response = $this->threadCounts($projectId, $threadKeys, $origin);
        $counts = [];
        foreach (is_array($response['counts'] ?? null) ? $response['counts'] : [] as $key => $count) {
            $counts[(string) $key] = (int) $count;
        }
        return $counts;
    }

    /**
     * The star ratings of review threads, from the same endpoint.
     *
     * @param list<string> $threadKeys at most `COUNTS_MAX_THREADS`.
     * @return array<int, array{count: int, average: float, counts: array<int, int>}> by thread key (a
     *         product ID), with only the stars some review gave in `counts`, as WooCommerce keeps them.
     */
    public function reviewRatings(string $projectId, array $threadKeys, string $origin): array
    {
        $response = $this->threadCounts($projectId, $threadKeys, $origin, Reviews::THREAD_NAMESPACE);
        $ratings = [];
        foreach (is_array($response['ratings'] ?? null) ? $response['ratings'] : [] as $key => $summary) {
            $counts = [];
            foreach (is_array($summary['counts'] ?? null) ? $summary['counts'] : [] as $stars => $count) {
                if ((int) $count > 0) {
                    $counts[(int) $stars] = (int) $count;
                }
            }
            $ratings[(int) $key] = [
                'count' => (int) ($summary['count'] ?? 0),
                'average' => (float) ($summary['average'] ?? 0),
                'counts' => $counts,
            ];
        }
        return $ratings;
    }

    /** @param list<string> $threadKeys */
    private function threadCounts(string $projectId, array $threadKeys, string $origin, ?string $namespace = null): array
    {
        $query = implode('&', array_map(static fn (string $key) => 'thread=' . rawurlencode($key), $threadKeys));
        return $this->request(
            'GET',
            '/discussions/' . rawurlencode($projectId) . '/post-counts?' . $query . ($namespace === null ? '' : '&namespace=' . rawurlencode($namespace)),
            null,
            ['Origin' => $origin],
            false,
            self::COUNTS_TIMEOUT,
        );
    }

    private function request(string $method, string $path, ?array $body = null, array $headers = [], bool $apiKey = true, int $timeout = 30): array
    {
        $headers['Accept'] = 'application/json';
        if ($apiKey) {
            $headers['X-Api-Key'] = $this->apiKey;
        }
        if ($body !== null) {
            $headers['Content-Type'] = 'application/json';
        }
        $response = ($this->transport)(
            $method,
            rtrim($this->baseUrl, '/') . $path,
            $headers,
            $body === null ? null : json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR),
            $timeout,
        );
        $data = json_decode($response['body'], true);
        if ($response['status'] < 200 || $response['status'] >= 300) {
            throw new ApiException(
                is_string($data['code'] ?? null) ? $data['code'] : 'http/' . $response['status'],
                is_string($data['message'] ?? null) ? $data['message'] : '',
                $response['status'],
            );
        }
        if (!is_array($data)) {
            throw new ApiException('response/invalid', 'The API answered with something other than JSON.', $response['status']);
        }
        return $data;
    }

    /** Sends requests with `wp_remote_request`. */
    public static function wordPressTransport(): callable
    {
        return static function (string $method, string $url, array $headers, ?string $body, int $timeout = 30): array {
            $response = wp_remote_request($url, [
                'method' => $method,
                'headers' => $headers,
                'body' => $body,
                'timeout' => $timeout,
                'user-agent' => 'calmlens-wordpress/' . CALMLENS_COMMENTS_VERSION . '; ' . home_url('/'),
            ]);
            if (is_wp_error($response)) {
                throw new ApiException('network/failed', $response->get_error_message());
            }
            return ['status' => (int) wp_remote_retrieve_response_code($response), 'body' => (string) wp_remote_retrieve_body($response)];
        };
    }
}
