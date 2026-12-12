<?php

namespace calmlens\moderation\controller;

use calmlens\moderation\forum;
use CalmLens\Exception\WebhookVerificationException;
use CalmLens\Forum\Webhook as calmlens_webhook;
use Symfony\Component\HttpFoundation\Response;

/** Receives CalmLens webhook deliveries (`/app.php/calmlens/webhook`) and applies the asset's decision to its post. */
class webhook
{
    public function __construct(
        private readonly forum $forum,
        private readonly \phpbb\symfony_request $request,
    ) {}

    public function handle(): Response
    {
        $secret = $this->forum->settings()->webhookSecret;
        if ($secret === '') {
            return new Response('', 503);
        }
        try {
            $asset_id = (new calmlens_webhook($secret))->assetId((string) $this->request->getContent(), $this->request->server->all());
        } catch (WebhookVerificationException) {
            return new Response('', 401);
        }
        if ($asset_id !== null) {
            $this->forum->workflow()->applyDecision($asset_id);
        }
        return new Response('', 204);
    }
}
