<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\EnsuredUploaders;
use CalmLens\Model\Uploader;

/**
 * The project's uploaders control uploads from browsers and apps. `ensure` creates or
 * replaces uploaders by `key`, for deploys that declare them in code; send each uploader's
 * `revision` (0 for one that must not exist yet) to refuse a change made since you read it.
 *
 * @phpstan-import-type ProcessingOptionsParams from Types
 * @phpstan-import-type RequestOptions from Types
 * @phpstan-import-type UploaderByTypeParams from Types
 */
final class Uploaders extends Resource
{
    protected const OPERATIONS = 'uploaders';

    /**
     * One page of the project's uploaders, oldest first unless `sort` (`createdAt` and `id`,
     * descending when prefixed with `-`) says otherwise. Pass the page's `nextCursor` as `cursor`
     * and a `pageSize` (1 to 100, 50 by default).
     *
     * @param array{cursor?: string, pageSize?: int, sort?: string} $params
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
     * @param array{cursor?: string, pageSize?: int, sort?: string} $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, Uploader>
     */
    public function each(array $params = [], array $requestOptions = []): \Generator
    {
        yield from $this->list($params, $requestOptions)->autoPagingIterator();
    }

    /**
     * Fetches one uploader (`uploaderId`).
     *
     * @param array{uploaderId: string} $params
     * @param RequestOptions $requestOptions
     * @return Uploader
     */
    public function retrieve(array $params, array $requestOptions = []): Uploader
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(Uploader::class, $this->session->request('GET', $this->path($api, 'uploaders', 'uploaderId'), options: $request));
    }

    /**
     * Creates an uploader in the project. Returns HTTP 201 with the stored uploader.
     * `allowedContentTypes` lists file types: asset types such as `image`, MIME types such as
     * `image/png` or `image/*`, and extensions such as `.pdf`, in any mix. `byType` gives file types
     * settings of their own, such as
     * `['video' => ['maxSizeInBytes' => 52428800], '.pdf' => ['maxSizeInBytes' => 10485760]]`, and
     * the closest type to the file applies.
     *
     * @param array{
     *     key: string, name: string, access?: 'token'|'anyone', enabled?: bool,
     *     allowedContentTypes?: list<string>|null, maxSizeInBytes?: ?int, byType?: ?UploaderByTypeParams, folderId?: ?string,
     *     policyId?: ?string, visibility?: 'public'|'private', processingOptions?: ?ProcessingOptionsParams,
     *     revealDecision?: bool, allowOverwrite?: bool, dailyUploadLimit?: ?int,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Uploader
     */
    public function create(array $params, array $requestOptions = []): Uploader
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(Uploader::class, $this->session->request('POST', $this->session->project('uploaders'), body: self::uploaderBody($api), options: $request));
    }

    /**
     * Updates an uploader (`uploaderId`). Send its `revision` to refuse a change made since you
     * read it (`uploader/revision-conflict`). `byType` replaces the whole stored value.
     *
     * @param array{
     *     uploaderId: string, revision?: int, name?: string,
     *     access?: 'token'|'anyone', enabled?: bool,
     *     allowedContentTypes?: list<string>|null, maxSizeInBytes?: ?int, byType?: ?UploaderByTypeParams, folderId?: ?string,
     *     policyId?: ?string, visibility?: 'public'|'private', processingOptions?: ?ProcessingOptionsParams,
     *     revealDecision?: bool, allowOverwrite?: bool, dailyUploadLimit?: ?int,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Uploader
     */
    public function update(array $params, array $requestOptions = []): Uploader
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'uploaders', 'uploaderId');
        return $this->model(Uploader::class, $this->session->request('PATCH', $path, body: self::uploaderBody($api), options: $request));
    }

    /**
     * Creates each uploader in `uploaders`, or replaces it with the definition sent, by `key`.
     * Fields left out return to their
     * defaults; an unchanged uploader keeps its `revision`. Every uploader is checked before any is
     * saved. Returns `['uploaders' => [...]]`, the stored uploaders in the order sent.
     *
     * @param array{
     *     uploaders: list<array{
     *         key: string, revision?: int, name: string, access?: 'token'|'anyone', enabled?: bool,
     *         allowedContentTypes?: list<string>|null, maxSizeInBytes?: ?int, byType?: ?UploaderByTypeParams, folderId?: ?string,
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
        if (is_array($api['uploaders'] ?? null)) {
            $api['uploaders'] = array_map(fn ($u) => is_array($u) ? self::uploaderBody($u) : $u, $api['uploaders']);
        }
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

    /** @param array<string, mixed> $uploader */
    private static function uploaderBody(array $uploader): object
    {
        if (is_array($uploader['processingOptions'] ?? null)) {
            if (is_array($uploader['processingOptions']['features'] ?? null)) {
                $uploader['processingOptions']['features'] = (object) $uploader['processingOptions']['features'];
            }
            $uploader['processingOptions'] = (object) $uploader['processingOptions'];
        }
        if (is_array($uploader['byType'] ?? null)) {
            $uploader['byType'] = (object) array_map(fn ($settings) => is_array($settings) ? (object) $settings : $settings, $uploader['byType']);
        }
        return (object) $uploader;
    }
}
