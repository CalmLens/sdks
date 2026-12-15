<?php

namespace CalmLens\WordPress\Tests;

use CalmLens\WordPress\ApiException;
use CalmLens\WordPress\Importer;
use CalmLens\WordPress\ImportLine;
use CalmLens\WordPress\Plugin;
use PHPUnit\Framework\TestCase;

final class ImporterTest extends TestCase
{
    private ?array $state = null;
    /** @var list<list<array>> the lines of each import request. */
    private array $requests = [];
    /** @var list<int> request numbers (from 1) that fail. */
    private array $failing = [];
    /** The error failing requests throw. */
    private ApiException $failure;
    /** @var list<array{classify: bool, update: bool}> each request's flags. */
    private array $flags = [];
    /** @var list<int> the pauses before batches were sent again. */
    private array $slept = [];

    protected function setUp(): void
    {
        $this->failure = new ApiException('network/failed', 'Timed out');
    }

    /** @param list<array{id: int, parent: int, status: string}> $comments */
    private function importer(array $comments, ?callable $lines = null): Importer
    {
        return new Importer(
            static fn () => $comments,
            $lines ?? static fn (array $ids) => array_map(static fn (int $id) => [
                'id' => (string) $id,
                'parentId' => ($parent = self::parentOf($comments, $id)) ? (string) $parent : null,
                'body' => 'Hi',
            ], $ids),
            function (array $lines, bool $classify, bool $update) {
                $this->requests[] = $lines;
                $this->flags[] = ['classify' => $classify, 'update' => $update];
                if (in_array(count($this->requests), $this->failing, true)) {
                    throw $this->failure;
                }
                return ['imported' => count($lines) - 1, 'updated' => 0, 'skipped' => 1, 'failed' => []];
            },
            fn () => $this->state,
            function (?array $state): void {
                $this->state = $state;
            },
            function (int $seconds): void {
                $this->slept[] = $seconds;
            },
        );
    }

    private static function parentOf(array $comments, int $id): int
    {
        foreach ($comments as $comment) {
            if ($comment['id'] === $id) {
                return $comment['parent'];
            }
        }
        return 0;
    }

    /**
     * 2,500 comments where every fifth replies to a later comment's ID, as WordPress allows after
     * comments are moved between posts or imported.
     */
    private static function comments(): array
    {
        $comments = [];
        for ($id = 1; $id <= 2500; $id++) {
            $parent = $id % 5 === 0 && $id < 2500 ? $id + 1 : 0;
            $comments[] = ['id' => $id, 'parent' => $parent, 'status' => '1'];
        }
        return $comments;
    }

    public function testSendsBatchesWithParentsBeforeReplies(): void
    {
        $state = $this->importer(self::comments())->run();

        self::assertSame([500, 500, 500, 500, 500], array_map('count', $this->requests));
        $sent = [];
        foreach (array_merge(...$this->requests) as $line) {
            if ($line['parentId'] !== null) {
                self::assertArrayHasKey($line['parentId'], $sent, "{$line['id']} was sent before its parent");
            }
            $sent[$line['id']] = true;
        }
        self::assertCount(2500, $sent);
        // The summary counts every batch of the run.
        self::assertSame(['done', 2495, 5, 0], [$state['status'], $state['imported'], $state['skipped'], $state['failed']]);
    }

    public function testSendsSmallerBatchesWhenEachCommentIsModerated(): void
    {
        $comments = array_map(static fn (int $id) => ['id' => $id, 'parent' => 0, 'status' => '1'], range(1, 120));
        $this->importer($comments)->run(true);

        self::assertSame([50, 50, 20], array_map('count', $this->requests));
        self::assertSame([true], array_values(array_unique(array_column($this->flags, 'classify'))));
    }

    public function testEachRunSendsItsOwnFlags(): void
    {
        $this->failing = [2];
        $this->failure = new ApiException('auth/invalid-key', 'Invalid key', 401);
        $comments = array_slice(self::comments(), 0, 1000);
        try {
            $this->importer($comments)->run();
        } catch (ApiException) {
        }
        $this->importer($comments)->run(true, null, true);

        self::assertSame(['classify' => false, 'update' => false], $this->flags[0]);
        self::assertSame(['classify' => true, 'update' => true], $this->flags[2]);
    }

