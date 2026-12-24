<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

/** Reads the site's WordPress comments for the import. */
final class WordPressComments
{
    /**
     * Every comment, and product review when CalmLens shows them (not pingbacks, trackbacks or notes), with its status (`comment_approved`), so
     * spam and replies to it are left out.
     *
     * @return list<array{id: int, parent: int, status: string}>
     */
    public static function all(): array
    {
        global $wpdb;
        // An import reads every comment's place in its thread once; get_comments() would load each whole comment.
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
        $rows = $wpdb->get_results(
            $wpdb->prepare(
                "SELECT comment_ID, comment_parent, comment_approved FROM {$wpdb->comments} WHERE comment_type IN ('', 'comment', %s)",
                Reviews::isEnabled() ? 'review' : 'comment',
            ),
            ARRAY_N,
        );
        return array_map(static fn (array $row) => [
            'id' => (int) $row[0],
            'parent' => (int) $row[1],
            'status' => (string) $row[2],
        ], $rows ?: []);
    }

    /**
     * @param list<int> $ids
     * @return list<array<string, mixed>>
     */
    public static function importLines(array $ids): array
    {
        $comments = get_comments([
            'comment__in' => $ids,
            // Every status the import sends (ImportLine::status): approved, held and trashed.
            'status' => ['approve', 'hold', 'trash', 'post-trashed'],
            'number' => 0,
            'no_found_rows' => true,
            'update_comment_meta_cache' => Reviews::isEnabled(),
        ]);
        $byId = [];
        foreach ($comments as $comment) {
            $byId[(int) $comment->comment_ID] = $comment;
        }
        _prime_post_caches(array_unique(array_map(static fn ($comment) => (int) $comment->comment_post_ID, $comments)), false, false);
        $lines = [];
        foreach ($ids as $id) {
            $comment = $byId[$id] ?? null;
            $post = $comment ? get_post((int) $comment->comment_post_ID) : null;
            if (!$comment || !$post || !self::isImportable($post)) {
                continue;
            }
            $name = trim((string) $comment->comment_author);
            $line = ImportLine::build([
                'id' => $id,
                'parent' => (int) $comment->comment_parent,
                'postId' => (int) $post->ID,
                'userId' => (int) $comment->user_id,
                'authorName' => $name !== '' ? $name : __('Anonymous', 'calmlens-comments'),
                'authorEmail' => (string) $comment->comment_author_email,
                'content' => (string) $comment->comment_content,
                'createdAt' => self::createdAt($comment),
                'status' => (string) $comment->comment_approved,
            ], [
                'url' => (string) get_permalink($post),
                'title' => (string) $post->post_title,
                'status' => comments_open($post) ? 'open' : 'closed',
            ]);
            if (Reviews::isProduct($post)) {
                $line['thread']['namespace'] = Reviews::THREAD_NAMESPACE;
                $line += Reviews::importFields($id, (int) $comment->comment_parent);
            }
            $lines[] = $line;
        }
        return $lines;
    }

    /**
     * Whether a post's comments are imported: only a public post without a password, since the
     * import sends its title and link and its comments become a thread anyone can read. A
     * WooCommerce product's reviews only when the shop shows CalmLens Reviews.
     */
    public static function isImportable(\WP_Post $post): bool
    {
        return (!Reviews::isProduct($post) || Reviews::isEnabled()) && $post->post_password === '' && is_post_publicly_viewable($post);
    }

    /** When the comment was posted, in milliseconds since the Unix epoch. */
    private static function createdAt(\WP_Comment $comment): int
    {
        $gmt = $comment->comment_date_gmt !== '0000-00-00 00:00:00'
            ? $comment->comment_date_gmt
            : get_gmt_from_date($comment->comment_date);
        $time = strtotime($gmt . ' UTC');
        return ($time === false ? 0 : $time) * 1000;
    }
}
