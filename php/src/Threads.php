<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Internal\Values;
use CalmLens\Model\DiscussionThread;

/**
 * A project's discussion threads: one per page that shows discussions, found by its `key`.
 *
 * @phpstan-import-type RequestOptions from Types
 * @phpstan-import-type DiscussionPremoderation from Types
 * @phpstan-import-type DiscussionThreadVisibility from Types
 */
final class Threads extends Resource
{
    protected const OPERATIONS = 'threads';

    /**
     * One page of the project's threads, newest first, optionally only those with a
     * `status` (`open` or `closed`), a page `key`, or up to 50 page `keys`. `visibility` keeps
     * only `public` or `private` threads, and `memberId` only the private threads with that author
     * as a member. Pass the page's `nextCursor` as `cursor` and a `pageSize` (1 to 100, 50 by default).
     *
     * @param array{
     *     cursor?: string, pageSize?: int, status?: 'open'|'closed', key?: string, keys?: list<string>, namespace?: string,
     *     visibility?: DiscussionThreadVisibility, memberId?: string,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Collection<DiscussionThread>
     */
    public function list(array $params = [], array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        if (array_key_exists('keys', $api)) {
            $keys = $api['keys'];
            if (!is_array($keys) || !array_is_list($keys)) {
                Values::invalid('keys must be a list of thread keys');
            }
            if (count($keys) > 50) {
                Values::invalid('keys must have at most 50 entries');
            }
            foreach ($keys as $key) {
                if (!is_string($key) || trim($key) === '' || str_contains($key, ',')) {
                    Values::invalid('Every thread key must be a non-empty string without commas');
                }
            }
            $api['keys'] = $keys === [] ? null : implode(',', $keys);
        }
        $path = $this->session->project('threads');
        $page = $this->session->request('GET', $path, query: $api, options: $request);
        return $this->collection(Collection::class, DiscussionThread::class, $page, fn (array $next) => $this->list($next, $requestOptions), $params);
    }

    /**
     * Yields every thread of the project, fetching pages as needed.
     *
     * @param array{
     *     cursor?: string, pageSize?: int, status?: 'open'|'closed', key?: string, keys?: list<string>, namespace?: string,
     *     visibility?: DiscussionThreadVisibility, memberId?: string,
     * } $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, DiscussionThread>
     */
    public function each(array $params = [], array $requestOptions = []): \Generator
    {
        yield from $this->list($params, $requestOptions)->autoPagingIterator();
    }

    /**
     * @param array{threadId: string} $params
     * @param RequestOptions $requestOptions
     * @return DiscussionThread
     */
    public function retrieve(array $params, array $requestOptions = []): DiscussionThread
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(DiscussionThread::class, $this->session->request('GET', $this->path($api, 'threads', 'threadId'), options: $request));
    }

    /**
     * Creates a thread before anyone posts in it, such as a `private` one for its `members`: 1 to
     * 100 author IDs, the ones you sign author tokens for. Its visibility can't change later. A
     * public thread doesn't need this: its first post creates it.
     *
     * @param array{
     *     key: string, namespace?: string, visibility?: DiscussionThreadVisibility, members?: list<string>,
     *     title?: ?string, url?: ?string, premoderation?: ?DiscussionPremoderation,
     * } $params
     * @param RequestOptions $requestOptions
     * @return DiscussionThread
     */
    public function create(array $params, array $requestOptions = []): DiscussionThread
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(DiscussionThread::class, $this->session->request('POST', $this->session->project('threads'), body: (object) $api, options: $request));
    }

    /**
     * Closes or reopens a thread, or changes its pre-moderation (null uses the project's), title or `url`.
     * `members` replaces a private thread's members; an empty list leaves nobody who can read it or post
     * in it but your server.
     *
     * @param array{
     *     threadId: string, status?: 'open'|'closed', premoderation?: ?DiscussionPremoderation, title?: ?string, url?: ?string,
     *     revision?: int, members?: list<string>,
     * } $params
     * @param RequestOptions $requestOptions
     * @return DiscussionThread
     */
    public function update(array $params, array $requestOptions = []): DiscussionThread
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'threads', 'threadId');
        return $this->model(DiscussionThread::class, $this->session->request('PATCH', $path, body: (object) $api, options: $request));
    }

    /**
     * Deletes a thread for good, with its posts, their likes and their uploads. Nobody can read it or
     * post in it once this returns; what it held is deleted in the background soon after.
     *
     * @param array{threadId: string} $params
     * @param RequestOptions $requestOptions
     */
    public function delete(array $params, array $requestOptions = []): void
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $this->session->request('DELETE', $this->path($api, 'threads', 'threadId'), options: $request);
    }
}
