<?php

// The few WordPress functions and classes that Plugin::isActiveFor and
// WordPressComments::importLines call, backed by FakeWordPress's state. Loaded only by the tests
// that need them: the rest of the suite runs without WordPress.

namespace CalmLens\WordPress\Tests {
    final class FakeWordPress
    {
        /** @var array<string, mixed> */
        public static array $options = [];
        /** @var array<int, \WP_Post> */
        public static array $posts = [];
        /** @var list<\WP_Comment> */
        public static array $comments = [];
        /** @var array<int, array<string, string>> */
        public static array $commentMeta = [];
        /** Whether the visitor entered the password of password-protected posts. */
        public static bool $passwordEntered = false;
        /** The signed-in user's ID, or 0 for a visitor. */
        public static int $userId = 0;
        /** Base avatar URL returned by get_avatar_url, or null when none. */
        public static ?string $avatarUrl = null;
        /** @var ?array<string, mixed> */
        public static ?array $avatarArgs = null;
        /** @var list<array{group: string, option: string, args: array<string, mixed>}> */
        public static array $registeredSettings = [];
        /** @var array<string, mixed> */
        public static array $transients = [];
        public static bool $isAdmin = false;
        /** @var list<string> */
        public static array $remoteRequests = [];
        /** @var ?\Closure(string, array<string, mixed>): array{response: array{code: int}, body: string} */
        public static ?\Closure $remoteHandler = null;
        /** @var array<string, \WP_User> */
        public static array $usersByEmail = [];
        /** @var list<array{hook: string, callback: callable, priority: int, args: int}> */
        public static array $filters = [];
        /** @var list<array{hook: string, callback: callable, priority: int, args: int}> */
        public static array $actions = [];

        public static function reset(): void
        {
            self::$options = ['calmlens_comments_project_id' => 'proj_abc'];
            self::$posts = [];
            self::$comments = [];
            self::$commentMeta = [];
            self::$passwordEntered = false;
            self::$userId = 0;
            self::$avatarUrl = null;
            self::$avatarArgs = null;
            self::$registeredSettings = [];
            self::$transients = [];
            self::$isAdmin = false;
            self::$remoteRequests = [];
            self::$remoteHandler = null;
            self::$usersByEmail = [];
            self::$filters = [];
            self::$actions = [];
        }

        public static function post(int $id, string $status = 'publish', string $password = '', string $commentStatus = 'open', int $commentCount = 0): \WP_Post
        {
            $post = new \WP_Post();
            $post->ID = $id;
            $post->post_status = $status;
            $post->post_password = $password;
            $post->comment_status = $commentStatus;
            $post->comment_count = (string) $commentCount;
            $post->post_title = "Post $id";
            return self::$posts[$id] = $post;
        }

        public static function comment(int $id, int $postId, int $parent = 0): void
        {
            $comment = new \WP_Comment();
            $comment->comment_ID = (string) $id;
            $comment->comment_post_ID = (string) $postId;
            $comment->comment_parent = (string) $parent;
            $comment->comment_author = 'Ada';
            $comment->comment_author_email = 'ada@example.com';
            $comment->comment_content = "Comment $id";
            $comment->comment_date_gmt = '2026-12-01 10:00:00';
            self::$comments[] = $comment;
        }
    }
}

namespace {
    final class WP_Error
    {
        public function __construct(private string $code, private string $message) {}

        public function get_error_code(): string
        {
            return $this->code;
        }
    }

    use CalmLens\WordPress\Tests\FakeWordPress;

    if (!defined('CALMLENS_COMMENTS_VERSION')) {
        define('CALMLENS_COMMENTS_VERSION', '0.56.0');
    }

    if (!class_exists('WP_Post')) {
        final class WP_Post
        {
            public int $ID = 0;
            public string $post_type = 'post';
            public string $post_status = 'publish';
            public string $post_password = '';
            public string $post_title = '';
            public string $comment_status = 'open';
            public string $comment_count = '0';
        }
    }

    if (!class_exists('WP_Query')) {
        final class WP_Query
        {
            public function __construct(private readonly bool $mainQuery = true)
            {
            }

            public function is_main_query(): bool
            {
                return $this->mainQuery;
            }
        }
    }

