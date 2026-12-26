<?php

declare(strict_types=1);

namespace CalmLens\Internal;

use CalmLens\ApiResponse;
use CalmLens\CalmLensException;
use CalmLens\ErrorCodes;
use CalmLens\Version;
use GuzzleHttp\Psr7\Request;
use Http\Discovery\Exception\NotFoundException;
use Http\Discovery\Psr18ClientDiscovery;
use Psr\Http\Client\ClientExceptionInterface;
use Psr\Http\Client\ClientInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\StreamInterface;
use Psr\Log\LoggerInterface;

/** @internal */
final class Session
{
    /** Retry backoff before retry n (0-based): d = min(max, base * 2^n), waiting d/2 plus up to d/2 more. */
    public const RETRY_BASE_DELAY_MS = 500;
    public const RETRY_MAX_DELAY_MS = 8000;
    /** A `Retry-After` longer than this is returned to the caller instead of waited out. */
    public const RETRY_AFTER_MAX_MS = 60000;
    /**
     * Seconds beyond its `waitTimeout` that a request the API may hold waits for its answer,
     * whatever the client's timeout.
     */
    public const HELD_RESPONSE_TIMEOUT_MARGIN = 10;
    private const RETRYABLE_STATUSES = [429, 500, 502, 503, 504];

    private ClientInterface $http;
    /** Sleeps for a number of seconds; replaced by the mock so waits take no real time. */
    public \Closure $sleep;
    /** Monotonic seconds; replaced by the mock together with `sleep`. */
    public \Closure $clock;
    /** Unix milliseconds that signed asset URLs expire by; replaced by the mock with its own clock. */
    public \Closure $wallClock;
    /** Content larger than this that the client can read again is uploaded in parts of this size. */
    public int $partSizeBytes = 8 * 1024 * 1024;
    /** @var array<string, array> The lenses `lenses->ensure` saw, by definition, so an unchanged one sends nothing. */
    public array $ensuredLenses = [];
    /** The most lens definitions the cache keeps; the oldest go first. */
    public const MAX_ENSURED_LENSES = 1000;
    /**
     * @var array<string, true> The caller's idempotency keys of uploads sent in parts that this
     * client started and that didn't finish, so a repeated call with one checks what the API
     * stored before sending; the most recent `MAX_INTERRUPTED_UPLOADS`.
     */
    private array $interruptedUploads = [];
    /** The most interrupted upload keys the client remembers; the oldest go first. */
    public const MAX_INTERRUPTED_UPLOADS = 1000;
    /** The response the last API request ended with, for `getLastResponse()`. */
    public ?ApiResponse $lastResponse = null;
    /** The operation being sent, such as `assets.retrieve`, for attempt events and logs; null for a raw request. */
    public ?string $operation = null;
    /**
     * The PHP name of each request option in the contract's `OptionKeys::REQUEST_OPTIONS`: `timeout`
     * is in seconds, like the client's, and `signal` has none, as a call runs in its caller's
     * thread and can't be cancelled while it runs.
     */
    private const CONTRACT_REQUEST_OPTIONS = ['deadlineMs' => 'deadlineMs', 'extraBody' => 'extraBody', 'extraQuery' => 'extraQuery',
        'headers' => 'headers', 'idempotencyKey' => 'idempotencyKey', 'maxRetries' => 'maxRetries', 'signal' => null, 'timeoutMs' => 'timeout'];
    /** The request options this SDK takes besides the contract's: the connection, upload and response size limits. */
    private const NATIVE_REQUEST_OPTIONS = ['connectTimeout', 'uploadTimeout', 'maxResponseBytes'];
    /** The request option key under which a call carries its `CallDeadline`, once `deadlineMs` has started it. */
    public const DEADLINE = '@deadline';
    /** The shortest attempt timeout, in seconds: Guzzle's cURL handler refuses a shorter one, so less time left is a timeout. */
    private const MIN_ATTEMPT_SECONDS = 0.001;
    /** @var ?list<string> */
    private static ?array $requestOptions = null;
    /** Headers the SDK sets itself, which `headers` can't replace. */
    private const PROTECTED_HEADERS = ['x-api-key', 'authorization', 'user-agent', 'idempotency-key', 'content-type', 'content-length',
        'accept', 'host', 'x-calmlens-client', 'x-calmlens-upload'];
    private string $userAgent;
    /** @var \WeakMap<\Fiber, true> The fibers `together` runs, whose requests are sent at once. */
    private \WeakMap $together;

