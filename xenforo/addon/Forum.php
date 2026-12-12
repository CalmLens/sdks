<?php

declare(strict_types=1);

namespace CalmLens\Moderation;

use CalmLens\Forum\Board;
use CalmLens\Forum\Image;
use CalmLens\Forum\Moderator;
use CalmLens\Forum\Parts;
use CalmLens\Forum\PartsStore;
use CalmLens\Forum\Settings;
use CalmLens\Forum\Workflow;
use XF\Entity\Post;
use XF\Entity\User;

/**
 * The add-on's link between XenForo and the shared CalmLens workflow: the settings from the admin
 * options, the parts table and holding or publishing posts through XenForo's approval queue.
 */
class Forum implements Board, PartsStore
{
    public const TABLE = 'xf_calmlens_post';
    public const PLATFORM = 'xenforo';
    public const VERSION = '0.48.1';

    /** Set while the add-on itself approves a post, so approving it isn't recorded as a moderator's review. */
    public static bool $releasing = false;

    public static function workflow(): Workflow
    {
        $forum = new self();
        return new Workflow(self::settings(), $forum, $forum, self::PLATFORM, self::VERSION);
    }

    public static function settings(): Settings
    {
        $options = \XF::options();
        return new Settings(
            (string) $options->calmlensApiKey,
            (string) $options->calmlensProjectId,
            (string) $options->calmlensSiteId,
            (string) $options->calmlensWebhookSecret,
            (bool) $options->calmlensCheckImages,
            (bool) $options->calmlensHoldUndecided,
        );
    }

    /** Whether posts by this member are checked: staff only when the option says so. */
    public static function checks(?User $user): bool
    {
        return $user === null || !$user->is_staff || (bool) \XF::options()->calmlensCheckStaff;
    }

    /** The text CalmLens reads for a post: with the thread title for a thread's first post. */
    public static function text(string $message, ?string $title = null): string
    {
        return $title === null || $title === '' ? $message : "$title\n\n$message";
    }

    /** @return list<string> the text assets of the thread's first post, for a reply's context */
    public static function context(Workflow $workflow, ?int $firstPostId, ?int $postId = null): array
    {
        return $firstPostId === null || $firstPostId === 0 || $firstPostId === $postId ? [] : $workflow->contextOf([$firstPostId]);
    }

    /** Checks a saved post's attachments in the background. */
    public static function checkLater(int $postId): void
    {
        \XF::app()->jobManager()->enqueueUnique("calmlens-check-$postId", 'CalmLens\Moderation:CheckPost', ['post_id' => $postId], false);
    }

    /** Records a moderator's decision on a post CalmLens held, in the background. */
    public static function recordReview(int $postId, bool $approved): void
    {
        if (self::$releasing) {
            return;
        }
        \XF::app()->jobManager()->enqueue('CalmLens\Moderation:RecordReview', ['post_id' => $postId, 'approved' => $approved], false);
    }

    /** @return list<Image> the post's image attachments */
    public static function images(Post $post): array
    {
        $images = [];
        foreach ($post->Attachments as $attachment) {
            $data = $attachment->Data;
            $type = $data === null ? null : self::imageType((string) $data->filename);
            if ($data === null || $type === null) {
                continue;
            }
            $images[] = new Image((string) $data->file_hash, (string) $data->filename, $type,
                static fn () => \XF::fs()->read($data->getAbstractedDataPath()));
        }
        return $images;
    }

    /** The image type of a file name, or null for other files. */
    public static function imageType(string $filename): ?string
    {
        $type = match (strtolower(pathinfo($filename, PATHINFO_EXTENSION))) {
            'jpg', 'jpeg', 'jpe' => 'image/jpeg',
            'png' => 'image/png',
            'gif' => 'image/gif',
            'webp' => 'image/webp',
            'avif' => 'image/avif',
            'heic' => 'image/heic',
            'heif' => 'image/heif',
            'bmp' => 'image/bmp',
            'tif', 'tiff' => 'image/tiff',
            default => null,
        };
        return $type !== null && Moderator::isImage($type) ? $type : null;
    }

    public function hold(int $postId): void
    {
        $post = \XF::em()->find('XF:Post', $postId);
        if (!$post instanceof Post) {
            return;
        }
        if ($post->isFirstPost() && $post->Thread !== null) {
            $post->Thread->discussion_state = 'moderated';
            $post->Thread->save();
        } else {
            $post->message_state = 'moderated';
            $post->save();
        }
    }

    public function release(int $postId): void
    {
        $post = \XF::em()->find('XF:Post', $postId);
        if (!$post instanceof Post) {
            return;
        }
        self::$releasing = true;
        try {
            if ($post->isFirstPost() && $post->Thread !== null && $post->Thread->discussion_state === 'moderated') {
                \XF::service('XF:Thread\Approver', $post->Thread)->approve();
            } elseif ($post->message_state === 'moderated') {
                \XF::service('XF:Post\Approver', $post)->approve();
            }
        } finally {
            self::$releasing = false;
        }
    }

    public function parts(int $postId): Parts
    {
        return Parts::fromJson(\XF::db()->fetchOne('SELECT parts FROM ' . self::TABLE . ' WHERE post_id = ?', $postId) ?: null);
    }

    public function save(int $postId, Parts $parts, bool $held): void
    {
        \XF::db()->insert(self::TABLE, ['post_id' => $postId, 'parts' => $parts->toJson(), 'held' => $held ? 1 : 0], false,
            'parts = VALUES(parts), held = VALUES(held)');
    }

    public function isHeld(int $postId): bool
    {
        return (bool) \XF::db()->fetchOne('SELECT held FROM ' . self::TABLE . ' WHERE post_id = ?', $postId);
    }

    public function postOf(string $assetId): ?int
    {
        $postId = \XF::db()->fetchOne('SELECT post_id FROM ' . self::TABLE . ' WHERE parts LIKE ? LIMIT 1',
            '%' . \XF::db()->escapeLike(json_encode($assetId, JSON_THROW_ON_ERROR)) . '%');
        return $postId === false || $postId === null ? null : (int) $postId;
    }
}
