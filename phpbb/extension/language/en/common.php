<?php

if (!defined('IN_PHPBB')) {
    exit;
}

if (empty($lang) || !is_array($lang)) {
    $lang = [];
}

$lang = array_merge($lang, [
    'ACP_CALMLENS_SETTINGS_EXPLAIN' => 'Check new and edited posts and their image attachments with your CalmLens project’s moderation policy. Posts it blocks wait in the moderation queue.',
    'ACP_CALMLENS_CONNECTION' => 'Connection',
    'ACP_CALMLENS_CHECKS' => 'Checks',
    'CALMLENS_API_KEY' => 'API key',
    'CALMLENS_API_KEY_EXPLAIN' => 'A CalmLens API key that can create, read and update assets.',
    'CALMLENS_SECRET_SET' => 'Saved. Leave the field blank to keep it, or enter a new value to replace it.',
    'CALMLENS_PROJECT_ID' => 'Project ID',
    'CALMLENS_SITE_ID' => 'Site ID',
    'CALMLENS_SITE_ID_EXPLAIN' => 'Optional: the CalmLens site the board’s checks belong to.',
    'CALMLENS_WEBHOOK_SECRET' => 'Webhook signing secret',
    'CALMLENS_WEBHOOK_SECRET_EXPLAIN' => 'The signing secret of the CalmLens webhook that sends decisions to',
    'CALMLENS_CHECK_IMAGES' => 'Check images',
    'CALMLENS_CHECK_IMAGES_EXPLAIN' => 'Check image attachments as well as the text of posts.',
    'CALMLENS_HOLD_UNDECIDED' => 'Hold undecided posts',
    'CALMLENS_HOLD_UNDECIDED_EXPLAIN' => 'Keep posts CalmLens has not decided yet, or posted while CalmLens could not be reached, in the moderation queue until a decision or a moderator releases them.',
    'CALMLENS_CHECK_MODERATORS' => 'Check moderators’ posts',
    'CALMLENS_CHECK_MODERATORS_EXPLAIN' => 'Check posts by moderators and administrators too.',
]);