    if (!class_exists('WP_User')) {
        final class WP_User
        {
            public int $ID = 0;
            public string $display_name = '';
            public string $user_login = '';
            public string $user_email = '';
        }
    }

    if (!class_exists('WP_Comment')) {
        final class WP_Comment
        {
            public string $comment_ID = '0';
            public string $comment_post_ID = '0';
            public string $comment_parent = '0';
            public string $user_id = '0';
            public string $comment_author = '';
            public string $comment_author_email = '';
            public string $comment_content = '';
            public string $comment_date = '0000-00-00 00:00:00';
            public string $comment_date_gmt = '0000-00-00 00:00:00';
            public string $comment_approved = '1';
        }
    }

    function get_option(string $name, mixed $default = false): mixed
    {
        return FakeWordPress::$options[$name] ?? $default;
    }

    function add_option(string $name, mixed $value = '', string $deprecated = '', bool $autoload = true): bool
    {
        if (array_key_exists($name, FakeWordPress::$options)) {
            return false;
        }
        FakeWordPress::$options[$name] = $value;
        return true;
    }

    function update_option(string $name, mixed $value, ?bool $autoload = null): bool
    {
        FakeWordPress::$options[$name] = $value;
        return true;
    }

    function is_email(string $email): string|false
    {
        return filter_var($email, FILTER_VALIDATE_EMAIL);
    }

    function add_query_arg(string $key, string $value, string $url): string
    {
        return $url . (str_contains($url, '?') ? '&' : '?') . "$key=$value";
    }

    function wp_unslash(string $value): string
    {
        return stripslashes($value);
    }

    function nocache_headers(): void
    {
    }

    function esc_url_raw(string $url): string
    {
        return $url;
    }

    /** WordPress ends the request here, so the fake throws, with the response's status as its code. */
    function wp_die(string $message, string $title, array $args): never
    {
        throw new RuntimeException($message, $args['response']);
    }

    function apply_filters(string $hook, mixed $value, mixed ...$args): mixed
    {
        return $value;
    }

    function post_type_supports(string $type, string $feature): bool
    {
        return true;
    }

    function comments_open(WP_Post $post): bool
    {
        return $post->comment_status === 'open';
    }

    /** Like WordPress: only published posts of a public type are publicly viewable, password or not. */
    function is_post_publicly_viewable(WP_Post $post): bool
    {
        return $post->post_status === 'publish';
    }

    function post_password_required(WP_Post $post): bool
    {
        return $post->post_password !== '' && !FakeWordPress::$passwordEntered;
    }

    function get_post(int $id): ?WP_Post
    {
        return FakeWordPress::$posts[$id] ?? null;
    }

    /** @return list<WP_Comment> */
    function get_comments(array $args): array
    {
        return array_values(array_filter(
            FakeWordPress::$comments,
            static fn (WP_Comment $comment) => in_array((int) $comment->comment_ID, $args['comment__in'], true),
        ));
    }

    function _prime_post_caches(array $ids, bool $terms = true, bool $meta = true): void
    {
    }

    function is_user_logged_in(): bool
    {
        return FakeWordPress::$userId !== 0;
    }

    function wp_get_current_user(): WP_User
    {
        $user = new WP_User();
        $user->ID = FakeWordPress::$userId;
        $user->display_name = "User {$user->ID}";
        $user->user_login = "user{$user->ID}";
        $user->user_email = "user{$user->ID}@example.com";
        return $user;
    }

    /** @param ?array<string, mixed> $args */
    function get_avatar_url(int $userId, ?array $args = null): string|false
    {
        FakeWordPress::$avatarArgs = $args;
        if (FakeWordPress::$avatarUrl === null) {
            return false;
        }
        $default = is_string($args['default'] ?? null) ? $args['default'] : 'mm';
        return FakeWordPress::$avatarUrl . '?d=' . rawurlencode($default);
    }

    function get_the_title(WP_Post $post): string
    {
        return $post->post_title;
    }

    function sanitize_text_field(string $text): string
    {
        return trim((string) preg_replace('/[\r\n\t ]+/', ' ', wp_strip_all_tags($text)));
    }

    function esc_attr(string $text): string
    {
        return htmlspecialchars($text, ENT_QUOTES);
    }

    function esc_url(string $url): string
    {
        return htmlspecialchars($url, ENT_QUOTES);
    }

