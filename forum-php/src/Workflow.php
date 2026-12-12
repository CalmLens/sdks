<?php

declare(strict_types=1);

namespace CalmLens\Forum;

use CalmLens\CalmLensException;
use CalmLens\ServerClient;
use CalmLens\Version;

/**
 * How a forum add-on moderates posts with CalmLens, whatever the forum: it checks new and edited posts,
 * stores their parts, holds or releases them as decisions arrive by webhook, and records the forum
 * moderators' decisions. The add-on calls it from the forum's hooks and gives it a `Board` and a
 * `PartsStore`.
 *
 * A new post is checked before the forum saves it (`checkNew`), so it can go straight into the
 * moderation queue; once saved, `saved` stores its parts and gives its assets their external IDs.
 * An edit is checked as it is saved (`checkEdit`), and images attached after a post is saved with
 * `checkSaved`. When CalmLens can't be reached, posts are published, or held when the forum holds
 * undecided posts.
 */
final class Workflow
{
    /** @var \Closure(Settings): ServerClient */
    private readonly \Closure $connect;

    /**
     * @param string $platform the forum software, such as `xenforo`, in external and author IDs
     * @param string $version the add-on's version, sent with its requests
     * @param ?\Closure(Settings): ServerClient $connect makes the client; tests pass a mock's
     */
    public function __construct(
        private readonly Settings $settings,
        private readonly Board $board,
        private readonly PartsStore $store,
        private readonly string $platform,
        private readonly string $version = Version::VERSION,
        ?\Closure $connect = null,
    ) {
        $this->connect = $connect ?? fn (Settings $settings): ServerClient => new ServerClient(
            $settings->apiKey,
            $settings->projectId,
            $settings->apiUrl,
            appInfo: ['name' => "calmlens-{$this->platform}", 'version' => $this->version],
        );
    }

    public function isConfigured(): bool
    {
        return $this->settings->isConfigured();
    }

    /**
     * Checks a post the forum is about to save. Null when the add-on isn't configured; otherwise the
     * parts to pass to `saved` and whether to save the post into the moderation queue.
     *
     * @param list<Image> $images
     * @param list<string> $contextAssetIds from `contextOf`
     */
    public function checkNew(int $userId, string $text, array $images = [], array $contextAssetIds = []): ?Check
    {
        if (!$this->isConfigured()) {
            return null;
        }
        return $this->checked(new Parts(), fn (Moderator $moderator) => $moderator->check(new Parts(), null, $userId, $text,
            $this->images($images), $contextAssetIds));
    }

    /** Stores a new post's parts once the forum has saved it, and links its assets to it. */
    public function saved(int $postId, Check $check): void
    {
        $this->store->save($postId, $check->parts, $check->held);
        if (!$check->parts->isEmpty()) {
            $this->moderate(fn (Moderator $moderator) => $moderator->link($check->parts, $postId));
        }
    }

    /**
     * Checks an edited post as the forum saves it, keeping the parts that didn't change, and stores
     * its parts. Null when the add-on isn't configured. When the check holds the post, the add-on
     * saves it into the moderation queue; when a post CalmLens held is no longer held, the add-on
     * publishes it.
     *
     * @param list<Image> $images
     * @param list<string> $contextAssetIds
     */
    public function checkEdit(int $postId, int $userId, string $text, array $images = [], array $contextAssetIds = []): ?Check
    {
        if (!$this->isConfigured()) {
            return null;
        }
        $before = $this->store->parts($postId);
        $check = $this->checked($before, fn (Moderator $moderator) => $moderator->check($before, $postId, $userId, $text,
            $this->images($images), $contextAssetIds));
        $this->store->save($postId, $check->parts, $check->held);
        return $check;
    }