    public function __construct(
        #[\SensitiveParameter] private string $apiKey,
        public readonly string $projectId,
        public readonly string $baseUrl,
        public readonly string $cdnBaseUrl,
        private array $defaults,
        ?ClientInterface $http = null,
        ?string $appInfo = null,
        private ?LoggerInterface $logger = null,
        private ?\Closure $onAttempt = null,
    ) {
        $this->together = new \WeakMap();
        $this->userAgent = Version::userAgent() . ($appInfo === null ? '' : " $appInfo");
        $level = strtolower((string) getenv('CALMLENS_LOG'));
        if ($this->logger === null && in_array($level, ['info', 'debug'], true)) {
            $this->logger = new StderrLogger($level);
        }
        try {
            $this->http = self::withoutRedirects($http ?? Psr18ClientDiscovery::find());
        } catch (NotFoundException $error) {
            throw CalmLensException::create('sdk/invalid-config', 'No PSR-18 HTTP client is installed: pass httpClient, or install one such as guzzlehttp/guzzle', previous: $error);
        }
        $this->sleep = static function (float $seconds): void { usleep((int) round($seconds * 1_000_000)); };
        $this->clock = static fn (): float => hrtime(true) / 1e9;
        $this->wallClock = static fn (): int => (int) floor(microtime(true) * 1000);
        self::validateOptions($defaults, 'sdk/invalid-config');
    }

    public function __debugInfo(): array { return ['projectId' => $this->projectId]; }

    /** Caches a lens definition `lenses->ensure` saw, dropping the oldest beyond `MAX_ENSURED_LENSES`. */
    public function rememberLens(string $key, array $lens): void
    {
        unset($this->ensuredLenses[$key]);
        $this->ensuredLenses[$key] = $lens;
        if (count($this->ensuredLenses) > self::MAX_ENSURED_LENSES) {
            array_shift($this->ensuredLenses);
        }
    }
    /** Remembers an upload in parts under the caller's `$key` that didn't finish. */
    public function rememberInterruptedUpload(string $key): void
    {
        unset($this->interruptedUploads[$key]);
        $this->interruptedUploads[$key] = true;
        if (count($this->interruptedUploads) > self::MAX_INTERRUPTED_UPLOADS) {
            // Not array_shift: it renumbers integer keys, as PHP stores a key such as "42".
            unset($this->interruptedUploads[array_key_first($this->interruptedUploads)]);
        }
    }

    /** Forgets `$key`'s interrupted upload, once a call with it finished. */
    public function forgetInterruptedUpload(string $key): void
    {
        unset($this->interruptedUploads[$key]);
    }

    /** Whether an upload in parts this client started under `$key` didn't finish. */
    public function wasInterrupted(string $key): bool
    {
        return isset($this->interruptedUploads[$key]);
    }

    public function project(string $path): string { return '/projects/' . Values::segment($this->projectId) . '/' . $path; }

    /**
     * The request options every method takes: the contract's (`OptionKeys::REQUEST_OPTIONS`) by
     * their PHP names, and this SDK's own. A contract option without a PHP name here fails, so a
     * new one can't be missed.
     *
     * @return list<string>
     */
    public static function requestOptions(): array
    {
        return self::$requestOptions ??= [...array_values(array_filter(array_map(function (string $key): ?string {
            if (!array_key_exists($key, self::CONTRACT_REQUEST_OPTIONS)) {
                throw new \LogicException("The request option $key has no PHP name");
            }
            return self::CONTRACT_REQUEST_OPTIONS[$key];
        }, OptionKeys::REQUEST_OPTIONS))), ...self::NATIVE_REQUEST_OPTIONS];
    }

