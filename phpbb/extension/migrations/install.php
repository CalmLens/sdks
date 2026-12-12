<?php

namespace calmlens\moderation\migrations;

/** Adds the parts table, the settings and the ACP module. */
class install extends \phpbb\db\migration\migration
{
    public function effectively_installed()
    {
        return isset($this->config['calmlens_project_id']);
    }

    public static function depends_on()
    {
        return ['\phpbb\db\migration\data\v330\v330'];
    }

    public function update_schema()
    {
        return [
            'add_tables' => [
                $this->table_prefix . 'calmlens_posts' => [
                    'COLUMNS' => [
                        'post_id' => ['ULINT', 0],
                        'parts' => ['MTEXT_UNI', ''],
                        'held' => ['BOOL', 0],
                    ],
                    'PRIMARY_KEY' => 'post_id',
                ],
            ],
        ];
    }

    public function revert_schema()
    {
        return ['drop_tables' => [$this->table_prefix . 'calmlens_posts']];
    }

    public function update_data()
    {
        return [
            ['config.add', ['calmlens_project_id', '']],
            ['config.add', ['calmlens_site_id', '']],
            ['config.add', ['calmlens_check_images', 1]],
            ['config.add', ['calmlens_hold_undecided', 0]],
            ['config.add', ['calmlens_check_moderators', 0]],
            ['config_text.add', ['calmlens_api_key', '']],
            ['config_text.add', ['calmlens_webhook_secret', '']],
            ['module.add', ['acp', 'ACP_CAT_DOT_MODS', 'ACP_CALMLENS_TITLE']],
            ['module.add', ['acp', 'ACP_CALMLENS_TITLE', [
                'module_basename' => '\calmlens\moderation\acp\main_module',
                'modes' => ['settings'],
            ]]],
        ];
    }
}
