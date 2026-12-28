<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\SharedPage;

/**
 * Shared pages show folders and chosen assets to people without an account, collect files from them,
 * or both. They show only content that passed moderation. Send a page's `url` to people, and delete
 * the page to take it down.
 *
 * @phpstan-import-type RequestOptions from Types
 * @phpstan-type SharedPageSectionParams array{title?: string|null, folderId?: string|null, includeSubfolders?: bool, assetIds?: list<string>|null}
 */
final class SharedPages extends Resource
{
    protected const OPERATIONS = 'sharedPages';

    /**
     * One page of the project's shared pages, newest first, or only those with a section for
     * `folderId`. Pass
     * the page's `nextCursor` as `cursor` and a `pageSize` (1 to 100, 50 by default).
     *
     * @param array{cursor?: string, pageSize?: int, folderId?: string} $params
     * @param RequestOptions $requestOptions
     * @return Collection<SharedPage>
     */
    public function list(array $params = [], array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $page = $this->session->request('GET', $this->session->project('shared-pages'), query: $api, options: $request);
        return $this->collection(Collection::class, SharedPage::class, $page, fn (array $next) => $this->list($next, $requestOptions), $params);
    }

    /**
     * Yields every shared page of the project, or those showing a folder, fetching pages as needed.
     *
     * @param array{cursor?: string, pageSize?: int, folderId?: string} $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, SharedPage>
     */
    public function each(array $params = [], array $requestOptions = []): \Generator
    {
        yield from $this->list($params, $requestOptions)->autoPagingIterator();
    }

    /**
     * Creates a page that shows `sections`, collects files (`collect`) or both. Each section shows a
     * folder (`folderId`) or up to 100 assets (`assetIds`); a `collect` of `[]` puts the files people
     * send in the project's root. The page opens for seven days unless `expiresAt` (milliseconds since
     * the Unix epoch) says otherwise; `null` keeps it open until it is deleted. `slug` gives it a
     * readable address, such as `press-kit`. `allowedEmails` limits it to those addresses and domains
     * (`@example.com`), and `allowAccessRequests` lets others ask. `maxDownloads` (1 to 1,000,000)
     * limits how many downloads it allows. `notifyCreator` is ignored with an API key, which has
     * nobody to email. `excludeAiSafetyFlagged` leaves out files flagged for the `ai-safety`
     * category, for pages an AI will read.
     *
     * @param array{
     *     sections?: list<SharedPageSectionParams>,
     *     collect?: array{folderId?: string|null},
     *     title?: string,
     *     message?: string,
     *     slug?: string,
     *     coverAssetId?: string,
     *     allowDownload?: bool,
     *     maxDownloads?: int|null,
     *     notifyCreator?: bool,
     *     excludeAiSafetyFlagged?: bool,
     *     allowedEmails?: list<string>,
     *     allowAccessRequests?: bool,
     *     password?: string,
     *     expiresAt?: int|null,
     * } $params
     * @param RequestOptions $requestOptions
     * @return SharedPage
     */
    public function create(array $params, array $requestOptions = []): SharedPage
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(SharedPage::class, $this->session->request('POST', $this->session->project('shared-pages'), body: self::body($api), options: $request));
    }

    /**
     * @param array{sharedPageId: string} $params
     * @param RequestOptions $requestOptions
     * @return SharedPage
     */
    public function retrieve(array $params, array $requestOptions = []): SharedPage
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(SharedPage::class, $this->session->request('GET', $this->path($api, 'shared-pages', 'sharedPageId'), options: $request));
    }

    /**
     * Changes a page; fields left out stay, and `null` stops it collecting files, or removes the
     * title, message, readable address, cover, download limit, email list, password or expiry.
     * `sections` replaces them all. The URL stays the same unless `slug` changes.
     *
     * @param array{
     *     sharedPageId: string,
     *     sections?: list<SharedPageSectionParams>,
     *     collect?: array{folderId?: string|null}|null,
     *     title?: string|null,
     *     message?: string|null,
     *     slug?: string|null,
     *     coverAssetId?: string|null,
     *     allowDownload?: bool,
     *     maxDownloads?: int|null,
     *     notifyCreator?: bool,
     *     excludeAiSafetyFlagged?: bool,
     *     allowedEmails?: list<string>|null,
     *     allowAccessRequests?: bool,
     *     password?: string|null,
     *     expiresAt?: int|null,
     * } $params
     * @param RequestOptions $requestOptions
     * @return SharedPage
     */
    public function update(array $params, array $requestOptions = []): SharedPage
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'shared-pages', 'sharedPageId');
        return $this->model(SharedPage::class, $this->session->request('PATCH', $path, body: self::body($api), options: $request));
    }

    /**
     * Takes a page down: it and its files no longer open. The assets stay.
     *
     * @param array{sharedPageId: string} $params
     * @param RequestOptions $requestOptions
     */
    public function delete(array $params, array $requestOptions = []): void
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $this->session->request('DELETE', $this->path($api, 'shared-pages', 'sharedPageId'), options: $request);
    }

    /**
     * The request body, with `collect` as an object: an empty array would be sent as a list.
     *
     * @param array<string, mixed> $api
     */
    private static function body(array $api): object
    {
        if (is_array($api['collect'] ?? null)) {
            $api['collect'] = (object) $api['collect'];
        }
        return (object) $api;
    }
}
