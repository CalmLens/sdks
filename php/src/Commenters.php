<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\Commenter;
use CalmLens\Model\CommenterExport;

/**
 * The people who comment on a site. A commenter's ID is also their `authorId` in Authors, which
 * holds their strikes and status.
 *
 * @phpstan-import-type RequestOptions from Types
 */
final class Commenters extends Resource
{
    protected const OPERATIONS = 'commenters';

    /**
     * One page of the site `siteId`'s commenters, newest first. Pass the page's `nextCursor` as
     * `cursor` and a `pageSize` (1 to 100, 50 by default).
     *
     * @param array{siteId: string, cursor?: string, pageSize?: int} $params
     * @param RequestOptions $requestOptions
     * @return Collection<Commenter>
     */
    public function list(array $params, array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'sites', 'siteId') . '/commenters';
        $page = $this->session->request('GET', $path, query: $api, options: $request);
        return $this->collection(Collection::class, Commenter::class, $page, fn (array $next) => $this->list($next, $requestOptions), $params);
    }

    /**
     * Yields every commenter of the site `siteId`, fetching pages as needed.
     *
     * @param array{siteId: string, cursor?: string, pageSize?: int} $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, Commenter>
     */
    public function each(array $params, array $requestOptions = []): \Generator
    {
        yield from $this->list($params, $requestOptions)->autoPagingIterator();
    }

    /**
     * @param array{commenterId: string} $params
     * @param RequestOptions $requestOptions
     * @return Commenter
     */
    public function retrieve(array $params, array $requestOptions = []): Commenter
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(Commenter::class, $this->session->request('GET', $this->path($api, 'commenters', 'commenterId'), options: $request));
    }

    /**
     * Everything CalmLens Comments holds about a commenter: their details, comments and likes,
     * such as for a data access request.
     *
     * @param array{commenterId: string} $params
     * @param RequestOptions $requestOptions
     * @return CommenterExport
     */
    public function export(array $params, array $requestOptions = []): CommenterExport
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'commenters', 'commenterId') . '/export';
        return $this->model(CommenterExport::class, $this->session->request('GET', $path, options: $request));
    }

    /**
     * Erases a commenter: their details, likes and author record are deleted, and their comments
     * read as deleted, so replies to them keep their place.
     *
     * @param array{commenterId: string} $params
     * @param RequestOptions $requestOptions
     */
    public function delete(array $params, array $requestOptions = []): void
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $this->session->request('DELETE', $this->path($api, 'commenters', 'commenterId'), options: $request);
    }

    /**
     * Removes a commenter's profile picture, so readers see their initial. A picture from your
     * commenter token comes back only when the token brings a new `avatarUrl`.
     *
     * @param array{commenterId: string} $params
     * @param RequestOptions $requestOptions
     * @return Commenter
     */
    public function deleteAvatar(array $params, array $requestOptions = []): Commenter
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'commenters', 'commenterId') . '/avatar';
        return $this->model(Commenter::class, $this->session->request('DELETE', $path, options: $request));
    }
}
