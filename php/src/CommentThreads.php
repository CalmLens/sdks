<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\CommentThread;

/**
 * A site's comment threads: one per page that shows comments, found by its `key`.
 *
 * @phpstan-import-type RequestOptions from Types
 * @phpstan-import-type CommentPremoderation from Types
 */
final class CommentThreads extends Resource
{
    protected const OPERATIONS = 'commentThreads';

    /**
     * One page of the site `siteId`'s threads, newest first, optionally only those with a
     * `status` (`open` or `closed`) or a page `key`. Pass the page's `nextCursor` as `cursor` and a
     * `pageSize` (1 to 100, 50 by default).
     *
     * @param array{siteId: string, cursor?: string, pageSize?: int, status?: 'open'|'closed', key?: string} $params
     * @param RequestOptions $requestOptions
     * @return Collection<CommentThread>
     */
    public function list(array $params, array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'sites', 'siteId') . '/comment-threads';
        $page = $this->session->request('GET', $path, query: $api, options: $request);
        return $this->collection(Collection::class, CommentThread::class, $page, fn (array $next) => $this->list($next, $requestOptions), $params);
    }

    /**
     * Yields every thread of the site `siteId`, fetching pages as needed.
     *
     * @param array{siteId: string, cursor?: string, pageSize?: int, status?: 'open'|'closed', key?: string} $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, CommentThread>
     */
    public function each(array $params, array $requestOptions = []): \Generator
    {
        yield from $this->list($params, $requestOptions)->autoPagingIterator();
    }

    /**
     * @param array{threadId: string} $params
     * @param RequestOptions $requestOptions
     * @return CommentThread
     */
    public function retrieve(array $params, array $requestOptions = []): CommentThread
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(CommentThread::class, $this->session->request('GET', $this->path($api, 'comment-threads', 'threadId'), options: $request));
    }

    /**
     * Closes or reopens a thread, or changes its pre-moderation (null uses the site's), title or `url`.
     *
     * @param array{
     *     threadId: string, status?: 'open'|'closed', premoderation?: ?CommentPremoderation, title?: ?string, url?: ?string,
     * } $params
     * @param RequestOptions $requestOptions
     * @return CommentThread
     */
    public function update(array $params, array $requestOptions = []): CommentThread
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'comment-threads', 'threadId');
        return $this->model(CommentThread::class, $this->session->request('PATCH', $path, body: (object) $api, options: $request));
    }
}