    /**
     * Starts a call's `deadlineMs`: it becomes a `CallDeadline` at now plus its milliseconds, which
     * the call's requests and the calls nested in it keep. Options that already carry one keep it,
     * so a nested call never restarts it.
     */
    public function startDeadline(array $options): array
    {
        if (!array_key_exists('deadlineMs', $options)) {
            return $options;
        }
        $milliseconds = $options['deadlineMs'];
        if (!is_int($milliseconds) || $milliseconds <= 0) {
            Values::invalid('deadlineMs must be a positive whole number of milliseconds');
        }
        unset($options['deadlineMs']);
        $at = ($this->clock)() + $milliseconds / 1000;
        $earlier = $options[self::DEADLINE] ?? null;
        $options[self::DEADLINE] = new CallDeadline($earlier instanceof CallDeadline ? min($earlier->at, $at) : $at);
        return $options;
    }

    private static function validateOptions(array $options, string $code = 'sdk/invalid-argument'): void
    {
        if ($code === 'sdk/invalid-argument') {
            $known = self::requestOptions();
            $unknown = array_diff(array_map('strval', array_keys($options)), [...$known, self::DEADLINE]);
            if ($unknown !== []) {
                Values::invalid('Unknown request option' . (count($unknown) > 1 ? 's' : '') . ': ' . implode(', ', $unknown)
                    . '; request options are ' . implode(', ', $known));
            }
            if (array_key_exists(self::DEADLINE, $options) && !$options[self::DEADLINE] instanceof CallDeadline) {
                Values::invalid('Pass deadlineMs to set a call\'s deadline');
            }
            foreach (['headers', 'extraQuery', 'extraBody'] as $key) {
                if (isset($options[$key]) && (!is_array($options[$key]) || ($options[$key] !== [] && array_is_list($options[$key])))) {
                    Values::invalid("$key must be an array keyed by name");
                }
            }
            foreach ($options['headers'] ?? [] as $name => $value) {
                if (!is_string($value) || !preg_match('/^[!#$%&\'*+.^_`|~0-9A-Za-z-]+$/D', (string) $name) || preg_match('/[\r\n]/', $value)) {
                    Values::invalid('Every header needs a token name and a single-line string value');
                }
                if (in_array(strtolower((string) $name), self::PROTECTED_HEADERS, true)) {
                    Values::invalid("The SDK sets the $name header itself");
                }
            }
        }
        foreach (['timeout', 'connectTimeout', 'uploadTimeout'] as $key) {
            if (isset($options[$key]) && ((!is_int($options[$key]) && !is_float($options[$key])) || !is_finite((float) $options[$key]) || $options[$key] <= 0)) {
                Values::invalid("$key must be a positive number of seconds", $code);
            }
        }
        if (array_key_exists('maxRetries', $options) && (!is_int($options['maxRetries']) || $options['maxRetries'] < 0)) {
            Values::invalid('maxRetries must be a non-negative integer', $code);
        }
        if (array_key_exists('maxResponseBytes', $options) && (!is_int($options['maxResponseBytes']) || $options['maxResponseBytes'] < 1)) {
            Values::invalid('maxResponseBytes must be a positive integer', $code);
        }
        if (isset($options['idempotencyKey']) && !is_string($options['idempotencyKey'])) {
            Values::invalid('An idempotency key must be a string', $code);
        }
    }

