<?php

declare(strict_types=1);

namespace CalmLens\Flarum;

use CalmLens\Forum\Board;
use CalmLens\ServerClient;
use CalmLens\Forum\Parts;
use CalmLens\Forum\PartsStore;
use CalmLens\Forum\Settings;
use CalmLens\Forum\Workflow;
use Carbon\Carbon;
use Flarum\Approval\Event\PostWasApproved;
use Flarum\Flags\Flag;
use Flarum\Post\CommentPost;
use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\User\Guest;
use Flarum\User\User;
use Illuminate\Contracts\Events\Dispatcher;
use Illuminate\Database\ConnectionInterface;

/**
 * The extension's link between Flarum and the shared CalmLens workflow: the settings, the parts
 * table, and holding or approving posts with Flarum's approval extension and a `calmlens` flag.
 */
class Forum implements Board, PartsStore
{
    public const PLATFORM = 'flarum';
    public const VERSION = '0.48.1';
    public const FLAG = 'calmlens';
    public const TABLE = 'calmlens_posts';
    /** What moderators read on the flag of a post CalmLens held. */
    public const FLAG_DETAIL = "CalmLens held this post under the forum's moderation policy.";
    public const SETTINGS = [
        'api_key' => 'calmlens.api_key',
        'project_id' => 'calmlens.project_id',
        'site_id' => 'calmlens.site_id',
        'webhook_secret' => 'calmlens.webhook_secret',
        'hold_undecided' => 'calmlens.hold_undecided',
        'check_staff' => 'calmlens.check_staff',
    ];

    /** Set while the extension itself approves a post, so approving it isn't recorded as a moderator's review. */
    public static bool $releasing = false;

    public function __construct(
        private readonly SettingsRepositoryInterface $settings,
        private readonly ConnectionInterface $db,
        private readonly Dispatcher $events,
    ) {}

    public function workflow(): Workflow
    {
        return new Workflow($this->settings(), $this, $this, self::PLATFORM, self::VERSION,
            static fn (Settings $settings) => new ServerClient($settings->apiKey, $settings->projectId, $settings->apiUrl,
                httpClient: self::httpClient(), appInfo: ['name' => 'calmlens-flarum', 'version' => self::VERSION]));
    }

    /**
     * The HTTP client the SDK sends with: the Guzzle bundled under CalmLensVendor\ in releases, since
     * Flarum requires older PSR HTTP interfaces than the SDK's.
     */
    public static function httpClient(): object
    {
        $class = class_exists('CalmLensVendor\\GuzzleHttp\\Client') ? 'CalmLensVendor\\GuzzleHttp\\Client' : 'GuzzleHttp\\Client';
        return new $class(['timeout' => 30, 'connect_timeout' => 10]);
    }

    public function settings(): Settings
    {
        $get = fn (string $key): string => trim((string) $this->settings->get(self::SETTINGS[$key]));
        return new Settings($get('api_key'), $get('project_id'), $get('site_id'), $get('webhook_secret'),
            checkImages: false, holdUndecided: (bool) $this->settings->get(self::SETTINGS['hold_undecided']));
    }

    /** Whether posts by this member are checked: moderators only when the setting says so. */
    public function checks(User $actor): bool
    {
        return (bool) $this->settings->get(self::SETTINGS['check_staff'])
            || !($actor->isAdmin() || $actor->hasPermission('discussion.approvePosts'));
    }

    /** The text CalmLens reads for a post: with the discussion title for its first post. */
    public static function text(string $content, ?string $title = null): string
    {
        return $title === null || $title === '' ? $content : "$title\n\n$content";
    }

    /** Marks a post held: unapproved, its discussion too for a first post, with a `calmlens` flag for moderators. */
    public function holdPost(CommentPost $post): void
    {
        if ($post->is_approved) {
            $post->is_approved = false;
            $post->save();
        }
        $discussion = $post->discussion;
        if ($discussion !== null && $discussion->first_post_id === $post->id && $discussion->is_approved) {
            $discussion->is_approved = false;
            $discussion->save();
        }
        if (!Flag::query()->where('post_id', $post->id)->where('type', self::FLAG)->exists()) {
            $flag = new Flag();
            $flag->post_id = $post->id;
            $flag->type = self::FLAG;
            $flag->reason_detail = self::FLAG_DETAIL;
            $flag->created_at = Carbon::now();
            $flag->save();
        }
        $discussion?->refreshCommentCount()->refreshLastPost()->save();
    }

    public function hold(int $postId): void
    {
        $post = CommentPost::find($postId);
        if ($post instanceof CommentPost) {
            $this->holdPost($post);
        }
    }

    public function release(int $postId): void
    {
        $post = CommentPost::find($postId);
        if (!$post instanceof CommentPost) {
            return;
        }
        Flag::query()->where('post_id', $post->id)->where('type', self::FLAG)->delete();
        if ($post->is_approved) {
            return;
        }
        self::$releasing = true;
        try {
            $post->is_approved = true;
            $post->save();
            // The approval extension approves the discussion of a first post and refreshes counts.
            $this->events->dispatch(new PostWasApproved($post, new Guest()));
        } finally {
            self::$releasing = false;
        }
    }

    public function parts(int $postId): Parts
    {
        $parts = $this->db->table(self::TABLE)->where('post_id', $postId)->value('parts');
        return Parts::fromJson(is_string($parts) ? $parts : null);
    }

    public function save(int $postId, Parts $parts, bool $held): void
    {
        $this->db->table(self::TABLE)->updateOrInsert(['post_id' => $postId], ['parts' => $parts->toJson(), 'held' => $held]);
    }

    public function isHeld(int $postId): bool
    {
        return (bool) $this->db->table(self::TABLE)->where('post_id', $postId)->value('held');
    }

    public function postOf(string $assetId): ?int
    {
        $postId = $this->db->table(self::TABLE)->where('parts', 'like', '%' . json_encode($assetId, JSON_THROW_ON_ERROR) . '%')->value('post_id');
        return $postId === null ? null : (int) $postId;
    }
}
