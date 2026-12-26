<?php

declare(strict_types=1);

use CalmLens\Assets;
use CalmLens\CalmLensException;
use CalmLens\CalmLensObject;
use CalmLens\Cdn;
use CalmLens\ClientTokens;
use CalmLens\ErrorCodes;
use CalmLens\Exception;
use CalmLens\Internal\FileTypes;
use CalmLens\Internal\Session;
use CalmLens\SdkErrorCodes;
use CalmLens\ServerClient;
use CalmLens\Testing\Classification;
use CalmLens\Testing\MockDecision;
use CalmLens\Testing\MockHttpClient;
use CalmLens\Testing\MockModerationInput;
use CalmLens\Testing\MockServerClient;
use CalmLens\Webhooks;
use GuzzleHttp\Client;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Exception\ConnectTimeoutException;
use GuzzleHttp\Promise\Create;
use GuzzleHttp\Psr7\NoSeekStream;
use GuzzleHttp\Psr7\Response;
use GuzzleHttp\Psr7\ServerRequest;
use GuzzleHttp\Psr7\Utils;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;

/**
 * Replays every shared SDK contract fixture (packages/sdk-contract/README.md) from Ruby's testdata
 * copies: requests, paths, errors, the scripted client cases, webhooks, upload tokens, transform
 * options, mock behaviour scenarios, the capability surface with its defaults and retryable
 * rules, and rejected requests. Each fixture case is its own named test.
 */
require_once __DIR__ . '/TypeContract.php';

final class ContractTest extends TestCase
{
    private static array $cache = [];

    private static function fixtures(string $name): array
    {
        // Reuse the generated native contract in place: no PHP copy that can drift.
        return self::$cache[$name] ??= json_decode(file_get_contents(__DIR__ . '/../../ruby/testdata/' . $name . '.json'), true, 512, JSON_THROW_ON_ERROR);
    }

    /** Sorts object keys at every level, so JSON values compare whatever their key order. */
    private static function canon(mixed $value): mixed
    {
        $value = self::plain($value);
        if (!is_array($value)) {
            return $value;
        }
        if (!array_is_list($value)) {
            ksort($value, SORT_STRING);
        }
        return array_map(self::canon(...), $value);
    }

    private static function assertSameJson(mixed $expected, mixed $actual, string $label = ''): void
    {
        self::assertSame(self::canon($expected), self::canon($actual), $label);
    }

    /** Each Server-Timing header parses to the expected server timing, or none. */
    public function testServerTimingParseContracts(): void
    {
        $cases = self::fixtures('server-timing')['parse'];
        self::assertNotEmpty($cases);
        foreach ($cases as $case) {
            $timing = \CalmLens\Internal\ServerTiming::parse($case['header']);
            $expected = $case['expected'];
            if ($expected !== null) {
                // JSON numbers decode as ints where whole; the parse gives floats.
                $expected['totalMs'] = (float) $expected['totalMs'];
                $expected['phases'] = array_map('floatval', $expected['phases']);
            }
            self::assertSame($expected, $timing, $case['name']);
        }
    }

    /** An attempt's client overhead is its duration less the server's total, floored at 0, or none without server timing. */
    public function testClientOverheadContracts(): void
    {
        $cases = self::fixtures('server-timing')['overhead'];
        self::assertNotEmpty($cases);
        foreach ($cases as $case) {
            $overhead = \CalmLens\Internal\ServerTiming::clientOverheadMs(\CalmLens\Internal\ServerTiming::parse($case['header']),
                (float) $case['durationMs']);
            self::assertSame($case['clientOverheadMs'] === null ? null : (float) $case['clientOverheadMs'], $overhead,
                json_encode($case));
        }
    }

    /** The reason a capability does not apply to PHP, or null. */
    private static function notApplicable(string $id): ?string
    {
        foreach (self::fixtures('surface')['capabilities'] as $capability) {
            if ($capability['id'] === $id) {
                return $capability['notApplicable']['php'] ?? null;
            }
        }
        self::fail("Unknown capability $id");
    }

    /** A client whose transport fails the test if anything is sent. */
    private static function offlineClient(): ServerClient
    {
        return new ServerClient('key', 'project-1', maxRetries: 0, httpClient: new Client(['handler' => function () { self::fail('Unexpected network request'); }]));
    }

    /**
     * Calls an operation with fixture options, the idempotency key and other request options
     * passed apart, and returns its result as plain JSON-shaped data.
     */
    private static function invoke(ServerClient $client, string $operation, array $options): mixed
    {
        $request = $options['requestOptions'] ?? [];
        unset($options['requestOptions']);
        $parts = explode('.', $operation);
        $target = count($parts) === 1 ? $client : $client->{$parts[0]};
        self::$lastResult = $target->{end($parts)}($options, ...($request === [] ? [] : [$request]));
        return self::plain(self::$lastResult);
    }

    /** What the last `invoke` returned, before `plain`: the object a step's `lastResponse` reads. */
    private static mixed $lastResult = null;

    /** API objects, and lists of them, as the arrays they were decoded from. */
    private static function plain(mixed $value): mixed
    {
        if ($value instanceof CalmLensObject) {
            return $value->toArray();
        }
        return is_array($value) ? array_map(self::plain(...), $value) : $value;
    }

    // requests.json

    public static function requests(): iterable
    {
        foreach (self::fixtures('requests') as $i => $fixture) {
            yield $i . ': ' . $fixture['operation'] => [$fixture];
        }
    }

    private static function captured(RequestInterface $request): array
    {
        $query = [];
        foreach (explode('&', $request->getUri()->getQuery()) as $pair) {
            if ($pair !== '') {
                [$key, $value] = explode('=', $pair, 2);
                $query[urldecode($key)] = urldecode($value);
            }
        }
        $body = (string) $request->getBody();
        $body = $request->getHeaderLine('Content-Type') === 'application/json' ? json_decode($body, true) : ($body === '' ? null : $body);
        return ['method' => $request->getMethod(), 'path' => $request->getUri()->getPath(), 'query' => $query, 'body' => $body];
    }

    private static function expectedResult(array $fixture): mixed
    {
        return match (true) {
            // What the method returns when it isn't the response body.
            array_key_exists('result', $fixture) => $fixture['result'],
            str_ends_with($fixture['operation'], '.delete') && $fixture['operation'] !== 'assets.delete',
            $fixture['operation'] === 'hashLists.removeEntry',
            $fixture['operation'] === 'authors.endSessions' => null,
            $fixture['operation'] === 'lenses.ensure' => $fixture['response']['lenses'],
            default => $fixture['response'],
        };
    }

    #[DataProvider('requests')]
    public function testSharedRequestContract(array $fixture): void
    {
        $calls = 0;
        $handler = function ($request) use ($fixture, &$calls) {
            $calls++;
            self::assertSame('key', $request->getHeaderLine('X-Api-Key'));
            self::assertEquals($fixture['request'], self::captured($request));
            return Create::promiseFor(new Response(200, [], json_encode($fixture['response'])));
        };
        $client = new ServerClient('key', 'project-1', maxRetries: 0, httpClient: new Client(['handler' => $handler]));
        if (isset($fixture['inputContract'])) {
            $parts = explode('.', $fixture['operation']);
            $target = count($parts) === 1 ? $client : $client->{$parts[0]};
            $method = new ReflectionMethod($target, end($parts));
            self::assertSame('array', (string) $method->getParameters()[0]->getType());
            $returns = (string) $method->getReturnType();
            if (self::expectedResult($fixture) === null) {
                self::assertSame('void', $returns);
            } elseif ($fixture['operation'] === 'lenses.ensure') {
                self::assertSame('array', $returns);
            } else {
                self::assertTrue(is_subclass_of($returns, CalmLensObject::class), "$returns is an API object");
            }
        }
        self::assertSame(self::expectedResult($fixture), self::invoke($client, $fixture['operation'], $fixture['options'] ?? []));
        self::assertSame(1, $calls);
    }

    /** Enqueued responses still pass through the real client, so every request contract holds against the mock. */
    #[DataProvider('requests')]
    public function testMockQueuedResponsesReplayEveryRequestContract(array $fixture): void
    {
        $mock = new MockServerClient(projectId: 'project-1');
        $mock->enqueueJson($fixture['response']);
        self::assertSame(self::expectedResult($fixture), self::invoke($mock->client(), $fixture['operation'], $fixture['options'] ?? []));
        self::assertEquals($fixture['request'], self::captured($mock->requests()[0]->request));
        self::assertSame(0, $mock->pending());
    }

    // paths.json

    public static function paths(): iterable
    {
        foreach (self::fixtures('paths')['rejections'] as $i => $fixture) {
            yield 'rejection ' . $i => [$fixture];
        }
        foreach (self::fixtures('paths')['cdnUrls'] as $i => $fixture) {
            yield 'cdn ' . $i => [$fixture + ['operation' => 'cdn.getAssetUrl']];
        }
    }

    #[DataProvider('paths')]
    public function testSharedPathContract(array $fixture): void
    {
        $client = self::offlineClient();
        if (isset($fixture['url'])) {
            self::assertSame($fixture['url'], self::invoke($client, $fixture['operation'], $fixture['options']));
            return;
        }
        try {
            self::invoke($client, $fixture['operation'], $fixture['options']);
            self::fail('Expected ' . $fixture['error']);
        } catch (Exception\InvalidArgumentException $error) {
            self::assertSame($fixture['error'], $error->errorCode);
        }
    }

    // errors.json: each API error code through the real client.

    public static function errors(): iterable
    {
        foreach (self::fixtures('errors') as $entry) {
            yield $entry['code'] . ' ' . $entry['status'] => [$entry];
        }
    }

    /** The PHP class of each error kind, by kind ID, and the kind's parent (surface.json errorKinds). */
    private static function errorKinds(): array
    {
        return array_column(self::fixtures('surface')['errorKinds'], null, 'id');
    }

    /** The error is of `kind` and of each of its parents. */
    private static function assertKind(string $kind, \Throwable $error, string $label = ''): void
    {
        $kinds = self::errorKinds();
        for ($id = $kind; $id !== null; $id = $kinds[$id]['parent']) {
            self::assertInstanceOf($kinds[$id]['names']['php'], $error, trim("$label $id"));
        }
    }

    public function testEveryErrorKindNamesAPhpClassBeneathItsParent(): void
    {
        foreach (self::errorKinds() as $id => $kind) {
            $class = $kind['names']['php'];
            self::assertTrue(class_exists($class), "$id: $class");
            if ($kind['parent'] !== null) {
                self::assertSame(self::errorKinds()[$kind['parent']]['names']['php'], get_parent_class($class), $id);
            }
        }
    }

