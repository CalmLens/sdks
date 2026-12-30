<?php

declare(strict_types=1);

namespace CalmLens\Forum\Tests;

use CalmLens\Forum\ExternalId;
use CalmLens\Forum\Image;
use CalmLens\Forum\Moderator;
use CalmLens\Forum\Outcome;
use CalmLens\Forum\Parts;
use CalmLens\Testing\MockServerClient;
use PHPUnit\Framework\TestCase;

final class ModeratorTest extends TestCase
{
    private MockServerClient $mock;
    private Moderator $moderator;

    protected function setUp(): void
    {
        $this->mock = MockCalmLens::create();
        $this->moderator = new Moderator($this->mock->client(), 'xenforo');
    }

    private static function image(string $bytes, string $type = 'image/png', string $digest = 'cccccccccccccccccccc'): Image
    {
        return new Image($digest, 'photo.png', $type, static fn () => $bytes);
    }

    /**
     * @param list<Image> $images
     * @param list<string> $context
     */
    private function check(string $text, ?Parts $parts = null, ?int $postId = null, array $images = [], array $context = []): Parts
    {
        return $this->moderator->check($parts ?? new Parts(), $postId, 3, $text, $images, $context);
    }

    public function testSendsANewPostsTextWithItsAuthor(): void
    {
        $parts = $this->check('this is blocked');

        self::assertSame(Outcome::Hold, $parts->outcome());
        $sent = MockCalmLens::uploads($this->mock)[0];
        self::assertSame('xenforo-user-3', $sent['authorId']);
        self::assertArrayNotHasKey('externalId', $sent);
    }

    public function testHoldsAPostWhoseImageIsBlocked(): void
    {
        $file = fopen('php://temp', 'w+b');
        self::assertIsResource($file);
        fwrite($file, 'png bytes, blocked');
        rewind($file);
        $image = new Image('cccccccccccccccccccc', 'photo.png', 'image/png', static fn () => $file);
        $parts = $this->check('a fine caption', images: [$image]);
        self::assertFalse(is_resource($file));

        self::assertSame(Outcome::Hold, $parts->outcome());
        self::assertSame('blocked', $parts->get(Parts::uploadKey('cccccccccccccccccccc'))?->decision);
    }

    public function testLeavesOtherAttachmentsAlone(): void
    {
        $parts = $this->check('a fine caption', images: [self::image('%PDF blocked', 'application/pdf')]);

        self::assertSame(Outcome::Show, $parts->outcome());
        self::assertCount(1, MockCalmLens::uploads($this->mock));
    }

    public function testSendsTheEarlierPostsAsContext(): void
    {
        $earlier = $this->check('first post')->textAssetIds();
        $this->check('a reply', context: $earlier);

        self::assertSame([['assetId' => $earlier[0]]], MockCalmLens::uploads($this->mock)[1]['context']['items']);
    }

    public function testAnEditKeepsUnchangedPartsWithoutCheckingThemAgain(): void
    {
        $before = $this->check('the same text', postId: 7, images: [self::image('png bytes')]);
        $after = $this->check('the same text', $before, 7);

        self::assertCount(2, MockCalmLens::uploads($this->mock));
        self::assertSame([Parts::textKey('the same text')], array_keys($after->all()));
        self::assertSame($before->get(Parts::textKey('the same text')), $after->get(Parts::textKey('the same text')));
    }

    public function testAnEditOfAPostChecksItsNewTextUnderThePostsExternalId(): void
    {
        $parts = $this->check('now this is blocked', postId: 7);

        $assetId = $parts->heldAssetIds()[0];
        self::assertSame(
            ExternalId::for('xenforo', 7, Parts::textKey('now this is blocked')),
            $this->mock->client()->assets->retrieve(['assetId' => $assetId])->externalId,
        );
    }

    public function testACheckRepeatedForTheSamePostReadsTheAssetCalmLensHas(): void
    {
        $first = $this->check('this is blocked', postId: 7);
        $again = $this->check('this is blocked', postId: 7);

        self::assertEquals($first, $again);
    }

    public function testLinksANewPostsAssetsToThePostOnceItIsSaved(): void
    {
        $parts = $this->check('this is blocked', images: [self::image('png bytes')]);
        $this->moderator->link($parts, 12);
        $this->moderator->link($parts, 12);

        foreach ($parts->all() as $key => $part) {
            self::assertSame([12, $part->decision], $this->moderator->current($part->assetId));
            self::assertSame(ExternalId::for('xenforo', 12, $key), $this->mock->client()->assets->retrieve(['assetId' => $part->assetId])->externalId);
        }
    }

    public function testReadsAnUnlinkedAssetAsAPostStillInTheQueue(): void
    {
        $assetId = $this->check('this is blocked')->heldAssetIds()[0];
        $this->mock->decide($assetId, 'allowed');

        self::assertSame([null, 'allowed'], $this->moderator->current($assetId));
    }

    public function testIgnoresAssetsTheAddOnDidNotUpload(): void
    {
        $other = $this->mock->client()->text->classify(['text' => 'from elsewhere', 'externalId' => 'comment-1']);
        $phpbb = $this->mock->client()->text->classify(['text' => 'another forum', 'externalId' => 'phpbb-post-1-text-0123456789abcdef']);

        self::assertNull($this->moderator->current($other->id));
        self::assertNull($this->moderator->current($phpbb->id));
    }

    public function testRecordsAForumModeratorsApprovalInCalmLens(): void
    {
        $assetId = $this->check('this is blocked')->heldAssetIds()[0];
        $this->moderator->recordReview([$assetId], true, 'Approved in XenForo');

        self::assertSame('allowed', $this->mock->client()->assets->retrieve(['assetId' => $assetId])->classification->moderation->decision);
    }

    public function testAReviewCalmLensCannotRecordDoesNotStopTheOthers(): void
    {
        $pending = $this->check('this is pending')->textAssetIds()[0];
        $blocked = $this->check('this is blocked')->heldAssetIds()[0];
        $rejected = $this->check('also blocked')->heldAssetIds()[0];
        $this->moderator->recordReview([$pending, $blocked], true, 'Approved in XenForo');
        $this->moderator->recordReview([$rejected], false, 'Rejected in XenForo');

        self::assertNull($this->mock->client()->assets->retrieve(['assetId' => $pending])->classification->moderation->decision);
        self::assertSame('allowed', $this->mock->client()->assets->retrieve(['assetId' => $blocked])->classification->moderation->decision);
        self::assertSame('blocked', $this->mock->client()->assets->retrieve(['assetId' => $rejected])->classification->moderation->decision);
    }
}
