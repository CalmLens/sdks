<?php

declare(strict_types=1);

namespace CalmLens\Forum;

/**
 * The `externalId` a post's asset gets once the post exists: the forum software, the post and the
 * part's key (`Parts::textKey`, `Parts::uploadKey`), so the same text or image in the same post is
 * checked once and a webhook about an asset leads back to its post. Such as
 * `xenforo-post-42-text-0123456789abcdef`.
 */
final class ExternalId
{
    public static function for(string $platform, int $postId, string $key): string
    {
        return sprintf('%s-post-%d-%s', $platform, $postId, str_replace(':', '-', $key));
    }

    /** The post an external ID names, or null for one another add-on or forum made. */
    public static function postId(string $platform, ?string $externalId): ?int
    {
        $pattern = '/^' . preg_quote($platform, '/') . '-post-(\d+)-(?:text|upload)-[0-9a-f]{16}$/D';
        return $externalId !== null && preg_match($pattern, $externalId, $match) === 1 ? (int) $match[1] : null;
    }
}
