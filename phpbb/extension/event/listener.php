<?php

namespace calmlens\moderation\event;

use calmlens\moderation\forum;
use CalmLens\Forum\Check;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

/**
 * Checks posts as phpBB submits them, saves held ones into the moderation queue, and records the
 * decisions moderators make on posts CalmLens held.
 */
class listener implements EventSubscriberInterface
{
    /** The check of the post being submitted, between the two submit events. */
    private ?Check $check = null;
    private ?string $text = null;
    /** @var list<string> */
    private array $context = [];

    public function __construct(
        private readonly forum $forum,
        private readonly \phpbb\auth\auth $auth,
        private readonly \phpbb\user $user,
    ) {}

    public static function getSubscribedEvents()
    {
        return [
            'core.posting_modify_submit_post_before' => 'check_submission',
            'core.submit_post_end' => 'post_saved',
            'core.approve_posts_after' => 'posts_approved',
            'core.approve_topics_after' => 'topics_approved',
            'core.disapprove_posts_after' => 'posts_disapproved',
        ];
    }

    /** Checks a new or edited post before it is saved; a held one is saved into the moderation queue. */
    public function check_submission(\phpbb\event\data $event): void
    {
        $this->check = null;
        $mode = (string) $event['mode'];
        if (!in_array($mode, ['post', 'reply', 'quote', 'edit'], true) || !$this->checks_author()) {
            return;
        }
        $data = $event['data'];
        $post_data = $event['post_data'];
        $first_post_id = (int) ($post_data['topic_first_post_id'] ?? 0);
        $post_id = (int) $event['post_id'];
        $starter = $mode === 'post' || ($mode === 'edit' && $post_id === $first_post_id);
        $this->text = forum::text((string) $data['message'], (string) $data['bbcode_uid'],
            $starter ? (string) ($data['topic_title'] ?? $event['post_data']['post_subject'] ?? '') : null);
        $workflow = $this->forum->workflow();
        $this->context = $starter || $first_post_id === 0 ? [] : $workflow->contextOf([$first_post_id]);
        if ($mode === 'edit') {
            $was_held = $this->forum->isHeld($post_id);
            $check = $workflow->checkEdit($post_id, (int) ($post_data['poster_id'] ?? $this->user->data['user_id']), $this->text,
                contextAssetIds: $this->context);
            if ($check !== null && $check->held !== $was_held) {
                $data['force_approved_state'] = $check->held ? ITEM_REAPPROVE : ITEM_APPROVED;
            }
        } else {
            $this->check = $workflow->checkNew((int) $this->user->data['user_id'], $this->text, contextAssetIds: $this->context);
            if ($this->check?->held) {
                $data['force_approved_state'] = ITEM_UNAPPROVED;
            }
        }
        $event['data'] = $data;
    }

    /** Stores a new post's parts once saved, then checks its image attachments. */
    public function post_saved(\phpbb\event\data $event): void
    {
        $data = $event['data'];
        $post_id = (int) ($data['post_id'] ?? 0);
        if ($post_id === 0 || $this->text === null) {
            return;
        }
        $workflow = $this->forum->workflow();
        if ($this->check !== null) {
            $workflow->saved($post_id, $this->check);
        }
        $images = $this->forum->images($post_id);
        if ($images !== [] || !$this->forum->parts($post_id)->isEmpty()) {
            $workflow->checkSaved($post_id, (int) ($data['poster_id'] ?? $this->user->data['user_id']), $this->text, $images, $this->context);
        }
        $this->check = null;
        $this->text = null;
    }

    public function posts_approved(\phpbb\event\data $event): void
    {
        foreach (array_keys((array) $event['post_info']) as $post_id) {
            $this->reviewed((int) $post_id, true);
        }
    }

    public function topics_approved(\phpbb\event\data $event): void
    {
        foreach ((array) $event['topic_info'] as $topic) {
            $this->reviewed((int) ($topic['topic_first_post_id'] ?? 0), true);
        }
    }

    public function posts_disapproved(\phpbb\event\data $event): void
    {
        foreach (array_keys((array) $event['post_info']) as $post_id) {
            $this->reviewed((int) $post_id, false);
        }
    }

    private function reviewed(int $post_id, bool $approved): void
    {
        if ($post_id === 0) {
            return;
        }
        try {
            $this->forum->workflow()->reviewed($post_id, $approved,
                sprintf('%s by a moderator in phpBB (post %d)', $approved ? 'Approved' : 'Disapproved', $post_id));
        } catch (\CalmLens\CalmLensException) {
            // The moderator's decision stands in phpBB; CalmLens keeps its own until a reviewer changes it.
        }
    }

    /** Moderators' posts are checked only when the setting says so. */
    private function checks_author(): bool
    {
        return $this->forum->checks_moderators() || !$this->auth->acl_getf_global('m_');
    }
}
