<?php

declare(strict_types=1);

namespace CalmLens\Moderation\Job;

use CalmLens\Moderation\Forum;
use XF\Entity\Post;
use XF\Job\AbstractJob;

/** Checks a saved post again with its attachments, and holds or publishes it to match. */
class CheckPost extends AbstractJob
{
    public function run($maxRunTime)
    {
        $post = \XF::em()->find('XF:Post', $this->data['post_id'] ?? 0, ['Thread']);
        if ($post instanceof Post && $post->message_state !== 'deleted') {
            $workflow = Forum::workflow();
            $title = $post->isFirstPost() ? (string) $post->Thread?->title : null;
            $workflow->checkSaved((int) $post->post_id, (int) $post->user_id, Forum::text((string) $post->message, $title),
                Forum::images($post), Forum::context($workflow, (int) $post->Thread?->first_post_id, (int) $post->post_id));
        }
        return $this->complete();
    }

    public function getStatusMessage()
    {
        return 'Checking a post with CalmLens';
    }

    public function canCancel()
    {
        return false;
    }

    public function canTriggerByChoice()
    {
        return false;
    }
}
