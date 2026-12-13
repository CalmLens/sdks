<?php

declare(strict_types=1);

namespace CalmLens\Forum\Tests;

use CalmLens\Forum\ExternalId;
use CalmLens\Forum\Outcome;
use CalmLens\Forum\Part;
use CalmLens\Forum\Parts;
use PHPUnit\Framework\TestCase;

final class PartsTest extends TestCase
{
    private static function parts(): Parts
    {
        return (new Parts())
            ->with(Parts::textKey('hello'), new Part('asset_text', 'allowed'))
            ->with(Parts::uploadKey('ABCDEF0123456789FFFF'), new Part('asset_image', 'blocked'))
            ->with(Parts::uploadKey('0000000000000000'), new Part('asset_waiting', null));
    }

    public function testRoundTripsThroughJson(): void
    {
        self::assertEquals(self::parts(), Parts::fromJson(self::parts()->toJson()));
    }

    public function testReadsMissingOrDamagedJsonAsAPostNeverChecked(): void
    {
        self::assertTrue(Parts::fromJson(null)->isEmpty());
        self::assertTrue(Parts::fromJson('{not json')->isEmpty());
        self::assertSame(['text:1' => 'asset_ok'], array_map(
            static fn (Part $part) => $part->assetId,
            Parts::fromJson('{"text:1":{"assetId":"asset_ok"},"text:2":{"decision":"allowed"}}')->all(),
        ));
    }

    public function testListsWhatHoldsThePost(): void
    {
        self::assertSame(['asset_image'], self::parts()->heldAssetIds());
        self::assertSame(['asset_image', 'asset_waiting'], self::parts()->heldAssetIds(holdPending: true));
        self::assertSame(Outcome::Hold, self::parts()->outcome());
    }

    public function testRecordsAModeratorsDecisionOnTheHeldParts(): void
    {
        $approved = self::parts()->deciding(['asset_image', 'asset_waiting'], 'allowed');

        self::assertSame(Outcome::Show, $approved->outcome());
        self::assertSame('allowed', $approved->get(Parts::textKey('hello'))?->decision);
    }

    public function testFindsTheTextForContextAndThePartOfAnAsset(): void
    {
        self::assertSame(['asset_text'], self::parts()->textAssetIds());
        self::assertSame('upload:abcdef0123456789', self::parts()->keyOf('asset_image'));
        self::assertNull(self::parts()->keyOf('asset_other'));
    }

    public function testExternalIdsLeadBackToTheirPost(): void
    {
        $id = ExternalId::for('phpbb', 42, Parts::textKey('hello'));

        self::assertMatchesRegularExpression('/^phpbb-post-42-text-[0-9a-f]{16}$/', $id);
        self::assertSame(42, ExternalId::postId('phpbb', $id));
        self::assertSame(42, ExternalId::postId('phpbb', ExternalId::for('phpbb', 42, Parts::uploadKey('ABCDEF0123456789FFFF'))));
        self::assertNull(ExternalId::postId('xenforo', $id));
        self::assertNull(ExternalId::postId('phpbb', 'phpbb-post-42-text-0123'));
    }
}
