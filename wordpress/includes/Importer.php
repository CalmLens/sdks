<?php

namespace CalmLens\WordPress;

/**
 * Sends a site's WordPress comments to CalmLens in batches of 1,000, parents before their replies,
 * and records its place after every batch, so an import that stops (a timeout, a failed request)
 * carries on from the next batch. CalmLens skips comments it imported before, so sending a batch
 * twice is harmless.
 */
final class Importer
{
    public const BATCH_SIZE = 1000;
    /** Failed comments kept in the state to show; the count covers all of them. */
    private const FAILURES_KEPT = 50;

    /** @var callable(): list<array{id: int, parent: int, approved: bool}> */
    private $listComments;
    /** @var callable(list<int>): list<array<string, mixed>> */
    private $lines;
    /** @var callable(list<array<string, mixed>>, bool): array{imported: int, skipped: int, failed: list<array{id: string, code: string}>} */
    private $send;
    /** @var callable(): ?array */
    private $loadState;
    /** @var callable(?array): void */
    private $saveState;

    /**
     * @param callable(): list<array{id: int, parent: int, approved: bool}> $listComments every comment, approved or not.
     * @param callable(list<int> $ids): list<array<string, mixed>> $lines the import lines of those comments, in that order.
     * @param callable(list<array<string, mixed>> $lines, bool $classify): array $send the import request.
     * @param callable(): ?array $loadState
     * @param callable(?array $state): void $saveState
     */
    public function __construct(callable $listComments, callable $lines, callable $send, callable $loadState, callable $saveState)
    {
        $this->listComments = $listComments;
        $this->lines = $lines;
        $this->send = $send;
        $this->loadState = $loadState;
        $this->saveState = $saveState;
    }

    /**
     * The comments to import, parents first: approved comments whose parents are all approved too,
     * as WordPress shows them, ordered by depth and then ID.
     *
     * @param list<array{id: int, parent: int, approved: bool}> $comments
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
        if ($comment === null || !$comment['approved'] || isset($seen[$id])) {
            return $depths[$id] = null;
        }
        if ($comment['parent'] === 0) {
            return $depths[$id] = 0;
        }
        $seen[$id] = true;
        $parent = self::depth($comment['parent'], $byId, $depths, $seen);
        return $depths[$id] = $parent === null ? null : $parent + 1;
    }

    /** The import's state, or null when none has started. */
    public function state(): ?array
    {
        $state = ($this->loadState)();
        return is_array($state) ? $state : null;
    }

    /** Forgets the import's place, so the next batch starts from the first comment. */
    public function restart(): void
    {
        ($this->saveState)(null);
    }

    /**
     * Sends the next batch and returns the state after it. The first batch fixes the order of the
     * comments to send, so later batches carry on from the same list.
     *
     * @throws ApiException when the request fails; the state still points at that batch.
     */
    public function runBatch(bool $classify = false): array
    {
        $state = $this->state();
        if ($state === null || $state['status'] === 'done') {
            $state = [
                'status' => 'running',
                'ids' => self::order(($this->listComments)()),
                'offset' => 0,
                'imported' => 0,
                'skipped' => 0,
                'failed' => 0,
                'failures' => [],
                'classify' => $classify,
            ];
        }
        $batch = array_slice($state['ids'], $state['offset'], self::BATCH_SIZE);
        // Comments deleted since the import started have no lines.
        $lines = $batch === [] ? [] : ($this->lines)($batch);
        if ($batch !== []) {
            $result = $lines === [] ? [] : ($this->send)($lines, (bool) $state['classify']);
            $state['offset'] += count($batch);
            $state['imported'] += (int) ($result['imported'] ?? 0);
            $state['skipped'] += (int) ($result['skipped'] ?? 0);
            $failed = is_array($result['failed'] ?? null) ? $result['failed'] : [];
            $state['failed'] += count($failed);
            $state['failures'] = array_slice([...$state['failures'], ...$failed], 0, self::FAILURES_KEPT);
        }
        if ($state['offset'] >= count($state['ids'])) {
            $state['status'] = 'done';
        }
        ($this->saveState)($state);
        return $state;
    }

    /**
     * Sends batches until every comment is sent.
     *
     * @param ?callable(array $state): void $progress called after each batch.
     */
    public function run(bool $classify = false, ?callable $progress = null): array
    {
        do {
            $state = $this->runBatch($classify);
            if ($progress) {
                $progress($state);
            }
        } while ($state['status'] !== 'done');
        return $state;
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
