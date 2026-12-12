<?php

namespace calmlens\moderation\acp;

use calmlens\moderation\forum;

/** The CalmLens settings page in the ACP. */
class main_module
{
    public $u_action;
    public $tpl_name;
    public $page_title;

    public function main($id, $mode)
    {
        global $phpbb_container;

        $config = $phpbb_container->get('config');
        $config_text = $phpbb_container->get('config_text');
        $request = $phpbb_container->get('request');
        $template = $phpbb_container->get('template');
        $language = $phpbb_container->get('language');
        $language->add_lang('common', 'calmlens/moderation');

        $this->tpl_name = 'calmlens_settings';
        $this->page_title = $language->lang('ACP_CALMLENS_SETTINGS');
        add_form_key('calmlens_moderation_settings');

        if ($request->is_set_post('submit')) {
            if (!check_form_key('calmlens_moderation_settings')) {
                trigger_error($language->lang('FORM_INVALID') . adm_back_link($this->u_action), E_USER_WARNING);
            }
            $config->set(forum::CONFIG['project_id'], trim($request->variable('calmlens_project_id', '')));
            $config->set(forum::CONFIG['site_id'], trim($request->variable('calmlens_site_id', '')));
            $config->set(forum::CONFIG['check_images'], $request->variable('calmlens_check_images', 0));
            $config->set(forum::CONFIG['hold_undecided'], $request->variable('calmlens_hold_undecided', 0));
            $config->set(forum::CONFIG['check_moderators'], $request->variable('calmlens_check_moderators', 0));
            // A blank secret field keeps the stored secret.
            foreach (forum::SECRETS as $field) {
                $value = trim($request->variable($field, '', true));
                if ($value !== '') {
                    $config_text->set($field, $value);
                }
            }
            trigger_error($language->lang('CONFIG_UPDATED') . adm_back_link($this->u_action));
        }

        $secrets = $config_text->get_array(array_values(forum::SECRETS));
        $template->assign_vars([
            'U_ACTION' => $this->u_action,
            'CALMLENS_PROJECT_ID' => $config[forum::CONFIG['project_id']],
            'CALMLENS_SITE_ID' => $config[forum::CONFIG['site_id']],
            'CALMLENS_CHECK_IMAGES' => (bool) $config[forum::CONFIG['check_images']],
            'CALMLENS_HOLD_UNDECIDED' => (bool) $config[forum::CONFIG['hold_undecided']],
            'CALMLENS_CHECK_MODERATORS' => (bool) $config[forum::CONFIG['check_moderators']],
            'S_CALMLENS_API_KEY_SET' => ($secrets[forum::SECRETS['api_key']] ?? '') !== '',
            'S_CALMLENS_WEBHOOK_SECRET_SET' => ($secrets[forum::SECRETS['webhook_secret']] ?? '') !== '',
            'U_CALMLENS_WEBHOOK' => generate_board_url() . '/app.php/calmlens/webhook',
        ]);
    }
}
