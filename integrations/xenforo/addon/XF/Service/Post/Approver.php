<?php

declare(strict_types=1);

namespace CalmLens\Moderation\XF\Service\Post;

use CalmLens\Moderation\Forum;

/** Records a moderator's approval of a reply CalmLens held. */
class Approver extends XFCP_Approver
{
    public function approve()
    {
        $approved = parent::approve();
        if ($approved) {
            Forum::recordReview((int) $this->post->post_id, true);
        }
        return $approved;
    }
}