    /**
     * Sends an API request and returns its decoded JSON body (null for an empty delete). `$upload`
     * marks a binary upload, whose deadline is `uploadTimeout` (none unless set). `$holdSeconds` is
     * how long the API may hold the answer: each attempt waits at least that plus
     * `HELD_RESPONSE_TIMEOUT_MARGIN`. `$unparsed` returns a successful response's body as received,
     * JSON or not, for `ServerClient::request()`.
     */
    public function request(string $method, string $path, array $query = [], mixed $body = null,
        ?StreamInterface $raw = null, array $headers = [], bool $idempotent = false, array $options = [], bool $upload = false, ?float $deadline = null,
        ?int $holdSeconds = null, bool $unparsed = false): mixed
    {
        self::validateOptions($options);
        $options = $this->startDeadline($options);
        $url = $this->baseUrl . $path;
        $params = Values::query(($options['extraQuery'] ?? []) + $query);
        if ($params !== '') {
            $url .= '?' . $params;
        }
        $headers = ($options['headers'] ?? []) + $headers;
        $headers['Accept'] = 'application/json';
        if (isset($options['extraBody'])) {
            if (!is_array($body) && !$body instanceof \stdClass) {
                Values::invalid('extraBody needs a request with a JSON object body');
            }
            $body = (object) ($options['extraBody'] + (array) $body);
        }
        if ($body !== null) {
            $raw = \GuzzleHttp\Psr7\Utils::streamFor(Values::json($body));
            $headers['Content-Type'] = 'application/json';
        }
        if ($raw !== null && $raw->getSize() !== null) {
            $headers['Content-Length'] = (string) $raw->getSize();
        }
        if ($idempotent || isset($options['idempotencyKey'])) {
            $headers['Idempotency-Key'] = self::idempotencyKey($options['idempotencyKey'] ?? Values::uuid());
        }
        $settings = $options + $this->defaults;
        if ($upload) {
            $settings['timeout'] = $options['uploadTimeout'] ?? $options['timeout'] ?? $this->defaults['uploadTimeout'] ?? null;
        }
        if ($holdSeconds !== null && $settings['timeout'] !== null) {
            // The API may hold the answer for up to $holdSeconds: wait at least that long and the margin.
            $settings['timeout'] = max($settings['timeout'], $holdSeconds + self::HELD_RESPONSE_TIMEOUT_MARGIN);
        }
        try {
            $response = $this->execute($method, $url, $headers, $raw, $settings, deadline: $deadline);
        } catch (CalmLensException $error) {
            $error->recordRequest(idempotencyKey: $headers['Idempotency-Key'] ?? null);
            throw $error;
        }
        $status = $response->getStatusCode();
        $bytes = $this->readBounded($response, $settings['maxResponseBytes']);
        $this->lastResponse = self::apiResponse($response, $unparsed ? $bytes : null, $headers['Idempotency-Key'] ?? null);
        if ($unparsed) {
            return $bytes;
        }
        if ($bytes === '' && ($status === 204 || $method === 'DELETE')) {
            return null;
        }
        try {
            $data = json_decode($bytes, true, 512, JSON_THROW_ON_ERROR);
            if (!is_array($data)) {
                throw new \JsonException('Expected an object or array');
            }
            return $data;
        } catch (\JsonException $error) {
            throw $this->responseError('sdk/invalid-response', "Invalid JSON response (HTTP $status)", $response, $error);
        }
    }

    /** A CDN request: the deadline ends when the headers arrive and non-2xx responses are returned. */
    public function cdn(string $method, string $url, array $headers, array $options): ResponseInterface
    {
        self::validateOptions($options);
        $options = $this->startDeadline($options);
        $headers = ($options['headers'] ?? []) + $headers;
        return $this->execute($method, $url, $headers, null, $options + $this->defaults, true);
    }

    /**
     * A CDN GET of JSON without the API key, as a browser would send it, retried like other reads.
     * A non-2xx response throws the CDN's error; a body that isn't a JSON object fails with
     * `sdk/invalid-response`.
     */
    public function cdnJson(string $url, array $options): array
    {
        self::validateOptions($options);
        $options = $this->startDeadline($options);
        $settings = $options + $this->defaults;
        $response = $this->execute('GET', $url, ['Accept' => 'application/json'], null, $settings, true, false);
        $status = $response->getStatusCode();
        if ($status < 200 || $status >= 300) {
            throw $this->apiError($response, $settings['maxResponseBytes']);
        }
        $data = json_decode($this->readBounded($response, $settings['maxResponseBytes']), true);
        if (!is_array($data) || array_is_list($data)) {
            throw $this->responseError('sdk/invalid-response', "Invalid JSON response (HTTP $status)", $response);
        }
        $this->lastResponse = self::apiResponse($response);
        return $data;
    }

    /** `Retry-After` in seconds (whole seconds or an HTTP date; 0 retries at once), or null. */
    /**
     * `$key`, refused before sending when the API would refuse it, with the API's code
     * (`idempotency/invalid-key`): it takes 1 to 255 printable ASCII characters once HTTP has
     * trimmed spaces and tabs at either end.
     */
    private static function idempotencyKey(string $key): string
    {
        if (preg_match('/\A[\x20-\x7e]{1,255}\z/', trim($key, " \t")) !== 1) {
            Values::invalid(
                'An idempotency key must be 1 to 255 printable ASCII characters, such as a UUID.',
                ErrorCodes::IDEMPOTENCY_INVALID_KEY,
            );
        }
        return $key;
    }

