<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

/** Integrates CalmLens comment author data with WordPress's Privacy Export and Erase Personal Data tools. */
final class Privacy
{
    public const HOOK_ID = 'calmlens-comments';

    /**
     * @param array<string, array{exporter_friendly_name: string, callback: callable}> $exporters
     * @return array<string, array{exporter_friendly_name: string, callback: callable}>
     */
    public static function registerExporters(array $exporters): array
    {
        $exporters[self::HOOK_ID] = [
            'exporter_friendly_name' => __('CalmLens Comments', 'calmlens-comments'),
            'callback' => [self::class, 'exportPersonalData'],
        ];
        return $exporters;
    }

    /**
     * @param array<string, array{eraser_friendly_name: string, callback: callable}> $erasers
     * @return array<string, array{eraser_friendly_name: string, callback: callable}>
     */
    public static function registerErasers(array $erasers): array
    {
        $erasers[self::HOOK_ID] = [
            'eraser_friendly_name' => __('CalmLens Comments', 'calmlens-comments'),
            'callback' => [self::class, 'erasePersonalData'],
        ];
        return $erasers;
    }

    /**
     * @return array{data: list<array<string, mixed>>, done: bool}|\WP_Error
     */
    public static function exportPersonalData(string $emailAddress, int $page = 1, ?Api $api = null, ?string $projectId = null): array|\WP_Error
    {
        $projectId ??= Settings::projectId();
        $email = trim($emailAddress);
        if ($projectId === '' || ($api === null && Settings::apiKey() === '') || $email === '' || $page > 1) {
            return ['data' => [], 'done' => true];
        }
        $api ??= Settings::api();
        [$authorIds, $lookupError] = self::resolveAuthorIds($api, $projectId, $email);
        if ($lookupError !== null) {
            return new \WP_Error('calmlens_author_lookup_failed', $lookupError);
        }
        $data = [];
        foreach ($authorIds as $authorId) {
            try {
                $export = $api->exportAuthor($projectId, $authorId);
            } catch (ApiException $error) {
                if (self::isMissingAuthor($error)) {
                    continue;
                }
                return new \WP_Error('calmlens_author_export_failed', $error->getMessage());
            }
            array_push($data, ...self::formatExport($authorId, $export));
        }
        return ['data' => $data, 'done' => true];
    }

    /**
     * @return array{items_removed: bool, items_retained: bool, messages: list<string>, done: bool}
     */
    public static function erasePersonalData(string $emailAddress, int $page = 1, ?Api $api = null, ?string $projectId = null): array
    {
        $projectId ??= Settings::projectId();
        $email = trim($emailAddress);
        if ($projectId === '' || ($api === null && Settings::apiKey() === '') || $email === '' || $page > 1) {
            return ['items_removed' => false, 'items_retained' => false, 'messages' => [], 'done' => true];
        }
        $api ??= Settings::api();
        [$authorIds, $lookupError] = self::resolveAuthorIds($api, $projectId, $email);
        $removed = false;
        $retained = $lookupError !== null;
        $messages = $lookupError !== null ? [$lookupError] : [];
        foreach ($authorIds as $authorId) {
            try {
                $api->deleteAuthor($projectId, $authorId);
                $removed = true;
            } catch (ApiException $error) {
                if (self::isMissingAuthor($error)) {
                    continue;
                }
                $retained = true;
                $messages[] = sprintf(
                    /* translators: %s: the error message from CalmLens */
                    __('CalmLens comment data could not be erased: %s', 'calmlens-comments'),
                    $error->getMessage(),
                );
            }
        }
        return [
            'items_removed' => $removed,
            'items_retained' => $retained,
            'messages' => $messages,
            'done' => true,
        ];
    }

    /**
     * Collects every CalmLens author ID for an email address: a matching WordPress user's
     * `wp-user-<id>` ID and any authors listed for that email in CalmLens.
     *
     * @return array{0: list<string>, 1: ?string}
     */
    private static function resolveAuthorIds(Api $api, string $projectId, string $email): array
    {
        $ids = [];
        $user = get_user_by('email', $email);
        if ($user instanceof \WP_User && $user->ID > 0) {
            $ids[] = Plugin::userAuthorId($user->ID);
        }
        $lookupError = null;
        try {
            $cursor = null;
            do {
                $response = $api->listAuthorsByEmail($projectId, $email, $cursor);
                foreach (is_array($response['items'] ?? null) ? $response['items'] : [] as $author) {
                    if (is_array($author) && is_string($author['authorId'] ?? null) && $author['authorId'] !== '') {
                        $ids[] = $author['authorId'];
                    }
                }
                $hasMore = !empty($response['hasMore']);
                $nextCursor = is_string($response['nextCursor'] ?? null) && $response['nextCursor'] !== '' ? $response['nextCursor'] : null;
                $cursor = $hasMore ? $nextCursor : null;
            } while ($cursor !== null);
        } catch (ApiException $error) {
            $lookupError = sprintf(
                /* translators: %s: the error message from CalmLens */
                __('CalmLens comment authors could not be looked up: %s', 'calmlens-comments'),
                $error->getMessage(),
            );
        }
        return [array_values(array_unique($ids)), $lookupError];
    }

