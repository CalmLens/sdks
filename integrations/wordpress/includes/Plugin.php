<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

/** Puts CalmLens Comments in place of WordPress's comment area, counts and comment posting. */
final class Plugin
{
    /** How long a client token lasts: the widget swaps it for a session when the page loads. */
    public const TOKEN_TTL_SECONDS = 3600;

    private static ?CommentCounts $counts = null;

    public static function register(): void
    {
        add_action('wp_enqueue_scripts', [self::class, 'enqueue']);
        add_filter('comments_template', [self::class, 'commentsTemplate'], 100);
        add_filter('render_block_core/comments', [self::class, 'renderCommentsBlock'], 10, 2);
        add_filter('get_comments_number', [self::class, 'commentsNumber'], 10, 2);
        add_filter('the_posts', [self::class, 'primeCounts'], 10, 2);
        add_action('pre_comment_on_post', [self::class, 'refuseNativeComment']);
        add_filter('wp_privacy_personal_data_exporters', [Privacy::class, 'registerExporters']);
        add_filter('wp_privacy_personal_data_erasers', [Privacy::class, 'registerErasers']);
    }

    /** The author ID of a WordPress user, in sign-in tokens and imported comments alike. */
    public static function userAuthorId(int $userId): string
    {
        return 'wp-user-' . $userId;
    }

    /** Whether a post is a WooCommerce product, whose reviews (star ratings, verified buyers) stay WooCommerce's. */
    public static function isShopProduct(?\WP_Post $post): bool
    {
        return $post !== null && $post->post_type === 'product' && class_exists('WooCommerce', false);
    }

    /**
     * Whether CalmLens Comments replaces the post's comment area. Not on a WooCommerce product,
     * whose review form a comment thread can't stand in for. Not on a private or draft post,
     * whose thread anyone with its key could read, or on a password-protected post until the
     * visitor enters its password, as WordPress's own comment area does. Closed published posts
     * stay active when they have comments so visitors still see the CalmLens thread.
     */
    public static function isActiveFor(?\WP_Post $post): bool
    {
        $active = $post !== null && !self::isShopProduct($post) && Settings::hasProject() && post_type_supports($post->post_type, 'comments')
            && is_post_publicly_viewable($post) && !post_password_required($post)
            && (comments_open($post) || (int) get_comments_number($post) > 0);
        /**
         * Filters whether CalmLens Comments replaces a post's comment area.
         *
         * @param bool     $active Whether it does: the project is set, the post's comments are open
         *                         (or it is closed with comments) and the visitor can read the post
         *                         because it is public and any password it has was entered. Never
         *                         for a WooCommerce product.
         * @param ?WP_Post $post   The post.
         */
        return (bool) apply_filters('calmlens_comments_active', $active, $post);
    }

    public static function enqueue(): void
    {
        if (is_singular() && self::isActiveFor(get_post())) {
            wp_enqueue_script_module('calmlens-comments', Settings::scriptUrl(), [], null);
            // phpcs:ignore WordPress.WP.EnqueuedResourceParameters.MissingVersion -- the service versions the file in its address (/v1/).
            wp_enqueue_style('calmlens-comments', Settings::styleUrl(), [], null);
        }
    }

    public static function commentsTemplate(string $template): string
    {
        return self::isActiveFor(get_post()) ? CALMLENS_COMMENTS_DIR . 'templates/comments.php' : $template;
    }

    /** Block themes show comments with the Comments block, which this replaces like the template. */
    public static function renderCommentsBlock(string $content, array $block): string
    {
        $post = get_post();
        return self::isActiveFor($post) ? self::element($post) : $content;
    }

    /**
     * The `<calmlens-comments>` element for a post, and a script that gives it `getToken`: a
     * sign-in token for a signed-in user, or nothing for a visitor. Nothing signs out a reader the
     * widget signed in from WordPress and ends their comment session, so after a WordPress logout
     * the next person on the browser can't comment as them.
     */
    public static function element(\WP_Post $post): string
    {
        $attributes = [
            'project-id' => Settings::projectId(),
            'thread' => (string) $post->ID,
            'url' => (string) get_permalink($post),
            'page-title' => wp_strip_all_tags(get_the_title($post)),
        ];
        if (Settings::apiUrl() !== Api::DEFAULT_BASE_URL) {
            $attributes['base-url'] = Settings::apiUrl();
        }
        /**
         * Filters the attributes of the `<calmlens-comments>` element.
         *
         * @param array<string, string> $attributes The attributes.
         * @param WP_Post               $post       The post.
         */
        $attributes = (array) apply_filters('calmlens_comments_element_attributes', $attributes, $post);
        $html = '';
        foreach ($attributes as $name => $value) {
            $html .= ' ' . esc_attr((string) $name) . '="' . esc_attr((string) $value) . '"';
        }
        // The widget replaces this line once its script loads.
        $loading = '<p class="calmlens-comments-loading">' . esc_html__('Loading comments…', 'calmlens-comments') . '</p>';
        return '<div id="comments" class="comments-area calmlens-comments-area"><calmlens-comments' . $html . '>' . $loading . '</calmlens-comments>'
            . self::elementScript(self::clientToken()) . '</div>';
    }

    /** How long the page waits for the widget's script before saying the comments couldn't load. */
    public const LOAD_TIMEOUT_MS = 10000;