    public static function retryAfter(?string $value): ?int
    {
        $value = trim((string) $value);
        if ($value === '') {
            return null;
        }
        if (preg_match('/^\d+$/D', $value)) {
            return (int) $value;
        }
        $time = strtotime($value);
        return $time === false ? null : max(0, (int) ceil($time - microtime(true)));
    }

    /** Exponential backoff with jitter, in milliseconds: half the delay is fixed, the other half random. */
    public static function retryDelayMs(int $attempt): int
    {
        $delay = min(self::RETRY_MAX_DELAY_MS, self::RETRY_BASE_DELAY_MS * 2 ** min($attempt, 30));
        return (int) round($delay / 2 + mt_rand() / mt_getrandmax() * ($delay / 2));
    }

    /**
     * Whether a transport failure was a timeout: Guzzle 8 names timeouts by class, Guzzle 7 reports
     * cURL's CURLE_OPERATION_TIMEDOUT (28), and the SDK's mocks say so themselves.
     */
    private static function isTimeout(ClientExceptionInterface $error): bool
    {
        foreach (['ConnectTimeoutException', 'NetworkTimeoutException', 'ResponseTimeoutException'] as $class) {
            if (is_a($error, "GuzzleHttp\\Exception\\$class")) {
                return true;
            }
        }
        if ($error instanceof \CalmLens\Testing\MockNetworkException) {
            return $error->timeout;
        }
        return method_exists($error, 'getHandlerContext') && ($error->getHandlerContext()['errno'] ?? null) === 28;
    }

    /**
     * The client with redirects off where it follows them by default, as Symfony HttpClient does:
     * a redirect could send the API key to another origin. Guzzle gets the same per request in
     * send(); other clients must be configured not to follow redirects.
     */
    private static function withoutRedirects(ClientInterface $http): ClientInterface
    {
        // Older Symfony releases' Psr18Client has no withOptions().
        // @phpstan-ignore function.alreadyNarrowedType
        if ($http instanceof \Symfony\Component\HttpClient\Psr18Client && method_exists($http, 'withOptions')) {
            return $http->withOptions(['max_redirects' => 0]);
        }
        return $http;
    }

    /**
     * Sends one attempt. Guzzle gets the attempt's timeouts and never follows redirects or throws for
     * an HTTP status; another PSR-18 client applies the timeouts it was configured with.
     */
    private function send(Request $request, ?float $timeout, float $connectTimeout, bool $stream): ResponseInterface
    {
        if ($this->http instanceof \GuzzleHttp\ClientInterface) {
            $options = [
                'http_errors' => false, 'allow_redirects' => false, 'timeout' => $timeout ?? 0,
                'connect_timeout' => $connectTimeout, 'read_timeout' => $timeout ?? 0, 'stream' => $stream,
            ];
            $fiber = \Fiber::getCurrent();
            if ($fiber !== null && isset($this->together[$fiber])) {
                return \Fiber::suspend($this->http->sendAsync($request, $options));
            }
            return $this->http->send($request, $options);
        }
        return $this->http->sendRequest($request);
    }

    /**
     * Runs `$count` copies of `$work`, whose requests are sent at the same time with Guzzle: while one
     * waits for its response, the others go on. Another PSR-18 client sends one request at a time, so
     * its copies run in turn. `$work` must not throw.
     *
     * @param \Closure(): void $work
     */
    public function together(int $count, \Closure $work): void
    {
        /** @var array<int, \GuzzleHttp\Promise\PromiseInterface> $waiting */
        $waiting = [];
        $follow = static function (int $id, \Fiber $fiber, mixed $promise) use (&$waiting, &$follow): void {
            unset($waiting[$id]);
            if (!$fiber->isTerminated()) {
                $waiting[$id] = $promise->then(
                    static fn (ResponseInterface $response) => $follow($id, $fiber, $fiber->resume($response)),
                    static fn (mixed $reason) => $follow($id, $fiber, $fiber->throw(\GuzzleHttp\Promise\Create::exceptionFor($reason))),
                );
            }
        };
        for ($id = 0; $id < $count; $id++) {
            $fiber = new \Fiber($work);
            $this->together[$fiber] = true;
            $follow($id, $fiber, $fiber->start());
        }
        while ($waiting !== []) {
            // Waiting for one lets Guzzle move every request on, and follows each as it finishes.
            $waiting[array_key_first($waiting)]->wait(false);
        }
    }

