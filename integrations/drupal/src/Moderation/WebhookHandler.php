<?php

namespace Drupal\calmlens\Moderation;

use CalmLens\CalmLensException;
use CalmLens\ErrorCodes;
use CalmLens\ServerClient;
use CalmLens\Webhooks;

/** Handles a CalmLens webhook delivery: verifies it and applies its asset's current decision. */
final class WebhookHandler
{
    public function __construct(
        private readonly ServerClient $client,
        private readonly Moderator $moderator,
        #[\SensitiveParameter] private readonly string $secret,
    ) {}

    /**
     * @param array<array-key, mixed> $headers the request headers
     * @return array{int, array{ok: bool, result?: string, error?: string}} the status and body
     */
    public function handle(string $body, array $headers): array
    {
        if ($this->secret === '') {
            return [404, ['ok' => false, 'error' => 'webhooks are not configured']];
        }
        try {
            $event = Webhooks::parseEventHeaders($body, $headers, $this->secret);
        } catch (CalmLensException) {
            return [401, ['ok' => false, 'error' => 'invalid signature']];
        }
        try {
            $asset = $this->client->events->retrieveAsset($event);
        } catch (CalmLensException $error) {
            // The asset was deleted since: there's nothing left to apply.
            if ($error->errorCode === ErrorCodes::ASSET_NOT_FOUND) {
                return [200, ['ok' => true, 'result' => 'none']];
            }
            throw $error;
        }
        return [200, ['ok' => true, 'result' => $asset === null ? 'none' : $this->moderator->apply($asset)]];
    }
}
