<?php

declare(strict_types=1);

use CalmLens\CalmLensException;
use CalmLens\ErrorCodes;
use CalmLens\Exception;
use CalmLens\Model\Asset;
use CalmLens\Model\Event;
use CalmLens\Model\EventCollection;
use CalmLens\Model\EventResource;
use CalmLens\Model\ManualReview;
use CalmLens\SdkErrorCodes;
use CalmLens\Testing\MockDecision;
use CalmLens\Testing\MockModerationInput;
use CalmLens\Testing\MockServerClient;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class MockServerClientTest extends TestCase
{
    private static function image(MockServerClient $mock, string $visibility = 'public'): Asset
    {
        return $mock->client()->assets->create([
            'name' => 'photo.png', 'visibility' => $visibility, 'externalId' => 'post-1',
            'content' => ['data' => 'png-bytes', 'type' => 'image/png'],
            'processingOptions' => ['retainContent' => true],
        ]);
    }

    /** The mock's client reports attempts to `onAttempt` and the logger with the real operation names. */
    public function testReportsEachAttemptToTheClientsHookAndLogger(): void
    {
        $attempts = [];
        $logger = new class extends \Psr\Log\AbstractLogger {
            public array $levels = [];
            public function log($level, string|\Stringable $message, array $context = []): void
            {
                $this->levels[] = [$level, $context['operation'] ?? null];
            }
        };
        $mock = new MockServerClient(maxRetries: 1, logger: $logger,
            onAttempt: function (array $event) use (&$attempts): void { $attempts[] = $event; });
        $mock->failNextRequest('transport-error', 'text.classify');
        $client = $mock->client();
        $client->text->classify(['name' => 'note', 'text' => 'hello']);
        $client->assets->classify(['name' => 'photo.png', 'content' => ['data' => 'png-bytes', 'type' => 'image/png']]);
        self::image($mock);
        self::assertSame(['text.classify', 'text.classify', 'assets.classify', 'assets.create'],
            array_column($attempts, 'operation'));
        self::assertSame([1, 2, 1, 1], array_column($attempts, 'attempt'));
        self::assertSame([SdkErrorCodes::TRANSPORT_ERROR, null, null, null], array_column($attempts, 'errorCode'));
        // The mock has no server, so no server timing.
        self::assertSame([null, null, null, null], array_column($attempts, 'serverTiming'));
        self::assertSame([null, null, null, null], array_column($attempts, 'clientOverheadMs'));
        self::assertSame([['debug', 'text.classify'], ['info', 'text.classify'], ['info', 'assets.classify'],
            ['info', 'assets.create']], $logger->levels);
    }

    public function testSignsLateAndRepeatedWebhookDeliveriesWithoutReorderingTheFeed(): void
    {
        $mock = new MockServerClient();
        $old = $mock->enqueueEvent(['type' => 'asset.allowed', 'assetId' => 'asset-1']);
        $new = $mock->enqueueEvent(['type' => 'asset.blocked', 'assetId' => 'asset-1']);
        $url = 'https://example.com/hook';
        $secret = 'test-secret';
        $timestamp = 1760000000;
        $deliver = static fn (Event $event) => \CalmLens\Webhooks::parseRequest(
            $mock->webhookRequest($event, $url, $secret, timestamp: $timestamp), $secret, now: $timestamp,
        );
        $latest = $deliver($new);
        self::assertSame($new['id'], $latest['id']);
        self::assertSame(['asset', 'asset-1', 2], [$latest->resource?->kind, $latest->resource?->id, $latest->resource?->sequence]);
        $late = $deliver($old);
        self::assertSame($old['id'], $late['id']);
        self::assertFalse(\CalmLens\Webhooks::isNewerEvent($late, $latest->resource?->sequence));
        self::assertFalse(\CalmLens\Webhooks::isNewerEvent($deliver($new), $latest->resource?->sequence));
        self::assertTrue(\CalmLens\Webhooks::isNewerEvent($deliver($mock->enqueueEvent(['type' => 'api-key.created'])), 2));
        self::assertSame($new['resource']['sequence'] + 1, $mock->enqueueEvent([
            'type' => 'asset.allowed', 'assetId' => 'asset-1',
        ])['resource']['sequence']);
    }

    /** A grant serves until its expiry, then the CDN refuses it; a held asset can't be signed. */
    public function testSignedAssetUrlExpiresAndHeldAssetsAreNotSigned(): void
    {
        $now = 1000;
        $mock = new MockServerClient(now: function () use (&$now): int { return $now; });
        $asset = $mock->decide(self::image($mock, 'private')['id'], 'allowed');
        $signed = $mock->client()->cdn->signAssetUrl(['assetId' => $asset['id'], 'expiresIn' => 60, 'resource' => 'original']);
        self::assertSame(61000, $signed['expiresAt']);
        $now = $signed['expiresAt'] - 1;
        self::assertSame('png-bytes', (string) $mock->fetchCdn($signed['url'])->getBody());
        $now = $signed['expiresAt'];
        $expired = $mock->fetchCdn($signed['url']);
        self::assertSame([403, ErrorCodes::SIGNED_URL_EXPIRED], [$expired->getStatusCode(), json_decode((string) $expired->getBody(), true)['code']]);
        $mock->assets[$asset['id']]['content']['safetyHold'] = ['reason' => 'csam-suspected'];
        try {
            $mock->client()->cdn->signAssetUrl(['assetId' => $asset['id']]);
            self::fail('Signed a held asset');
        } catch (CalmLensException $error) {
            self::assertSame(ErrorCodes::ASSET_HELD, $error->errorCode);
        }
    }

    /** Only a URL signed for the original serves it, and each URL ends in its resource. */
    public function testOnlyAUrlSignedForTheOriginalServesIt(): void
    {
        $mock = new MockServerClient();
        $asset = $mock->decide(self::image($mock, 'private')['id'], 'allowed');
        $original = $mock->client()->cdn->signAssetUrl(['assetId' => $asset['id'], 'resource' => 'original'])['url'];
        self::assertStringEndsWith('/original', $original);
        self::assertSame(200, $mock->fetchCdn($original)->getStatusCode());
        $rendered = $mock->client()->cdn->signAssetUrl(['assetId' => $asset['id'], 'resource' => 'rendered'])['url'];
        $refused = $mock->fetchCdn(substr($rendered, 0, -strlen('/rendered')) . '/original');
        self::assertSame([403, ErrorCodes::SIGNED_URL_ORIGINAL_NOT_GRANTED], [$refused->getStatusCode(), json_decode((string) $refused->getBody(), true)['code']]);
        self::assertSame($asset['id'], $mock->client()->cdn->getAssetInfo($original)['id']);
    }

    public static function outcomes(): iterable
    {
        yield ['allowed', 'completed', 'allowed', 'stored'];
        yield ['limited', 'completed', 'limited', 'stored'];
        yield ['age-restricted', 'completed', 'age-restricted', 'stored'];
        yield ['blocked', 'completed', 'blocked', 'stored'];
        yield ['purged', 'completed', 'purged', 'removed'];
        yield ['failed', 'failed', null, 'stored'];
        yield ['pending', 'processing', null, 'stored'];
    }

    #[DataProvider('outcomes')]
    public function testModerateStatusSetsStatusesAndPurgedRemovesContent(string $outcome, string $classification, ?string $moderation, string $content): void
    {
        $mock = new MockServerClient(moderate: fn () => $outcome);
        $asset = self::image($mock);
        $stored = $mock->client()->assets->retrieve(['assetId' => $asset['id']]);
        self::assertSame($classification, $stored['classification']['status']);
        self::assertSame($moderation, $stored['classification']['moderation']['decision']);
        self::assertSame($content, $stored['content']['status']);
        self::assertSame($content === 'removed', !isset($mock->content[$asset['id']]));
        if ($outcome === 'purged') {
            self::assertSame('policy', $stored['content']['removalReason']);
        }
    }

    public function testClassifyDecidesByTextAndRemovesTemporaryContent(): void
    {
        $mock = new MockServerClient(moderate: fn (MockModerationInput $input) => str_contains((string) $input->content->text, 'away') ? 'blocked' : 'allowed');
        $client = $mock->client();
        $kind = $client->text->classify(['name' => 'kind', 'processingOptions' => ['retainContent' => false], 'text' => 'hello']);
        $rude = $client->text->classify(['name' => 'rude', 'processingOptions' => ['retainContent' => false], 'text' => 'go away']);
        self::assertSame('allowed', $kind['classification']['moderation']['decision']);
        self::assertSame('blocked', $rude['classification']['moderation']['decision']);
        self::assertSame(['removed', 'retention'], [$kind['content']['status'], $kind['content']['removalReason']]);
        self::assertSame([], $mock->content);
    }

    public function testRetryRecordsItThenSettlesWithTheModerateAnswer(): void
    {
        $mock = new MockServerClient(moderate: fn (MockModerationInput $input) => $input->trigger === 'retry'
            ? MockDecision::of('blocked')->flag('violence', 0.9) : 'failed');
        $client = $mock->client();
        $asset = $client->text->classify(['name' => 'note', 'text' => 'hello']);
        self::assertSame('failed', $asset['classification']['status']);
        $mock->events = [];
        $retried = $client->assets->retry(['assetId' => $asset['id']]);
        self::assertSame(['completed', 'blocked', ['violence']], [$retried['classification']['status'],
            $retried['classification']['moderation']['decision'], $retried['classification']['moderation']['flaggedCategories']]);
        self::assertSame(['asset.retried', 'asset.classified', 'asset.blocked'], array_column($mock->events, 'type'));
    }

    public function testModerateAnswersOtherThanADecisionAreRefused(): void
    {
        foreach (['approved', 42] as $answer) {
            $mock = new MockServerClient(moderate: fn () => $answer, maxRetries: 2);
            try {
                $mock->client()->text->classify(['text' => 'x']);
                self::fail('Expected the answer to be refused');
            } catch (Exception\InvalidArgumentException $error) {
                // Thrown to the test, not answered as an API error.
                self::assertSame([SdkErrorCodes::INVALID_ARGUMENT, null], [$error->errorCode, $error->status]);
            }
            // A mistake in the test is not a failed request to retry.
            self::assertCount(1, $mock->requests());
        }
    }

    public function testEnqueuedResponsesComeFirstAndMissingAssetsAreNotFound(): void
    {
        $mock = new MockServerClient();
        $mock->enqueueJson(['code' => 'server/unavailable'], 503);
        $client = $mock->client();
        try {
            $client->assets->retrieve(['assetId' => 'missing']);
            self::fail('Expected the queued error');
        } catch (CalmLensException $error) {
            self::assertSame(['server/unavailable', 503], [$error->errorCode, $error->status]);
        }
        self::assertSame(0, $mock->pending());
        try {
            $client->assets->retrieve(['assetId' => 'missing']);
            self::fail('Expected not found');
        } catch (CalmLensException $error) {
            self::assertSame(['asset/not-found', 404], [$error->errorCode, $error->status]);
        }
        self::assertCount(2, $mock->requests());
    }

    private static function code(callable $call): string
    {
        return self::error($call)->errorCode;
    }

    private static function error(callable $call): CalmLensException
    {
        try {
            $call();
        } catch (CalmLensException $error) {
            return $error;
        }
        self::fail('Expected an error');
    }

    public function testChildrenListOnlyChildrenAndTheAssetListIncludesThem(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $cat = $client->text->classify(['name' => 'Black cat', 'text' => 'meow']);
        $mock->assets['child'] = ['id' => 'child', 'parentId' => $cat->id, 'createdAt' => 1] + $cat->toArray();
        self::assertSame(['child'], array_map(fn (Asset $asset) => $asset->id, $client->assets->listChildren(['assetId' => $cat->id])->items));
        self::assertSame([$cat->id, 'child'], array_map(fn (Asset $asset) => $asset->id, $client->assets->list()->items));
    }

    public function testTimelineChecksPageSizeThenRefusesASafetyHeldAsset(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $clip = $client->assets->classify(['name' => 'clip.mp4', 'content' => ['data' => 'mp4-bytes', 'type' => 'video/mp4'],
            'processingOptions' => ['retainContent' => true]]);
        self::assertSame([null, null], [$clip['classification']['progress'], $clip['classification']['moderation']['timeline']]);
        $mock->assets[$clip['id']]['content']['safetyHold'] = ['placedAt' => 1, 'reason' => 'suspected-illegal-content', 'disposedAt' => null];
        foreach ([101 => ErrorCodes::TOO_BIG, 0 => ErrorCodes::TOO_SMALL] as $size => $issue) {
            $error = self::error(fn () => $client->assets->listTimeline(['assetId' => $clip['id'], 'pageSize' => $size]));
            self::assertSame([ErrorCodes::INVALID_REQUEST, [['path' => 'pageSize', 'code' => $issue]]],
                [$error->errorCode, array_map(fn ($found) => ['path' => $found['path'], 'code' => $found['code']], $error->details['issues'])]);
        }
        $held = self::error(fn () => $client->assets->listTimeline(['assetId' => $clip['id'], 'cursor' => 'x']));
        self::assertSame([ErrorCodes::ASSET_HELD, 'safety'], [$held->errorCode, $held->details['hold']]);
        $mock->failNextRequest(ErrorCodes::INTERNAL_ERROR, 'assets.listTimeline');
        self::assertSame(ErrorCodes::INTERNAL_ERROR, self::code(fn () => $client->assets->listTimeline(['assetId' => $clip['id']])));
    }

    public function testASafetyHoldWithholdsTheRenderingAndRefusesEveryCdnResource(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $photo = $client->assets->classify(['name' => 'photo.png', 'visibility' => 'public',
            'content' => ['data' => 'png-bytes', 'type' => 'image/png'], 'processingOptions' => ['retainContent' => true]]);
        $queued = self::image($mock);
        self::assertSame(['image', MockServerClient::THUMBHASH], [$photo['content']['rendered']['kind'], $photo['content']['preview']['thumbhash']]);
        foreach (['original', 'rendered', 'preview', 'placeholder'] as $resource) {
            self::assertSame(200, $client->cdn->serve(['assetId' => $photo['id'], 'resource' => $resource])->getStatusCode(), $resource);
        }
        $mock->assets[$photo['id']]['content']['safetyHold'] = ['placedAt' => 1, 'reason' => 'suspected-illegal-content', 'disposedAt' => null];
        foreach (['original', 'rendered', 'preview', 'hls', 'embed', 'placeholder'] as $resource) {
            $response = $client->cdn->serve(['assetId' => $photo['id'], 'resource' => $resource]);
            self::assertSame([403, 'asset/not-available'], [$response->getStatusCode(), json_decode((string) $response->getBody(), true)['code']], $resource);
        }
        // A decision while a hold is on reports neither a rendered file nor a preview.
        self::assertSame('image', $queued['content']['rendered']['kind']);
        $mock->assets[$queued['id']]['content']['safetyHold'] = ['placedAt' => 1, 'reason' => 'suspected-illegal-content', 'disposedAt' => null];
        $held = $mock->completeProcessing($queued['id'], 'allowed');
        self::assertSame([null, null], [$held['content']['rendered'], $held['content']['preview']]);
    }

    /**
     * The client builds only the master playlist's URL and refuses a selector on the embed page, so
     * these requests are sent past it, straight to the mock.
     */
    public function testTheMockPreparesNoHlsStreamAndTheEmbedPageTakesNoSelectorAndShowsAnyAsset(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $keep = ['retainContent' => true];
        $video = $client->assets->classify(['name' => 'clip.mp4', 'visibility' => 'public',
            'content' => ['data' => 'mp4-bytes', 'type' => 'video/mp4'], 'processingOptions' => $keep]);
        // Video is moderated in the background; once allowed, the CDN may deliver it.
        $mock->completeProcessing($video['id']);
        self::assertNull($video['content']['hls']);
        $http = (fn () => $this->http)->call((fn () => $this->session)->call($client));
        $base = 'https://cdn.calmlens.invalid/v1/assets/project-1';
        // The selector is refused before the asset is looked up; the stream has neither a master nor a media playlist.
        $cases = [["$base/missing/embed/@thumbnail", 400, ErrorCodes::INVALID_TRANSFORM],
            ["$base/{$video['id']}/hls/index.m3u8", 404, 'asset/no-rendered-version'],
            ["$base/{$video['id']}/hls/video-720p.m3u8", 404, 'asset/no-rendered-version']];
        foreach ($cases as [$url, $status, $code]) {
            $response = $http->sendRequest(new \GuzzleHttp\Psr7\Request('GET', $url));
            self::assertSame([$status, $code], [$response->getStatusCode(), json_decode((string) $response->getBody(), true)['code'] ?? null], $url);
        }
        // Unlike the stream, the embed page serves every asset type that may be delivered.
        $sheet = $client->assets->classify(['name' => 'sheet.csv', 'visibility' => 'public',
            'content' => ['data' => 'a,b', 'type' => 'text/csv'], 'processingOptions' => $keep]);
        foreach ([$video, $sheet] as $asset) {
            $embed = $client->cdn->serve(['assetId' => $asset['id'], 'resource' => 'embed', 'init' => ['method' => 'HEAD']]);
            self::assertSame([200, 'text/html; charset=utf-8', ''], [$embed->getStatusCode(), $embed->getHeaderLine('Content-Type'), (string) $embed->getBody()], $asset['name']);
        }
    }

    public function testFiltersSupportOrWildcardsAndValueLists(): void
    {
        $time = 1;
        $mock = new MockServerClient(moderate: fn (MockModerationInput $input) => $input->asset->tags[0], now: function () use (&$time) { return $time++; });
        $client = $mock->client();
        foreach (['allowed' => 'note-a.txt', 'blocked' => 'photo.png', 'purged' => 'note-b.txt'] as $status => $name) {
            $client->text->classify(['name' => $name, 'tags' => [$status], 'text' => 'x']);
        }
        $names = fn (string $filter) => array_column($client->assets->list(['filter' => $filter])['items'], 'name');
        self::assertSame(['note-b.txt', 'note-a.txt'], $names('name==note-*'));
        self::assertSame(['photo.png', 'note-a.txt'], $names('classification.moderation.decision==blocked,name==note-a.txt'));
        self::assertSame(['note-b.txt'], $names('name==note-*;classification.moderation.decision=out=(allowed,blocked)'));
        self::assertSame(['photo.png'], $names('classification.moderation.decision=in=("blocked")'));
    }

    public function testFailNextRequestSimulatesConnectionFailuresAndApiErrors(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $mock->failNextRequest()->failNextRequest('timeout')
            ->failNextRequest(new CalmLensException(ErrorCodes::FREE_UPLOADS_EXHAUSTED, 'Slow down', 429, ['limit' => 5], ['Retry-After' => '7']));
        try {
            $client->assets->list();
            self::fail('Expected a transport error');
        } catch (Exception\ConnectionException $error) {
            self::assertSame('sdk/transport-error', $error->errorCode);
            self::assertInstanceOf(\CalmLens\Testing\MockNetworkException::class, $error->getPrevious());
        }
        $this->assertTimeout(fn () => $client->assets->list());
        try {
            $client->assets->list();
            self::fail('Expected an API error');
        } catch (Exception\RateLimitException $error) {
            self::assertSame([ErrorCodes::FREE_UPLOADS_EXHAUSTED, 429, 7.0, 5], [$error->errorCode, $error->status, $error->retryAfter(), $error->details['limit']]);
            self::assertStringStartsWith('mock-', (string) $error->requestId);
        }
        self::assertCount(0, $mock->assets);
        // Retries run without real waiting: the backoff advances the mock's clock.
        $retrying = new MockServerClient(maxRetries: 2);
        $retrying->failNextRequest(new CalmLensException('server/unavailable', 'Busy', 503, [], ['Retry-After' => '30']))->failNextRequest('timeout');
        $started = microtime(true);
        self::assertSame([], $retrying->client()->assets->list()['items']);
        self::assertLessThan(5, microtime(true) - $started);
        self::assertSame([503, null, 200], array_map(fn ($request) => $request->status, $retrying->requests()));
    }

    public function testFailNextRequestRefusesWhatItCannotSimulate(): void
    {
        $mock = new MockServerClient();
        // The shared scenarios cover unknown operations and transport errors with details or retryAfter.
        self::assertSame(SdkErrorCodes::INVALID_ARGUMENT, self::code(fn () => $mock->failNextRequest('disconnect')));
        self::assertSame(SdkErrorCodes::INVALID_ARGUMENT, self::code(fn () => $mock->failNextRequest(new \RuntimeException('down'), details: ['reason' => 'x'])));
        self::assertSame(SdkErrorCodes::INVALID_ARGUMENT, self::code(fn () => $mock->failNextRequest(ErrorCodes::FREE_UPLOADS_EXHAUSTED, retryAfter: -1)));
        self::assertSame(0, $mock->pending());
    }

    public function testAcceptsTheClientsUploadTimeoutAndResponseSizeLimit(): void
    {
        try {
            new MockServerClient(uploadTimeout: 0);
            self::fail('Expected an invalid upload timeout to be refused');
        } catch (CalmLensException $error) {
            self::assertSame('sdk/invalid-config', $error->errorCode);
        }
        // The limit applies to the mock's answers as to the API's.
        $mock = new MockServerClient(maxResponseBytes: 64, uploadTimeout: 90);
        try {
            self::image($mock);
            self::fail('Expected the response size limit to apply');
        } catch (CalmLensException $error) {
            self::assertSame('sdk/response-too-large', $error->errorCode);
        }
    }

    private function assertTimeout(callable $call): void
    {
        try {
            $call();
            self::fail('Expected a timeout');
        } catch (Exception\TimeoutException $error) {
            self::assertSame('sdk/timeout', $error->errorCode);
        }
    }

    public function testADeclaredPerceptualHashMakesACopyANearMatchOfAListedImage(): void
    {
        // The hash with its first `$bits` bits (a multiple of 4) inverted.
        $flip = static function (string $hash, int $bits): string {
            for ($i = 0; $i < intdiv($bits, 4); $i++) {
                $hash[$i] = dechex(15 - hexdec($hash[$i]));
            }
            return $hash;
        };
        $mock = new MockServerClient();
        $client = $mock->client();
        $keep = ['retainContent' => true];
        $original = $client->assets->classify(['name' => 'a.png', 'content' => ['data' => 'original', 'type' => 'image/png'], 'processingOptions' => $keep]);
        $listed = $original['content']['perceptualHash'];
        $list = $client->hashLists->create(['name' => 'Removed images', 'action' => 'block']);
        $entry = $client->hashLists->addEntry(['hashListId' => $list['id'], 'assetId' => $original['id']]);
        $upload = static fn (): Asset => $client->assets->classify(['name' => 'b.png', 'content' => ['data' => 'resized', 'type' => 'image/png'], 'processingOptions' => $keep]);
        $matches = static fn (Asset $asset): array => array_map(
            static fn ($match): array => [$match['distance'], $match['action']],
            $asset['classification']['moderation']['raw']['hashMatches'],
        );

        $mock->setPerceptualHash('resized', $flip($listed, 12));
        $copy = $upload();
        $moderation = $copy['classification']['moderation'];
        self::assertSame([$flip($listed, 12), 'blocked', 'hash-list'], [$copy['content']['perceptualHash'], $moderation['decision'], $moderation['source']]);
        $match = $moderation['raw']['hashMatches'][0];
        self::assertSame([$list['id'], $entry['id']], [$match['hashListId'], $match['hashListEntryId']]);
        self::assertSame([[12, 'block']], $matches($copy));

        // A block list only flags a looser match, and ignores one more than 31 bits away.
        $mock->setPerceptualHash('resized', $flip($listed, 20));
        $copy = $upload();
        self::assertSame(['allowed', [[20, 'flag']]], [$copy['classification']['moderation']['decision'], $matches($copy)]);
        $mock->setPerceptualHash('resized', $flip($listed, 32));
        self::assertSame([], $matches($upload()));

        // A hash below quality 50 matches nothing.
        $mock->setPerceptualHash('resized', $listed, 40);
        $copy = $upload();
        self::assertSame([40, []], [$copy['content']['perceptualHashQuality'], $matches($copy)]);
        foreach ([['abc', 100], [str_repeat('0', 64), 101]] as [$hash, $quality]) {
            try {
                $mock->setPerceptualHash('resized', $hash, $quality);
                self::fail('Expected sdk/invalid-argument');
            } catch (Exception\InvalidArgumentException $error) {
                self::assertSame(SdkErrorCodes::INVALID_ARGUMENT, $error->errorCode);
            }
        }
    }

    public function testHashListEntryFromAnAssetTakesItsPerceptualHashAndGoesWithTheList(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $status = function () use ($mock): ?int {
            $requests = $mock->requests();
            return end($requests)->status;
        };
        $list = $client->hashLists->create(['name' => 'Removed images', 'action' => 'block']);
        $unhashed = self::image($mock);
        try {
            $client->hashLists->addEntry(['hashListId' => $list['id'], 'assetId' => $unhashed['id']]);
            self::fail('Expected hash-list/asset-not-hashed');
        } catch (Exception\ConflictException $error) {
            self::assertSame(ErrorCodes::HASH_LIST_ASSET_NOT_HASHED, $error->errorCode);
        }
        $hash = str_repeat('ab', 32);
        $mock->assets[$unhashed['id']]['content'] = ['perceptualHash' => $hash, 'perceptualHashQuality' => 87] + $mock->assets[$unhashed['id']]['content'];
        $entry = $client->hashLists->addEntry(['hashListId' => $list['id'], 'assetId' => $unhashed['id'], 'label' => 'Report 1042']);
        self::assertSame(201, $status());
        self::assertSame([$hash, 87, $unhashed['id'], 'Report 1042'], [$entry['hash'], $entry['quality'], $entry['assetId'], $entry['label']]);
        $again = $client->hashLists->addEntry(['hashListId' => $list['id'], 'hash' => strtoupper($hash)]);
        self::assertSame(200, $status());
        self::assertSame($entry['id'], $again['id']);
        $client->hashLists->delete(['hashListId' => $list['id']]);
        self::assertSame([], $mock->hashListEntries);
        try {
            $client->hashLists->removeEntry(['entryId' => $entry['id']]);
            self::fail('Expected hash-list/entry-not-found');
        } catch (Exception\NotFoundException $error) {
            self::assertSame(ErrorCodes::HASH_LIST_ENTRY_NOT_FOUND, $error->errorCode);
        }
    }

    public function testWaitForDecisionKeepsWaitingWhileQueuedOrProcessingEvenOnceDecided(): void
    {
        $mock = new MockServerClient();
        foreach ([['queued', 'pending'], ['processing', 'blocked'], ['completed', 'blocked']] as [$classification, $moderation]) {
            $mock->enqueueJson(['id' => 'asset-1', 'classification' => ['status' => $classification, 'moderation' => ['decision' => $moderation]]]);
        }
        $asset = $mock->client()->assets->waitForDecision(['assetId' => 'asset-1']);
        self::assertSame(['completed', 'blocked'], [$asset['classification']['status'], $asset['classification']['moderation']['decision']]);
        self::assertCount(3, $mock->requests());
    }

    public function testUploadsKeepTheTagsTheyAreCreatedWithFromAnUploadFormOrAUrl(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $uploaded = $client->assets->create(['name' => 'photo.png', 'content' => ['data' => 'png-bytes', 'type' => 'image/png'],
            'tags' => ['catalogue', 'backpacks']]);
        $site = $client->assets->create(['name' => 'site', 'url' => 'https://example.com', 'tags' => ['landing']]);
        // A file's tags travel in its upload form's options, with its other fields.
        self::assertSame(['name' => 'photo.png', 'tags' => ['catalogue', 'backpacks']], $mock->requests()[0]->body()['options']);
        self::assertSame('png-bytes', $mock->requests()[0]->body()['file']);
        self::assertSame(['catalogue', 'backpacks'], $uploaded['tags']);
        self::assertSame(['landing'], $client->assets->retrieve(['assetId' => $site['id']])['tags']);
    }

    public function testReviewsRecordTheDecidingApiKeyWithoutPersonalData(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $asset = $client->assets->classify(['name' => 'photo.png', 'content' => ['data' => 'png-bytes', 'type' => 'image/png']]);
        $client->assets->decide(['assetId' => $asset['id'], 'decision' => 'blocked', 'note' => '  Spam  ']);
        $reviews = $mock->decide($asset['id'], 'limited')['classification']['moderation']['manualReviews'];
        foreach ($reviews as $review) {
            self::assertMatchesRegularExpression('/^rev_/', $review['id']);
            self::assertIsInt($review['reviewedAt']);
        }
        // Through the API and the test hook alike, the review is the mock API key's.
        $apiKey = ['type' => 'api-key', 'id' => MockServerClient::API_KEY_ID];
        self::assertSame([['decision' => 'blocked', 'note' => 'Spam', 'decidedBy' => $apiKey, 'applied' => true],
            ['decision' => 'limited', 'note' => null, 'decidedBy' => $apiKey, 'applied' => true]],
            array_map(fn (ManualReview $review) => array_diff_key($review->toArray(), ['id' => true, 'reviewedAt' => true]), $reviews));
    }

    public function testAssetsLeaveOutTheProcessingOptionsTheyWereUploadedWith(): void
    {
        $client = (new MockServerClient())->client();
        $asset = $client->assets->classify(['name' => 'photo.png', 'content' => ['data' => 'png-bytes', 'type' => 'image/png'],
            'processingOptions' => ['retainContent' => true, 'features' => ['personDetection' => ['enabled' => true]]]]);
        $retrieved = $client->assets->retrieve(['assetId' => $asset['id']]);
        self::assertArrayNotHasKey('processingOptions', $asset);
        self::assertArrayNotHasKey('processingOptions', $retrieved);
        // The mock still keeps them: the content is kept and the person detection they turned on ran.
        self::assertSame(['stored', 'evaluated'], [$retrieved['content']['status'], $retrieved['classification']['personDetection']['status']]);
    }

    /** Sends an upload form straight to the mock, past the SDK, as another client could. */
    private static function sendForm(\GuzzleHttp\ClientInterface $http, string $query, string $options, string $file, string $type,
        string $boundary = 'b1', ?string $key = null): \Psr\Http\Message\ResponseInterface
    {
        $body = "--$boundary\r\nContent-Disposition: form-data; name=\"options\"\r\nContent-Type: application/json\r\n\r\n$options\r\n"
            . "--$boundary\r\nContent-Disposition: form-data; name=\"file\"\r\nContent-Type: $type\r\n\r\n$file\r\n--$boundary--\r\n";
        return $http->request('POST', 'https://api.calmlens.invalid/v1/projects/project-1/assets' . $query, ['http_errors' => false, 'body' => $body,
            'headers' => ['Content-Type' => "multipart/form-data; boundary=$boundary", 'X-CalmLens-Upload' => 'content']
                + ($key === null ? [] : ['Idempotency-Key' => $key])]);
    }

    /** A Guzzle client in front of the mock's PSR-18 client, for sending hand-built requests to it. */
    private static function http(MockServerClient $mock): \GuzzleHttp\ClientInterface
    {
        $session = (fn () => $this->session)->call($mock->client());
        $psr = (fn () => $this->http)->call($session);
        return new \GuzzleHttp\Client(['handler' => fn ($request) => \GuzzleHttp\Promise\Create::promiseFor($psr->sendRequest($request))]);
    }

    /** @return array{0: int, 1: ?string, 2: mixed} the status, error code and details of a response */
    private static function outcome(\Psr\Http\Message\ResponseInterface $response): array
    {
        $body = json_decode((string) $response->getBody(), true);
        return [$response->getStatusCode(), $body['code'] ?? null, $body['details'] ?? null];
    }

    public function testTheMockRefusesAssetFieldsInAnUploadQueryBeforeStoringAnything(): void
    {
        $mock = new MockServerClient();
        $http = self::http($mock);
        $form = self::sendForm($http, '?contentType=image%2Fpng&tags=d&context=%7B%7D&authorId=a', '{"name":"x"}', 'png', 'image/png');
        self::assertSame([400, ErrorCodes::UPLOAD_OPTIONS_IN_QUERY, ['fields' => ['tags', 'authorId', 'context']]], self::outcome($form));
        $text = $http->request('POST', 'https://api.calmlens.invalid/v1/projects/project-1/assets?name=x', ['http_errors' => false,
            'headers' => ['Content-Type' => 'application/json'], 'json' => ['name' => 'x', 'content' => ['plainText' => 'hi', 'type' => 'text/plain']]]);
        self::assertSame([400, ErrorCodes::UPLOAD_OPTIONS_IN_QUERY, ['fields' => ['name']]], self::outcome($text));
        self::assertSame([], $mock->assets);
    }

    public function testTheMockRefusesARawUploadThatIsNotAnUploadForm(): void
    {
        $mock = new MockServerClient();
        $response = self::http($mock)->request('POST', 'https://api.calmlens.invalid/v1/projects/project-1/assets?contentType=image%2Fpng',
            ['http_errors' => false, 'body' => 'png', 'headers' => ['Content-Type' => 'image/png', 'X-CalmLens-Upload' => 'content']]);
        self::assertSame([415, ErrorCodes::UNSUPPORTED_CONTENT_TYPE, ['contentType' => 'image/png']], self::outcome($response));
        $unknown = self::sendForm(self::http($mock), '?contentType=image%2Fpng', '{"name":"x","colour":"red"}', 'png', 'image/png');
        self::assertSame([400, ErrorCodes::INVALID_REQUEST], array_slice(self::outcome($unknown), 0, 2));
        self::assertSame('validation/unknown-field', self::outcome($unknown)[2]['issues'][0]['code']);
        self::assertSame([], $mock->assets);
    }

    public function testTheMockReplaysAnUploadFormRetriedWithANewBoundaryAndRefusesOtherOptions(): void
    {
        $mock = new MockServerClient();
        $http = self::http($mock);
        $first = self::sendForm($http, '?contentType=image%2Fpng', '{"name":"x"}', 'png', 'image/png', 'b1', 'key-1');
        $retried = self::sendForm($http, '?contentType=image%2Fpng', '{"name":"x"}', 'png', 'image/png', 'b2', 'key-1');
        self::assertSame(200, $first->getStatusCode());
        self::assertSame(['true', (string) $first->getBody()], [$retried->getHeaderLine('Idempotent-Replayed'), (string) $retried->getBody()]);
        $other = self::sendForm($http, '?contentType=image%2Fpng', '{"name":"y"}', 'png', 'image/png', 'b1', 'key-1');
        self::assertSame([409, ErrorCodes::IDEMPOTENCY_KEY_REUSED], array_slice(self::outcome($other), 0, 2));
        self::assertCount(1, $mock->assets);
    }

    public function testEveryWriteHonoursAnIdempotencyKeyAsTheApiDoes(): void
    {
        $mock = new MockServerClient();
        $folders = $mock->client()->folders;
        $first = $folders->create(['name' => 'Uploads'], ['idempotencyKey' => 'folder-1']);
        $again = $folders->create(['name' => 'Uploads'], ['idempotencyKey' => 'folder-1']);
        // The repeat replays the first response: no second folder.
        self::assertSame($first->id, $again->id);
        self::assertSame('true', $again->getLastResponse()?->header('Idempotent-Replayed'));
        self::assertCount(1, $folders->list()['items']);
        // The same key on a different request is refused.
        self::assertSame(ErrorCodes::IDEMPOTENCY_KEY_REUSED, self::code(fn () => $folders->create(['name' => 'Other'], ['idempotencyKey' => 'folder-1'])));
        // A repeated keyed delete replays its success instead of failing as not found.
        $folders->delete(['folderId' => $first->id], ['idempotencyKey' => 'delete-1']);
        $folders->delete(['folderId' => $first->id], ['idempotencyKey' => 'delete-1']);
        self::assertSame(ErrorCodes::FOLDER_NOT_FOUND, self::code(fn () => $folders->delete(['folderId' => $first->id])));
    }

    public function testTheMockStoresPlainTextSentAsJson(): void
    {
        $mock = new MockServerClient(moderate: fn (MockModerationInput $input) => $input->content->bytes === 'hello there' ? 'blocked' : 'allowed');
        $asset = $mock->client()->assets->classify(['name' => 'note.txt', 'content' => ['plainText' => 'hello there', 'type' => 'text/plain'],
            'externalId' => 'note-1', 'authorId' => 'pupil-7']);
        self::assertSame(['blocked', 'note-1', 'pupil-7'], [$asset['classification']['moderation']['decision'], $asset['externalId'], $asset['authorId']]);
        self::assertSame(['wait' => 'true'], $mock->requests()[0]->query);
        self::assertSame(['name' => 'note.txt', 'externalId' => 'note-1', 'authorId' => 'pupil-7',
            'content' => ['plainText' => 'hello there', 'type' => 'text/plain']], $mock->requests()[0]->body());
    }

    public function testPlainTextWithoutATypeIsTextPlainAsTheApiDefaultsIt(): void
    {
        $mock = new MockServerClient();
        $asset = $mock->client()->assets->create(['name' => 'comment', 'content' => ['plainText' => 'Lovely photo!']]);
        self::assertSame('plaintext-document', $asset['type']);
        self::assertSame(['name' => 'comment', 'content' => ['plainText' => 'Lovely photo!', 'type' => 'text/plain']], $mock->requests()[0]->body());
        // The mock itself defaults the type too, for a request sent without the SDK.
        $raw = self::http($mock)->request('POST', 'https://api.calmlens.invalid/v1/projects/project-1/assets?wait=false',
            ['headers' => ['Content-Type' => 'application/json'], 'json' => ['name' => 'raw', 'content' => ['plainText' => 'hi']]]);
        self::assertSame('plaintext-document', json_decode((string) $raw->getBody(), true)['type']);
        // Other content still needs its type.
        $error = self::code(fn () => $mock->client()->assets->create(['name' => 'photo', 'content' => ['base64' => 'cG5n']]));
        self::assertSame(ErrorCodes::UNSUPPORTED_UPLOAD_TYPE, $error);
    }

    /** Like the API, a reply keeps the references whose text fits the characters CalmLens reads, each post read up to its own cap. */
    public function testTheMockKeepsTheContextReferencesWhoseTextFits(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $post = fn (string $text): string => $client->text->classify(['text' => $text])->id;
        $image = self::image($mock)->id;
        [$older, $newer] = [$post(str_repeat('a', 1500)), $post(str_repeat('é', 400))];
        $long = $post(str_repeat('b', 2500));
        $reply = fn (array $ids) => array_map(fn ($item) => $item->assetId,
            $client->text->classify(['text' => 'Same to you', 'context' => ['items' => array_map(fn ($id) => ['assetId' => $id], $ids)]])->context->items);
        // Characters are code points: 1,500 and 400 fit in 2,000, though the newer post's UTF-8 bytes would not.
        self::assertSame([$older, $newer], $reply([$older, $newer]));
        self::assertSame([$long], $reply([$older, $long]));
        // A post is read to 2,000 characters, which leaves room for one without text.
        self::assertSame([$image, $long], $reply([$image, $long]));
    }

    /** The SDK refuses these types itself, so each is sent past it, straight to the mock, as another client could. */
    public function testTheMockRefusesUploadsOfTypesTheApiRefuses(): void
    {
        $mock = new MockServerClient();
        $http = self::http($mock);
        $fixture = json_decode(file_get_contents(__DIR__ . '/../../ruby/testdata/upload-mime-types.json'), true, 512, JSON_THROW_ON_ERROR);
        foreach ($fixture['refused'] as $type) {
            $response = self::sendForm($http, '?sizeInBytes=5&contentType=' . rawurlencode($type), '{"name":"x"}', 'hello', $type);
            $body = json_decode((string) $response->getBody(), true);
            self::assertSame([415, ErrorCodes::UNSUPPORTED_UPLOAD_TYPE, ['mimeType' => $type, 'source' => 'calmlens']],
                [$response->getStatusCode(), $body['code'] ?? null, $body['details'] ?? null], $type);
        }
        self::assertSame([], $mock->assets);
    }

    public function testEventsNameTheApiKeyThePipelineOrTheReviewerAsTheirActor(): void
    {
        $mock = new MockServerClient(moderate: fn () => 'blocked');
        $client = $mock->client();
        $asset = self::image($mock);
        $mock->decide($asset['id'], 'purged');
        $actors = array_map(fn (array $event) => [$event['type'], $event['actor']], $mock->events);
        self::assertSame([
            ['asset.uploaded', ['type' => 'api-key', 'id' => MockServerClient::API_KEY_ID]],
            ['asset.classified', ['type' => 'automated', 'id' => null]],
            ['asset.blocked', ['type' => 'automated', 'id' => null]],
            ['asset.content-removed', ['type' => 'user', 'id' => null]],
            ['asset.purged', ['type' => 'user', 'id' => null]],
        ], $actors);
        $facts = array_merge(...array_map(fn (array $event) => array_column($event['facts'], 'key'), $mock->events));
        self::assertNotContains('decided-by', $facts);
        self::assertSame(['type' => 'api-key', 'id' => MockServerClient::API_KEY_ID], $mock->enqueueEvent(['type' => 'asset.allowed'])->actor->toArray());
        self::assertSame(['type' => 'system', 'id' => null], $mock->enqueueEvent(['type' => 'asset.allowed', 'actor' => ['type' => 'system', 'id' => null]])->actor->toArray());
        $client->assets->removeContent(['assetId' => $asset['id']]);
        self::assertSame(['asset.content-removed', ['type' => 'api-key', 'id' => MockServerClient::API_KEY_ID]], [end($mock->events)['type'], end($mock->events)['actor']]);
    }

    public function testTheEventsFeedRefusesUnknownTypesAndPagesThroughTheRequestedOnes(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $error = self::error(fn () => $client->events->list(['types' => ['asset.uploaded', 'not a type']]));
        self::assertSame([ErrorCodes::INVALID_REQUEST, ['types']], [$error->errorCode, array_column($error->details['issues'], 'path')]);
        self::assertSame(SdkErrorCodes::INVALID_ARGUMENT, self::code(fn () => $client->events->list(['types' => ['asset.uploaded,asset.blocked']])));
        self::assertSame(SdkErrorCodes::INVALID_ARGUMENT, self::code(fn () => $client->events->list(['types' => 'asset.uploaded'])));
        $start = $client->events->list(['types' => ['asset.deleted']]);
        // No types is the whole feed, so its cursor works without the filter.
        $all = $client->events->list(['types' => []]);
        $client->events->list(['cursor' => $all['nextCursor']]);
        foreach (range(1, 3) as $index) {
            $asset = self::image($mock);
            $client->assets->delete(['assetId' => $asset['id']]);
        }
        $pages = iterator_to_array($client->events->list(['cursor' => $start['nextCursor'], 'types' => ['asset.deleted'], 'pageSize' => 2])->autoPagingPages(), false);
        self::assertSame([['asset.deleted', 'asset.deleted'], ['asset.deleted']],
            array_map(fn (EventCollection $page) => array_map(fn (Event $event) => $event->type, $page->items), $pages));
    }

    public static function configurationOperations(): iterable
    {
        yield ['uploadPresets.list', fn ($client) => $client->uploadPresets->list()];
        yield ['uploadPresets.each', fn ($client) => iterator_to_array($client->uploadPresets->each())];
        yield ['uploadPresets.ensure', fn ($client) => $client->uploadPresets->ensure(['uploadPresets' => [['key' => 'a', 'name' => 'A']]])];
        yield ['uploadPresets.delete', fn ($client) => $client->uploadPresets->delete(['uploadPresetId' => 'preset-1'])];
        yield ['projectSettings.get', fn ($client) => $client->projectSettings->get()];
        yield ['projectSettings.update', fn ($client) => $client->projectSettings->update(['settings' => []])];
        yield ['metadataFields.list', fn ($client) => $client->metadataFields->list()];
        yield ['metadataFields.ensure', fn ($client) => $client->metadataFields->ensure(['fields' => [['id' => 'a']]])];
        yield ['metadataFields.delete', fn ($client) => $client->metadataFields->delete(['fieldId' => 'a'])];
    }

    /** `failNextRequest` targets each configuration operation by name, and leaves other requests alone. */
    #[DataProvider('configurationOperations')]
    public function testFailNextRequestTargetsConfigurationOperations(string $operation, callable $call): void
    {
        self::assertContains($operation, MockServerClient::OPERATIONS);
        $mock = new MockServerClient();
        $mock->failNextRequest(ErrorCodes::INTERNAL_ERROR, $operation);
        $mock->client()->lenses->list();
        self::assertSame(1, $mock->pending());
        self::assertSame(ErrorCodes::INTERNAL_ERROR, self::code(fn () => $call($mock->client())));
        self::assertSame(0, $mock->pending());
    }

    /** PHP's empty array is sent as the empty object the API's schema takes for settings. */
    public function testEmptyProjectSettingsAreSentAsAnObject(): void
    {
        $mock = new MockServerClient();
        $mock->client()->projectSettings->update(['settings' => []]);
        $requests = $mock->requests();
        self::assertSame('{"settings":{}}', (string) end($requests)->request->getBody());
    }

    public function testEnsuringAnUploadPresetReplacesItsDefinitionAndListsOldestFirst(): void
    {
        $mock = new MockServerClient();
        $presets = $mock->client()->uploadPresets;
        $first = $presets->ensure(['uploadPresets' => [['key' => 'first', 'name' => 'First', 'allowedContentTypes' => ['image/*', 'image/*'], 'revealDecision' => true]]])['uploadPresets'][0];
        self::assertSame(['image/*'], $first['allowedContentTypes']);
        $presets->ensure(['uploadPresets' => [['key' => 'second', 'name' => 'Second'], ['key' => 'third', 'name' => 'Third']]]);
        // Fields left out return to their defaults, which is a change.
        $replaced = $presets->ensure(['uploadPresets' => [['key' => 'first', 'name' => 'First']]])['uploadPresets'][0];
        self::assertSame([$first['id'], 2, null, false], [$replaced['id'], $replaced['revision'], $replaced['allowedContentTypes'], $replaced['revealDecision']]);
        self::assertSame(['first', 'second', 'third'], array_column(iterator_to_array($presets->each(['pageSize' => 2]), false), 'key'));
        self::assertSame(['third', 'second'], array_column($presets->list(['sort' => '-createdAt', 'pageSize' => 2])['items'], 'key'));
        $conflict = self::error(fn () => $presets->ensure(['uploadPresets' => [['key' => 'first', 'revision' => 1, 'name' => 'Stale']]]));
        self::assertSame([ErrorCodes::UPLOAD_PRESET_REVISION_CONFLICT, 'first', 2], [$conflict->errorCode, $conflict->details['key'], $conflict->details['revision']]);
    }

    public function testSettingsAndMetadataFieldsShareARevisionThatOnlyARealChangeBumps(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        // Sending the defaults changes nothing.
        self::assertSame(1, $client->projectSettings->update(['settings' => ['blockUnmoderatedAssets' => true, 'humanReview' => ['allowedSamplePercent' => 0]]])['revision']);
        $review = $client->projectSettings->update(['settings' => ['humanReview' => ['allowedSamplePercent' => 5]]]);
        self::assertSame([2, ['allowedSamplePercent' => 5, 'restrictedSamplePercent' => 0, 'uncertaintyMarginPercent' => 0, 'reviewMissingEvidence' => false]],
            [$review->revision, $review->settings->humanReview->toArray()]);
        // Settings left out return to their defaults.
        self::assertSame([3, 0], [($reset = $client->projectSettings->update(['settings' => []]))['revision'], $reset['settings']['humanReview']['allowedSamplePercent']]);

        $user = ['id' => 'userId', 'title' => 'User', 'type' => 'string'];
        $order = ['id' => 'orderId', 'title' => 'Order', 'type' => 'string'];
        self::assertSame(4, $client->metadataFields->ensure(['fields' => [$user, $order]])['revision']);
        self::assertSame(4, $client->metadataFields->ensure(['fields' => [$order]])['revision']);
        // A field is replaced in place and the fields left out stay.
        $renamed = ['title' => 'Customer'] + $user;
        $fields = $client->metadataFields->ensure(['fields' => [$renamed]]);
        self::assertSame([5, ['userId', 'orderId'], 'Customer'], [$fields['revision'], array_column($fields['fields'], 'id'), $fields['fields'][0]['title']]);
        self::assertSame(ErrorCodes::PROJECT_SETTINGS_REVISION_CONFLICT, self::code(fn () => $client->metadataFields->delete(['fieldId' => 'userId', 'revision' => 4])));
        self::assertSame(['userId', 'orderId'], array_column($client->metadataFields->list()['fields'], 'id'));
        $client->metadataFields->delete(['fieldId' => 'userId', 'revision' => 5]);
        self::assertSame([6, 6], [$client->metadataFields->list()['revision'], $client->projectSettings->get()['revision']]);
    }

    /** Every asset leaving the mock carries the `resource.sequence` of its latest event, or 0 before its first. */
    public function testAssetsCarryTheSequenceOfTheirLatestEventWhereverTheyLeaveTheMock(): void
    {
        $seen = [];
        $mock = new MockServerClient(moderate: function (MockModerationInput $input) use (&$seen): string {
            $seen[] = $input->asset['sequence'];
            return 'allowed';
        });
        $client = $mock->client();
        $asset = self::image($mock);
        // Moderation saw the asset before its first event; the upload then added asset.uploaded,
        // asset.classified and asset.allowed.
        self::assertSame([0], $seen);
        self::assertSame(3, $asset['sequence']);
        self::assertSame(3, end($mock->events)['resource']['sequence']);
        self::assertSame(4, $mock->decide($asset['id'], 'blocked')['sequence']);
        self::assertSame(4, $client->assets->retrieve(['assetId' => $asset['id']])['sequence']);
        self::assertSame([4], array_column($client->assets->list()['items'], 'sequence'));
        self::assertSame([4], array_map(fn ($match) => $match['asset']['sequence'], $client->assets->search(['query' => 'photo'])['items']));
        self::assertArrayNotHasKey('sequence', $mock->assets[$asset['id']]);
        $mock->enqueueEvent(['type' => 'asset.allowed', 'assetId' => $asset['id']]);
        self::assertSame(5, $client->assets->retrieve(['assetId' => $asset['id']])['sequence']);

        $quiet = $mock->assets[$asset['id']];
        $quiet['id'] = 'asset_quietquietquietquiet';
        $quiet['externalId'] = null;
        $mock->assets[$quiet['id']] = $quiet;
        self::assertSame(0, $client->assets->retrieve(['assetId' => $quiet['id']])['sequence']);

        $queued = new MockServerClient();
        $pending = $queued->client()->assets->create(['name' => 'later.png', 'content' => ['data' => 'png', 'type' => 'image/png']]);
        self::assertSame([1, 3], [$pending['sequence'], $queued->completeProcessing($pending['id'])['sequence']]);
    }

    /** Events name their asset and carry no copy of it, in the feed, from enqueueEvent and in a delivery. */
    public function testEventsCarryNoAssetSnapshot(): void
    {
        $mock = new MockServerClient();
        $start = $mock->client()->events->list();
        $asset = self::image($mock);
        $filter = ['assetId' => $asset['id'], 'types' => ['asset.blocked']];
        $filtered = $mock->client()->events->list($filter);
        $event = $mock->enqueueEvent(['type' => 'asset.blocked', 'assetId' => $asset['id']]);
        self::assertArrayNotHasKey('asset', $event->toArray());
        self::assertInstanceOf(EventResource::class, $event->resource);
        self::assertSame(['kind' => 'asset', 'id' => $asset['id'], 'sequence' => 2], $event['resource']->toArray());
        self::assertArrayNotHasKey('assetId', $event->toArray());
        $listed = $mock->client()->events->list(['cursor' => $start['nextCursor']])['items'];
        self::assertSame([[$asset['id'], 1, false], [$asset['id'], 2, false]],
            array_map(fn (Event $item) => [$item->resource?->id, $item->resource?->sequence, array_key_exists('asset', $item->toArray())], $listed));
        $mock->enqueueEvent(['type' => 'asset.blocked', 'assetId' => 'asset_00000000000000000000']);
        self::assertSame([$event['id']], array_map(fn (Event $item) => $item['id'],
            $mock->client()->events->list(['cursor' => $filtered['nextCursor'], ...$filter])['items']));
        $delivery = json_decode((string) $mock->webhookRequest($event, 'https://example.com/hook', 'secret')->getBody(), true);
        self::assertArrayNotHasKey('asset', $delivery);
        self::assertSame(['kind' => 'asset', 'id' => $asset['id'], 'sequence' => 2], $delivery['resource']);
        self::assertNull($mock->enqueueEvent(['type' => 'api-key.created'])->resource);
    }

    /** retrieveAsset reads the event's asset as it is now, and sends nothing for an event without one. */
    public function testRetrieveAssetReadsTheEventsAssetAsItIsNow(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $asset = self::image($mock);
        $event = $mock->enqueueEvent(['type' => 'asset.allowed', 'assetId' => $asset['id']]);
        $mock->decide($asset['id'], 'blocked');
        $mock->clearRequests();
        $now = $client->events->retrieveAsset($event);
        self::assertInstanceOf(Asset::class, $now);
        self::assertSame([$asset['id'], 'blocked', 3], [$now['id'], $now['classification']['moderation']['decision'], $now['sequence']]);
        self::assertGreaterThan($event->resource?->sequence, $now['sequence']);
        self::assertSame(200, $now->getLastResponse()?->status);
        self::assertSame([['GET', '/assets/' . $asset['id']]], array_map(fn ($request) => [$request->method, $request->path], $mock->requests()));
        self::assertSame($asset['id'], $client->events->retrieveAsset(['resource' => ['kind' => 'asset', 'id' => $asset['id'], 'sequence' => 1]])?->id);

        $mock->clearRequests();
        self::assertNull($client->events->retrieveAsset($mock->enqueueEvent(['type' => 'api-key.created'])));
        self::assertNull($client->events->retrieveAsset(['type' => 'api-key.created', 'resource' => null]));
        self::assertNull($client->events->retrieveAsset(['type' => 'api-key.created', 'resource' => ['kind' => 'api-key', 'id' => 'key_1', 'sequence' => 1]]));
        self::assertNull($client->events->retrieveAsset(['type' => 'project.member-joined', 'resource' => ['kind' => 'member', 'id' => 'mem_1', 'sequence' => 1]]));
        self::assertSame([], $mock->requests());

        $mock->failNextRequest(ErrorCodes::ASSET_NOT_FOUND, 'events.retrieveAsset');
        try {
            $client->events->retrieveAsset($event);
            self::fail('Expected the failure for events.retrieveAsset');
        } catch (Exception\NotFoundException $error) {
            self::assertSame(ErrorCodes::ASSET_NOT_FOUND, $error->errorCode);
        }
        try {
            $client->events->retrieveAsset(['resource' => ['kind' => 'asset', 'id' => 7, 'sequence' => 1]]);
            self::fail('Expected an invalid argument');
        } catch (Exception\InvalidArgumentException $error) {
            self::assertSame(SdkErrorCodes::INVALID_ARGUMENT, $error->errorCode);
        }
    }

    /** Like the API, the duplicate external ID error names the asset that already holds it. */
    public function testADuplicateExternalIdNamesTheAssetHoldingIt(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $holder = self::image($mock);
        $other = $client->assets->create(['name' => 'other.png', 'content' => ['data' => 'png', 'type' => 'image/png']]);
        $attempts = [
            'upload' => fn () => self::image($mock),
            'update' => fn () => $client->assets->update(['assetId' => $other['id'], 'externalId' => 'post-1']),
        ];
        foreach ($attempts as $label => $attempt) {
            try {
                $attempt();
                self::fail("Expected $label to refuse the duplicate external ID");
            } catch (Exception\ConflictException $error) {
                self::assertSame([ErrorCodes::DUPLICATE_EXTERNAL_ID, ['assetId' => $holder['id']]], [$error->errorCode, $error->details], $label);
            }
        }
    }

    public function testReviewRequestsRefuseHeldAndChildAssets(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $keep = ['retainContent' => true];
        $held = $client->assets->classify(['name' => 'held.png', 'content' => ['data' => 'held', 'type' => 'image/png'], 'processingOptions' => $keep]);
        $mock->assets[$held['id']]['content']['safetyHold'] = ['reason' => 'suspected-csam'];
        $child = $client->assets->classify(['name' => 'frame.png', 'content' => ['data' => 'frame', 'type' => 'image/png'], 'processingOptions' => $keep]);
        $mock->assets[$child['id']]['parentId'] = $held['id'];
        try {
            $client->assets->requestReview(['assetId' => $held['id']]);
            self::fail('Expected asset/held');
        } catch (CalmLensException $error) {
            self::assertSame([ErrorCodes::ASSET_HELD, 423, ['hold' => 'safety']], [$error->errorCode, $error->status, $error->details]);
        }
        try {
            $client->assets->requestReview(['assetId' => $child['id'], 'note' => 'Reported']);
            self::fail('Expected asset/not-reviewable');
        } catch (Exception\ConflictException $error) {
            self::assertSame([ErrorCodes::ASSET_NOT_REVIEWABLE, ['reason' => 'child-asset']], [$error->errorCode, $error->details]);
        }
        self::assertNull($client->assets->retrieve(['assetId' => $child['id']])->classification->moderation->pendingReview);
    }

    public function testServeUrlNeedsAnAbsoluteUrlAndAContentTypeAndComparesUrlsNormalized(): void
    {
        $mock = new MockServerClient(apiKey: MockServerClient::createApiKey([['actions' => ['assets:download'], 'folderId' => null, 'includeSubfolders' => true]]));
        foreach ([['/photo', 'image/png'], ['https://example.test/photo', ' ']] as [$url, $type]) {
            self::assertSame(SdkErrorCodes::INVALID_ARGUMENT, self::code(fn () => $mock->serveUrl($url, 'bytes', $type)));
        }
        $mock->serveUrl('HTTPS://Example.test:443/photo', 'first', 'image/png');
        $mock->serveUrl('https://example.test/photo', 'second', 'image/png');
        $asset = $mock->client()->assets->classify(['name' => 'photo', 'url' => 'https://example.test/photo', 'processingOptions' => ['retainContent' => true]]);
        self::assertSame('second', (string) $mock->client()->cdn->serve(['assetId' => $asset['id'], 'resource' => 'original'])->getBody());
    }

    public function testFailRequestsTakesTheRequestsEarlierFailuresLeaveUntilCleared(): void
    {
        $mock = new MockServerClient();
        $mock->failNextRequest('server/internal-error')->failRequests('timeout');
        $codes = [];
        for ($i = 0; $i < 3; $i++) {
            $codes[] = self::code(fn () => $mock->client()->folders->list());
        }
        self::assertSame(['server/internal-error', 'sdk/timeout', 'sdk/timeout'], $codes);
        $mock->clearFailures();
        self::assertSame([], $mock->client()->folders->list()['items']);
        self::assertSame(0, $mock->pending());
    }
}

