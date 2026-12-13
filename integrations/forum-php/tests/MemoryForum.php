<?php

declare(strict_types=1);

namespace CalmLens\Forum\Tests;

use CalmLens\Forum\Board;
use CalmLens\Forum\Parts;
use CalmLens\Forum\PartsStore;

/** A forum in memory: each post's parts, whether CalmLens holds it, and what the board was asked. */
final class MemoryForum implements Board, PartsStore
{
    /** @var array<int, array{string, bool}> */
    public array $posts = [];
    /** @var list<string> */
    public array $actions = [];

    public function hold(int $postId): void
    {
        $this->actions[] = "hold $postId";
    }

    public function release(int $postId): void
    {
        $this->actions[] = "release $postId";
    }

    public function parts(int $postId): Parts
    {
        return Parts::fromJson($this->posts[$postId][0] ?? null);
    }

    public function save(int $postId, Parts $parts, bool $held): void
    {
        $this->posts[$postId] = [$parts->toJson(), $held];
    }

    public function isHeld(int $postId): bool
    {
        return $this->posts[$postId][1] ?? false;
    }

    public function postOf(string $assetId): ?int
    {
        foreach (array_keys($this->posts) as $postId) {
            if ($this->parts($postId)->keyOf($assetId) !== null) {
                return $postId;
            }
        }
        return null;
    }
}
