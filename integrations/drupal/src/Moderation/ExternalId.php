<?php

namespace Drupal\calmlens\Moderation;

/**
 * The external ID that links a CalmLens asset to the content it moderated: one per version of an
 * entity's text or file, so an edit is moderated on its own and a later decision about an older
 * version never touches a newer one. `drupal/<entity type>/<uuid>/<langcode>/<fingerprint>`.
 */
final class ExternalId
{
    private const PREFIX = 'drupal';

    public function __construct(
        public readonly string $entityTypeId,
        public readonly string $uuid,
        public readonly string $langcode,
        public readonly string $fingerprint,
    ) {}

    public static function for(Moderated $item, string $fingerprint): self
    {
        return new self($item->entityTypeId(), $item->uuid(), $item->langcode(), $fingerprint);
    }

    public function __toString(): string
    {
        return implode('/', [self::PREFIX, $this->entityTypeId, $this->uuid, $this->langcode, $this->fingerprint]);
    }

    public static function parse(?string $externalId): ?self
    {
        $parts = explode('/', (string) $externalId);
        if (count($parts) !== 5 || $parts[0] !== self::PREFIX || in_array('', [$parts[1], $parts[2], $parts[4]], true)) {
            return null;
        }
        return new self($parts[1], $parts[2], $parts[3], $parts[4]);
    }

    /** A short, stable fingerprint of moderated text. */
    public static function textFingerprint(string $text): string
    {
        return substr(hash('sha256', $text), 0, 32);
    }
}
