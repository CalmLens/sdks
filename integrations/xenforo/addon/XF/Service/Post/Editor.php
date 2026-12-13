<?php

declare(strict_types=1);

namespace CalmLens\Moderation\XF\Service\Post;

use CalmLens\Moderation\Forum;

/**
 * Checks an edited post as it is saved: an edit CalmLens holds goes into the approval queue, and an
 * edit that fixes a post CalmLens held publishes it. Attachments are checked once saved.
 */
class Editor extends XFCP_Editor
{
    protected bool $calmlensChecked = false;

    protected function _validate()
    {
        $errors = parent::_validate();
        $post = $this->post;
        if ($errors || !$post->isChanged('message') || !Forum::checks($post->User)) {
            return $errors;
        }
        $workflow = Forum::workflow();
        $postId = (int) $post->post_id;
        $wasHeld = (new Forum())->isHeld($postId);
        $title = $post->isFirstPost() ? (string) $post->Thread?->title : null;
        $check = $workflow->checkEdit($postId, (int) $post->user_id, Forum::text((string) $post->message, $title),
            contextAssetIds: Forum::context($workflow, (int) $post->Thread?->first_post_id, $postId));
        if ($check === null) {
            return $errors;
        }
        $this->calmlensChecked = true;
        if ($check->held && !$wasHeld) {
            if ($post->isFirstPost() && $post->Thread !== null) {
                $post->Thread->discussion_state = 'moderated';
                $post->addCascadedSave($post->Thread);
            } else {
                $post->message_state = 'moderated';
            }
        } elseif (!$check->held && $wasHeld) {
            if ($post->isFirstPost() && $post->Thread !== null) {
                $post->Thread->discussion_state = 'visible';
                $post->addCascadedSave($post->Thread);
            } else {
                $post->message_state = 'visible';
            }
        }
        return $errors;
    }

    protected function _save()
    {
        $post = parent::_save();
        if ($this->calmlensChecked) {
            Forum::checkLater((int) $this->post->post_id);
        }
        return $post;
    }
}
