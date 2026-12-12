<?php

namespace calmlens\moderation;

use CalmLens\Forum\Board;
use CalmLens\Forum\Image;
use CalmLens\Forum\Moderator;
use CalmLens\Forum\Parts;
use CalmLens\Forum\PartsStore;
use CalmLens\Forum\Settings;
use CalmLens\Forum\Workflow;
use CalmLens\ServerClient;

/**
 * The extension's link between phpBB and the shared CalmLens workflow: the settings from the ACP, the
 * parts table, and holding or publishing posts through phpBB's moderation queue.
 */
class forum implements Board, PartsStore
{
    public const PLATFORM = 'phpbb';
    public const VERSION = '0.48.1';
    /** The namespace the release build moves the bundled packages under, so they never meet phpBB's own. */
    public const VENDOR_PREFIX = 'CalmLensVendor';

    /** Config keys: plain values in `config`, secrets in `config_text`. */
    public const CONFIG = [
        'project_id' => 'calmlens_project_id',
        'site_id' => 'calmlens_site_id',
        'check_images' => 'calmlens_check_images',
        'hold_undecided' => 'calmlens_hold_undecided',
        'check_moderators' => 'calmlens_check_moderators',
    ];
    public const SECRETS = ['api_key' => 'calmlens_api_key', 'webhook_secret' => 'calmlens_webhook_secret'];

    public function __construct(
        private readonly \phpbb\config\config $config,
        private readonly \phpbb\config\db_text $config_text,
        private readonly \phpbb\db\driver\driver_interface $db,
        private readonly \phpbb\content_visibility $visibility,
        private readonly \phpbb\user $user,
        private readonly string $root_path,
        private readonly string $table_prefix,
    ) {}

    public function workflow(): Workflow
    {
        return new Workflow($this->settings(), $this, $this, self::PLATFORM, self::VERSION,
            static fn (Settings $settings) => new ServerClient($settings->apiKey, $settings->projectId, $settings->apiUrl,
                httpClient: self::http_client(), appInfo: ['name' => 'calmlens-phpbb', 'version' => self::VERSION]));
    }

    public function settings(): Settings
    {
        $secrets = $this->config_text->get_array(array_values(self::SECRETS));
        return new Settings(
            (string) ($secrets[self::SECRETS['api_key']] ?? ''),
            (string) $this->config[self::CONFIG['project_id']],
            (string) $this->config[self::CONFIG['site_id']],
            (string) ($secrets[self::SECRETS['webhook_secret']] ?? ''),
            (bool) $this->config[self::CONFIG['check_images']],
            (bool) $this->config[self::CONFIG['hold_undecided']],
        );
    }

    public function checks_moderators(): bool
    {
        return (bool) $this->config[self::CONFIG['check_moderators']];
    }

    /**
     * The Guzzle client the SDK sends requests with: the bundled one, which the release build moves
     * under `VENDOR_PREFIX`, never the older Guzzle phpBB itself ships.
     */
    public static function http_client(): object
    {
        $class = class_exists(self::VENDOR_PREFIX . '\GuzzleHttp\Client') ? self::VENDOR_PREFIX . '\GuzzleHttp\Client' : 'GuzzleHttp\Client';
        return new $class(['timeout' => 30, 'connect_timeout' => 10]);
    }

