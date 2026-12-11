<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\Comment;

/**
 * A site's comments, in any status, for moderators.
 *
 * @phpstan-import-type RequestOptions from Types
 * @phpstan-import-type CommentStatus from Types
 */
final class Comments extends Resource
{
    protected const OPERATIONS = 'comments';

    /**
     * One page of the site `siteId`'s comments, newest first, optionally only those of a thread
     * (`threadId`), an author (`authorId`, a reader's `cmtr_` ID) or a `status`. Pass the page's `nextCursor` as
     * `cursor` and a `pageSize` (1 to 100, 50 by default).
     *
     * @param array{
     *     siteId: string, cursor?: string, pageSize?: int, threadId?: string, authorId?: string, status?: CommentStatus,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Collection<Comment>
     */
    public function list(array $params, array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'sites', 'siteId') . '/comments';
        $page = $this->session->request('GET', $path, query: $api, options: $request);
        return $this->collection(Collection::class, Comment::class, $page, fn (array $next) => $this->list($next, $requestOptions), $params);
    }

    /**
     * Yields every comment of the site `siteId`, fetching pages as needed.
     *
     * @param array{
     *     siteId: string, cursor?: string, pageSize?: int, threadId?: string, authorId?: string, status?: CommentStatus,
     * } $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, Comment>
     */
    public function each(array $params, array $requestOptions = []): \Generator
    {
        yield from $this->list($params, $requestOptions)->autoPagingIterator();
    }

    /**
     * @param array{commentId: string} $params
     * @param RequestOptions $requestOptions
     * @return Comment
     */
    public function retrieve(array $params, array $requestOptions = []): Comment
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(Comment::class, $this->session->request('GET', $this->path($api, 'comments', 'commentId'), options: $request));
    }

    /**
     * Features a comment (`featured`), takes it down (`status` `removed`) or restores one a
     * moderator took down (`status` `published`).
     *
     * @param array{commentId: string, featured?: bool, status?: 'removed'|'published'} $params
     * @param RequestOptions $requestOptions
     * @return Comment
     */
    public function update(array $params, array $requestOptions = []): Comment
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'comments', 'commentId');
        return $this->model(Comment::class, $this->session->request('PATCH', $path, body: (object) $api, options: $request));
    }
}
