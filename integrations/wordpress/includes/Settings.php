<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

/** The plugin's stored settings. The API key is an option that is never autoloaded or output. */
final class Settings
{
    public const PROJECT_ID = 'calmlens_comments_project_id';
    public const API_KEY = 'calmlens_comments_api_key';
    public const IMPORT_STATE = 'calmlens_comments_import';
    /** Whether WooCommerce products show CalmLens Reviews. */
    public const REVIEWS = 'calmlens_comments_reviews';

    public static function projectId(): string
    {
        return (string) get_option(self::PROJECT_ID, '');
    }

    /** Whether the API key comes from the `CALMLENS_COMMENTS_API_KEY` constant, such as in wp-config.php. */
    public static function apiKeyFromConstant(): bool
    {
        return defined('CALMLENS_COMMENTS_API_KEY');
    }

    /** The API key: `CALMLENS_COMMENTS_API_KEY` when defined, such as in wp-config.php, else the stored option. */
    public static function apiKey(): string
    {
        return self::apiKeyFromConstant() ? (string) constant('CALMLENS_COMMENTS_API_KEY') : (string) get_option(self::API_KEY, '');
    }

    /** Whether a project ID is set, which is all the comment area needs. */
    public static function hasProject(): bool
    {
        return self::projectId() !== '';
    }

    public static function isValidProjectId(string $projectId): bool
    {
        return preg_match('/^proj_[A-Za-z0-9]{1,64}$/', $projectId) === 1;
    }

    /** The API's base URL: `CALMLENS_COMMENTS_API_URL` when defined, such as in wp-config.php. */
    public static function apiUrl(): string
    {
        return defined('CALMLENS_COMMENTS_API_URL') ? (string) constant('CALMLENS_COMMENTS_API_URL') : Api::DEFAULT_BASE_URL;
    }

    /** The comments element's script: `CALMLENS_COMMENTS_SCRIPT_URL` when defined, such as in wp-config.php. */
    public static function scriptUrl(): string
    {
        return defined('CALMLENS_COMMENTS_SCRIPT_URL') ? (string) constant('CALMLENS_COMMENTS_SCRIPT_URL') : CALMLENS_COMMENTS_DEFAULT_SCRIPT_URL;
    }

    /**
     * The comments element's stylesheet, which it needs on the page because it renders without a
     * shadow root: `CALMLENS_COMMENTS_STYLE_URL` when defined, such as in wp-config.php.
     */
    public static function styleUrl(): string
    {
        return defined('CALMLENS_COMMENTS_STYLE_URL') ? (string) constant('CALMLENS_COMMENTS_STYLE_URL') : CALMLENS_COMMENTS_DEFAULT_STYLE_URL;
    }

    /** The reviews element's script: `CALMLENS_COMMENTS_REVIEWS_SCRIPT_URL` when defined, such as in wp-config.php. */
    public static function reviewsScriptUrl(): string
    {
        return defined('CALMLENS_COMMENTS_REVIEWS_SCRIPT_URL') ? (string) constant('CALMLENS_COMMENTS_REVIEWS_SCRIPT_URL') : CALMLENS_COMMENTS_DEFAULT_REVIEWS_SCRIPT_URL;
    }

    /** The reviews element's stylesheet: `CALMLENS_COMMENTS_REVIEWS_STYLE_URL` when defined, such as in wp-config.php. */
    public static function reviewsStyleUrl(): string
    {
        return defined('CALMLENS_COMMENTS_REVIEWS_STYLE_URL') ? (string) constant('CALMLENS_COMMENTS_REVIEWS_STYLE_URL') : CALMLENS_COMMENTS_DEFAULT_REVIEWS_STYLE_URL;
    }

    public static function api(): Api
    {
        return new Api(self::apiUrl(), self::apiKey(), Api::wordPressTransport());
    }
}
