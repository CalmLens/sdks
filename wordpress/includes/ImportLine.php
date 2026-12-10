<?php

namespace CalmLens\WordPress;

/** Turns a WordPress comment into a CalmLens import line (`COMMENT_IMPORT_LINE_SCHEMA`). */
final class ImportLine
{
    public const BODY_MAX_LENGTH = 5000;
    public const NAME_MAX_LENGTH = 64;
    public const TITLE_MAX_LENGTH = 300;

    /**
     * @param array{id: int, parent: int, postId: int, userId: int, authorName: string, authorEmail: string, avatarUrl: ?string, content: string, createdAt: int} $comment
     *        `content` is the comment's HTML as WordPress stores it; `createdAt` is in milliseconds.
     * @param array{url: ?string, title: string} $post
     */
    public static function build(array $comment, array $post): array
    {
        $email = strtolower(trim($comment['authorEmail']));
        $author = [
            'id' => self::authorId($comment['userId'], $email, $comment['id']),
            'name' => self::truncate(trim($comment['authorName']), self::NAME_MAX_LENGTH),
        ];
        if ($email !== '' && filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $author['email'] = $email;
        }
        if (self::isHttpUrl($comment['avatarUrl'])) {
            $author['avatarUrl'] = $comment['avatarUrl'];
        }
        $thread = ['key' => (string) $comment['postId']];
        if (self::isHttpUrl($post['url'])) {
            $thread['url'] = $post['url'];
        }
        $title = self::truncate(trim(html_entity_decode(strip_tags($post['title']), ENT_QUOTES | ENT_HTML5, 'UTF-8')), self::TITLE_MAX_LENGTH);
        if ($title !== '') {
            $thread['title'] = $title;
        }
        return [
            'id' => (string) $comment['id'],
            'parentId' => $comment['parent'] > 0 ? (string) $comment['parent'] : null,
            'thread' => $thread,
            'author' => $author,
            'body' => self::truncate(self::text($comment['content']), self::BODY_MAX_LENGTH),
            'createdAt' => $comment['createdAt'],
        ];
    }

    /**
     * The commenter's ID: a registered user's is the one the plugin's sign-in tokens use, so their
     * imported comments are theirs when they sign in; a guest's follows their email address.
     */
    public static function authorId(int $userId, string $email, int $commentId): string
    {
        if ($userId > 0) {
            return Plugin::userCommenterId($userId);
        }
        return $email !== '' ? 'wp-guest-' . hash('sha256', strtolower($email)) : 'wp-comment-' . $commentId;
    }

    /** A comment's HTML as plain text: links keep their address, paragraphs and breaks become lines. */
    public static function text(string $html): string
    {
        $html = preg_replace_callback(
            '/<a\s[^>]*href=(["\'])(https?:\/\/[^"\']+)\1[^>]*>(.*?)<\/a>/is',
            static function (array $match): string {
                $label = trim(strip_tags($match[3]));
                return $label === '' || $label === $match[2] ? $match[2] : $label . ' (' . $match[2] . ')';
            },
            $html,
        ) ?? $html;
        $html = preg_replace(['/<br\s*\/?>/i', '/<\/p>\s*/i'], ["\n", "\n\n"], $html) ?? $html;
        $text = html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $text = preg_replace("/\r\n?/", "\n", $text) ?? $text;
        return trim(preg_replace("/\n{3,}/", "\n\n", $text) ?? $text);
    }

    /** Cuts `$value` to `$max` UTF-16 code units, as the API counts length, without splitting a character. */
    public static function truncate(string $value, int $max): string
    {
        if (strlen($value) <= $max) {
            return $value;
        }
        $result = '';
        $units = 0;
        foreach (mb_str_split($value, 1, 'UTF-8') as $char) {
            $units += strlen($char) === 4 ? 2 : 1;
            if ($units > $max) {
                break;
            }
            $result .= $char;
        }
        return $result;
    }

    private static function isHttpUrl(?string $url): bool
    {
        return is_string($url) && strlen($url) <= 2048 && preg_match('#^https?://#i', $url) === 1;
    }
}
