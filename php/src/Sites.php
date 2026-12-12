<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\Asset;
use CalmLens\Model\Author;
use CalmLens\Model\CommentImportResult;
use CalmLens\Model\PickerToken;
use CalmLens\Model\Site;
use CalmLens\Model\Uploader;

/**
 * Sites are the websites and apps the project serves to its visitors, each with the origins its
 * pages load from and its CalmLens Comments settings.
 *
 * @phpstan-import-type RequestOptions from Types
 * @phpstan-import-type CommentSettingsParams from Types
 * @phpstan-import-type SiteThemeParams from Types
 * @phpstan-import-type CommentImportLineParams from Types
 */
final class Sites extends Resource
{
    protected const OPERATIONS = 'sites';

    /**
     * One page of the project's sites, newest first. Pass the page's `nextCursor` as `cursor` and a
     * `pageSize` (1 to 100, 50 by default).
     *
     * @param array{cursor?: string, pageSize?: int} $params
     * @param RequestOptions $requestOptions
     * @return Collection<Site>
     */
    public function list(array $params = [], array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $page = $this->session->request('GET', $this->session->project('sites'), query: $api, options: $request);
        return $this->collection(Collection::class, Site::class, $page, fn (array $next) => $this->list($next, $requestOptions), $params);
    }

    /**
     * Yields every site of the project, fetching pages as needed.
     *
     * @param array{cursor?: string, pageSize?: int} $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, Site>
     */
    public function each(array $params = [], array $requestOptions = []): \Generator
    {
        yield from $this->list($params, $requestOptions)->autoPagingIterator();
    }

