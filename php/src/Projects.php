<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\CommentImportResult;
use CalmLens\Model\PickerToken;
use CalmLens\Model\ProjectPlatformSettings;

/**
 * Project platform settings, comment imports and picker tokens.
 *
 * @phpstan-import-type RequestOptions from Types
 * @phpstan-import-type CommentSettingsParams from Types
 * @phpstan-import-type SiteThemeParams from Types
 * @phpstan-import-type CommentImportLineParams from Types
 */
final class Projects extends Resource
{
    protected const OPERATIONS = 'projects';

    /**
     * @param array{} $params
     * @param RequestOptions $requestOptions
     * @return ProjectPlatformSettings
     */
    public function getPlatformSettings(array $params = [], array $requestOptions = []): ProjectPlatformSettings
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(ProjectPlatformSettings::class, $this->session->request('GET', $this->session->project('platform-settings'), options: $request));
    }

    /**
     * Changes the project's origins, human check, native apps, comments settings or theme; comments settings and
     * theme values left out stay. Send the `revision` you last read to refuse the update if the settings changed since.
     *
     * @param array{
     *     origins?: list<string>, defaultFolderId?: ?string,
     *     comments?: CommentSettingsParams, theme?: SiteThemeParams, humanCheck?: 'off'|'invisible'|'always',
     *     nativeApps?: bool, revision?: int,
     * } $params
     * @param RequestOptions $requestOptions
     * @return ProjectPlatformSettings
     */
    public function updatePlatformSettings(array $params, array $requestOptions = []): ProjectPlatformSettings
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->session->project('platform-settings');
        return $this->model(ProjectPlatformSettings::class, $this->session->request('PATCH', $path, body: (object) $api, options: $request));
    }

    /**
     * A short-lived, read-only token for the media picker to list the project's assets and
     * folders in a browser without an API key. It acts for the API key that created it, which needs
     * `assets:read` (in the folder, when limited to one), and lasts `expiresInSeconds` (1 to 3,600,
     * 600 by default). `folderId` limits the picker to a folder and its subfolders, and `accept` to
     * file types, as MIME types or patterns such as `image/*,video/mp4`. Create one per editor session.
     *
     * @param array{expiresInSeconds?: int, folderId?: string, accept?: string} $params
     * @param RequestOptions $requestOptions
     * @return PickerToken
     */
    public function createPickerToken(array $params = [], array $requestOptions = []): PickerToken
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->session->project('picker-tokens');
        return $this->model(PickerToken::class, $this->session->request('POST', $path, body: (object) $api, options: $request));
    }

    /**
     * Imports up to 1,000 `comments` from another comment system, parents before their replies.
     * Comments imported before are skipped, so a failed import can be sent again, or corrected with
     * `update`, which applies their text and status again (an import never brings back a comment
     * that is down).
     *
     * @param array{comments: list<CommentImportLineParams>, classify?: bool, update?: bool} $params
     * @param RequestOptions $requestOptions
     * @return CommentImportResult
     */
    public function importComments(array $params, array $requestOptions = []): CommentImportResult
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->session->project('comment-imports');
        return $this->model(CommentImportResult::class, $this->session->request('POST', $path, body: (object) $api, options: $request));
    }

}
