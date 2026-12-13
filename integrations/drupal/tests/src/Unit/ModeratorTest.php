<?php

namespace Drupal\Tests\calmlens\Unit;

use CalmLens\Model\Event;
use CalmLens\Testing\MockModerationInput;
use CalmLens\Testing\MockServerClient;
use Drupal\calmlens\Moderation\ExternalId;
use Drupal\calmlens\Moderation\Moderated;
use Drupal\calmlens\Moderation\Moderator;
use Drupal\calmlens\Moderation\Outcome;
use Drupal\calmlens\Moderation\WebhookHandler;
use PHPUnit\Framework\TestCase;

final class ModeratorTest extends TestCase
{
    private const SECRET = 'whsec_test';

    private MockServerClient $mock;
    /** @var array<string, Moderated> by UUID */
    private array $items = [];

    /** @param array<string, mixed> $settings */
    private function moderator(array $settings = []): Moderator
    {
        $this->mock ??= self::mock();
        return new Moderator($this->mock->client(),
            fn (string $type, string $uuid, string $langcode): ?Moderated => $this->items[$uuid] ?? null,
            $settings + ['age_restricted' => 'hold', 'on_error' => 'hold', 'media_wait_seconds' => 5]);
    }

    /** Text or files with "forbidden" are blocked, with "mature" age-restricted; "slow" stays pending. */
    private static function mock(): MockServerClient
    {
        return new MockServerClient(moderate: static function (MockModerationInput $input): string {
            $text = $input->content->text ?? (string) $input->content->bytes;
            return match (true) {
                str_contains($text, 'slow') => 'pending',
                str_contains($text, 'forbidden') => 'blocked',
                str_contains($text, 'mature') => 'age-restricted',
                default => 'allowed',
            };
        });
    }

    private function track(FakeItem $item): FakeItem
    {
        return $this->items[$item->uuid] = $item;
    }

    private function latestEvent(): Event
    {
        $last = null;
        foreach ($this->mock->client()->events->each(['since' => 0]) as $event) {
            $last = $event;
        }
        self::assertNotNull($last);
        return $last;
    }

    /** @return array{int, array<string, mixed>} */
    private function deliver(Moderator $moderator, string $secret = self::SECRET): array
    {
        $request = $this->mock->webhookRequest($this->latestEvent(), 'https://site.test/calmlens/webhook', $secret);
        return (new WebhookHandler($this->mock->client(), $moderator, self::SECRET))
            ->handle((string) $request->getBody(), $request->getHeaders());
    }

    private function assetOf(FakeItem $item): string
    {
        return $this->mock->client()->assets->retrieveByExternalId([
            'externalId' => (string) ExternalId::for($item, Moderator::fingerprint($item)),
        ])->id;
    }

    public function testAllowedContentIsPublished(): void
    {
        $item = new FakeItem('A kind comment');
        self::assertSame(Outcome::Show, $this->moderator()->beforeSave($item, null));
        self::assertTrue($item->isPublished());
    }

    public function testBlockedContentIsHeld(): void
    {
        $item = new FakeItem('A forbidden comment');
        self::assertSame(Outcome::Hold, $this->moderator()->beforeSave($item, null));
        self::assertSame('held', $item->heldAs);
    }

    public function testUnpublishedContentIsNotSent(): void
    {
        $item = new FakeItem('A forbidden draft', published: false);
        self::assertNull($this->moderator()->beforeSave($item, null));
        self::assertSame([], $this->mock->requests());
    }

    public function testUnchangedPublishedTextIsNotSentAgain(): void
    {
        $moderator = $this->moderator();
        $moderator->beforeSave(new FakeItem('Same text'), null);
        $before = count($this->mock->requests());
        self::assertNull($moderator->beforeSave(new FakeItem('Same text'), new FakeItem('Same text')));
        self::assertCount($before, $this->mock->requests());
        // Publishing a held version of the same text again reuses its decision.
        self::assertSame(Outcome::Show, $moderator->beforeSave(new FakeItem('Same text'), new FakeItem('Same text', published: false)));
        self::assertCount(1, array_filter($this->mock->requests(), static fn ($r) => $r->method === 'POST'));
    }

    public function testAgeRestrictedFollowsTheSetting(): void
    {
        self::assertSame(Outcome::Hold, $this->moderator()->beforeSave(new FakeItem('A mature story'), null));
        $this->mock = self::mock();
        self::assertSame(Outcome::Show, $this->moderator(['age_restricted' => 'show'])->beforeSave(new FakeItem('A mature story'), null));
    }