    /**
     * Sets `getToken` on the element just before the script: the element takes it over once its
     * script defines it. If the script hasn't loaded after `LOAD_TIMEOUT_MS`, such as when the CDN
     * can't be reached, the loading line says so instead of waiting forever. JSON_HEX_TAG keeps a
     * token from closing the script early.
     */
    private static function elementScript(?string $token): string
    {
        $flags = JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR;
        $value = json_encode($token, $flags);
        $failed = json_encode(__('The comments couldn’t load. Reload the page to try again.', 'calmlens-comments'), $flags);
        return wp_get_inline_script_tag(
            "(e=>{e.getToken=async()=>$value;setTimeout(()=>{const l=e.querySelector('.calmlens-comments-loading');"
            . "if(l&&!customElements.get('calmlens-comments'))l.textContent=$failed},"
            . self::LOAD_TIMEOUT_MS . ")})(document.currentScript.previousElementSibling);"
        );
    }

    /**
     * A token that signs the current WordPress user in to the comments, or null for a visitor who
     * isn't signed in (or when the `calmlens_comments_author` filter returns null). A page that
     * carries one is marked not to be cached, so no other visitor gets it.
     */
    public static function clientToken(): ?string
    {
        if (!is_user_logged_in() || Settings::apiKey() === '') {
            return null;
        }
        $user = wp_get_current_user();
        // Ask Gravatar for 404 when a user has no custom picture so CalmLens doesn't import and bill a default placeholder.
        $avatar = get_option('show_avatars', true) ? get_avatar_url($user->ID, ['default' => '404']) : false;
        $author = [
            'id' => self::userAuthorId($user->ID),
            'name' => $user->display_name !== '' ? $user->display_name : $user->user_login,
            'avatarUrl' => is_string($avatar) ? $avatar : null,
            'email' => $user->user_email,
        ];
        /**
         * Filters who a signed-in WordPress user is in the comments. Change the name or avatar
         * shown with their comments, leave out `email` so they get no reply emails, or return null
         * so they comment as a visitor. Keep `id` as it is: their imported comments use it.
         *
         * @param ?array{id: string, name: string, avatarUrl: ?string, email: ?string} $author
         * @param WP_User $user The signed-in user.
         */
        $author = apply_filters('calmlens_comments_author', $author, $user);
        if (!is_array($author) || !is_string($author['id'] ?? null) || $author['id'] === '') {
            return null;
        }
        if (!defined('DONOTCACHEPAGE')) {
            define('DONOTCACHEPAGE', true); // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedConstantFound -- the name caching plugins look for.
        }
        return ClientToken::sign(Settings::apiKey(), Settings::projectId(), [
            'id' => $author['id'],
            'name' => ImportLine::truncate(trim((string) ($author['name'] ?? '')), ImportLine::NAME_MAX_LENGTH),
            'avatarUrl' => isset($author['avatarUrl']) ? (string) $author['avatarUrl'] : null,
            'email' => isset($author['email']) ? (string) $author['email'] : null,
        ], self::TOKEN_TTL_SECONDS);
    }

    public static function counts(): CommentCounts
    {
        return self::$counts ??= new CommentCounts(
            static fn (array $keys) => Settings::api()->postCounts(Settings::projectId(), $keys, self::origin()),
            static fn (string $key) => get_transient($key),
            static function (string $key, $value, int $ttl): void {
                set_transient($key, $value, $ttl);
            },
            static function (string $key): void {
                delete_transient($key);
            },
        );
    }

    /** The site's origin, which the counts endpoint checks against the project's origins. */
    private static function origin(): string
    {
        $parts = wp_parse_url(home_url());
        return $parts['scheme'] . '://' . $parts['host'] . (isset($parts['port']) ? ':' . $parts['port'] : '');
    }

    public static function commentsNumber(int|string $count, int $postId): int|string
    {
        if (is_admin() || !Settings::hasProject() || self::isShopProduct(get_post($postId))) {
            return $count;
        }
        return self::counts()->get($postId, (int) $count);
    }

    /** Fetches the counts of a page of posts together, before the theme asks for each one. */
    public static function primeCounts(array $posts, \WP_Query $query): array
    {
        if (!is_admin() && count($posts) > 1 && Settings::hasProject()) {
            $counted = array_filter($posts, static fn ($post) => !self::isShopProduct($post instanceof \WP_Post ? $post : get_post((int) $post)));
            if (count($counted) > 1) {
                self::counts()->prime(array_values(array_map(static fn ($post) => (int) ($post->ID ?? $post), $counted)));
            }
        }
        return $posts;
    }

    /** WordPress's own comment form is gone, so a comment posted to it directly comes from a bot. */
    public static function refuseNativeComment(int $postId): void
    {
        /**
         * Filters whether comments posted to WordPress itself are refused while CalmLens Comments
         * shows the post's comments.
         *
         * @param bool $refuse  Whether they are.
         * @param int  $postId  The post.
         */
        if (apply_filters('calmlens_comments_refuse_native', self::isActiveFor(get_post($postId)), $postId)) {
            wp_die(
                esc_html__('Comments on this site are posted with CalmLens Comments.', 'calmlens-comments'),
                esc_html__('Comment not posted', 'calmlens-comments'),
                ['response' => 403, 'back_link' => true],
            );
        }
    }

    /** The comment import, with its place kept in an option. */
    public static function importer(): Importer
    {
        return new Importer(
            [WordPressComments::class, 'all'],
            [WordPressComments::class, 'importLines'],
            static function (array $lines, bool $classify, bool $update): array {
                $result = Settings::api()->importDiscussions(Settings::projectId(), $lines, $classify, $update);
                // The posts' cached counts are from before their comments arrived.
                self::counts()->forget(array_map(static fn (array $line) => (string) $line['thread']['key'], $lines));
                return $result;
            },
            static fn () => get_option(Settings::IMPORT_STATE, null),
            static function (?array $state): void {
                if ($state === null) {
                    delete_option(Settings::IMPORT_STATE);
                } else {
                    update_option(Settings::IMPORT_STATE, $state, false);
                }
            },
        );
    }
}
