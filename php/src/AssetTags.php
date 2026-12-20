<?php

declare(strict_types=1);

namespace CalmLens;

/** @template T of string|int|null */
class AssetTags
{
    /** @internal */
    public function __construct(protected readonly string $name) {}

    protected static function encode(string|int|null $value): string
    {
        if ($value === null) return 'null';
        return is_string($value) ? '"' . addcslashes($value, '"\\') . '"' : (string) $value;
    }

    /**
     * @param T $first
     * @param T ...$rest
     */
    public function oneOf(string|int|null $first, string|int|null ...$rest): string
    {
        return $this->name . '=in=(' . implode(',', array_map(self::encode(...), [$first, ...$rest])) . ')';
    }

    /**
     * @param T $first
     * @param T ...$rest
     */
    public function noneOf(string|int|null $first, string|int|null ...$rest): string
    {
        return $this->name . '=out=(' . implode(',', array_map(self::encode(...), [$first, ...$rest])) . ')';
    }
}
