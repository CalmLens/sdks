<?php

declare(strict_types=1);

use CalmLens\CalmLensException;
use CalmLens\Exception;
use CalmLens\Model\Folder;
use CalmLens\ServerClient;
use CalmLens\Version;
use CalmLens\Testing\MockHttpClient;
use GuzzleHttp\Psr7\Response;
use PHPUnit\Framework\TestCase;
use Psr\Http\Message\RequestInterface;
use Psr\Log\AbstractLogger;

/**
 * Client setup and the cross-cutting request features: environment defaults, `appInfo`, request
 * options, the raw `request()`, `getLastResponse()`, attempt events, logging and error bodies.
 */
final class ClientOptionsTest extends TestCase
{
    private const FOLDER = ['id' => 'folder-1', 'projectId' => 'project-1', 'name' => 'A', 'createdAt' => 1];

    /** @var list<RequestInterface> */
    private array $sent = [];

    protected function tearDown(): void
    {
        foreach (['CALMLENS_API_KEY', 'CALMLENS_PROJECT_ID', 'CALMLENS_BASE_URL'] as $name) {
            putenv($name);
        }
    }

    /** A client whose requests are answered in turn by `$responses` and recorded in `$this->sent`. */
    private function client(array $responses, array $options = []): ServerClient
    {
        $http = new MockHttpClient(function (RequestInterface $request) use (&$responses): Response {
            $this->sent[] = $request;
            return array_shift($responses) ?? self::fail('Unexpected request');
        });
        $client = new ServerClient(...($options + ['apiKey' => 'key', 'projectId' => 'project-1', 'httpClient' => $http]));
        (fn () => $this->session->sleep = static function (float $seconds): void {})->call($client);
        return $client;
    }

    private static function json(array $body, int $status = 200, array $headers = []): Response
    {
        return new Response($status, $headers + ['Content-Type' => 'application/json'], json_encode($body));
    }

    private static function code(callable $call): string
    {
        try {
            $call();
        } catch (CalmLensException $error) {
            return $error->errorCode;
        }
        self::fail('Expected an exception');
    }

    public function testTheEnvironmentSuppliesTheKeyProjectAndBaseUrl(): void
    {
        putenv('CALMLENS_API_KEY=env-key');
        putenv('CALMLENS_PROJECT_ID=env-project');
        putenv('CALMLENS_BASE_URL=https://api.example.test/v1');
        $client = $this->client([self::json(['items' => [], 'nextCursor' => null, 'hasMore' => false, 'ancestors' => []])],
            ['apiKey' => null, 'projectId' => null]);
        $client->folders->list();
        self::assertSame('env-project', $client->projectId);
        self::assertSame('https://api.example.test/v1/projects/env-project/folders', (string) $this->sent[0]->getUri());
        self::assertSame('env-key', $this->sent[0]->getHeaderLine('X-Api-Key'));
    }

    public function testAMissingKeyOrProjectIsAConfigurationError(): void
    {
        $error = null;
        try {
            new ServerClient(projectId: 'project-1', httpClient: new MockHttpClient(fn () => self::fail('sent')));
        } catch (Exception\ConfigurationException $error) {
        }
        self::assertSame('sdk/invalid-config', $error?->errorCode);
    }

    public function testAppInfoIsAppendedToTheUserAgent(): void
    {
        $client = $this->client([self::json(self::FOLDER)], ['appInfo' => ['name' => 'board', 'version' => '2.1', 'url' => 'https://board.example']]);
        $client->folders->retrieve(['folderId' => 'folder-1']);
        self::assertStringEndsWith(' board/2.1 (https://board.example)', $this->sent[0]->getHeaderLine('User-Agent'));
        self::assertStringStartsWith('calmlens-php/', $this->sent[0]->getHeaderLine('User-Agent'));
        // The client header names the SDK alone, without the app.
        self::assertSame('calmlens-php/' . Version::VERSION, $this->sent[0]->getHeaderLine('X-CalmLens-Client'));
        self::assertSame('sdk/invalid-config', self::code(fn () => $this->client([], ['appInfo' => ['name' => 'two words']])));
    }

