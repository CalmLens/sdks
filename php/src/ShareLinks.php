<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\ShareLink;

/**
 * Share links are pages that show a folder, or chosen assets, to anyone with the link. They show
 * only content that passed moderation. Send a link's `url` to people, and delete the link to stop
 * sharing.
 *
 * @phpstan-import-type RequestOptions from Types
 */
final class ShareLinks extends Resource
{
    protected const OPERATIONS = 'shareLinks';

    /**
     * One page of the project's share links, newest first, or only a folder's with `folderId`. Pass
     * the page's `nextCursor` as `cursor` and a `pageSize` (1 to 100, 50 by default).
     *
     * @param array{cursor?: string, pageSize?: int, folderId?: string} $params
     * @param RequestOptions $requestOptions
     * @return Collection<ShareLink>
     */
    public function list(array $params = [], array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $page = $this->session->request('GET', $this->session->project('share-links'), query: $api, options: $request);
        return $this->collection(Collection::class, ShareLink::class, $page, fn (array $next) => $this->list($next, $requestOptions), $params);
    }

    /**
     * Yields every share link of the project, or of a folder, fetching pages as needed.
     *
     * @param array{cursor?: string, pageSize?: int, folderId?: string} $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, ShareLink>
     */
    public function each(array $params = [], array $requestOptions = []): \Generator
    {
        yield from $this->list($params, $requestOptions)->autoPagingIterator();
    }

    /**
     * Shares a folder (`folderId`) or up to 100 assets (`assetIds`): pass one of the two. The link
     * opens for seven days unless `expiresAt` (milliseconds since the Unix epoch) says otherwise;
     * `null` keeps it open until it is deleted. `maxDownloads` (1 to 1,000,000) limits how many downloads
     * it allows. `notifyCreator` is ignored with an API key, which has nobody to email.
     * `excludeAiSafetyFlagged` leaves out files flagged for the `ai-safety` category, for pages an AI will read.
     *
     * @param array{
     *     folderId?: string,
     *     includeSubfolders?: bool,
     *     assetIds?: list<string>,
     *     title?: string,
     *     message?: string,
     *     allowDownload?: bool,
     *     maxDownloads?: int|null,
     *     notifyCreator?: bool,
     *     excludeAiSafetyFlagged?: bool,
     *     password?: string,
     *     expiresAt?: int|null,
     * } $params
     * @param RequestOptions $requestOptions
     * @return ShareLink
     */
    public function create(array $params, array $requestOptions = []): ShareLink
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(ShareLink::class, $this->session->request('POST', $this->session->project('share-links'), body: (object) $api, options: $request));
    }

    /**
     * @param array{shareLinkId: string} $params
     * @param RequestOptions $requestOptions
     * @return ShareLink
     */
    public function retrieve(array $params, array $requestOptions = []): ShareLink
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(ShareLink::class, $this->session->request('GET', $this->path($api, 'share-links', 'shareLinkId'), options: $request));
    }

    /**
     * Changes a link's text, downloads, password or expiry; fields left out stay, and `null` removes
     * the title, message, download limit, password or expiry. Its URL stays the same.
     *
     * @param array{
     *     shareLinkId: string,
     *     title?: string|null,
     *     message?: string|null,
     *     allowDownload?: bool,
     *     maxDownloads?: int|null,
     *     notifyCreator?: bool,
     *     excludeAiSafetyFlagged?: bool,
     *     password?: string|null,
     *     expiresAt?: int|null,
     * } $params
     * @param RequestOptions $requestOptions
     * @return ShareLink
     */
    public function update(array $params, array $requestOptions = []): ShareLink
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'share-links', 'shareLinkId');
        return $this->model(ShareLink::class, $this->session->request('PATCH', $path, body: (object) $api, options: $request));
    }

    /**
     * Stops sharing: the page and its files no longer open. The assets stay.
     *
     * @param array{shareLinkId: string} $params
     * @param RequestOptions $requestOptions
     */
    public function delete(array $params, array $requestOptions = []): void
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $this->session->request('DELETE', $this->path($api, 'share-links', 'shareLinkId'), options: $request);
    }
}