    public function testImportsEveryCommentButSpamAndItsReplies(): void
    {
        $order = Importer::order([
            ['id' => 1, 'parent' => 0, 'status' => '1'],
            ['id' => 2, 'parent' => 0, 'status' => 'spam'],
            ['id' => 3, 'parent' => 2, 'status' => '1'],
            ['id' => 4, 'parent' => 3, 'status' => '1'],
            ['id' => 5, 'parent' => 1, 'status' => '0'],
            ['id' => 6, 'parent' => 99, 'status' => '1'],
            ['id' => 7, 'parent' => 8, 'status' => '1'],
            ['id' => 8, 'parent' => 7, 'status' => '1'],
            ['id' => 9, 'parent' => 0, 'status' => 'trash'],
            ['id' => 10, 'parent' => 9, 'status' => '1'],
        ]);

        self::assertSame([1, 9, 5, 10], $order);
        self::assertSame(
            ['published', 'removed', 'deleted', 'deleted', null],
            array_map([ImportLine::class, 'status'], ['1', '0', 'trash', 'post-trashed', 'spam']),
        );
    }

    public function testSendsABatchThatTimedOutAgainAtHalfTheSize(): void
    {
        $this->failing = [2, 3];
        $state = $this->importer(self::comments())->run();

        self::assertSame([500, 500, 250, 125], array_slice(array_map('count', $this->requests), 0, 4));
        self::assertSame([2, 4], $this->slept);
        self::assertSame($this->requests[1][0]['id'], $this->requests[3][0]['id'], 'the failed batch is sent again');
        $sent = array_merge($this->requests[0], ...array_slice($this->requests, 3));
        self::assertCount(2500, array_unique(array_column($sent, 'id')));
        self::assertSame(2500, $state['offset']);
        self::assertSame('done', $state['status']);
    }

    public function testStopsAfterARunOfFailuresAndCarriesOnFromThatBatch(): void
    {
        $this->failing = [2, 3, 4, 5];
        $importer = $this->importer(self::comments());
        try {
            $importer->run();
            self::fail('The second batch should keep failing');
        } catch (ApiException $error) {
            self::assertSame('network/failed', $error->errorCode);
        }
        self::assertCount(1 + 1 + Importer::RETRIES, $this->requests);
        self::assertSame(['running', 500], [$this->state['status'], $this->state['offset']]);

        $state = $this->importer(self::comments())->run();

        self::assertSame($this->requests[1][0]['id'], $this->requests[5][0]['id'], 'the failed batch is sent again');
        // Halved for each of the four failures.
        self::assertSame(intdiv(Importer::BATCH_SIZE, 16), count($this->requests[5]));
        self::assertSame('done', $state['status']);
    }

    public function testStopsAtOnceWhenTheRequestNeedsFixing(): void
    {
        $this->failing = [2];
        $this->failure = new ApiException('auth/invalid-key', 'Invalid key', 401);
        try {
            $this->importer(self::comments())->run();
            self::fail('The second batch should fail');
        } catch (ApiException $error) {
            self::assertFalse($error->isRetryable());
        }
        self::assertCount(2, $this->requests);
        self::assertSame([], $this->slept);
        self::assertSame(Importer::BATCH_SIZE, $this->state['batchSize']);
    }

    public function testCutsCommentsTooLongToImportAndListsThem(): void
    {
        $comments = [['id' => 1, 'parent' => 0, 'status' => '1'], ['id' => 2, 'parent' => 0, 'status' => '1']];
        $state = $this->importer($comments, static fn (array $ids) => array_map(static fn (int $id) => [
            'id' => (string) $id,
            'parentId' => null,
            'body' => $id === 2 ? str_repeat('😀', 2600) : 'Hi',
        ], $ids))->run();

        self::assertSame(ImportLine::BODY_MAX_LENGTH, strlen(mb_convert_encoding($this->requests[0][1]['body'], 'UTF-16LE', 'UTF-8')) / 2);
        self::assertSame('Hi', $this->requests[0][0]['body']);
        self::assertSame([1, ['2']], [$state['shortened'], $state['shortenedIds']]);
    }

    public function testRestartStartsFromTheFirstComment(): void
    {
        $this->failing = [2];
        $this->failure = new ApiException('auth/invalid-key', 'Invalid key', 401);
        $importer = $this->importer(self::comments());
        try {
            $importer->run();
        } catch (ApiException) {
        }
        $importer->restart();
        $importer->runBatch();

        self::assertSame($this->requests[0], $this->requests[2]);
    }

