<?php

declare(strict_types=1);

namespace CalmLens\Forum;

/** What a `Workflow` asks of the forum: holding a saved post in its moderation queue and releasing it. */
interface Board
{
    /** Puts a published post in the forum's moderation queue, hidden from members. */
    public function hold(int $postId): void;

    /** Publishes a post CalmLens held, as approving it from the moderation queue would. */
    public function release(int $postId): void;
}