    public function testRequestOptionsAddHeadersQueryAndBodyFieldsButNotTheSdksOwnHeaders(): void
    {
        $client = $this->client([self::json(self::FOLDER)]);
        $client->folders->create(['name' => 'A'], ['headers' => ['X-Trace' => 't-1'], 'extraQuery' => ['preview' => 'true'],
            'extraBody' => ['beta' => true]]);
        self::assertSame('t-1', $this->sent[0]->getHeaderLine('X-Trace'));
        self::assertSame('preview=true', $this->sent[0]->getUri()->getQuery());
        self::assertSame(['beta' => true, 'name' => 'A'], json_decode((string) $this->sent[0]->getBody(), true));
        foreach ([['headers' => ['X-Api-Key' => 'other']], ['headers' => ['user-agent' => 'x']], ['max_retries' => 0],
            ['headers' => ['X-Bad' => "a\r\nb"]]] as $options) {
            self::assertSame('sdk/invalid-argument', self::code(fn () => $client->folders->create(['name' => 'A'], $options)), json_encode($options));
        }
        self::assertCount(1, $this->sent);
    }

    public function testMaxRetriesPerCallOverridesTheClient(): void
    {
        $client = $this->client([self::json(['code' => 'server/internal', 'message' => 'x'], 500), self::json(self::FOLDER)], ['maxRetries' => 0]);
        self::assertSame('folder-1', $client->folders->retrieve(['folderId' => 'folder-1'], ['maxRetries' => 1])->id);
        self::assertCount(2, $this->sent);
    }

    public function testTheRawRequestReusesAuthRetriesAndErrorMapping(): void
    {
        $client = $this->client([self::json(['code' => 'server/internal', 'message' => 'x'], 503),
            self::json(['ok' => true], 200, ['X-Request-Id' => 'req-2']), self::json(['code' => 'asset/not-found', 'message' => 'No'], 404)]);
        $response = $client->request('get', '/projects/project-1/usage', ['period' => 'day']);
        self::assertSame([200, 'req-2', ['ok' => true]], [$response->status, $response->requestId, $response->json()]);
        self::assertSame('https://api.calmlens.com/v1/projects/project-1/usage?period=day', (string) $this->sent[1]->getUri());
        self::assertSame('key', $this->sent[1]->getHeaderLine('X-Api-Key'));
        self::assertInstanceOf(Exception\NotFoundException::class, (function () use ($client) {
            try {
                $client->request('DELETE', '/assets/a');
            } catch (CalmLensException $error) {
                return $error;
            }
        })());
        self::assertSame('sdk/invalid-argument', self::code(fn () => $client->request('GET', 'https://elsewhere.test/x')));
        self::assertSame('sdk/invalid-argument', self::code(fn () => $client->request('GET', '//elsewhere.test/x')));
        self::assertCount(3, $this->sent);
    }

    public function testTheRawRequestKeepsABodyThatIsNotJson(): void
    {
        $client = $this->client([new Response(200, ['Content-Type' => 'text/plain'], 'OK')]);
        $response = $client->request('GET', '/health-check');
        self::assertSame([200, 'OK'], [$response->status, $response->body]);
        self::assertSame('sdk/invalid-response', self::code(fn () => $response->json()));
    }

    public function testResultsKeepTheirResponseAndNestedObjectsDoNot(): void
    {
        $client = $this->client([self::json(self::FOLDER, 201, ['X-Request-Id' => 'req-1']),
            self::json(['items' => [self::FOLDER], 'nextCursor' => null, 'hasMore' => false, 'ancestors' => []], 200, ['X-Request-Id' => 'req-2'])]);
        $folder = $client->folders->create(['name' => 'A']);
        self::assertSame([201, 'req-1'], [$folder->getLastResponse()?->status, $folder->getLastResponse()?->requestId]);
        $page = $client->folders->list();
        self::assertSame('req-2', $page->getLastResponse()?->requestId);
        self::assertInstanceOf(Folder::class, $page->items[0]);
        self::assertNull($page->items[0]->getLastResponse());
    }

