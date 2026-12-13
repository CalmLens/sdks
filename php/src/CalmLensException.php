<?php

declare(strict_types=1);

namespace CalmLens;

/**
 * Base class of every error the SDK raises. Catch it to handle any CalmLens failure, or catch a
 * subclass from `CalmLens\Exception` (`NotFoundException`, `RateLimitException`,
 * `TimeoutException`, `InvalidArgumentException` and so on). Compare `errorCode` with the
 * constants in `ErrorCodes` and `SdkErrorCodes`, never with the message.
 */
class CalmLensException extends \RuntimeException implements Exception\ExceptionInterface
{
    /**
     * The request ID: the `X-Request-Id` response header, or the error body's `requestId` without
     * it. Include it when contacting support.
     */
    public readonly ?string $requestId;

    /** How long the attempt that raised this took, in milliseconds; null until the client records it. */
    private ?float $attemptDurationMs = null;
    private ?string $idempotencyKey = null;
    private ?string $externalId = null;

    /** The most of an error response's body an exception keeps, in bytes. */
    public const BODY_LIMIT = 16384;

    /**
     * @param array $details the API error's `details` object, such as validation issues; empty for transport errors.
     * @param array<string, list<string>|string> $headers response headers (empty without a response).
     * @param ?string $body the error response's body as received, at most `BODY_LIMIT` bytes, such as
     *   a proxy's HTML page; null without a response.
     */
    public function __construct(
        public readonly string $errorCode,
        string $message = '',
        public readonly ?int $status = null,
        public readonly array $details = [],
        public readonly array $headers = [],
        ?\Throwable $previous = null,
        ?string $requestId = null,
        public readonly ?string $body = null,
        public readonly ?string $traceId = null,
    ) {
        parent::__construct($message ?: $errorCode, 0, $previous);
        $this->requestId = $requestId ?? $this->header('x-request-id');
    }

    /**
     * Builds the most specific exception class for a code and HTTP status: an `ApiException`
     * subclass for error statuses, otherwise one chosen by the SDK code.
     */
    public static function create(string $errorCode, string $message = '', ?int $status = null, array $details = [],
        array $headers = [], ?\Throwable $previous = null, ?string $requestId = null, ?string $body = null, ?string $traceId = null): self
    {
        $class = match (true) {
            $status !== null && $status >= 400 => match (true) {
                $status === 400 => Exception\BadRequestException::class,
                $status === 401 => Exception\AuthenticationException::class,
                $status === 403 => Exception\PermissionDeniedException::class,
                $status === 404 => Exception\NotFoundException::class,
                $status === 409 => Exception\ConflictException::class,
                $status === 413 => Exception\PayloadTooLargeException::class,
                $status === 422 => Exception\UnprocessableEntityException::class,
                $status === 429 => Exception\RateLimitException::class,
                $status >= 500 => Exception\ServerException::class,
                default => Exception\ApiException::class,
            },
            // An error response without a CalmLens code, raised before its status was known (a redirect).
            $errorCode === SdkErrorCodes::HTTP_ERROR => Exception\ApiException::class,
            $errorCode === SdkErrorCodes::TIMEOUT => Exception\TimeoutException::class,
            $errorCode === 'sdk/cancelled' => Exception\CancelledException::class,
            $errorCode === SdkErrorCodes::TRANSPORT_ERROR => Exception\ConnectionException::class,
            in_array($errorCode, [SdkErrorCodes::INVALID_RESPONSE, SdkErrorCodes::RESPONSE_TOO_LARGE], true) => Exception\InvalidResponseException::class,
            $errorCode === SdkErrorCodes::INVALID_CONFIG => Exception\ConfigurationException::class,
            in_array($errorCode, [SdkErrorCodes::INVALID_WEBHOOK_SIGNATURE, SdkErrorCodes::INVALID_WEBHOOK_PAYLOAD], true) => Exception\WebhookVerificationException::class,
            default => Exception\InvalidArgumentException::class,
        };
        return new $class($errorCode, $message, $status, $details, $headers, $previous, $requestId, $body, $traceId);
    }

