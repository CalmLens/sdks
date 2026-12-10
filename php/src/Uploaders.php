<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\EnsuredUploaders;
use CalmLens\Model\Uploader;

/**
 * The project's uploaders: the rules for uploads from browsers and apps, each on one of the
 * project's sites (`siteId`), which accepts uploads from the site's origins. `ensure` creates or
 * replaces uploaders by `key`, for deploys that declare them in code; send each uploader's
 * `revision` (0 for one that must not exist yet) to refuse a change made since you read it.
 *
 * @phpstan-import-type ProcessingOptionsParams from Types
 * @phpstan-import-type RequestOptions from Types
 */
final class Uploaders extends Resource
{
    protected const OPERATIONS = 'uploaders';

    /**
     * One page of the project's uploaders, oldest first unless `sort` (`createdAt` and `id`,
     * descending when prefixed with `-`) says otherwise. Pass the page's `nextCursor` as `cursor`
     * and a `pageSize` (1 to 100, 50 by default). `siteId` keeps that site's uploaders.
     *
     * @param array{cursor?: string, pageSize?: int, sort?: string, siteId?: string} $params
     * @param RequestOptions $requestOptions
     * @return Collection<Uploader>
     */
    public function list(array $params = [], array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $page = $this->session->request('GET', $this->session->project('uploaders'), query: $api, options: $request);
        return $this->collection(Collection::class, Uploader::class, $page, fn (array $next) => $this->list($next, $requestOptions), $params);
    }

    /**
     * Yields every uploader of the project, fetching pages as needed.
     *
     * @param array{cursor?: string, pageSize?: int, sort?: string, siteId?: string} $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, Uploader>
     */
    public function each(array $params = [], array $requestOptions = []): \Generator
    {
        yield from $this->list($params, $requestOptions)->autoPagingIterator();
    }

    /**
     * Creates each uploader in `uploaders`, or replaces it with the definition sent, by `key`.
     * Each names the project's site it belongs to (`siteId`). Fields left out return to their
     * defaults; an unchanged uploader keeps its `revision`. Every uploader is checked before any is
     * saved. Returns `['uploaders' => [...]]`, the stored uploaders in the order sent.
     *
     * @param array{
     *     uploaders: list<array{
     *         key: string, siteId: string, revision?: int, name: string, access?: 'token'|'anyone', enabled?: bool,
     *         allowedContentTypes?: list<string>|null, maxSizeInBytes?: ?int, folderId?: ?string,
     *         policyId?: ?string, visibility?: 'public'|'private', processingOptions?: ?ProcessingOptionsParams,
     *         revealDecision?: bool, allowOverwrite?: bool, dailyUploadLimit?: ?int,
     *     }>,
     * } $params
     * @param RequestOptions $requestOptions
     * @return EnsuredUploaders
     */
    public function ensure(array $params, array $requestOptions = []): EnsuredUploaders
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(EnsuredUploaders::class, $this->session->request('PUT', $this->session->project('uploaders'), body: (object) $api, options: $request));
    }

    /**
     * Deletes an uploader (`uploaderId`); assets already uploaded through it stay.
     *
     * @param array{uploaderId: string} $params
     * @param RequestOptions $requestOptions
     */
    public function delete(array $params, array $requestOptions = []): void
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $this->session->request('DELETE', $this->path($api, 'uploaders', 'uploaderId'), options: $request);
    }
}
