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
     * @param ?string $key the unknown field's name, for `validation/unknown-field`
     */
    public function __construct(
        public readonly string $issueCode,
        public readonly string $path,
        public readonly bool $sent,
        public readonly mixed $value = null,
        public readonly ?string $key = null,
        ?string $operation = null,
    ) {
        $issue = self::issueMessage($operation ?? '', $path, $issueCode, $sent, $value, $key);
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
            if (isset(MockValidationMessages::INDEX["$operation $pattern {$this->issueCode}"])) {
                return new self($this->issueCode, $this->path, $this->sent, $this->value, $this->key, $operation);
            }
        }
        return $this;
    }

    /**
     * The API's message for an issue at `$path` (array indexes as numbers, such as `categories.0`)
     * of `$operation`'s request, for the value sent there (`$sent` false when none was) and, for
     * `validation/unknown-field`, the unknown field's name. "Invalid input" when the table has none.
     *
     * @internal
     */
    public static function issueMessage(string $operation, string $path, string $code, bool $sent, mixed $value = null, ?string $key = null): string
    {
        $index = MockValidationMessages::INDEX[$operation . ' ' . self::pattern($path) . ' ' . $code] ?? null;
        if ($index === null) {
            return 'Invalid input';
        }
        return strtr(MockValidationMessages::MESSAGES[$index], [
            '{received}' => $sent ? self::receivedType($value) : 'undefined',
            '{number}' => is_float($value) && is_finite($value) && floor($value) !== $value ? 'int' : 'number',
            '{key}' => $key ?? '',
        ]);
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
