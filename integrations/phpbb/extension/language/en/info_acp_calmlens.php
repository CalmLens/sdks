<?php

if (!defined('IN_PHPBB')) {
    exit;
}

if (empty($lang) || !is_array($lang)) {
    $lang = [];
}

$lang = array_merge($lang, [
    'ACP_CALMLENS_TITLE' => 'CalmLens',
    'ACP_CALMLENS_SETTINGS' => 'CalmLens moderation',
]);
