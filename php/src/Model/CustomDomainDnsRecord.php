<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * The DNS record that points a custom domain at CalmLens: a `CNAME` named `name` with the
 * target `value`.
 *
 * @property-read self::TYPE_* $type
 * @property-read string $name
 * @property-read string $value
 */
final class CustomDomainDnsRecord extends CalmLensObject
{
    public const TYPE_CNAME = 'CNAME';
}
