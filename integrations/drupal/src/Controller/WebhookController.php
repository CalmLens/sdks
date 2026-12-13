<?php

namespace Drupal\calmlens\Controller;

use Drupal\calmlens\CalmLens;
use Drupal\calmlens\Moderation\WebhookHandler;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;

/**
 * Receives CalmLens webhook deliveries at /calmlens/webhook. Anyone can reach the route; the
 * handler acts only on deliveries signed with the connector's secret.
 */
class WebhookController
{
    public function __construct(private readonly CalmLens $calmLens) {}

    public function receive(Request $request): JsonResponse
    {
        $client = $this->calmLens->client();
        $moderator = $this->calmLens->moderator();
        if ($client === null || $moderator === null) {
            return new JsonResponse(['ok' => false, 'error' => 'CalmLens is not configured'], 404);
        }
        $handler = new WebhookHandler($client, $moderator, CalmLens::secret('webhook_secret'));
        [$status, $body] = $handler->handle((string) $request->getContent(), $request->headers->all());
        $response = new JsonResponse($body, $status);
        $response->setPrivate();
        return $response;
    }
}