    /**
     * The error fields every runner compares, null where there is none. An API response's error
     * `details` is the body's object as sent (empty when there are none); PHP keeps an error raised
     * before sending (an SDK code, or an API code without a status) without details as an empty
     * array too, which the fixtures write as null.
     */
    private static function errorFields(\Throwable $error): array
    {
        self::assertInstanceOf(CalmLensException::class, $error, $error->getMessage());
        $retryAfter = $error->retryAfter();
        return ['code' => $error->errorCode, 'status' => $error->status, 'requestId' => $error->requestId,
            'retryAfter' => $retryAfter !== null && floor($retryAfter) === $retryAfter ? (int) $retryAfter : $retryAfter,
            'details' => $error->details === [] && (str_starts_with($error->errorCode, 'sdk/') || $error->status === null) ? null : $error->details];
    }

    #[DataProvider('errors')]
    public function testSharedApiErrorBecomesATypedError(array $entry): void
    {
        $response = $entry['response'];
        $body = array_key_exists('bodyText', $response) ? $response['bodyText'] : json_encode($response['body']);
        $client = new ServerClient('key', 'project-1', maxRetries: 0,
            httpClient: new MockHttpClient(fn () => new Response($response['status'], $response['headers'], $body)));
        try {
            self::invoke($client, $entry['operation'], $entry['args']);
            self::fail($entry['operation'] . ' succeeded');
        } catch (CalmLensException $error) {
            self::assertSameJson($entry['expected'], self::errorFields($error));
            self::assertKind($entry['kind'], $error);
        }
    }

    /** The mock answers each code with this status, so a stale ErrorCodes class would mislead callers and tests. */
    public function testErrorCodesMatchTheSharedErrorsFixture(): void
    {
        // One entry per API code; the `sdk/http-error` entries are a proxy's answers, one per status kind.
        $api = array_values(array_filter(self::fixtures('errors'), fn (array $entry) => !str_starts_with($entry['code'], 'sdk/')));
        self::assertSame(array_column($api, 'status', 'code'), ErrorCodes::STATUSES);
        $constants = (new ReflectionClass(ErrorCodes::class))->getConstants();
        unset($constants['STATUSES']);
        self::assertEqualsCanonicalizing(array_column($api, 'code'), array_values($constants));
    }

    // client-cases.json: the real client against scripted responses.

    public static function clientCases(): iterable
    {
        foreach (self::fixtures('client-cases')['cases'] as $case) {
            yield $case['area'] . ': ' . $case['name'] => [$case];
        }
    }

    /** Decodes the `$bytes`, `$stream` and `$fill` argument markers. */
    private static function decodeArgs(mixed $value): mixed
    {
        if (!is_array($value)) {
            return $value;
        }
        if (array_key_exists('$bytes', $value)) {
            return base64_decode($value['$bytes'], true);
        }
        if (array_key_exists('$stream', $value)) {
            return new NoSeekStream(Utils::streamFor(base64_decode($value['$stream'], true)));
        }
        if (array_key_exists('$fill', $value)) {
            return str_repeat(chr($value['$fill']['byte']), $value['$fill']['length']);
        }
        $decoded = array_map(self::decodeArgs(...), $value);
        // JavaScript's byte inputs are PHP's `bytes`, its streams `data`.
        foreach (['uint8Array', 'buffer'] as $key) {
            if (array_key_exists($key, $decoded)) {
                $decoded['bytes'] = $decoded[$key];
                unset($decoded[$key]);
            }
        }
        return $decoded;
    }

    /** Translates JavaScript option names: an idempotency key and timeouts are request options. */
    private static function phpArgs(string $operation, array $args): array
    {
        if (array_key_exists('idempotencyKey', $args)) {
            $args['requestOptions'] = ['idempotencyKey' => $args['idempotencyKey']];
            unset($args['idempotencyKey']);
        }
        if ($operation === 'assets.waitForDecision' && array_key_exists('timeoutMs', $args)) {
            $args['timeout'] = $args['timeoutMs'] / 1000;
            unset($args['timeoutMs']);
        }
        return $args;
    }

    /**
     * Collects what a list's iterator yields, for an `<resource>.iterate…` operation, under its PHP
     * name in surface.json (such as `hashLists->eachEntry`); null for any other operation.
     */
    private static function iterator(ServerClient $client, string $operation, array $args, ?int $stopAfter = null): ?array
    {
        if (!preg_match('/^\w+\.iterate/', $operation)) {
            return null;
        }
        foreach (self::fixtures('surface')['capabilities'] as $capability) {
            if ($capability['id'] === $operation) {
                [$resource, $method] = explode('->', $capability['names']['php']);
                return self::collect($client->{$resource}->{$method}($args), $stopAfter);
            }
        }
        self::fail("No PHP name for $operation");
    }

    /** Collects an iterator, attaching what it yielded to a failure. */
    private static function collect(iterable $items, ?int $stopAfter = null): array
    {
        $all = [];
        try {
            foreach ($items as $item) {
                $all[] = self::plain($item);
                // A caller breaking out of its loop: the iterator fetches no page it isn't asked for.
                if ($stopAfter !== null && count($all) >= $stopAfter) {
                    break;
                }
            }
        } catch (CalmLensException $error) {
            throw new PartialResult($all, $error);
        }
        return $all;
    }

    /** A step's request options, from their JavaScript names. */
    private static function requestOptions(array $options): array
    {
        if (array_key_exists('timeoutMs', $options)) {
            $options['timeout'] = $options['timeoutMs'] / 1000;
            unset($options['timeoutMs']);
        }
        return $options;
    }

    private static function runClientStep(ServerClient $client, string $operation, array $args, array $requestOptions = [], ?int $stopAfter = null): mixed
    {
        if ($operation === 'request') {
            $options = $requestOptions + (isset($args['headers']) ? ['headers' => $args['headers']] : []);
            return $client->request($args['method'], $args['path'], $args['query'] ?? [], $args['body'] ?? null, $options);
        }
        $args = self::phpArgs($operation, $args);
        if ($requestOptions !== []) {
            $args['requestOptions'] = $requestOptions + ($args['requestOptions'] ?? []);
        }
        return self::iterator($client, $operation, $args, $stopAfter) ?? self::invoke($client, $operation, $args);
    }

    /** An API error body's `details` is always an object; the decoded fixture holds an empty one as `[]`. */
    private static function errorBody(mixed $body): mixed
    {
        if (is_array($body) && is_string($body['code'] ?? null) && ($body['details'] ?? null) === []) {
            $body['details'] = new \stdClass();
        }
        return $body;
    }

    private static function clientOptions(array $options): array
    {
        $named = array_intersect_key($options, ['apiKey' => 0, 'projectId' => 0]);
        foreach (['baseUrl', 'cdnBaseUrl', 'maxRetries', 'maxResponseBytes', 'partSizeBytes', 'appInfo'] as $key) {
            if (array_key_exists($key, $options)) {
                $named[$key] = $options[$key];
            }
        }
        if (array_key_exists('timeoutMs', $options)) {
            $named['timeout'] = $options['timeoutMs'] / 1000;
        }
        return $named;
    }

    /** Checks one header against its expectation; `$uuid` labels map one-to-one to values. */
    private static function checkHeader(string $label, string $name, ?string $actual, mixed $expected, array &$uuids): void
    {
        if (is_array($expected) && array_key_exists('$absent', $expected)) {
            self::assertNull($actual, "$label: $name is absent");
        } elseif (is_array($expected) && array_key_exists('$regex', $expected)) {
            self::assertMatchesRegularExpression('~' . str_replace('~', '\~', $expected['$regex']) . '~', (string) $actual, "$label: $name");
        } elseif (is_array($expected) && array_key_exists('$uuid', $expected)) {
            self::assertMatchesRegularExpression('/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iD', (string) $actual, "$label: $name is a UUID");
            $known = $uuids[$expected['$uuid']] ?? null;
            if ($known === null) {
                self::assertNotContains($actual, $uuids, "$label: $name is a new value");
                $uuids[$expected['$uuid']] = $actual;
            } else {
                self::assertSame($known, $actual, "$label: $name reuses {$expected['$uuid']}");
            }
        } else {
            self::assertSame($expected, $actual, "$label: $name");
        }
    }

    /** Decoded query pairs, sorted: the order is free. */
    private static function queryPairs(string $query): array
    {
        $pairs = [];
        foreach (explode('&', $query) as $pair) {
            if ($pair !== '') {
                [$key, $value] = explode('=', $pair, 2) + [1 => ''];
                $pairs[] = [urldecode($key), urldecode($value)];
            }
        }
        usort($pairs, fn ($a, $b) => strcmp($a[0] . "\0" . $a[1], $b[0] . "\0" . $b[1]));
        return $pairs;
    }

    /**
     * An upload form as the API reads it, parsed with the boundary from its Content-Type: exactly
     * an `options` part, then a `file` part, then the closing boundary. Null for any other body.
     *
     * @return ?array{form: array{options: mixed, file: array}}
     */
    private static function uploadForm(string $contentType, string $body): ?array
    {
        if (!preg_match('/^multipart\/form-data;\s*boundary=([^;\s]+)$/i', $contentType, $match)) {
            return null;
        }
        $boundary = $match[1];
        $open = "--$boundary\r\n";
        $between = "\r\n--$boundary\r\n";
        $close = "\r\n--$boundary--\r\n";
        self::assertStringStartsWith($open, $body, 'the form opens with its boundary');
        self::assertStringEndsWith($close, $body, 'the form ends with its closing boundary');
        $optionsHeadEnd = strpos($body, "\r\n\r\n", strlen($open));
        $split = strpos($body, $between, (int) $optionsHeadEnd);
        self::assertNotFalse($split, 'the form has a second part');
        $optionsHead = substr($body, strlen($open), $optionsHeadEnd - strlen($open));
        $options = substr($body, $optionsHeadEnd + 4, $split - $optionsHeadEnd - 4);
        $fileHeadStart = $split + strlen($between);
        $fileHeadEnd = strpos($body, "\r\n\r\n", $fileHeadStart);
        $fileHead = substr($body, $fileHeadStart, $fileHeadEnd - $fileHeadStart);
        $file = substr($body, $fileHeadEnd + 4, strlen($body) - strlen($close) - $fileHeadEnd - 4);
        self::assertMatchesRegularExpression('/^Content-Disposition: form-data; name="options"\r\nContent-Type: application\/json$/iD', $optionsHead, 'the options part');
        self::assertMatchesRegularExpression('/^Content-Disposition: form-data; name="file"(?:; filename="[^"]*")?\r\nContent-Type: ([^\r\n]+)$/iD', $fileHead, 'the file part');
        preg_match('/Content-Type: ([^\r\n]+)$/iD', $fileHead, $type);
        self::assertStringNotContainsString($between, $file, 'the form has exactly two parts');
        return ['form' => ['options' => json_decode($options, true, 512, JSON_THROW_ON_ERROR), 'file' => [
            'contentType' => $type[1], 'bodyLength' => strlen($file), 'bodySha256' => hash('sha256', $file)]
            // A large file is kept as its length and hash alone, as a large raw body is.
            + (strlen($file) > 1024 * 1024 ? [] : ['bodyBase64' => base64_encode($file)])]];
    }

