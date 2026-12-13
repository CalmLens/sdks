<?php

declare(strict_types=1);

namespace CalmLens\Forum;

/**
 * Where an add-on keeps each post's `Parts` (as `Parts::toJson`) and whether CalmLens is holding it,
 * so only posts CalmLens held are released by its decisions.
 */
interface PartsStore
{
    /** The post's parts; empty for a post never checked. */
    public function parts(int $postId): Parts;

    public function save(int $postId, Parts $parts, bool $held): void;

    /** Whether CalmLens holds the post in the moderation queue. */
    public function isHeld(int $postId): bool;

    /** The post one of whose parts is this asset, or null. */
    public function postOf(string $assetId): ?int;
}
