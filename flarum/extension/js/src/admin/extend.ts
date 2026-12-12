import app from 'flarum/admin/app';
import Extend from 'flarum/common/extenders';

const label = (key: string) => app.translator.trans(`calmlens-moderation.admin.settings.${key}`);

// The extension's settings page: connection first, then what to check.
export default [
  new Extend.Admin()
    .setting(() => ({ setting: 'calmlens.api_key', type: 'password', label: label('api_key_label'), help: label('api_key_help') }))
    .setting(() => ({ setting: 'calmlens.project_id', type: 'text', label: label('project_id_label') }))
    .setting(() => ({ setting: 'calmlens.site_id', type: 'text', label: label('site_id_label'), help: label('site_id_help') }))
    .setting(() => ({
      setting: 'calmlens.webhook_secret',
      type: 'password',
      label: label('webhook_secret_label'),
      help: label('webhook_secret_help'),
    }))
    .setting(() => ({ setting: 'calmlens.hold_undecided', type: 'boolean', label: label('hold_undecided_label'), help: label('hold_undecided_help') }))
    .setting(() => ({ setting: 'calmlens.check_staff', type: 'boolean', label: label('check_staff_label'), help: label('check_staff_help') })),
];