    public function testEachAttemptIsReportedWithoutQueriesOrSignedUrlSegments(): void
    {
        $events = [];
        $client = $this->client([self::json(['code' => 'server/internal', 'message' => 'x'], 500, ['Retry-After' => '0']),
            self::json(self::FOLDER, 200, ['X-Request-Id' => 'req-9']), new Response(200, [], 'bytes')],
            ['onAttempt' => function (array $event) use (&$events) { $events[] = $event; }]);
        $client->folders->retrieve(['folderId' => 'folder-1']);
        $client->cdn->serve(['assetId' => 'sig_secretgrant', 'resource' => 'original', 'viewerClaims' => ['region' => 'DE']]);
        self::assertSame([
            ['folders.retrieve', 'GET', '/v1/folders/folder-1', 1, 0, 500, null, 'server/internal'],
            ['folders.retrieve', 'GET', '/v1/folders/folder-1', 2, null, 200, 'req-9', null],
            ['cdn.serve', 'GET', '/v1/assets/project-1/[redacted]/original', 1, null, 200, null, null],
        ], array_map(fn (array $e) => [$e['operation'], $e['method'], $e['path'], $e['attempt'], $e['delayMs'], $e['status'],
            $e['requestId'], $e['errorCode']], $events));
        foreach ($events as $event) {
            self::assertIsFloat($event['durationMs']);
        }
    }

    public function testAttemptsAndErrorsCarryTheServerTimingOfTheirResponse(): void
    {
        $events = [];
        $timed = ['X-Request-Id' => 'req-t',
            'Server-Timing' => ['total;dur=0.5;desc="1", db;dur=0.25;desc="2"', 'cold;dur=0, moderation;dur=0.125']];
        $client = $this->client([self::json(self::FOLDER, 200, $timed), self::json(['code' => 'folder/not-found'], 404, $timed)],
            ['maxRetries' => 0, 'onAttempt' => function (array $event) use (&$events) { $events[] = $event; }]);
        $client->folders->retrieve(['folderId' => 'folder-1']);
        // Every Server-Timing header counts.
        $timing = ['totalMs' => 0.5, 'phases' => ['db' => 0.25, 'moderation' => 0.125], 'cold' => true];
        self::assertSame($timing, $events[0]['serverTiming']);
        self::assertEqualsWithDelta(max(0.0, $events[0]['durationMs'] - 0.5), $events[0]['clientOverheadMs'], 1e-9);
        try {
            $client->folders->retrieve(['folderId' => 'gone']);
            self::fail('Expected a not-found error');
        } catch (Exception\NotFoundException $error) {
            self::assertSame($timing, $error->serverTiming());
            self::assertSame($events[1]['clientOverheadMs'], $error->clientOverheadMs());
            self::assertIsFloat($error->clientOverheadMs());
        }
    }

    public function testAttemptsWithoutAResponseHaveNoServerTiming(): void
    {
        $events = [];
        $http = new MockHttpClient(fn (RequestInterface $request) => throw new \CalmLens\Testing\MockNetworkException($request, 'slow', timeout: true));
        $client = new ServerClient(apiKey: 'key', projectId: 'project-1', httpClient: $http, maxRetries: 0,
            onAttempt: function (array $event) use (&$events) { $events[] = $event; });
        try {
            $client->folders->retrieve(['folderId' => 'folder-1']);
            self::fail('Expected a timeout');
        } catch (Exception\TimeoutException $error) {
            self::assertNull($error->serverTiming());
            self::assertNull($error->clientOverheadMs());
        }
        self::assertCount(1, $events);
        self::assertSame([null, null], [$events[0]['serverTiming'], $events[0]['clientOverheadMs']]);
    }

    public function testUploadAttemptsAreReportedUnderTheMethodCalled(): void
    {
        $asset = ['id' => 'asset-1', 'upload' => ['status' => 'completed'], 'classification' => ['status' => 'completed', 'moderation' => ['decision' => 'allowed']]];
        $events = [];
        $client = $this->client([self::json($asset), self::json($asset), self::json($asset)],
            ['onAttempt' => function (array $event) use (&$events) { $events[] = $event; }]);
        $client->text->classify(['text' => 'hello']);
        $client->assets->classify(['name' => 'a.txt', 'content' => ['data' => 'hello', 'type' => 'text/csv']]);
        $client->assets->create(['name' => 'a.txt', 'content' => ['data' => 'hello', 'type' => 'text/csv']]);
        // The names failNextRequest takes for the same calls.
        self::assertSame(['text.classify', 'assets.classify', 'assets.create'], array_column($events, 'operation'));
        self::assertSame([], array_diff(array_column($events, 'operation'), \CalmLens\Testing\MockServerClient::OPERATIONS));
    }

