<?php

declare(strict_types=1);

use CalmLens\CalmLensException;
use CalmLens\ErrorCodes;
use CalmLens\SdkErrorCodes;
use CalmLens\Exception;
use CalmLens\Testing\MockServerClient;
use CalmLens\ServerClient;
use CalmLens\Testing\MockTransport;
use CalmLens\Testing\RecordedRequest;
use CalmLens\Webhooks;
use GuzzleHttp\Client;
use GuzzleHttp\Promise\Create;
use GuzzleHttp\Psr7\NoSeekStream;
use GuzzleHttp\Psr7\PumpStream;
use GuzzleHttp\Psr7\Response;
use GuzzleHttp\Psr7\Utils;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class ClientTest extends TestCase
{
    /** An upload's response: an asset with its statuses. */
    private const ASSET = ['id' => 'a', 'upload' => ['status' => 'completed'], 'classification' => ['status' => 'processing', 'moderation' => ['decision' => null]]];

    private function error(string $code, callable $call): CalmLensException
    {
        try {
            $call();
            self::fail('Expected error ' . $code);
        } catch (CalmLensException $error) {
            self::assertSame($code, $error->errorCode);
            return $error;
        }
    }

    public function testUploadSizesPartNumbersAndNamesAreLeftToTheApi(): void
    {
        $mock = new MockTransport();
        $client = $mock->client();
        $mib = 1024 * 1024;
        // Each of these is the API's to refuse, so each reaches it as given.
        $calls = [
            // A video over the one-request limit, from a one-shot stream.
            fn () => $client->assets->create(['name' => 'big', 'content' => ['type' => 'video/mp4', 'sizeInBytes' => 50 * $mib + 1,
                'data' => new NoSeekStream(Utils::streamFor(str_repeat('x', 50 * $mib + 1)))]]),
            // A first part under 5 MiB that isn't the last, numbered after 1.
            fn () => $client->assets->create(['name' => 'clip.mp4', 'part' => ['type' => 'video/mp4', 'data' => 'a', 'partNumber' => 2]]),
            // A later part numbered below 1.
            fn () => $client->assets->uploadPart(['assetId' => 'a', 'part' => ['data' => 'a', 'partNumber' => 0]]),
            // A PDF whose declared total is over the limit for PDFs.
            fn () => $client->assets->create(['name' => 'doc', 'part' => ['type' => 'application/pdf', 'data' => str_repeat('x', 5 * $mib)],
                'totalSizeInBytes' => 2001 * $mib]),
            // A type the API refuses, without a name.
            fn () => $client->assets->create(['content' => ['type' => 'application/octet-stream', 'data' => 'a']]),
        ];
        foreach ($calls as $call) {
            $mock->enqueueJson(self::ASSET);
            $call();
        }
        $queries = array_map(function (RecordedRequest $request): array {
            parse_str($request->request->getUri()->getQuery(), $query);
            return $query;
        }, $mock->requests());
        self::assertCount(5, $queries);
        self::assertSame((string) (50 * $mib + 1), $queries[0]['sizeInBytes']);
        self::assertSame(['2', '1'], [$queries[1]['partNumber'], $queries[1]['sizeInBytes']]);
        self::assertSame(['0', '1'], [$queries[2]['partNumber'], $queries[2]['sizeInBytes']]);
        self::assertSame((string) (2001 * $mib), $queries[3]['totalSizeInBytes']);
        self::assertSame('application/octet-stream', $queries[4]['contentType']);
        self::assertArrayNotHasKey('name', $mock->requests()[4]->body()['options']);
    }

    public function testUnknownOptionsAreRefusedBeforeSending(): void
    {
        $mock = new MockTransport();
        $client = $mock->client();
        $calls = [
            'text.classify' => fn () => $client->text->classify(['text' => 'hi', 'extrenalId' => 'post-1']),
            'assets.create' => fn () => $client->assets->create(['name' => 'a.txt', 'content' => ['plainText' => 'a', 'type' => 'text/plain'], 'visiblity' => 'private']),
            'assets.retrieve' => fn () => $client->assets->retrieve(['assetId' => 'a', 'assetID' => 'b']),
            'assets.waitForDecision' => fn () => $client->assets->waitForDecision(['assetId' => 'a', 'timeoutSeconds' => 5]),
            'assets.listChildren' => fn () => iterator_to_array($client->assets->eachChild(['assetId' => 'a', 'filter' => 'name==a'])),
            'assets.listTimeline' => fn () => $client->assets->listTimeline(['assetId' => 'a', 'sort' => 'createdAt']),
            'cdn.getAssetUrl' => fn () => $client->cdn->getAssetUrl(['assetId' => 'a', 'lenz' => 'thumbnail']),
            'clientTokens.sign' => fn () => $client->clientTokens->sign(['upload' => ['uploaderId' => 'upl_1'], 'external' => 'x']),
            'lenses.ensure' => fn () => $client->lenses->ensure(['lens' => [['identifier' => 'thumbnail']]]),
        ];
        foreach ($calls as $operation => $call) {
            $error = $this->error('sdk/invalid-argument', $call);
            self::assertStringContainsString($operation, $error->getMessage());
        }
        self::assertSame([], $mock->requests());
    }

    public function testPaginationPreservesOpaqueCursorsAndOptionsForChildrenAndEvents(): void
    {
        $mock = new MockTransport();
        $mock->enqueueJson(['items' => [['id' => 'child-1']], 'hasMore' => true, 'nextCursor' => 'opaque+/=']);
        $mock->enqueueJson(['items' => [['id' => 'child-2']], 'hasMore' => false, 'nextCursor' => null]);
        $client = $mock->client();
        self::assertSame([['id' => 'child-1'], ['id' => 'child-2']], array_map(fn ($asset) => $asset->toArray(), iterator_to_array($client->assets->eachChild(['assetId' => 'parent', 'pageSize' => 2]), false)));
        self::assertSame('/assets/parent/children', $mock->requests()[1]->path);
        self::assertSame('pageSize=2&cursor=opaque%2B%2F%3D', $mock->requests()[1]->request->getUri()->getQuery());
        $mock->enqueueJson(['items' => [['id' => 'event-1']], 'hasMore' => true, 'nextCursor' => 'next+/=']);
        $mock->enqueueJson(['items' => [['id' => 'event-2']], 'hasMore' => false, 'nextCursor' => 'end']);
        self::assertSame([['id' => 'event-1'], ['id' => 'event-2']], array_map(fn ($event) => $event->toArray(), iterator_to_array($client->events->each(['cursor' => 'start']), false)));
        self::assertSame('cursor=next%2B%2F%3D', $mock->requests()[3]->request->getUri()->getQuery());
    }

    public function testFindSimilarAsksForTheAssetsNeighboursAndReadsThem(): void
    {
        $mock = new MockTransport();
        $mock->enqueueJson(['mode' => 'duplicates', 'status' => 'ready', 'items' => [
            ['asset' => self::ASSET + ['autoTags' => ['beach'], 'altText' => 'A beach'], 'score' => null, 'distance' => 3],
        ]]);
        $similar = $mock->client()->assets->findSimilar(['assetId' => 'asset-1', 'mode' => 'duplicates', 'pageSize' => 5]);
        self::assertSame('GET', $mock->requests()[0]->request->getMethod());
        self::assertSame('/assets/asset-1/similar', $mock->requests()[0]->path);
        parse_str($mock->requests()[0]->request->getUri()->getQuery(), $query);
        self::assertEquals(['mode' => 'duplicates', 'pageSize' => '5'], $query);
        self::assertInstanceOf(\CalmLens\Model\SimilarAssets::class, $similar);
        self::assertSame(\CalmLens\Model\SimilarAssets::MODE_DUPLICATES, $similar->mode);
        self::assertSame(\CalmLens\Model\SimilarAssets::STATUS_READY, $similar->status);
        self::assertCount(1, $similar->items);
        self::assertInstanceOf(\CalmLens\Model\Asset::class, $similar->items[0]->asset);
        self::assertSame('a', $similar->items[0]->asset->id);
        self::assertSame(['beach'], $similar->items[0]->asset->autoTags);
        self::assertSame('A beach', $similar->items[0]->asset->altText);
        self::assertNull($similar->items[0]->score);
        self::assertSame(3, $similar->items[0]->distance);
    }

    public static function invalidUploads(): iterable
    {
        yield [['name' => 'x', 'content' => ['type' => 'text/plain', 'data' => 'a', 'base64' => 'YQ==']], ErrorCodes::UPLOAD_PAYLOAD_INVALID];
        yield [['name' => 'x', 'content' => ['type' => '', 'data' => 'a']], ErrorCodes::UPLOAD_UNSUPPORTED_TYPE];
        yield [['name' => 'x', 'content' => ['type' => " \t", 'data' => 'a']], ErrorCodes::UPLOAD_UNSUPPORTED_TYPE];
        yield [['name' => 'x', 'content' => ['type' => "text/plain\r\nX: 1", 'data' => 'a']], ErrorCodes::UPLOAD_UNSUPPORTED_TYPE];
        yield [['name' => 'x', 'content' => ['type' => 'text/plain', 'data' => 'a', 'sizeInBytes' => 2]], ErrorCodes::UPLOAD_PAYLOAD_INVALID];
        yield [['name' => 'x', 'content' => ['type' => 'text/plain', 'base64' => '!!!']], ErrorCodes::UPLOAD_PAYLOAD_INVALID];
        yield [['name' => 'x', 'part' => ['type' => 'text/plain', 'data' => 'a', 'partNumber' => '2', 'isFinal' => true]], ErrorCodes::UPLOAD_PART_INVALID_NUMBER];
        yield [['name' => 'x', 'part' => ['type' => 'text/plain', 'data' => 'a'], 'totalSizeInBytes' => '5'], ErrorCodes::UPLOAD_PAYLOAD_INVALID];
        // A bundle has no content of its own, and `bundle` is the only type an upload names.
        yield [['type' => 'bundle', 'name' => 'x', 'content' => ['type' => 'text/plain', 'data' => 'a']], ErrorCodes::UPLOAD_PAYLOAD_INVALID];
        yield [['type' => 'bundle', 'name' => 'x', 'url' => 'https://example.com/a.png'], ErrorCodes::UPLOAD_PAYLOAD_INVALID];
        yield [['type' => 'image', 'name' => 'x', 'content' => ['type' => 'text/plain', 'data' => 'a']], ErrorCodes::UPLOAD_PAYLOAD_INVALID];
    }

    /** createBundle needs at least one sub-asset, each an array of upload options, before it creates anything. */
    public function testCreateBundleRefusesMissingSubAssetsBeforeSending(): void
    {
        $mock = new MockTransport();
        foreach ([[], ['subAssets' => []], ['subAssets' => 'caption.txt'], ['subAssets' => ['a' => ['name' => 'a.txt']]], ['subAssets' => ['a.txt']]] as $subAssets) {
            $this->error(SdkErrorCodes::INVALID_ARGUMENT, fn () => $mock->client()->assets->createBundle(['name' => 'Post'] + $subAssets));
        }
        self::assertSame([], $mock->requests());
    }

    #[DataProvider('invalidUploads')]
    public function testInvalidUploadsFailBeforeSending(array $options, string $code): void
    {
        $mock = new MockTransport();
        $this->error($code, fn () => $mock->client()->assets->create($options));
        self::assertSame([], $mock->requests());
    }

    public function testStreamingFromCurrentOffsetReplaysSameBytesAndIdempotencyKey(): void
    {
        $calls = [];
        $client = new ServerClient('key', 'p', httpClient: new Client(['handler' => function ($request, $options) use (&$calls) {
            $body = $request->getBody()->getContents();
            $calls[] = [$body, $request->getHeaderLine('Idempotency-Key'), RecordedRequest::of($request, null)->body()['file'] ?? null];
            self::assertSame((string) strlen($body), $request->getHeaderLine('Content-Length'));
            self::assertFalse($options['allow_redirects']);
            return Create::promiseFor(count($calls) === 1 ? new Response(503, ['Retry-After' => '0'], '{"code":"server/unavailable"}') : new Response(200, [], json_encode(self::ASSET)));
        }]));
        $stream = Utils::streamFor('prefixpayload');
        $stream->seek(6);
        self::assertSame(self::ASSET, $client->assets->create(['name' => 'x', 'content' => ['type' => 'text/plain', 'data' => $stream]])->toArray());
        self::assertCount(2, $calls);
        self::assertSame('payload', $calls[0][2]);
        self::assertSame($calls[0], $calls[1]);
        self::assertMatchesRegularExpression('/^[a-f0-9-]{36}$/', $calls[0][1]);
    }

    public function testUnsizedSeekableStreamReturnsTheApiErrorWithoutRetrying(): void
    {
        $stream = new class (Utils::streamFor('payload')) implements \Psr\Http\Message\StreamInterface {
            use \GuzzleHttp\Psr7\StreamDecoratorTrait;

            public function __construct(private \Psr\Http\Message\StreamInterface $stream) {}
            public function getSize(): ?int { return null; }
        };
        $calls = 0;
        $client = new ServerClient('key', 'p', maxRetries: 1, httpClient: new Client(['handler' => function ($request) use (&$calls) {
            ++$calls;
            self::assertStringContainsString('payload', $request->getBody()->getContents());
            return Create::promiseFor(new Response(503, ['Retry-After' => '0'], '{"code":"server/unavailable"}'));
        }]));
        $error = $this->error('server/unavailable', fn () => $client->assets->create(
            ['name' => 'x', 'content' => ['type' => 'text/plain', 'data' => $stream]]));
        self::assertSame(503, $error->status);
        self::assertSame(1, $calls);
    }

    public function testUnsizedStreamDetectsShortAndLongBodies(): void
    {
        foreach ([2, 4] as $size) {
            $client = new ServerClient('key', 'p', httpClient: new Client(['handler' => function ($request) {
                $request->getBody()->getContents();
                self::fail('Expected byte count mismatch');
            }]));
            $stream = new NoSeekStream(Utils::streamFor('abc'));
            $this->error(ErrorCodes::UPLOAD_PAYLOAD_INVALID, fn () => $client->assets->create(['name' => 'x', 'content' => ['type' => 'text/plain', 'data' => $stream, 'sizeInBytes' => $size]]));
        }
    }

    public function testLensCacheBatchesAndInvalidatesChangedDefinitions(): void
    {
        $calls = [];
        $client = new ServerClient('key', 'p', httpClient: new Client(['handler' => function ($request) use (&$calls) {
            $body = json_decode((string) $request->getBody(), true);
            $calls[] = $body['lenses'];
            return Create::promiseFor(new Response(200, [], json_encode($body)));
        }]));
        $lenses = array_map(fn ($i) => ['identifier' => 'lens-' . $i, 'name' => 'Lens', 'type' => 'image'], range(1, 101));
        self::assertSame($lenses, array_map(fn ($lens) => $lens->toArray(), $client->lenses->ensure(['lenses' => $lenses])));
        self::assertSame([100, 1], array_map('count', $calls));
        self::assertSame($lenses, array_map(fn ($lens) => $lens->toArray(), $client->lenses->ensure(['lenses' => $lenses])));
        self::assertCount(2, $calls);
        $client->lenses->ensure(['lenses' => [['identifier' => 'lens-1', 'name' => 'Renamed', 'type' => 'image']]]);
        $client->lenses->ensure(['lenses' => [$lenses[0]]]);
        self::assertCount(4, $calls);
        self::assertSame('Renamed', $calls[2][0]['name']);
        self::assertSame('Lens', $calls[3][0]['name']);
    }

    /** A key belongs to one request, so lenses sent in several requests give each its own. */
    public function testEnsureLensesSentInSeveralRequestsGivesEachItsOwnIdempotencyKey(): void
    {
        $keys = [];
        $handler = function ($request) use (&$keys) {
            $keys[] = $request->getHeaderLine('Idempotency-Key');
            return Create::promiseFor(new Response(200, [], (string) $request->getBody()));
        };
        $lenses = array_map(fn ($i) => ['identifier' => 'lens-' . $i, 'name' => 'Lens', 'type' => 'image'], range(1, 101));
        (new ServerClient('key', 'p', httpClient: new Client(['handler' => $handler])))->lenses->ensure(['lenses' => $lenses], ['idempotencyKey' => 'lenses-1']);
        self::assertSame(['lenses-1:chunk-1', 'lenses-1:chunk-2'], $keys);
        // One request keeps the key as given.
        $keys = [];
        (new ServerClient('key', 'p', httpClient: new Client(['handler' => $handler])))->lenses->ensure(['lenses' => [$lenses[0]]], ['idempotencyKey' => 'lenses-2']);
        self::assertSame(['lenses-2'], $keys);
        // A key too long to take the suffix is refused before anything is sent.
        $keys = [];
        try {
            (new ServerClient('key', 'p', httpClient: new Client(['handler' => $handler])))->lenses->ensure(['lenses' => $lenses], ['idempotencyKey' => str_repeat('k', 241)]);
            self::fail('Expected sdk/invalid-argument');
        } catch (CalmLensException $error) {
            self::assertSame('sdk/invalid-argument', $error->errorCode);
        }
        self::assertSame([], $keys);
    }

    /** The API serves a lens sent without `active`, so that definition and an explicit `active: true` are the same to the cache. */
    public function testEnsureCacheTreatsAnAbsentActiveAsTrue(): void
    {
        $definition = ['identifier' => 'thumb', 'name' => 'Thumb', 'type' => 'image'];
        $sends = 0;
        $client = new ServerClient('key', 'p', httpClient: new Client(['handler' => function () use (&$sends, $definition) {
            $sends++;
            return Create::promiseFor(new Response(200, [], json_encode(['lenses' => [['id' => 'lens-1', 'active' => true] + $definition]])));
        }]));
        $client->lenses->ensure(['lenses' => [$definition]]);
        $client->lenses->ensure(['lenses' => [$definition + ['active' => true]]]);
        self::assertSame(1, $sends);
        $client->lenses->ensure(['lenses' => [$definition + ['active' => false]]]);
        self::assertSame(2, $sends);
    }

    /** A lens changed through `lenses` no longer has the definition `lenses->ensure` cached, so it is sent again. */
    public function testLensChangesDropTheEnsureCache(): void
    {
        $definition = ['identifier' => 'thumb', 'name' => 'Thumb', 'type' => 'image', 'active' => true];
        $lens = ['id' => 'lens-1', 'projectId' => 'p'] + $definition;
        $methods = [];
        $client = new ServerClient('key', 'p', httpClient: new Client(['handler' => function ($request) use (&$methods, $lens) {
            $methods[] = $request->getMethod();
            $body = match ($request->getMethod()) {
                'PUT' => ['lenses' => [$lens]],
                'DELETE' => new \stdClass(),
                default => $lens,
            };
            return Create::promiseFor(new Response(200, [], json_encode($body)));
        }]));
        $client->lenses->ensure(['lenses' => [$definition]]);
        $client->lenses->ensure(['lenses' => [$definition]]);
        self::assertSame(['PUT'], $methods);
        $client->lenses->update(['lensId' => 'lens-1', 'name' => 'Renamed']);
        $client->lenses->ensure(['lenses' => [$definition]]);
        self::assertSame(['PUT', 'PATCH', 'PUT'], $methods);
        $client->lenses->delete(['lensId' => 'lens-1']);
        $client->lenses->ensure(['lenses' => [$definition]]);
        self::assertSame(['PUT', 'PATCH', 'PUT', 'DELETE', 'PUT'], $methods);
        $client->lenses->create($definition);
        $client->lenses->ensure(['lenses' => [$definition]]);
        self::assertSame(['PUT', 'PATCH', 'PUT', 'DELETE', 'PUT', 'POST', 'PUT'], $methods);
    }

    public function testCdnStreamsBytesAndProtectsAuthenticationHeader(): void
    {
        $mock = new MockTransport();
        $mock->enqueue(new Response(206, [
            'Content-Range' => 'bytes 1-3/4',
            'X-CalmLens-Asset-Info' => 'width=80, description="sample, width=42", height=60',
        ], 'abc'));
        $response = $mock->client()->cdn->serve(['assetId' => 'a', 'init' => ['headers' => ['x-api-key' => 'attacker', 'Range' => 'bytes=1-3']]]);
        self::assertSame(206, $response->getStatusCode());
        self::assertEquals(new \CalmLens\Model\ServedAssetInfo(80, 60), $response->getAssetInfo());
        self::assertSame('abc', $response->getBody()->getContents());
        self::assertSame('test-key', $mock->requests()[0]->request->getHeaderLine('X-Api-Key'));
        self::assertSame('bytes=1-3', $mock->requests()[0]->request->getHeaderLine('Range'));
    }

    public function testAssetInfoModerationPendingIsFalseWhenAnOlderResponseLacksIt(): void
    {
        $info = ['id' => 'asset-1', 'projectId' => 'project-1', 'type' => 'image', 'content' => [], 'availability' => 'unavailable'];
        $mock = new MockTransport();
        $mock->enqueueJson($info)->enqueueJson($info + ['moderationPending' => true]);
        $url = 'https://cdn.calmlens.com/v1/assets/project-1/asset-1';
        $older = $mock->client()->cdn->getAssetInfo($url);
        self::assertSame([false, false], [$older->moderationPending, $older['moderationPending']]);
        self::assertTrue($mock->client()->cdn->getAssetInfo($url)->moderationPending);
    }

    /** getAssetInfo reads `{url}/info` without the API key, with the URL's claims unless the options give others, and raises a CDN refusal by its code. */
    public function testGetAssetInfoKeepsOrReplacesTheUrlsClaims(): void
    {
        $info = ['id' => 'asset-1', 'projectId' => 'project-1', 'type' => 'image', 'externalUrl' => null,
            'content' => ['format' => 'image/png', 'width' => 4, 'height' => 3, 'durationSeconds' => null, 'pageCount' => null,
                'rendered' => null, 'preview' => null, 'hls' => null, 'captions' => null], 'availability' => 'age-restricted'];
        $mock = new MockTransport();
        $mock->enqueueJson($info)->enqueueJson($info)
            ->enqueueJson(['code' => ErrorCodes::SIGNED_URL_EXPIRED, 'message' => 'The signed URL has expired'], 403);
        $cdn = $mock->client()->cdn;
        $url = 'https://cdn.calmlens.com/v1/assets/project-1/sig_00/?viewerClaims=' . rawurlencode('{"region":"DE","ageConfirmed":false}');
        self::assertSame($info, $cdn->getAssetInfo($url)->toArray());
        $cdn->getAssetInfo($url, ['viewerClaims' => ['ageConfirmed' => true]]);
        $this->error(ErrorCodes::SIGNED_URL_EXPIRED, fn () => $cdn->getAssetInfo('https://cdn.calmlens.com/v1/assets/project-1/sig_00'));
        $sent = array_map(fn ($recorded) => $recorded->request, $mock->requests());
        self::assertSame([
            'https://cdn.calmlens.com/v1/assets/project-1/sig_00/info?viewerClaims=' . rawurlencode('{"region":"DE"}'),
            'https://cdn.calmlens.com/v1/assets/project-1/sig_00/info?viewerClaims=' . rawurlencode('{"ageConfirmed":true}'),
            'https://cdn.calmlens.com/v1/assets/project-1/sig_00/info',
        ], array_map(fn ($request) => (string) $request->getUri(), $sent));
        foreach ($sent as $request) {
            self::assertFalse($request->hasHeader('X-Api-Key'));
        }
        self::assertSame(0, $mock->pending());
    }

    public function testConfigurationAndDebugOutput(): void
    {
        $this->error('sdk/invalid-config', fn () => new ServerClient("key\n", 'p'));
        $this->error('sdk/invalid-config', fn () => new ServerClient('key', 'p', baseUrl: 'https://user:password@example.com'));
        $this->error('sdk/invalid-config', fn () => new ServerClient('key', 'p', maxRetries: -1));
        $client = new ServerClient('unique-secret-api-key', 'p');
        ob_start();
        var_dump($client, $client->assets, $client->clientTokens, $client->text);
        $debug = ob_get_clean();
        self::assertStringNotContainsString('unique-secret-api-key', $debug);
    }
    public function testMalformedResponsesAndHeadersUseStableErrorCodes(): void
    {
        foreach (['not-json', 'null', '42', '"string"', ''] as $body) {
            $mock = new MockTransport();
            $mock->enqueue(new Response(200, [], $body));
            $this->error('sdk/invalid-response', fn () => $mock->client()->assets->retrieve(['assetId' => 'a']));
        }
        $mock = new MockTransport();
        $this->error('sdk/invalid-argument', fn () => $mock->client()->cdn->serve([
            'assetId' => 'a', 'init' => ['headers' => ['Range' => "bad\r\nheader"]],
        ]));
        self::assertSame([], $mock->requests());
        $mock->enqueue(new Response(204));
        self::assertNull($mock->client()->folders->delete(['folderId' => 'a']));
        $deleted = $mock->requests()[0];
        self::assertSame(['DELETE', '/folders/a', 204], [$deleted->method, $deleted->path, $deleted->status]);
    }

    public function testMockSnapshotsFreezeUploadBytesAndExhaustionFails(): void
    {
        $mock = new MockTransport();
        $mock->enqueueJson(self::ASSET);
        $client = $mock->client();
        $stream = Utils::streamFor('original');
        $client->assets->create(['name' => 'x', 'content' => ['type' => 'text/plain', 'data' => $stream]]);
        $stream->rewind();
        $stream->write('replaced');
        self::assertSame('original', $mock->requests()[0]->body()['file']);
        self::assertSame(0, $mock->pending());
        $this->expectException(\OutOfBoundsException::class);
        $client->assets->retrieve(['assetId' => 'a']);
    }

    public function testErrorsUseTypedClassesWithRequestIdRetryAfterAndHelpers(): void
    {
        $mock = new MockTransport();
        $mock->enqueueJson(['code' => 'asset/not-found', 'message' => 'Asset not found'], 404, ['X-Request-Id' => 'req-1'])
            ->enqueueJson(['code' => 'usage/free-uploads-exhausted'], 429, ['Retry-After' => 'Wed, 21 Oct 2015 07:28:00 GMT'])
            ->enqueue(new Response(502, [], 'Bad gateway'));
        $client = $mock->client();
        $missing = $this->error('asset/not-found', fn () => $client->assets->retrieve(['assetId' => 'a']));
        self::assertInstanceOf(Exception\NotFoundException::class, $missing);
        self::assertSame(['req-1', true, null], [$missing->requestId, $missing->isNotFound(), $missing->retryAfter()]);
        $limited = $this->error(ErrorCodes::USAGE_FREE_UPLOADS_EXHAUSTED, fn () => $client->assets->retrieve(['assetId' => 'a']));
        self::assertInstanceOf(Exception\RateLimitException::class, $limited);
        self::assertSame(0.0, $limited->retryAfter());
        $gateway = $this->error('sdk/http-error', fn () => $client->assets->retrieve(['assetId' => 'a']));
        self::assertInstanceOf(Exception\ServerException::class, $gateway);
        self::assertInstanceOf(Exception\InvalidArgumentException::class, $this->error('sdk/invalid-argument', fn () => $client->assets->retrieve(['assetId' => ''])));
        self::assertInstanceOf(Exception\InvalidArgumentException::class, $this->error('sdk/invalid-argument', fn () => $client->text->classify(['text' => 5])));
        self::assertInstanceOf(Exception\ConfigurationException::class, $this->error('sdk/invalid-config', fn () => new ServerClient('key', 'p', timeout: 0)));
    }

    public function testOversizedResponsesUseResponseTooLarge(): void
    {
        $mock = new MockTransport();
        $mock->enqueue(new Response(200, [], str_repeat(' ', 32 * 1024 * 1024 + 1)));
        $error = $this->error('sdk/response-too-large', fn () => $mock->client()->assets->retrieve(['assetId' => 'a']));
        self::assertInstanceOf(Exception\InvalidResponseException::class, $error);
    }

    public function testWebhookHelpersSignDeliveriesForStoredEventsAndReadHeaders(): void
    {
        $mock = new MockServerClient(now: fn () => 1760000000000, createId: fn (string $prefix) => $prefix . '_00000000000000000001');
        $event = $mock->enqueueEvent(['type' => 'asset.allowed', 'facts' => [['key' => 'test', 'value' => true]]]);
        $body = json_encode(Webhooks::toPayload($event));
        $headers = Webhooks::createHeaders($body, 'delivery-1', 'secret', 1760000000);
        self::assertSame(['delivery-1', '1760000000'], [$headers[Webhooks::DELIVERY_HEADER], $headers[Webhooks::TIMESTAMP_HEADER]]);
        $parsed = Webhooks::parseEventHeaders($body, $headers, 'secret', now: 1760000000);
        self::assertSame(['evt_00000000000000000001', 'asset.allowed', 'project-1', 'low', 'asset.allowed', null, true],
            [$parsed['id'], $parsed['type'], $parsed['projectId'], $parsed['severity'], $parsed['title'], $parsed['assetId'], Webhooks::isTest($parsed)]);
        $server = ['HTTP_X_CALMLENS_SIGNATURE' => $headers[Webhooks::SIGNATURE_HEADER], 'HTTP_X_CALMLENS_TIMESTAMP' => '1760000000'];
        self::assertTrue(Webhooks::verifyHeaders($body, $server, 'secret', now: 1760000000));
        $psr = ['X-CalmLens-Signature' => [$headers[Webhooks::SIGNATURE_HEADER]], 'X-CalmLens-Timestamp' => ['1760000000']];
        self::assertTrue(Webhooks::verifyHeaders($body, $psr, 'secret', now: 1760000000));
        self::assertFalse(Webhooks::verifyHeaders($body, $psr, 'secret', now: 1760000000 + Webhooks::SIGNATURE_TOLERANCE_SECONDS + 1));
        $rejected = $this->error('sdk/invalid-webhook-signature', fn () => Webhooks::parseEventHeaders($body . ' ', $headers, 'secret', now: 1760000000));
        self::assertInstanceOf(Exception\WebhookVerificationException::class, $rejected);
    }

    /** Any PSR-18 client sends the requests; its network failures are retried and then raised as `sdk/transport-error`. */
    public function testAnyPsr18ClientSendsRequestsAndItsNetworkFailuresAreConnectionErrors(): void
    {
        $sent = [];
        $http = new class ($sent) implements \Psr\Http\Client\ClientInterface {
            public function __construct(private array &$sent) {}
            public function sendRequest(\Psr\Http\Message\RequestInterface $request): \Psr\Http\Message\ResponseInterface
            {
                $this->sent[] = $request;
                if (count($this->sent) < 3) {
                    throw new class ($request) extends \RuntimeException implements \Psr\Http\Client\NetworkExceptionInterface {
                        public function __construct(private \Psr\Http\Message\RequestInterface $request) { parent::__construct('down'); }
                        public function getRequest(): \Psr\Http\Message\RequestInterface { return $this->request; }
                    };
                }
                return new Response(200, ['Content-Type' => 'application/json'], '{"id":"folder-1","name":"A"}');
            }
        };
        $client = new ServerClient('key', 'project-1', maxRetries: 2, httpClient: $http);
        (fn () => $this->session->sleep = static function (float $seconds): void {})->call($client);
        self::assertSame('folder-1', $client->folders->retrieve(['folderId' => 'folder-1'])->id);
        self::assertCount(3, $sent);
        self::assertSame('key', $sent[2]->getHeaderLine('X-Api-Key'));

        $failing = new ServerClient('key', 'project-1', maxRetries: 0, httpClient: new \CalmLens\Testing\MockHttpClient(
            fn ($request) => throw new \CalmLens\Testing\MockNetworkException($request)));
        $error = $this->error('sdk/transport-error', fn () => $failing->folders->retrieve(['folderId' => 'folder-1']));
        self::assertInstanceOf(Exception\ConnectionException::class, $error);
    }
}