    private static function isMissingAuthor(ApiException $error): bool
    {
        return $error->status === 404 || $error->errorCode === 'author/not-found';
    }

    /** @return list<array<string, mixed>> */
    private static function formatExport(string $authorId, array $export): array
    {
        $items = [];
        $author = is_array($export['author'] ?? null) ? $export['author'] : null;
        if ($author !== null) {
            $fields = [
                ['name' => __('Author ID', 'calmlens-comments'), 'value' => (string) ($author['authorId'] ?? $authorId)],
            ];
            $profile = is_array($author['profile'] ?? null) ? $author['profile'] : null;
            if ($profile !== null) {
                if (is_string($profile['name'] ?? null) && $profile['name'] !== '') {
                    $fields[] = ['name' => __('Name', 'calmlens-comments'), 'value' => $profile['name']];
                }
                if (is_string($profile['email'] ?? null) && $profile['email'] !== '') {
                    $fields[] = ['name' => __('Email', 'calmlens-comments'), 'value' => $profile['email']];
                }
                if (is_string($profile['avatarUrl'] ?? null) && $profile['avatarUrl'] !== '') {
                    $fields[] = ['name' => __('Avatar URL', 'calmlens-comments'), 'value' => $profile['avatarUrl']];
                }
                if (array_key_exists('replyEmails', $profile)) {
                    $fields[] = [
                        'name' => __('Reply notifications', 'calmlens-comments'),
                        'value' => $profile['replyEmails'] ? __('Enabled', 'calmlens-comments') : __('Disabled', 'calmlens-comments'),
                    ];
                }
            }
            if (($firstSeen = self::formatTimestamp($author['firstSeenAt'] ?? null)) !== '') {
                $fields[] = ['name' => __('First seen', 'calmlens-comments'), 'value' => $firstSeen];
            }
            if (($lastSeen = self::formatTimestamp($author['lastSeenAt'] ?? null)) !== '') {
                $fields[] = ['name' => __('Last seen', 'calmlens-comments'), 'value' => $lastSeen];
            }
            $items[] = [
                'group_id' => 'calmlens-comments-author',
                'group_label' => __('CalmLens Commenter Profile', 'calmlens-comments'),
                'item_id' => 'calmlens-author-' . $authorId,
                'data' => $fields,
            ];
        }

        foreach (is_array($export['posts'] ?? null) ? $export['posts'] : [] as $post) {
            if (!is_array($post) || !is_string($post['id'] ?? null)) {
                continue;
            }
            $fields = [
                ['name' => __('Comment ID', 'calmlens-comments'), 'value' => $post['id']],
                ['name' => __('Comment', 'calmlens-comments'), 'value' => (string) ($post['body'] ?? '')],
                ['name' => __('Status', 'calmlens-comments'), 'value' => (string) ($post['status'] ?? '')],
            ];
            if (($created = self::formatTimestamp($post['createdAt'] ?? null)) !== '') {
                $fields[] = ['name' => __('Date', 'calmlens-comments'), 'value' => $created];
            }
            $thread = is_string($post['threadUrl'] ?? null) && $post['threadUrl'] !== ''
                ? $post['threadUrl']
                : (string) ($post['threadKey'] ?? '');
            if ($thread !== '') {
                $fields[] = ['name' => __('Thread', 'calmlens-comments'), 'value' => $thread];
            }
            $items[] = [
                'group_id' => 'calmlens-comments',
                'group_label' => __('CalmLens Comments', 'calmlens-comments'),
                'item_id' => 'calmlens-comment-' . $post['id'],
                'data' => $fields,
            ];
        }

        foreach (is_array($export['likes'] ?? null) ? $export['likes'] : [] as $like) {
            if (!is_array($like) || !is_string($like['postId'] ?? null)) {
                continue;
            }
            $fields = [
                ['name' => __('Comment ID', 'calmlens-comments'), 'value' => $like['postId']],
            ];
            if (($created = self::formatTimestamp($like['createdAt'] ?? null)) !== '') {
                $fields[] = ['name' => __('Date', 'calmlens-comments'), 'value' => $created];
            }
            $items[] = [
                'group_id' => 'calmlens-comments-likes',
                'group_label' => __('CalmLens Comment Likes', 'calmlens-comments'),
                'item_id' => 'calmlens-like-' . $like['postId'],
                'data' => $fields,
            ];
        }

        return $items;
    }

    private static function formatTimestamp(mixed $ms): string
    {
        if (!is_int($ms) && !is_float($ms)) {
            return '';
        }
        return gmdate('Y-m-d H:i:s', (int) floor(((float) $ms) / 1000)) . ' UTC';
    }
}
