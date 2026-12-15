<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\DiscussionPost;

/**
 * A project's discussion posts, in any status, for moderators.
 *
 * @phpstan-import-type RequestOptions from Types
 * @phpstan-import-type PostStatus from Types
 */
final class Posts extends Resource
{
    protected const OPERATIONS = 'posts';

    /**
     * One page of the project's posts, newest first, optionally only those of a thread
     * (`threadId`), an author (`authorId`) or a `status`. Pass the page's `nextCursor` as
     * `cursor` and a `pageSize` (1 to 100, 50 by default).
     *
     * @param array{
     *     cursor?: string, pageSize?: int, threadId?: string, authorId?: string, status?: PostStatus,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Collection<DiscussionPost>
     */
    public function list(array $params = [], array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->session->project('posts');
        $page = $this->session->request('GET', $path, query: $api, options: $request);
        return $this->collection(Collection::class, DiscussionPost::class, $page, fn (array $next) => $this->list($next, $requestOptions), $params);
    }

    /**
     * Yields every post of the project, fetching pages as needed.
     *
     * @param array{
     *     cursor?: string, pageSize?: int, threadId?: string, authorId?: string, status?: PostStatus,
     * } $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, DiscussionPost>
     */
    public function each(array $params = [], array $requestOptions = []): \Generator
    {
        yield from $this->list($params, $requestOptions)->autoPagingIterator();
    }

    /**
     * @param array{postId: string} $params
     * @param RequestOptions $requestOptions
     * @return DiscussionPost
     */
    public function retrieve(array $params, array $requestOptions = []): DiscussionPost
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(DiscussionPost::class, $this->session->request('GET', $this->path($api, 'posts', 'postId'), options: $request));
    }

    /**
     * Features a post (`featured`), takes it down (`status` `removed`) or restores one a
     * moderator took down (`status` `published`).
     *
     * @param array{postId: string, featured?: bool, status?: 'removed'|'published', revision?: int} $params
     * @param RequestOptions $requestOptions
     * @return DiscussionPost
     */
    public function update(array $params, array $requestOptions = []): DiscussionPost
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'posts', 'postId');
        return $this->model(DiscussionPost::class, $this->session->request('PATCH', $path, body: (object) $api, options: $request));
    }
}