    public function testFailuresFollowOnError(): void
    {
        foreach (['hold' => Outcome::Hold, 'show' => Outcome::Show] as $onError => $expected) {
            $this->mock = self::mock();
            $this->mock->failRequests('transport-error');
            $item = new FakeItem('A kind comment');
            self::assertSame($expected, $this->moderator(['on_error' => $onError])->beforeSave($item, null));
            self::assertSame($expected === Outcome::Show, $item->isPublished());
        }
    }

    public function testMediaIsSentAsItsFile(): void
    {
        $item = new FakeItem('', file: ['uuid' => 'f-1', 'name' => 'a.txt', 'type' => 'text/plain', 'bytes' => 'forbidden bytes'], type: 'media');
        $this->mock = new MockServerClient(moderate: static fn (MockModerationInput $input): string => str_contains((string) $input->content->bytes . $input->content->text, 'forbidden') ? 'blocked' : 'allowed', completeProcessing: true);
        self::assertSame(Outcome::Hold, $this->moderator()->beforeSave($item, null));
        $asset = $this->mock->client()->assets->retrieve(['assetId' => $this->assetOf($item)]);
        self::assertSame('drupal/media/' . $item->uuid . '/en/file-f-1', $asset->externalId);
    }

    public function testUndecidedMediaIsHeldThenPublishedWhenAllowed(): void
    {
        $item = $this->track(new FakeItem('', file: ['uuid' => 'f-2', 'name' => 'a.txt', 'type' => 'text/plain', 'bytes' => 'slow upload'], type: 'media'));
        $moderator = $this->moderator();
        self::assertSame(Outcome::Pending, $moderator->beforeSave($item, null));
        self::assertFalse($item->isPublished());
        $this->mock->completeProcessing($this->assetOf($item), 'allowed');
        self::assertSame([200, ['ok' => true, 'result' => 'released']], $this->deliver($moderator));
        self::assertTrue($item->isPublished());
        self::assertSame(1, $item->saves);
    }

    public function testAReviewersBlockWithdrawsPublishedContent(): void
    {
        $item = $this->track(new FakeItem('A kind comment'));
        $moderator = $this->moderator();
        $moderator->beforeSave($item, null);
        $this->mock->decide($this->assetOf($item), 'blocked');
        self::assertSame([200, ['ok' => true, 'result' => 'held']], $this->deliver($moderator));
        self::assertSame('withdrawn', $item->heldAs);
        self::assertSame(1, $item->saves);
    }

    public function testAReviewersAllowPublishesHeldContent(): void
    {
        $item = $this->track(new FakeItem('A forbidden-looking joke'));
        $moderator = $this->moderator();
        $moderator->beforeSave($item, null);
        $this->mock->decide($this->assetOf($item), 'allowed');
        self::assertSame('released', $this->deliver($moderator)[1]['result']);
        self::assertTrue($item->isPublished());
    }

    public function testADecisionAboutOlderTextChangesNothing(): void
    {
        $item = $this->track(new FakeItem('A kind comment'));
        $moderator = $this->moderator();
        $moderator->beforeSave($item, null);
        $assetId = $this->assetOf($item);
        $item->text = 'An edited comment';
        $this->mock->decide($assetId, 'blocked');
        self::assertSame('none', $this->deliver($moderator)[1]['result']);
        self::assertTrue($item->isPublished());
    }

    public function testAnUnsignedDeliveryIsRefused(): void
    {
        $item = $this->track(new FakeItem('A kind comment'));
        $moderator = $this->moderator();
        $moderator->beforeSave($item, null);
        $this->mock->decide($this->assetOf($item), 'blocked');
        self::assertSame(401, $this->deliver($moderator, 'whsec_other')[0]);
        self::assertTrue($item->isPublished());
    }

    public function testExternalIdsRoundTrip(): void
    {
        $id = ExternalId::parse('drupal/node/u-1/pt-br/abc');
        self::assertNotNull($id);
        self::assertSame(['node', 'u-1', 'pt-br', 'abc'], [$id->entityTypeId, $id->uuid, $id->langcode, $id->fingerprint]);
        self::assertNull(ExternalId::parse('post-1'));
        self::assertNull(ExternalId::parse(null));
    }
}
