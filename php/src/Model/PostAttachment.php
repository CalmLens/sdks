<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A picture, video or, in a private thread, audio file attached to a post, moderated with its text as one bundle.
 *
 * @property-read string $assetId its upload: a sub-asset of the bundle the post was moderated as
 * @property-read self::TYPE_* $type `image`, `video` or `audio`
 * @property-read string $url its CDN URL (`rendered`): the picture, or the video or audio in a format browsers play
 * @property-read string $previewUrl its preview's CDN URL: a smaller picture, the video's poster frame or the audio's waveform
 */
final class PostAttachment extends CalmLensObject
{
    public const TYPE_IMAGE = 'image';
    public const TYPE_VIDEO = 'video';
    public const TYPE_AUDIO = 'audio';
}