    /**
     * Adds a site from its `name` and the `origins` its pages load from (such as
     * `https://example.com`, without a path), with optional `comments` settings and `theme`; values left out
     * take their defaults. `defaultFolderId` is the folder uploads from the site go into when neither
     * the uploader nor the upload names one. `humanCheck` is how the site checks visitors are people
     * before they post a comment or start an upload through one of its uploaders: `off`, `invisible`
     * (the default; runs in the background and asks for a click only when needed) or `always`.
     * Server uploads with an API key are never checked. `nativeApps` lets the site's native and
     * React Native apps, which send no `Origin`, upload and comment (`false` by default).
     *
     * @param array{
     *     name: string, origins: list<string>, defaultFolderId?: ?string, comments?: CommentSettingsParams,
     *     theme?: SiteThemeParams, humanCheck?: 'off'|'invisible'|'always', nativeApps?: bool,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Site
     */
    public function create(array $params, array $requestOptions = []): Site
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(Site::class, $this->session->request('POST', $this->session->project('sites'), body: (object) $api, options: $request));
    }

    /**
     * @param array{siteId: string} $params
     * @param RequestOptions $requestOptions
     * @return Site
     */
    public function retrieve(array $params, array $requestOptions = []): Site
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(Site::class, $this->session->request('GET', $this->path($api, 'sites', 'siteId'), options: $request));
    }

    /**
     * Changes a site's name, origins, human check, native apps, comments settings or theme; comments settings and
     * theme values left out stay. Send the `revision` you last read to refuse the update if the site changed since.
     *
     * @param array{
     *     siteId: string, name?: string, origins?: list<string>, defaultFolderId?: ?string,
     *     comments?: CommentSettingsParams, theme?: SiteThemeParams, humanCheck?: 'off'|'invisible'|'always',
     *     nativeApps?: bool, revision?: int,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Site
     */
    public function update(array $params, array $requestOptions = []): Site
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'sites', 'siteId');
        return $this->model(Site::class, $this->session->request('PATCH', $path, body: (object) $api, options: $request));
    }

    /**
     * Deletes a site with its comment threads, comments and readers' profiles. Uploads and authors stay.
     *
     * @param array{siteId: string} $params
     * @param RequestOptions $requestOptions
     */
    public function delete(array $params, array $requestOptions = []): void
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $this->session->request('DELETE', $this->path($api, 'sites', 'siteId'), options: $request);
    }

    /**
     * One page of the assets that came from the site `siteId`: uploaded through its uploaders,
     * attached to its comments or named with the site on a server upload. Takes `assets->list`'s
     * `cursor`, `pageSize`, `sort`, `filter`, `trashed` and `uploaderId`.
     *
     * @param array{
     *     siteId: string, cursor?: string, pageSize?: int, sort?: string, filter?: ?string, trashed?: bool,
     *     uploaderId?: string,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Collection<Asset>
     */
    public function listAssets(array $params, array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $page = $this->session->request('GET', $this->listPath($api, 'assets'), query: $api, options: $request);
        return $this->collection(Collection::class, Asset::class, $page, fn (array $next) => $this->listAssets($next, $requestOptions), $params);
    }

    /**
     * One page of the authors seen on the site `siteId`, with `authors->list`'s `cursor`,
     * `pageSize`, `status`, `sort`, `externalId` and `email`. Each author's `site` gives their strikes there and when
     * they were first and last seen on it, which `sort` orders by.
     *
     * @param array{
     *     siteId: string, cursor?: string, pageSize?: int, status?: 'active'|'watched'|'suspended'|'banned',
     *     sort?: string, externalId?: string, email?: string,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Collection<Author>
     */
    public function listAuthors(array $params, array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $page = $this->session->request('GET', $this->listPath($api, 'authors'), query: $api, options: $request);
        return $this->collection(Collection::class, Author::class, $page, fn (array $next) => $this->listAuthors($next, $requestOptions), $params);
    }

    /**
     * One page of the site `siteId`'s uploaders, oldest first unless `sort` says otherwise, with
     * `uploaders->list`'s `cursor`, `pageSize` and `sort`.
     *
     * @param array{siteId: string, cursor?: string, pageSize?: int, sort?: string} $params
     * @param RequestOptions $requestOptions
     * @return Collection<Uploader>
     */
    public function listUploaders(array $params, array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $page = $this->session->request('GET', $this->listPath($api, 'uploaders'), query: $api, options: $request);
        return $this->collection(Collection::class, Uploader::class, $page, fn (array $next) => $this->listUploaders($next, $requestOptions), $params);
    }

    /**
     * A short-lived, read-only token for the media picker to list the site `siteId`'s assets and
     * folders in a browser without an API key. It acts for the API key that created it, which needs
     * `assets:read` (in the folder, when limited to one), and lasts `expiresInSeconds` (1 to 3,600,
     * 600 by default). `folderId` limits the picker to a folder and its subfolders, and `accept` to
     * file types, as MIME types or patterns such as `image/*,video/mp4`. Create one per editor session.
     *
     * @param array{siteId: string, expiresInSeconds?: int, folderId?: string, accept?: string} $params
     * @param RequestOptions $requestOptions
     * @return PickerToken
     */
    public function createPickerToken(array $params, array $requestOptions = []): PickerToken
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'sites', 'siteId') . '/picker-tokens';
        return $this->model(PickerToken::class, $this->session->request('POST', $path, body: (object) $api, options: $request));
    }

    /**
     * Imports up to 1,000 `comments` from another comment system, parents before their replies.
     * Comments imported before are skipped, so a failed import can be sent again, or corrected with
     * `update`, which applies their text and status again (an import never brings back a comment
     * that is down).
     *
     * @param array{siteId: string, comments: list<CommentImportLineParams>, classify?: bool, update?: bool} $params
     * @param RequestOptions $requestOptions
     * @return CommentImportResult
     */
    public function importComments(array $params, array $requestOptions = []): CommentImportResult
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'sites', 'siteId') . '/comment-imports';
        return $this->model(CommentImportResult::class, $this->session->request('POST', $path, body: (object) $api, options: $request));
    }

    /** The project path of one of the site `siteId`'s lists, taking `siteId` out of the query. */
    private function listPath(array &$api, string $list): string
    {
        return $this->session->project(ltrim($this->path($api, 'sites', 'siteId'), '/') . '/' . $list);
    }
}
