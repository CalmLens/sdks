<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\DiscussionPost;

/**
 * A project's discussion posts, in any status, for moderators.
 *
 * @phpstan-import-type RequestOptions from Types
 * @phpstan-import-type PostStatus from Types
 * @phpstan-import-type Category from Types
 * @phpstan-import-type DecisionReason from Types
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
     * Features a post (`featured`), or stops featuring it.
     *
     * @param array{postId: string, featured?: bool, revision?: int} $params
     * @param RequestOptions $requestOptions
     * @return DiscussionPost
     */
    public function update(array $params, array $requestOptions = []): DiscussionPost
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'posts', 'postId');
        return $this->model(DiscussionPost::class, $this->session->request('PATCH', $path, body: (object) $api, options: $request));
    }

    /**
     * Takes a post down, limits it or brings it back, by recording a reviewer's decision on its
     * asset as `Assets::decide` does. The post's `status` follows the decision.
     *
     * @param array{
     *     postId: string, decision: 'allowed'|'limited'|'age-restricted'|'blocked', note: string,
     *     categories?: list<Category>, reason?: DecisionReason,
     * } $params
     * @param RequestOptions $requestOptions
     * @return DiscussionPost
     */
    public function decide(array $params, array $requestOptions = []): DiscussionPost
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'posts', 'postId') . '/decisions';
        return $this->model(DiscussionPost::class, $this->session->request('POST', $path, body: (object) $api, options: $request));
    }
}
