<?php

declare(strict_types=1);

namespace CalmLens\Moderation\XF\Service\Thread;

use CalmLens\Moderation\Forum;

/** Records a moderator's rejection when a thread waiting in the approval queue is deleted. */
class Deleter extends XFCP_Deleter
{
    public function delete($type, $reason = '')
    {
        $moderated = $this->thread->discussion_state === 'moderated';
        $firstPostId = (int) $this->thread->first_post_id;
        $deleted = parent::delete($type, $reason);
        if ($deleted && $moderated) {
            Forum::recordReview($firstPostId, false);
        }
        return $deleted;
    }
}