    /** @param array<string, array<string, mixed>> $allowed */
    function wp_kses(string $html, array $allowed): string
    {
        return strip_tags($html, array_keys($allowed));
    }

    function wp_get_inline_script_tag(string $data): string
    {
        return "<script>$data</script>";
    }

    function get_permalink(WP_Post $post): string
    {
        return "https://blog.example.com/?p={$post->ID}";
    }

    function __(string $text, string $domain = 'default'): string
    {
        return $text;
    }

    function esc_html__(string $text, string $domain = 'default'): string
    {
        return htmlspecialchars($text, ENT_QUOTES);
    }

    function wp_parse_url(string $url, int $component = -1): mixed
    {
        return parse_url($url, $component);
    }

    function current_user_can(string $capability): bool
    {
        return true;
    }

    /** @param array<string, mixed> $args */
    function register_setting(string $optionGroup, string $optionName, array $args = []): void
    {
        FakeWordPress::$registeredSettings[] = ['group' => $optionGroup, 'option' => $optionName, 'args' => $args];
    }

    function settings_fields(string $optionGroup): void
    {
    }

    function esc_html_e(string $text, string $domain = 'default'): void
    {
        echo htmlspecialchars($text, ENT_QUOTES);
    }

    function esc_attr__(string $text, string $domain = 'default'): string
    {
        return htmlspecialchars($text, ENT_QUOTES);
    }

    function esc_html(string $text): string
    {
        return htmlspecialchars($text, ENT_QUOTES);
    }

    function disabled(mixed $disabled, mixed $current = true, bool $display = true): string
    {
        $result = (string) $disabled === (string) $current ? ' disabled="disabled"' : '';
        if ($display) {
            echo $result;
        }
        return $result;
    }

    function get_comments_number(WP_Post|int $post = 0): string|int
    {
        $target = $post instanceof WP_Post ? $post : get_post($post);
        if ($target === null) {
            return 0;
        }
        return \CalmLens\WordPress\Plugin::commentsNumber((int) $target->comment_count, $target->ID);
    }

    function is_admin(): bool
    {
        return FakeWordPress::$isAdmin;
    }

    function home_url(string $path = ''): string
    {
        return 'https://blog.example.com' . ($path === '' ? '' : '/' . ltrim($path, '/'));
    }

    function get_transient(string $transient): mixed
    {
        return FakeWordPress::$transients[$transient] ?? false;
    }

    function set_transient(string $transient, mixed $value, int $expiration = 0): bool
    {
        FakeWordPress::$transients[$transient] = $value;
        return true;
    }

    function delete_transient(string $transient): bool
    {
        unset(FakeWordPress::$transients[$transient]);
        return true;
    }

    /** @param array<string, mixed> $args */
    function wp_remote_request(string $url, array $args = []): mixed
    {
        FakeWordPress::$remoteRequests[] = $url;
        if (FakeWordPress::$remoteHandler !== null) {
            return (FakeWordPress::$remoteHandler)($url, $args);
        }
        return ['response' => ['code' => 200], 'body' => '{"counts":{}}'];
    }

    function is_wp_error(mixed $thing): bool
    {
        return $thing instanceof WP_Error;
    }

    function wp_remote_retrieve_response_code(mixed $response): int
    {
        return is_array($response) ? (int) ($response['response']['code'] ?? 0) : 0;
    }

    function wp_remote_retrieve_body(mixed $response): string
    {
        return is_array($response) ? (string) ($response['body'] ?? '') : '';
    }

    function submit_button(): void
    {
    }

    function add_filter(string $hookName, callable $callback, int $priority = 10, int $acceptedArgs = 1): true
    {
        FakeWordPress::$filters[] = ['hook' => $hookName, 'callback' => $callback, 'priority' => $priority, 'args' => $acceptedArgs];
        return true;
    }

    function add_action(string $hookName, callable $callback, int $priority = 10, int $acceptedArgs = 1): true
    {
        FakeWordPress::$actions[] = ['hook' => $hookName, 'callback' => $callback, 'priority' => $priority, 'args' => $acceptedArgs];
        return true;
    }

    function get_user_by(string $field, int|string $value): WP_User|false
    {
        if ($field === 'email') {
            return FakeWordPress::$usersByEmail[strtolower(trim((string) $value))] ?? false;
        }
        return false;
    }
}