    /** A response header by case-insensitive name, or null. */
    public function header(string $name): ?string
    {
        foreach ($this->headers as $key => $value) {
            if (strcasecmp((string) $key, $name) === 0) {
                $value = is_array($value) ? ($value[0] ?? null) : $value;
                return is_string($value) ? $value : null;
            }
        }
        return null;
    }

    /**
     * The server's own time on the failed attempt, from its `Server-Timing` header: `totalMs` (the
     * whole handler), its named `phases` in milliseconds and `cold` (the request was a new server
     * instance's first). Null without a response (a timeout or connection failure) or the header.
     *
     * @return ?array{totalMs: float, phases: array<string, float>, cold: bool}
     */
    public function serverTiming(): ?array
    {
        $values = [];
        foreach ($this->headers as $key => $value) {
            if (strcasecmp((string) $key, 'server-timing') === 0) {
                array_push($values, ...array_values(array_filter((array) $value, 'is_string')));
            }
        }
        return Internal\ServerTiming::parse($values);
    }

    /**
     * The failed attempt's time outside CalmLens, in milliseconds: its duration less
     * `serverTiming()`'s total (never below 0), spent on the network, TLS, sending the request body
     * and the caller's own machine. Null when there is no server timing.
     */
    public function clientOverheadMs(): ?float
    {
        return $this->attemptDurationMs === null ? null
            : Internal\ServerTiming::clientOverheadMs($this->serverTiming(), $this->attemptDurationMs);
    }

    /**
     * The `Idempotency-Key` the failed write sent, the one given in the request options or the one
     * the client generated; null for a read or an error raised before sending. Retry the write with
     * it (`['idempotencyKey' => $error->idempotencyKey()]`) to replay its result rather than repeat
     * it, such as after a timeout.
     */
    public function idempotencyKey(): ?string
    {
        return $this->idempotencyKey;
    }

    /**
     * The `externalId` of the upload that failed, when it had one: after a timeout, look the asset
     * up with `assets->retrieveByExternalId` to see whether CalmLens received it.
     */
    public function externalId(): ?string
    {
        return $this->externalId;
    }

    /** Records the request this error came from; the first value recorded is kept. @internal */
    public function recordRequest(?string $idempotencyKey = null, ?string $externalId = null): void
    {
        $this->idempotencyKey ??= $idempotencyKey;
        $this->externalId ??= $externalId;
    }

    /** Records how long the attempt that raised this took, in milliseconds. @internal */
    public function recordAttemptDuration(float $durationMs): void
    {
        $this->attemptDurationMs = $durationMs;
    }

    /**
     * Seconds to wait before retrying, from the `Retry-After` header (whole seconds or an HTTP
     * date, rounded up), or null.
     */
    public function retryAfter(): ?float
    {
        $seconds = Internal\Session::retryAfter($this->header('retry-after'));
        return $seconds === null ? null : (float) $seconds;
    }

    /**
     * True when the SDK raised this exception itself, with no HTTP response: before sending (an
     * invalid argument or option, or content it checks first, such as `upload/unsupported-type`),
     * or because no response arrived (a timeout or a connection failure). The code is the one the
     * API would use; `status` and `requestId` are null, so branch on `errorCode`.
     */
    public function isLocal(): bool
    {
        return $this->status === null;
    }

    /** True when the resource does not exist. */
    public function isNotFound(): bool
    {
        return $this->status === 404 || str_ends_with($this->errorCode, '/not-found');
    }

    /**
     * True when repeating the same request may succeed: connection failures, timeouts,
     * throttling (429), 500, 502, 503, 504 and `idempotency/request-in-progress`. Repeat a write only
     * with the same idempotency key.
     */
    public function isRetryable(): bool
    {
        return in_array($this->status, [429, 500, 502, 503, 504], true)
            || in_array($this->errorCode, [SdkErrorCodes::TIMEOUT, SdkErrorCodes::TRANSPORT_ERROR, ErrorCodes::IDEMPOTENCY_REQUEST_IN_PROGRESS], true);
    }
}
