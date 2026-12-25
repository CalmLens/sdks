<?php

declare(strict_types=1);

namespace CalmLens\Internal;

/**
 * File types, the names an uploader's `allowedContentTypes` and `byType` and an `accept` list tell
 * files apart by: an asset type (`image`), a MIME type (`image/png`, `image/*`) or a file extension
 * (`.pdf`), all lower-case. Matched as the API does (packages/shared/src/FileTypes.ts).
 *
 * @internal
 */
final class FileTypes
{
    private const MEDIA_TYPES = ['image', 'video', 'audio'];
    private const ASSET_TYPES = [...self::MEDIA_TYPES, 'plaintext-document', 'multimedia-document'];
    private const MIME_PATTERN = '/^[a-z0-9][a-z0-9!#$&^_.+-]*\/(\*|[a-z0-9][a-z0-9!#$&^_.+-]*)$/D';

    /** Whether `$value`, lower-cased, names a file type. */
    public static function isValid(string $value): bool
    {
        return in_array($value, self::ASSET_TYPES, true) || isset(UploadMimeTypes::FILE_EXTENSIONS[$value])
            || preg_match(self::MIME_PATTERN, $value) === 1;
    }

    /** Whether a file of this MIME type is of the file type. */
    public static function matches(string $type, string $mimeType): bool
    {
        $canonical = self::canonicalMimeType($mimeType);
        if (in_array($type, self::ASSET_TYPES, true)) {
            return self::assetType($canonical) === $type;
        }
        if (str_ends_with($type, '/*')) {
            return explode('/', $canonical, 2)[0] === substr($type, 0, -2);
        }
        return (UploadMimeTypes::FILE_EXTENSIONS[$type] ?? self::canonicalMimeType($type)) === $canonical;
    }

    /**
     * Whether a file of this MIME type is of any of the file types.
     *
     * @param list<string> $types
     */
    public static function matchesAny(array $types, string $mimeType): bool
    {
        foreach ($types as $type) {
            if (self::matches($type, $mimeType)) {
                return true;
            }
        }
        return false;
    }

    /**
     * The setting for a file of this MIME type, among settings by file type: that of the closest
     * type with one (an extension or MIME type, then `image/*`, then `image`), and the largest where
     * two are as close. Null when none applies.
     *
     * @param array<string, ?int> $values
     */
    public static function largest(array $values, string $mimeType): ?int
    {
        $best = null;
        foreach ($values as $type => $value) {
            if ($value !== null && self::matches($type, $mimeType)) {
                $best = max($best ?? [0, 0], [self::specificity($type), $value]);
            }
        }
        return $best[1] ?? null;
    }

    /**
     * The file types of a comma-separated `accept` list, lower-cased.
     *
     * @return list<string>
     */
    public static function parseList(string $accept): array
    {
        return array_values(array_unique(array_filter(
            array_map(self::normalize(...), explode(',', $accept)),
            static fn (string $type) => $type !== '',
        )));
    }

    /** A file type as the API stores it. */
    public static function normalize(string $type): string
    {
        return strtolower(trim($type));
    }

    /** A MIME type lower-cased, without parameters, by its usual name. */
    private static function canonicalMimeType(string $mimeType): string
    {
        $type = self::normalize(explode(';', $mimeType, 2)[0]);
        return UploadMimeTypes::MIME_ALIASES[$type] ?? $type;
    }

    /** The asset type of a canonical MIME type, or null for a website or a type of no asset type. */
    private static function assetType(string $mimeType): ?string
    {
        $family = explode('/', $mimeType, 2)[0];
        if (in_array($family, self::MEDIA_TYPES, true)) {
            return $family;
        }
        if (in_array($mimeType, UploadMimeTypes::DOCUMENTS, true)) {
            return 'multimedia-document';
        }
        if (str_starts_with($mimeType, 'text/html')) {
            return null;
        }
        // What else the API takes, but for the types it rejects by name, is read as text.
        return Values::acceptedUploadMimeType($mimeType) ? 'plaintext-document' : null;
    }

    private static function specificity(string $type): int
    {
        return match (true) {
            in_array($type, self::ASSET_TYPES, true) => 0,
            str_ends_with($type, '/*') => 1,
            default => 2,
        };
    }
}
