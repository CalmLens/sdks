<?php

declare(strict_types=1);

namespace CalmLens\Forum;

/** A post checked by a `Workflow`: its parts and whether the forum should hold it. */
final class Check
{
    public function __construct(public readonly Parts $parts, public readonly bool $held) {}
}
