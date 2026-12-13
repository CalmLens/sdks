<?php

declare(strict_types=1);

namespace CalmLens\Moderation\XF\Service\Thread;

use CalmLens\Forum\Check;
use CalmLens\Moderation\Forum;

/** Checks a reply before it is saved, with the thread's first post as context, and saves it into the approval queue when CalmLens holds it. */
class Replier extends XFCP_Replier
{
    protected ?Check $calmlensCheck = null;

    protected function _validate()
    {
        $errors = parent::_validate();
        if (!$errors && Forum::checks(\XF::visitor())) {
            $workflow = Forum::workflow();
            $this->calmlensCheck = $workflow->checkNew((int) $this->post->user_id, Forum::text((string) $this->post->message),
                contextAssetIds: Forum::context($workflow, (int) $this->thread->first_post_id));
            if ($this->calmlensCheck?->held) {
                $this->post->message_state = 'moderated';
            }
        }
        return $errors;
    }

    protected function _save()
    {
        $post = parent::_save();
        if ($this->calmlensCheck !== null) {
            Forum::workflow()->saved((int) $this->post->post_id, $this->calmlensCheck);
            Forum::checkLater((int) $this->post->post_id);
        }
        return $post;
    }
}
