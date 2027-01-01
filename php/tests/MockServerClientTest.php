<?php

declare(strict_types=1);

use CalmLens\Assets;
use CalmLens\CalmLensException;
use CalmLens\ErrorCodes;
use CalmLens\Exception;
use CalmLens\Model\Asset;
use CalmLens\Model\Event;
use CalmLens\Model\EventCollection;
use CalmLens\Model\EventResource;
use CalmLens\Model\AssetHistoryEntry;
use CalmLens\Model\AuthorRules;
use CalmLens\Model\AuthorSignalRules;
use CalmLens\Model\Moderation;
use CalmLens\SdkErrorCodes;
use CalmLens\ServerClient;
use CalmLens\Webhooks;
use CalmLens\Testing\MockDecision;
use CalmLens\Testing\MockModerationInput;
use CalmLens\Testing\MockServerClient;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class MockServerClientTest extends TestCase
{
    public function testFilteredVersions(): void
    {
        $assets = (new MockServerClient())->client()->assets;
        $first = $assets->classify(['name' => 'one', 'externalId' => 'post', 'content' => ['plainText' => 'one', 'type' => 'text/plain']]);
        $next = $assets->createVersion(['name' => 'two', 'externalId' => 'post', 'content' => ['plainText' => 'two', 'type' => 'text/plain']]);
        self::assertNotSame($first->id, $next->id);
        self::assertTrue($next->isProcessing());
        self::assertSame('allowed', $first->decision());
        $page = $assets->list(['filter' => CalmLens\AssetFilter::decision()->eq('allowed')]);
        self::assertSame([$first->id], array_map(static fn (Asset $a) => $a->id, $page->items));
        try {
            $assets->waitForDelivery(['assetId' => $first->id, 'resource' => 'preview', 'timeout' => 0]);
            self::fail('Text has no preview');
        } catch (CalmLensException $error) {
            self::assertSame('sdk/timeout', $error->errorCode);
        }
    }


    private static function image(MockServerClient $mock, string $visibility = 'public'): Asset
    {
        return $mock->client()->assets->create([
            'name' => 'photo.png', 'visibility' => $visibility, 'externalId' => 'post-1',
            'content' => ['data' => 'png-bytes', 'type' => 'image/png'],
            'processingOptions' => ['retainContent' => true],
        ]);
    }

    /** A mock API error carries the server timing a live one does. */
    public function testApiErrorsCarryServerTiming(): void
    {
        $mock = new MockServerClient();
        try {
            $mock->client()->assets->retrieve(['assetId' => 'asset_00000000000000000000']);
            self::fail('expected asset/not-found');
        } catch (CalmLensException $error) {
            self::assertSame('asset/not-found', $error->errorCode);
            self::assertSame([[], false], [$error->serverTiming()['phases'], $error->serverTiming()['cold']]);
            self::assertNotNull($error->clientOverheadMs());
        }
    }

    /** `harassment.insult` is a test input signal; the qualifier it declares is harassment-abuse. */
    public function testFlagRefusesAnUnknownQualifierWithTheTestInputDetails(): void
    {
        try {
            MockDecision::of('blocked')->flag('harassment', 0.93, ['harassment-insult' => 0.91]);
            self::fail('expected sdk/invalid-argument');
        } catch (CalmLensException $error) {
            self::assertSame('sdk/invalid-argument', $error->errorCode);
            self::assertSame(['category' => 'harassment', 'qualifier' => 'harassment-insult', 'reason' => 'unknown-qualifier'],
                array_intersect_key($error->details, array_flip(['category', 'qualifier', 'reason'])));
            self::assertContains('harassment-abuse', $error->details['allowed']);
        }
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
        // The simulated network failure gets no response, so no timing, as live; the in-memory
        // API's answers carry Server-Timing with the time it took as the total.
        self::assertNull($attempts[0]['serverTiming']);
        self::assertNull($attempts[0]['clientOverheadMs']);
        foreach (array_slice($attempts, 1) as $attempt) {
            $timing = $attempt['serverTiming'];
            self::assertSame([[], false], [$timing['phases'], $timing['cold']]);
            self::assertGreaterThanOrEqual(0, $timing['totalMs']);
            self::assertLessThanOrEqual($attempt['durationMs'], $timing['totalMs']);
            self::assertEqualsWithDelta($attempt['durationMs'] - $timing['totalMs'], $attempt['clientOverheadMs'], 0.001);
        }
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
    public function testSignedAssetUrlsExpireByTheMocksClockAndNeedTheKeyThatSignedThem(): void
    {
        $now = 1000;
        $mock = new MockServerClient(now: function () use (&$now): int { return $now; });
        $asset = $mock->decide(self::image($mock, 'private')['id'], 'allowed');
        $signed = $mock->client()->cdn->signAssetUrl(['assetId' => $asset['id'], 'expiresIn' => 60, 'resource' => 'original']);
        self::assertSame(61000, $signed['expiresAt']);
        // Signing sends nothing: the only request is the upload.
        self::assertSame(['/projects/project-1/assets'], array_map(fn ($request) => $request->path, $mock->requests()));
        $now = $signed['expiresAt'] - 1;
        self::assertSame('png-bytes', (string) $mock->fetchCdn($signed['url'])->getBody());
        $now = $signed['expiresAt'];
        $expired = $mock->fetchCdn($signed['url']);
        self::assertSame([403, ErrorCodes::SIGNED_URL_EXPIRED], [$expired->getStatusCode(), json_decode((string) $expired->getBody(), true)['code']]);
        $now = 1000;
        // A grant another key signed is invalid, and one whose key may no longer share the asset is refused.
        $other = MockServerClient::signAssetUrl('another-key', strstr($signed['url'], '/assets/', true), $asset['projectId'],
            ['assetId' => $asset['id'], 'resource' => 'original'], $now);
        $refused = $mock->fetchCdn($other['url']);
        self::assertSame([403, ErrorCodes::SIGNED_URL_INVALID], [$refused->getStatusCode(), json_decode((string) $refused->getBody(), true)['code']]);
        $mock->setApiKeyGrants([['actions' => ['assets:download'], 'folderId' => null, 'includeSubfolders' => true]]);
        $unshared = $mock->fetchCdn($signed['url']);
        self::assertSame([403, ErrorCodes::SIGNED_URL_SIGNER_CANNOT_SHARE], [$unshared->getStatusCode(), json_decode((string) $unshared->getBody(), true)['code']]);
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
        self::assertSame([403, ErrorCodes::SIGNED_URL_NOT_GRANTED], [$refused->getStatusCode(), json_decode((string) $refused->getBody(), true)['code']]);
        self::assertSame($asset['id'], $mock->client()->cdn->getAssetInfo($original)['id']);
    }

    /** A URL signed with a transform locks those options while allowing format, dpr and /info. */
    public function testSignedTransformUrlLocksTransformOptionsWhileAllowingFormatDprAndInfo(): void
    {
        $mock = new MockServerClient();
        $asset = $mock->decide(self::image($mock, 'private')['id'], 'allowed');
        $url = $mock->client()->cdn->signAssetUrl([
            'assetId' => $asset['id'],
            'transform' => 'width=640,overlays.0.text=Sample,format=avif',
        ])['url'];
        $base = strstr($url, '/rendered/', true);
        self::assertIsString($base);
        self::assertSame([200, 'png-bytes'], [$mock->fetchCdn($url)->getStatusCode(), (string) $mock->fetchCdn($url)->getBody()]);
        $varied = $mock->fetchCdn(str_replace('format=avif', 'format=webp,dpr=2', $url));
        self::assertSame([200, 'png-bytes'], [$varied->getStatusCode(), (string) $varied->getBody()]);
        self::assertSame(200, $mock->fetchCdn($base . '/info')->getStatusCode());
        foreach ([
            $base . '/rendered/width=640',
            $base . '/rendered',
            $base . '/rendered/@sm',
            $base . '/original',
            $base . '/preview/width=640,overlays.0.text=Sample,format=avif',
        ] as $blocked) {
            $response = $mock->fetchCdn($blocked);
            self::assertSame([403, ErrorCodes::SIGNED_URL_NOT_GRANTED], [$response->getStatusCode(), json_decode((string) $response->getBody(), true)['code']]);
        }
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
            $client->assets->retrieve(['assetId' => 'asset_00000000000000000000']);
            self::fail('Expected the queued error');
        } catch (CalmLensException $error) {
            self::assertSame(['server/unavailable', 503], [$error->errorCode, $error->status]);
        }
        self::assertSame(0, $mock->pending());
        try {
            $client->assets->retrieve(['assetId' => 'asset_00000000000000000000']);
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

    public function testTheTrashTakesAndRestoresChildAssetsWithTheirParentAndABatchRefusesToNameAChild(): void
    {
        $time = 1_700_000_000_000;
        $mock = new MockServerClient(now: function () use (&$time) { return $time; });
        $client = $mock->client();
        $parent = self::image($mock);
        $childId = 'asset_' . str_repeat('c', 20);
        $mock->assets[$childId] = ['id' => $childId, 'parentId' => $parent->id, 'externalId' => null] + $parent->toArray();
        foreach ([Assets::BATCH_DELETE, Assets::BATCH_DELETE_PERMANENTLY, Assets::BATCH_RESTORE] as $operation) {
            self::assertSame(ErrorCodes::ASSET_CHILD_NOT_DELETABLE,
                self::code(fn () => $client->assets->batch(['assetIds' => [$parent->id, $childId], 'operation' => $operation])));
        }
        foreach ([false, true] as $permanent) {
            self::assertSame(ErrorCodes::ASSET_CHILD_NOT_DELETABLE,
                self::code(fn () => $client->assets->delete(['assetId' => $childId, 'permanent' => $permanent])));
        }
        self::assertSame(ErrorCodes::ASSET_NOT_TRASHED, self::code(fn () => $client->assets->restore(['assetId' => $parent->id])));

        $client->assets->delete(['assetId' => $parent->id]);
        // A trashed asset acts as deleted unless it's asked for with `includeTrashed`.
        self::assertSame(ErrorCodes::ASSET_NOT_FOUND, self::code(fn () => $client->assets->retrieve(['assetId' => $childId])));
        self::assertSame([$time, $time], [$client->assets->retrieve(['assetId' => $parent->id, 'includeTrashed' => true])->trashedAt,
            $client->assets->retrieve(['assetId' => $childId, 'includeTrashed' => true])->trashedAt]);
        self::assertSame([], $client->assets->list()->items);
        self::assertEqualsCanonicalizing([$parent->id, $childId],
            array_map(fn (Asset $asset) => $asset->id, $client->assets->list(['trashed' => true])->items));

        // Deleting it again, alone or in a batch, finds nothing: it never purges from the trash.
        self::assertSame(ErrorCodes::ASSET_NOT_FOUND, self::code(fn () => $client->assets->delete(['assetId' => $parent->id])));
        self::assertSame(ErrorCodes::ASSET_NOT_FOUND,
            self::code(fn () => $client->assets->batch(['assetIds' => [$parent->id], 'operation' => Assets::BATCH_DELETE])));
        self::assertSame($time, $client->assets->retrieve(['assetId' => $parent->id, 'includeTrashed' => true])->trashedAt);

        $restored = $client->assets->restore(['assetId' => $parent->id]);
        self::assertSame([null, null], [$restored->trashedAt, $client->assets->retrieve(['assetId' => $childId])->trashedAt]);
        self::assertSame(['asset.trashed', 'asset.restored'], array_map(fn (Event $event) => $event->type,
            $client->events->list(['assetId' => $parent->id, 'since' => 0, 'types' => ['asset.trashed', 'asset.restored']])->items));
    }

    public function testDeletingPermanentlyNeedsTheTrashPermissionAndSkipsTheTrash(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $live = self::image($mock);
        $trashed = $client->assets->create(['name' => 'b.png', 'content' => ['data' => 'b', 'type' => 'image/png']]);
        $client->assets->delete(['assetId' => $trashed->id]);
        $mock->setApiKeyGrants([['actions' => ['assets:delete'], 'folderId' => null, 'includeSubfolders' => true]]);
        foreach ([$live->id, $trashed->id] as $id) {
            self::assertSame(ErrorCodes::AUTH_PERMISSION_DENIED, self::code(fn () => $client->assets->delete(['assetId' => $id, 'permanent' => true])));
        }
        // One asset the key can't delete for good refuses the whole batch.
        self::assertSame(ErrorCodes::AUTH_PERMISSION_DENIED, self::code(fn () => $client->assets->batch(
            ['assetIds' => [$live->id, $trashed->id], 'operation' => Assets::BATCH_DELETE_PERMANENTLY])));
        self::assertSame($live->id, $client->assets->retrieve(['assetId' => $live->id])->id);

        $mock->setApiKeyGrants([['actions' => ['assets:delete', 'assets:trash'], 'folderId' => null, 'includeSubfolders' => true]]);
        self::assertNull($client->assets->delete(['assetId' => $live->id, 'permanent' => true])->asset);
        $batch = $client->assets->batch(['assetIds' => [$trashed->id], 'operation' => Assets::BATCH_DELETE_PERMANENTLY]);
        foreach ([$live->id, $trashed->id] as $id) {
            self::assertSame(ErrorCodes::ASSET_NOT_FOUND, self::code(fn () => $client->assets->retrieve(['assetId' => $id, 'includeTrashed' => true])));
        }
        $deleted = $client->events->list(['since' => 0, 'types' => ['asset.deleted']])->items;
        self::assertSame([[$live->id, null], [$trashed->id, $batch['batchId']]], array_map(fn (Event $event) => [$event->resource?->id,
            array_column(array_map(fn ($fact) => ['key' => $fact->key, 'value' => $fact->value], $event->facts), 'value', 'key')['batch-id'] ?? null], $deleted));
        self::assertSame([], $client->events->list(['since' => 0, 'types' => ['asset.trashed'], 'assetId' => $live->id])->items);

        $response = self::http($mock)->request('DELETE', 'https://api.calmlens.invalid/v1/assets/' . $live->id . '?permanent=yes',
            ['http_errors' => false]);
        self::assertSame([400, ErrorCodes::VALIDATION_INVALID_REQUEST], array_slice(self::outcome($response), 0, 2));
        self::assertSame([['validation/invalid-type', 'permanent']],
            array_map(fn (array $issue) => [$issue['code'], $issue['path']], self::outcome($response)[2]['issues']));
    }

    public function testAnAutoTagBatchTagsDecidedAssetsAtOnceAndUndecidedOnesOnceDecided(): void
    {
        $mock = new MockServerClient(moderate: fn (MockModerationInput $input) => $input->asset->name === 'wait.png' ? 'pending' : 'allowed');
        $client = $mock->client();
        $decided = $client->assets->create(['name' => 'later.png', 'content' => ['data' => 'a', 'type' => 'image/png'],
            'processingOptions' => ['retainContent' => true]]);
        $undecided = $client->assets->create(['name' => 'wait.png', 'content' => ['data' => 'b', 'type' => 'image/png'],
            'processingOptions' => ['retainContent' => true]]);
        self::assertNull($client->assets->retrieve(['assetId' => $decided->id])->autoTaggingStatus);

        self::assertSame(ErrorCodes::VALIDATION_INVALID_REQUEST, self::code(fn () => $client->assets->batch(
            ['assetIds' => [$decided->id], 'operation' => Assets::BATCH_AUTO_TAG, 'tags' => ['x']])));
        $client->assets->batch(['assetIds' => [$decided->id, $undecided->id], 'operation' => Assets::BATCH_AUTO_TAG]);
        $tagged = $client->assets->retrieve(['assetId' => $decided->id]);
        self::assertSame(['done', ['mock', 'image'], 'A mock description of later.png'],
            [$tagged->autoTaggingStatus, $tagged->autoTags, $tagged->altText]);
        self::assertSame('pending', $client->assets->retrieve(['assetId' => $undecided->id])->autoTaggingStatus);
        self::assertSame([$undecided->id], array_map(fn (Asset $asset) => $asset->id,
            $client->assets->list(['filter' => 'autoTaggingStatus==pending'])->items));
        $mock->completeProcessing($undecided->id, 'blocked');
        self::assertSame('skipped', $client->assets->retrieve(['assetId' => $undecided->id])->autoTaggingStatus);
    }

    public function testTheMockRefusesAnAssetUpdateWithAFieldItDoesNotTake(): void
    {
        $mock = new MockServerClient();
        $asset = self::image($mock);
        $response = self::http($mock)->request('PATCH', 'https://api.calmlens.invalid/v1/assets/' . $asset->id,
            ['http_errors' => false, 'json' => ['name' => 'renamed.png', 'colour' => 'red']]);
        self::assertSame([400, ErrorCodes::VALIDATION_INVALID_REQUEST], array_slice(self::outcome($response), 0, 2));
        self::assertSame([['validation/unknown-field', '']], array_map(fn (array $issue) => [$issue['code'], $issue['path']],
            self::outcome($response)[2]['issues']));
        self::assertStringContainsString('colour', self::outcome($response)[2]['issues'][0]['message']);
        self::assertSame('photo.png', $mock->client()->assets->retrieve(['assetId' => $asset->id])->name);
    }

    public function testChildAssetsMoveWithTheirParentAndNeverOnTheirOwn(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $folder = $client->folders->create(['name' => 'Pages']);
        $parent = self::image($mock);
        $childId = 'asset_' . str_repeat('c', 20);
        $grandchildId = 'asset_' . str_repeat('g', 20);
        // The mock extracts no children itself, so these are linked as the pipeline would link them.
        $mock->assets[$childId] = ['id' => $childId, 'parentId' => $parent->id, 'externalId' => null] + $parent->toArray();
        $mock->assets[$grandchildId] = ['id' => $grandchildId, 'parentId' => $childId, 'externalId' => null] + $parent->toArray();
        $folders = fn () => array_map(fn (string $id) => $client->assets->retrieve(['assetId' => $id])->folderId,
            [$parent->id, $childId, $grandchildId]);

        self::assertSame($folder['id'], $client->assets->move(['assetId' => $parent->id, 'folderId' => $folder['id']])->folderId);
        self::assertSame(array_fill(0, 3, $folder['id']), $folders());
        self::assertSame(ErrorCodes::ASSET_CHILD_NOT_MOVABLE, self::code(fn () => $client->assets->move(['assetId' => $childId, 'folderId' => null])));
        // The whole batch is refused, so the parent named before the child stays where it is.
        self::assertSame(ErrorCodes::ASSET_CHILD_NOT_MOVABLE, self::code(fn () => $client->assets->batch(
            ['assetIds' => [$parent->id, $childId], 'operation' => Assets::BATCH_MOVE, 'folderId' => null])));
        self::assertSame(array_fill(0, 3, $folder['id']), $folders());

        $client->assets->batch(['assetIds' => [$parent->id], 'operation' => Assets::BATCH_MOVE, 'folderId' => null]);
        self::assertSame([null, null, null], $folders());
    }

    public function testDeletingAMiddleVersionForGoodKeepsTheVersionChainWhole(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $upload = fn (string $name, bool $overwrite) => $client->assets->classify(['name' => $name, 'externalId' => 'post-1',
            'overwrite' => $overwrite, 'content' => ['data' => $name, 'type' => 'image/png']]);
        $v1 = $upload('v1.png', false);
        $v2 = $upload('v2.png', true);
        $v3 = $upload('v3.png', true);
        self::assertSame([$v3->id, $v2->id, $v1->id], array_map(fn (Asset $asset) => $asset->id,
            iterator_to_array($client->assets->eachVersion(['assetId' => $v1->id, 'pageSize' => 1]), false)));

        // The first delete trashes v2; `permanent` deletes it for good from the trash.
        $client->assets->delete(['assetId' => $v2->id]);
        $client->assets->delete(['assetId' => $v2->id, 'permanent' => true]);
        self::assertSame([$v3->id, $v1->id], array_map(fn (Asset $asset) => $asset->id,
            $client->assets->listVersions(['assetId' => $v3->id])->items));
        self::assertSame([$v3->id, $v1->id], [$client->assets->retrieve(['assetId' => $v1->id])->replacedByAssetId,
            $client->assets->retrieve(['assetId' => $v3->id])->previousAssetId]);
    }

    public function testAReviewerAllowingARefusedOverwriteMovesTheExternalIdToIt(): void
    {
        $mock = new MockServerClient(moderate: fn (MockModerationInput $input) => $input->asset->name === 'refused.png' ? 'blocked' : 'allowed');
        $client = $mock->client();
        $holder = self::image($mock);
        $refused = $client->assets->classify(['name' => 'refused.png', 'externalId' => 'post-1', 'overwrite' => true,
            'content' => ['data' => 'other-bytes', 'type' => 'image/png'], 'processingOptions' => ['retainContent' => true]]);
        self::assertSame([null, 'post-1'], [$refused->externalId, $refused->versionExternalId]);
        self::assertSame($holder->id, $client->assets->retrieveByExternalId(['externalId' => 'post-1'])->id);

        $allowed = $client->assets->decide(['assetId' => $refused->id, 'decision' => 'allowed', 'note' => 'Fine']);
        self::assertSame(['post-1', $holder->id], [$allowed->externalId, $allowed->previousAssetId]);
        self::assertSame($refused->id, $client->assets->retrieveByExternalId(['externalId' => 'post-1'])->id);
        $replaced = $client->events->list(['assetId' => $holder->id, 'since' => 0, 'types' => ['asset.replaced']])->items;
        self::assertSame([['post-1', $refused->id]], array_map(fn (Event $event) => [$event->resource?->externalId,
            Webhooks::eventFact($event, 'replaced-by-asset-id')], $replaced));
    }

    public function testFindSimilarChecksItsOptionsAndFindsNothingOffline(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $cat = $client->text->classify(['name' => 'Black cat', 'text' => 'meow']);
        self::assertSame([[], null], [$cat->autoTags, $cat->altText]);
        $similar = $client->assets->findSimilar(['assetId' => $cat->id]);
        self::assertSame(['similar', [], 'unavailable'], [$similar->mode, $similar->items, $similar->status]);
        self::assertSame('duplicates', $client->assets->findSimilar(['assetId' => $cat->id, 'mode' => 'duplicates'])->mode);
        $refusals = [[['mode' => 'nearest'], 'mode', ErrorCodes::VALIDATION_INVALID_VALUE], [['pageSize' => 0], 'pageSize', ErrorCodes::VALIDATION_TOO_SMALL],
            [['pageSize' => 21], 'pageSize', ErrorCodes::VALIDATION_TOO_BIG]];
        foreach ($refusals as [$options, $path, $issue]) {
            $error = self::error(fn () => $client->assets->findSimilar(['assetId' => $cat->id] + $options));
            self::assertSame([ErrorCodes::VALIDATION_INVALID_REQUEST, [['path' => $path, 'code' => $issue]]],
                [$error->errorCode, array_map(fn ($found) => ['path' => $found['path'], 'code' => $found['code']], $error->details['issues'])]);
        }
        self::assertSame(ErrorCodes::ASSET_NOT_FOUND, self::error(fn () => $client->assets->findSimilar(['assetId' => 'asset_unknown']))->errorCode);
    }

    public function testAutomaticTagsAndAltTextCanBeSetAndClearedApartFromTags(): void
    {
        $client = (new MockServerClient())->client();
        $cat = $client->text->classify(['name' => 'Black cat', 'text' => 'meow']);
        $tagged = $client->assets->update(['assetId' => $cat->id, 'autoTags' => ['cat'], 'altText' => 'A black cat']);
        self::assertSame([['cat'], 'A black cat', []], [$tagged->autoTags, $tagged->altText, $tagged->tags]);
        self::assertNull($client->assets->update(['assetId' => $cat->id, 'altText' => null])->altText);
        self::assertSame(['cat'], $client->assets->retrieve(['assetId' => $cat->id])->autoTags);
    }

    public function testTimelineChecksPageSizeThenRefusesASafetyHeldAsset(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $clip = $client->assets->classify(['name' => 'clip.mp4', 'content' => ['data' => 'mp4-bytes', 'type' => 'video/mp4'],
            'processingOptions' => ['retainContent' => true]]);
        self::assertSame([null, null], [$clip['classification']['progress'], $clip['classification']['moderation']['timeline']]);
        $mock->assets[$clip['id']]['content']['safetyHold'] = ['placedAt' => 1, 'reason' => 'suspected-illegal-content', 'disposedAt' => null];
        foreach ([101 => ErrorCodes::VALIDATION_TOO_BIG, 0 => ErrorCodes::VALIDATION_TOO_SMALL] as $size => $issue) {
            $error = self::error(fn () => $client->assets->listTimeline(['assetId' => $clip['id'], 'pageSize' => $size]));
            self::assertSame([ErrorCodes::VALIDATION_INVALID_REQUEST, [['path' => 'pageSize', 'code' => $issue]]],
                [$error->errorCode, array_map(fn ($found) => ['path' => $found['path'], 'code' => $found['code']], $error->details['issues'])]);
        }
        $held = self::error(fn () => $client->assets->listTimeline(['assetId' => $clip['id'], 'cursor' => 'x']));
        self::assertSame([ErrorCodes::ASSET_HELD, 'safety'], [$held->errorCode, $held->details['hold']]);
        $mock->failNextRequest(ErrorCodes::SERVER_INTERNAL_ERROR, 'assets.listTimeline');
        self::assertSame(ErrorCodes::SERVER_INTERNAL_ERROR, self::code(fn () => $client->assets->listTimeline(['assetId' => $clip['id']])));
        $sent = $mock->requests()[array_key_last($mock->requests())];
        self::assertSame('/v1/assets/' . $clip['id'] . '/timeline', $sent->request->getUri()->getPath());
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
        foreach (['original', 'rendered', 'preview', 'hls', 'captions', 'embed', 'placeholder'] as $resource) {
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
        self::assertNull($video['content']['captions']);
        $http = (fn () => $this->http)->call((fn () => $this->session)->call($client));
        $base = 'https://cdn.calmlens.invalid/v1/assets/project-1';
        // The selector is refused before the asset is looked up; the stream has neither a master nor a media playlist.
        $cases = [["$base/missing/embed/@thumbnail", 400, ErrorCodes::TRANSFORM_INVALID],
            ["$base/{$video['id']}/hls/index.m3u8", 404, 'asset/no-rendered-version'],
            ["$base/{$video['id']}/hls/video-720p.m3u8", 404, 'asset/no-rendered-version'],
            // The mock transcribes nothing, so it has no captions, and they take no selector.
            ["$base/{$video['id']}/captions.vtt", 404, 'asset/no-rendered-version'],
            ["$base/missing/captions.vtt/@thumbnail", 400, ErrorCodes::TRANSFORM_INVALID]];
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
            ->failNextRequest(new CalmLensException(ErrorCodes::USAGE_FREE_UPLOADS_EXHAUSTED, 'Slow down', 429, ['limit' => 5], ['Retry-After' => '7']));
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
            self::assertSame([ErrorCodes::USAGE_FREE_UPLOADS_EXHAUSTED, 429, 7.0, 5], [$error->errorCode, $error->status, $error->retryAfter(), $error->details['limit']]);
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
        self::assertSame(SdkErrorCodes::INVALID_ARGUMENT, self::code(fn () => $mock->failNextRequest(ErrorCodes::USAGE_FREE_UPLOADS_EXHAUSTED, retryAfter: -1)));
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
        self::assertSame([$flip($listed, 12), 'blocked', 'blocked', 'hash-list'],
            [$copy['content']['perceptualHash'], $moderation['decision'], $moderation['automated']['decision'], $moderation['automated']['source']]);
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
            $client->hashLists->removeEntry(['hashListId' => $list['id'], 'entryId' => $entry['id']]);
            self::fail('Expected hash-list/not-found');
        } catch (Exception\NotFoundException $error) {
            self::assertSame(ErrorCodes::HASH_LIST_NOT_FOUND, $error->errorCode);
        }
        $other = $client->hashLists->create(['name' => 'Other', 'action' => 'flag']);
        try {
            $client->hashLists->removeEntry(['hashListId' => $other->id, 'entryId' => $entry['id']]);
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

    public function testDecisionsAreRecordedInTheHistoryUnderTheMockApiKey(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $asset = $client->assets->classify(['name' => 'photo.png', 'content' => ['data' => 'png-bytes', 'type' => 'image/png']]);
        $client->assets->decide(['assetId' => $asset['id'], 'decision' => 'blocked', 'note' => '  Spam  ', 'categories' => ['spam']]);
        $decided = array_values(array_filter($mock->decide($asset['id'], 'limited')['classification']['moderation']['history'],
            fn (AssetHistoryEntry $entry) => $entry['type'] === AssetHistoryEntry::TYPE_DECIDED));
        // The API decision is the mock API key's; the queue hook stands for a person in the portal.
        self::assertSame([
            ['actor' => ['type' => 'api-key', 'id' => MockServerClient::API_KEY_ID, 'name' => null],
                'decision' => 'blocked', 'previousDecision' => 'allowed', 'applied' => true, 'note' => 'Spam', 'categories' => ['spam']],
            ['actor' => ['type' => 'user', 'id' => null, 'name' => null],
                'decision' => 'limited', 'previousDecision' => 'blocked', 'applied' => true, 'note' => null, 'categories' => []],
        ], array_map(fn (AssetHistoryEntry $entry) => array_intersect_key($entry->toArray(),
            array_flip(['actor', 'decision', 'previousDecision', 'applied', 'note', 'categories'])), $decided));
        // The queue's decision is now the one in force; the automated one is kept.
        $moderation = $client->assets->retrieve(['assetId' => $asset['id']])['classification']['moderation'];
        self::assertSame([Moderation::DECIDED_BY_REVIEWER, 'limited', 'user', [], 'allowed'],
            [$moderation->decidedBy, $moderation->review->decision, $moderation->review->actor->type, $moderation->flaggedCategories, $moderation->automated->decision]);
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
        self::assertSame([415, ErrorCodes::REQUEST_UNSUPPORTED_CONTENT_TYPE, ['contentType' => 'image/png']], self::outcome($response));
        $unknown = self::sendForm(self::http($mock), '?contentType=image%2Fpng', '{"name":"x","colour":"red"}', 'png', 'image/png');
        self::assertSame([400, ErrorCodes::VALIDATION_INVALID_REQUEST], array_slice(self::outcome($unknown), 0, 2));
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
        self::assertSame(ErrorCodes::UPLOAD_UNSUPPORTED_TYPE, $error);
    }

    /** Like the API, a reply keeps the references whose text fits the characters CalmLens reads, each post read up to its own cap. */
    public function testTheMockKeepsTheContextReferencesWhoseTextFits(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $post = fn (string $text): string => $client->text->classify(['text' => $text])->id;
        $reply = fn (array $ids) => array_map(fn ($item) => $item->assetId,
            $client->text->classify(['text' => 'Same to you', 'context' => ['items' => array_map(fn ($id) => ['assetId' => $id], $ids)]])->context->items);
        // A post is read to 2,000 characters (code points, not UTF-8 bytes), and 8,000 fit: the newest four of five.
        $long = [$post(str_repeat('a', 2500)), $post(str_repeat('é', 2000)), $post(str_repeat('b', 2000)), $post(str_repeat('c', 2000)), $post(str_repeat('d', 2000))];
        self::assertSame(array_slice($long, 1), $reply($long));
        // At most the ten newest posts count, whatever their length.
        $short = array_map(fn (int $n) => $post("post $n"), range(1, 11));
        self::assertSame(array_slice($short, 1), $reply($short));
    }

    public function testTheMockListsMissingContextAndRefusesUnretainedPosts(): void
    {
        $client = (new MockServerClient())->client();
        $kept = $client->text->classify(['text' => 'hello'])->id;
        $unknown = 'asset_00000000000000000000';
        $reply = fn (array $ids) => $client->text->classify(['text' => 'Same to you',
            'context' => ['items' => array_map(fn ($id) => ['assetId' => $id], $ids)]])->context;
        $context = $reply([$unknown, $kept]);
        self::assertSame([[$kept], [$unknown]], [array_column($context->toArray()['items'], 'assetId'), array_column($context->toArray()['missingItems'], 'assetId')]);
        self::assertArrayNotHasKey('missingItems', $reply([$kept])->toArray());
        $unretained = $client->assets->create(['name' => 'old.txt', 'content' => ['data' => 'bye', 'type' => 'text/plain'],
            'processingOptions' => ['retainContent' => false]])->id;
        try {
            $reply([$kept, $unretained]);
            self::fail('Used a post whose content is not kept');
        } catch (CalmLensException $error) {
            self::assertSame([ErrorCodes::CONTEXT_CONTENT_NOT_RETAINED, ['assetId' => $unretained]], [$error->errorCode, $error->details]);
        }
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
            self::assertSame([415, ErrorCodes::UPLOAD_UNSUPPORTED_TYPE, ['mimeType' => $type, 'source' => 'calmlens']],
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
        self::assertSame([ErrorCodes::VALIDATION_INVALID_REQUEST, ['types.1']], [$error->errorCode, array_column($error->details['issues'], 'path')]);
        self::assertSame(SdkErrorCodes::INVALID_ARGUMENT, self::code(fn () => $client->events->list(['types' => ['asset.uploaded,asset.blocked']])));
        self::assertSame(SdkErrorCodes::INVALID_ARGUMENT, self::code(fn () => $client->events->list(['types' => 'asset.uploaded'])));
        $start = $client->events->list(['types' => ['asset.deleted']]);
        // No types is the whole feed, so its cursor works without the filter.
        $all = $client->events->list(['types' => []]);
        $client->events->list(['cursor' => $all['nextCursor']]);
        foreach (range(1, 3) as $index) {
            $asset = self::image($mock);
            // The first delete moves it into the trash; `permanent` deletes it for good from there.
            $client->assets->delete(['assetId' => $asset['id']]);
            $client->assets->delete(['assetId' => $asset['id'], 'permanent' => true]);
        }
        $pages = iterator_to_array($client->events->list(['cursor' => $start['nextCursor'], 'types' => ['asset.deleted'], 'pageSize' => 2])->autoPagingPages(), false);
        self::assertSame([['asset.deleted', 'asset.deleted'], ['asset.deleted']],
            array_map(fn (EventCollection $page) => array_map(fn (Event $event) => $event->type, $page->items), $pages));
    }

    public static function configurationOperations(): iterable
    {
        yield ['uploaders.list', fn ($client) => $client->uploaders->list()];
        yield ['uploaders.each', fn ($client) => iterator_to_array($client->uploaders->each())];
        yield ['uploaders.retrieve', fn ($client) => $client->uploaders->retrieve(['uploaderId' => 'upl_1'])];
        yield ['uploaders.create', fn ($client) => $client->uploaders->create(['key' => 'a', 'name' => 'A'])];
        yield ['uploaders.update', fn ($client) => $client->uploaders->update(['uploaderId' => 'upl_1', 'name' => 'A'])];
        yield ['uploaders.ensure', fn ($client) => $client->uploaders->ensure(['uploaders' => [['key' => 'a', 'name' => 'A']]])];
        yield ['uploaders.delete', fn ($client) => $client->uploaders->delete(['uploaderId' => 'upl_1'])];
        yield ['projects.retrieveSettings', fn ($client) => $client->projects->retrieveSettings()];
        yield ['projects.retrieveUsage', fn ($client) => $client->projects->retrieveUsage()];
        yield ['projects.replaceSettings', fn ($client) => $client->projects->replaceSettings(['settings' => []])];
        yield ['projects.updateSettings', fn ($client) => $client->projects->updateSettings(['settings' => []])];
        yield ['metadataFields.list', fn ($client) => $client->metadataFields->list()];
        yield ['metadataFields.retrieve', fn ($client) => $client->metadataFields->retrieve(['fieldId' => 'a'])];
        yield ['metadataFields.create', fn ($client) => $client->metadataFields->create(['id' => 'a', 'title' => 'A', 'type' => 'string'])];
        yield ['metadataFields.update', fn ($client) => $client->metadataFields->update(['fieldId' => 'a', 'title' => 'A'])];
        yield ['metadataFields.ensure', fn ($client) => $client->metadataFields->ensure(['fields' => [['id' => 'a']]])];
        yield ['metadataFields.delete', fn ($client) => $client->metadataFields->delete(['fieldId' => 'a'])];
    }

    /** `failNextRequest` targets each configuration operation by name, and leaves other requests alone. */
    #[DataProvider('configurationOperations')]
    public function testFailNextRequestTargetsConfigurationOperations(string $operation, callable $call): void
    {
        self::assertContains($operation, MockServerClient::OPERATIONS);
        $mock = new MockServerClient();
        $mock->failNextRequest(ErrorCodes::SERVER_INTERNAL_ERROR, $operation);
        $mock->client()->lenses->list();
        self::assertSame(1, $mock->pending());
        self::assertSame(ErrorCodes::SERVER_INTERNAL_ERROR, self::code(fn () => $call($mock->client())));
        self::assertSame(0, $mock->pending());
    }

    /** PHP's empty array is sent as the empty object the API's schema takes for settings. */
    public function testEmptyProjectSettingsAreSentAsAnObject(): void
    {
        $mock = new MockServerClient();
        $mock->client()->projects->replaceSettings(['settings' => []]);
        $requests = $mock->requests();
        self::assertSame('{"settings":{}}', (string) end($requests)->request->getBody());
    }

    public function testEnsuringAnUploaderReplacesItsDefinitionAndListsOldestFirst(): void
    {
        $mock = new MockServerClient();
        $presets = $mock->client()->uploaders;
        $first = $presets->ensure(['uploaders' => [['key' => 'first', 'name' => 'First', 'allowedContentTypes' => ['image/*', 'image/*'], 'revealDecision' => true]]])['uploaders'][0];
        self::assertSame(['image/*'], $first['allowedContentTypes']);
        $presets->ensure(['uploaders' => [['key' => 'second', 'name' => 'Second'], ['key' => 'third', 'name' => 'Third']]]);
        // Fields left out return to their defaults, which is a change.
        $replaced = $presets->ensure(['uploaders' => [['key' => 'first', 'name' => 'First']]])['uploaders'][0];
        self::assertSame([$first['id'], 2, null, false], [$replaced['id'], $replaced['revision'], $replaced['allowedContentTypes'], $replaced['revealDecision']]);
        self::assertSame(['first', 'second', 'third'], array_column(iterator_to_array($presets->each(['pageSize' => 2]), false), 'key'));
        self::assertSame(['third', 'second'], array_column($presets->list(['sort' => '-createdAt', 'pageSize' => 2])['items'], 'key'));
        $conflict = self::error(fn () => $presets->ensure(['uploaders' => [['key' => 'first', 'revision' => 1, 'name' => 'Stale']]]));
        self::assertSame([ErrorCodes::UPLOADER_REVISION_CONFLICT, 'first', 2], [$conflict->errorCode, $conflict->details['key'], $conflict->details['revision']]);
    }

    public function testAnUploadersSettingsByTypeAreStoredWithoutEmptyOnes(): void
    {
        $client = (new MockServerClient())->client();
        $uploaders = $client->uploaders;
        $byType = ['image' => ['maxSizeInBytes' => 4], 'audio' => ['maxSizeInBytes' => 8], 'video' => []];
        $created = $uploaders->create(['key' => 'media', 'name' => 'Media', 'byType' => $byType]);
        self::assertSame(['image' => ['maxSizeInBytes' => 4], 'audio' => ['maxSizeInBytes' => 8]], $created->toArray()['byType']);
        self::assertSame(4, $created->byType['image']->maxSizeInBytes);
        // The same settings in another order are no change.
        self::assertSame(1, $uploaders->update(['uploaderId' => $created->id, 'byType' => array_reverse($byType)])->revision);
        self::assertEquals($created->byType, $uploaders->update(['uploaderId' => $created->id, 'name' => 'Files'])->byType);
        self::assertNull($uploaders->update(['uploaderId' => $created->id, 'byType' => []])->byType);
        foreach (['validation/invalid-value' => ['website' => []], 'validation/unknown-field' => ['.pdf' => ['maxSize' => 4]]] as $code => $refused) {
            $error = self::error(fn () => $uploaders->update(['uploaderId' => $created->id, 'byType' => $refused]));
            self::assertSame($code, $error->details['issues'][0]['code']);
        }
        // JSON is held to the plain text limit, and an Office file to the document one.
        $uploaders->update(['uploaderId' => $created->id,
            'byType' => ['plaintext-document' => ['maxSizeInBytes' => 4], 'multimedia-document' => ['maxSizeInBytes' => 6]]]);
        foreach (['application/json' => 4, 'application/msword' => 6] as $type => $limit) {
            $error = self::error(fn () => $client->assets->create(['name' => 'file', 'content' => ['data' => '12345678', 'type' => $type], 'uploaderId' => $created->id]));
            self::assertSame([ErrorCodes::UPLOAD_TOO_LARGE, ['limitBytes' => $limit, 'source' => 'uploader']], [$error->errorCode, $error->details]);
        }
    }

    public function testAnUploaderTakesFileTypesAndTheClosestOnesLimit(): void
    {
        $client = (new MockServerClient())->client();
        $uploader = $client->uploaders->create(['key' => 'files', 'name' => 'Files', 'allowedContentTypes' => ['image', '.PDF'],
            'byType' => ['multimedia-document' => ['maxSizeInBytes' => 4], '.pdf' => ['maxSizeInBytes' => 8]]]);
        // The name says nothing of the type: the content type decides.
        $upload = fn (string $type, string $data) => $client->assets->create(
            ['name' => 'file.pdf', 'content' => ['data' => $data, 'type' => $type], 'uploaderId' => $uploader->id]);
        $pdf = $upload('application/pdf', '12345678');
        $image = $upload('image/png', '123456789');
        $refused = self::error(fn () => $upload('application/vnd.openxmlformats-officedocument.wordprocessingml.document', '1234'));
        self::assertSame([ErrorCodes::UPLOAD_UNSUPPORTED_TYPE, 'uploader'], [$refused->errorCode, $refused->details['source']]);
        $large = self::error(fn () => $upload('application/pdf', '123456789'));
        self::assertSame([ErrorCodes::UPLOAD_TOO_LARGE, 8], [$large->errorCode, $large->details['limitBytes']]);
        foreach (['.pdf' => [$pdf->id], 'image,application/pdf' => [$pdf->id, $image->id], 'video' => []] as $accept => $listed) {
            self::assertEqualsCanonicalizing($listed, array_map(fn ($asset) => $asset->id, $client->assets->list(['accept' => $accept])->items), $accept);
            $found = $client->assets->search(['query' => 'file', 'accept' => $accept])->items;
            self::assertEqualsCanonicalizing($listed, array_map(fn ($item) => $item->asset->id, $found), $accept);
        }
        self::assertNotSame('', $client->clientTokens->sign(['read' => ['accept' => 'image,video/mp4,.pdf']])->token);
        foreach (['images', implode(',', array_map(fn (int $index) => "image/x$index", range(1, 21)))] as $accept) {
            self::error(fn () => $client->clientTokens->sign(['read' => ['accept' => $accept]]));
        }
    }

    public function testSettingsAndMetadataFieldsShareARevisionThatOnlyARealChangeBumps(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        // Sending the defaults changes nothing.
        self::assertSame(1, $client->projects->replaceSettings(['settings' => ['blockUnmoderatedAssets' => true, 'humanReview' => ['allowedSamplePercent' => 0]]])['revision']);
        $review = $client->projects->replaceSettings(['settings' => ['humanReview' => ['allowedSamplePercent' => 5]]]);
        self::assertSame([2, ['allowedSamplePercent' => 5, 'restrictedSamplePercent' => 0, 'uncertaintyMarginPercent' => 0, 'reviewMissingEvidence' => false]],
            [$review->revision, $review->settings->humanReview->toArray()]);
        // Settings left out return to their defaults.
        self::assertSame([3, 0], [($reset = $client->projects->replaceSettings(['settings' => []]))['revision'], $reset['settings']['humanReview']['allowedSamplePercent']]);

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
        self::assertSame([6, 6], [$client->metadataFields->list()['revision'], $client->projects->retrieveSettings()['revision']]);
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
        self::assertSame(['kind' => 'asset', 'id' => $asset['id'], 'externalId' => 'post-1', 'sequence' => 2], $event['resource']->toArray());
        self::assertArrayNotHasKey('assetId', $event->toArray());
        $listed = $mock->client()->events->list(['cursor' => $start['nextCursor']])['items'];
        self::assertSame([[$asset['id'], 1, false], [$asset['id'], 2, false]],
            array_map(fn (Event $item) => [$item->resource?->id, $item->resource?->sequence, array_key_exists('asset', $item->toArray())], $listed));
        $mock->enqueueEvent(['type' => 'asset.blocked', 'assetId' => 'asset_00000000000000000000']);
        self::assertSame([$event['id']], array_map(fn (Event $item) => $item['id'],
            $mock->client()->events->list(['cursor' => $filtered['nextCursor'], ...$filter])['items']));
        $delivery = json_decode((string) $mock->webhookRequest($event, 'https://example.com/hook', 'secret')->getBody(), true);
        self::assertArrayNotHasKey('asset', $delivery);
        self::assertSame(['kind' => 'asset', 'id' => $asset['id'], 'externalId' => 'post-1', 'sequence' => 2], $delivery['resource']);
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
                self::assertSame([ErrorCodes::ASSET_DUPLICATE_EXTERNAL_ID, ['assetId' => $holder['id']]], [$error->errorCode, $error->details], $label);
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

    public function testAFailedWriteNamesItsIdempotencyKeyAndAnUploadItsExternalId(): void
    {
        $mock = (new MockServerClient())->failRequests('timeout');
        $client = $mock->client();
        $upload = self::error(fn () => $client->assets->create(['name' => 'a.txt', 'externalId' => 'post-1',
            'content' => ['data' => 'hi', 'type' => 'text/plain']], ['idempotencyKey' => 'upload-1']));
        self::assertSame([SdkErrorCodes::TIMEOUT, 'upload-1', 'post-1'], [$upload->errorCode, $upload->idempotencyKey(), $upload->externalId()]);
        // The key the client generated is named too: the one the request carried.
        $text = self::error(fn () => $client->text->classify(['text' => 'hello']));
        $requests = $mock->requests();
        $sent = end($requests)->request->getHeaderLine('Idempotency-Key');
        self::assertNotSame('', $sent);
        self::assertSame([$sent, null], [$text->idempotencyKey(), $text->externalId()]);
        // A read sends no key.
        self::assertNull(self::error(fn () => $client->folders->list())->idempotencyKey());
    }

    /** D20: a text without a name is named after its external ID, else `text`. */
    public function testATextIsNamedAfterItsExternalId(): void
    {
        $client = (new MockServerClient())->client();
        self::assertSame(['posts/42', 'text', 'mine'], [
            $client->text->classify(['text' => 'hi', 'externalId' => 'posts/42'])->name,
            $client->text->classify(['text' => 'hi'])->name,
            $client->text->classify(['text' => 'hi', 'externalId' => 'posts/43', 'name' => 'mine'])->name,
        ]);
    }

    public function testTheEventsFeedStartsAtATime(): void
    {
        $now = 1000;
        $mock = new MockServerClient(now: function () use (&$now): int { return $now; });
        $client = $mock->client();
        $first = $client->assets->create(['name' => 'first.txt', 'content' => ['plainText' => 'First']]);
        $now = 5000;
        $second = $client->assets->create(['name' => 'second.txt', 'content' => ['plainText' => 'Second']]);
        $third = $client->assets->create(['name' => 'third.txt', 'content' => ['plainText' => 'Third']]);
        $page = $client->events->list(['since' => 5000, 'pageSize' => 1]);
        self::assertSame(['5000', '1'], [$mock->requests()[array_key_last($mock->requests())]->query['since'], $mock->requests()[array_key_last($mock->requests())]->query['pageSize']]);
        $events = iterator_to_array($page->autoPagingIterator(), false);
        self::assertSame([$second['id'], $third['id']], array_map(fn ($event) => $event->resource->id, $events));
        // Later pages follow the cursor alone.
        self::assertArrayNotHasKey('since', $mock->requests()[array_key_last($mock->requests())]->query);
        self::assertSame($first['id'], $client->events->list(['since' => 0])['items'][0]->resource->id);
        $both = self::error(fn () => $client->events->list(['since' => 0, 'cursor' => $page['nextCursor']]));
        self::assertSame([ErrorCodes::VALIDATION_INVALID_REQUEST, 'since'], [$both->errorCode, $both->details['issues'][0]['path']]);
    }

    public function testPatchingSettingsChangesOnlyWhatItNames(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $before = $client->projects->retrieveSettings()->toArray();
        $patched = $client->projects->updateSettings(['settings' => ['streamingEnabled' => !$before['settings']['streamingEnabled'],
            'humanReview' => ['uncertaintyMarginPercent' => 7]]])->toArray();
        $sent = $mock->requests()[array_key_last($mock->requests())];
        self::assertSame(['PATCH', ['settings' => ['streamingEnabled' => !$before['settings']['streamingEnabled'], 'humanReview' => ['uncertaintyMarginPercent' => 7]]]],
            [$sent->method, $sent->body()]);
        $expected = $before['settings'];
        $expected['streamingEnabled'] = !$before['settings']['streamingEnabled'];
        $expected['humanReview']['uncertaintyMarginPercent'] = 7;
        self::assertEquals($expected, $patched['settings']);
        // Null returns a setting to its default.
        self::assertSame($before['settings']['streamingEnabled'],
            $client->projects->updateSettings(['settings' => ['streamingEnabled' => null]])->toArray()['settings']['streamingEnabled']);
    }

    /** The author rule and bot and spam signals start at the API's defaults, a patch merges into them member by member at every level, and null resets them. */
    public function testAuthorSettingsMergeWithTheirDefaults(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $initial = $client->projects->retrieveSettings();
        self::assertSame([false, 3, 30, AuthorRules::STATUS_WATCHED, 7], [$initial->settings->authorRules->enabled, $initial->settings->authorRules->strikes,
            $initial->settings->authorRules->windowDays, $initial->settings->authorRules->status, $initial->settings->authorRules->durationDays]);
        $velocity = $initial->settings->authorSignals->velocity;
        $repetition = $initial->settings->authorSignals->repetition;
        self::assertSame([false, 30, 10, AuthorSignalRules::EFFECT_WATCH, 1],
            [$velocity->enabled, $velocity->uploads, $velocity->windowMinutes, $velocity->effect, $velocity->durationDays]);
        self::assertSame([true, 5, 24, false, AuthorSignalRules::EFFECT_WATCH, 7],
            [$repetition->enabled, $repetition->copies, $repetition->windowHours, $repetition->acrossAuthors, $repetition->effect, $repetition->durationDays]);
        $before = $initial->toArray()['settings'];
        $patched = $client->projects->updateSettings(['settings' => ['authorRules' => ['enabled' => true, 'strikes' => 2],
            'authorSignals' => ['velocity' => ['enabled' => true, 'uploads' => 5]]]])->toArray()['settings'];
        $sent = $mock->requests()[array_key_last($mock->requests())];
        self::assertSame(['settings' => ['authorRules' => ['enabled' => true, 'strikes' => 2], 'authorSignals' => ['velocity' => ['enabled' => true, 'uploads' => 5]]]],
            $sent->body());
        $expected = $before;
        $expected['authorRules']['enabled'] = true;
        $expected['authorRules']['strikes'] = 2;
        $expected['authorSignals']['velocity']['enabled'] = true;
        $expected['authorSignals']['velocity']['uploads'] = 5;
        self::assertEquals($expected, $patched);
        // Null returns them to their defaults.
        self::assertEquals($before, $client->projects->updateSettings(['settings' => ['authorRules' => null, 'authorSignals' => null]])->toArray()['settings']);
    }

    public function testUpdatingAPolicyMergesItsSettings(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $policy = $client->policies->create(['name' => 'Chat', 'presetId' => 'general-community']);
        $before = $policy->toArray()['settings']['categorySettings'];
        self::assertSame('allow', $before['profanity']['action']);
        $updated = $client->policies->update(['policyId' => $policy['id'], 'revision' => $policy['revision'],
            'settings' => ['categorySettings' => ['profanity' => ['action' => 'block']]]])->toArray()['settings']['categorySettings'];
        self::assertSame(['categorySettings' => ['profanity' => ['action' => 'block']]], $mock->requests()[array_key_last($mock->requests())]->body()['settings']);
        $expected = $before;
        $expected['profanity']['action'] = 'block';
        self::assertSame($expected, $updated);
    }

    public function testAPolicyKeepsReviewOnACategorysActionAndOnItsRules(): void
    {
        $client = (new MockServerClient())->client();
        $policy = $client->policies->create(['name' => 'Chat', 'presetId' => 'general-community']);
        $settings = $client->policies->update(['policyId' => $policy->id, 'revision' => $policy->revision,
            'settings' => ['categorySettings' => ['spam' => ['review' => true,
                'restrictions' => [['when' => ['spam-promotion'], 'action' => 'block', 'review' => true]]]]]])
            ->settings->toArray()['categorySettings'];
        self::assertTrue($settings['spam']['review']);
        self::assertTrue($settings['spam']['restrictions'][0]['review']);
        self::assertArrayNotHasKey('review', $settings['violence']);
    }

    public function testReportsAndDecisionsAreRecordedInTheAssetsHistory(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $asset = $mock->completeProcessing($client->assets->create(['name' => 'photo.png', 'content' => ['data' => 'png-bytes', 'type' => 'image/png']])['id'], 'allowed');
        $start = $client->events->list()['nextCursor'];
        $first = $client->assets->requestReview(['assetId' => $asset['id'], 'note' => 'rude', 'reporterId' => ' member-881 ']);
        $second = $client->assets->requestReview(['assetId' => $asset['id'], 'note' => 'again']);
        // A report joining the waiting review answers with that review and its own note.
        self::assertSame([$first['id'], 'again'], [$second['id'], $second['note']]);
        self::assertSame(ErrorCodes::VALIDATION_INVALID_REQUEST, self::code(fn () => $client->assets->requestReview(['assetId' => $asset['id'], 'reporterId' => str_repeat('x', 257)])));
        $decided = $client->assets->decide(['assetId' => $asset['id'], 'decision' => 'blocked', 'note' => 'slur', 'categories' => ['hate']]);
        $history = array_map(fn ($entry) => $entry->toArray(), $decided['classification']['moderation']['history']);
        self::assertSame(['moderated', 'reported', 'review-requested', 'reported', 'decided'], array_column($history, 'type'));
        self::assertSame(['member-881', null], [$history[1]['reporterId'], $history[3]['reporterId']]);
        self::assertSame(['reported', $first['id']], [$history[2]['reason'], $history[3]['reviewId']]);
        self::assertSame(['blocked', 'allowed', true, 'slur', ['hate'], $first['id'], 'api-key'],
            [$history[4]['decision'], $history[4]['previousDecision'], $history[4]['applied'], $history[4]['note'], $history[4]['categories'],
                $history[4]['reviewId'], $history[4]['actor']['type']]);
        self::assertNull($decided['classification']['moderation']['pendingReview']);
        $events = $client->events->list(['cursor' => $start])['items'];
        self::assertSame(['asset.reported', 'asset.review-requested', 'asset.reported', 'asset.blocked', 'asset.review-completed'],
            array_map(fn ($event) => $event->type, $events));
        self::assertSame(['member-881', $first['id']], [Webhooks::eventFact($events[0], 'reporter-id'), Webhooks::eventFact($events[2], 'review-id')]);
        self::assertSame([['hate'], MockServerClient::API_KEY_REVIEWER_NAME], [Webhooks::eventFact($events[3], 'reviewer-categories'), Webhooks::eventFact($events[3], 'reviewer-name')]);
        self::assertTrue(Webhooks::eventFact($events[4], 'applied-to-asset'));
        // Categories must be the API's, and allowing keeps none.
        self::assertSame(ErrorCodes::VALIDATION_INVALID_REQUEST, self::code(fn () => $client->assets->decide(['assetId' => $asset['id'], 'decision' => 'limited', 'categories' => ['made-up']])));
    }

    public function testConfirmingTheDecisionAReviewWaitsOnIsRecordedWithoutChangingIt(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $asset = $mock->completeProcessing($client->assets->create(['name' => 'photo.png', 'content' => ['data' => 'png-bytes', 'type' => 'image/png']])['id'], 'allowed');
        $review = $client->assets->requestReview(['assetId' => $asset['id']]);
        $start = $client->events->list()['nextCursor'];
        $confirmed = $client->assets->decide(['assetId' => $asset['id'], 'decision' => 'allowed', 'note' => 'fine', 'categories' => ['hate']]);
        $decision = $confirmed['classification']['moderation']['history'][3]->toArray();
        self::assertSame(['decided', 'allowed', 'allowed', false, [], $review['id']],
            [$decision['type'], $decision['decision'], $decision['previousDecision'], $decision['applied'], $decision['categories'], $decision['reviewId']]);
        self::assertSame(['allowed', null], [$confirmed['classification']['moderation']['decision'], $confirmed['classification']['moderation']['pendingReview']]);
        // A decision that changed nothing leaves the automated one in force.
        self::assertSame([Moderation::DECIDED_BY_AUTOMATED, null],
            [$confirmed['classification']['moderation']['decidedBy'], $confirmed['classification']['moderation']['review']]);
        $events = $client->events->list(['cursor' => $start])['items'];
        self::assertSame(['asset.review-completed'], array_map(fn ($event) => $event->type, $events));
        self::assertFalse(Webhooks::eventFact($events[0], 'applied-to-asset'));
        // Without a waiting review the same decision changes nothing and is refused.
        self::assertSame(ErrorCodes::ASSET_DECISION_UNCHANGED, self::code(fn () => $client->assets->decide(['assetId' => $asset['id'], 'decision' => 'allowed', 'note' => 'fine'])));
    }

    public function testRemovingContentIsRecordedInTheAssetsHistory(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $asset = $mock->completeProcessing($client->assets->create(['name' => 'photo.png', 'content' => ['data' => 'png-bytes', 'type' => 'image/png']])['id'], 'allowed');
        $removed = $client->assets->removeContent(['assetId' => $asset['id']]);
        $entry = end($removed->toArray()['classification']['moderation']['history']);
        self::assertSame(['content-removed', 'requested', 'api-key'], [$entry['type'], $entry['reason'], $entry['actor']['type']]);
        // A purge removes the content by policy.
        $other = $mock->completeProcessing($client->assets->create(['name' => 'b.png', 'content' => ['data' => 'png-bytes', 'type' => 'image/png']])['id'], 'allowed');
        $purged = $client->assets->decide(['assetId' => $other['id'], 'decision' => 'purged', 'note' => 'illegal', 'confirmPurge' => true])->toArray()['classification']['moderation']['history'];
        self::assertSame([['decided', null], ['content-removed', 'policy']], array_map(fn ($entry) => [$entry['type'], $entry['reason'] ?? null], array_slice($purged, -2)));
    }
    /** Fix 19: a browser's upload through a token uploader arrives like CalmLens receives it, with the token's rules. */
    public function testABrowserUploadThroughAnUploaderArrivesWithItsTokensRules(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $folder = $client->folders->create(['name' => 'Avatars']);
        $client->projects->updateSettings(['settings' => ['origins' => ['https://app.example']]]);
        $preset = $client->uploaders->ensure(['uploaders' => [['key' => 'avatars',  'name' => 'Avatars',
            'folderId' => $folder['id']]]])['uploaders'][0];
        $token = $client->clientTokens->sign(['upload' => ['uploaderId' => $preset['id'], 'externalId' => 'avatar-1'], 'author' => ['id' => 'user-7']])['token'];
        $photo = ['name' => 'me.png', 'data' => 'png-bytes', 'type' => 'image/png', 'origin' => 'https://app.example'];
        $sent = count($mock->requests());
        $start = $client->events->list()['nextCursor'];
        $asset = $mock->receiveBrowserUpload($preset['id'], $photo + ['token' => $token]);
        self::assertSame([$preset['id'], 'avatar-1', 'user-7', $folder['id']],
            [$asset['uploaderId'], $asset['externalId'], $asset['authorId'], $asset['folderId']]);
        // The server sees it like any upload: stored, with its event, and not one of the client's requests.
        self::assertSame($sent + 1, count($mock->requests()));
        self::assertSame($asset['id'], $client->assets->retrieveByExternalId(['externalId' => 'avatar-1'])['id']);
        $uploaded = $client->events->list(['cursor' => $start])['items'][0];
        self::assertSame(['asset.uploaded', $asset['id']], [$uploaded->type, $uploaded->resource->id]);
        // Single-use tokens upload one asset, a token uploader needs one, and only the site's pages may upload.
        self::assertSame('client-token/used', self::code(fn () => $mock->receiveBrowserUpload($preset['id'], $photo + ['token' => $token])));
        self::assertSame('client-token/required', self::code(fn () => $mock->receiveBrowserUpload($preset['id'], $photo)));
        $reusable = $client->clientTokens->sign(['upload' => ['uploaderId' => $preset['id'], 'singleUse' => false]])['token'];
        self::assertSame('me.png', $mock->receiveBrowserUpload($preset['id'], $photo + ['token' => $reusable])['name']);
        self::assertSame('me.png', $mock->receiveBrowserUpload($preset['id'], $photo + ['token' => $reusable])['name']);
        $fresh = $client->clientTokens->sign(['upload' => ['uploaderId' => $preset['id']]])['token'];
        self::assertSame(ErrorCodes::UPLOADER_ORIGIN_NOT_ALLOWED,
            self::code(fn () => $mock->receiveBrowserUpload($preset['id'], ['token' => $fresh, 'origin' => 'https://other.example'] + $photo)));
        // A token another key signed, for another project, or signed for another uploader, is invalid; an expired one is expired.
        $foreign = (new ServerClient('another-key', 'project-1'))->clientTokens->sign(['upload' => ['uploaderId' => $preset['id']]])['token'];
        self::assertSame('client-token/invalid', self::code(fn () => $mock->receiveBrowserUpload($preset['id'], $photo + ['token' => $foreign])));
        $otherProject = (new ServerClient('mock-key', 'other-project'))->clientTokens->sign(['upload' => ['uploaderId' => $preset['id']]])['token'];
        self::assertSame('client-token/invalid', self::code(fn () => $mock->receiveBrowserUpload($preset['id'], $photo + ['token' => $otherProject])));
        $expired = MockServerClient::signClientToken('mock-key', ['projectId' => 'project-1', 'upload' => ['uploaderId' => $preset['id']], 'expiresIn' => 1],
            (int) floor(microtime(true) * 1000) - 2000, 'nonce-expired')['token'];
        self::assertSame('client-token/expired', self::code(fn () => $mock->receiveBrowserUpload($preset['id'], $photo + ['token' => $expired])));
        // A refused upload leaves its token unused.
        self::assertSame(ErrorCodes::UPLOAD_UNSUPPORTED_TYPE, self::code(fn () => $mock->receiveBrowserUpload($preset['id'],
            ['name' => 'x.exe', 'type' => 'application/x-msdownload', 'token' => $fresh] + $photo)));
        self::assertNull($mock->receiveBrowserUpload($preset['id'], $photo + ['token' => $fresh])['externalId']);
    }

    /** A token signed with a bundle's ID (`parentId`, claim `p`) makes the browser's upload one of the bundle's sub-assets. */
    public function testAnUploadNamesItsFolderByPath(): void
    {
        $client = (new MockServerClient())->client();
        $upload = ['name' => 'a.png', 'content' => ['data' => 'png', 'type' => 'image/png']];
        $made = $client->assets->create($upload + ['folder' => ['path' => ' users / 123 ', 'createIfMissing' => true]]);
        self::assertSame('123', $client->folders->retrieve(['folderId' => $made->folderId])->name);
        self::assertSame(200, $made->getLastResponse()?->status);
        // Text, a bundle and the first part of an upload find the same folder.
        $folder = ['path' => 'users/123'];
        $bundle = $client->assets->create(['type' => 'bundle', 'name' => 'Post', 'folder' => $folder]);
        $text = $client->text->classify(['text' => 'hi', 'folder' => $folder]);
        $part = $client->assets->create(['name' => 'a.png', 'part' => $upload['content'] + ['isFinal' => true], 'folder' => $folder]);
        self::assertSame(array_fill(0, 3, $made->folderId), [$bundle->folderId, $text->folderId, $part->folderId]);
        $whole = $client->assets->createBundle(['name' => 'Post', 'folder' => ['path' => 'posts', 'createIfMissing' => true], 'subAssets' => [$upload]]);
        self::assertSame('posts', $client->folders->retrieve(['folderId' => $whole->folderId])->name);
        $uploader = $client->uploaders->create(['key' => 'avatars', 'name' => 'Avatars', 'folderId' => $made->folderId]);
        foreach ([
            [['parentId' => $bundle->id], ErrorCodes::BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED, 'folder'],
            [['uploaderId' => $uploader->id], ErrorCodes::UPLOADER_FIELD_NOT_ALLOWED, 'folder'],
            [['folder' => ['path' => implode('/', array_fill(0, 11, 'a')), 'createIfMissing' => true]], ErrorCodes::VALIDATION_INVALID_REQUEST, null],
        ] as [$options, $code, $field]) {
            try {
                $client->assets->create($options + $upload + ['folder' => $folder]);
                self::fail("Expected $code");
            } catch (CalmLensException $error) {
                self::assertSame([$code, $field], [$error->errorCode, $error->details['field'] ?? null]);
            }
        }
    }

    public function testAnUploadCanReturnTheAssetItsExternalIdAlreadyHas(): void
    {
        $client = (new MockServerClient())->client();
        $upload = ['name' => 'a.png', 'content' => ['data' => 'png', 'type' => 'image/png'], 'returnExisting' => true];
        $named = ['externalId' => 'post-1'] + $upload;
        $first = $client->assets->create($named);
        self::assertSame('a.png', $client->assets->classify(['name' => 'b.png'] + $named)->name);
        self::assertSame($first->id, $client->text->classify(['text' => 'hi', 'externalId' => 'post-1', 'returnExisting' => true])->id);
        self::assertSame([$first->id], array_map(fn (Asset $asset) => $asset->id, $client->assets->list()->items));
        $bundle = $client->assets->create(['type' => 'bundle', 'name' => 'Post']);
        foreach ([
            [$upload, ErrorCodes::VALIDATION_INVALID_REQUEST],
            [['overwrite' => true] + $named, ErrorCodes::VALIDATION_INVALID_REQUEST],
            [['name' => 'a.png', 'part' => $upload['content'] + ['isFinal' => true], 'externalId' => 'post-1', 'returnExisting' => true],
                ErrorCodes::VALIDATION_INVALID_REQUEST],
            [['type' => 'bundle', 'name' => 'Post', 'externalId' => 'post-1', 'returnExisting' => true], ErrorCodes::VALIDATION_INVALID_REQUEST],
            [['parentId' => $bundle->id] + $upload, ErrorCodes::BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED],
        ] as [$options, $code]) {
            try {
                $client->assets->create($options);
                self::fail("Expected $code");
            } catch (CalmLensException $error) {
                self::assertSame([$code, 'returnExisting'], [$error->errorCode, $error->details['field'] ?? null]);
            }
        }
        try {
            $client->assets->create(['returnExisting' => 'yes'] + $named);
            self::fail('Expected validation/invalid-type');
        } catch (CalmLensException $error) {
            self::assertSame('validation/invalid-type', $error->details['issues'][0]['code'] ?? null);
        }
    }

    public function testAMoveNamesOneFolderByIdOrPath(): void
    {
        $client = (new MockServerClient())->client();
        $asset = $client->text->classify(['text' => 'page']);
        $moved = $client->assets->move(['assetId' => $asset->id, 'folder' => ['path' => 'users/123', 'createIfMissing' => true]]);
        self::assertSame('123', $client->folders->retrieve(['folderId' => $moved->folderId])->name);
        foreach ([['folderId' => $moved->folderId, 'folder' => ['path' => 'users']], ['name' => 'neither']] as $body) {
            try {
                $client->request('POST', "/assets/{$asset->id}/move", body: $body);
                self::fail('Expected validation/invalid-request');
            } catch (CalmLensException $error) {
                self::assertSame([ErrorCodes::VALIDATION_INVALID_REQUEST, ['field' => 'folderId']], [$error->errorCode, $error->details]);
            }
        }
        self::assertNull($client->assets->move(['assetId' => $asset->id, 'folderId' => null])->folderId);
    }

    public function testABrowserUploadWithABundleTokenJoinsTheBundleAsASubAsset(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $folder = $client->folders->create(['name' => 'Uploads']);
        $client->projects->updateSettings(['settings' => ['nativeApps' => true]]);
        $preset = $client->uploaders->ensure(['uploaders' => [['key' => 'posts',  'name' => 'Posts',
            'folderId' => $folder['id']]]])['uploaders'][0];
        $bundle = $client->assets->create(['type' => 'bundle', 'name' => 'Post', 'visibility' => 'private', 'authorId' => 'user-7']);
        $photo = ['name' => 'me.png', 'data' => 'png-bytes', 'type' => 'image/png'];
        // A sub-asset has no external ID of its own, so a token naming one is refused, and stays unused.
        $withExternalId = $client->clientTokens->sign(['upload' => ['uploaderId' => $preset['id'], 'parentId' => $bundle->id, 'externalId' => 'photo-1']])['token'];
        self::assertSame(ErrorCodes::BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED,
            self::code(fn () => $mock->receiveBrowserUpload($preset['id'], $photo + ['token' => $withExternalId])));
        $token = $client->clientTokens->sign(['upload' => ['uploaderId' => $preset['id'], 'parentId' => $bundle->id]])['token'];
        $subAsset = $mock->receiveBrowserUpload($preset['id'], $photo + ['token' => $token]);
        // It takes the bundle's folder, visibility and author, and waits for the bundle's decision.
        self::assertSame([$bundle->id, null, 'private', 'user-7', 'processing', null],
            [$subAsset['parentId'], $subAsset['folderId'], $subAsset['visibility'], $subAsset['authorId'], $subAsset['classification']['status'],
                $subAsset['classification']['moderation']['decision']]);
        self::assertSame([$subAsset['id']], array_map(fn ($child) => $child['id'], $client->assets->listChildren(['assetId' => $bundle->id])['items']));
        self::assertSame('completed', $client->assets->completeBundle(['assetId' => $bundle->id])['bundle']['status']);
    }

    /** A site's `http://localhost:*` origin takes a page on that host at any port or none, and nothing else. */
    public function testALoopbackAnyPortOriginAcceptsEveryPortOnItsHost(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $client->projects->updateSettings(['settings' => ['origins' => ['http://localhost:*']]]);
        $preset = $client->uploaders->ensure(['uploaders' => [['key' => 'dev',  'name' => 'Dev', 'access' => 'anyone', 'dailyUploadLimit' => 100]]])['uploaders'][0];
        $photo = ['name' => 'me.png', 'data' => 'png-bytes', 'type' => 'image/png'];
        foreach (['http://localhost:5173', 'http://localhost', 'HTTP://LOCALHOST:65535'] as $origin) {
            self::assertSame($preset['id'], $mock->receiveBrowserUpload($preset['id'], $photo + ['origin' => $origin])['uploaderId'], $origin);
        }
        foreach (['https://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:123456', 'http://localhost:', 'http://localhost.example'] as $origin) {
            self::assertSame(ErrorCodes::UPLOADER_ORIGIN_NOT_ALLOWED,
                self::code(fn () => $mock->receiveBrowserUpload($preset['id'], $photo + ['origin' => $origin])), $origin);
        }
    }

    /** A policy needs either settings or a known preset, and settings need a name, as the API's schema says. */
    public function testCreatingAPolicyNeedsSettingsWithANameOrAPreset(): void
    {
        $client = (new MockServerClient())->client();
        $settings = $client->policies->create(['presetId' => 'general-community'])->toArray()['settings'];
        $issue = fn (array $params): array => array_map(fn (array $issue) => [$issue['path'], $issue['code']],
            self::error(fn () => $client->policies->create($params))->details['issues']);
        self::assertSame([['settings', ErrorCodes::VALIDATION_INVALID_VALUE]], $issue(['name' => 'Chat']));
        self::assertSame([['settings', ErrorCodes::VALIDATION_INVALID_VALUE]], $issue(['name' => 'Chat', 'presetId' => 'general-community', 'settings' => $settings]));
        self::assertSame([['name', ErrorCodes::VALIDATION_INVALID_VALUE]], $issue(['settings' => $settings]));
        self::assertSame([['presetId', ErrorCodes::VALIDATION_INVALID_VALUE]], $issue(['presetId' => 'no-such-preset']));
        self::assertSame('Chat', $client->policies->create(['name' => 'Chat', 'settings' => $settings])['name']);
    }

    /** Query numbers read as the API reads them: search's page size is converted by its schema, part numbers by the API's query reader. */
    public function testQueryNumbersAreRefusedAsTheApiReadsThem(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $issue = fn (callable $call): array => array_values(self::error($call)->details['issues'][0]);
        self::assertSame(['pageSize', 'Invalid input: expected int, received number', ErrorCodes::VALIDATION_INVALID_TYPE],
            $issue(fn () => $client->assets->search(['query' => 'x', 'pageSize' => '1.5'])));
        self::assertSame(['pageSize', 'Invalid input: expected number, received string', ErrorCodes::VALIDATION_INVALID_TYPE],
            $issue(fn () => $client->events->list(['pageSize' => '1.5'])));
        $started = $client->assets->create(['name' => 'clip.mp4', 'part' => ['type' => 'video/mp4', 'data' => str_repeat('x', 5 * 1024 * 1024)]]);
        self::assertSame(['partNumber', 'Too small: expected number to be >0', ErrorCodes::VALIDATION_TOO_SMALL],
            $issue(fn () => $client->assets->uploadPart(['assetId' => $started['id'], 'part' => ['data' => 'a', 'partNumber' => 0]])));
    }

    /** Names, sorts and coerced numbers are refused for the reasons the API words apart. */
    public function testRefusalsCarryTheApisReasonForEachField(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $issue = fn (callable $call): array => array_values(self::error($call)->details['issues'][0]);
        self::assertSame(['name', 'Folder name is reserved', ErrorCodes::VALIDATION_INVALID_VALUE], $issue(fn () => $client->folders->create(['name' => ' .. '])));
        self::assertSame(['name', 'Folder name cannot contain slashes', ErrorCodes::VALIDATION_INVALID_VALUE], $issue(fn () => $client->folders->create(['name' => 'a/b'])));
        $folder = $client->folders->create(['name' => ' Avatars ']);
        self::assertSame('Avatars', $folder['name']);
        self::assertSame(['name', 'Folder name cannot contain slashes', ErrorCodes::VALIDATION_INVALID_VALUE],
            $issue(fn () => $client->folders->update(['folderId' => $folder['id'], 'name' => 'a/b'])));
        self::assertSame(['name', 'Too long', ErrorCodes::VALIDATION_INVALID_VALUE],
            $issue(fn () => $client->hashLists->create(['name' => str_repeat('x', 200), 'action' => 'flag'])));
        self::assertSame(['name', 'Not long enough', ErrorCodes::VALIDATION_INVALID_VALUE],
            $issue(fn () => $client->hashLists->create(['name' => '  ', 'action' => 'flag'])));
        self::assertSame(['sort', '`id` is listed twice', ErrorCodes::VALIDATION_INVALID_VALUE], $issue(fn () => $client->assets->list(['sort' => 'id,-id'])));
        self::assertSame(['sort', 'Sort by at most 1 field', ErrorCodes::VALIDATION_INVALID_VALUE], $issue(fn () => $client->folders->list(['sort' => 'name,createdAt'])));
        // A field read with z.coerce.number(): text that isn't a number is NaN, and blank is 0.
        self::assertSame(['pageSize', 'Invalid input: expected number, received NaN', ErrorCodes::VALIDATION_INVALID_TYPE],
            $issue(fn () => $client->assets->search(['query' => 'x', 'pageSize' => 'abc'])));
        self::assertSame(['pageSize', ErrorCodes::VALIDATION_TOO_SMALL], array_values(array_diff_key(
            self::error(fn () => $client->assets->search(['query' => 'x', 'pageSize' => '']))->details['issues'][0], ['message' => 0])));
    }

    /** The mock refuses a client token whose expiry exceeds an hour plus clock skew, naming the longest. */
    public function testABrowserUploadRefusesATokenLastingOverAnHour(): void
    {
        $now = 1_700_000_000_000;
        $mock = new MockServerClient(now: function () use (&$now): int { return $now; });
        $client = $mock->client();
        $client->projects->updateSettings(['settings' => ['nativeApps' => true]]);
        $preset = $client->uploaders->ensure(['uploaders' => [['key' => 'avatars',  'name' => 'Avatars']]])['uploaders'][0];
        $token = MockServerClient::signClientToken('mock-key', ['projectId' => 'project-1', 'upload' => ['uploaderId' => $preset['id']], 'expiresIn' => 3600], $now + 120_000)['token'];
        $error = self::error(fn () => $mock->receiveBrowserUpload($preset['id'], ['name' => 'me.png', 'data' => 'png-bytes', 'type' => 'image/png', 'token' => $token]));
        self::assertSame(['client-token/invalid', ['maxExpiresInSeconds' => 3600]], [$error->errorCode, $error->details]);
        $ok = MockServerClient::signClientToken('mock-key', ['projectId' => 'project-1', 'upload' => ['uploaderId' => $preset['id']], 'expiresIn' => 3600], $now)['token'];
        self::assertSame('me.png', $mock->receiveBrowserUpload($preset['id'], ['name' => 'me.png', 'data' => 'png-bytes', 'type' => 'image/png', 'token' => $ok])['name']);
    }

    /** The client leaves signed URL lifetimes to the CDN: the mock's refuses one over 24 hours, naming the longest. */
    public function testTheCdnRefusesASignedUrlLastingOver24Hours(): void
    {
        $mock = new MockServerClient();
        $asset = $mock->decide(self::image($mock, 'private')['id'], 'allowed');
        $long = $mock->client()->cdn->signAssetUrl(['assetId' => $asset['id'], 'expiresIn' => 86400 + 120]);
        $refused = $mock->fetchCdn($long['url']);
        self::assertSame([403, ErrorCodes::SIGNED_URL_INVALID, ['maxExpiresInSeconds' => 86400]],
            [$refused->getStatusCode(), json_decode((string) $refused->getBody(), true)['code'], json_decode((string) $refused->getBody(), true)['details']]);
        $day = $mock->client()->cdn->signAssetUrl(['assetId' => $asset['id'], 'expiresIn' => 86400]);
        self::assertSame(200, $mock->fetchCdn($day['url'])->getStatusCode());
    }

    /** The client leaves viewer countries to the CDN: the mock's refuses claims whose region isn't one. */
    public function testTheCdnRefusesAViewerRegionThatIsNotACountry(): void
    {
        $mock = new MockServerClient();
        $asset = $mock->decide(self::image($mock)['id'], 'allowed');
        foreach (['XX', 'EU'] as $region) {
            $url = $mock->client()->cdn->getAssetUrl(['assetId' => $asset['id'], 'viewerClaims' => ['region' => $region]]);
            $refused = $mock->fetchCdn($url);
            self::assertSame([400, ErrorCodes::VIEWER_CLAIMS_INVALID], [$refused->getStatusCode(), json_decode((string) $refused->getBody(), true)['code']], $region);
        }
        $url = $mock->client()->cdn->getAssetUrl(['assetId' => $asset['id'], 'viewerClaims' => ['region' => 'DE']]);
        self::assertSame(200, $mock->fetchCdn($url)->getStatusCode());
    }

    /** The client sends every upload's type, size and part number as given; the mock refuses them as the API does. */
    public function testUploadsAreRefusedForTheirTypeSizeAndPartNumberAsTheApiDoes(): void
    {
        $mib = 1024 * 1024;
        $mock = new MockServerClient();
        $client = $mock->client();
        $error = self::error(fn () => $client->assets->create(['name' => 'x.bin', 'content' => ['data' => 'a', 'type' => 'application/octet-stream']]));
        self::assertSame([ErrorCodes::UPLOAD_UNSUPPORTED_TYPE, 'calmlens'], [$error->errorCode, $error->details['source']]);
        // In one request, from a stream the client can't read again.
        $once = fn (string $type, int $size) => fn () => $client->assets->create(['name' => 'big', 'content' => ['type' => $type, 'sizeInBytes' => $size,
            'data' => new \GuzzleHttp\Psr7\NoSeekStream(\GuzzleHttp\Psr7\Utils::streamFor(str_repeat('x', $size)))]]);
        foreach (['video/mp4' => 50 * $mib, 'image/png' => 10 * $mib] as $type => $limit) {
            $error = self::error($once($type, $limit + 1));
            self::assertSame([ErrorCodes::UPLOAD_TOO_LARGE, ['limitBytes' => $limit, 'source' => 'plan']], [$error->errorCode, $error->details], $type);
        }
        // A first part's declared total, before anything is stored.
        $before = count($client->assets->list()['items']);
        foreach (['application/pdf' => 2000 * $mib, 'application/vnd.ms-excel' => 50 * $mib, 'image/png' => 20 * $mib, 'video/mp4' => 2048 * $mib] as $type => $limit) {
            $error = self::error(fn () => $client->assets->create(['name' => 'doc', 'part' => ['type' => $type, 'data' => str_repeat('x', 5 * $mib)],
                'totalSizeInBytes' => $limit + 1]));
            self::assertSame([ErrorCodes::UPLOAD_TOO_LARGE, ['limitBytes' => $limit, 'source' => 'plan']], [$error->errorCode, $error->details], $type);
        }
        self::assertCount($before, $client->assets->list()['items']);
        // A part before the last under 5 MiB, and a first request that isn't the first part.
        self::assertSame(ErrorCodes::UPLOAD_PAYLOAD_INVALID, self::code(fn () => $client->assets->create(['name' => 'clip.mp4',
            'part' => ['type' => 'video/mp4', 'data' => 'a']])));
        self::assertSame(ErrorCodes::UPLOAD_USE_UPLOAD_PART, self::code(fn () => $client->assets->create(['name' => 'clip.mp4',
            'part' => ['type' => 'video/mp4', 'data' => 'a', 'partNumber' => 2, 'isFinal' => true]])));
        self::assertSame(ErrorCodes::UPLOAD_USE_UPLOAD_PART, self::code(fn () => $client->assets->create(['name' => 'notes',
            'part' => ['type' => 'text/plain', 'plainText' => 'a', 'partNumber' => 2, 'isFinal' => true]])));
        self::assertCount($before, $client->assets->list()['items']);
    }

    /** A declared size the file doesn't have refuses the upload, without storing or completing anything. */
    public function testADeclaredSizeTheFileDoesNotHaveIsRefused(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $browser = (fn () => $this->browser)->call($mock);
        // The request sent last, again with `sizeInBytes` declared as 99 (to `$path` when given) and without its idempotency key.
        $resend = function (?string $path = null) use ($mock, $browser): array {
            $requests = $mock->requests();
            $request = end($requests)->request->withoutHeader('Idempotency-Key');
            $uri = $request->getUri();
            parse_str($uri->getQuery(), $query);
            $response = $browser->sendRequest($request->withUri(($path === null ? $uri : $uri->withPath($path))
                ->withQuery(http_build_query(['sizeInBytes' => 99] + $query))));
            return [$response->getStatusCode(), json_decode((string) $response->getBody(), true)['code'] ?? null];
        };
        $client->assets->create(['name' => 'photo.png', 'content' => ['data' => 'png-bytes', 'type' => 'image/png']]);
        self::assertSame([400, ErrorCodes::UPLOAD_PAYLOAD_INVALID], $resend());
        self::assertCount(1, $client->assets->list()['items']);
        // A part of another size than declared leaves its upload open where it was.
        $part = ['type' => 'video/mp4', 'data' => str_repeat('x', 5 * 1024 * 1024)];
        $open = $client->assets->create(['name' => 'a.mp4', 'part' => $part]);
        $other = $client->assets->create(['name' => 'b.mp4', 'part' => $part]);
        $client->assets->uploadPart(['assetId' => $other['id'], 'part' => ['data' => 'end', 'partNumber' => 2, 'isFinal' => true]]);
        self::assertSame([400, ErrorCodes::UPLOAD_PAYLOAD_INVALID], $resend('/v1/assets/' . $open['id'] . '/parts'));
        $still = $client->assets->retrieve(['assetId' => $open['id']]);
        self::assertSame(['uploading', 1], [$still['upload']['status'], $still['upload']['partsReceived']]);
    }

    /** An uploader anyone may upload through takes a browser upload without a token, from any origin when explicitly allowed. */
    public function testABrowserUploadNeedsNoTokenWhenAnyoneMayUpload(): void
    {
        $mock = new MockServerClient();
        $mock->client()->projects->updateSettings(['settings' => ['allowUploadsFromAnyOrigin' => true]]);
        $preset = $mock->client()->uploaders->ensure(['uploaders' => [['key' => 'open',  'name' => 'Open',
            'access' => 'anyone', 'dailyUploadLimit' => 100]]])['uploaders'][0];
        self::assertSame($preset['id'], $mock->receiveBrowserUpload($preset['id'], ['name' => 'me.png', 'data' => 'png-bytes', 'type' => 'image/png',
            'origin' => 'https://anywhere.example'])['uploaderId']);
        self::assertSame(ErrorCodes::UPLOADER_NOT_FOUND, self::code(fn () => $mock->receiveBrowserUpload('upl_00000000000000000000',
            ['name' => 'me.png', 'data' => 'png-bytes', 'type' => 'image/png'])));
    }

    /** An imported guest with only an email is an author by that email, and an author needs an id or an email. */
    public function testAnImportedGuestWithOnlyAnEmailIsAnAuthorByThatEmail(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $client->projects->updateSettings(['settings' => ['origins' => []]]);
        $line = ['id' => 'c-1', 'thread' => ['key' => 'a'], 'author' => ['name' => 'Guest', 'email' => 'Guest@Example.com'],
            'body' => 'Hello', 'createdAt' => 1765000000000];
        self::assertSame(1, $client->discussions->import(['posts' => [$line]])['imported']);
        $authors = $client->authors->list(['email' => 'guest@example.com'])->items;
        self::assertSame([[true, 'Guest']], array_map(fn ($author) => [str_starts_with($author->authorId, 'athr_'), $author->profile?->name], $authors));
        $error = self::error(fn () => $client->discussions->import([
            'posts' => [['author' => ['name' => 'Nobody'], 'id' => 'c-2'] + $line]]));
        self::assertSame([['path' => 'posts.0.author.id', 'code' => ErrorCodes::VALIDATION_INVALID_VALUE]],
            array_map(fn ($found) => ['path' => $found['path'], 'code' => $found['code']], $error->details['issues']));
    }

    /** `posts.list` takes an author ID, and the mock fails the author export and avatar calls by their own names. */
    public function testPostsFilterByAuthorAndReaderCallsFailByName(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $client->projects->updateSettings(['settings' => ['origins' => []]]);
        $client->discussions->import(['posts' => [
            ['id' => 'c-1', 'thread' => ['key' => 'a'], 'author' => ['id' => 'u-1', 'name' => 'Priya'], 'body' => 'One', 'createdAt' => 1765000000000],
            ['id' => 'c-2', 'thread' => ['key' => 'a'], 'author' => ['id' => 'u-2', 'name' => 'Sam'], 'body' => 'Two', 'createdAt' => 1765000001000],
            ['id' => 'c-3', 'thread' => ['key' => 'a'], 'author' => ['id' => 'u-1', 'name' => 'Priya'], 'body' => 'Three', 'createdAt' => 1765000002000],
        ]]);
        $all = $client->posts->list([])->items;
        $priya = $all[0]['author']['authorId'];
        self::assertSame('u-1', $priya);
        self::assertSame(['Three', 'One'], array_map(fn ($post) => $post['body'], $client->posts->list(['authorId' => $priya])->items));
        $error = self::error(fn () => $client->posts->list(['authorId' => '']));
        self::assertSame([ErrorCodes::VALIDATION_INVALID_REQUEST, [['path' => 'authorId', 'code' => ErrorCodes::VALIDATION_TOO_SMALL]]],
            [$error->errorCode, array_map(fn ($found) => ['path' => $found['path'], 'code' => $found['code']], $error->details['issues'])]);

        $mock->failNextRequest(new CalmLensException(ErrorCodes::SERVER_INTERNAL_ERROR, 'Down', 500), 'authors.deleteAvatar');
        $mock->failNextRequest(new CalmLensException(ErrorCodes::AUTHOR_NOT_FOUND, 'Gone', 404), 'authors.export');
        self::assertSame('Priya', $client->authors->retrieve(['authorId' => $priya])['profile']['name']);
        self::assertSame(ErrorCodes::AUTHOR_NOT_FOUND, self::code(fn () => $client->authors->export(['authorId' => $priya])));
        self::assertSame(ErrorCodes::SERVER_INTERNAL_ERROR, self::code(fn () => $client->authors->deleteAvatar(['authorId' => $priya], ['maxRetries' => 0])));
        self::assertSame(['One', 'Three'], array_map(fn ($post) => $post['body'], $client->authors->export(['authorId' => $priya])->posts));
    }

    public function testPlatformSettingsAndDiscussionImportsHandleAttachments(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $site = $client->projects->retrieveSettings();
        self::assertNull($site->attachmentUploaderId);
        self::assertFalse($site->settings->discussions->attachments);
        $updated = $client->projects->updateSettings(['settings' => ['discussions' => ['attachments' => true]]]);
        self::assertTrue($updated->settings->discussions->attachments);
        $enabled = $client->projects->updateSettings(['settings' => ['origins' => [], 'discussions' => ['attachments' => true]]]);
        self::assertTrue($enabled->settings->discussions->attachments);

        $badSetting = self::error(fn () => $client->projects->updateSettings(['settings' => ['discussions' => ['attachments' => 'yes']]]));
        self::assertSame([['path' => 'settings.discussions.attachments', 'code' => ErrorCodes::VALIDATION_INVALID_TYPE]],
            array_map(fn ($found) => ['path' => $found['path'], 'code' => $found['code']], $badSetting->details['issues']));

        $base = ['id' => 'c-1', 'thread' => ['key' => 'a'], 'author' => ['id' => 'u-1', 'name' => 'Ada'],
            'body' => 'Look', 'createdAt' => 1765000000000];
        $urls = array_map(fn (int $n) => ['url' => "https://example.com/$n.jpg"], range(0, 3));
        self::assertSame(1, $client->discussions->import(['posts' => [$base + ['attachments' => $urls]]])->imported);
        $post = $client->posts->list([])->items[0];
        self::assertSame([], $post->attachments);
        $exported = $client->authors->export(['authorId' => $post->author->authorId]);
        self::assertSame([], $exported->posts[0]->attachments);

        $badCases = [
            ['not-a-list', 'posts.0.attachments', ErrorCodes::VALIDATION_INVALID_TYPE],
            [array_map(fn (int $n) => ['url' => "https://example.com/$n.jpg"], range(0, 4)), 'posts.0.attachments', ErrorCodes::VALIDATION_TOO_BIG],
            [['https://example.com/0.jpg'], 'posts.0.attachments.0', ErrorCodes::VALIDATION_INVALID_TYPE],
            [[['url' => 'https://example.com/0.jpg', 'extra' => 1]], 'posts.0.attachments.0', ErrorCodes::VALIDATION_UNKNOWN_FIELD],
            [[[]], 'posts.0.attachments.0.url', ErrorCodes::VALIDATION_INVALID_TYPE],
            [[['url' => null]], 'posts.0.attachments.0.url', ErrorCodes::VALIDATION_INVALID_TYPE],
            [[['url' => 'ftp://example.com/0.jpg']], 'posts.0.attachments.0.url', ErrorCodes::VALIDATION_INVALID_FORMAT],
        ];
        foreach ($badCases as [$attachments, $expectedPath, $expectedCode]) {
            $error = self::error(fn () => $client->discussions->import([
                'posts' => [['id' => 'c-2', 'attachments' => $attachments] + $base],
            ]));
            self::assertSame([['path' => $expectedPath, 'code' => $expectedCode]],
                array_map(fn ($found) => ['path' => $found['path'], 'code' => $found['code']], $error->details['issues']));
        }
    }

    public function testUnifiedProjectSettingsMergeNestedFieldsAndClearWithNull(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $folder = $client->folders->create(['name' => 'DefaultUploads']);
        $initial = $client->projects->retrieveSettings();
        self::assertNull($initial->avatarUploaderId);
        self::assertNull($initial->attachmentUploaderId);
        self::assertSame([], $initial->settings->origins);
        self::assertSame('invisible', $initial->settings->humanCheck);
        self::assertFalse($initial->settings->nativeApps);
        self::assertTrue($initial->settings->discussions->signIn->sso);

        $updated = $client->projects->updateSettings(['settings' => [
            'origins' => ['https://App.Example'],
            'defaultFolderId' => $folder->id,
            'humanCheck' => 'always',
            'nativeApps' => true,
            'discussions' => ['signIn' => ['sso' => false], 'closeAfterDays' => 30],
            'theme' => ['colorScheme' => 'dark', 'light' => ['primary' => '#112233'], 'radius' => 8, 'fontFamily' => 'Inter'],
        ]]);
        self::assertSame(['https://app.example'], $updated->settings->origins);
        self::assertSame($folder->id, $updated->settings->defaultFolderId);
        self::assertSame('always', $updated->settings->humanCheck);
        self::assertTrue($updated->settings->nativeApps);
        self::assertFalse($updated->settings->discussions->signIn->sso);
        self::assertTrue($updated->settings->discussions->signIn->email);
        self::assertSame(30, $updated->settings->discussions->closeAfterDays);
        self::assertSame(['colorScheme' => 'dark', 'light' => ['primary' => '#112233', 'surface' => null], 'dark' => ['primary' => null, 'surface' => null], 'radius' => 8, 'fontFamily' => 'Inter'],
            $updated->settings->theme->toArray());

        $cleared = $client->projects->updateSettings(['settings' => [
            'origins' => null,
            'defaultFolderId' => null,
            'humanCheck' => null,
            'nativeApps' => null,
            'discussions' => ['closeAfterDays' => null],
            'theme' => ['light' => ['primary' => null], 'radius' => null, 'fontFamily' => null],
        ]]);
        self::assertSame([], $cleared->settings->origins);
        self::assertNull($cleared->settings->defaultFolderId);
        self::assertSame('invisible', $cleared->settings->humanCheck);
        self::assertFalse($cleared->settings->nativeApps);
        self::assertNull($cleared->settings->discussions->closeAfterDays);
        self::assertNull($cleared->settings->theme->light->primary);
        self::assertNull($cleared->settings->theme->radius);
        self::assertNull($cleared->settings->theme->fontFamily);
    }

    public function testUploadersAndMetadataFieldsSupportRetrieveCreateAndUpdate(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();

        $createdUploader = $client->uploaders->create(['key' => 'clips', 'name' => 'Clips', 'revealDecision' => true]);
        self::assertSame(201, $createdUploader->getLastResponse()?->status);
        self::assertSame([1, 'clips', 'Clips', true], [$createdUploader->revision, $createdUploader->key, $createdUploader->name, $createdUploader->revealDecision]);
        self::assertSame(ErrorCodes::UPLOADER_KEY_TAKEN, self::code(fn () => $client->uploaders->create(['key' => 'clips', 'name' => 'Duplicate'])));
        self::assertSame($createdUploader->id, $client->uploaders->retrieve(['uploaderId' => $createdUploader->id])->id);
        $updatedUploader = $client->uploaders->update(['uploaderId' => $createdUploader->id, 'revision' => 1, 'name' => 'Short clips']);
        self::assertSame([2, 'Short clips', true], [$updatedUploader->revision, $updatedUploader->name, $updatedUploader->revealDecision]);
        self::assertSame(ErrorCodes::UPLOADER_REVISION_CONFLICT, self::code(fn () => $client->uploaders->update(['uploaderId' => $createdUploader->id, 'revision' => 1, 'name' => 'Stale'])));

        $createdField = $client->metadataFields->create(['id' => 'score', 'title' => 'Score', 'type' => 'number', 'description' => 'Numeric score']);
        self::assertSame(201, $createdField->getLastResponse()?->status);
        self::assertSame(['score', 'Score', 'number', 'tag', '#64748b', 'Numeric score'],
            [$createdField->id, $createdField->title, $createdField->type, $createdField->icon, $createdField->color, $createdField->description]);
        self::assertSame(ErrorCodes::METADATA_FIELD_ALREADY_EXISTS, self::code(fn () => $client->metadataFields->create(['id' => 'score', 'title' => 'Dup', 'type' => 'string'])));
        self::assertSame('Score', $client->metadataFields->retrieve(['fieldId' => 'score'])->title);
        $updatedField = $client->metadataFields->update(['fieldId' => 'score', 'title' => 'Rating', 'description' => null, 'icon' => 'hash']);
        self::assertSame(['Rating', 'hash', null], [$updatedField->title, $updatedField->icon, $updatedField->description]);
    }

    public function testAssetMetadataMapsValidationAltTextBatchVisibilitySearchCursorAndSignalsLimit(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $client->metadataFields->ensure(['fields' => [
            ['id' => 'score', 'title' => 'Score', 'type' => 'number'],
            ['id' => 'publishedAt', 'title' => 'Published', 'type' => 'date'],
            ['id' => 'sourceUrl', 'title' => 'Source', 'type' => 'url'],
            ['id' => 'verified', 'title' => 'Verified', 'type' => 'boolean'],
        ]]);

        $badCreate = self::error(fn () => $client->assets->create([
            'name' => 'bad',
            'content' => ['plainText' => 'hello'],
            'metadata' => ['score' => 'not-a-number', 'publishedAt' => 'not-a-date', 'sourceUrl' => 'ftp://bad.example', 'verified' => 'yes'],
        ]));
        self::assertSame(ErrorCodes::VALIDATION_INVALID_REQUEST, $badCreate->errorCode);
        self::assertSame(['metadata.score', 'metadata.publishedAt', 'metadata.sourceUrl', 'metadata.verified'],
            array_column($badCreate->details['issues'], 'path'));

        // Empty metadata map serializes as `{}` on both request and response, while non-empty lists fail validation unless formatted as legacy [{id, value}] items.
        $emptyMetaAsset = $client->assets->create(['name' => 'empty-meta', 'content' => ['plainText' => 'hello'], 'metadata' => [], 'altText' => '  A greeting  ']);
        self::assertSame([], $emptyMetaAsset->metadata);
        self::assertSame('A greeting', $emptyMetaAsset->altText);
        $lastReq = $mock->requests()[array_key_last($mock->requests())];
        self::assertStringContainsString('"metadata":{}', (string) $lastReq->request->getBody());
        self::assertStringContainsString('"metadata":{}', json_encode($emptyMetaAsset, JSON_THROW_ON_ERROR));
        /** @phpstan-ignore argument.type */
        $badList = self::error(fn () => $client->assets->update(['assetId' => $emptyMetaAsset->id, 'metadata' => ['bad-list']]));
        self::assertSame(ErrorCodes::VALIDATION_INVALID_REQUEST, $badList->errorCode);
        self::assertSame([['path' => 'metadata.0', 'code' => 'validation/invalid-type']], array_map(fn (array $i) => ['path' => $i['path'], 'code' => $i['code']], $badList->details['issues']));

        // Legacy [{id, value}] array metadata is accepted and normalized on create, multipart upload, update, and batch, and checked against declared field types.
        $legacyCreated = $client->assets->create([
            'name' => 'legacy-file',
            'content' => ['type' => 'image/png', 'data' => 'PNG'],
            'metadata' => [['id' => 'score', 'value' => 10], ['id' => 'ignored', 'value' => null]],
        ]);
        self::assertSame(['score' => 10], $legacyCreated->metadata);
        $client->assets->update(['assetId' => $legacyCreated->id, 'metadata' => [['id' => 'score', 'value' => 11], ['id' => 'verified', 'value' => true]]]);
        self::assertSame(['score' => 11, 'verified' => true], $client->assets->retrieve(['assetId' => $legacyCreated->id])->metadata);
        $client->assets->batch(['assetIds' => [$legacyCreated->id], 'operation' => Assets::BATCH_UPDATE_METADATA, 'metadata' => [['id' => 'score', 'value' => null], ['id' => 'sourceUrl', 'value' => 'https://example.com']]]);
        self::assertSame(['verified' => true, 'sourceUrl' => 'https://example.com'], $client->assets->retrieve(['assetId' => $legacyCreated->id])->metadata);

        $badLegacyType = self::error(fn () => $client->assets->create(['name' => 'bad-legacy', 'content' => ['plainText' => 'hi'], 'metadata' => [['id' => 'score', 'value' => 'nan']]]));
        self::assertSame([['path' => 'metadata.score', 'code' => 'validation/invalid-type']], array_map(fn (array $i) => ['path' => $i['path'], 'code' => $i['code']], $badLegacyType->details['issues']));

        /** @phpstan-ignore argument.type */
        $badScalarMeta = self::error(fn () => $client->assets->update(['assetId' => $emptyMetaAsset->id, 'metadata' => 5]));
        self::assertSame([['path' => 'metadata', 'code' => 'validation/invalid-value']], array_map(fn (array $i) => ['path' => $i['path'], 'code' => $i['code']], $badScalarMeta->details['issues']));

        /** @phpstan-ignore argument.type */
        $badBatchNull = self::error(fn () => $client->assets->batch(['assetIds' => [$emptyMetaAsset->id], 'operation' => Assets::BATCH_UPDATE_METADATA, 'metadata' => null]));
        self::assertSame([['path' => 'metadata', 'code' => 'validation/invalid-value']], array_map(fn (array $i) => ['path' => $i['path'], 'code' => $i['code']], $badBatchNull->details['issues']));

        $badBatchEmpty = self::error(fn () => $client->assets->batch(['assetIds' => [$emptyMetaAsset->id], 'operation' => Assets::BATCH_UPDATE_METADATA, 'metadata' => []]));
        self::assertSame([['path' => 'metadata', 'code' => 'validation/too-small']], array_map(fn (array $i) => ['path' => $i['path'], 'code' => $i['code']], $badBatchEmpty->details['issues']));

        /** @phpstan-ignore argument.type */
        $badItemId = self::error(fn () => $client->assets->create(['name' => 'bad-id', 'content' => ['plainText' => 'hi'], 'metadata' => [['id' => '', 'value' => 1]]]));
        self::assertSame([['path' => 'metadata.0.id', 'code' => 'validation/invalid-value']], array_map(fn (array $i) => ['path' => $i['path'], 'code' => $i['code']], $badItemId->details['issues']));

        /** @phpstan-ignore argument.type */
        $missingItemVal = self::error(fn () => $client->assets->create(['name' => 'no-val', 'content' => ['plainText' => 'hi'], 'metadata' => [['id' => 'a']]]));
        self::assertSame([['path' => 'metadata.0.value', 'code' => 'validation/invalid-value']], array_map(fn (array $i) => ['path' => $i['path'], 'code' => $i['code']], $missingItemVal->details['issues']));

        // Update sets keys, clears keys with null, and rejects wrong types.
        $client->assets->update(['assetId' => $emptyMetaAsset->id, 'metadata' => ['score' => 42, 'verified' => true, 'extra' => null]]);
        self::assertSame(['score' => 42, 'verified' => true], $client->assets->retrieve(['assetId' => $emptyMetaAsset->id])->metadata);
        $client->assets->batch(['assetIds' => [$emptyMetaAsset->id], 'operation' => Assets::BATCH_UPDATE_METADATA, 'metadata' => ['verified' => null, 'sourceUrl' => 'https://example.com']]);
        self::assertSame(['score' => 42, 'sourceUrl' => 'https://example.com'], $client->assets->retrieve(['assetId' => $emptyMetaAsset->id])->metadata);
        $client->assets->batch(['assetIds' => [$emptyMetaAsset->id], 'operation' => Assets::BATCH_SET_VISIBILITY, 'visibility' => 'public']);
        self::assertSame(Asset::VISIBILITY_PUBLIC, $client->assets->retrieve(['assetId' => $emptyMetaAsset->id])->visibility);

        // `authors->listSignals` passes optional `pageSize` and checks 1..100.
        $withAuthor = $client->assets->classify(['name' => 'auth-post', 'content' => ['plainText' => 'hi'], 'authorId' => 'author-1', 'altText' => 'Post note']);
        self::assertSame('Post note', $withAuthor->altText);

        // `events->list()` without cursor or since starts at the beginning (`since = 0`).
        $feedStart = $client->events->list(['pageSize' => 1]);
        self::assertCount(1, $feedStart->items);
        self::assertTrue($feedStart->hasMore);

        $signals = $client->authors->listSignals(['authorId' => 'author-1', 'pageSize' => 25]);
        self::assertSame([], $signals->items);
        self::assertSame('pageSize=25', $mock->requests()[array_key_last($mock->requests())]->request->getUri()->getQuery());
        self::assertSame(ErrorCodes::VALIDATION_INVALID_REQUEST, self::code(fn () => $client->authors->listSignals(['authorId' => 'author-1', 'pageSize' => 101])));

        // `assets->search` paginates with `cursor`, `nextCursor`, `hasMore`, `folderId` and `accept`.
        $folder = $client->folders->create(['name' => 'SearchFolder']);
        foreach (['item-1', 'item-2', 'item-3'] as $name) {
            $client->assets->create(['name' => "searchable $name", 'folderId' => $folder->id, 'content' => ['data' => 'png', 'type' => 'image/png']]);
        }
        $page1 = $client->assets->search(['query' => 'searchable', 'folderId' => $folder->id, 'accept' => 'image/*', 'pageSize' => 2]);
        self::assertCount(2, $page1->items);
        self::assertTrue($page1->hasMore);
        self::assertIsString($page1->nextCursor);
        $page2 = $client->assets->search(['query' => 'searchable', 'folderId' => $folder->id, 'accept' => 'image/*', 'pageSize' => 2, 'cursor' => $page1->nextCursor]);
        self::assertCount(1, $page2->items);
        self::assertFalse($page2->hasMore);
        self::assertNull($page2->nextCursor);
        self::assertSame(ErrorCodes::CURSOR_INVALID, self::code(fn () => $client->assets->search(['query' => 'other', 'cursor' => $page1->nextCursor])));

        // `assets->search` filters by `decision`, isolates cursors to `decision`, and validates `decision`.
        $pending1 = $client->assets->create(['name' => 'decision-pending-1', 'content' => ['plainText' => 'decisiontoken']]);
        $pending2 = $client->assets->create(['name' => 'decision-pending-2', 'content' => ['plainText' => 'decisiontoken']]);
        $allowed = $client->assets->classify(['name' => 'decision-allowed', 'content' => ['plainText' => 'decisiontoken']]);
        self::assertSame([$allowed->id], array_map(fn ($item) => $item['asset']['id'], $client->assets->search(['query' => 'decisiontoken', 'decision' => 'allowed'])['items']));
        self::assertSame([], $client->assets->search(['query' => 'decisiontoken', 'decision' => 'blocked'])['items']);
        $decPage1 = $client->assets->search(['query' => 'decisiontoken', 'decision' => 'pending', 'pageSize' => 1]);
        self::assertCount(1, $decPage1->items);
        self::assertTrue($decPage1->hasMore);
        self::assertIsString($decPage1->nextCursor);
        $decPage2 = $client->assets->search(['query' => 'decisiontoken', 'decision' => 'pending', 'pageSize' => 1, 'cursor' => $decPage1->nextCursor]);
        self::assertCount(1, $decPage2->items);
        self::assertFalse($decPage2->hasMore);
        self::assertNull($decPage2->nextCursor);
        $pendingIds = [$decPage1->items[0]['asset']['id'], $decPage2->items[0]['asset']['id']];
        sort($pendingIds);
        $expectedPending = [$pending1->id, $pending2->id];
        sort($expectedPending);
        self::assertSame($expectedPending, $pendingIds);
        self::assertSame(ErrorCodes::CURSOR_INVALID, self::code(fn () => $client->assets->search(['query' => 'decisiontoken', 'decision' => 'allowed', 'pageSize' => 1, 'cursor' => $decPage1->nextCursor])));
        self::assertSame('validation/invalid-value', self::error(fn () => $client->assets->search(['query' => 'decisiontoken', 'decision' => 'invalid']))->details['issues'][0]['code']);
    }

    public function testRetrieveUsageReturnsPeriodTotalsValidatesPeriodAndRecordsRequests(): void
    {
        $clock = 1_760_000_000_000; // 2025-10-09T08:53:20Z
        $mock = new MockServerClient(now: static fn (): int => $clock);
        $client = $mock->client();
        $client->assets->classify(['name' => 'pic.png', 'content' => ['data' => 'png', 'type' => 'image/png']]);

        $month = $client->projects->retrieveUsage();
        self::assertSame($mock->projectId, $month->projectId);
        self::assertSame('month', $month->period->kind);
        self::assertSame($clock, $month->updatedAt);
        $byMeter = [];
        foreach ($month->meters as $meter) {
            $byMeter[$meter->meter] = $meter;
        }
        self::assertSame(1, $byMeter['image_classification']->quantity);
        self::assertSame('2025-10-09', $byMeter['image_classification']->daily[0]->date);
        self::assertSame(1, $byMeter['image_classification']->daily[0]->quantity);

        $year = $client->projects->retrieveUsage(['period' => 'year']);
        self::assertSame(['year', $clock], [$year->period->kind, $year->period->end]);
        self::assertLessThan($month->period->start, $year->period->start);
        $last = $mock->requests()[array_key_last($mock->requests())];
        self::assertSame('/v1/projects/' . $mock->projectId . '/usage', $last->request->getUri()->getPath());
        self::assertSame(['period' => 'year'], $last->query);

        /** @phpstan-ignore argument.type */
        $invalid = self::error(fn () => $client->projects->retrieveUsage(['period' => 'week']));
        self::assertSame(ErrorCodes::VALIDATION_INVALID_REQUEST, $invalid->errorCode);
        self::assertSame([['path' => 'period', 'code' => 'validation/invalid-value']], array_map(
            fn (array $i): array => ['path' => $i['path'], 'code' => $i['code']],
            $invalid->details['issues'],
        ));

        $unknown = self::error(fn () => $client->projects->retrieveUsage([], ['extraQuery' => ['extra' => '1']]));
        self::assertSame(ErrorCodes::VALIDATION_INVALID_REQUEST, $unknown->errorCode);
        self::assertSame([['path' => '', 'code' => 'validation/unknown-field']], array_map(
            fn (array $i): array => ['path' => $i['path'], 'code' => $i['code']],
            $unknown->details['issues'],
        ));
    }

    public function testOverlayTextAllowsLatinExtendedAAndNewlines(): void
    {
        $mock = new MockServerClient();
        $url = $mock->client()->cdn->getAssetUrl([
            'assetId' => 'ast_1',
            'transform' => ['overlays' => [['text' => "Łódź\nLine 2"]]],
        ]);
        self::assertStringContainsString('overlays.0.text=', $url);
    }

    public function testSignAssetUrlValidatesOverlayTextCharactersAndLength(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();

        $valid = $client->cdn->signAssetUrl([
            'assetId' => 'ast_1',
            'transform' => ['overlays' => [['text' => str_repeat('a', 100)]]],
        ]);
        self::assertStringContainsString('overlays.0.text=', $valid->url);

        foreach ([
            ['overlays' => [['text' => 'Hi 👋']]],
            ['overlays' => [['text' => '']]],
            ['overlays' => [['text' => str_repeat('a', 101)]]],
            'width=640,overlays.0.text=Hi 👋',
            'width=640,overlays.0.text=' . str_repeat('a', 101),
            'width=800,overlays.0.text=' . rawurlencode('© 佐藤 健太'),
            'width=640,overlays.0.text=' . rawurlencode('Hi 👋'),
            'overlays.0.text=%C2%AD',
            'overlays.0.text=50% off,overlays.1.text=' . rawurlencode('佐藤'),
        ] as $invalidTransform) {
            self::assertSame(
                SdkErrorCodes::INVALID_ARGUMENT,
                self::code(fn () => $client->cdn->signAssetUrl([
                    'assetId' => 'ast_1',
                    'transform' => $invalidTransform,
                ])),
            );
        }

        foreach ([
            'overlays.0.text=' . rawurlencode('Café Łódź'),
            'overlays.0.text=100% pure',
            'overlays.0.text=100%25%20pure',
        ] as $validTransform) {
            $signed = $client->cdn->signAssetUrl([
                'assetId' => 'ast_1',
                'transform' => $validTransform,
            ]);
            self::assertStringContainsString('overlays.0.text=', $signed->url);
        }
    }

    public function testPlaintextDocumentServesRenderedUtf8WithoutModelRenderedField(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $note = $client->assets->classify([
            'name' => 'note.md',
            'content' => ['plainText' => 'Hello, world!', 'type' => 'text/markdown; charset=iso-8859-1'],
            'processingOptions' => ['retainContent' => true],
            'visibility' => 'private',
        ]);
        self::assertSame('plaintext-document', $note->type);
        self::assertNull($note->content->rendered);

        $signed = $client->cdn->signAssetUrl(['assetId' => $note->id, 'resource' => 'rendered']);
        $fetched = $mock->fetchCdn($signed->url);
        self::assertSame(200, $fetched->getStatusCode());
        self::assertSame('text/markdown; charset=utf-8', $fetched->getHeaderLine('Content-Type'));
        self::assertSame('Hello, world!', (string) $fetched->getBody());

        $rejected = $client->cdn->serve(['assetId' => $note->id, 'resource' => 'rendered', 'transform' => 'width=10']);
        self::assertSame(403, $rejected->getStatusCode());

        $publicNote = $client->assets->classify([
            'name' => 'public.txt',
            'content' => ['plainText' => 'Public note', 'type' => 'text/plain'],
            'processingOptions' => ['retainContent' => true],
            'visibility' => 'public',
        ]);
        $publicServed = $client->cdn->serve(['assetId' => $publicNote->id, 'resource' => 'rendered']);
        self::assertSame(200, $publicServed->getStatusCode());
        self::assertSame('text/plain; charset=utf-8', $publicServed->getHeaderLine('Content-Type'));
        self::assertSame('Public note', (string) $publicServed->getBody());

        $transformRejected = $client->cdn->serve(['assetId' => $publicNote->id, 'resource' => 'rendered', 'transform' => 'width=10']);
        self::assertSame(400, $transformRejected->getStatusCode());
        self::assertSame(ErrorCodes::TRANSFORM_INVALID, json_decode((string) $transformRejected->getBody(), true)['code']);

        $preview = $client->cdn->serve(['assetId' => $publicNote->id, 'resource' => 'preview']);
        self::assertSame(404, $preview->getStatusCode());
        self::assertSame(ErrorCodes::ASSET_NO_RENDERED_VERSION, json_decode((string) $preview->getBody(), true)['code']);
    }

    public function testBundleAggregatesChildDecisionsAndRegions(): void
    {
        $childDecision = static fn (string $name): MockDecision => match ($name) {
            'bad.png' => MockDecision::of('blocked')->flag('sexual', 0.91)->region('DE', 'purged', 'de-netzwerk'),
            default => MockDecision::of('allowed')->region('DE', 'limited', 'de-soft'),
        };

        $mock = new MockServerClient(moderate: static fn (MockModerationInput $input) => $childDecision($input->asset->name));
        $client = $mock->client();
        $bundle = $client->assets->create(['type' => 'bundle', 'name' => 'post']);
        $client->assets->create(['parentId' => $bundle->id, 'name' => 'ok.png', 'content' => ['data' => 'ok', 'type' => 'image/png']]);
        $client->assets->create(['parentId' => $bundle->id, 'name' => 'bad.png', 'content' => ['data' => 'bad', 'type' => 'image/png']]);
        $client->assets->completeBundle(['assetId' => $bundle->id]);

        $decided = $mock->completeProcessing($bundle->id);
        self::assertSame('blocked', $decided->classification->moderation->decision);
        self::assertSame(['sexual'], $decided->classification->moderation->flaggedCategories);
        self::assertCount(1, $decided->classification->moderation->regions);
        self::assertSame(['DE', 'purged'], [$decided->classification->moderation->regions[0]->region, $decided->classification->moderation->regions[0]->status]);

        $autoMock = new MockServerClient(
            completeProcessing: true,
            moderate: static fn (MockModerationInput $input) => $childDecision($input->asset->name),
        );
        $autoClient = $autoMock->client();
        $autoBundle = $autoClient->assets->create(['type' => 'bundle', 'name' => 'post']);
        $autoClient->assets->create(['parentId' => $autoBundle->id, 'name' => 'ok.png', 'content' => ['data' => 'ok', 'type' => 'image/png']]);
        $autoClient->assets->create(['parentId' => $autoBundle->id, 'name' => 'bad.png', 'content' => ['data' => 'bad', 'type' => 'image/png']]);
        $autoDone = $autoClient->assets->completeBundle(['assetId' => $autoBundle->id]);
        self::assertSame('blocked', $autoDone->classification->moderation->decision);
        self::assertSame(['sexual'], $autoDone->classification->moderation->flaggedCategories);
    }

    public function testBundlePropagatesPendingReview(): void
    {
        $mixedDecision = static fn (string $name): MockDecision => match ($name) {
            'sampled.png' => MockDecision::of('allowed')->pendingReview('sampled'),
            'spam.png' => MockDecision::of('limited')->flag('spam', 0.7)->pendingReview('uncertain', ['spam']),
            'hate-sexual.png' => MockDecision::of('limited')->flag('hate', 0.7)->pendingReview('uncertain', ['hate', 'sexual']),
            default => MockDecision::of('allowed'),
        };
        $autoMock = new MockServerClient(
            completeProcessing: true,
            moderate: static fn (MockModerationInput $input) => $mixedDecision($input->asset->name),
        );
        $autoClient = $autoMock->client();
        $autoBundle = $autoClient->assets->create(['type' => 'bundle', 'name' => 'post']);
        $autoClient->assets->create(['parentId' => $autoBundle->id, 'name' => 'sampled.png', 'content' => ['data' => 'a', 'type' => 'image/png']]);
        $autoClient->assets->create(['parentId' => $autoBundle->id, 'name' => 'spam.png', 'content' => ['data' => 'b', 'type' => 'image/png']]);
        $autoClient->assets->create(['parentId' => $autoBundle->id, 'name' => 'hate-sexual.png', 'content' => ['data' => 'c', 'type' => 'image/png']]);
        $autoDone = $autoClient->assets->completeBundle(['assetId' => $autoBundle->id]);
        $review = $autoDone->classification->moderation->pendingReview;
        self::assertNotNull($review);
        self::assertSame('uncertain', $review->reason);
        self::assertSame(['sexual', 'hate', 'spam'], $review->uncertainCategories);

        $sampledMock = new MockServerClient(
            moderate: static fn (MockModerationInput $input) => $input->asset->name === 'sampled.png'
                ? MockDecision::of('allowed')->pendingReview('sampled')
                : MockDecision::of('allowed'),
        );
        $sampledClient = $sampledMock->client();
        $sampledBundle = $sampledClient->assets->create(['type' => 'bundle', 'name' => 'post']);
        $sampledClient->assets->create(['parentId' => $sampledBundle->id, 'name' => 'ok.png', 'content' => ['data' => 'a', 'type' => 'image/png']]);
        $sampledClient->assets->create(['parentId' => $sampledBundle->id, 'name' => 'sampled.png', 'content' => ['data' => 'b', 'type' => 'image/png']]);
        $sampledClient->assets->completeBundle(['assetId' => $sampledBundle->id]);
        $settled = $sampledMock->completeProcessing($sampledBundle->id);
        $sampledReview = $settled->classification->moderation->pendingReview;
        self::assertNotNull($sampledReview);
        self::assertSame('sampled', $sampledReview->reason);
        self::assertSame([], $sampledReview->uncertainCategories);
    }

    public function testLensNormalizationStripsSingleLeadingAt(): void
    {
        $mock = new MockServerClient(now: static fn (): int => 1_700_000_000_000);
        $client = $mock->client();
        $bareUrl = $client->cdn->getAssetUrl(['assetId' => 'ast_1', 'lens' => 'thumb']);
        $atUrl = $client->cdn->getAssetUrl(['assetId' => 'ast_1', 'lens' => '@thumb']);
        self::assertSame($bareUrl, $atUrl);
        self::assertStringEndsWith('/rendered/@thumb', $atUrl);

        $bareSigned = $client->cdn->signAssetUrl(['assetId' => 'ast_1', 'lens' => 'thumb', 'expiresIn' => 60]);
        $atSigned = $client->cdn->signAssetUrl(['assetId' => 'ast_1', 'lens' => '@thumb', 'expiresIn' => 60]);
        self::assertSame($bareSigned->url, $atSigned->url);

        self::assertSame('sdk/invalid-argument', self::code(fn () => $client->cdn->getAssetUrl(['assetId' => 'ast_1', 'lens' => '@'])));
        self::assertSame('sdk/invalid-argument', self::code(fn () => $client->cdn->getAssetUrl(['assetId' => 'ast_1', 'lens' => ''])));
        self::assertSame('sdk/invalid-argument', self::code(fn () => $client->cdn->signAssetUrl(['assetId' => 'ast_1', 'lens' => '@'])));
    }

    public function testThreadKeysImportThreadStatusAndEventResourceKinds(): void
    {
        $mock = new MockServerClient();
        $client = $mock->client();
        $client->discussions->import([
            'posts' => [
                ['id' => 'p1', 'thread' => ['key' => 'alpha', 'status' => 'closed'], 'author' => ['id' => 'u1', 'name' => 'A'], 'body' => 'hello', 'createdAt' => 1_700_000_000_000],
                ['id' => 'p2', 'thread' => ['key' => 'beta'], 'author' => ['id' => 'u1', 'name' => 'A'], 'body' => 'world', 'createdAt' => 1_700_000_001_000],
                ['id' => 'p3', 'thread' => ['key' => 'gamma', 'status' => 'open'], 'author' => ['id' => 'u1', 'name' => 'A'], 'body' => 'third', 'createdAt' => 1_700_000_002_000],
            ],
        ]);
        $page = $client->threads->list(['keys' => ['alpha', 'gamma']]);
        $byKey = [];
        foreach ($page->items as $thread) {
            $byKey[$thread->key] = $thread->status;
            self::assertSame(['public', []], [$thread->visibility, $thread->members]);
        }
        self::assertSame(['gamma' => 'open', 'alpha' => 'closed'], $byKey);
        $last = $mock->requests()[array_key_last($mock->requests())];
        self::assertSame(['keys' => 'alpha,gamma'], $last->query);
        self::assertSame(['author', 'post', 'thread'], [EventResource::KIND_AUTHOR, EventResource::KIND_POST, EventResource::KIND_THREAD]);
    }

    public function testThreadConflictsNameTheThreadAndCheckPrivacyBeforeTheRevision(): void
    {
        $client = (new MockServerClient())->client();
        $chat = $client->threads->create(['key' => 'chat-1', 'visibility' => 'private', 'members' => ['ada', 'ben']]);
        $client->threads->create(['key' => 'chat-2', 'visibility' => 'private', 'members' => ['ada']]);
        $article = $client->threads->create(['key' => 'article-1']);

        $error = self::error(fn () => $client->threads->create(['key' => 'chat-1']));
        self::assertSame(['thread/already-exists', $chat->id], [$error->errorCode, $error->details['threadId']]);
        self::assertSame('thread/not-private', self::code(fn () => $client->threads->update(['threadId' => $article->id, 'members' => ['ada'], 'revision' => 9])));
        self::assertSame('thread/changed', self::code(fn () => $client->threads->update(['threadId' => $chat->id, 'members' => ['ada'], 'revision' => 9])));

        $cursor = $client->threads->list(['memberId' => 'ada', 'pageSize' => 1])->nextCursor;
        $next = $client->threads->list(['memberId' => 'ada', 'pageSize' => 1, 'cursor' => $cursor]);
        self::assertSame([$chat->id], array_map(fn ($thread) => $thread->id, $next->items));
        self::assertSame('cursor/invalid', self::code(fn () => $client->threads->list(['memberId' => 'ben', 'pageSize' => 1, 'cursor' => $cursor])));
    }
}
