<?php

declare(strict_types=1);

namespace CalmLens\Forum\Tests;

use CalmLens\Exception\WebhookVerificationException;
use CalmLens\Forum\Webhook;
use CalmLens\SdkErrorCodes;
use CalmLens\Webhooks;
use PHPUnit\Framework\TestCase;

final class WebhookTest extends TestCase
{
    private const SECRET = 'whsec_test';

    /** @param list<array{key: string, value: mixed}> $facts */
    private static function assetId(string $type, array $facts = [], string $secret = self::SECRET): ?string
    {
        $body = json_encode([
            'id' => 'evt_1', 'projectId' => 'project-1', 'type' => $type, 'createdAt' => 1,
            'resource' => ['kind' => 'asset', 'id' => 'asset_9', 'sequence' => 3], 'facts' => $facts,
        ], JSON_THROW_ON_ERROR);
        return (new Webhook(self::SECRET))->assetId($body, Webhooks::createHeaders($body, 'dlv_1', $secret));
    }

    public function testNamesTheAssetOfAStatusChange(): void
    {
        self::assertSame('asset_9', self::assetId('asset.blocked'));
        self::assertSame('asset_9', self::assetId('asset.allowed'));
    }

    public function testIgnoresOtherEventsAndTestSends(): void
    {
        self::assertNull(self::assetId('asset.uploaded'));
        self::assertNull(self::assetId('asset.blocked', [['key' => 'test', 'value' => true]]));
    }

    public function testRefusesADeliverySignedWithAnotherSecret(): void
    {
        try {
            self::assetId('asset.blocked', secret: 'whsec_other');
            self::fail('The delivery was accepted');
        } catch (WebhookVerificationException $error) {
            self::assertSame(SdkErrorCodes::INVALID_WEBHOOK_SIGNATURE, $error->errorCode);
        }
    }
}
