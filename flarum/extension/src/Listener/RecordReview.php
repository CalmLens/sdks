<?php

declare(strict_types=1);

namespace CalmLens\Flarum\Listener;

use CalmLens\CalmLensException;
use CalmLens\Flarum\Forum;
use Flarum\Approval\Event\PostWasApproved;
use Flarum\Flags\Flag;
use Flarum\Post\Event\Deleted;
use Flarum\Post\Event\Hidden;

/** Records moderators' approvals, and hiding or deleting, of posts CalmLens held. */
class RecordReview
{
    public function __construct(private readonly Forum $forum) {}

    public function approved(PostWasApproved $event): void
    {
        if (Forum::$releasing) {
            return;
        }
        // The approval extension clears its own flag; the moderator's approval answers CalmLens's too.
        Flag::query()->where('post_id', $event->post->id)->where('type', Forum::FLAG)->delete();
        $this->record((int) $event->post->id, true);
    }

    /** Hiding or deleting a post: recorded only for a post CalmLens holds (`Workflow::reviewed`). */
    public function rejected(Hidden|Deleted $event): void
    {
        $this->record((int) $event->post->id, false);
    }

    private function record(int $postId, bool $approved): void
    {
        try {
            $this->forum->workflow()->reviewed($postId, $approved,
                sprintf('%s by a moderator in Flarum (post %d)', $approved ? 'Approved' : 'Rejected', $postId));
        } catch (CalmLensException) {
            // The moderator's decision stands in Flarum; CalmLens keeps its own until a reviewer changes it.
        }
    }
}
