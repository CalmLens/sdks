<?php

declare(strict_types=1);

namespace CalmLens\Forum\Tests;

use CalmLens\Forum\ExternalId;
use CalmLens\Forum\Image;
use CalmLens\Forum\Parts;
use CalmLens\Forum\Settings;
use CalmLens\Forum\Workflow;
use CalmLens\Testing\MockServerClient;
use PHPUnit\Framework\TestCase;

final class WorkflowTest extends TestCase
{
    private MockServerClient $mock;
    private MemoryForum $forum;

    protected function setUp(): void
    {
        $this->mock = MockCalmLens::create();
        $this->forum = new MemoryForum();
    }

    private function workflow(bool $holdUndecided = false, bool $checkImages = true, string $apiKey = 'key'): Workflow
    {
        return new Workflow(new Settings($apiKey, 'project-1', checkImages: $checkImages, holdUndecided: $holdUndecided),
            $this->forum, $this->forum, 'phpbb', '1.0.0', fn () => $this->mock->client());
    }

    private function decision(string $assetId): ?string
    {
        return $this->mock->client()->assets->retrieve(['assetId' => $assetId])->classification->moderation->decision;
    }

    /** Saves a new post as the forum would, returning its first part's asset ID. */
    private function post(int $postId, string $text, ?Workflow $workflow = null): string
    {
        $workflow ??= $this->workflow();
        $check = $workflow->checkNew(5, $text);
        self::assertNotNull($check);
        $workflow->saved($postId, $check);
        return array_values($check->parts->all())[0]->assetId;
    }

    public function testDoesNothingUntilConfigured(): void
    {
        self::assertNull($this->workflow(apiKey: '')->checkNew(5, 'this is blocked'));
        self::assertSame([], $this->mock->requests());
    }

    public function testHoldsANewPostCalmLensBlocksAndLinksItOnceSaved(): void
    {
        $check = $this->workflow()->checkNew(5, 'this is blocked');
        self::assertTrue($check?->held);
        $this->workflow()->saved(10, $check);

        self::assertTrue($this->forum->isHeld(10));
        $assetId = $check->parts->heldAssetIds()[0];
        self::assertSame(ExternalId::for('phpbb', 10, Parts::textKey('this is blocked')),
            $this->mock->client()->assets->retrieve(['assetId' => $assetId])->externalId);
    }

    public function testPublishesAllowedAndUndecidedPostsUnlessUndecidedOnesAreHeld(): void
    {
        self::assertFalse($this->workflow()->checkNew(5, 'hello')?->held);
        self::assertFalse($this->workflow()->checkNew(5, 'this is pending')?->held);
        self::assertTrue($this->workflow(holdUndecided: true)->checkNew(5, 'this is pending')?->held);
    }

    public function testPublishesWhenCalmLensCannotBeReachedUnlessUndecidedPostsAreHeld(): void
    {
        $this->mock->failRequests();

        self::assertFalse($this->workflow()->checkNew(5, 'this is blocked')?->held);
        self::assertTrue($this->workflow(holdUndecided: true)->checkNew(5, 'this is blocked')?->held);
    }

    public function testChecksImagesOnlyWhenTheSettingIsOn(): void
    {
        $image = new Image('abababababababab', 'a.png', 'image/png', static fn () => 'png, blocked');

        self::assertTrue($this->workflow()->checkNew(5, 'caption', [$image])?->held);
        self::assertFalse($this->workflow(checkImages: false)->checkNew(5, 'caption', [$image])?->held);
    }

    public function testAnEditThatIsBlockedIsHeldAndOneThatIsFixedKeepsItsOtherParts(): void
    {
        $this->post(10, 'hello');
        $held = $this->workflow()->checkEdit(10, 5, 'now this is blocked');

        self::assertTrue($held?->held);
        self::assertTrue($this->forum->isHeld(10));
        self::assertFalse($this->workflow()->checkEdit(10, 5, 'hello')?->held);
        self::assertSame([Parts::textKey('hello')], array_keys($this->forum->parts(10)->all()));
    }

    public function testImagesSavedAfterThePostHoldAndReleaseIt(): void
    {
        $this->post(10, 'caption');
        $blocked = new Image('abababababababab', 'a.png', 'image/png', static fn () => 'png, blocked');
        $this->workflow()->checkSaved(10, 5, 'caption', [$blocked]);
        $this->workflow()->checkSaved(10, 5, 'caption');

        self::assertSame(['hold 10', 'release 10'], $this->forum->actions);
    }

    public function testRepliesAreReadWithTheEarlierPosts(): void
    {
        $first = $this->post(10, 'opening post');
        $workflow = $this->workflow();
        $workflow->checkNew(5, 'a reply', contextAssetIds: $workflow->contextOf([10, 10, 99]));

        $uploads = MockCalmLens::uploads($this->mock);
        self::assertSame([['assetId' => $first]], $uploads[count($uploads) - 1]['context']['items'] ?? null);
    }

    public function testAReviewersDecisionReleasesAHeldPostAndHoldsAPublishedOne(): void
    {
        $held = $this->post(10, 'this is blocked');
        $published = $this->post(11, 'hello');
        $this->mock->decide($held, 'allowed');
        $this->mock->decide($published, 'blocked');
        $this->workflow()->applyDecision($held);
        $this->workflow()->applyDecision($published);

        self::assertSame(['release 10', 'hold 11'], $this->forum->actions);
        self::assertFalse($this->forum->isHeld(10));
        self::assertTrue($this->forum->isHeld(11));
    }

    public function testADecisionOnAPostCalmLensDidNotHoldLeavesTheForumsOwnQueueAlone(): void
    {
        $assetId = $this->post(10, 'hello');
        $this->mock->decide($assetId, 'limited');
        $this->workflow()->applyDecision($assetId);

        self::assertSame([], $this->forum->actions);
    }

    public function testADecisionForAnAssetOfAnotherAppIsIgnored(): void
    {
        $other = $this->mock->client()->text->classify(['text' => 'this is blocked', 'externalId' => 'comment-1']);
        $this->workflow()->applyDecision($other->id);

        self::assertSame([], $this->forum->actions);
    }

    public function testAModeratorsApprovalIsRecordedAndLaterWebhooksDoNotHoldThePostAgain(): void
    {
        $assetId = $this->post(10, 'this is blocked');
        $this->workflow()->reviewed(10, true, 'Approved in phpBB');
        $this->workflow()->applyDecision($assetId);

        self::assertSame('allowed', $this->decision($assetId));
        self::assertFalse($this->forum->isHeld(10));
        self::assertSame([], $this->forum->actions);
    }

    public function testAModeratorsRejectionIsRecordedAsBlocked(): void
    {
        $assetId = $this->post(10, 'this is blocked');
        $this->mock->clearRequests();
        $this->workflow()->reviewed(10, false, 'Rejected in phpBB');

        self::assertSame('blocked', $this->decision($assetId));
        self::assertSame(['POST'], array_map(static fn ($request) => $request->method, array_values(array_filter(
            $this->mock->requests(), static fn ($request) => str_ends_with($request->path, '/decisions')))));
    }

    public function testDecisionsOnPostsCalmLensDidNotHoldAreNotRecorded(): void
    {
        $assetId = $this->post(10, 'hello');
        $this->workflow()->reviewed(10, false, 'Rejected in phpBB');

        self::assertSame('allowed', $this->decision($assetId));
    }
}
