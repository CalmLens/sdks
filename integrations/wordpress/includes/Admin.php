<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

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
        if (!Settings::apiKeyFromConstant()) {
            register_setting(self::GROUP, Settings::API_KEY, [
                'type' => 'string',
                'default' => '',
                'show_in_rest' => false,
                'sanitize_callback' => [self::class, 'sanitizeApiKey'],
            ]);
        }
        // Registered only with WooCommerce, whose field the page then shows: saving without the field would turn it off.
        if (Reviews::hasWooCommerce()) {
            register_setting(self::GROUP, Settings::REVIEWS, [
                'type' => 'boolean',
                'default' => false,
                'show_in_rest' => false,
                'sanitize_callback' => static fn (mixed $value): string => empty($value) ? '' : '1',
            ]);
        }
    }

    public static function sanitizeProjectId(mixed $value): string
    {
        $value = sanitize_text_field((string) $value);
        if ($value !== '' && !Settings::isValidProjectId($value)) {
            add_settings_error(Settings::PROJECT_ID, 'invalid', __('A project ID starts with proj_, such as proj_01JDXC4Q8V.', 'calmlens-comments'));
            return Settings::projectId();
        }
        return $value;
    }

    /** The key field is left empty on the page, so an empty value keeps the saved key. */
    public static function sanitizeApiKey(mixed $value): string
    {
        if (Settings::apiKeyFromConstant()) {
            return (string) get_option(Settings::API_KEY, '');
        }
        $value = sanitize_text_field((string) $value);
        // phpcs:ignore WordPress.Security.NonceVerification.Missing -- options.php checked settings_fields()'s nonce before saving.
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
        $keyFromConstant = Settings::apiKeyFromConstant();
        $hasKey = Settings::apiKey() !== '';
        $state = Importer::summary(Plugin::importer()->state());
        ?>
        <div class="wrap">
            <h1><?php esc_html_e('CalmLens Comments', 'calmlens-comments'); ?></h1>
            <p><?php esc_html_e('Comments on your posts are shown and moderated by CalmLens. Create a project in the CalmLens portal, with this site\'s address among its origins, and an API key with the discussions:write and settings:read permissions. For WordPress privacy tools, add authors:read for exports and both authors:read and authors:write for erasure.', 'calmlens-comments'); ?></p>
            <p><?php
                echo wp_kses(sprintf(
                    /* translators: %s: the address of the CalmLens documentation about the link */
                    __('Once you save a project ID, CalmLens shows a "Comments by CalmLens" link to calmlens.com under each thread. You can <a href="%s">turn it off in your CalmLens project\'s settings</a>, which is free but needs a payment method on your CalmLens account.', 'calmlens-comments'),
                    esc_url('https://calmlens.com/docs/guides/discussions#comments-by-calmlens-link'),
                ), ['a' => ['href' => []]]);
            ?></p>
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
                            <input id="calmlens-api-key" type="password" class="regular-text code" name="<?php echo esc_attr(Settings::API_KEY); ?>" value="" autocomplete="new-password" placeholder="<?php echo $keyFromConstant ? esc_attr__('Defined in wp-config.php (CALMLENS_COMMENTS_API_KEY)', 'calmlens-comments') : ($hasKey ? esc_attr__('Saved: leave empty to keep it', 'calmlens-comments') : 'clsk_…'); ?>" <?php disabled($keyFromConstant); ?> />
                            <p class="description"><?php esc_html_e('Signs your signed-in users in to the comments and imports comments. It stays on your server.', 'calmlens-comments'); ?></p>
                            <?php if ($keyFromConstant) : ?>
                                <p class="description"><?php esc_html_e('Set via CALMLENS_COMMENTS_API_KEY in wp-config.php. Change or remove that constant to edit it here.', 'calmlens-comments'); ?></p>
                            <?php elseif ($hasKey) : ?>
                                <label><input type="checkbox" name="calmlens_comments_remove_key" value="1" /> <?php esc_html_e('Remove the saved key', 'calmlens-comments'); ?></label>
                            <?php endif; ?>
                        </td>
                    </tr>
                    <?php if (Reviews::hasWooCommerce()) : ?>
                        <tr>
                            <th scope="row"><?php esc_html_e('Product reviews', 'calmlens-comments'); ?></th>
                            <td>
                                <label><input type="checkbox" id="calmlens-reviews" name="<?php echo esc_attr(Settings::REVIEWS); ?>" value="1" <?php checked((bool) get_option(Settings::REVIEWS, false)); ?> /> <?php esc_html_e('Show CalmLens Reviews on WooCommerce products', 'calmlens-comments'); ?></label>
                                <p class="description"><?php esc_html_e('Products show moderated reviews from CalmLens in place of WooCommerce\'s, and their star ratings follow. Save, then import to bring your existing reviews across. Turning this off puts WooCommerce\'s reviews and ratings back.', 'calmlens-comments'); ?></p>
                                <?php if (!Reviews::isSupported()) : ?>
                                    <p class="description"><strong><?php esc_html_e('Products keep WooCommerce\'s reviews with this shop\'s settings. Under WooCommerce → Settings → Products, turn on reviews and star ratings, and turn off "Reviews can only be left by verified owners": CalmLens labels verified buyers but takes reviews from anyone.', 'calmlens-comments'); ?></strong></p>
                                <?php endif; ?>
                                <?php if (Reviews::isEnabled()) : ?>
                                    <p class="description"><?php
                                        echo ReviewRequests::isEnabled()
                                            ? esc_html__('Customers are emailed after an order is completed to ask for a review.', 'calmlens-comments')
                                            : esc_html__('You can email customers after an order is completed to ask for a review. This is off.', 'calmlens-comments');
                                    ?> <a href="<?php echo esc_url(admin_url('admin.php?page=wc-settings&tab=email&section=' . strtolower(ReviewRequests::EMAIL_KEY))); ?>"><?php esc_html_e('Review request email settings', 'calmlens-comments'); ?></a></p>
                                <?php endif; ?>
                            </td>
                        </tr>
                    <?php endif; ?>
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
            $result = self::checkConnection(Settings::api(), Settings::projectId(), home_url());
            if ($result['ok']) {
                wp_send_json_success(['name' => $result['name']]);
            } else {
                wp_send_json_error(['code' => $result['code'], 'message' => $result['message']]);
            }
        } catch (ApiException $error) {
            wp_send_json_error(['code' => $error->errorCode, 'message' => $error->getMessage()]);
        }
    }

    /**
     * Checks the project connection and verifies the WordPress site's origin is allowed by the
     * project's settings so comments and uploads work.
     *
     * @return array{ok: true, name: string}|array{ok: false, code: string, message: string}
     */
    public static function checkConnection(Api $api, string $projectId, string $homeUrl): array
    {
        $resource = $api->getProjectSettings($projectId);
        $name = (string) ($resource['projectId'] ?? $projectId);
        $origin = self::siteOrigin($homeUrl);
        $settings = is_array($resource['settings'] ?? null) ? $resource['settings'] : [];
        $origins = is_array($settings['origins'] ?? null) ? array_values($settings['origins']) : [];
        if ($origin !== null && !self::originAllowed($origins, $origin)) {
            return [
                'ok' => false,
                'code' => 'project/origin-not-allowed',
                'message' => sprintf(
                    /* translators: 1: CalmLens project ID, 2: WordPress site origin */
                    __('Connected to %1$s, but this site\'s origin (%2$s) is not allowed. Add %2$s in the CalmLens portal under Platforms -> Web origins so comments and uploads work.', 'calmlens-comments'),
                    $name,
                    $origin,
                ),
            ];
        }
        return ['ok' => true, 'name' => $name];
    }

    /** Extracts `scheme://host[:port]` in lowercase from a URL such as `home_url()`, or null when malformed. */
    public static function siteOrigin(string $url): ?string
    {
        $parts = wp_parse_url($url);
        if (!is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) {
            return null;
        }
        $origin = strtolower((string) $parts['scheme']) . '://' . strtolower((string) $parts['host']);
        return isset($parts['port']) ? $origin . ':' . (int) $parts['port'] : $origin;
    }

    /** @param list<mixed> $origins */
    private static function originAllowed(array $origins, string $origin): bool
    {
        $lower = strtolower($origin);
        foreach ($origins as $allowed) {
            if (!is_string($allowed)) {
                continue;
            }
            $allowed = strtolower(trim($allowed));
            if ($allowed === $lower) {
                return true;
            }
            if (str_ends_with($allowed, ':*')) {
                $base = substr($allowed, 0, -2);
                if ($lower === $base || (str_starts_with($lower, $base . ':') && preg_match('/^\d{1,5}$/D', substr($lower, strlen($base) + 1)) === 1)) {
                    return true;
                }
            }
        }
        return false;
    }

    /** Runs one batch of the import; the page calls it until the import is done. */
    public static function importBatch(): void
    {
        self::authorize();
        // phpcs:disable WordPress.Security.NonceVerification.Missing -- authorize() checked the nonce.
        $restart = !empty($_POST['restart']);
        $classify = !empty($_POST['classify']);
        $update = !empty($_POST['update']);
        // phpcs:enable WordPress.Security.NonceVerification.Missing
        $importer = Plugin::importer();
        if ($restart) {
            $importer->restart();
        }
        try {
            wp_send_json_success(Importer::summary($importer->runBatch($classify, $update)));
        } catch (ApiException $error) {
            wp_send_json_error(['code' => $error->errorCode, 'message' => $error->getMessage(), 'retryable' => $error->isRetryable()]);
        }
    }
}
