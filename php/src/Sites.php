<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\CommentImportResult;
use CalmLens\Model\Site;

/**
 * Sites are the websites and apps the project serves to its visitors, each with the origins its
 * pages load from and its CalmLens Comments settings.
 *
 * @phpstan-import-type RequestOptions from Types
 * @phpstan-import-type CommentSettingsParams from Types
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
     * `https://example.com`, without a path), with optional `comments` settings; settings left out
     * take their defaults.
     *
     * @param array{name: string, origins: list<string>, comments?: CommentSettingsParams} $params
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
     * Changes a site's name, origins or comments settings; comments settings left out stay. Send
     * the `revision` you last read to refuse the update if the site changed since.
     *
     * @param array{
     *     siteId: string, name?: string, origins?: list<string>, comments?: CommentSettingsParams, revision?: int,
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
     * Deletes a site with its comment threads, comments and commenters. Their uploads stay.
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
     * Imports up to 1,000 `comments` from another comment system, parents before their replies.
     * Comments imported before are skipped, so a failed import can be sent again.
     *
     * @param array{siteId: string, comments: list<CommentImportLineParams>, classify?: bool} $params
     * @param RequestOptions $requestOptions
     * @return CommentImportResult
     */
    public function importComments(array $params, array $requestOptions = []): CommentImportResult
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'sites', 'siteId') . '/comment-imports';
        return $this->model(CommentImportResult::class, $this->session->request('POST', $path, body: (object) $api, options: $request));
    }
}