    public function testTheLoggerGetsOutcomesAndRetriesButNoSecrets(): void
    {
        $logger = new class extends AbstractLogger {
            public array $lines = [];
            public function log($level, string|\Stringable $message, array $context = []): void
            {
                $this->lines[] = [$level, $message . ' ' . json_encode($context)];
            }
        };
        $client = $this->client([self::json(['code' => 'server/internal', 'message' => 'x'], 500, ['Retry-After' => '0']),
            self::json(self::FOLDER), self::json(self::FOLDER)], ['logger' => $logger, 'apiKey' => 'clsk_secret_key']);
        $client->folders->retrieve(['folderId' => 'folder-1']);
        $client->folders->create(['name' => 'Private name'], ['extraQuery' => ['token' => 'clct_secret']]);
        self::assertSame(['debug', 'info', 'info'], array_column($logger->lines, 0));
        $all = implode("\n", array_column($logger->lines, 1));
        foreach (['clsk_secret_key', 'clct_secret', 'Private name'] as $secret) {
            self::assertStringNotContainsString($secret, $all);
        }
        self::assertStringContainsString('/folders/folder-1', $all);
    }

    public function testAnErrorKeepsTheResponseBodyUpToItsLimit(): void
    {
        $html = '<html>' . str_repeat('x', CalmLensException::BODY_LIMIT) . '</html>';
        $client = $this->client([new Response(502, ['Content-Type' => 'text/html'], $html)], ['maxRetries' => 0]);
        try {
            $client->folders->retrieve(['folderId' => 'folder-1']);
            self::fail('Expected an exception');
        } catch (Exception\ServerException $error) {
            self::assertSame('sdk/http-error', $error->errorCode);
            self::assertSame(substr($html, 0, CalmLensException::BODY_LIMIT), $error->body);
            self::assertInstanceOf(Exception\ExceptionInterface::class, $error);
        }
    }

    public function testTheLensCacheKeepsAtMostItsLimit(): void
    {
        $http = new MockHttpClient(function (RequestInterface $request): Response {
            return self::json(json_decode((string) $request->getBody(), true));
        });
        $client = new ServerClient('key', 'project-1', httpClient: $http);
        $lenses = array_map(fn ($i) => ['identifier' => "lens-$i", 'name' => 'Lens', 'type' => 'image'], range(1, \CalmLens\Internal\Session::MAX_ENSURED_LENSES + 5));
        $client->lenses->ensure(['lenses' => $lenses]);
        $cache = (fn () => $this->session->ensuredLenses)->call($client);
        self::assertCount(\CalmLens\Internal\Session::MAX_ENSURED_LENSES, $cache);
        self::assertSame('lens-' . (\CalmLens\Internal\Session::MAX_ENSURED_LENSES + 5), end($cache)['identifier']);
    }

    /**
     * A Guzzle client whose requests are answered in turn by `$responses`, recording each request
     * with its Guzzle options in `$sent`, on a virtual clock that `$tick` seconds pass for each request.
     *
     * @param list<array{RequestInterface, array}> $sent
     */
    private static function timedClient(array $responses, array &$sent, float &$clock, float $tick = 0.0, array $options = []): ServerClient
    {
        $handler = function (RequestInterface $request, array $guzzle) use (&$responses, &$sent, &$clock, $tick) {
            $sent[] = [$request, $guzzle];
            $clock += $tick;
            return \GuzzleHttp\Promise\Create::promiseFor(array_shift($responses) ?? self::fail('Unexpected request'));
        };
        $client = new ServerClient(...($options + ['apiKey' => 'key', 'projectId' => 'project-1',
            'httpClient' => new \GuzzleHttp\Client(['handler' => $handler])]));
        (function () use (&$clock): void {
            $this->session->clock = function () use (&$clock): float { return $clock; };
            $this->session->sleep = function (float $seconds) use (&$clock): void { $clock += $seconds; };
        })->call($client);
        return $client;
    }