    /**
     * Checks a saved post again, such as once its attachments are saved, and holds or publishes it to
     * match.
     *
     * @param list<Image> $images
     * @param list<string> $contextAssetIds
     */
    public function checkSaved(int $postId, int $userId, string $text, array $images = [], array $contextAssetIds = []): void
    {
        $wasHeld = $this->store->isHeld($postId);
        $check = $this->checkEdit($postId, $userId, $text, $images, $contextAssetIds);
        if ($check !== null) {
            $this->apply($postId, $check->held, $wasHeld);
        }
    }

    /**
     * The text assets of earlier posts a reply is read with, oldest first: the thread's first post and
     * the post it replies to.
     *
     * @param list<int> $postIds
     * @return list<string>
     */
    public function contextOf(array $postIds): array
    {
        $ids = [];
        foreach (array_unique($postIds) as $postId) {
            array_push($ids, ...$this->store->parts($postId)->textAssetIds());
        }
        return $ids;
    }

    /**
     * Applies an asset's current decision, from a webhook, to its post: holds a published post that
     * is now held and publishes a post CalmLens held once nothing holds it.
     */
    public function applyDecision(string $assetId): void
    {
        if (!$this->isConfigured()) {
            return;
        }
        $current = $this->moderate(fn (Moderator $moderator) => $moderator->current($assetId), throw: true);
        if ($current === null) {
            return;
        }
        $postId = $current[0] ?? $this->store->postOf($assetId);
        if ($postId === null) {
            return;
        }
        $parts = $this->store->parts($postId);
        if ($parts->keyOf($assetId) === null) {
            return;
        }
        $wasHeld = $this->store->isHeld($postId);
        $parts = $parts->deciding([$assetId], $current[1]);
        $held = $parts->heldAssetIds($this->settings->holdUndecided) !== [];
        $this->store->save($postId, $parts, $held);
        $this->apply($postId, $held, $wasHeld);
    }

    /**
     * Records a forum moderator's decision on a post CalmLens held: approving marks its held parts
     * allowed, rejecting blocked, in CalmLens and in the stored parts. Does nothing for a post
     * CalmLens didn't hold.
     */
    public function reviewed(int $postId, bool $approved, string $note): void
    {
        if (!$this->isConfigured() || !$this->store->isHeld($postId)) {
            return;
        }
        $parts = $this->store->parts($postId);
        $held = $parts->heldAssetIds($this->settings->holdUndecided);
        $this->store->save($postId, $approved ? $parts->deciding($held, 'allowed') : $parts, false);
        $this->moderate(fn (Moderator $moderator) => $moderator->recordReview($held, $approved, $note), throw: true);
    }

    private function apply(int $postId, bool $held, bool $wasHeld): void
    {
        if ($held && !$wasHeld) {
            $this->board->hold($postId);
        } elseif (!$held && $wasHeld) {
            $this->board->release($postId);
        }
    }

    /** @param \Closure(Moderator): Parts $check */
    private function checked(Parts $before, \Closure $check): Check
    {
        $parts = $this->moderate($check);
        if ($parts === null) {
            // CalmLens couldn't be reached: the post stays as it was checked before, or is held when
            // undecided posts are.
            return new Check($before, $this->settings->holdUndecided || $before->heldAssetIds() !== []);
        }
        return new Check($parts, $parts->heldAssetIds($this->settings->holdUndecided) !== []);
    }

    /**
     * Runs CalmLens calls with a client for the settings. Failures return null, or are thrown with
     * `throw` so a retried job tries again.
     *
     * @template T
     * @param \Closure(Moderator): T $calls
     * @return ?T
     */
    private function moderate(\Closure $calls, bool $throw = false): mixed
    {
        try {
            $moderator = new Moderator(($this->connect)($this->settings), $this->platform, $this->settings->siteId);
            return $calls($moderator);
        } catch (CalmLensException $error) {
            if ($throw) {
                throw $error;
            }
            return null;
        }
    }

    /**
     * @param list<Image> $images
     * @return list<Image>
     */
    private function images(array $images): array
    {
        return $this->settings->checkImages ? $images : [];
    }
}
