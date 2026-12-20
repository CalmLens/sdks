<?php

declare(strict_types=1);

namespace CalmLens;

/**
 * @template T of string|int|null
 * @extends AssetTags<T>
 */
final class AssetField extends AssetTags
{
    /** @param T $value */
    public function eq(string|int|null $value): string
    {
        return $this->name . '==' . self::encode($value);
    }

    /** @param T $value */
    public function ne(string|int|null $value): string
    {
        return $this->name . '!=' . self::encode($value);
    }

    /** @param T $value */
    public function lt(string|int|null $value): string
    {
        return $this->name . '<' . self::encode($value);
    }

    /** @param T $value */
    public function lte(string|int|null $value): string
    {
        return $this->name . '<=' . self::encode($value);
    }

    /** @param T $value */
    public function gt(string|int|null $value): string
    {
        return $this->name . '>' . self::encode($value);
    }

    /** @param T $value */
    public function gte(string|int|null $value): string
    {
        return $this->name . '>=' . self::encode($value);
    }

}
