<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Posts' comment counts from CalmLens, cached so a page of posts costs at most one request per 50
 * posts every few minutes. The cache is WordPress's transients in the plugin; tests pass their own.
 */
final class CommentCounts
{
    public const CACHE_PREFIX = 'calmlens_cc_';
    /** How long a count is kept. */
    public const TTL_SECONDS = 300;
    /**
     * How long a failed request keeps posts on their WordPress counts, and every page from asking
     * CalmLens, before asking again: while CalmLens can't be reached, pages render without
     * waiting on it.
     */
    public const FAILURE_TTL_SECONDS = 300;
    /** The cache key that marks CalmLens as unreachable. */
    public const FAILURE_KEY = self::CACHE_PREFIX . '_failed';

    /** @var callable(string): mixed */
    private $cacheGet;
    /** @var callable(string, mixed, int): void */
    private $cacheSet;
    /** @var callable(list<string>): array<array-key, int> */
    private $fetch;
    /** @var callable(string): void */
    private $cacheDelete;

    /**
     * @param callable(list<string> $threadKeys): array<array-key, int> $fetch counts by thread key; throws when it fails.
     * @param callable(string $key): mixed $cacheGet the stored value, or false when there is none.
     * @param callable(string $key, mixed $value, int $ttlSeconds): void $cacheSet
     * @param callable(string $key): void $cacheDelete
     */
    public function __construct(callable $fetch, callable $cacheGet, callable $cacheSet, callable $cacheDelete)
    {
        $this->fetch = $fetch;
        $this->cacheGet = $cacheGet;
        $this->cacheSet = $cacheSet;
        $this->cacheDelete = $cacheDelete;
    }

    /**
     * Drops the cached counts of posts whose comments changed, such as by an import, so the next
     * page asks CalmLens again.
     *
     * @param list<int|string> $postIds
     */
    public function forget(array $postIds): void
    {
        foreach (array_unique(array_map('strval', $postIds)) as $postId) {
            ($this->cacheDelete)(self::CACHE_PREFIX . $postId);
        }
    }

    /** A post's comment count, or `$fallback` (its WordPress count) when CalmLens can't be asked. */
    public function get(int $postId, int $fallback): int
    {
        $cached = ($this->cacheGet)(self::CACHE_PREFIX . $postId);
        if (!is_array($cached)) {
            $this->prime([$postId]);
            $cached = ($this->cacheGet)(self::CACHE_PREFIX . $postId);
        }
        return is_array($cached) && is_int($cached['count'] ?? null) ? $cached['count'] : $fallback;
    }

    /**
     * Fetches the counts of the posts that aren't cached yet, 50 to a request, such as for every
     * post on an archive page before the theme asks for each one.
     *
     * @param list<int> $postIds
     */
    public function prime(array $postIds): void
    {
        $missing = [];
        foreach (array_unique($postIds) as $postId) {
            if (!is_array(($this->cacheGet)(self::CACHE_PREFIX . $postId))) {
                $missing[] = (string) $postId;
            }
        }
        if ($missing === [] || ($this->cacheGet)(self::FAILURE_KEY) !== false) {
            return;
        }
        foreach (array_chunk($missing, Api::COUNTS_MAX_THREADS) as $keys) {
            try {
                $counts = ($this->fetch)($keys);
            } catch (\Throwable) {
                // One failure is enough: the rest of this page, and other pages, skip the request.
                ($this->cacheSet)(self::FAILURE_KEY, true, self::FAILURE_TTL_SECONDS);
                return;
            }
            foreach ($keys as $key) {
                ($this->cacheSet)(self::CACHE_PREFIX . $key, ['count' => $counts[$key] ?? 0], self::TTL_SECONDS);
            }
        }
    }
}
