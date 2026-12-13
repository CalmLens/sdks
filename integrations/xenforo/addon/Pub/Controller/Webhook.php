<?php

declare(strict_types=1);

namespace CalmLens\Moderation\Pub\Controller;

use CalmLens\Exception\WebhookVerificationException;
use CalmLens\Forum\Webhook as CalmLensWebhook;
use CalmLens\Moderation\Forum;
use XF\Mvc\ParameterBag;
use XF\Pub\Controller\AbstractController;

/**
 * Receives CalmLens webhook deliveries (`/calmlens-webhook/`) and applies the asset's decision to its
 * post in the background. Deliveries are signed, so the route needs no session, CSRF token or board
 * access.
 */
class Webhook extends AbstractController
{
    public function actionIndex(ParameterBag $params)
    {
        $this->assertPostOnly();
        $this->setResponseType('json');
        $secret = Forum::settings()->webhookSecret;
        if ($secret === '') {
            return $this->error('The CalmLens webhook secret is not set.', 503);
        }
        try {
            $assetId = (new CalmLensWebhook($secret))->assetId((string) file_get_contents('php://input'), $_SERVER);
        } catch (WebhookVerificationException) {
            return $this->error('The delivery is not signed with the webhook secret.', 401);
        }
        if ($assetId !== null) {
            \XF::app()->jobManager()->enqueueUnique("calmlens-decision-$assetId", 'CalmLens\Moderation:ApplyDecision',
                ['asset_id' => $assetId], false);
        }
        return $this->message('Received');
    }

    public function checkCsrfIfNeeded($action, ParameterBag $params)
    {
    }

    protected function assertViewingPermissions($action)
    {
    }

    protected function assertBoardActive($action)
    {
    }

    protected function assertTfaRequirement($action)
    {
    }

    protected function assertPolicyAcceptance($action)
    {
    }
}
