<?php

declare(strict_types=1);

namespace CalmLens;

final class Version
{
    public const VERSION = '0.47.0';

    /** The `X-CalmLens-Client` every request sends: the SDK's name and version, as in its `User-Agent`. */
    public const CLIENT_HEADER = 'calmlens-php/' . self::VERSION;

    /** The `User-Agent` the SDK sends, e.g. `calmlens-php/0.1.0 (php/8.4.1)`. */
    public static function userAgent(): string
    {
        return 'calmlens-php/' . self::VERSION . ' (php/' . preg_replace('/[^0-9A-Za-z.+-]/', '', PHP_VERSION) . ')';
    }
}
