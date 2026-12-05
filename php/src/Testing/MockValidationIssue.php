<?php

declare(strict_types=1);

namespace CalmLens\Testing;

use CalmLens\CalmLensException;
use CalmLens\ErrorCodes;

/**
 * A request field the mock's schema checks refuse, as `validation/invalid-request` with HTTP 400.
 * The checks don't know which SDK operation they answer, so the mock completes the message with
 * the API's wording for that operation (`forOperations`) when it answers the request.
 *
 * @internal
 */
final class MockValidationIssue extends CalmLensException
{
    /**
     * @param string $issueCode the issue's code, such as `validation/too-big`
     * @param string $path the field, `.`-separated with array indexes as numbers; empty for the whole request
     * @param bool $sent whether the request sent a value at `$path`
     * @param mixed $value the value sent at `$path`, as the API read it
     * @param ?string $key the unknown field's name for `validation/unknown-field`, or the field a
     *     message names, such as a sort field listed twice
     * @param ?string $variant the reason, when the API words it apart, such as `too-long`
     */
    public function __construct(
        public readonly string $issueCode,
        public readonly string $path,
        public readonly bool $sent,
        public readonly mixed $value = null,
        public readonly ?string $key = null,
        ?string $operation = null,
        public readonly ?string $variant = null,
    ) {
        $issue = self::issueMessage($operation ?? '', $path, $issueCode, $sent, $value, $key, $variant);
        parent::__construct(ErrorCodes::VALIDATION_INVALID_REQUEST, $path === '' ? $issue : "$path: $issue", 400,
            ['issues' => [['path' => $path, 'message' => $issue, 'code' => $issueCode]]]);
    }

    /**
     * This issue with the API's message for the first of `$operations` (the SDK operations the
     * request answers, as JavaScript method paths) the table has it for.
     *
     * @param list<string> $operations
     */
    public function forOperations(array $operations): self
    {
        $pattern = self::pattern($this->path);
        foreach ($operations as $operation) {
            // Classifying sends the same request as creating an asset, which the table lists it under.
            $operation = in_array($operation, ['assets.classify', 'text.classify'], true) ? 'assets.create' : $operation;
            if (isset(MockValidationMessages::INDEX["$operation $pattern {$this->issueCode}"])
                || isset(MockValidationMessages::INDEX["$operation $pattern {$this->issueCode} {$this->variant}"])) {
                return new self($this->issueCode, $this->path, $this->sent, $this->value, $this->key, $operation, $this->variant);
            }
        }
        return $this;
    }

    /**
     * The API's message for an issue at `$path` (array indexes as numbers, such as `categories.0`)
     * of `$operation`'s request, for the value sent there (`$sent` false when none was) and, for
     * `validation/unknown-field`, the unknown field's name (or the field a message names). With a
     * `$variant`, the reason the API words apart (such as `too-long`), its own message comes first.
     * A field the API reads with `z.coerce.number()` (`MockValidationMessages::COERCED`) reports the
     * value as that reads it. "Invalid input" when the table has none.
     *
     * @internal
     */
    public static function issueMessage(string $operation, string $path, string $code, bool $sent, mixed $value = null, ?string $key = null,
        ?string $variant = null): string
    {
        $field = $operation . ' ' . self::pattern($path);
        $index = ($variant === null ? null : MockValidationMessages::INDEX["$field $code $variant"] ?? null)
            ?? MockValidationMessages::INDEX["$field $code"] ?? null;
        if ($index === null) {
            return 'Invalid input';
        }
        if ($sent && in_array($field, MockValidationMessages::COERCED, true)) {
            $value = self::coerced($value);
        }
        return strtr(MockValidationMessages::MESSAGES[$index], [
            '{received}' => $sent ? self::receivedType($value) : 'undefined',
            '{number}' => is_float($value) && is_finite($value) && floor($value) !== $value ? 'int' : 'number',
            '{key}' => $key ?? '',
        ]);
    }

    /**
     * A value as `z.coerce.number()` reads it, with JavaScript's `Number`: a string as a number
     * (blank is 0; anything that isn't one NaN), true 1, false and null 0, a number as it is and
     * anything else NaN.
     *
     * @internal
     */
    public static function coerced(mixed $value): int|float
    {
        if (is_string($value)) {
            $text = trim($value, " \t\n\r\v\f");
            return match (true) {
                $text === '' => 0,
                (bool) preg_match('/^0x[0-9a-f]+$/iD', $text) => hexdec(substr($text, 2)),
                (bool) preg_match('/^0b[01]+$/iD', $text) => bindec(substr($text, 2)),
                (bool) preg_match('/^0o[0-7]+$/iD', $text) => octdec(substr($text, 2)),
                (bool) preg_match('/^[+-]?Infinity$/D', $text) => str_starts_with($text, '-') ? -INF : INF,
                (bool) preg_match('/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/iD', $text) => (float) $text,
                default => NAN,
            };
        }
        return match (true) {
            is_int($value), is_float($value) => $value,
            $value === true => 1,
            $value === false, $value === null => 0,
            default => NAN,
        };
    }

    /** The field with each array index as `*`, as the table names it. */
    private static function pattern(string $path): string
    {
        if ($path === '') {
            return '';
        }
        return implode('.', array_map(fn (string $segment) => preg_match('/^\d+$/D', $segment) ? '*' : $segment, explode('.', $path)));
    }

    /** zod's name for the type of a JSON value. */
    private static function receivedType(mixed $value): string
    {
        return match (true) {
            $value === null => 'null',
            is_bool($value) => 'boolean',
            is_float($value) && is_nan($value) => 'NaN',
            is_int($value), is_float($value) => 'number',
            is_string($value) => 'string',
            is_array($value) => array_is_list($value) ? 'array' : 'object',
            default => 'object',
        };
    }
}
