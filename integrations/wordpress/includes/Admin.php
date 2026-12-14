<?php

namespace CalmLens\WordPress;

/** The Settings → CalmLens Comments page: project ID, API key, connection test and comment import. */
final class Admin
{
    private const PAGE = 'calmlens-comments';
    private const GROUP = 'calmlens_comments';
    private const NONCE = 'calmlens_comments_admin';

    public static function register(): void
    {
        add_action('admin_menu', [self::class, 'menu']);
        add_action('admin_init', [self::class, 'settings']);
        add_action('admin_enqueue_scripts', [self::class, 'enqueue']);
        add_action('wp_ajax_calmlens_comments_test', [self::class, 'testConnection']);
        add_action('wp_ajax_calmlens_comments_import', [self::class, 'importBatch']);
        add_filter('plugin_action_links_' . plugin_basename(CALMLENS_COMMENTS_FILE), [self::class, 'actionLinks']);
    }

    public static function menu(): void
    {
        add_options_page(
            __('CalmLens Comments', 'calmlens-comments'),
            __('CalmLens Comments', 'calmlens-comments'),
            'manage_options',
            self::PAGE,
            [self::class, 'page'],
        );
    }

    public static function actionLinks(array $links): array
    {
        array_unshift($links, sprintf(
            '<a href="%s">%s</a>',
            esc_url(admin_url('options-general.php?page=' . self::PAGE)),
            esc_html__('Settings', 'calmlens-comments'),
        ));
        return $links;
    }

    public static function settings(): void
    {
        register_setting(self::GROUP, Settings::PROJECT_ID, [
            'type' => 'string',
            'default' => '',
            'show_in_rest' => false,
            'sanitize_callback' => [self::class, 'sanitizeProjectId'],
        ]);
        register_setting(self::GROUP, Settings::API_KEY, [
            'type' => 'string',
            'default' => '',
            'show_in_rest' => false,
            'sanitize_callback' => [self::class, 'sanitizeApiKey'],
        ]);
    }

    public static function sanitizeProjectId(mixed $value): string
    {
        $value = trim((string) $value);
        if ($value !== '' && !Settings::isValidProjectId($value)) {
            add_settings_error(Settings::PROJECT_ID, 'invalid', __('A project ID starts with proj_, such as proj_01JDXC4Q8V.', 'calmlens-comments'));
            return Settings::projectId();
        }
        return $value;
    }

    /** The key field is left empty on the page, so an empty value keeps the saved key. */
    public static function sanitizeApiKey(mixed $value): string
    {
        $value = trim((string) $value);
        if (!empty($_POST['calmlens_comments_remove_key'])) {
            return '';
        }
        return $value === '' ? Settings::apiKey() : $value;
    }

    public static function enqueue(string $hook): void
    {
        if ($hook !== 'settings_page_' . self::PAGE) {
            return;
        }
        wp_enqueue_script('calmlens-comments-admin', plugins_url('assets/admin.js', CALMLENS_COMMENTS_FILE), [], CALMLENS_COMMENTS_VERSION, true);
        wp_localize_script('calmlens-comments-admin', 'calmlensComments', [
            'ajaxUrl' => admin_url('admin-ajax.php'),
            'nonce' => wp_create_nonce(self::NONCE),
            'i18n' => [
                'testing' => __('Checking…', 'calmlens-comments'),
                /* translators: %s: the CalmLens project ID */
                'connected' => __('Connected to %s.', 'calmlens-comments'),
                /* translators: %s: the error */
                'failed' => __('Failed: %s', 'calmlens-comments'),
                /* translators: 1: comments sent, 2: comments to send */
                'progress' => __('Sent %1$d of %2$d comments…', 'calmlens-comments'),
                /* translators: 1: imported, 2: updated, 3: skipped, 4: failed */
                'done' => __('Done: imported %1$d, updated %2$d, skipped %3$d imported before, %4$d failed.', 'calmlens-comments'),
                /* translators: 1: comments, 2: comment IDs */
                'shortened' => __('Cut %1$d comments to the 5,000 characters a comment may have: %2$s', 'calmlens-comments'),
                /* translators: %d: the attempt */
                'retrying' => __('The batch didn\'t go through. Trying again (%d)…', 'calmlens-comments'),
                'stopped' => __('The import stopped. Press Import comments to carry on from where it stopped.', 'calmlens-comments'),
                'fix' => __('The import stopped. Fix that, then press Import comments to carry on from where it stopped.', 'calmlens-comments'),
            ],
        ]);
    }

