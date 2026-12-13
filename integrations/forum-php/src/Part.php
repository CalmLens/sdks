<?php

declare(strict_types=1);

namespace CalmLens\Forum;

/** One CalmLens asset of a post, with its latest decision (null while undecided). */
final class Part
{
    public function __construct(public readonly string $assetId, public readonly ?string $decision) {}
}
