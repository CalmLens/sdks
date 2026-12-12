<?php

declare(strict_types=1);

namespace CalmLens\Moderation\XF\Service\Thread;

use CalmLens\Moderation\Forum;

/** Records a moderator's approval of a thread whose first post CalmLens held. */
class Approver extends XFCP_Approver
{
    public function approve()
    {
        $approved = parent::approve();
        if ($approved) {
            Forum::recordReview((int) $this->thread->first_post_id, true);
        }
        return $approved;
    }
}
