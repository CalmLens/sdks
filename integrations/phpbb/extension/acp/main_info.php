<?php

namespace calmlens\calmlens\acp;

class main_info
{
    public function module()
    {
        return [
            'filename' => '\calmlens\calmlens\acp\main_module',
            'title' => 'ACP_CALMLENS_TITLE',
            'modes' => [
                'settings' => [
                    'title' => 'ACP_CALMLENS_SETTINGS',
                    'auth' => 'ext_calmlens/calmlens && acl_a_board',
                    'cat' => ['ACP_CALMLENS_TITLE'],
                ],
            ],
        ];
    }
}