    #[DataProvider('clientCases')]
    public function testScriptedClientCase(array $case): void
    {
        if (isset($case['requires']) && ($reason = self::notApplicable($case['requires'])) !== null) {
            self::markTestSkipped("not applicable: $reason");
        }
        $received = [];
        $handler = function (RequestInterface $request, array $options) use ($case, &$received) {
            // A large raw body is kept as its length and hash, all its check reads, so a file sent
            // in many parts isn't held in memory once for each.
            $content = (string) $request->getBody();
            $form = self::uploadForm($request->getHeaderLine('Content-Type'), $content);
            $received[] = [$request, $form ?? (strlen($content) > 1024 * 1024 ? ['bodyLength' => strlen($content), 'bodySha256' => hash('sha256', $content)] : $content)];
            $scripted = $case['responses'][count($received) - 1] ?? null;
            if ($scripted === null) {
                throw new \LogicException('request ' . count($received) . ' has no scripted response');
            }
            if (!empty($scripted['hang'])) {
                // No response until the attempt's deadline.
                $timeout = (float) ($options['timeout'] ?? 0);
                if ($timeout <= 0) {
                    throw new \LogicException('a hanging request needs a deadline');
                }
                usleep((int) ($timeout * 1_000_000));
                return Create::rejectionFor(class_exists(ConnectTimeoutException::class)
                    ? new ConnectTimeoutException('Operation timed out', $request)
                    : new ConnectException('Operation timed out', $request, null, ['errno' => 28]));
            }
            if (!empty($scripted['transportError'])) {
                return Create::rejectionFor(new ConnectException('Connection reset by peer', $request));
            }
            $status = $scripted['status'] ?? 200;
            $body = match (true) {
                array_key_exists('body', $scripted) => json_encode(self::errorBody($scripted['body']), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
                array_key_exists('bodyBase64', $scripted) => base64_decode($scripted['bodyBase64'], true),
                default => $scripted['bodyText'] ?? '',
            };
            return Create::promiseFor(new Response($status, $scripted['headers'] ?? [], $status === 204 ? '' : $body));
        };
        $sleeps = [];
        $client = null;
        $constructionError = null;
        $attempts = [];
        $logger = new class extends \Psr\Log\AbstractLogger {
            public array $lines = [];
            public function log($level, string|\Stringable $message, array $context = []): void
            {
                $this->lines[] = [$level, $message . ' ' . json_encode($context, JSON_UNESCAPED_SLASHES)];
            }
        };
        // Only the case's CALMLENS_* variables are set while the client is made.
        $saved = array_filter(getenv(), fn ($name) => str_starts_with((string) $name, 'CALMLENS_'), ARRAY_FILTER_USE_KEY);
        if (isset($case['env'])) {
            foreach (array_keys($saved) as $name) {
                putenv($name);
            }
            foreach ($case['env'] as $name => $value) {
                putenv("$name=$value");
            }
        }
        try {
            $fixed = self::fixtures('client-cases')['client'];
            $options = self::clientOptions(($case['client'] ?? []) + (!empty($case['clientFromEnv']) ? array_diff_key($fixed, ['apiKey' => 0, 'projectId' => 0]) : $fixed));
            $client = new ServerClient(...$options, httpClient: new Client(['handler' => $handler]),
                onAttempt: function (array $event) use (&$attempts) {
                    unset($event['durationMs'], $event['serverTiming'], $event['clientOverheadMs']);
                    $attempts[] = $event;
                },
                logger: isset($case['logs']) ? $logger : null);
            // Waits are recorded rather than slept, on a virtual clock.
            $session = (fn (): Session => $this->session)->call($client);
            $elapsed = 0.0;
            $session->sleep = function (float $seconds) use (&$sleeps, &$elapsed): void { $sleeps[] = $seconds * 1000; $elapsed += $seconds; };
            $session->clock = function () use (&$elapsed): float { return $elapsed; };
        } catch (CalmLensException $error) {
            $constructionError = $error;
        } finally {
            if (isset($case['env'])) {
                foreach (array_keys($case['env']) as $name) {
                    putenv($name);
                }
                foreach ($saved as $name => $value) {
                    putenv("$name=$value");
                }
            }
        }
        foreach ($case['steps'] as $index => $step) {
            $label = 'step ' . ($index + 1) . " ({$step['operation']})";
            $expected = $step['expect'] ?? [];
            $result = null;
            $error = $constructionError;
            if ($error === null) {
                try {
                    self::$lastResult = null;
                    $result = self::runClientStep($client, $step['operation'], self::decodeArgs($step['args'] ?? []),
                        self::requestOptions($step['requestOptions'] ?? []), $step['stopAfter'] ?? null);
                    $object = $result instanceof \CalmLens\ApiResponse ? $result : self::$lastResult;
                    $result = $result instanceof \CalmLens\ApiResponse ? $result->json() : $result;
                } catch (CalmLensException|PartialResult $caught) {
                    $error = $caught;
                }
            }
            if (isset($expected['error'])) {
                self::assertNotNull($error, "$label: expected {$expected['error']['code']}");
                $partial = $error instanceof PartialResult ? $error->items : null;
                $actual = self::errorFields($error instanceof PartialResult ? $error->error : $error);
                $want = $expected['error'];
                if (is_array($want['retryAfter']) && isset($want['retryAfter']['$gte'])) {
                    self::assertGreaterThanOrEqual($want['retryAfter']['$gte'], $actual['retryAfter'], "$label: retryAfter");
                    $want['retryAfter'] = $actual['retryAfter'];
                }
                self::assertSameJson($want, $actual, $label);
                if (isset($expected['partialResult'])) {
                    self::assertSameJson($expected['partialResult'], $partial, "$label: yielded");
                }
                break;
            }
            if ($error !== null) {
                throw $error instanceof PartialResult ? $error->error : $error;
            }
            if (isset($expected['cdn'])) {
                self::assertInstanceOf(ResponseInterface::class, $result);
                $headers = [];
                foreach (array_keys($expected['cdn']['headers']) as $name) {
                    $headers[$name] = $result->hasHeader($name) ? $result->getHeaderLine($name) : null;
                }
                self::assertSame($expected['cdn'], ['status' => $result->getStatusCode(), 'headers' => $headers,
                    'bodyBase64' => base64_encode((string) $result->getBody())], $label);
            } else {
                self::assertSameJson($expected['result'] ?? null, $result, $label);
            }
            if (isset($expected['lastResponse'])) {
                $last = $object?->getLastResponse();
                self::assertNotNull($last, "$label: lastResponse");
                self::assertSame($expected['lastResponse'], ['status' => $last->status, 'requestId' => $last->requestId,
                    'idempotencyKey' => $last->idempotencyKey], "$label: lastResponse");
            }
        }
        if (isset($case['attempts'])) {
            self::assertSame($case['attempts'], $attempts, 'attempts');
        }
        if (isset($case['logs'])) {
            $levels = ['debug' => 0, 'info' => 1, 'notice' => 2, 'warning' => 3, 'error' => 4, 'critical' => 5, 'alert' => 6, 'emergency' => 7];
            $lines = array_column(array_filter($logger->lines, fn ($line) => $levels[$line[0]] >= $levels[$case['logs']['level']]), 1);
            self::assertNotSame([], $lines, 'log lines');
            foreach ($lines as $line) {
                foreach ($case['logs']['mustNotContain'] as $secret) {
                    self::assertStringNotContainsString($secret, $line, 'log line');
                }
            }
        }

        self::assertCount(count($case['requests']), $received, 'requests sent');
        $uuids = [];
        foreach ($case['requests'] as $index => $want) {
            [$request, $body] = $received[$index];
            $label = 'request ' . ($index + 1);
            $uri = $request->getUri();
            self::assertSame([$want['method'], $want['origin'], $want['path']],
                [$request->getMethod(), $uri->getScheme() . '://' . $uri->getAuthority(), $uri->getPath()], $label);
            $wantPairs = $want['query'];
            usort($wantPairs, fn ($a, $b) => strcmp($a[0] . "\0" . $a[1], $b[0] . "\0" . $b[1]));
            self::assertSame($wantPairs, self::queryPairs($uri->getQuery()), "$label: query");
            self::assertSame($wantPairs, self::queryPairs($want['rawQuery']), "$label: rawQuery");
            $every = self::fixtures('client-cases')['everyRequest']['headers'];
            if (isset($case['client']['apiKey'])) {
                // A case's own API key is the one every request carries.
                $every = ['x-api-key' => $case['client']['apiKey']] + $every;
            }
            foreach ($want['headers'] + $every as $name => $value) {
                self::checkHeader($label, $name, $request->hasHeader($name) ? $request->getHeaderLine($name) : null, $value, $uuids);
            }
            if (array_key_exists('form', $want)) {
                self::assertIsArray($body, "$label: an upload form");
                self::assertArrayHasKey('form', $body, "$label: an upload form");
                self::assertSameJson($want['form']['options'], $body['form']['options'], "$label: form options");
                $file = $body['form']['file'];
                if (!isset($want['form']['file']['bodyBase64'])) {
                    unset($file['bodyBase64']);
                }
                self::assertSame($want['form']['file'], $file, "$label: form file");
            } elseif (array_key_exists('body', $want)) {
                if ($want['body'] === null) {
                    self::assertSame('', $body, "$label: no body");
                } else {
                    self::assertSameJson($want['body'], json_decode($body, true), "$label: body");
                }
            } else {
                $raw = is_array($body) ? $body : ['bodyLength' => strlen($body), 'bodySha256' => hash('sha256', $body)];
                if (isset($want['bodyBase64']) && is_string($body)) {
                    $raw['bodyBase64'] = base64_encode($body);
                }
                self::assertSame(array_intersect_key($want, $raw), $raw, "$label: raw body");
            }
        }
        $wantSleeps = $case['sleepsMs'] ?? [];
        self::assertCount(count($wantSleeps), $sleeps, 'waits');
        foreach ($wantSleeps as $index => $sleep) {
            if (is_array($sleep)) {
                self::assertGreaterThanOrEqual($sleep[0], $sleeps[$index], "wait $index");
                self::assertLessThanOrEqual($sleep[1], $sleeps[$index], "wait $index");
            } else {
                self::assertEqualsWithDelta($sleep, $sleeps[$index], 0.001, "wait $index");
            }
        }
    }

    // webhooks.json

    public static function webhooks(): iterable
    {
        foreach (self::fixtures('webhooks') as $kind => $entries) {
            foreach ($entries as $i => $entry) {
                yield "$kind $i" . (isset($entry['name']) ? ': ' . $entry['name'] : '') => [$kind, $entry];
            }
        }
    }

    /** Every header container receivers pass: plain arrays, PSR-7 header lists and `$_SERVER`. */
    private static function headerContainers(array $headers): array
    {
        $server = [];
        foreach ($headers as $name => $value) {
            $server['HTTP_' . strtoupper(str_replace('-', '_', $name))] = is_array($value) ? implode(',', $value) : $value;
        }
        return ['array' => $headers, 'psr-7' => (new ServerRequest('POST', '/', $headers))->getHeaders(), '$_SERVER' => $server];
    }

    #[DataProvider('webhooks')]
    public function testSharedWebhookContract(string $kind, array $entry): void
    {
        switch ($kind) {
            case 'signatures':
                self::assertSame($entry['signature'], Webhooks::signatureHeader($entry['body'], $entry['timestamp'], $entry['secret']));
                return;
            case 'verification':
                self::assertSame($entry['valid'], Webhooks::verify($entry['body'], $entry['signature'], $entry['timestamp'], $entry['secret'], $entry['toleranceSeconds'] ?? 300, $entry['now']));
                return;
            case 'parsing':
                $event = Webhooks::parseEvent($entry['body'], $entry['signature'], $entry['timestamp'], $entry['secret'], now: $entry['now']);
                self::assertSameJson(json_decode($entry['body'], true), $event);
                self::assertSame($entry['expectedType'], $event['type']);
                self::assertSame($entry['expectedFactKey'], $event['facts'][0]['key']);
                return;
            case 'payloads':
                self::assertSameJson($entry['payload'], Webhooks::toPayload($entry['event']));
                $body = json_encode($entry['payload']);
                $event = Webhooks::parseEvent($body, Webhooks::signatureHeader($body, 1760000000, 'secret'), '1760000000', 'secret', now: 1760000000);
                self::assertSameJson($entry['payload'], $event);
                return;
            case 'headerCases':
                $headers = $entry['headers'];
                // A single-element list is also how PSR-7 presents one header value.
                foreach (self::headerContainers($headers) as $container => $values) {
                    if ($container === '$_SERVER' && array_filter($headers, 'is_array') !== []) {
                        continue; // PHP's server joins repeated headers itself; covered by the other containers.
                    }
                    self::assertSame($entry['valid'], Webhooks::verifyHeaders($entry['body'], $values, $entry['secret'], now: $entry['now']), $container);
                }
                // The same headers on a PSR-7 server request.
                $request = new ServerRequest('POST', '/webhooks', array_map(fn ($value) => (array) $value, $headers), $entry['body']);
                self::assertSame($entry['valid'], Webhooks::verifyRequest($request, $entry['secret'], now: $entry['now']), 'PSR-7 request');
                return;
            case 'parseErrors':
                try {
                    Webhooks::parseEvent($entry['body'], $entry['signature'], $entry['timestamp'], $entry['secret'], now: $entry['now']);
                    self::fail('Expected ' . $entry['error']);
                } catch (Exception\WebhookVerificationException $error) {
                    self::assertSame($entry['error'], $error->errorCode);
                }
                return;
            case 'parsed':
                $event = Webhooks::parseEvent($entry['body'], $entry['signature'], $entry['timestamp'], $entry['secret'], now: $entry['now']);
                self::assertSameJson($entry['expected'], $event);
                self::assertSame($entry['isTest'], Webhooks::isTest($event));
                return;
            case 'testFacts':
                self::assertSame($entry['isTest'], Webhooks::isTest($entry['event']));
                return;
            case 'resourceSequences':
                self::assertSame($entry['newer'], Webhooks::isNewerEvent($entry['event'], $entry['lastSequence']));
                return;
            case 'factLookups':
                self::assertSame($entry['value'], Webhooks::eventFact($entry['event'], $entry['key']));
                return;
            case 'factObjects':
                self::assertSame($entry['facts'], Webhooks::eventFacts($entry['event']));
                return;
            case 'roundTrips':
                self::assertSameJson($entry['payload'], Webhooks::toPayload($entry['event']));
                $headers = Webhooks::createHeaders($entry['body'], $entry['deliveryId'], $entry['secret'], $entry['timestampSeconds']);
                self::assertSameJson($entry['headers'], $headers);
                $event = Webhooks::parseEventHeaders($entry['body'], $headers, $entry['secret'], now: $entry['timestampSeconds']);
                self::assertSameJson($entry['payload'], $event);
                $request = new ServerRequest('POST', '/webhooks', $headers, $entry['body']);
                self::assertSameJson($entry['payload'], Webhooks::parseRequest($request, $entry['secret'], now: $entry['timestampSeconds']));
                self::assertSame($entry['isTest'], Webhooks::isTest($event));
                return;
        }
        self::fail('Unknown webhook fixture kind ' . $kind);
    }

    // client-tokens.json

    private static function decodeClientToken(string $token): ?array
    {
        if (!str_starts_with($token, ClientTokens::PREFIX)) {
            return null;
        }
        $parts = explode('.', substr($token, strlen(ClientTokens::PREFIX)));
        if (count($parts) !== 2) {
            return null;
        }
        [$body, $signature] = $parts;
        if ($body === '' || preg_match('/^[0-9a-f]{64}$/D', $signature) !== 1) {
            return null;
        }
        $json = base64_decode(strtr($body, '-_', '+/'), true);
        if ($json === false) {
            return null;
        }
        $claims = json_decode($json, true);
        if (!is_array($claims)
            || ($claims['v'] ?? null) !== 1
            || !is_string($claims['p'] ?? null) || $claims['p'] === ''
            || !is_string($claims['k'] ?? null) || $claims['k'] === ''
            || (!is_int($claims['e'] ?? null) && !(is_float($claims['e'] ?? null) && is_finite($claims['e'])))
            || (!isset($claims['r']) && !isset($claims['u']) && !isset($claims['a']))) {
            return null;
        }
        return [$json, $claims, $body, $signature];
    }

    public static function clientTokens(): iterable
    {
        foreach (['signing', 'rejections', 'verification'] as $kind) {
            foreach (self::fixtures('client-tokens')[$kind] as $entry) {
                yield "$kind: {$entry['name']}" => [$kind, $entry];
            }
        }
    }

    #[DataProvider('clientTokens')]
    public function testSharedClientTokenContract(string $kind, array $entry): void
    {
        $fixture = self::fixtures('client-tokens');
        switch ($kind) {
            case 'signing':
                $expected = $entry['expected'];
                self::assertSame(
                    ['token' => $expected['token'], 'expiresAt' => $expected['expiresAt']],
                    MockServerClient::signClientToken(
                        $entry['apiKey'],
                        ['projectId' => $entry['projectId']] + $entry['options'],
                        $entry['now'],
                        $entry['nonce'],
                    )->toArray(),
                );
                $decoded = self::decodeClientToken($expected['token']);
                self::assertNotNull($decoded);
                [$json, $claims, $body, $signature] = $decoded;
                self::assertSame([$expected['body'], $expected['signature'], $expected['bodyJson']], [$body, $signature, $json]);
                self::assertSame($expected['signature'], hash_hmac('sha256', $fixture['signingContext'] . $body, $expected['signingSecret']));

                // The real client signs the same claims with a fresh nonce and the real clock.
                $before = (int) floor(microtime(true) * 1000);
                $client = new ServerClient($entry['apiKey'], $entry['projectId']);
                $signed = $client->clientTokens->sign($entry['options']);
                $after = (int) floor(microtime(true) * 1000);
                self::assertStringStartsWith($fixture['prefix'], $signed['token']);
                $liveDecoded = self::decodeClientToken($signed['token']);
                self::assertNotNull($liveDecoded);
                [, $liveClaims, $liveBody, $liveSignature] = $liveDecoded;
                self::assertSame(hash_hmac('sha256', $fixture['signingContext'] . $liveBody, $expected['signingSecret']), $liveSignature);
                $lifetime = $expected['expiresAt'] - $entry['now'];
                $expectedClaims = $expected['claims'];
                $expectedClaims['e'] = $signed['expiresAt'];
                if (isset($liveClaims['u']['n'])) {
                    self::assertNotSame($entry['nonce'], $liveClaims['u']['n']);
                    self::assertMatchesRegularExpression('/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/D', $liveClaims['u']['n']);
                    $expectedClaims['u']['n'] = $liveClaims['u']['n'];
                }
                self::assertSame($expectedClaims, $liveClaims);
                self::assertGreaterThanOrEqual($before + $lifetime, $liveClaims['e']);
                self::assertLessThanOrEqual($after + $lifetime, $liveClaims['e']);
                return;
            case 'rejections':
                foreach ([
                    fn () => (new ServerClient($entry['apiKey'], $entry['options']['projectId']))->clientTokens->sign(array_diff_key($entry['options'], ['projectId' => true])),
                    fn () => MockServerClient::signClientToken($entry['apiKey'], $entry['options'], 1700000000000, '00000000-0000-4000-8000-000000000001'),
                ] as $sign) {
                    try {
                        $sign();
                        self::fail('Expected ' . $entry['error']);
                    } catch (CalmLensException $error) {
                        self::assertSame($entry['error'], $error->errorCode);
                    }
                }
                return;
            case 'verification':
                $decoded = self::decodeClientToken($entry['token']);
                $verified = false;
                if ($decoded !== null) {
                    [, , $body, $signature] = $decoded;
                    $expectedSig = hash_hmac('sha256', $fixture['signingContext'] . $body, hash('sha256', $entry['apiKey']));
                    $verified = hash_equals($expectedSig, $signature);
                }
                self::assertSame($entry['decodesAndVerifies'], $verified, $entry['name']);
                return;
        }
    }

    public function testClientTokenLifetimeOverAnHourIsRefused(): void
    {
        $author = ['id' => 'user-1', 'name' => 'Priya'];
        $signed = MockServerClient::signClientToken('clsk_test_key', ['projectId' => 'site-1', 'author' => $author, 'expiresIn' => 3600], 0);
        self::assertSame(3_600_000, $signed['expiresAt']);
        foreach ([3601, 7200] as $ttl) {
            $options = ['projectId' => 'site-1', 'author' => $author, 'expiresIn' => $ttl];
            foreach ([
                fn () => (new ServerClient('clsk_test_key', 'project-1'))->clientTokens->sign(array_diff_key($options, ['projectId' => true])),
                fn () => MockServerClient::signClientToken('clsk_test_key', $options, 0),
            ] as $sign) {
                try {
                    $sign();
                    self::fail("Signed a lifetime of $ttl seconds");
                } catch (CalmLensException $error) {
                    self::assertSame('sdk/invalid-argument', $error->errorCode);
                }
            }
        }
    }

    public function testClientTokenEmailMustBeAnEmailAddress(): void
    {
        foreach (['priya', 'priya@', '@example.com', 'pri ya@example.com', 'a@b@c', str_repeat('a', 310) . '@example.com'] as $email) {
            try {
                MockServerClient::signClientToken('clsk_test_key', ['projectId' => 'site-1', 'author' => ['id' => 'user-1', 'name' => 'Priya', 'email' => $email]], 0);
                self::fail("Signed the email $email");
            } catch (CalmLensException $error) {
                self::assertSame('sdk/invalid-argument', $error->errorCode, $email);
            }
        }
        $signed = MockServerClient::signClientToken('clsk_test_key', ['projectId' => 'site-1', 'author' => ['id' => 'user-1', 'name' => 'Priya', 'email' => 'priya@example.com']], 0);
        self::assertSame(600_000, $signed['expiresAt']);
    }

    public function testClientTokenDefaultsMatchTheFixture(): void
    {
        $fixture = self::fixtures('client-tokens');
        self::assertSame(
            [$fixture['prefix'], $fixture['signingContext'], $fixture['defaultExpiresInSeconds'], $fixture['maxExpiresInSeconds']],
            [ClientTokens::PREFIX, ClientTokens::SIGNING_CONTEXT, ClientTokens::DEFAULT_EXPIRES_IN, ClientTokens::MAX_EXPIRES_IN],
        );
    }

    // signed-asset-urls.json: cdn.signAssetUrl and cdn.signTransformUrl sign locally, as the CDN verifies them.

    public static function signedAssetUrls(): iterable
    {
        $fixture = self::fixtures('signed-asset-urls');
        foreach ($fixture['signing'] as $entry) {
            yield "signing: {$entry['name']}" => ['signing', $entry];
        }
        foreach ($fixture['rejections'] as $entry) {
            yield "rejection: {$entry['name']}" => ['rejection', $entry];
        }
    }

    #[DataProvider('signedAssetUrls')]
    public function testSharedSignedAssetUrlContract(string $kind, array $entry): void
    {
        $fixture = self::fixtures('signed-asset-urls');
        $first = $fixture['signing'][0];
        $apiKey = $entry['apiKey'] ?? $first['apiKey'];
        $cdnBaseUrl = $entry['cdnBaseUrl'] ?? $first['cdnBaseUrl'];
        $projectId = $entry['clientProjectId'] ?? $first['clientProjectId'];
        $now = $entry['now'] ?? $first['now'];
        if ($kind === 'rejection') {
            try {
                MockServerClient::signAssetUrl($apiKey, $cdnBaseUrl, $projectId, $entry['options'], $now);
                self::fail('Expected ' . $entry['error']);
            } catch (CalmLensException $error) {
                self::assertSame($entry['error'], $error->errorCode);
            }
            return;
        }
        $expected = $entry['expected'];
        $signed = MockServerClient::signAssetUrl($apiKey, $cdnBaseUrl, $projectId, $entry['options'], $now);
        self::assertSame(['url' => $expected['url'], 'expiresAt' => $expected['expiresAt']], $signed->toArray());
        $client = new ServerClient($apiKey, $projectId, cdnBaseUrl: $cdnBaseUrl);
        $urlOptions = array_diff_key($entry['options'], ['expiresIn' => true]);
        $assetUrl = explode('?', $client->cdn->getAssetUrl($urlOptions), 2)[0];
        $afterAssets = explode('/assets/', $assetUrl, 2)[1];
        $hasTransform = array_key_exists('transform', $entry['options'])
            && \CalmLens\Internal\Transforms::path($entry['options']['transform']) !== '';
        $selector = $hasTransform ? implode('/', array_slice(explode('/', $afterAssets), 3)) : '';
        $scope = \CalmLens\Internal\AssetGrantSigner::scope(
            $entry['options']['resource'] ?? 'rendered',
            $entry['options']['lens'] ?? null,
            $selector,
            $hasTransform,
        );
        self::assertSame(explode('.', $expected['payload'])[3], $scope);
    }

    public static function transformSigning(): iterable
    {
        foreach (self::fixtures('signed-asset-urls')['transformSigning'] as $entry) {
            yield $entry['name'] => [$entry];
        }
    }

    #[DataProvider('transformSigning')]
    public function testSharedTransformSigningContract(array $entry): void
    {
        $client = new ServerClient($entry['apiKey'], $entry['clientProjectId'], cdnBaseUrl: $entry['cdnBaseUrl']);
        self::assertSame($entry['expected']['url'], $client->cdn->signTransformUrl($entry['options']));
    }

    // surface.json retryable: whether an error is retryable follows from its code and status alone.

    public static function retryable(): iterable
    {
        foreach (self::fixtures('surface')['retryable'] as $entry) {
            yield $entry['code'] . ' ' . json_encode($entry['status']) => [$entry];
        }
    }

    #[DataProvider('retryable')]
    public function testRetryableFollowsCodeAndStatus(array $entry): void
    {
        // The base class and the specific class the SDK raises for this code and status.
        foreach ([new CalmLensException($entry['code'], status: $entry['status']),
            CalmLensException::create($entry['code'], status: $entry['status'])] as $error) {
            self::assertSame($entry['retryable'], $error->isRetryable(), $error::class);
            self::assertSame($entry['local'], $error->isLocal(), $error::class);
        }
        // An SDK code PHP never raises (`sdk/no-fetch`, `sdk/cancelled`) has no kind to check here.
        if (!str_starts_with($entry['code'], 'sdk/') || self::notApplicable('errors.sdkCode.' . substr($entry['code'], 4)) === null) {
            self::assertKind($entry['kind'], CalmLensException::create($entry['code'], status: $entry['status']));
        }
    }

    // surface.json defaults: the client defaults every SDK follows.

    public static function defaults(): iterable
    {
        foreach (self::fixtures('surface')['defaults'] as $entry) {
            yield $entry['id'] => [$entry];
        }
    }

    #[DataProvider('defaults')]
    public function testClientDefault(array $entry): void
    {
        $session = (fn (): Session => $this->session)->call(new ServerClient('key', 'project-1'));
        $values = [
            'baseUrl' => $session->baseUrl,
            'cdnBaseUrl' => $session->cdnBaseUrl,
            'timeoutMs' => ServerClient::DEFAULT_TIMEOUT * 1000,
            'uploadTimeoutMs' => ServerClient::DEFAULT_UPLOAD_TIMEOUT,
            'maxRetries' => ServerClient::DEFAULT_MAX_RETRIES,
            'retryBaseDelayMs' => Session::RETRY_BASE_DELAY_MS,
            'retryMaxDelayMs' => Session::RETRY_MAX_DELAY_MS,
            'retryAfterMaxMs' => Session::RETRY_AFTER_MAX_MS,
            'maxResponseBytes' => ServerClient::DEFAULT_MAX_RESPONSE_BYTES,
            'signedUrlExpiresIn' => Cdn::DEFAULT_SIGNED_URL_EXPIRES_IN,
            'clientTokenExpiresInSeconds' => ClientTokens::DEFAULT_EXPIRES_IN,
            'waitForDecisionTimeoutMs' => Assets::DEFAULT_DECISION_TIMEOUT * 1000,
            'waitForDecisionFirstIntervalMs' => Assets::DECISION_FIRST_INTERVAL * 1000,
            'waitForDecisionIntervalFactor' => Assets::DECISION_INTERVAL_FACTOR,
            'waitForDecisionMaxIntervalMs' => Assets::DECISION_MAX_INTERVAL * 1000,
            'waitForDecisionWaitTimeoutSeconds' => Assets::DECISION_WAIT_MAX,
            'heldResponseTimeoutMarginMs' => Session::HELD_RESPONSE_TIMEOUT_MARGIN * 1000,
            'ensureLensesBatchSize' => ServerClient::ENSURE_LENSES_BATCH_SIZE,
            'partSizeBytes' => $session->partSizeBytes,
        ];
        self::assertArrayHasKey($entry['id'], $values, 'unknown default');
        self::assertEquals($entry['value'], $values[$entry['id']]);
        $names = array_column(self::fixtures('client-cases')['cases'], 'name');
        foreach ($entry['observedBy'] as $name) {
            self::assertContains($name, $names);
        }
    }

    // transform-options.json

    public static function transformOptions(): iterable
    {
        foreach (self::fixtures('transform-options')['cases'] as $i => $case) {
            yield 'transform ' . $i . ': ' . $case['selector'] => [$case];
        }
    }

    /** Every transform option serializes to the selector the CDN writes for it, through the public URL builder. */
    #[DataProvider('transformOptions')]
    public function testTransformOption(array $case): void
    {
        $url = self::offlineClient()->cdn->getAssetUrl(['assetId' => 'asset-1', 'resource' => 'rendered', 'transform' => $case['options']]);
        self::assertSame($case['selector'], explode('/rendered/', $url, 2)[1]);
    }

    /** The mock CDN reads each selector back to options that write the same selector. */
    #[DataProvider('transformOptions')]
    public function testMockCdnReadsTheSelectorBack(array $case): void
    {
        $parsed = \CalmLens\Internal\Transforms::parse($case['selector']);
        self::assertNotNull($parsed);
        self::assertSame($case['selector'], \CalmLens\Internal\Transforms::selector($parsed['options']));
    }

    public function testMockCdnReadsListItemsIntoAListInIndexOrder(): void
    {
        self::assertSame(
            ['lens' => null, 'options' => ['overlays' => [['asset' => 'a'], ['text' => 'Hi', 'color' => '#fff']]]],
            \CalmLens\Internal\Transforms::parse('overlays.1.text=Hi,overlays.0.asset=a,overlays.1.color=FFF'),
        );
    }

    public static function malformedListSelectors(): iterable
    {
        foreach (['overlays.1.asset=a', 'overlays.0.asset=a,overlays.2.asset=b', 'overlays.00.asset=a',
            'overlays.0.asset=a,overlays.name=b', 'overlays.0=a', '0.asset=a'] as $selector) {
            yield $selector => [$selector];
        }
    }

    #[DataProvider('malformedListSelectors')]
    public function testMockCdnRefusesMalformedListItems(string $selector): void
    {
        self::assertNull(\CalmLens\Internal\Transforms::parse($selector));
    }

    public static function transformOptionNames(): iterable
    {
        foreach (self::fixtures('transform-options')['options'] as $name) {
            yield $name => [$name];
        }
    }

    /** Every option the CDN accepts reaches the selector: a case sets it and the SDK writes it. */
    #[DataProvider('transformOptionNames')]
    public function testTransformOptionIsSerialized(string $name): void
    {
        $cases = array_values(array_filter(self::fixtures('transform-options')['cases'], fn ($case) => array_key_exists($name, $case['options'])));
        self::assertNotSame([], $cases, "no case sets $name");
        $url = self::offlineClient()->cdn->getAssetUrl(['assetId' => 'asset-1', 'resource' => 'rendered', 'transform' => $cases[0]['options']]);
        self::assertMatchesRegularExpression('/(^|,)' . preg_quote($name, '/') . '[=.]/', explode('/rendered/', $url, 2)[1]);
    }

    public static function invalidTransformOptions(): iterable
    {
        foreach (self::fixtures('transform-options')['invalid'] as $case) {
            yield json_encode($case['options'], JSON_THROW_ON_ERROR) => [$case];
        }
    }

    /**
     * Options the CDN refuses are the CDN's to judge: the client builds their URL, and the check the
     * mock CDN applies names each key the CDN refuses.
     */
    #[DataProvider('invalidTransformOptions')]
    public function testLeavesTransformOptionsTheCdnRefusesToTheCdn(array $case): void
    {
        self::assertSame(['unknownKeys' => $case['unknownKeys'], 'invalidKeys' => $case['invalidKeys']],
            \CalmLens\Internal\Transforms::check($case['options']));
        $url = self::offlineClient()->cdn->getAssetUrl(['assetId' => 'asset-1', 'resource' => 'rendered', 'transform' => $case['options']]);
        [$base, $selector] = explode('/rendered/', $url, 2);
        self::assertSame('https://cdn.calmlens.com/v1/assets/project-1/asset-1', $base);
        foreach ($case['unknownKeys'] as $key) {
            self::assertMatchesRegularExpression('/(^|,)' . preg_quote($key, '/') . '[=.]/', $selector);
        }
    }

    public static function uploadMimeTypes(): iterable
    {
        foreach (self::fixtures('upload-mime-types')['refused'] as $type) {
            yield "refused $type" => [$type, false];
        }
        foreach (self::fixtures('upload-mime-types')['accepted'] as $type) {
            yield "accepted $type" => [$type, true];
        }
    }

    /**
     * Which types the API takes is the API's to judge: the client sends an upload of a type it
     * refuses and raises its error, and the check the mock API applies refuses those and accepts
     * the others.
     */
    #[DataProvider('uploadMimeTypes')]
    public function testLeavesUploadMimeTypesToTheApi(string $type, bool $accepted): void
    {
        self::assertSame($accepted, \CalmLens\Internal\Values::acceptedUploadMimeType($type));
        if ($accepted) {
            return;
        }
        $mock = new \CalmLens\Testing\MockTransport();
        $mock->enqueueJson(['code' => ErrorCodes::UPLOAD_UNSUPPORTED_TYPE, 'details' => ['mimeType' => $type, 'source' => 'calmlens']], 415);
        try {
            $mock->client()->assets->create(['name' => 'x', 'content' => ['data' => 'hello', 'type' => $type]]);
            self::fail('Expected upload/unsupported-type');
        } catch (CalmLensException $error) {
            self::assertSame([ErrorCodes::UPLOAD_UNSUPPORTED_TYPE, 415], [$error->errorCode, $error->status]);
        }
        parse_str($mock->requests()[0]->request->getUri()->getQuery(), $query);
        self::assertSame($type, $query['contentType']);
    }

    public function testFileTypesMatchAsTheApiDoes(): void
    {
        $cases = self::fixtures('upload-mime-types')['fileTypes'];
        foreach ($cases['matches'] as ['type' => $type, 'contentTypes' => $matched]) {
            self::assertTrue(FileTypes::isValid($type), $type);
            self::assertSame($matched, array_values(array_filter($cases['contentTypes'], fn (string $mime) => FileTypes::matches($type, $mime))), $type);
        }
        self::assertSame([], array_filter($cases['invalid'], FileTypes::isValid(...)));
    }

    public function testTheClosestFileTypeSetsTheLimit(): void
    {
        $cases = self::fixtures('upload-mime-types')['fileTypes'];
        foreach ([$cases['limits'], array_reverse($cases['limits'])] as $limits) {
            foreach ($cases['limitByContentType'] as $mime => $limit) {
                self::assertSame($limit, FileTypes::largest([...$limits, 'image/png' => null], $mime), $mime);
            }
        }
    }

    public function testTransformColourKeysMatchTheFixture(): void
    {
        self::assertSame(self::fixtures('transform-options')['colourKeys'], (new ReflectionClassConstant(\CalmLens\Internal\Transforms::class, 'COLOUR_KEYS'))->getValue());
    }

    // mock-validation.json: the mock words each validation issue as the API does.

    public static function mockValidationCases(): iterable
    {
        foreach (self::fixtures('mock-validation')['cases'] as $case) {
            yield "{$case['operation']} {$case['path']} {$case['code']} " . ($case['variant'] ?? '') . ' ' . (array_key_exists('value', $case) ? json_encode($case['value']) : 'missing') => [$case];
        }
    }

    #[DataProvider('mockValidationCases')]
    public function testMockValidationMessage(array $case): void
    {
        self::assertSame($case['message'], \CalmLens\Testing\MockValidationIssue::issueMessage($case['operation'], $case['path'],
            $case['code'], array_key_exists('value', $case), $case['value'] ?? null, $case['key'] ?? null, $case['variant'] ?? null));
    }

    // text-links.json: the mock reads links in text as the API's own link detection does.

    public static function textLinkCases(): iterable
    {
        foreach (self::fixtures('text-links')['cases'] as $case) {
            yield $case['text'] => [$case['text'], $case['links']];
        }
    }

    /** @param list<string> $links */
    #[DataProvider('textLinkCases')]
    public function testMockReadsTheApisLinksInText(string $text, array $links): void
    {
        self::assertSame($links, \CalmLens\Testing\MockTextLinks::links($text));
    }

    // mock-scenarios.json: replayed against MockServerClient.

    public static function scenarios(): iterable
    {
        foreach (self::fixtures('mock-scenarios')['scenarios'] as $scenario) {
            yield $scenario['name'] => [$scenario];
        }
    }

    /**
     * `$actual` with each object cut to the keys `$wanted` lists, at every level, so a comparison
     * checks only those; lists keep every item, so their lengths must still match.
     */
    private static function onlyListed(mixed $wanted, mixed $actual): mixed
    {
        if (!is_array($wanted) || !is_array($actual)) {
            return $actual;
        }
        if (array_is_list($wanted) && array_is_list($actual)) {
            return array_map(fn ($item, $index) => self::onlyListed($wanted[$index] ?? null, $item), $actual, array_keys($actual));
        }
        $kept = [];
        foreach ($wanted as $key => $value) {
            if (array_key_exists($key, $actual)) {
                $kept[$key] = self::onlyListed($value, $actual[$key]);
            }
        }
        return $kept;
    }

    /** Follows a dotted path: numeric segments index arrays, `length` is an array's length. */
    private static function at(mixed $value, string $path): mixed
    {
        foreach (explode('.', $path) as $segment) {
            if (is_array($value) && array_is_list($value)) {
                $value = $segment === 'length' ? count($value) : ($value[(int) $segment] ?? null);
            } else {
                $value = is_array($value) ? ($value[$segment] ?? null) : null;
            }
        }
        return $value;
    }

    /** Resolves `$ref`, `$concat`, `$withoutSuffix` and `$base64Repeat` values. */
    private static function resolve(mixed $value, array $saved): mixed
    {
        if (is_array($value) && array_key_exists('$ref', $value)) {
            [$name, $rest] = explode('.', $value['$ref'], 2) + [1 => null];
            return $rest === null ? $saved[$name] : self::at($saved[$name], $rest);
        }
        if (is_array($value) && array_key_exists('$concat', $value)) {
            return implode('', array_map(fn ($part) => (string) self::resolve($part, $saved), $value['$concat']));
        }
        if (is_array($value) && array_key_exists('$withoutSuffix', $value)) {
            $text = (string) self::resolve($value['$withoutSuffix']['value'], $saved);
            $suffix = $value['$withoutSuffix']['suffix'];
            return str_ends_with($text, $suffix) ? substr($text, 0, -strlen($suffix)) : $text;
        }
        if (is_array($value) && array_key_exists('$base64Repeat', $value)) {
            return base64_encode(str_repeat($value['$base64Repeat']['text'], $value['$base64Repeat']['count']));
        }
        return is_array($value) ? array_map(fn ($item) => self::resolve($item, $saved), $value) : $value;
    }

    /** Builds a fixture decision with the builder, in the order the fixture lists its calls. */
    private static function buildDecision(string|array $spec): MockDecision
    {
        if (is_string($spec)) {
            return MockDecision::of($spec);
        }
        $decision = MockDecision::of($spec['status']);
        foreach ($spec['flags'] ?? [] as $flag) {
            $decision->flag($flag['category'], $flag['score'], $flag['qualifiers'] ?? []);
        }
        foreach ($spec['notEvaluated'] ?? [] as $category) {
            $decision->notEvaluated($category);
        }
        foreach ($spec['regions'] ?? [] as $region) {
            $decision->region($region['region'], $region['status'], $region['rule'], $region['category'] ?? null);
        }
        if (isset($spec['pendingReview'])) {
            $decision->pendingReview($spec['pendingReview']['reason'], $spec['pendingReview']['uncertainCategories'] ?? []);
        }
        if (isset($spec['ocr'])) {
            $decision->withOcr($spec['ocr']['text'], $spec['ocr']['textRegions'] ?? []);
        }
        if (isset($spec['linkDetection'])) {
            $decision->withLinkDetection($spec['linkDetection']['qrCodes'] ?? [], $spec['linkDetection']['links'] ?? []);
        }
        if (isset($spec['personDetection'])) {
            $decision->withPersonDetection($spec['personDetection']['people']);
        }
        if (isset($spec['faceDetection'])) {
            $decision->withFaceDetection($spec['faceDetection']['faces']);
        }
        return $decision;
    }

    /**
     * A `moderate` callable that records what it was given and answers by asset name, then by
     * whether an upload is queued, and otherwise like the mock's default.
     */
    private static function recordingModerate(array $spec, array &$calls): Closure
    {
        return function (MockModerationInput $input) use ($spec, &$calls): string|MockDecision {
            $calls[] = ['trigger' => $input->trigger, 'queued' => $input->queued, 'assetId' => $input->asset['id'], 'name' => $input->asset['name'],
                'text' => $input->content->text, 'bytesBase64' => $input->content->bytes === null ? null : base64_encode($input->content->bytes)];
            $answer = $spec['byName'][$input->asset['name'] ?? ''] ?? ($input->trigger === 'upload' ? $spec[$input->queued ? 'queued' : 'analyzed'] ?? null : null);
            if ($answer !== null) {
                return self::buildDecision($answer);
            }
            return $input->queued && $input->trigger !== 'complete' ? 'pending' : 'allowed';
        };
    }

    private static function runStep(MockServerClient $mock, string $operation, array $args, array $moderateCalls): mixed
    {
        $client = $mock->client();
        switch ($operation) {
            case 'mock.completeProcessing':
                return self::plain($mock->completeProcessing($args['assetId'], isset($args['decision']) ? self::buildDecision($args['decision']) : null));
            case 'mock.moderateCalls':
                return $moderateCalls;
            case 'mock.buildDecision':
                self::buildDecision($args);
                return null;
            case 'mock.requests':
                return array_map(fn ($request) => ['method' => $request->method, 'path' => $request->path, 'query' => $request->query,
                    'status' => $request->status], $mock->requests());
            case 'mock.clearRequests':
                $mock->clearRequests();
                return null;
            case 'mock.decide':
                return self::plain($mock->decide($args['assetId'], $args['outcome']));
            case 'mock.enqueueEvent':
                return self::plain($mock->enqueueEvent($args));
            case 'mock.grant':
                $mock->setApiKeyGrants($args['grants']);
                return null;
            case 'mock.failNext':
                // `times` only when the step gives it, so its default is the method's own.
                $mock->failNextRequest(...['failure' => $args['failure'], 'operation' => $args['operation'] ?? null,
                    'details' => $args['details'] ?? [], 'retryAfter' => $args['retryAfter'] ?? null] + array_intersect_key($args, ['times' => 0]));
                return null;
            case 'mock.failRequests':
                $mock->failRequests($args['failure'], $args['operation'] ?? null, $args['details'] ?? [], $args['retryAfter'] ?? null);
                return null;
            case 'mock.clearFailures':
                $mock->clearFailures();
                return null;
            case 'mock.serveUrl':
                $mock->serveUrl($args['url'], base64_decode($args['content']['base64'], true), $args['content']['type']);
                return null;
            case 'mock.receiveUploaderUpload':
                return self::plain($mock->receiveBrowserUpload($args['uploaderId'], ['name' => $args['name'],
                    'data' => base64_decode($args['content']['base64'], true), 'type' => $args['content']['type'],
                    'queue' => ($args['wait'] ?? true) === false]));
            case 'cdn.serve':
            case 'mock.fetchCdn':
                $response = $operation === 'cdn.serve' ? $client->cdn->serve($args) : $mock->fetchCdn($args['url']);
                $body = (string) $response->getBody();
                $json = str_starts_with($response->getHeaderLine('Content-Type'), 'application/json') ? json_decode($body, true) : null;
                return ['status' => $response->getStatusCode(), 'code' => $json['code'] ?? null, 'body' => $body, 'response' => $response];
            case 'cdn.getAssetInfo':
                return self::plain($client->cdn->getAssetInfo($args['url'], array_diff_key($args, ['url' => true])));
            case 'events.pages':
                return self::collect($client->events->list($args)->autoPagingPages());
            // The event is the helper's only argument, not an options array.
            case 'events.retrieveAsset':
                self::$lastResult = $client->events->retrieveAsset($args['event']);
                return self::plain(self::$lastResult);
        }
        return self::iterator($client, $operation, $args) ?? self::invoke($client, $operation, self::phpArgs($operation, $args));
    }

    private static function checkCdn(array $want, array $result, string $label): void
    {
        $response = $result['response'];
        $actual = ['status' => $result['status']];
        foreach (['code', 'body'] as $key) {
            if (array_key_exists($key, $want)) {
                $actual[$key] = $result[$key];
            }
        }
        // Header names are case-insensitive.
        if (isset($want['headers'])) {
            $actual['headers'] = [];
            foreach (array_keys($want['headers']) as $name) {
                $actual['headers'][$name] = $response->hasHeader($name) ? $response->getHeaderLine($name) : null;
            }
        }
        self::assertSame(array_diff_key($want, ['headersPresent' => 0, 'bodyPrefixBase64' => 0]), $actual, $label);
        foreach ($want['headersPresent'] ?? [] as $name) {
            self::assertTrue($response->hasHeader($name), "$label: $name header");
        }
        if (isset($want['bodyPrefixBase64'])) {
            $prefix = base64_decode($want['bodyPrefixBase64'], true);
            self::assertSame(bin2hex($prefix), bin2hex(substr($result['body'], 0, strlen($prefix))), "$label: body prefix");
        }
    }

    #[DataProvider('scenarios')]
    public function testMockScenario(array $scenario): void
    {
        $options = $scenario['mock'];
        $moderateCalls = [];
        // Every other scenario names its project, so only `defaultProject` relies on the default.
        $mock = new MockServerClient(
            ...(($options['defaultProject'] ?? false) ? [] : ['projectId' => 'project-1']),
            moderate: isset($options['moderate']) ? self::recordingModerate($options['moderate'], $moderateCalls) : null,
            apiKey: MockServerClient::createApiKey($options['apiKeyGrants'] ?? []),
            maxRetries: $options['maxRetries'] ?? 0,
            partSizeBytes: $options['partSizeBytes'] ?? ServerClient::DEFAULT_PART_SIZE_BYTES,
            completeProcessing: $options['completeProcessing'] ?? false,
        );
        $saved = [];
        $started = microtime(true);
        foreach ($scenario['steps'] as $index => $step) {
            for ($run = 1; $run <= ($step['repeat'] ?? 1); $run++) {
                $label = 'step ' . ($index + 1) . (isset($step['repeat']) ? " run $run" : '') . ' ' . $step['operation'] . ' ' . json_encode($step['args'] ?? []);
                $args = self::resolve($step['args'] ?? [], $saved);
                // The call's request options, from their JavaScript names.
                if (isset($step['requestOptions'])) {
                    $args['requestOptions'] = self::requestOptions($step['requestOptions']) + ($args['requestOptions'] ?? []);
                }
                $expect = $step['expect'] ?? [];
                if (isset($expect['error'])) {
                    try {
                        self::runStep($mock, $step['operation'], $args, $moderateCalls);
                        self::fail("$label: expected {$expect['error']['code']}");
                    } catch (CalmLensException|PartialResult $error) {
                        $error = $error instanceof PartialResult ? $error->error : $error;
                        self::assertSame(['code' => $expect['error']['code'], 'status' => $expect['error']['status'] ?? $error->status],
                            ['code' => $error->errorCode, 'status' => $error->status], $label);
                        if (isset($expect['error']['message'])) {
                            self::assertSame($expect['error']['message'], $error->getMessage(), "$label: message");
                        }
                        if (isset($expect['error']['kind'])) {
                            self::assertKind($expect['error']['kind'], $error, $label);
                        }
                        if (isset($expect['error']['retryAfter'])) {
                            self::assertSame((float) $expect['error']['retryAfter'], $error->retryAfter(), "$label: retryAfter");
                        }
                        // `details` lists only the keys to compare, and objects in them (such as each of a
                        // validation error's `issues`) only the fields to compare.
                        foreach ($expect['error']['details'] ?? [] as $key => $value) {
                            $actual = $error->details[$key] ?? null;
                            self::assertSameJson(self::resolve($value, $saved), self::onlyListed(self::resolve($value, $saved), $actual), "$label: details.$key");
                        }
                    }
                    continue;
                }
                $sent = count($mock->requests());
                $result = self::runStep($mock, $step['operation'], $args, $moderateCalls);
                if (isset($expect['httpStatus'])) {
                    // The step's last response, so retries and polls are judged by their final attempt.
                    $requests = array_slice($mock->requests(), $sent);
                    self::assertSame($expect['httpStatus'], $requests === [] ? null : end($requests)->status, "$label: final response status");
                }
                if (isset($expect['cdn'])) {
                    self::checkCdn(self::resolve($expect['cdn'], $saved), $result, $label);
                }
                if (isset($expect['sameAs'])) {
                    self::assertArrayHasKey($expect['sameAs'], $saved, "$label: nothing saved as {$expect['sameAs']}");
                    self::assertSameJson($saved[$expect['sameAs']], $result, "$label: same as {$expect['sameAs']}");
                }
                foreach ($expect['result'] ?? [] as $path => $raw) {
                    if (is_array($raw) && array_key_exists('$contains', $raw)) {
                        $wanted = self::canon(self::resolve($raw['$contains'], $saved));
                        self::assertContains($wanted, array_map(self::canon(...), (array) self::at($result, $path)), "$label: $path");
                    } elseif (is_array($raw) && array_key_exists('$queryJson', $raw)) {
                        parse_str((string) parse_url((string) self::at($result, $path), PHP_URL_QUERY), $query);
                        foreach ($raw['$queryJson'] as $name => $value) {
                            self::assertArrayHasKey($name, $query, "$label: $path ?$name");
                            self::assertSameJson($value, json_decode($query[$name], true), "$label: $path ?$name");
                        }
                    } elseif (is_array($raw) && array_key_exists('$id', $raw)) {
                        $actual = self::at($result, $path);
                        self::assertIsString($actual, "$label: $path");
                        self::assertMatchesRegularExpression('/^' . preg_quote($raw['$id'], '/') . '_[0-9A-Za-z]{20}$/D', $actual, "$label: $path");
                    } else {
                        self::assertSameJson(self::resolve($raw, $saved), self::at($result, $path), "$label: $path");
                    }
                }
                if (isset($step['save'])) {
                    $saved[$step['save']] = $result;
                }
            }
        }
        // Mock waits take no real time.
        self::assertLessThan(5, microtime(true) - $started);
    }

    // surface.json: every capability a server SDK must offer exists under its PHP name.

    public static function capabilities(): iterable
    {
        foreach (self::fixtures('surface')['capabilities'] as $capability) {
            yield $capability['id'] => [$capability];
        }
    }

    private static function raisedError(array $spec): CalmLensException
    {
        $client = new ServerClient('key', 'project-1', maxRetries: 0, httpClient: new Client(['handler' => fn () => Create::promiseFor(new Response($spec['status'], $spec['headers'], json_encode($spec['body'])))]));
        try {
            self::invoke($client, $spec['operation'], $spec['options']);
        } catch (CalmLensException $error) {
            return $error;
        }
        self::fail($spec['operation'] . ' did not fail');
    }

    /** The status a mock option gives an upload: `moderate` answering `blocked`. */
    private static function mockOutcome(string $option): ?string
    {
        $mock = new MockServerClient(...[$option => fn () => 'blocked']);
        $asset = $mock->client()->assets->classify(['name' => 'note.txt', 'content' => ['plainText' => 'hello', 'type' => 'text/plain']]);
        return $asset['classification']['moderation']['decision'] ?? null;
    }

    /** `Class::member` with the class relative to the CalmLens namespace. */
    private static function member(string $name): array
    {
        [$class, $member] = explode('::', $name, 2);
        return ['CalmLens\\' . $class, $member];
    }

    private static function present(array $capability): bool
    {
        $name = $capability['names']['php'];
        switch ($capability['kind']) {
            case 'method':
                $parts = explode('->', $name);
                $method = array_pop($parts);
                $target = self::offlineClient();
                foreach ($parts as $property) {
                    if (!property_exists($target, $property)) {
                        return false;
                    }
                    $target = $target->{$property};
                }
                return method_exists($target, $method);
            case 'function':
            case 'mock-function':
                [$class, $method] = self::member($name);
                return method_exists($class, $method) && (new ReflectionMethod($class, $method))->isStatic();
            case 'constant':
                [$class, $constant] = self::member($name);
                return defined($class . '::' . $constant) && constant($class . '::' . $constant) === $capability['value'];
            case 'error-field':
                $spec = self::fixtures('surface')['errorResponse'];
                $expected = $spec['expected'];
                $want = [
                    'errors.code' => $expected['code'],
                    'errors.status' => $expected['status'],
                    'errors.requestId' => $expected['requestId'],
                    'errors.traceId' => $expected['traceId'],
                    'errors.retryAfter' => (float) $expected['retryAfterSeconds'],
                ][$capability['id']];
                $error = self::raisedError($spec);
                if (str_ends_with($name, '()')) {
                    $method = substr($name, 0, -2);
                    return method_exists($error, $method) && $error->{$method}() === $want;
                }
                return property_exists($error, $name) && $error->{$name} === $want;
            case 'cdn-resource':
                $url = self::offlineClient()->cdn->getAssetUrl(['assetId' => 'asset-1', 'resource' => $name]);
                return str_ends_with($url, '/asset-1/' . $capability['path']);
            case 'cdn-option':
                // Each option is checked by the URL it builds.
                return match ($name) {
                    'viewerClaims' => str_ends_with(self::offlineClient()->cdn->getAssetUrl(['assetId' => 'asset-1', $name => ['ageConfirmed' => true]]),
                        '/asset-1/rendered?viewerClaims=%7B%22ageConfirmed%22%3Atrue%7D'),
                    'externalId' => str_ends_with(self::offlineClient()->cdn->getAssetUrl([$name => 'post/1']), '/ext:post%2F1/rendered'),
                    default => self::fail("No check for CDN option $name"),
                };
            case 'mock-client':
                return class_exists('CalmLens\\' . $name);
            case 'mock-method':
                return method_exists(MockServerClient::class, $name);
            case 'mock-option':
                return self::mockOutcome($name) === 'blocked';
        }
        self::fail('Unknown capability kind ' . $capability['kind']);
    }


    /** Public methods that are PHP plumbing rather than API capabilities, each with the reason. */
    private const NOT_CAPABILITIES = [];

    /**
     * Every public method of the client and of each of its services is a `method` capability, so
     * the SDK keeps no method the API has dropped. PHP's magic methods (`__construct`,
     * `__debugInfo`) are language plumbing.
     */
    public function testEveryPublicClientMethodIsACapability(): void
    {
        $names = [];
        foreach (self::fixtures('surface')['capabilities'] as $capability) {
            if ($capability['kind'] === 'method' && isset($capability['names']['php'])) {
                $names[$capability['names']['php']] = true;
            }
        }
        $client = new ReflectionClass(ServerClient::class);
        $methods = [];
        foreach ($client->getMethods(ReflectionMethod::IS_PUBLIC) as $method) {
            if ($method->getDeclaringClass()->getName() === ServerClient::class) {
                $methods[] = $method->getName();
            }
        }
        foreach ($client->getProperties(ReflectionProperty::IS_PUBLIC) as $property) {
            $type = $property->getType();
            if ($type instanceof ReflectionNamedType && !$type->isBuiltin()) {
                foreach ((new ReflectionClass($type->getName()))->getMethods(ReflectionMethod::IS_PUBLIC) as $method) {
                    $methods[] = $property->getName() . '->' . $method->getName();
                }
            }
        }
        $stale = array_values(array_filter($methods, fn (string $name) => !isset($names[$name])
            && !str_starts_with(preg_replace('/^\w+->/', '', $name), '__') && !isset(self::NOT_CAPABILITIES[$name])));
        self::assertSame([], $stale, 'public methods no capability names');
        self::assertSame([], array_values(array_diff(array_keys(self::NOT_CAPABILITIES), $methods)), 'allowlisted methods that no longer exist');
    }

    #[DataProvider('capabilities')]
    public function testOffersCapability(array $capability): void
    {
        if (($reason = $capability['notApplicable']['php'] ?? null) !== null) {
            self::markTestSkipped("not applicable: $reason");
        }
        self::assertTrue(self::present($capability), $capability['id'] . ' (' . $capability['names']['php'] . ')');
    }

    /** The decision builder checks names against the generated lists, so they must match the API's. */
    public function testMockClassificationListsMatchTheSurface(): void
    {
        $surface = self::fixtures('surface')['classification'];
        self::assertSame($surface['categories'], Classification::CATEGORIES);
        self::assertSame($surface['qualifiers'], Classification::QUALIFIERS);
    }

    // rejections.json: every request the API would reject is refused before anything is sent.

    public static function rejections(): iterable
    {
        foreach (self::fixtures('rejections') as $fixture) {
            yield $fixture['name'] => [$fixture];
        }
    }

    #[DataProvider('rejections')]
    public function testRefusesRejectedRequestBeforeSending(array $fixture): void
    {
        try {
            self::invoke(self::offlineClient(), $fixture['operation'], $fixture['options']);
            self::fail('Expected ' . $fixture['error']);
        } catch (CalmLensException $error) {
            self::assertSame($fixture['error'], $error->errorCode);
            self::assertKind($fixture['kind'], $error);
            self::assertTrue($error->isLocal());
            self::assertNull($error->status);
            self::assertNull($error->requestId);
        }
    }

    // types.json: each operation's declared options and result shapes against the API's schemas.

    /**
     * Param keys PHP takes besides the API's fields, which types.json leaves out: the upload payload,
     * which PHP takes as `content` or `part` arrays, and the project a signed URL is for.
     */
    private const NATIVE_OPTIONS = [
        'assets.create' => ['content', 'part', 'url', 'sizeInBytes', 'totalSizeInBytes', 'totalSha256', 'parallelParts'],
        'assets.uploadPart' => ['part', 'wait'],
        'cdn.signAssetUrl' => ['projectId'],
    ];

    /** The operation's method, and the resolver for the types its docblocks name. */
    private static function declaredMethod(string $php): array
    {
        [$property, $name] = str_contains($php, '->') ? explode('->', $php) : [null, $php];
        $class = $property === null ? ServerClient::class : (new ReflectionProperty(ServerClient::class, $property))->getType()->getName();
        return [new ReflectionMethod($class, $name), new DeclaredTypes(DeclaredTypes::aliasesOf(\CalmLens\Types::class, $class))];
    }

    public static function declaredTypes(): iterable
    {
        foreach (self::fixtures('types')['operations'] as $operation) {
            yield $operation['id'] => [$operation];
        }
    }

    #[DataProvider('declaredTypes')]
    public function testDeclaredTypesMatchTheApi(array $operation): void
    {
        $differences = self::typeDifferences($operation);
        self::assertSame([], $differences, implode("\n", $differences));
    }

    /** @return list<string> every difference as `<operation> <options|result> $.<path>: <problem>` */
    private static function typeDifferences(array $operation): array
    {
        $types = self::fixtures('types');
        $id = $operation['id'];
        [$method, $resolver] = self::declaredMethod($operation['names']['php']);
        $scope = $method->getDeclaringClass();
        $doc = TypeContract::docblock($method->getDocComment());
        $problems = [];
        $params = array_values(array_filter($doc->getParamTagValues(), fn ($tag) => $tag->parameterName === '$params'));
        if ($params === []) {
            $problems[] = 'options $: no @param shape for $params';
        } else {
            $native = [...(self::NATIVE_OPTIONS[$id] ?? []), ...$operation['options']['clientOptions']];
            foreach (TypeContract::options($resolver->resolve($params[0]->type, $scope), $operation['options'], $native,
                $operation['method'] === 'PATCH', $types['definitions'], []) as $problem) {
                $problems[] = "options $problem";
            }
        }
        if ($operation['result'] !== null) {
            // The model class the method returns, as its `@return` names it (with its item class).
            $returns = $doc->getReturnTagValues();
            $declared = $returns !== [] ? $returns[0]->type : new PHPStan\PhpDocParser\Ast\Type\IdentifierTypeNode('\\' . $method->getReturnType());
            foreach (TypeContract::result($resolver->resolve($declared, $scope), $operation['result'], $types['definitions'], []) as $problem) {
                $problems[] = "result $problem";
            }
        }
        foreach ($doc->children as $child) {
            if (($child->value ?? null) instanceof PHPStan\PhpDocParser\Ast\PhpDoc\InvalidTagValueNode) {
                $problems[] = "options $: unreadable {$child->name}: {$child->value->exception->getMessage()}";
            }
        }
        return array_map(fn (string $problem) => "$id $problem", $problems);
    }
}

/** An iterator's failure together with what it yielded first. */
final class PartialResult extends \RuntimeException
{
    public function __construct(public readonly array $items, public readonly CalmLensException $error)
    {
        parent::__construct($error->getMessage(), 0, $error);
    }
}
