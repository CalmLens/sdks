<?php

declare(strict_types=1);

namespace CalmLens\Forum;

use CalmLens\ErrorCodes;
use CalmLens\Exception\ApiException;
use CalmLens\Exception\ConflictException;
use CalmLens\Model\Asset;
use CalmLens\ServerClient;

/**
 * The CalmLens calls a forum add-on makes, through the PHP SDK. It knows nothing of the forum: the
 * add-on passes it post IDs, user IDs, text and image bytes, and stores the `Parts` it builds.
 *
 * A new post is checked before the forum saves it, so its assets are uploaded without a post and
 * `link` gives them their `ExternalId` once it exists. Edits are checked with the post's ID.
 */
final class Moderator
{
    /** The image types CalmLens moderates as images. Other attachments are left alone. */
    public const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif', 'image/heic', 'image/heif',
        'image/bmp', 'image/tiff'];
    /** Asset events whose status may change what a post shows. */
    public const STATUS_EVENTS = ['asset.allowed', 'asset.limited', 'asset.age-restricted', 'asset.blocked', 'asset.purged'];

    private readonly ?string $siteId;

    /**
     * @param string $platform the forum software, such as `xenforo`, in external and author IDs
     * @param ?string $siteId the project's site the forum is, so its lists include the posts
     */
    public function __construct(private readonly ServerClient $client, private readonly string $platform, ?string $siteId = null)
    {
        $this->siteId = $siteId === null || $siteId === '' ? null : $siteId;
    }

    /** The author ID CalmLens records for a forum user, so its author rules and strikes follow them. */
    public static function authorId(string $platform, int $userId): string
    {
        return sprintf('%s-user-%d', $platform, $userId);
    }

    public static function isImage(string $type): bool
    {
        return in_array(strtolower($type), self::IMAGE_TYPES, true);
    }

    /**
     * Checks a post's text and images, reusing the parts already checked, and returns its parts: only
     * the ones the post has now. A post the forum hasn't saved yet has no ID: its assets are
     * uploaded without an external ID, and `link` gives them theirs once it exists.
     *
     * @param Parts $parts what the post had before, empty for a new post
     * @param string $text the post's text, with the thread title for a thread's first post
     * @param list<Image> $images
     * @param list<string> $contextAssetIds the text assets of earlier posts in the conversation,
     *   oldest first, so CalmLens reads a reply in its thread
     */
    public function check(Parts $parts, ?int $postId, int $userId, string $text, array $images = [], array $contextAssetIds = []): Parts
    {
        $keys = [];
        if (trim($text) !== '') {
            $key = Parts::textKey($text);
            $keys[] = $key;
            if ($parts->get($key) === null) {
                $parts = $parts->with($key, $this->checkText($postId, $key, $userId, $text, $contextAssetIds));
            }
        }
        foreach ($images as $image) {
            if (!self::isImage($image->type)) {
                continue;
            }
            $key = Parts::uploadKey($image->digest);
            $keys[] = $key;
            if ($parts->get($key) === null) {
                $parts = $parts->with($key, $this->checkImage($postId, $key, $userId, $image));
            }
        }
        return $parts->only($keys);
    }

    /** Gives a new post's assets their external IDs once the forum has saved it. */
    public function link(Parts $parts, int $postId): void
    {
        foreach ($parts->all() as $key => $part) {
            try {
                $this->client->assets->update(['assetId' => $part->assetId, 'externalId' => ExternalId::for($this->platform, $postId, $key)]);
            } catch (ConflictException $error) {
                // Already linked, as when a retried job runs again.
                if ($error->errorCode !== ErrorCodes::ASSET_DUPLICATE_EXTERNAL_ID) {
                    throw $error;
                }
            }
        }
    }

    /**
     * The asset a status webhook is about, read again so its current decision counts whatever order
     * deliveries arrive in: the post ID (null for a post still waiting in the forum's queue before it
     * exists) and the asset's decision, or null for an asset this add-on didn't upload.
     *
     * @return ?array{?int, ?string}
     */
    public function current(string $assetId): ?array
    {
        $asset = $this->client->assets->retrieve(['assetId' => $assetId]);
        $postId = ExternalId::postId($this->platform, $asset->externalId);
        if ($asset->externalId !== null && $postId === null) {
            return null;
        }
        return [$postId, $asset->classification->moderation->decision];
    }

    /**
     * Reviews CalmLens can't record and that retrying won't change: the asset already has the
     * decision, is still being moderated (which only a block may settle) or its content was purged.
     */
    private const UNRECORDABLE_REVIEWS = [ErrorCodes::ASSET_DECISION_UNCHANGED, ErrorCodes::ASSET_PROCESSING,
        ErrorCodes::ASSET_DECISION_NOT_ALLOWED, ErrorCodes::ASSET_CONTENT_PURGED];

    /**
     * Records a forum moderator's decision on a post's held assets in CalmLens, so the project's
     * history, author strikes and later webhooks agree with the forum.
     *
     * @param list<string> $assetIds
     */
    public function recordReview(array $assetIds, bool $approved, string $note): void
    {
        $decision = $approved ? 'allowed' : 'blocked';
        foreach ($assetIds as $assetId) {
            try {
                $this->client->assets->decide(
                    ['assetId' => $assetId, 'decision' => $decision, 'note' => $note],
                    ['idempotencyKey' => sprintf('%s-review-%s-%s', $this->platform, $assetId, $decision)],
                );
            } catch (ApiException $error) {
                if (!in_array($error->errorCode, self::UNRECORDABLE_REVIEWS, true)) {
                    throw $error;
                }
            }
        }
    }

    /** @param list<string> $contextAssetIds */
    private function checkText(?int $postId, string $key, int $userId, string $text, array $contextAssetIds): Part
    {
        $params = $this->uploadParams($postId, $key, $userId);
        if ($contextAssetIds !== []) {
            $params['context'] = ['items' => array_map(static fn (string $id) => ['assetId' => $id], $contextAssetIds)];
        }
        return self::part($this->once($params['externalId'] ?? null, fn () => $this->client->text->classify(['text' => $text, ...$params])));
    }

    private function checkImage(?int $postId, string $key, int $userId, Image $image): Part
    {
        $params = $this->uploadParams($postId, $key, $userId);
        return self::part($this->once($params['externalId'] ?? null, fn () => $this->client->assets->classify(
            ['name' => $image->name, 'content' => ['data' => ($image->read)(), 'type' => $image->type], ...$params],
        )));
    }

    /** @return array{authorId: string, externalId?: string, siteId?: string} */
    private function uploadParams(?int $postId, string $key, int $userId): array
    {
        $params = ['authorId' => self::authorId($this->platform, $userId)];
        if ($postId !== null) {
            $params['externalId'] = ExternalId::for($this->platform, $postId, $key);
        }
        if ($this->siteId !== null) {
            $params['siteId'] = $this->siteId;
        }
        return $params;
    }

    /**
     * Runs an upload once per external ID: when CalmLens already has the asset, it is read instead.
     *
     * @param callable(): Asset $upload
     */
    private function once(?string $externalId, callable $upload): Asset
    {
        try {
            return $upload();
        } catch (ConflictException $error) {
            if ($externalId === null || $error->errorCode !== ErrorCodes::ASSET_DUPLICATE_EXTERNAL_ID) {
                throw $error;
            }
            return $this->client->assets->retrieveByExternalId(['externalId' => $externalId]);
        }
    }

    private static function part(Asset $asset): Part
    {
        return new Part($asset->id, $asset->classification->moderation->decision);
    }
}