    public function testSkipsABatchWhoseCommentsWereDeleted(): void
    {
        $comments = [['id' => 1, 'parent' => 0, 'status' => '1']];
        $state = $this->importer($comments, static fn () => [])->run();

        self::assertSame([], $this->requests);
        self::assertSame(['done', 1], [$state['status'], $state['offset']]);
    }

    public function testImportLinesMatchTheSignedInAuthorAndTheApiLimits(): void
    {
        $line = ImportLine::build([
            'id' => 12,
            'parent' => 3,
            'postId' => 7,
            'userId' => 42,
            'authorName' => '  Ada  ',
            'authorEmail' => 'Ada@Example.com',
            'content' => '<p>Hi <a href="https://example.com/x">there</a> &amp; welcome</p><div>Bye</div>',
            'createdAt' => 1_700_000_000_000,
            'status' => '0',
        ], ['url' => 'https://blog.example/hello', 'title' => 'Hello &amp; <em>welcome</em>']);

        self::assertSame(Plugin::userAuthorId(42), $line['author']['id']);
        self::assertSame(['id' => 'wp-user-42', 'name' => 'Ada', 'email' => 'ada@example.com'], $line['author']);
        self::assertSame(['key' => '7', 'url' => 'https://blog.example/hello', 'title' => 'Hello & welcome'], $line['thread']);
        self::assertSame(['12', '3', 1_700_000_000_000], [$line['id'], $line['parentId'], $line['createdAt']]);
        self::assertSame("Hi there (https://example.com/x) & welcome\n\nBye", $line['body']);
        self::assertSame('removed', $line['status']);
    }

    /** A signed test code is the comment, so it reaches CalmLens as written for moderation. */
    public function testKeepsTestCodesInTheText(): void
    {
        $code = '<!calmlens-test ' . str_repeat('a', 40) . '>';
        self::assertSame("Look: $code", ImportLine::text("<p>Look: $code</p>"));
    }

    /** The JavaScript SDK's WordPress importer checks the same fixture. */
    public function testAuthorIdsMatchTheSharedFixture(): void
    {
        $fixture = json_decode((string) file_get_contents(__DIR__ . '/fixtures/commenter-ids.json'), true, 512, JSON_THROW_ON_ERROR);
        foreach ($fixture['cases'] as $case) {
            $line = ImportLine::build([
                'id' => $case['commentId'],
                'parent' => 0,
                'postId' => 1,
                'userId' => $case['userId'],
                'authorName' => 'Reader',
                'authorEmail' => $case['email'],
                'content' => 'Hi',
                'createdAt' => 1_700_000_000_000,
                'status' => '1',
            ], ['url' => null, 'title' => '']);
            self::assertSame($case['commenterId'], $line['author']['id'] ?? null);
            if ($case['commenterId'] === null) {
                // Whoever signs in with a code sent to the address is them.
                self::assertSame(strtolower(trim($case['email'])), $line['author']['email']);
            }
            if ($case['userId'] > 0) {
                self::assertSame($case['commenterId'], Plugin::userAuthorId($case['userId']));
            }
        }
    }

    public function testImportLinesSetClosedThreadStatusOnlyWhenClosed(): void
    {
        $base = [
            'id' => 12,
            'parent' => 0,
            'postId' => 7,
            'userId' => 42,
            'authorName' => 'Ada',
            'authorEmail' => 'ada@example.com',
            'content' => 'Hi',
            'createdAt' => 1_700_000_000_000,
            'status' => '1',
        ];
        $open = ImportLine::build($base, ['url' => 'https://blog.example/hello', 'title' => 'Open', 'status' => 'open']);
        $closed = ImportLine::build($base, ['url' => 'https://blog.example/hello', 'title' => 'Closed', 'status' => 'closed']);

        self::assertArrayNotHasKey('status', $open['thread']);
        self::assertSame('closed', $closed['thread']['status']);
    }

    public function testGuestsWithoutAnEmailAddressAreOneAuthorPerComment(): void
    {
        self::assertNotSame(ImportLine::authorId(0, '', 1), ImportLine::authorId(0, '', 2));
    }
}
