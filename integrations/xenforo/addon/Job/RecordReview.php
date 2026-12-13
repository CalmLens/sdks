<?php

declare(strict_types=1);

namespace CalmLens\Moderation\Job;

use CalmLens\Moderation\Forum;
use XF\Job\AbstractJob;

/** Records a moderator's decision on a post CalmLens held, in CalmLens. */
class RecordReview extends AbstractJob
{
    public function run($maxRunTime)
    {
        $postId = (int) ($this->data['post_id'] ?? 0);
        $approved = (bool) ($this->data['approved'] ?? false);
        Forum::workflow()->reviewed($postId, $approved,
            sprintf('%s by a moderator in XenForo (post %d)', $approved ? 'Approved' : 'Rejected', $postId));
        return $this->complete();
    }

    public function getStatusMessage()
    {
        return 'Recording a moderator decision in CalmLens';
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
