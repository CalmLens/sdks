<?php

namespace CalmLens\WordPress\Tests;

use CalmLens\WordPress\CommentCounts;
use PHPUnit\Framework\TestCase;

final class CommentCountsTest extends TestCase
{
    /** @var array<string, array{value: mixed, ttl: int}> */
    private array $cache = [];
    /** @var list<list<string>> */
    private array $requests = [];
    private bool $failing = false;

    private function counts(): CommentCounts
    {
        return new CommentCounts(
            function (array $keys) {
                $this->requests[] = $keys;
                if ($this->failing) {
                    throw new \RuntimeException('down');
                }
                // Thread 3 has no comments, so it's missing from the answer.
                $counts = [];
                foreach ($keys as $key) {
                    if ($key !== '3') {
                        $counts[$key] = (int) $key * 10;
                    }
                }
                return $counts;
            },
            fn (string $key) => $this->cache[$key]['value'] ?? false,
            function (string $key, $value, int $ttl): void {
                $this->cache[$key] = ['value' => $value, 'ttl' => $ttl];
            },
            function (string $key): void {
                unset($this->cache[$key]);
            },
        );
    }

    public function testCachesACountAfterTheFirstRequest(): void
    {
        $counts = $this->counts();

        self::assertSame(70, $counts->get(7, 2));
        self::assertSame(70, $counts->get(7, 2));
        self::assertSame(70, $this->counts()->get(7, 2));

        self::assertSame([['7']], $this->requests);
        self::assertSame(CommentCounts::TTL_SECONDS, $this->cache[CommentCounts::CACHE_PREFIX . '7']['ttl']);
    }

    public function testAThreadWithoutCommentsCountsZero(): void
    {
        self::assertSame(0, $this->counts()->get(3, 5));
        self::assertSame(0, $this->counts()->get(3, 5));
        self::assertCount(1, $this->requests);
    }

    public function testPrimesUncachedPostsFiftyToARequest(): void
    {
        $counts = $this->counts();
        $counts->get(1, 0);
        $counts->prime(range(1, 121));

        self::assertSame([['1'], array_map('strval', range(2, 51)), array_map('strval', range(52, 101)), array_map('strval', range(102, 121))], $this->requests);
        self::assertSame(1210, $counts->get(121, 0));
        self::assertCount(4, $this->requests);
    }

    public function testFallsBackToTheWordPressCountWhileCalmLensCantBeAsked(): void
    {
        $this->failing = true;
        $counts = $this->counts();

        self::assertSame(4, $counts->get(7, 4));
        self::assertSame(4, $counts->get(7, 4));
        self::assertCount(1, $this->requests);

        // Once the failure expires, the count is asked for again.
        unset($this->cache[CommentCounts::FAILURE_KEY]);
        $this->failing = false;
        self::assertSame(70, $counts->get(7, 4));
    }

    public function testStopsAskingEveryPostOnceCalmLensCantBeAsked(): void
    {
        $this->failing = true;
        $this->counts()->prime(range(1, 120));
        // Another page, for other posts, renders without asking either.
        self::assertSame(9, $this->counts()->get(500, 9));

        self::assertSame([array_map('strval', range(1, 50))], $this->requests);
        self::assertSame(CommentCounts::FAILURE_TTL_SECONDS, $this->cache[CommentCounts::FAILURE_KEY]['ttl']);
    }

    public function testForgettingAPostAsksForItsCountAgain(): void
    {
        $counts = $this->counts();
        $counts->prime([7, 8]);
        $counts->forget(['7']);

        self::assertSame(70, $counts->get(7, 0));
        self::assertSame(80, $counts->get(8, 0));
        self::assertSame([['7', '8'], ['7']], $this->requests);
    }
}
