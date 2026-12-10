<?php

namespace CalmLens\WordPress;

/** The plugin's stored settings. The API key is an option that is never autoloaded or output. */
final class Settings
{
    public const SITE_ID = 'calmlens_comments_site_id';
    public const API_KEY = 'calmlens_comments_api_key';
    public const IMPORT_STATE = 'calmlens_comments_import';

    public static function siteId(): string
    {
        return (string) get_option(self::SITE_ID, '');
    }

    public static function apiKey(): string
    {
        return (string) get_option(self::API_KEY, '');
    }

    /** Whether a site ID is set, which is all the comment area needs. */
    public static function hasSite(): bool
    {
        return self::siteId() !== '';
    }

    public static function isValidSiteId(string $siteId): bool
    {
        return preg_match('/^site_[A-Za-z0-9]{1,64}$/', $siteId) === 1;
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

    public static function api(): Api
    {
        return new Api(self::apiUrl(), self::apiKey(), Api::wordPressTransport());
    }
}
