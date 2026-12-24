<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

/** Turns a WordPress comment into a CalmLens import line (`DISCUSSION_IMPORT_LINE_SCHEMA`). */
final class ImportLine
{
    public const BODY_MAX_LENGTH = 5000;
    public const NAME_MAX_LENGTH = 64;
    public const TITLE_MAX_LENGTH = 300;

    /** CalmLens's signed test inputs (`<!calmlens-test …>`), which look like markup but are text. */
    private const TEST_CODE = '/<!calmlens-\s*test\s+[A-Za-z0-9_\s-]{33,16384}>/';
    /** Elements that start a new block of text. */
    private const BLOCK_TAG = '/<\/?(p|div|blockquote|pre|li|ul|ol|dl|dt|dd|h[1-6]|table|tr|section|article|figure|hr)\b[^>]*>/i';

    /**
     * The import status of a WordPress comment status (`comment_approved`): approved comments are
     * published, held ones removed (a moderator can restore them), trashed ones deleted. Spam is
     * left out: null.
     */
    public static function status(string $approved): ?string
    {
        return match ($approved) {
            '1', 'approve' => 'published',
            '0', 'hold' => 'removed',
            'trash', 'post-trashed' => 'deleted',
            default => null,
        };
    }

    /**
     * @param array{id: int, parent: int, postId: int, userId: int, authorName: string, authorEmail: string, content: string, createdAt: int, status: string} $comment
     *        `content` is the comment's HTML as WordPress stores it; `createdAt` is in milliseconds;
     *        `status` is its `comment_approved`.
     * @param array{url: ?string, title: string, status?: string} $post
     * @return array<string, mixed> its line, with its whole text: a caller fits a text that `isTooLong`.
     */
    public static function build(array $comment, array $post): array
    {
        $email = strtolower(trim($comment['authorEmail']));
        $author = [];
        $id = self::authorId($comment['userId'], $email, $comment['id']);
        if ($id !== null) {
            $author['id'] = $id;
        }
        $author['name'] = self::truncate(trim($comment['authorName']), self::NAME_MAX_LENGTH);
        if (self::isEmail($email)) {
            $author['email'] = $email;
        }
        $thread = ['key' => (string) $comment['postId']];
        if (self::isHttpUrl($post['url'])) {
            $thread['url'] = $post['url'];
        }
        $title = self::truncate(trim(html_entity_decode(wp_strip_all_tags($post['title']), ENT_QUOTES | ENT_HTML5, 'UTF-8')), self::TITLE_MAX_LENGTH);
        if ($title !== '') {
            $thread['title'] = $title;
        }
        if (($post['status'] ?? null) === 'closed') {
            $thread['status'] = 'closed';
        }
        return [
            'id' => (string) $comment['id'],
            'parentId' => $comment['parent'] > 0 ? (string) $comment['parent'] : null,
            'thread' => $thread,
            'author' => $author,
            'body' => self::text($comment['content']),
            'createdAt' => $comment['createdAt'],
            'status' => self::status($comment['status']) ?? 'removed',
        ];
    }

    /**
     * The author's ID: a registered user's is the one the plugin's sign-in tokens use, so their
     * imported comments are theirs when they sign in. A guest with an email address has none: their
     * comments belong to whoever signs in with a code sent to it. Other guests are one per comment.
     */
    public static function authorId(int $userId, string $email, int $commentId): ?string
    {
        if ($userId > 0) {
            return Plugin::userAuthorId($userId);
        }
        return self::isEmail(strtolower(trim($email))) ? null : 'wp-comment-' . $commentId;
    }

    private static function isEmail(string $email): bool
    {
        return $email !== '' && filter_var($email, FILTER_VALIDATE_EMAIL) !== false;
    }

    /**
     * A comment's HTML as plain text: links keep their address, blocks (paragraphs, quotes, lists,
     * code) become paragraphs, breaks become lines, other tags are dropped. Signed test inputs stay.
     */
    public static function text(string $html): string
    {
        $codes = [];
        $html = preg_replace_callback(self::TEST_CODE, static function (array $match) use (&$codes): string {
            $codes[] = $match[0];
            return "\u{E000}" . (count($codes) - 1) . "\u{E000}";
        }, $html) ?? $html;
        $html = preg_replace_callback(
            '/<a\s[^>]*href=(["\'])(https?:\/\/[^"\']+)\1[^>]*>(.*?)<\/a>/is',
            static function (array $match): string {
                $label = trim(wp_strip_all_tags($match[3]));
                return $label === '' || $label === $match[2] ? $match[2] : $label . ' (' . $match[2] . ')';
            },
            $html,
        ) ?? $html;
        $html = preg_replace(['/<br\s*\/?>/i', self::BLOCK_TAG], ["\n", "\n\n"], $html) ?? $html;
        $text = html_entity_decode(wp_strip_all_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $text = preg_replace_callback("/\u{E000}(\\d+)\u{E000}/u", static fn (array $match) => $codes[(int) $match[1]] ?? '', $text) ?? $text;
        $text = preg_replace(["/\r\n?/", "/[ \t]+\n/", "/\n[ \t]+/"], ["\n", "\n", "\n"], $text) ?? $text;
        return trim(preg_replace("/\n{3,}/", "\n\n", $text) ?? $text);
    }

    /** Whether a text is longer than a comment may be, counted in UTF-16 code units as the API counts. */
    public static function isTooLong(string $text): bool
    {
        return strlen($text) > self::BODY_MAX_LENGTH && self::utf16Length($text) > self::BODY_MAX_LENGTH;
    }

    private static function utf16Length(string $text): int
    {
        return intdiv(strlen(mb_convert_encoding($text, 'UTF-16LE', 'UTF-8')), 2);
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