    public static function page(): void
    {
        if (!current_user_can('manage_options')) {
            return;
        }
        $hasKey = Settings::apiKey() !== '';
        $state = Importer::summary(Plugin::importer()->state());
        ?>
        <div class="wrap">
            <h1><?php esc_html_e('CalmLens Comments', 'calmlens-comments'); ?></h1>
            <p><?php esc_html_e('Comments on your posts are shown and moderated by CalmLens. Create a project in the CalmLens portal, with this site\'s address among its origins, and an API key with the discussions:write and settings:read permissions.', 'calmlens-comments'); ?></p>
            <form method="post" action="options.php">
                <?php settings_fields(self::GROUP); ?>
                <table class="form-table" role="presentation">
                    <tr>
                        <th scope="row"><label for="calmlens-project-id"><?php esc_html_e('Project ID', 'calmlens-comments'); ?></label></th>
                        <td><input id="calmlens-project-id" class="regular-text code" name="<?php echo esc_attr(Settings::PROJECT_ID); ?>" value="<?php echo esc_attr(Settings::projectId()); ?>" placeholder="proj_…" autocomplete="off" /></td>
                    </tr>
                    <tr>
                        <th scope="row"><label for="calmlens-api-key"><?php esc_html_e('API key', 'calmlens-comments'); ?></label></th>
                        <td>
                            <input id="calmlens-api-key" type="password" class="regular-text code" name="<?php echo esc_attr(Settings::API_KEY); ?>" value="" autocomplete="new-password" placeholder="<?php echo $hasKey ? esc_attr__('Saved: leave empty to keep it', 'calmlens-comments') : 'clsk_…'; ?>" />
                            <p class="description"><?php esc_html_e('Signs your signed-in users in to the comments and imports comments. It stays on your server.', 'calmlens-comments'); ?></p>
                            <?php if ($hasKey) : ?>
                                <label><input type="checkbox" name="calmlens_comments_remove_key" value="1" /> <?php esc_html_e('Remove the saved key', 'calmlens-comments'); ?></label>
                            <?php endif; ?>
                        </td>
                    </tr>
                </table>
                <?php submit_button(); ?>
            </form>

            <h2><?php esc_html_e('Connection', 'calmlens-comments'); ?></h2>
            <p>
                <button type="button" class="button" id="calmlens-test" <?php disabled(!$hasKey || !Settings::hasProject()); ?>><?php esc_html_e('Test connection', 'calmlens-comments'); ?></button>
                <span id="calmlens-test-result" role="status"></span>
            </p>

            <h2><?php esc_html_e('Import comments', 'calmlens-comments'); ?></h2>
            <p><?php esc_html_e('Sends the comments on this site\'s public posts to CalmLens, parents first: approved comments are published, held ones arrive removed for a moderator to restore, trashed ones as deleted placeholders, and spam is left out. A batch that doesn\'t go through is sent again in smaller batches; if the import stops, press the button again to carry on. Comments imported before are skipped. You can also run wp calmlens-comments import.', 'calmlens-comments'); ?></p>
            <p><label><input type="checkbox" id="calmlens-import-classify" /> <?php esc_html_e('Moderate each imported comment (billed as an upload)', 'calmlens-comments'); ?></label></p>
            <p><label><input type="checkbox" id="calmlens-import-update" /> <?php esc_html_e('Apply edits, holds and trashing to comments imported before (a comment down in CalmLens stays down)', 'calmlens-comments'); ?></label></p>
            <p><label><input type="checkbox" id="calmlens-import-restart" /> <?php esc_html_e('Start from the first comment', 'calmlens-comments'); ?></label></p>
            <p>
                <button type="button" class="button button-primary" id="calmlens-import" <?php disabled(!$hasKey || !Settings::hasProject()); ?>><?php esc_html_e('Import comments', 'calmlens-comments'); ?></button>
                <span id="calmlens-import-result" role="status"><?php
                if ($state !== null) {
                    echo esc_html($state['status'] === 'done'
                        /* translators: 1: imported, 2: updated, 3: skipped, 4: failed */
                        ? sprintf(__('Last import: imported %1$d, updated %2$d, skipped %3$d imported before, %4$d failed.', 'calmlens-comments'), $state['imported'], $state['updated'], $state['skipped'], $state['failed'])
                        /* translators: 1: comments sent, 2: comments to send */
                        : sprintf(__('Stopped after %1$d of %2$d comments.', 'calmlens-comments'), $state['offset'], $state['total']));
                }
                ?></span>
            </p>
        </div>
        <?php
    }

    private static function authorize(): void
    {
        check_ajax_referer(self::NONCE);
        if (!current_user_can('manage_options')) {
            wp_send_json_error(['code' => 'forbidden', 'message' => __('You can\'t change these settings.', 'calmlens-comments')], 403);
        }
    }

    public static function testConnection(): void
    {
        self::authorize();
        try {
            $settings = Settings::api()->getPlatformSettings(Settings::projectId());
            wp_send_json_success(['name' => (string) ($settings['projectId'] ?? Settings::projectId())]);
        } catch (ApiException $error) {
            wp_send_json_error(['code' => $error->errorCode, 'message' => $error->getMessage()]);
        }
    }

    /** Runs one batch of the import; the page calls it until the import is done. */
    public static function importBatch(): void
    {
        self::authorize();
        $importer = Plugin::importer();
        if (!empty($_POST['restart'])) {
            $importer->restart();
        }
        try {
            wp_send_json_success(Importer::summary($importer->runBatch(!empty($_POST['classify']), !empty($_POST['update']))));
        } catch (ApiException $error) {
            wp_send_json_error(['code' => $error->errorCode, 'message' => $error->getMessage(), 'retryable' => $error->isRetryable()]);
        }
    }
}