    /** `$apiKey` false sends the request without the API key, as a browser loading a CDN URL. */
    private function execute(string $method, string $url, array $headers, ?StreamInterface $body, array $settings, bool $cdn = false, bool $apiKey = true, ?float $deadline = null): ResponseInterface
    {
        foreach ($headers as $key => $_) {
            if (in_array(strtolower((string) $key), ['x-api-key', 'user-agent', 'x-calmlens-client', 'authorization'], true)) {
                unset($headers[$key]);
            }
        }
        if ($apiKey) {
            $headers['X-Api-Key'] = $this->apiKey;
        }
        $headers['User-Agent'] = $this->userAgent;
        $headers['X-CalmLens-Client'] = Version::CLIENT_HEADER;
        // Reads and requests carrying an Idempotency-Key are safe to repeat, unless their body is a one-shot stream.
        $retryable = (in_array($method, ['GET', 'HEAD'], true) || isset($headers['Idempotency-Key']))
            && ($body === null || $body->isSeekable());
        $call = $settings[self::DEADLINE] ?? null;
        for ($attempt = 0; ; $attempt++) {
            $remaining = $this->decisionTimeLeft($deadline);
            if ($call instanceof CallDeadline) {
                // No attempt starts with under a millisecond of the call's deadline left, and each ends by it.
                $left = $call->at - ($this->clock)();
                if ($left < self::MIN_ATTEMPT_SECONDS) {
                    throw CalmLensException::create('sdk/timeout', "The call's deadline passed");
                }
                $remaining = min($remaining ?? INF, $left);
            }
            $attemptTimeout = $remaining === null ? $settings['timeout'] : min($remaining, $settings['timeout'] ?? INF);
            $again = $retryable && $attempt < $settings['maxRetries'];
            $started = hrtime(true);
            try {
                $response = $this->send(new Request($method, $url, $headers, $body), $attemptTimeout,
                    min($settings['connectTimeout'], $remaining ?? INF), $cdn);
            } catch (\InvalidArgumentException $error) {
                throw CalmLensException::create('sdk/invalid-argument', $error->getMessage(), previous: $error);
            } catch (ClientExceptionInterface $error) {
                $timeout = self::isTimeout($error);
                $failure = CalmLensException::create($timeout ? 'sdk/timeout' : 'sdk/transport-error',
                    $timeout ? 'Request timed out' : 'Request failed', previous: $error);
                $delay = $again ? self::retryDelayMs($attempt) : null;
                $delay = $this->inTime($call, $delay) ? $delay : null;
                $this->attempted($method, $url, $cdn, $attempt, null, null, $started, $delay, $failure->errorCode);
                if ($delay === null) {
                    throw $failure;
                }
                $this->wait($delay, $deadline);
                $body?->rewind();
                continue;
            }
            $requestId = $response->hasHeader('X-Request-Id') ? $response->getHeaderLine('X-Request-Id') : null;
            if ($deadline !== null && ($this->clock)() >= $deadline) {
                $response->getBody()->close();
                throw CalmLensException::create('sdk/timeout', 'Decision deadline expired');
            }
            $status = $response->getStatusCode();
            // Redirects are never followed: they could send the API key to another origin.
            if ($status >= 300 && $status < 400 && $response->hasHeader('Location')) {
                throw $this->responseError('sdk/http-error', "Unexpected redirect (HTTP $status)", $response);
            }
            if ($status >= 200 && $status < 300) {
                $this->attempted($method, $url, $cdn, $attempt, $status, $requestId, $started, null, response: $response);
                return $response;
            }
            if ($cdn) {
                // CDN error responses are returned, after retrying the retryable ones.
                $retryAfter = self::retryAfter($response->getHeaderLine('Retry-After'));
                $delay = $retryAfter !== null ? $retryAfter * 1000 : self::retryDelayMs($attempt);
                if (!$again || !in_array($status, self::RETRYABLE_STATUSES, true) || $delay > self::RETRY_AFTER_MAX_MS || !$this->inTime($call, $delay)) {
                    $this->attempted($method, $url, $cdn, $attempt, $status, $requestId, $started, null, response: $response);
                    return $response;
                }
                $this->attempted($method, $url, $cdn, $attempt, $status, $requestId, $started, $delay, response: $response);
                $response->getBody()->close();
                $this->wait($delay);
                continue;
            }
            $error = $this->apiError($response, $settings['maxResponseBytes']);
            $retryAfter = $error->retryAfter();
            $delay = $retryAfter !== null ? (int) ($retryAfter * 1000) : self::retryDelayMs($attempt);
            // A retry whose wait would reach the call's deadline isn't made: the call ends with this error.
            $final = !$again || !$error->isRetryable() || $delay > self::RETRY_AFTER_MAX_MS || !$this->inTime($call, $delay);
            $this->attempted($method, $url, $cdn, $attempt, $status, $requestId, $started, $final ? null : $delay, $error->errorCode,
                $response, $error);
            if ($final) {
                throw $error;
            }
            $this->wait($delay, $deadline);
            $body?->rewind();
        }
    }

