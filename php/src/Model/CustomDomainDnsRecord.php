<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A DNS record to add for a custom domain: the `TXT` record that proves you own it, or the
 * `CNAME` that points it at CalmLens, named `name` with the value `value`.
 *
 * @property-read self::TYPE_* $type
 * @property-read string $name
 * @property-read string $value
 */
final class CustomDomainDnsRecord extends CalmLensObject
{
    public const TYPE_CNAME = 'CNAME';
    public const TYPE_TXT = 'TXT';
}