    public function testADeadlineShortensEachAttemptsTimeoutsToWhatRemains(): void
    {
        $sent = [];
        $clock = 0.0;
        $client = self::timedClient([self::json(self::FOLDER)], $sent, $clock);
        $client->folders->retrieve(['folderId' => 'folder-1'], ['deadlineMs' => 2500, 'timeout' => 30, 'connectTimeout' => 10]);
        self::assertSame([2.5, 2.5, 2.5], [$sent[0][1]['timeout'], $sent[0][1]['read_timeout'], $sent[0][1]['connect_timeout']]);
    }

    public function testUnderAMillisecondOfDeadlineLeftIsATimeout(): void
    {
        $sent = [];
        $clock = 0.0;
        // The first attempt takes all but half a millisecond of the deadline; cURL refuses so short a timeout.
        $client = self::timedClient([self::json(['code' => 'server/internal', 'message' => 'x'], 500, ['Retry-After' => '0']),
            self::json(self::FOLDER)], $sent, $clock, 0.9995);
        self::assertSame('sdk/timeout', self::code(fn () => $client->folders->retrieve(['folderId' => 'folder-1'],
            ['deadlineMs' => 1000, 'maxRetries' => 1])));
        self::assertCount(1, $sent);
    }

    public function testADeadlineCoversEveryPartOfAnUploadSentInParts(): void
    {
        $started = ['id' => 'asset-1', 'upload' => ['status' => 'uploading'], 'classification' => ['status' => 'queued', 'moderation' => ['decision' => null]]];
        $sent = [];
        $clock = 0.0;
        // Each part takes two seconds, so the second starts after the one-second deadline.
        $client = self::timedClient([self::json($started)], $sent, $clock, 2.0, ['partSizeBytes' => ServerClient::MIN_PART_SIZE_BYTES]);
        $error = null;
        try {
            $client->assets->create(['name' => 'big.pdf', 'content' => ['data' => str_repeat('x', ServerClient::MIN_PART_SIZE_BYTES + 1), 'type' => 'application/pdf']],
                ['deadlineMs' => 1000]);
        } catch (Exception\TimeoutException $error) {
        }
        self::assertSame(['sdk/timeout', 1], [$error?->errorCode, count($sent)]);
    }

    public function testAListDeadlineCoversEachPageOnItsOwn(): void
    {
        $page = fn (string $id, bool $more) => self::json(['items' => [['id' => $id] + self::FOLDER], 'hasMore' => $more,
            'nextCursor' => $more ? 'next' : null, 'ancestors' => []]);
        $sent = [];
        $clock = 0.0;
        $client = self::timedClient([$page('folder-1', true), $page('folder-2', false)], $sent, $clock);
        $first = $client->folders->list([], ['deadlineMs' => 1000]);
        // Long after the first page's deadline, the next page still gets one of its own.
        $clock += 5;
        self::assertSame(['folder-2'], array_column($first->nextPage()->toArray()['items'], 'id'));
        self::assertCount(2, $sent);
    }

    public function testEveryContractRequestOptionHasItsPhpName(): void
    {
        // A misspelt option is refused, and each contract option but signal is taken under its PHP name.
        $client = $this->client([self::json(self::FOLDER)]);
        self::assertSame('sdk/invalid-argument', self::code(fn () => $client->folders->retrieve(['folderId' => 'folder-1'], ['deadline' => 5])));
        self::assertSame('sdk/invalid-argument', self::code(fn () => $client->folders->retrieve(['folderId' => 'folder-1'], ['signal' => true])));
        $client->folders->retrieve(['folderId' => 'folder-1'], ['deadlineMs' => 5000, 'timeout' => 1, 'maxRetries' => 0,
            'idempotencyKey' => 'key-1', 'headers' => ['X-Trace' => '1'], 'extraQuery' => ['future' => '1']]);
        self::assertSame(['key-1', '1', 'future=1'], [$this->sent[0]->getHeaderLine('Idempotency-Key'), $this->sent[0]->getHeaderLine('X-Trace'),
            $this->sent[0]->getUri()->getQuery()]);
    }
}
