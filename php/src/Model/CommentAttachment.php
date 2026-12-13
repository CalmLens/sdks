<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A picture or video attached to a comment, moderated with its text as one bundle.
 *
 * @property-read string $assetId its upload: a sub-asset of the bundle the comment was moderated as
 * @property-read self::TYPE_* $type `image` or `video`
 * @property-read string $url its CDN URL (`rendered`): the picture, or the video as browser-safe MP4
 * @property-read string $previewUrl its preview's CDN URL: a smaller picture, or the video's poster frame
 */
final class CommentAttachment extends CalmLensObject
{
    public const TYPE_IMAGE = 'image';
    public const TYPE_VIDEO = 'video';
}
