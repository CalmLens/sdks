<?php

declare(strict_types=1);

namespace CalmLens;

/**
 * The HTTP response behind a result: its `status`, `headers` and `requestId` (the `X-Request-Id`
 * header; include it when contacting support), and the `idempotencyKey` the request carried. `$asset->getLastResponse()` returns the one an
 * object came from, and `ServerClient::request()` returns one with its raw `body`, which `json()`
 * decodes.
 */
final class ApiResponse
{
    /** @param array<string, list<string>> $headers */
    public function __construct(
        public readonly int $status,
        public readonly array $headers,
        public readonly ?string $requestId,
        /** The response body as received, from `ServerClient::request()`; null for other results. */
        public readonly ?string $body = null,
        public readonly ?string $idempotencyKey = null,
    ) {}

    /** A response header by case-insensitive name, its values joined with `, `, or null. */
    public function header(string $name): ?string
    {
        foreach ($this->headers as $key => $values) {
            if (strcasecmp((string) $key, $name) === 0) {
                return implode(', ', (array) $values);
            }
        }
        return null;
    }

    /**
     * The `body` decoded as JSON, objects as arrays, or null for an empty body. A body that isn't
     * JSON, such as a `text/plain` answer, throws `InvalidResponseException` with
     * `sdk/invalid-response`; read `body` for it instead.
     */
    public function json(): mixed
    {
        if ($this->body === null || $this->body === '') {
            return null;
        }
        try {
            return json_decode($this->body, true, 512, JSON_THROW_ON_ERROR);
        } catch (\JsonException $error) {
            throw CalmLensException::create('sdk/invalid-response', "Invalid JSON response (HTTP {$this->status})", $this->status,
                headers: $this->headers, previous: $error, requestId: $this->requestId);
        }
    }
}
