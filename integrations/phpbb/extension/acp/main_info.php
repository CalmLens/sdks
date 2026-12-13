<?php

namespace calmlens\moderation\acp;

class main_info
{
    public function module()
    {
        return [
            'filename' => '\calmlens\moderation\acp\main_module',
            'title' => 'ACP_CALMLENS_TITLE',
            'modes' => [
                'settings' => [
                    'title' => 'ACP_CALMLENS_SETTINGS',
                    'auth' => 'ext_calmlens/moderation && acl_a_board',
                    'cat' => ['ACP_CALMLENS_TITLE'],
                ],
            ],
        ];
    }
}
