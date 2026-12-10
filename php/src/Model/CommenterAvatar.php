<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A commenter's profile picture: its upload (`assetId`, through the site's avatar uploader), where
 * it came from, whether readers see it, and its CDN `url` once its status is `allowed`.
 *
 * @property-read string $assetId
 * @property-read self::SOURCE_* $source
 * @property-read self::STATUS_* $status
 * @property-read null|string $url
 */
final class CommenterAvatar extends CalmLensObject
{
    /** The commenter uploaded it. */
    public const SOURCE_UPLOAD = 'upload';
    /** Imported from your commenter token's `avatarUrl`. */
    public const SOURCE_SSO = 'sso';
    /** Still being checked. */
    public const STATUS_PENDING = 'pending';
    /** Readers see it. */
    public const STATUS_ALLOWED = 'allowed';
    /** Readers don't see it. */
    public const STATUS_BLOCKED = 'blocked';
}
