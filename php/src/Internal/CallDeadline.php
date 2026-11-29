<?php

declare(strict_types=1);

namespace CalmLens\Internal;

/**
 * When a call's `deadlineMs` passes, in seconds on the session's clock. A call keeps it under
 * `Session::DEADLINE` in its request options, so the requests it makes, and calls nested in it,
 * share the deadline it started with.
 *
 * @internal
 */
final class CallDeadline
{
    public function __construct(public readonly float $at) {}
}
