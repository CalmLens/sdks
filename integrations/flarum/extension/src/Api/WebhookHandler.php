<?php

declare(strict_types=1);

namespace CalmLens\Flarum\Api;

use CalmLens\Exception\WebhookVerificationException;
use CalmLens\Flarum\Forum;
use CalmLens\Forum\Webhook;
use Laminas\Diactoros\Response\EmptyResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/** Receives CalmLens webhook deliveries (`/api/calmlens/webhook`) and applies the asset's decision to its post. */
class WebhookHandler implements RequestHandlerInterface
{
    public function __construct(private readonly Forum $forum) {}

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $secret = $this->forum->settings()->webhookSecret;
        if ($secret === '') {
            return new EmptyResponse(503);
        }
        try {
            $assetId = (new Webhook($secret))->assetId((string) $request->getBody(), $request->getHeaders());
        } catch (WebhookVerificationException) {
            return new EmptyResponse(401);
        }
        if ($assetId !== null) {
            $this->forum->workflow()->applyDecision($assetId);
        }
        return new EmptyResponse(204);
    }
}
