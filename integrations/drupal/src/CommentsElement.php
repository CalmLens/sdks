<?php

namespace Drupal\calmlens;

use CalmLens\AuthorTokens;

/**
 * The `<calmlens-comments>` element for an entity's thread, with a token that signs the Drupal
 * user in to it, as the WordPress plugin builds it.
 */
final class CommentsElement
{
    public const SCRIPT_URL = 'https://cdn.calmlens.com/v1/embed/comments.js';
    public const STYLE_URL = 'https://cdn.calmlens.com/v1/embed/comments.css';
    /** How long an author token lasts; pages that carry one are cached for less. */
    public const TOKEN_SECONDS = 600;

    /** The author ID of a Drupal user, which their comments in CalmLens keep. */
    public static function authorId(int|string $uid): string
    {
        return 'drupal-user-' . $uid;
    }

    /** The thread ID of an entity's comments, such as `node-12`. */
    public static function threadId(string $entityTypeId, int|string $id): string
    {
        return $entityTypeId . '-' . $id;
    }

    /**
     * The element's attributes. `user` is the signed-in user (id, display name, email), or null
     * for a visitor, who reads and comments as a guest.
     *
     * @param ?array{id: int|string, name: string, email?: ?string} $user
     * @return array<string, string>
     */
    public static function attributes(
        string $projectId,
        string $threadId,
        string $url,
        string $title,
        ?array $user,
        ?AuthorTokens $tokens,
        string $baseUrl = CalmLens::DEFAULT_BASE_URL,
    ): array {
        $attributes = ['project' => $projectId, 'thread' => $threadId, 'url' => $url, 'page-title' => $title];
        if ($baseUrl !== CalmLens::DEFAULT_BASE_URL) {
            $attributes['base-url'] = $baseUrl;
        }
        if ($user !== null && $tokens !== null) {
            $author = ['id' => self::authorId($user['id']), 'name' => mb_substr(trim($user['name']), 0, 80)];
            if (($user['email'] ?? '') !== '') {
                $author['email'] = $user['email'];
            }
            $attributes['token'] = $tokens->sign([
                'user' => $author,
                'expiresInSeconds' => self::TOKEN_SECONDS,
            ])->token;
        }
        return $attributes;
    }
}
