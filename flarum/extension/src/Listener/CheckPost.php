<?php

declare(strict_types=1);

namespace CalmLens\Flarum\Listener;

use CalmLens\Flarum\Forum;
use Flarum\Post\CommentPost;
use Flarum\Post\Event\Saving;

/**
 * Checks a new or edited comment as Flarum saves it: one CalmLens holds is saved unapproved with a
 * `calmlens` flag, and an edit that fixes a post CalmLens held approves it again.
 */
class CheckPost
{
    public function __construct(private readonly Forum $forum) {}

    public function handle(Saving $event): void
    {
        $post = $event->post;
        if (!$post instanceof CommentPost || ($post->exists && !$post->isDirty('content')) || !$this->forum->checks($event->actor)) {
            return;
        }
        $workflow = $this->forum->workflow();
        $discussion = $post->discussion;
        $first = $post->exists ? $discussion?->first_post_id === $post->id : $discussion?->first_post_id === null;
        $text = Forum::text((string) $post->content, $first ? (string) $discussion?->title : null);
        $context = $first || $discussion?->first_post_id === null ? [] : $workflow->contextOf([(int) $discussion->first_post_id]);

        if (!$post->exists) {
            $check = $workflow->checkNew((int) $event->actor->id, $text, contextAssetIds: $context);
            if ($check === null) {
                return;
            }
            if ($check->held) {
                $post->is_approved = false;
            }
            $post->afterSave(function (CommentPost $post) use ($check) {
                $this->forum->workflow()->saved((int) $post->id, $check);
                if ($check->held) {
                    $this->forum->holdPost($post);
                }
            });
            return;
        }

        $wasHeld = $this->forum->isHeld((int) $post->id);
        $check = $workflow->checkEdit((int) $post->id, (int) $post->user_id, $text, contextAssetIds: $context);
        if ($check === null || $check->held === $wasHeld) {
            return;
        }
        $postId = (int) $post->id;
        $post->afterSave(fn () => $check->held ? $this->forum->hold($postId) : $this->forum->release($postId));
    }
}