    /**
     * Reports one attempt to the `onAttempt` hook and the logger: its operation (null for a raw
     * request), method and URL path, 1-based attempt number, `delayMs` before the next attempt (null
     * for the last one), status and request ID (null without a response), the error code it failed
     * with, its `durationMs`, the server's own time from the response's
     * `Server-Timing` header (`serverTiming`, null without a response or the header) and the rest
     * (`clientOverheadMs`). The path has no query, and a CDN path hides any signed grant (`sig_…`)
     * segment; no header or body is reported. The error the attempt raised records its
     * duration.
     */
    private function attempted(string $method, string $url, bool $cdn, int $attempt, ?int $status, ?string $requestId,
        int|float $started, ?int $delay, ?string $errorCode = null, ?ResponseInterface $response = null,
        ?CalmLensException $error = null): void
    {
        $duration = round((hrtime(true) - $started) / 1e6, 3);
        $error?->recordAttemptDuration($duration);
        if ($this->onAttempt === null && $this->logger === null) {
            return;
        }
        $timing = $response === null ? null : ServerTiming::parse($response->getHeader('Server-Timing'));
        $overhead = ServerTiming::clientOverheadMs($timing, $duration);
        $path = (string) parse_url($url, PHP_URL_PATH);
        if ($cdn) {
            $path = preg_replace('#/sig_[^/]*#', '/[redacted]', $path) ?? '[redacted]';
        }
        $event = ['operation' => $this->operation, 'method' => $method, 'path' => $path, 'attempt' => $attempt + 1,
            'delayMs' => $delay, 'status' => $status, 'requestId' => $requestId, 'errorCode' => $errorCode,
            'durationMs' => $duration, 'serverTiming' => $timing, 'clientOverheadMs' => $overhead];
        if ($this->onAttempt !== null) {
            ($this->onAttempt)($event);
        }
        if ($this->logger !== null) {
            $outcome = $status === null ? ($errorCode ?? 'failed') : (string) $status;
            $message = ($event['operation'] ?? 'request') . ": $method $path $outcome in {$duration}ms"
                . ($timing === null ? '' : ' (' . ServerTiming::summary($timing, (float) $overhead) . ')')
                . ($requestId === null ? '' : " req $requestId");
            $context = array_filter($event, fn ($value) => $value !== null);
            // A retried attempt is detail; the attempt a call ends with is the call's outcome.
            if ($delay !== null) {
                $this->logger->debug("$message; retrying in {$delay}ms", $context);
            } else {
                $this->logger->info($message, $context);
            }
        }
    }

