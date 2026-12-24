<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * An event in the project's feed or a webhook delivery. Read its facts with
 * `Webhooks::eventFact()`. An event about a resource names it in `resource` (null for an event
 * about none) and carries no copy of it: read an asset as it is now with `events->retrieveAsset()`.
 *
 * @property-read string $id
 * @property-read string $projectId
 * @property-read EventActor $actor
 * @property-read self::TYPE_* $type
 * @property-read self::SEVERITY_* $severity
 * @property-read string $title
 * @property-read null|string $description
 * @property-read null|EventResource $resource
 * @property-read list<EventFact> $facts
 * @property-read int $createdAt
 */
final class Event extends CalmLensObject
{
    public const SEVERITY_LOW = 'low';
    public const SEVERITY_HIGH = 'high';

    public const TYPE_ASSET_UPLOADED = 'asset.uploaded';
    public const TYPE_ASSET_CLASSIFIED = 'asset.classified';
    public const TYPE_ASSET_REGION_RESTRICTED = 'asset.region-restricted';
    public const TYPE_ASSET_ALLOWED = 'asset.allowed';
    public const TYPE_ASSET_LIMITED = 'asset.limited';
    public const TYPE_ASSET_AGE_RESTRICTED = 'asset.age-restricted';
    public const TYPE_ASSET_BLOCKED = 'asset.blocked';
    public const TYPE_ASSET_PURGED = 'asset.purged';
    public const TYPE_ASSET_REQUIREMENT_NOT_MET = 'asset.requirement-not-met';
    public const TYPE_ASSET_FAILED = 'asset.failed';
    public const TYPE_ASSET_PROGRESS_UPDATED = 'asset.progress-updated';
    public const TYPE_ASSET_MEDIA_READY = 'asset.media-ready';
    public const TYPE_ASSET_TAGGED = 'asset.tagged';
    public const TYPE_ASSET_DELETED = 'asset.deleted';
    public const TYPE_ASSET_CONTENT_REMOVED = 'asset.content-removed';
    public const TYPE_ASSET_TRASHED = 'asset.trashed';
    public const TYPE_ASSET_RESTORED = 'asset.restored';
    public const TYPE_ASSET_REPLACED = 'asset.replaced';
    public const TYPE_ASSET_RETRIED = 'asset.retried';
    public const TYPE_ASSET_REVIEW_REQUESTED = 'asset.review-requested';
    public const TYPE_ASSET_REPORTED = 'asset.reported';
    public const TYPE_ASSET_REVIEW_COMPLETED = 'asset.review-completed';
    public const TYPE_ASSET_HASH_MATCHED = 'asset.hash-matched';
    public const TYPE_USAGE_FREE_UPLOADS_EXHAUSTED = 'usage.free-uploads-exhausted';
    public const TYPE_USAGE_UPLOADS_PAUSED = 'usage.uploads-paused';
    public const TYPE_UPLOADER_DAILY_LIMIT_REACHED = 'uploader.daily-limit-reached';
    public const TYPE_AUTHOR_STATUS_CHANGED = 'author.status-changed';
    public const TYPE_AUTHOR_SIGNAL_DETECTED = 'author.signal-detected';
    public const TYPE_AUTHOR_PROFILE_CHANGED = 'author.profile-changed';
    public const TYPE_AUTHOR_DELETED = 'author.deleted';
    public const TYPE_POST_CREATED = 'post.created';
    public const TYPE_POST_PUBLISHED = 'post.published';
    public const TYPE_POST_DELETED = 'post.deleted';
    public const TYPE_POST_REMOVED = 'post.removed';
    public const TYPE_POST_RESTORED = 'post.restored';
    public const TYPE_POST_FEATURED = 'post.featured';
    public const TYPE_POST_UNFEATURED = 'post.unfeatured';
    public const TYPE_THREAD_CLOSED = 'thread.closed';
    public const TYPE_THREAD_REOPENED = 'thread.reopened';
    public const TYPE_DISCUSSION_IMPORT_COMPLETED = 'discussion.import-completed';
    public const TYPE_PROJECT_MEMBER_JOINED = 'project.member-joined';
    public const TYPE_PROJECT_MEMBER_REMOVED = 'project.member-removed';
    public const TYPE_PROJECT_MEMBER_LEFT = 'project.member-left';
    public const TYPE_PROJECT_MEMBER_ROLE_CHANGED = 'project.member-role-changed';
    public const TYPE_PROJECT_INVITATION_SENT = 'project.invitation-sent';
    public const TYPE_PROJECT_TRANSFERRED = 'project.transferred';
    public const TYPE_API_KEY_CREATED = 'api-key.created';
    public const TYPE_API_KEY_REVOKED = 'api-key.revoked';
    public const TYPE_API_KEY_DELETED = 'api-key.deleted';
    public const TYPE_CONNECTOR_DISABLED = 'connector.disabled';
    public const TYPE_CONNECTION_CONNECTED = 'connection.connected';
    public const TYPE_CONNECTION_DISCONNECTED = 'connection.disconnected';
    public const TYPE_CONNECTION_ACTION_TAKEN = 'connection.action-taken';

    protected const FIELDS = [
        'actor' => EventActor::class,
        'resource' => EventResource::class,
        'facts' => [EventFact::class],
    ];
}
