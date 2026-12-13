<?php

declare(strict_types=1);

namespace CalmLens\Moderation\Job;

use CalmLens\Moderation\Forum;
use XF\Job\AbstractJob;

/** Applies an asset's current CalmLens decision, from a webhook, to its post. */
class ApplyDecision extends AbstractJob
{
    public function run($maxRunTime)
    {
        Forum::workflow()->applyDecision((string) ($this->data['asset_id'] ?? ''));
        return $this->complete();
    }

    public function getStatusMessage()
    {
        return 'Applying a CalmLens decision';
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
