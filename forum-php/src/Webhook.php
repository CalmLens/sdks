<?php

declare(strict_types=1);

namespace CalmLens\Forum;

use CalmLens\Webhooks;

/** Verifies CalmLens webhook deliveries and picks out the assets whose status changed. */
final class Webhook
{
    /** @param string $secret the webhook's signing secret from the CalmLens portal */
    public function __construct(#[\SensitiveParameter] private readonly string $secret) {}

    /**
     * The ID of the asset whose status changed, or null for other events and test sends. Throws
     * `CalmLens\Exception\WebhookVerificationException` when the delivery isn't signed with the secret.
     *
     * @param string $payload the raw request body
     * @param array<array-key, mixed> $headers the request headers, or `$_SERVER`
     */
    public function assetId(string $payload, array $headers): ?string
    {
        $event = Webhooks::parseEventHeaders($payload, $headers, $this->secret);
        if (Webhooks::isTest($event) || !in_array($event->type, Moderator::STATUS_EVENTS, true)) {
            return null;
        }
        $resource = $event->resource;
        return $resource !== null && $resource->kind === 'asset' ? $resource->id : null;
    }
}
