<?php

declare(strict_types=1);

namespace CalmLens\Moderation\XF\Service\Post;

use CalmLens\Moderation\Forum;

/** Records a moderator's rejection when a reply waiting in the approval queue is deleted. */
class Deleter extends XFCP_Deleter
{
    public function delete($type, $reason = '')
    {
        $moderated = $this->post->message_state === 'moderated';
        $deleted = parent::delete($type, $reason);
        if ($deleted && $moderated) {
            Forum::recordReview((int) $this->post->post_id, false);
        }
        return $deleted;
    }
}
