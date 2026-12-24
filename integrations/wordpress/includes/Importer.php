<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Sends a site's WordPress comments to CalmLens in batches, parents before their replies, and
 * records its place after every batch, so an import that stops (a timeout, a failed request)
 * carries on from the next batch. CalmLens skips comments it imported before, so sending a batch
 * twice is harmless. A batch that times out or meets a server error is sent again at half the
 * size, a few times, before the import stops.
 */
final class Importer
{
    public const BATCH_SIZE = 500;
    /** Comments a batch sends when each is moderated, which takes longer per comment. */
    public const CLASSIFY_BATCH_SIZE = 50;
    /** The smallest batch a failing batch is halved to. */
    public const MIN_BATCH_SIZE = 25;
    /** Batches that may fail in a row, each sent again at half the size, before a run stops. */
    public const RETRIES = 3;
    /** Failed and shortened comments kept in the state to show; the counts cover all of them. */
    private const LISTED = 50;

    /** @var callable(): list<array{id: int, parent: int, status: string}> */
    private $listComments;
    /** @var callable(list<int>): list<array<string, mixed>> */
    private $lines;
    /** @var callable(list<array<string, mixed>>, bool, bool): array{imported: int, updated?: int, skipped: int, failed: list<array{id: string, code: string}>} */
    private $send;
    /** @var callable(): ?array */
    private $loadState;
    /** @var callable(?array): void */
    private $saveState;
    /** @var callable(int): void */
    private $sleep;

    /**
     * @param callable(): list<array{id: int, parent: int, status: string}> $listComments every comment, with its WordPress status (`WordPressComments::status`).
     * @param callable(list<int> $ids): list<array<string, mixed>> $lines the import lines of those comments, in that order.
     * @param callable(list<array<string, mixed>> $lines, bool $classify, bool $update): array $send the import request.
     * @param callable(): ?array $loadState
     * @param callable(?array $state): void $saveState
     * @param ?callable(int $seconds): void $sleep waits before a batch is sent again.
     */
    public function __construct(callable $listComments, callable $lines, callable $send, callable $loadState, callable $saveState, ?callable $sleep = null)
    {
        $this->listComments = $listComments;
        $this->lines = $lines;
        $this->send = $send;
        $this->loadState = $loadState;
        $this->saveState = $saveState;
        $this->sleep = $sleep ?? static function (int $seconds): void {
            sleep($seconds);
        };
    }

    /**
     * The comments to import, parents first, ordered by depth and then ID: every comment but spam
     * (approved ones are published, held ones arrive removed for a moderator to restore, trashed
     * ones as deleted placeholders), and not replies to spam or to comments that are gone.
     *
     * @param list<array{id: int, parent: int, status: string}> $comments
     * @return list<int>
     */
    public static function order(array $comments): array
    {
        $byId = [];
        foreach ($comments as $comment) {
            $byId[$comment['id']] = $comment;
        }
        $depths = [];
        foreach ($byId as $id => $_) {
            $depth = self::depth($id, $byId, $depths, []);
            if ($depth !== null) {
                $depths[$id] = $depth;
            }
        }
        $ids = array_keys(array_filter($depths, static fn ($depth) => $depth !== null));
        usort($ids, static fn (int $a, int $b) => [$depths[$a], $a] <=> [$depths[$b], $b]);
        return $ids;
    }

    /** @param array<int, true> $seen the chain so far, to stop at a loop. */
    private static function depth(int $id, array $byId, array &$depths, array $seen): ?int
    {
        if (array_key_exists($id, $depths)) {
            return $depths[$id];
        }
        $comment = $byId[$id] ?? null;
        if ($comment === null || ImportLine::status($comment['status']) === null || isset($seen[$id])) {
            return $depths[$id] = null;
        }
        if ($comment['parent'] === 0) {
            return $depths[$id] = 0;
        }
        $seen[$id] = true;
        $parent = self::depth($comment['parent'], $byId, $depths, $seen);
        return $depths[$id] = $parent === null ? null : $parent + 1;
    }

