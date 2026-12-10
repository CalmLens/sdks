<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A hostname of your own that serves the project's assets, for the project as a whole or for one
 * site. Add its `dnsRecord` at your DNS provider; `status` becomes `active` once the domain points
 * at CalmLens and its certificate is issued, and `problems` says what stops it until then.
 *
 * @property-read string $id
 * @property-read string $projectId
 * @property-read null|string $siteId
 * @property-read string $hostname
 * @property-read self::STATUS_* $status
 * @property-read CustomDomainDnsRecord $dnsRecord
 * @property-read list<string> $problems
 * @property-read bool $cloudinaryPaths
 * @property-read null|int $checkedAt
 * @property-read int $createdAt
 * @property-read null|int $updatedAt
 */
final class CustomDomain extends CalmLensObject
{
    public const STATUS_PENDING_DNS = 'pending-dns';
    public const STATUS_PENDING_CERTIFICATE = 'pending-certificate';
    public const STATUS_ACTIVE = 'active';
    public const STATUS_FAILED = 'failed';

    protected const FIELDS = [
        'dnsRecord' => CustomDomainDnsRecord::class,
    ];
}