    /**
     * A post's text as members read it: the BBCode markup of phpBB's stored form removed, with the
     * topic title for a topic's first post.
     */
    public static function text(string $message, string $bbcode_uid, ?string $title = null): string
    {
        if (function_exists('strip_bbcode')) {
            strip_bbcode($message, $bbcode_uid);
        }
        $message = html_entity_decode($message, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        return $title === null || $title === '' ? $message : html_entity_decode($title, ENT_QUOTES | ENT_HTML5, 'UTF-8') . "\n\n$message";
    }

    /** The image type of an attachment, or null for other files. */
    public static function image_type(string $mimetype): ?string
    {
        $type = strtolower(trim(explode(';', $mimetype)[0]));
        return $type === 'image/jpg' ? 'image/jpeg' : (Moderator::isImage($type) ? $type : null);
    }

    /** @return list<Image> the post's image attachments */
    public function images(int $post_id): array
    {
        $result = $this->db->sql_query('SELECT physical_filename, real_filename, mimetype FROM ' . $this->table_prefix
            . 'attachments WHERE post_msg_id = ' . $post_id . ' AND in_message = 0 AND is_orphan = 0');
        $images = [];
        while ($row = $this->db->sql_fetchrow($result)) {
            $type = self::image_type((string) $row['mimetype']);
            if ($type === null) {
                continue;
            }
            $path = $this->root_path . $this->config['upload_path'] . '/' . utf8_basename((string) $row['physical_filename']);
            $images[] = new Image(hash_file('sha256', $path) ?: (string) $row['physical_filename'], (string) $row['real_filename'], $type,
                static fn () => (string) file_get_contents($path));
        }
        $this->db->sql_freeresult($result);
        return $images;
    }

    public function hold(int $postId): void
    {
        $this->set_visibility($postId, ITEM_REAPPROVE);
    }

    public function release(int $postId): void
    {
        $this->set_visibility($postId, ITEM_APPROVED);
    }

    private function set_visibility(int $post_id, int $visibility): void
    {
        $result = $this->db->sql_query('SELECT p.post_id, p.topic_id, p.forum_id, p.poster_id, t.topic_first_post_id, t.topic_last_post_id, t.topic_visibility FROM '
            . $this->table_prefix . 'posts p JOIN ' . $this->table_prefix . 'topics t ON t.topic_id = p.topic_id WHERE p.post_id = ' . $post_id);
        $row = $this->db->sql_fetchrow($result);
        $this->db->sql_freeresult($result);
        if (!$row) {
            return;
        }
        $starter = (int) $row['topic_first_post_id'] === $post_id;
        $reason = 'CalmLens moderation decision';
        if ($starter && $visibility === ITEM_APPROVED && (int) $row['topic_visibility'] !== ITEM_APPROVED) {
            $this->visibility->set_topic_visibility($visibility, (int) $row['topic_id'], (int) $row['forum_id'], ANONYMOUS, time(), $reason);
            return;
        }
        $this->visibility->set_post_visibility($visibility, $post_id, (int) $row['topic_id'], (int) $row['forum_id'], ANONYMOUS, time(),
            $reason, $starter, (int) $row['topic_last_post_id'] === $post_id);
    }

    public function parts(int $postId): Parts
    {
        $result = $this->db->sql_query('SELECT parts FROM ' . $this->table() . ' WHERE post_id = ' . $postId);
        $parts = $this->db->sql_fetchfield('parts');
        $this->db->sql_freeresult($result);
        return Parts::fromJson($parts === false ? null : (string) $parts);
    }

    public function save(int $postId, Parts $parts, bool $held): void
    {
        $this->db->sql_query('DELETE FROM ' . $this->table() . ' WHERE post_id = ' . $postId);
        $this->db->sql_query('INSERT INTO ' . $this->table() . ' ' . $this->db->sql_build_array('INSERT',
            ['post_id' => $postId, 'parts' => $parts->toJson(), 'held' => $held ? 1 : 0]));
    }

    public function isHeld(int $postId): bool
    {
        $result = $this->db->sql_query('SELECT held FROM ' . $this->table() . ' WHERE post_id = ' . $postId);
        $held = $this->db->sql_fetchfield('held');
        $this->db->sql_freeresult($result);
        return (bool) $held;
    }

    public function postOf(string $assetId): ?int
    {
        $like = $this->db->sql_like_expression($this->db->get_any_char() . json_encode($assetId, JSON_THROW_ON_ERROR) . $this->db->get_any_char());
        $result = $this->db->sql_query_limit('SELECT post_id FROM ' . $this->table() . ' WHERE parts ' . $like, 1);
        $post_id = $this->db->sql_fetchfield('post_id');
        $this->db->sql_freeresult($result);
        return $post_id === false ? null : (int) $post_id;
    }

    public function table(): string
    {
        return $this->table_prefix . 'calmlens_posts';
    }
}