    /** The response behind a result: its status, headers and request ID, and for a raw request its body. */
    private static function apiResponse(ResponseInterface $response, ?string $body = null, ?string $idempotencyKey = null): ApiResponse
    {
        return new ApiResponse($response->getStatusCode(), $response->getHeaders(),
            $response->hasHeader('X-Request-Id') ? $response->getHeaderLine('X-Request-Id') : null, $body, $idempotencyKey);
    }

    private function decisionTimeLeft(?float $deadline): ?float
    {
        if ($deadline === null) {
            return null;
        }
        $remaining = $deadline - ($this->clock)();
        if ($remaining < self::MIN_ATTEMPT_SECONDS) {
            throw CalmLensException::create('sdk/timeout', 'Decision deadline expired');
        }
        return $remaining;
    }

    /** Whether a retry after `$milliseconds` would start before the call's deadline (always, without one). */
    private function inTime(mixed $call, ?int $milliseconds): bool
    {
        return !$call instanceof CallDeadline || $milliseconds === null || ($this->clock)() + $milliseconds / 1000 < $call->at;
    }

    private function wait(int $milliseconds, ?float $deadline = null): void
    {
        ($this->sleep)(min($milliseconds / 1000, $this->decisionTimeLeft($deadline) ?? INF));
    }

    /** Reads at most `$limit` bytes, failing with `sdk/response-too-large` beyond that, or for a larger declared length. */
    private function readBounded(ResponseInterface $response, int $limit): string
    {
        $declared = $response->getHeaderLine('Content-Length');
        if (preg_match('/^\d+$/D', $declared) && (int) $declared > $limit) {
            $response->getBody()->close();
            throw $this->responseError('sdk/response-too-large', "Response body exceeds $limit bytes", $response, retryAfter: false);
        }
        $stream = $response->getBody();
        $bytes = '';
        try {
            while (!$stream->eof() && strlen($bytes) <= $limit) {
                $chunk = $stream->read(min(8192, $limit + 1 - strlen($bytes)));
                if ($chunk === '' && !$stream->eof()) {
                    throw CalmLensException::create('sdk/transport-error', 'Response body stopped before EOF');
                }
                $bytes .= $chunk;
            }
        } catch (\RuntimeException $error) {
            if ($error instanceof CalmLensException) {
                throw $error;
            }
            throw CalmLensException::create('sdk/transport-error', 'Reading the response failed', previous: $error);
        }
        if (strlen($bytes) > $limit) {
            throw $this->responseError('sdk/response-too-large', "Response body exceeds $limit bytes", $response, retryAfter: false);
        }
        return $bytes;
    }

    /** An SDK error about a response, with its status, request ID and (unless `retryAfter` is false) headers. */
    private function responseError(string $code, string $message, ResponseInterface $response, ?\Throwable $previous = null, bool $retryAfter = true, ?string $body = null): CalmLensException
    {
        $headers = $response->getHeaders();
        if (!$retryAfter) {
            $headers = array_filter($headers, fn ($name) => strcasecmp((string) $name, 'retry-after') !== 0, ARRAY_FILTER_USE_KEY);
        }
        return CalmLensException::create($code, $message, $response->getStatusCode(), [], $headers, $previous,
            $response->hasHeader('X-Request-Id') ? $response->getHeaderLine('X-Request-Id') : null, $body);
    }

    private function apiError(ResponseInterface $response, int $limit): CalmLensException
    {
        $raw = $this->readBounded($response, $limit);
        $body = substr($raw, 0, CalmLensException::BODY_LIMIT);
        $data = json_decode($raw, true);
        if (!is_array($data) || !is_string($data['code'] ?? null)) {
            return $this->responseError('sdk/http-error', 'HTTP ' . $response->getStatusCode(), $response, body: $body);
        }
        return CalmLensException::create($data['code'], is_string($data['message'] ?? null) ? $data['message'] : $data['code'],
            $response->getStatusCode(), is_array($data['details'] ?? null) ? $data['details'] : [], $response->getHeaders(),
            requestId: $response->hasHeader('X-Request-Id') ? $response->getHeaderLine('X-Request-Id')
                : (is_string($data['requestId'] ?? null) ? $data['requestId'] : null), body: $body,
            traceId: is_string($data['traceId'] ?? null) ? $data['traceId'] : null);
    }
}
