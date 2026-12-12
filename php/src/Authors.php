<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Internal\Values;
use CalmLens\Model\Author;
use CalmLens\Model\AuthorExport;
use CalmLens\Model\AuthorSignalList;

/**
 * Authors are the project's record of each `authorId` its uploads name: when CalmLens first and
 * last saw them, their strikes (uploads whose current decision blocks or purges them) and a
 * status. Refuse new content from `suspended` and `banned` authors in your app; a `watched`
 * author's uploads are held for review. A reader of hosted Comments is an author too, with a
 * `profile`: their display name, picture and reply-email setting.
 *
 * @phpstan-import-type RequestOptions from Types
 */
final class Authors extends Resource
{
    protected const OPERATIONS = 'authors';

    /**
     * One page of the project's authors, most recently seen first unless `sort` (`lastSeenAt`,
     * `createdAt`, `strikes` and `id`, descending when prefixed with `-`) says otherwise. `status`
     * matches the stored status, so check each author's `status`. Pass the page's `nextCursor` as
     * `cursor` and a `pageSize` (1 to 100, 50 by default). `siteId` keeps the authors seen on that
     * site, its readers included. `externalId` keeps the author your uploads name with that
     * `authorId` and the readers your site's sign-in gave that user ID, on any site; `email` the
     * readers with that email address in their profile. With both, readers must match both.
     *
     * @param array{
     *     cursor?: string, pageSize?: int, status?: 'active'|'watched'|'suspended'|'banned', sort?: string,
     *     siteId?: string, externalId?: string, email?: string,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Collection<Author>
     */
    public function list(array $params = [], array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $page = $this->session->request('GET', $this->session->project('authors'), query: $api, options: $request);
        return $this->collection(Collection::class, Author::class, $page, fn (array $next) => $this->list($next, $requestOptions), $params);
    }

    /**
     * The author an `authorId` your uploads name; any text, sent as one encoded path segment.
     *
     * @param array{authorId: string} $params
     * @param RequestOptions $requestOptions
     * @return Author
     */
    public function retrieve(array $params, array $requestOptions = []): Author
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(Author::class, $this->session->request('GET', $this->authorPath($api), options: $request));
    }

    /**
     * Watches, suspends, bans or reinstates an author. Their later uploads follow the new status;
     * uploads already decided don't change. `statusUntil` ends the status at that time (required
     * for `suspended`, optional for `watched`); send the `revision` you last read to refuse the
     * update if the author changed since.
     *
     * @param array{
     *     authorId: string, status: 'active'|'watched'|'suspended'|'banned', statusUntil?: ?int,
     *     reason?: ?string, revision?: int,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Author
     */
    public function update(array $params, array $requestOptions = []): Author
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->authorPath($api);
        return $this->model(Author::class, $this->session->request('PATCH', $path, body: (object) $api, options: $request));
    }

    /**
     * Deletes the author's record and strikes. Their assets stay; a later upload naming the author
     * starts a new record. A reader of hosted Comments is erased: their profile, picture and likes
     * go, and their comments read as deleted.
     *
     * @param array{authorId: string} $params
     * @param RequestOptions $requestOptions
     */
    public function delete(array $params, array $requestOptions = []): void
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $this->session->request('DELETE', $this->authorPath($api), options: $request);
    }

    /**
     * Lists the bot and spam signals CalmLens recorded on the author, newest first: posting faster
     * than a person could, or the same content again and again, with what each did. Signals never
     * change an upload's decision.
     *
     * @param array{authorId: string} $params
     * @param RequestOptions $requestOptions
     * @return AuthorSignalList
     */
    public function listSignals(array $params, array $requestOptions = []): AuthorSignalList
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->authorPath($api) . '/signals';
        return $this->model(AuthorSignalList::class, $this->session->request('GET', $path, options: $request));
    }

    /**
     * Everything CalmLens holds about the author: their record and profile, and a reader's comments
     * and likes, such as for a data access request.
     *
     * @param array{authorId: string} $params
     * @param RequestOptions $requestOptions
     * @return AuthorExport
     */
    public function export(array $params, array $requestOptions = []): AuthorExport
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->authorPath($api) . '/export';
        return $this->model(AuthorExport::class, $this->session->request('GET', $path, options: $request));
    }

    /**
     * Removes a reader's profile picture, so readers see their initial. A picture from your
     * commenter token comes back only when the token brings a new `avatarUrl`.
     *
     * @param array{authorId: string} $params
     * @param RequestOptions $requestOptions
     * @return Author
     */
    public function deleteAvatar(array $params, array $requestOptions = []): Author
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->authorPath($api) . '/avatar';
        return $this->model(Author::class, $this->session->request('DELETE', $path, options: $request));
    }

    /**
     * Turns a reader's reply emails on or off, such as from your site's own notification settings.
     * Turn them on only with the reader's consent. Only readers of hosted Comments have a profile;
     * another author is `author/not-found`.
     *
     * @param array{authorId: string, replyEmails: bool} $params
     * @param RequestOptions $requestOptions
     * @return Author
     */
    public function updateProfile(array $params, array $requestOptions = []): Author
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->authorPath($api) . '/profile';
        return $this->model(Author::class, $this->session->request('PATCH', $path, body: (object) $api, options: $request));
    }

    /**
     * Signs a reader of hosted Comments out everywhere, such as when they sign out of your site or
     * their account is suspended: every comments session they hold ends at once, and they can sign
     * in again. An author who isn't a reader has no sessions, so nothing changes.
     *
     * @param array{authorId: string} $params
     * @param RequestOptions $requestOptions
     */
    public function endSessions(array $params, array $requestOptions = []): void
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $this->session->request('DELETE', $this->authorPath($api) . '/sessions', options: $request);
    }

    /** `/projects/:projectId/authors/:authorId`, taking `authorId` out of the params to send. */
    private function authorPath(array &$api): string
    {
        $path = $this->session->project('authors/' . Values::segment($api['authorId'] ?? null));
        unset($api['authorId']);
        return $path;
    }
}
