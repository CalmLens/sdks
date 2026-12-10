<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Captions of the speech in audio or video, made from the transcript moderation makes, which the
 * CDN's `captions` resource serves as WebVTT at `captions.vtt`. `language` is the spoken language
 * as a BCP 47 code, such as `en`, when it was detected; otherwise null.
 *
 * @property-read null|string $language
 */
final class Captions extends CalmLensObject
{
}
