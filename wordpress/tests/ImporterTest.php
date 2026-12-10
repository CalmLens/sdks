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

    /** @param list<array{id: int, parent: int, approved: bool}> $comments */
    private function importer(array $comments, ?callable $lines = null): Importer
    {
        return new Importer(
            static fn () => $comments,
            $lines ?? static fn (array $ids) => array_map(static fn (int $id) => [
                'id' => (string) $id,
                'parentId' => ($parent = self::parentOf($comments, $id)) ? (string) $parent : null,
            ], $ids),
            function (array $lines, bool $classify) {
                $this->requests[] = $lines;
                if (in_array(count($this->requests), $this->failing, true)) {
                    throw new ApiException('http/503', 'Unavailable', 503);
                }
                return ['imported' => count($lines) - 1, 'skipped' => 1, 'failed' => []];
            },
            fn () => $this->state,
            function (?array $state): void {
                $this->state = $state;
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
            $comments[] = ['id' => $id, 'parent' => $parent, 'approved' => true];
        }
        return $comments;
    }

    public function testSendsBatchesOfAThousandWithParentsBeforeReplies(): void
    {
        $state = $this->importer(self::comments())->run();

        self::assertSame([1000, 1000, 500], array_map('count', $this->requests));
        $sent = [];
        foreach (array_merge(...$this->requests) as $line) {
            if ($line['parentId'] !== null) {
                self::assertArrayHasKey($line['parentId'], $sent, "{$line['id']} was sent before its parent");
            }
            $sent[$line['id']] = true;
        }
        self::assertCount(2500, $sent);
        self::assertSame(['done', 2497, 3, 0], [$state['status'], $state['imported'], $state['skipped'], $state['failed']]);
    }

    public function testLeavesOutUnapprovedCommentsAndTheirReplies(): void
    {
        $order = Importer::order([
            ['id' => 1, 'parent' => 0, 'approved' => true],
            ['id' => 2, 'parent' => 0, 'approved' => false],
            ['id' => 3, 'parent' => 2, 'approved' => true],
            ['id' => 4, 'parent' => 3, 'approved' => true],
            ['id' => 5, 'parent' => 1, 'approved' => true],
            ['id' => 6, 'parent' => 99, 'approved' => true],
            ['id' => 7, 'parent' => 8, 'approved' => true],
            ['id' => 8, 'parent' => 7, 'approved' => true],
        ]);

        self::assertSame([1, 5], $order);
    }

    public function testCarriesOnFromTheBatchThatFailed(): void
    {
        $this->failing = [2];
        $importer = $this->importer(self::comments());
        try {
            $importer->run();
            self::fail('The second batch should fail');
        } catch (ApiException $error) {
            self::assertSame('http/503', $error->errorCode);
        }
        self::assertSame(['running', 1000], [$this->state['status'], $this->state['offset']]);

        $state = $this->importer(self::comments())->run();

        self::assertSame([1000, 1000, 1000, 500], array_map('count', $this->requests));
        self::assertSame($this->requests[1], $this->requests[2], 'the failed batch is sent again');
        $resent = array_merge($this->requests[0], ...array_slice($this->requests, 2));
        self::assertCount(2500, array_unique(array_column($resent, 'id')));
        self::assertSame('done', $state['status']);
    }

    public function testRestartStartsFromTheFirstComment(): void
    {
        $this->failing = [2];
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
        $comments = [['id' => 1, 'parent' => 0, 'approved' => true]];
        $state = $this->importer($comments, static fn () => [])->run();

        self::assertSame([], $this->requests);
        self::assertSame(['done', 1], [$state['status'], $state['offset']]);
    }

    public function testImportLinesMatchTheSignedInCommenterAndTheApiLimits(): void
    {
        $line = ImportLine::build([
            'id' => 12,
            'parent' => 3,
            'postId' => 7,
            'userId' => 42,
            'authorName' => '  Ada  ',
            'authorEmail' => 'Ada@Example.com',
            'avatarUrl' => 'https://secure.gravatar.com/avatar/x',
            'content' => '<p>Hi <a href="https://example.com/x">there</a> &amp; welcome</p><p>' . str_repeat('😀', 2600) . '</p>',
            'createdAt' => 1_700_000_000_000,
        ], ['url' => 'https://blog.example/hello', 'title' => 'Hello &amp; <em>welcome</em>']);

        self::assertSame(Plugin::userCommenterId(42), $line['author']['id']);
        self::assertSame(['id' => 'wp-user-42', 'name' => 'Ada', 'email' => 'ada@example.com', 'avatarUrl' => 'https://secure.gravatar.com/avatar/x'], $line['author']);
        self::assertSame(['key' => '7', 'url' => 'https://blog.example/hello', 'title' => 'Hello & welcome'], $line['thread']);
        self::assertSame(['12', '3', 1_700_000_000_000], [$line['id'], $line['parentId'], $line['createdAt']]);
        self::assertStringStartsWith("Hi there (https://example.com/x) & welcome\n\n😀", $line['body']);
        self::assertSame(ImportLine::BODY_MAX_LENGTH, strlen(mb_convert_encoding($line['body'], 'UTF-16LE', 'UTF-8')) / 2);
    }

    /** The JavaScript SDK's WordPress importer checks the same fixture. */
    public function testCommenterIdsMatchTheSharedFixture(): void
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
                'avatarUrl' => null,
                'content' => 'Hi',
                'createdAt' => 1_700_000_000_000,
            ], ['url' => null, 'title' => '']);
            self::assertSame($case['commenterId'], $line['author']['id']);
            if ($case['userId'] > 0) {
                self::assertSame($case['commenterId'], Plugin::userCommenterId($case['userId']));
            }
        }
    }

    public function testGuestsAreOneCommenterPerEmailAddress(): void
    {
        self::assertSame(ImportLine::authorId(0, 'a@example.com', 1), ImportLine::authorId(0, 'A@example.com', 2));
        self::assertNotSame(ImportLine::authorId(0, 'a@example.com', 1), ImportLine::authorId(0, 'b@example.com', 1));
        self::assertNotSame(ImportLine::authorId(0, '', 1), ImportLine::authorId(0, '', 2));
    }
}
