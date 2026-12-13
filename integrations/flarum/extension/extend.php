<?php

declare(strict_types=1);

use CalmLens\Flarum\Api\WebhookHandler;
use CalmLens\Flarum\Forum;
use CalmLens\Flarum\Listener\CheckPost;
use CalmLens\Flarum\Listener\RecordReview;
use Flarum\Approval\Event\PostWasApproved;
use Flarum\Extend;
use Flarum\Post\Event\Deleted;
use Flarum\Post\Event\Hidden;
use Flarum\Post\Event\Saving;

return [
    (new Extend\Frontend('admin'))->js(__DIR__ . '/js/dist/admin.js'),
    new Extend\Locales(__DIR__ . '/locale'),
    (new Extend\Settings())
        ->default(Forum::SETTINGS['hold_undecided'], false)
        ->default(Forum::SETTINGS['check_staff'], false),
    (new Extend\Event())
        ->listen(Saving::class, CheckPost::class)
        ->listen(PostWasApproved::class, [RecordReview::class, 'approved'])
        ->listen(Hidden::class, [RecordReview::class, 'rejected'])
        ->listen(Deleted::class, [RecordReview::class, 'rejected']),
    (new Extend\Routes('api'))->post('/calmlens/webhook', 'calmlens.webhook', WebhookHandler::class),
    (new Extend\Csrf())->exemptRoute('calmlens.webhook'),
];