    /** The import's state, or null when none has started (or an earlier version of the plugin saved it). */
    public function state(): ?array
    {
        $state = ($this->loadState)();
        return is_array($state) && isset($state['batchSize'], $state['shortenedIds']) ? $state : null;
    }

    /** Forgets the import's place, so the next batch starts from the first comment. */
    public function restart(): void
    {
        ($this->saveState)(null);
    }

    /**
     * Sends the next batch and returns the state after it. The first batch fixes the order of the
     * comments to send, so later batches carry on from the same list; `$classify` and `$update`
     * apply to the batches sent from now on.
     *
     * @throws ApiException when the request fails; the state still points at that batch, and a
     *         batch that may succeed when sent again is halved for next time.
     */
    public function runBatch(bool $classify = false, bool $update = false): array
    {
        $state = $this->state();
        if ($state === null || $state['status'] === 'done') {
            $state = [
                'status' => 'running',
                'ids' => self::order(($this->listComments)()),
                'offset' => 0,
                'batchSize' => self::BATCH_SIZE,
                'imported' => 0,
                'updated' => 0,
                'skipped' => 0,
                'failed' => 0,
                'failures' => [],
                'shortened' => 0,
                'shortenedIds' => [],
            ];
        }
        $state['classify'] = $classify;
        $state['update'] = $update;
        $size = min((int) $state['batchSize'], $classify ? self::CLASSIFY_BATCH_SIZE : self::BATCH_SIZE);
        $batch = array_slice($state['ids'], $state['offset'], $size);
        // Comments deleted since the import started have no lines.
        $lines = [];
        $shortened = [];
        foreach ($batch === [] ? [] : ($this->lines)($batch) as $line) {
            if (ImportLine::isTooLong($line['body'])) {
                $line['body'] = ImportLine::truncate($line['body'], ImportLine::BODY_MAX_LENGTH);
                $shortened[] = $line['id'];
            }
            $lines[] = $line;
        }
        if ($batch !== []) {
            try {
                $result = $lines === [] ? [] : ($this->send)($lines, $classify, $update);
            } catch (ApiException $error) {
                if ($error->isRetryable()) {
                    $state['batchSize'] = max(self::MIN_BATCH_SIZE, intdiv($size, 2));
                    ($this->saveState)($state);
                }
                throw $error;
            }
            $state['offset'] += count($batch);
            $state['imported'] += (int) ($result['imported'] ?? 0);
            $state['updated'] += (int) ($result['updated'] ?? 0);
            $state['skipped'] += (int) ($result['skipped'] ?? 0);
            $failed = is_array($result['failed'] ?? null) ? $result['failed'] : [];
            $state['failed'] += count($failed);
            $state['failures'] = array_slice([...$state['failures'], ...$failed], 0, self::LISTED);
            $state['shortened'] += count($shortened);
            $state['shortenedIds'] = array_slice([...$state['shortenedIds'], ...$shortened], 0, self::LISTED);
        }
        if ($state['offset'] >= count($state['ids'])) {
            $state['status'] = 'done';
        }
        ($this->saveState)($state);
        return $state;
    }

    /**
     * Sends batches until every comment is sent. A batch that may succeed when sent again (a
     * timeout or a server error) is sent again, halved, after a pause, up to `RETRIES` times in a row.
     *
     * @param ?callable(array $state): void $progress called after each batch.
     * @throws ApiException when a batch can't be sent.
     */
    public function run(bool $classify = false, ?callable $progress = null, bool $update = false): array
    {
        $failures = 0;
        for (;;) {
            try {
                $state = $this->runBatch($classify, $update);
            } catch (ApiException $error) {
                if (!$error->isRetryable() || ++$failures > self::RETRIES) {
                    throw $error;
                }
                ($this->sleep)(2 ** $failures);
                continue;
            }
            $failures = 0;
            if ($progress) {
                $progress($state);
            }
            if ($state['status'] === 'done') {
                return $state;
            }
        }
    }

    /** A summary of the state without the list of IDs, for the admin page. */
    public static function summary(?array $state): ?array
    {
        if ($state === null) {
            return null;
        }
        $summary = $state;
        unset($summary['ids']);
        $summary['total'] = count($state['ids']);
        return $summary;
    }
}
