<?php

declare(strict_types=1);

namespace CalmLens\Moderation\XF\Service\Thread;

use CalmLens\Forum\Check;
use CalmLens\Moderation\Forum;

/** Checks a new thread's title and first post before it is saved, and saves it into the approval queue when CalmLens holds it. */
class Creator extends XFCP_Creator
{
    protected ?Check $calmlensCheck = null;

    protected function _validate()
    {
        $errors = parent::_validate();
        if (!$errors && Forum::checks(\XF::visitor())) {
            $this->calmlensCheck = Forum::workflow()->checkNew((int) $this->post->user_id,
                Forum::text((string) $this->post->message, (string) $this->thread->title));
            if ($this->calmlensCheck?->held) {
                $this->thread->discussion_state = 'moderated';
            }
        }
        return $errors;
    }

    protected function _save()
    {
        $thread = parent::_save();
        if ($this->calmlensCheck !== null) {
            Forum::workflow()->saved((int) $this->post->post_id, $this->calmlensCheck);
            Forum::checkLater((int) $this->post->post_id);
        }
        return $thread;
    }
}
