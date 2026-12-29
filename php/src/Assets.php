<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Internal\CallDeadline;
use CalmLens\Internal\PartStream;
use CalmLens\Internal\Session;
use CalmLens\Internal\UploadBody;
use CalmLens\Internal\UploadForm;
use CalmLens\Internal\Values;
use CalmLens\Model\Asset;
use CalmLens\Model\AssetBatch;
use CalmLens\Model\AssetReviewRequest;
use CalmLens\Model\AssetSearchResults;
use CalmLens\Model\DeleteAssetResult;
use CalmLens\Model\SimilarAssets;
use CalmLens\Model\TimelineSegment;
use GuzzleHttp\Psr7\Utils;
use Psr\Http\Message\StreamInterface;

/**
 * @phpstan-type CreateAssetOptions array{
 *     type?: 'bundle', externalUrl?: ?string, name: string, visibility?: 'public'|'private'|null,
 *     metadata?: MetadataInput|null, tags?: list<string>|null, altText?: ?string,
 *     externalId?: ?string, overwrite?: bool|string|null, returnExisting?: bool|string|null,
 *     parentId?: ?string, folderId?: ?string, folder?: UploadFolder|null, authorId?: ?string, context?: ?AssetContextParams,
 *     uploaderId?: ?string, policyId?: ?string,
 *     processingOptions?: array{
 *         retainContent?: bool|string|null, storeSensitiveMetadata?: bool|string|null,
 *         detectRepeats?: bool|string|null,
 *         features?: array{
 *             ocr?: array{enabled: bool|string}|null, personDetection?: array{enabled: bool|string}|null,
 *             faceDetection?: array{
 *                 enabled: bool|string, ageEstimation?: bool|string, require?: FaceRequirementParams,
 *             }|null,
 *             linkDetection?: array{enabled: bool|string}|null,
 *             streaming?: array{enabled: bool|string, maxResolution?: StreamMaxResolution}|null,
 *             autoTagging?: array{enabled: bool|string}|null,
 *         }|null,
 *     }|null,
 *     content?: UploadContent, part?: UploadPart, url?: string, sizeInBytes?: int, totalSizeInBytes?: int,
 *     totalSha256?: string, parallelParts?: bool,
 * }
 * @phpstan-type BundleSubAssetOptions array{
 *     name: string, externalUrl?: ?string, metadata?: MetadataInput|null,
 *     tags?: list<string>|null, altText?: ?string, authorId?: ?string, context?: ?AssetContextParams,
 *     processingOptions?: array<string, mixed>|null, content?: UploadContent, url?: string,
 * }
 *
 * @phpstan-import-type AssetContextParams from Types
 * @phpstan-import-type Category from Types
 * @phpstan-import-type DecisionReason from Types
 * @phpstan-import-type FaceRequirementParams from Types
 * @phpstan-import-type MetadataInput from Types
 * @phpstan-import-type MetadataValue from Types
 * @phpstan-import-type RequestOptions from Types
 * @phpstan-import-type StreamMaxResolution from Types
 * @phpstan-import-type UploadContent from Types
 * @phpstan-import-type UploadFolder from Types
 * @phpstan-import-type UploadPart from Types
 */
final class Assets extends Resource
{
    protected const OPERATIONS = 'assets';

    /** Seconds `waitForDecision` polls before `sdk/timeout`; 0 checks once. */
    public const DEFAULT_DECISION_TIMEOUT = 60;
    /**
     * The longest `waitTimeout` a `retrieve` that waits for a decision takes, in seconds, and what
     * each `waitForDecision` check sends at most.
     */
    public const DECISION_WAIT_MAX = 30;
    /**
     * Seconds before the `waitForDecision` check after one answered pending before its
     * `waitTimeout` passed; each later wait is 1.5 times longer, at most 2 seconds.
     */
    public const DECISION_FIRST_INTERVAL = 0.5;
    public const DECISION_INTERVAL_FACTOR = 1.5;
    public const DECISION_MAX_INTERVAL = 2;
    /**
     * `batch` operation: deletes each asset with its child assets, into the project's trash unless
     * its `trashRetentionDays` is 0. An asset already in the trash acts as deleted: it is `asset/not-found`.
     */
    public const BATCH_DELETE = 'delete';
    /**
     * `batch` operation: deletes each asset with its child assets for good at once, from the trash
     * or not; needs `assets:trash` too.
     */
    public const BATCH_DELETE_PERMANENTLY = 'delete-permanently';
    /** `batch` operation: restores each asset from the trash; needs `assets:trash` too. */
    public const BATCH_RESTORE = 'restore';
    /** `batch` operation: removes each asset's stored content and keeps the record. */
    public const BATCH_REMOVE_CONTENT = 'remove-content';
    /** `batch` operation: adds `tags` to each asset, keeping its others. */
    public const BATCH_ADD_TAGS = 'add-tags';
    /** `batch` operation: removes `tags` from each asset, keeping its others. */
    public const BATCH_REMOVE_TAGS = 'remove-tags';
    /** `batch` operation: moves each asset into `folderId` (null for the project's root). */
    public const BATCH_MOVE = 'move';
    /** `batch` operation: sets each key of `metadata`; a null value removes the key. */
    public const BATCH_UPDATE_METADATA = 'update-metadata';
    /** `batch` operation: sets each asset's `visibility` (`public` or `private`). */
    public const BATCH_SET_VISIBILITY = 'set-visibility';
    /**
     * `batch` operation: has each asset not described yet ask for automatic tagging, and tags it
     * once it is decided; child assets and assets already described are left as they are.
     */
    public const BATCH_AUTO_TAG = 'auto-tag';
    /** The operations `batch` runs. */
    public const BATCH_OPERATIONS = [self::BATCH_DELETE, self::BATCH_DELETE_PERMANENTLY, self::BATCH_RESTORE,
        self::BATCH_REMOVE_CONTENT, self::BATCH_ADD_TAGS, self::BATCH_REMOVE_TAGS, self::BATCH_MOVE,
        self::BATCH_UPDATE_METADATA, self::BATCH_SET_VISIBILITY, self::BATCH_AUTO_TAG];
    /** The most assets one `batch` request takes. */
    public const MAX_BATCH_ASSETS = 500;
    /** The largest image the API takes in parts, in bytes. */
    public const MAX_MULTIPART_IMAGE_BYTES = 20 * 1024 * 1024;
    /**
     * The longest `idempotencyKey` of an upload sent in parts, or of lenses `lenses->ensure` sends in
     * more than one request: each part's key adds `:part-<n>`, and each request's `:chunk-<n>`.
     */
    public const MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH = 240;
    /** How many parts of one upload are sent at once, by an API that takes them in any order. */
    private const PARALLEL_PARTS = 4;

    /**
     * At most `pageSize` matches (1 to 20, 10 by default) for a keyword or natural-language `query`.
     * A hybrid search lists exact ID, external ID or name matches first, then keyword and semantic
     * matches in turn, since their scores are on different scales. Pass `nextCursor` as `cursor`
     * for the next page when `hasMore` is true. `uploaderId` keeps matches from that uploader,
     * `folderId` from that folder, `accept` keeps comma-separated file types (`image,video/mp4,.pdf`), and `decision` keeps matches
     * with that moderation status (`allowed`, `limited`, `age-restricted`, `blocked`, `purged`
     * or `pending`).
     *
     * @param array{
     *     query: string, pageSize?: int, mode?: 'keyword'|'semantic'|'hybrid', uploaderId?: string,
     *     folderId?: string, accept?: string,
     *     decision?: 'pending'|'allowed'|'limited'|'age-restricted'|'blocked'|'purged', cursor?: string,
     * } $params
     * @param RequestOptions $requestOptions
     * @return AssetSearchResults
     */
    public function search(array $params, array $requestOptions = []): AssetSearchResults
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(AssetSearchResults::class, $this->session->request('GET', $this->session->project('assets/search'), query: $api, options: $request));
    }

    /**
     * One page of the project's assets. `filter` is an RSQL filter, such as `folderId==fldr_…` (or
     * `folderId==null` for the root); `sort` is `createdAt` and `id`, comma-separated, each
     * descending when prefixed with `-` (`-createdAt` by default). Pass the page's `nextCursor` as
     * `cursor` for the next page; `pageSize` is 1 to 100 (50 by default). Trashed assets are left
     * out unless `trashed` is true, which lists only the trash; previous versions are never listed.
     * `uploaderId` keeps the assets uploaded through that uploader, and `accept` those of
     * comma-separated file types, such as `image,video/mp4,.pdf`.
     *
     * @param array{
     *     cursor?: string, pageSize?: int, sort?: string, filter?: ?string, folderId?: ?string,
     *     accept?: string, trashed?: bool, uploaderId?: string,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Collection<Asset>
     */
    public function list(array $params = [], array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->collection(Collection::class, Asset::class, $this->session->request('GET', $this->session->project('assets'), query: $api, options: $request), fn (array $next) => $this->list($next, $requestOptions), $params);
    }

    /**
     * Up to `pageSize` assets (1 to 20, 10 by default) like the given one, closest first: with
     * `mode` `similar` (the default) by what the content shows or says, with `duplicates` images that
     * are the same picture, resized, recompressed or lightly edited. `status` says whether it could be compared.
     *
     * @param array{assetId: string, mode?: 'similar'|'duplicates', pageSize?: int} $params
     * @param RequestOptions $requestOptions
     * @return SimilarAssets
     */
    public function findSimilar(array $params, array $requestOptions = []): SimilarAssets
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'assets', 'assetId');
        return $this->model(SimilarAssets::class, $this->session->request('GET', $path . '/similar', query: $api, options: $request));
    }

    /**
     * One page of an asset's child assets, with the same `cursor`, `pageSize` and `sort` as `list`.
     *
     * @param array{assetId: string, cursor?: string, pageSize?: int, sort?: string} $params
     * @param RequestOptions $requestOptions
     * @return Collection<Asset>
     */
    public function listChildren(array $params, array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'assets', 'assetId');
        return $this->collection(Collection::class, Asset::class, $this->session->request('GET', $path . '/children', query: $api, options: $request), fn (array $next) => $this->listChildren($next, $requestOptions), $params);
    }

    /**
     * One page of the versions of an asset uploaded with the same `externalId` and
     * `overwrite: true`, newest first: the current version, then each earlier one it replaced. Name
     * any version of the chain. Pass the page's `nextCursor` as `cursor` for the next page.
     *
     * @param array{assetId: string, cursor?: string, pageSize?: int} $params
     * @param RequestOptions $requestOptions
     * @return Collection<Asset>
     */
    public function listVersions(array $params, array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'assets', 'assetId');
        return $this->collection(Collection::class, Asset::class, $this->session->request('GET', $path . '/versions', query: $api, options: $request), fn (array $next) => $this->listVersions($next, $requestOptions), $params);
    }

    /**
     * One page of an audio or video asset's findings timeline, in time order: each segment's
     * `source`, `startSeconds`, `endSeconds` and `categories`. Pass the page's opaque `nextCursor`
     * as `cursor` for the next page; `pageSize` is 1 to 100 (50 by default).
     * `classification.moderation.timeline.segmentCount` says how many segments there are.
     *
     * @param array{assetId: string, cursor?: string, pageSize?: int} $params
     * @param RequestOptions $requestOptions
     * @return Collection<TimelineSegment>
     */
    public function listTimeline(array $params, array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'assets', 'assetId');
        return $this->collection(Collection::class, TimelineSegment::class, $this->session->request('GET', $path . '/timeline', query: $api, options: $request), fn (array $next) => $this->listTimeline($next, $requestOptions), $params);
    }

    /** Yields every asset `list` would, fetching pages as needed. */
    /**
     * @param array{
     *     cursor?: string, pageSize?: int, sort?: string, filter?: ?string, folderId?: ?string,
     *     accept?: string, trashed?: bool, uploaderId?: string,
     * } $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, Asset>
     */
    public function each(array $params = [], array $requestOptions = []): \Generator
    {
        yield from $this->list($params, $requestOptions)->autoPagingIterator();
    }

    /** Yields every child of the asset `assetId`, fetching pages as needed. */
    /**
     * @param array{assetId: string, cursor?: string, pageSize?: int, sort?: string} $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, Asset>
     */
    public function eachChild(array $params, array $requestOptions = []): \Generator
    {
        yield from $this->listChildren($params, $requestOptions)->autoPagingIterator();
    }

    /** Yields every version of the asset `assetId`, newest first, fetching pages as needed. */
    /**
     * @param array{assetId: string, cursor?: string, pageSize?: int} $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, Asset>
     */
    public function eachVersion(array $params, array $requestOptions = []): \Generator
    {
        yield from $this->listVersions($params, $requestOptions)->autoPagingIterator();
    }

    /** Yields every segment of an audio or video asset's findings timeline, in time order. */
    /**
     * @param array{assetId: string, cursor?: string, pageSize?: int} $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, TimelineSegment>
     */
    public function eachTimelineSegment(array $params, array $requestOptions = []): \Generator
    {
        yield from $this->listTimeline($params, $requestOptions)->autoPagingIterator();
    }

    /**
     * The asset. With `waitFor: 'decision'` the API holds the answer until the asset is decided or
     * `waitTimeout` seconds (1–30, 30 unless set) pass, then answers either way; the request waits
     * for it at least that long plus `Internal\Session::HELD_RESPONSE_TIMEOUT_MARGIN`, whatever the
     * client's timeout. A trashed asset is `asset/not-found`, as if deleted, unless
     * `includeTrashed` is true: then it is returned with its `trashedAt`, which needs the
     * `assets:trash` permission.
     *
     * @param array{assetId: string, includeTrashed?: bool, waitFor?: 'decision', waitTimeout?: int} $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function retrieve(array $params, array $requestOptions = []): Asset
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $query = array_intersect_key($api, ['includeTrashed' => true, 'waitFor' => true, 'waitTimeout' => true]);
        if (isset($query['waitTimeout']) && (!is_int($query['waitTimeout']) || $query['waitTimeout'] < 1)) {
            Values::invalid('waitTimeout must be a whole number of seconds, at least 1');
        }
        $hold = isset($query['waitFor']) ? $query['waitTimeout'] ?? self::DECISION_WAIT_MAX : null;
        return $this->model(Asset::class, $this->session->request('GET', $this->path($api, 'assets', 'assetId'), $query, options: $request,
            holdSeconds: $hold));
    }

    /**
     * The project's asset that has this `externalId`, such as the one an
     * `asset/duplicate-external-id` error names in `details['assetId']`. Fails with
     * `asset/not-found` when no asset in the project has it.
     *
     * @param array{externalId: string} $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function retrieveByExternalId(array $params, array $requestOptions = []): Asset
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->session->project('assets/by-external-id/' . Values::segment($api['externalId'] ?? null));
        return $this->model(Asset::class, $this->session->request('GET', $path, options: $request));
    }

    /**
     * @param array{
     *     assetId: string, name?: string, externalId?: ?string, externalUrl?: ?string,
     *     metadata?: MetadataInput|null, tags?: list<string>|null,
     *     autoTags?: list<string>|null, altText?: ?string, visibility?: 'public'|'private'|null,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function update(array $params, array $requestOptions = []): Asset
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'assets', 'assetId');
        return $this->model(Asset::class, $this->session->request('PATCH', $path, body: (object) self::withMetadataObject($api), options: $request));
    }

    /**
     * Run missing person or face detection on a stored image.
     * @param array{assetId: string, features: array{personDetection?: array{enabled: bool}|null, faceDetection?: array{enabled: bool, ageEstimation?: bool}|null}} $params
     * @param RequestOptions $requestOptions
     */
    public function classifyFeatures(array $params, array $requestOptions = []): Asset
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'assets', 'assetId') . '/classify-features';
        return $this->model(Asset::class, $this->session->request('POST', $path, body: (object) $api, options: $request));
    }

    /**
     * @param array{assetId: string} $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function retry(array $params, array $requestOptions = []): Asset
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(Asset::class, $this->session->request('POST', $this->path($api, 'assets', 'assetId') . '/retry', options: $request));
    }

    /**
     * Records a reviewer's decision: `decision` (`allowed`, `limited`, `age-restricted`, `blocked`
     * or `purged`) becomes the moderation status, and a `decided` entry with the required `note`
     * and any `categories` the reviewer says the asset breaks (each once), or a `reason` when no
     * category says why, is added to
     * `classification.moderation.history`. An asset still pending moderation can only be blocked or
     * purged; purging deletes the stored content and needs `'confirmPurge' => true` and the
     * `assets:delete` permission.
     *
     * @param array{
     *     assetId: string, decision: 'allowed'|'limited'|'age-restricted'|'blocked'|'purged', note: string,
     *     confirmPurge?: true, categories?: list<Category>, reason?: DecisionReason,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function decide(array $params, array $requestOptions = []): Asset
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'assets', 'assetId');
        return $this->model(Asset::class, $this->session->request('POST', $path . '/decisions', body: (object) $api, options: $request));
    }

    /**
     * Sends an asset to the project's human review queue, such as when one of your app's users
     * reports it, with an optional `note` (1 to 1499 characters) reviewers see and your opaque
     * `reporterId` for who reported it (up to 256 characters). It doesn't change how the asset is
     * delivered: a reviewer's decision does. Every call records a `reported` entry in the asset's
     * history and sends `asset.reported`. Returns the review: a new one with the reason `reported`
     * (HTTP 201, sending `asset.review-requested`), or the one already waiting for the asset (HTTP
     * 200), which the report joins; `getLastResponse()->status` tells them apart. The review's
     * `note` is this report's. An asset still uploading, being moderated or whose processing
     * failed can be reported: its review joins the queue, setting `pendingReview` and sending
     * `asset.review-requested`, once the decision lands, unless processing fails or the decision
     * leaves nothing to review. Fails with
     * `asset/not-reviewable` (`details['reason']` `child-asset` or `content-unavailable`), or
     * `asset/held` while the asset is under a safety hold. Retried only
     * with an `idempotencyKey` request option, which makes a repeat safe.
     *
     * @param array{assetId: string, note?: string, reporterId?: string} $params
     * @param RequestOptions $requestOptions
     * @return AssetReviewRequest
     */
    public function requestReview(array $params, array $requestOptions = []): AssetReviewRequest
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'assets', 'assetId');
        return $this->model(AssetReviewRequest::class, $this->session->request('POST', $path . '/review-requests', body: (object) $api, options: $request));
    }

    /**
     * Removes the asset's stored content, including the original, rendered files, extracted text
     * and placeholder, and keeps the asset record, metadata and classification results. The
     * returned asset has `content.status` `removed` and `content.removalReason` `requested`; the
     * CDN no longer serves it.
     *
     * @param array{assetId: string} $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function removeContent(array $params, array $requestOptions = []): Asset
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(Asset::class, $this->session->request('DELETE', $this->path($api, 'assets', 'assetId') . '/content', options: $request));
    }

    /**
     * Deletes an asset with its child assets. It goes into the project's trash for
     * `trashRetentionDays` (30 by default), where it is no longer delivered or listed but can be
     * restored with `restore`, and is then deleted for good. An asset in the trash acts as deleted:
     * deleting it again fails with `asset/not-found`. `'permanent' => true` deletes the asset for
     * good at once, from the trash or not, and needs the `assets:trash` permission too; in a project
     * whose `trashRetentionDays` is 0, every deletion is for good. An asset extracted from another
     * (one with a `parentId`) fails with `asset/child-not-deletable`: delete its parent instead.
     * Returns the asset in the trash, with its `trashedAt`, as `asset`, or null there once it is
     * deleted for good.
     *
     * @param array{assetId: string, permanent?: bool} $params
     * @param RequestOptions $requestOptions
     * @return DeleteAssetResult
     */
    public function delete(array $params, array $requestOptions = []): DeleteAssetResult
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $query = array_intersect_key($api, ['permanent' => true]);
        return $this->model(DeleteAssetResult::class, $this->session->request('DELETE', $this->path($api, 'assets', 'assetId'), $query, options: $request));
    }

    /**
     * Restores an asset from the project's trash, with its child assets: it is delivered and
     * listed again. Fails with `asset/not-trashed` for an asset that isn't in the trash.
     *
     * @param array{assetId: string} $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function restore(array $params, array $requestOptions = []): Asset
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(Asset::class, $this->session->request('POST', $this->path($api, 'assets', 'assetId') . '/restore', options: $request));
    }

    /**
     * Makes an earlier version of an asset current again: it takes back the `externalId`, and the
     * versions uploaded after it leave the chain as standalone assets. The current version, or an
     * asset never replaced that holds its external ID, is returned as it is. Fails with
     * `asset/version-not-restorable` (its `details.reason` says why) for an asset that was never a
     * version, is in the trash, had its content removed or isn't approved for everyone.
     *
     * @param array{assetId: string} $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function rollback(array $params, array $requestOptions = []): Asset
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(Asset::class, $this->session->request('POST', $this->path($api, 'assets', 'assetId') . '/rollback', options: $request));
    }

    /**
     * Runs one operation on up to 500 assets: `delete` (into the trash, or for good when the
     * project keeps no trash), `delete-permanently` (for good at once), `restore`,
     * `remove-content`, `add-tags` or `remove-tags` (with `tags`), `move` (with `folderId`),
     * `update-metadata` (with `metadata`), `set-visibility` (with `visibility`) or `auto-tag` (ask
     * for automatic tagging). Every asset
     * must exist in the project, and only `restore` and `delete-permanently` find assets in the
     * trash; the key needs `assets:delete` (or `assets:update` to tag, move, edit metadata, set
     * visibility or auto-tag) for its folder, plus `assets:trash` for `restore` and
     * `delete-permanently`; and
     * `delete`, `delete-permanently` and `restore` can't name an asset extracted from another
     * (`asset/child-not-deletable`), or nothing is queued. Returns
     * `['batchId' => ..., 'status' => 'queued', 'assetCount' => ...]` once queued; the work runs in
     * the background and records `asset.trashed`, `asset.deleted`, `asset.restored` or
     * `asset.content-removed` for each asset it deletes, restores or empties, with a `batch-id`
     * fact naming `batchId`. Assets under a safety hold are skipped. Retried only with an
     * `idempotencyKey` request option.
     *
     * @param array{
     *     assetIds: list<string>,
     *     operation: 'delete'|'delete-permanently'|'restore'|'remove-content'|'add-tags'|'remove-tags'|'move'|'update-metadata'|'set-visibility'|'auto-tag',
     *     tags?: list<string>, folderId?: ?string, visibility?: 'public'|'private',
     *     metadata?: MetadataInput,
     * } $params
     * @param RequestOptions $requestOptions
     * @return AssetBatch
     */
    public function batch(array $params, array $requestOptions = []): AssetBatch
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        self::validateBatch($api);
        $body = ['assetIds' => $api['assetIds'], 'operation' => $api['operation']];
        // Each operation's own argument; `folderId` keeps a null, which moves to the root.
        foreach (['tags', 'folderId', 'visibility', 'metadata'] as $key) {
            if (array_key_exists($key, $api)) {
                $body[$key] = $api[$key];
            }
        }
        return $this->model(AssetBatch::class, $this->session->request('POST', $this->session->project('assets/batch'), body: self::withMetadataObject($body), options: $request));
    }

    /**
     * Refuses `assetIds` that isn't a list of strings (`sdk/invalid-argument`); the API judges its
     * size, the IDs and the operation.
     */
    private static function validateBatch(array $options): void
    {
        $ids = $options['assetIds'] ?? null;
        if (!is_array($ids) || !array_is_list($ids)) {
            Values::invalid('assetIds must be a list of asset IDs');
        }
        foreach ($ids as $id) {
            if (!is_string($id)) {
                Values::invalid('Every asset ID must be a string');
            }
        }
    }

    /**
     * Moves an asset into a folder, by its ID or its path (`'folder' => ['path' => 'users/123']`, with
     * `createIfMissing` to make it), or to the project's root with `'folderId' => null`.
     *
     * @param array{assetId: string, folderId: ?string}|array{assetId: string, folder: UploadFolder} $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function move(array $params, array $requestOptions = []): Asset
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'assets', 'assetId');
        // Without either, the API refuses the empty body with `validation/invalid-request`.
        $body = array_intersect_key($api, isset($api['folder']) ? ['folder' => true] : ['folderId' => true]);
        return $this->model(Asset::class, $this->session->request('POST', $path . '/move', body: (object) $body, options: $request));
    }

    /**
     * Completes an open bundle: it takes no more sub-assets, and CalmLens moderates its sub-assets together
     * and gives the bundle one decision. Returns the bundle, still pending: wait for its decision
     * with `waitForDecision` or its decision event. Fails with `bundle/empty` before any sub-asset is
     * uploaded, `bundle/closed` once it is completed or expired, and `bundle/not-a-bundle` for any
     * other asset.
     *
     * @param array{assetId: string} $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function completeBundle(array $params, array $requestOptions = []): Asset
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(Asset::class, $this->session->request('POST', $this->path($api, 'assets', 'assetId') . '/complete', options: $request));
    }

    /**
     * Creates a bundle, uploads each of `subAssets` in order as one of its sub-assets and completes it, so
     * CalmLens moderates the sub-assets together and gives the bundle one decision. Takes the bundle's
     * own fields (`name`, `visibility`, `folderId` or `folder`, `authorId`, `metadata`, ...) and `subAssets`, 1 to
     * 20 uploads, each with `content` or a `url` and its own `name`, `metadata`, `tags`,
     * `authorId`, `context`, `processingOptions` and `externalUrl`; a sub-asset takes the bundle's
     * folder and visibility. Returns the completed bundle, still pending; its sub-assets are its
     * children (`listChildren`). A failed step throws, leaving the bundle open until it expires an
     * hour after it was created. With an `idempotencyKey` request option, the steps send
     * `<key>:bundle`, `<key>:part-<n>` and `<key>:complete`, so the whole call can be retried
     * safely.
     *
     * @param array{
     *     name: string, visibility?: 'public'|'private'|null,
     *     metadata?: MetadataInput|null, tags?: list<string>|null, altText?: ?string,
     *     externalId?: ?string, externalUrl?: ?string, folderId?: ?string, folder?: UploadFolder|null,
     *     authorId?: ?string, context?: ?AssetContextParams, uploaderId?: ?string, policyId?: ?string,
     *     processingOptions?: array<string, mixed>|null, subAssets: list<BundleSubAssetOptions>,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function createBundle(array $params, array $requestOptions = []): Asset
    {
        $subAssets = $params['subAssets'] ?? null;
        if (!is_array($subAssets) || $subAssets === [] || !array_is_list($subAssets)) {
            Values::invalid('subAssets must list at least one sub-asset');
        }
        foreach ($subAssets as $subAsset) {
            if (!is_array($subAsset)) {
                Values::invalid('Every sub-asset must be an array of upload options');
            }
        }
        unset($params['subAssets']);
        // One deadline for the whole call, which each step keeps.
        $requestOptions = $this->session->startDeadline($requestOptions);
        $key = $requestOptions['idempotencyKey'] ?? null;
        $step = static fn (string $suffix): array => $key === null ? $requestOptions : ['idempotencyKey' => "$key:$suffix"] + $requestOptions;
        $bundle = $this->create(['type' => 'bundle'] + $params, $step('bundle'));
        foreach ($subAssets as $index => $subAsset) {
            $this->create(['parentId' => $bundle->id] + $subAsset, $step('part-' . ($index + 1)));
        }
        return $this->completeBundle(['assetId' => $bundle->id], $step('complete'));
    }

    /**
     * Uploads an asset and returns without waiting for its decision (`wait=false`), with
     * `classification.status` `queued`. `'type' => 'bundle'` creates an open bundle instead, which
     * has no content of its own: upload its sub-assets with its ID as their `parentId`, then complete
     * it with `completeBundle` (or do all three with `createBundle`). `parentId` names the open
     * bundle an upload joins as one of its sub-assets; a sub-asset takes the bundle's folder and visibility,
     * has no `externalId` of its own, and is decided with the bundle.
     *
     * `folder` (`['path' => 'users/123', 'createIfMissing' => true]`) is the folder to put the asset
     * in, by its path from the project's root, instead of `folderId`. With `createIfMissing`, the
     * folders that don't exist yet are created, which needs `folders:create`; without it, a missing
     * folder is refused with `folder/not-found`.
     *
     * `policyId` is one of your organisation's moderation policies to moderate the upload with, instead
     * of the uploader's and the project's. An unknown policy is refused with `policy/not-found`.
     *
     * `returnExisting`: when an asset already has this `externalId`, return that asset instead of being
     * refused with `asset/duplicate-external-id`. Nothing is uploaded, moderated or charged for, and the
     * asset isn't changed. Uploads sent at the same moment return the same asset. Needs `externalId`,
     * and `assets:read` in the asset's folder.
     *
     * `sha256` in `content` or `part` is the SHA-256 checksum of its bytes, in hexadecimal: the API
     * refuses bytes that don't have it (`upload/checksum-mismatch`). With `part`, `totalSha256` is the
     * whole file's, checked once every part has arrived, and `parallelParts` takes the later parts in
     * any order and several at once; it needs `totalSizeInBytes`, and every part but the last the size
     * of the first.
     *
     * @param CreateAssetOptions $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function create(array $params, array $requestOptions = []): Asset
    {
        return Asset::constructFrom($this->submit($params, $requestOptions, false, 'assets.create'))->withLastResponse($this->session->lastResponse);
    }

    /**
     * Uploads an asset and waits for its moderation decision (`wait=true`).
     *
     * @param CreateAssetOptions $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function classify(array $params, array $requestOptions = []): Asset
    {
        return $this->classifyAs($params, $requestOptions, 'assets.classify');
    }

    /**
     * `classify`, reporting `$operation` to `onAttempt` and the logger: `text->classify` passes
     * `text.classify`.
     */
    private function classifyAs(array $params, array $requestOptions, string $operation): Asset
    {
        return Asset::constructFrom($this->submit($params, $requestOptions, true, $operation))->withLastResponse($this->session->lastResponse);
    }

    /** @return array<string, mixed> the uploaded asset */
    private function submit(array $params, array $requestOptions, bool $wait, string $operation): array
    {
        try {
            return $this->submitAsset($params, $requestOptions, $wait, $operation);
        } catch (CalmLensException $error) {
            // So a caller can look the upload up after a timeout (`retrieveByExternalId`).
            $error->recordRequest(externalId: is_string($params['externalId'] ?? null) ? $params['externalId'] : null);
            throw $error;
        }
    }

    private function submitAsset(array $params, array $requestOptions, bool $wait, string $operation): array
    {
        [$api, $request] = $this->split($params, $wait ? 'classify' : 'create', $requestOptions);
        $this->session->operation = $operation;
        if (array_key_exists('type', $api)) {
            if ($api['type'] !== 'bundle') {
                Values::invalid("type must be 'bundle', which creates an open bundle", ErrorCodes::UPLOAD_PAYLOAD_INVALID);
            }
            // A bundle has no content of its own: its sub-assets are uploaded next, with its ID as parentId.
            if (array_intersect(['content', 'part', 'url', 'isFinal', 'sizeInBytes', 'totalSizeInBytes', 'totalSha256', 'parallelParts'], array_keys($api)) !== []) {
                Values::invalid('A bundle has no content: upload its sub-assets with its ID as their parentId', ErrorCodes::UPLOAD_PAYLOAD_INVALID);
            }
            return self::asset($this->session->request('POST', $this->session->project('assets'), query: ['wait' => $wait], body: self::withMetadataObject($api), idempotent: true, options: $request));
        }
        // isFinal belongs in a part: the request has nowhere to carry it otherwise.
        if (count(array_intersect(['content', 'part', 'url'], array_keys($api))) !== 1 || array_key_exists('isFinal', $api)) {
            Values::invalid('Supply exactly one of content, part or url', ErrorCodes::UPLOAD_PAYLOAD_INVALID);
        }
        if (array_key_exists('url', $api)) {
            return self::asset($this->session->request('POST', $this->session->project('assets'), query: ['wait' => $wait], body: self::withMetadataObject($api), idempotent: true, options: $request));
        }
        $multipart = array_key_exists('part', $api);
        $content = $api[$multipart ? 'part' : 'content'];
        if (!is_array($content)) {
            Values::invalid(($multipart ? 'part' : 'content') . ' must be an array', ErrorCodes::UPLOAD_PAYLOAD_INVALID);
        }
        // As the API does, `content` text without a type is `text/plain`.
        if (!$multipart && array_key_exists('plainText', $content) && !isset($content['type'])) {
            $content['type'] = 'text/plain';
        }
        $mime = $content['type'] ?? null;
        // The upload's Content-Type needs a type; which types it takes is the API's to judge.
        if ($mime === null || (is_string($mime) && trim($mime) === '')) {
            Values::invalid('The upload has no type: give its MIME type, such as image/png, as type',
                ErrorCodes::UPLOAD_UNSUPPORTED_TYPE, ['source' => 'calmlens']);
        }
        if (!is_string($mime) || preg_match('/[\r\n]/', $mime)) {
            Values::invalid('Invalid content type', ErrorCodes::UPLOAD_UNSUPPORTED_TYPE, ['source' => 'calmlens']);
        }
        if ($multipart && array_key_exists('partNumber', $content) && !is_int($content['partNumber'])) {
            Values::invalid('partNumber must be an integer', ErrorCodes::UPLOAD_PART_INVALID_NUMBER);
        }
        $body = UploadBody::from($content, $multipart);
        // Content the client can read again is sent in parts when it is larger than one part.
        $split = !$multipart && !array_key_exists('plainText', $content) && $body->isSeekable()
            && $body->getSize() !== null && $body->getSize() > $this->session->partSizeBytes;
        if ($split && strlen((string) ($request['idempotencyKey'] ?? '')) > self::MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH) {
            Values::invalid('idempotencyKey can be at most ' . self::MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH . ' characters for an upload sent in parts');
        }
        self::checkMultipartOptions($api, $content, $multipart);
        // The asset's fields travel in the body, never the URL, which proxies and servers log.
        $fields = self::withMetadataObject(array_filter(array_intersect_key($api, array_flip(UploadForm::FIELDS)), fn ($value) => $value !== null));
        $total = $multipart ? ($api['totalSizeInBytes'] ?? null) : null;
        if ($total !== null && !is_int($total)) {
            Values::invalid('totalSizeInBytes must be an integer', ErrorCodes::UPLOAD_PAYLOAD_INVALID);
        }
        if (array_key_exists('plainText', $content)) {
            return self::asset($this->session->request('POST', $this->session->project('assets'), query: ['wait' => $wait],
                body: $fields + self::textBody($api, $content, $multipart), idempotent: true, options: $request));
        }
        $query = ['wait' => $wait, 'contentType' => $mime, 'sizeInBytes' => $body->getSize()];
        if ($split) {
            return $this->submitInParts($fields, $query + ['totalSha256' => $content['sha256'] ?? null], $mime, $body, $request);
        }
        $query['sha256'] = $content['sha256'] ?? null;
        if ($multipart) {
            // The API judges the part number: a later part goes to uploadPart.
            $query += ['partNumber' => $content['partNumber'] ?? 1, 'isFinal' => $content['isFinal'] ?? false, 'totalSizeInBytes' => $total,
                'totalSha256' => $api['totalSha256'] ?? null, 'parallelParts' => ($api['parallelParts'] ?? false) ?: null];
        }
        return $this->sendForm($fields, $query, $mime, $body, $multipart, $request);
    }

    /** Checksums and `parallelParts` are for bytes, and all but the content's own checksum for `part`. */
    private static function checkMultipartOptions(array $api, array $content, bool $multipart): void
    {
        $whole = isset($api['totalSha256']) || isset($api['parallelParts']);
        if ($whole && !$multipart) {
            Values::invalid('totalSha256 and parallelParts are only used with part');
        }
        if (array_key_exists('plainText', $content) && ($whole || isset($content['sha256']))) {
            Values::invalid('Checksums and parallelParts need the text as bytes: pass bytes instead of plainText');
        }
        if (isset($content['sha256']) && !is_string($content['sha256']) || isset($api['totalSha256']) && !is_string($api['totalSha256'])) {
            Values::invalid('A checksum must be a string');
        }
        if (isset($api['parallelParts']) && !is_bool($api['parallelParts'])) {
            Values::invalid('parallelParts must be a boolean');
        }
    }

    /** Plain text's JSON body after its fields: `content`, or a first `part` with its sizes. */
    private static function textBody(array $api, array $content, bool $multipart): array
    {
        $text = ['plainText' => $content['plainText'], 'type' => $content['type']];
        if (!$multipart) {
            return ['content' => $text];
        }
        $part = $text + (isset($content['partNumber']) ? ['partNumber' => $content['partNumber']] : []) + ['isFinal' => $content['isFinal'] ?? false];
        return array_filter(['part' => $part, 'sizeInBytes' => $content['sizeInBytes'] ?? $api['sizeInBytes'] ?? null,
            'totalSizeInBytes' => $api['totalSizeInBytes'] ?? null], fn ($value) => $value !== null);
    }

    /** Sends file content or a first part as an upload form: the fields in its options part, the bytes in its file part. */
    private function sendForm(array $fields, array $query, string $mime, StreamInterface $body, bool $multipart, array $request): array
    {
        [$form, $type] = UploadForm::build($fields, $mime, $body);
        return self::asset($this->session->request('POST', $this->session->project('assets'), query: $query, raw: $form,
            headers: ['Content-Type' => $type, 'X-CalmLens-Upload' => $multipart ? 'part' : 'content'], idempotent: true,
            options: $request, upload: true));
    }

    /**
     * The upload an earlier call started under the first part's key, as it is now, or null (204)
     * when none did: the first part's form and query with an empty file, from which the API never
     * starts an upload.
     */
    private function existingUpload(array $fields, array $query, string $mime, array $request): ?array
    {
        [$form, $type] = UploadForm::build($fields, $mime, Utils::streamFor(''));
        $found = $this->session->request('POST', $this->session->project('assets'), query: $query, raw: $form,
            headers: ['Content-Type' => $type, 'X-CalmLens-Upload' => 'part', 'Idempotency-Replay-Only' => 'true'],
            idempotent: true, options: $request, upload: true);
        return $found === null ? null : self::asset($found);
    }

    /**
     * Uploads `$body` in parts of `partSizeBytes` and returns the final part's asset. Part 1 goes
     * with the upload's fields; part n after it carries the Idempotency-Key `<key>:part-<n>`, so
     * each part is retried on its own. When an earlier call on this client with the caller's key
     * started an upload that didn't finish, this call first asks which parts it stored, with the
     * first part's options and an empty file (`Idempotency-Replay-Only`), and sends only the
     * missing parts; a first call sends part 1 at once, which the API replays if it already has it.
     * A part the API already has is skipped, and a final part that finds the upload completed
     * reads the asset back. Each part has its checksum, and the parts after the first go several at
     * once to an API that takes them in any order, when the HTTP client is Guzzle.
     */
    private function submitInParts(array $fields, array $query, string $mime, StreamInterface $body, array $request): array
    {
        $total = (int) $body->getSize();
        $partSize = $this->session->partSizeBytes;
        $count = intdiv($total + $partSize - 1, $partSize);
        $explicit = isset($request['idempotencyKey']);
        $key = $request['idempotencyKey'] ?? Values::uuid();
        // Each part is a window on the source, so a retry rewinds to the part's own start.
        $piece = static fn (int $number): PartStream => new PartStream($body, ($number - 1) * $partSize, min($partSize, $total - ($number - 1) * $partSize));
        $query['sizeInBytes'] = min($partSize, $total);
        $query += ['partNumber' => 1, 'isFinal' => false, 'totalSizeInBytes' => $total, 'sha256' => $piece(1)->sha256(), 'parallelParts' => true];
        try {
            $asset = $this->sendParts($fields, $query, $mime, $piece, $count, $key, $request);
        } catch (\Throwable $error) {
            if ($explicit) {
                $this->session->rememberInterruptedUpload($key);
            }
            throw $error;
        }
        $this->session->forgetInterruptedUpload($key);
        return $asset;
    }

    /** `submitInParts`' requests, from the resume check, when one is due, to the final part. */
    private function sendParts(array $fields, array $query, string $mime, \Closure $piece, int $count, string $key, array $request): array
    {
        $existing = isset($request['idempotencyKey']) && $this->session->wasInterrupted($key)
            ? $this->existingUpload($fields, $query, $mime, $request) : null;
        if ($existing !== null && $existing['upload']['status'] === 'completed') {
            return $existing;
        }
        $asset = $existing ?? $this->sendForm($fields, $query, $mime, $piece(1), true, ['idempotencyKey' => $key] + $request);
        // An API that takes parts in any order says when the upload expires; another takes them in turn.
        if (isset($asset['upload']['expiresAt']) && $asset['upload']['status'] !== 'completed') {
            return $this->sendPartsTogether($asset['id'], $piece, $count, $key, $request, $existing !== null);
        }
        $path = '/assets/' . Values::segment($asset['id']) . '/parts';
        // Part 1 is stored by now: carry on after the last part the API has.
        $received = $asset['upload']['partsReceived'] ?? null;
        // Later parts are uploadPart's requests, as onAttempt, logs and the mock name them.
        $this->session->operation = 'assets.uploadPart';
        for ($number = is_int($received) && $received >= 2 && $received < $count ? $received + 1 : 2; $number <= $count;) {
            $final = $number === $count;
            $part = $piece($number);
            try {
                $asset = self::asset($this->session->request('POST', $path,
                    query: ['partNumber' => $number, 'isFinal' => $final, 'sizeInBytes' => $part->getSize()], raw: $part,
                    headers: ['X-CalmLens-Upload' => 'part'], idempotent: true,
                    options: ['idempotencyKey' => "$key:part-$number"] + $request, upload: true));
            } catch (CalmLensException $error) {
                $expected = $error->details['expectedPartNumber'] ?? null;
                if ($error->errorCode === ErrorCodes::UPLOAD_PART_INVALID_NUMBER && is_int($expected) && $expected > $number && $expected <= $count) {
                    // The parts before `expected` arrived, but their responses were lost.
                    $number = $expected;
                    continue;
                }
                if ($final && $error->errorCode === ErrorCodes::UPLOAD_NOT_OPEN) {
                    // The final part completed the upload, but its response was lost.
                    unset($request['idempotencyKey']);
                    return self::asset($this->retrieve(['assetId' => $asset['id']], $request)->toArray());
                }
                throw $error;
            }
            $number++;
        }
        return $asset;
    }

    /**
     * Sends parts 2 to `$count` of an upload started with `parallelParts`, each with its checksum, and
     * returns the completed asset. A `$resumed` upload sends only the parts the API doesn't have. The
     * first failure stops the parts not sent yet.
     *
     * @param \Closure(int): PartStream $piece
     */
    private function sendPartsTogether(string $assetId, \Closure $piece, int $count, string $key, array $request, bool $resumed): array
    {
        $path = '/assets/' . Values::segment($assetId) . '/parts';
        $unkeyed = array_diff_key($request, ['idempotencyKey' => true]);
        $this->session->operation = 'assets.uploadPart';
        $stored = [];
        if ($resumed) {
            try {
                $stored = array_column($this->session->request('GET', $path, options: $unkeyed)['parts'] ?? [], null, 'partNumber');
            } catch (CalmLensException $error) {
                return $this->finishedUpload($assetId, $unkeyed, $error);
            }
        }
        $completed = null;
        $failures = [];
        $next = 2;
        $this->session->together(min(self::PARALLEL_PARTS, $count - 1), function () use (&$next, &$completed, &$failures, $piece, $count, $path, $key, $request, $stored): void {
            while ($failures === [] && $next <= $count) {
                $number = $next++;
                try {
                    $part = $piece($number);
                    $checksum = $part->sha256();
                    if (isset($stored[$number]) && in_array($stored[$number]['sha256'] ?? null, [null, $checksum], true)) {
                        continue;
                    }
                    $asset = self::asset($this->session->request('POST', $path,
                        query: ['partNumber' => $number, 'isFinal' => $number === $count, 'sizeInBytes' => $part->getSize(), 'sha256' => $checksum], raw: $part,
                        headers: ['X-CalmLens-Upload' => 'part'], idempotent: true,
                        options: ['idempotencyKey' => "$key:part-$number"] + $request, upload: true));
                    if ($asset['upload']['status'] === 'completed') {
                        $completed = [$asset, $this->session->lastResponse];
                    }
                } catch (\Throwable $error) {
                    $failures[] = $error;
                }
            }
        });
        if ($completed !== null) {
            [$asset, $this->session->lastResponse] = $completed;
            return $asset;
        }
        if ($failures !== []) {
            return $this->finishedUpload($assetId, $unkeyed, $failures[0]);
        }
        // Every part arrived, but the response that completed the upload was lost.
        return self::asset($this->retrieve(['assetId' => $assetId], $unkeyed)->toArray());
    }

    /** The asset of an upload that takes no more parts because it completed; otherwise throws `$error`. */
    private function finishedUpload(string $assetId, array $request, \Throwable $error): array
    {
        if ($error instanceof CalmLensException && $error->errorCode === ErrorCodes::UPLOAD_NOT_OPEN) {
            $asset = self::asset($this->retrieve(['assetId' => $assetId], $request)->toArray());
            if ($asset['upload']['status'] === 'completed') {
                return $asset;
            }
        }
        throw $error;
    }

    /**
     * Uploads the next part of a multipart upload. Whether the final part waits for the decision was
     * chosen when the upload started; pass `wait` (a boolean) to override it.
     *
     * @param array{assetId: string, part: UploadPart, wait?: bool} $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function uploadPart(array $params, array $requestOptions = []): Asset
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'assets', 'assetId');
        $part = $api['part'] ?? null;
        if (!is_array($part) || !is_int($part['partNumber'] ?? null)) {
            Values::invalid('partNumber must be an integer', ErrorCodes::UPLOAD_PART_INVALID_NUMBER);
        }
        self::checkMultipartOptions([], $part, true);
        $body = UploadBody::from($part, true);
        $query = ['partNumber' => $part['partNumber'], 'isFinal' => $part['isFinal'] ?? false, 'sizeInBytes' => $body->getSize(),
            'sha256' => $part['sha256'] ?? null];
        if (array_key_exists('wait', $api)) {
            if (!is_bool($api['wait'])) {
                Values::invalid('wait must be a boolean');
            }
            $query['wait'] = $api['wait'];
        }
        return Asset::constructFrom(self::asset($this->session->request('POST', $path . '/parts', query: $query, raw: $body,
            headers: ['X-CalmLens-Upload' => 'part'], idempotent: true, options: $request, upload: true)))->withLastResponse($this->session->lastResponse);
    }

    /**
     * Retrieves an asset until it is settled, its `classification.status` `completed` (with its
     * decision in `classification.moderation.decision`) or `failed`, and returns it. A `queued` or
     * `processing` asset is still waiting, even when a reviewer has already decided it. Each check
     * asks the API to hold its answer until the decision (`retrieve`'s `waitFor: 'decision'`) for
     * the whole seconds left, at most 30; with under a second left it checks plainly. A check held
     * its whole `waitTimeout` is followed at once; one answered pending sooner (a mock, or a proxy
     * that doesn't hold) by a wait, 0.5 seconds and then 1.5 times longer each time, at most 2
     * seconds. Throws
     * `TimeoutException` (`sdk/timeout`, with the asset's statuses in `details`) once `timeout`
     * seconds (default 60) pass without it settling; 0 checks once. A `deadlineMs` request option
     * also ends the wait, before a check that would start after it.
     *
     * @param array{assetId: string, timeout?: int|float} $params
     * @param RequestOptions $requestOptions
     * @return Asset
     */
    public function waitForDecision(array $params, array $requestOptions = []): Asset
    {
        return $this->pollAsset($params, $requestOptions, null);
    }

    /**
     * @param array{assetId: string, resource: 'rendered'|'preview'|'hls', timeout?: float|int} $params
     * @param RequestOptions $requestOptions
     */
    public function waitForDelivery(array $params, array $requestOptions = []): Asset
    {
        $resource = $params['resource'] ?? null;
        if (!in_array($resource, ['rendered', 'preview', 'hls'], true)) {
            Values::invalid('Choose rendered, preview or hls');
        }
        unset($params['resource']);
        return $this->pollAsset($params, $requestOptions, $resource);
    }

    /**
     * @param CreateAssetOptions $params
     * @param RequestOptions $requestOptions
     */
    public function createVersion(array $params, array $requestOptions = []): Asset
    {
        if (($params['externalId'] ?? '') === '') {
            Values::invalid('An external ID is required');
        }
        $params['overwrite'] = true;
        return $this->create($params, $requestOptions);
    }

    /**
     * @param array<string, mixed> $params
     * @param RequestOptions $requestOptions
     */
    private function pollAsset(array $params, array $requestOptions, ?string $resource): Asset
    {
        $options = $params;
        $timeout = $options['timeout'] ?? self::DEFAULT_DECISION_TIMEOUT;
        if ((!is_int($timeout) && !is_float($timeout)) || !is_finite((float) $timeout) || $timeout < 0) {
            Values::invalid('timeout must be a non-negative number');
        }
        Values::knownOptions($options, 'assets.waitForDecision');
        unset($options['timeout']);
        Values::segment($options['assetId'] ?? null);
        $started = ($this->session->clock)();
        $deadline = $started + $timeout;
        $delay = self::DECISION_FIRST_INTERVAL;
        [$api, $request] = $this->split($options, 'retrieve', $requestOptions);
        $path = $this->path($api, 'assets', 'assetId');
        $call = $request[Session::DEADLINE] ?? null;
        $classification = [];
        $status = null;
        do {
            // Each check asks the API to hold its answer for the whole seconds left, at most
            // DECISION_WAIT_MAX; with under a second left, a plain check.
            $left = min($deadline, $call instanceof CallDeadline ? $call->at : INF) - ($this->session->clock)();
            $hold = $timeout > 0 && $left >= 1 ? (int) min(self::DECISION_WAIT_MAX, floor($left)) : null;
            $checked = ($this->session->clock)();
            try {
                $asset = $this->session->request('GET', $path, $hold === null ? [] : ['waitFor' => 'decision', 'waitTimeout' => $hold],
                    options: $request, deadline: $timeout > 0 ? $deadline : null, holdSeconds: $hold);
            } catch (CalmLensException $error) {
                if ($error->errorCode !== 'sdk/timeout' || $timeout == 0 || ($this->session->clock)() < $deadline) {
                    throw $error;
                }
                break;
            }
            $remaining = $deadline - ($this->session->clock)();
            if ($timeout > 0 && $remaining <= 0) {
                break;
            }
            $classification = $asset['classification'] ?? [];
            $status = $classification['moderation']['decision'] ?? null;
            if ($resource !== null) {
                $content = $asset['content'];
                $stream = $content['hls']['status'] ?? null;
                if ($classification['status'] === 'failed' || $content['status'] === 'removed'
                    || in_array($status, ['blocked', 'purged'], true) || ($resource === 'hls' && $stream === 'unavailable')) {
                    throw CalmLensException::create(ErrorCodes::ASSET_CONTENT_UNAVAILABLE, 'Requested asset resource is unavailable');
                }
                if ($resource === 'hls' ? $stream === 'ready' : isset($content[$resource])) {
                    return $this->model(Asset::class, $asset);
                }
            } elseif (in_array($classification['status'] ?? null, ['completed', 'failed'], true)) {
                return $this->model(Asset::class, $asset);
            }
            if ($remaining <= 0) {
                break;
            }
            // A check the API held for its whole waitTimeout is followed at once; one answered
            // pending sooner, after a wait.
            $held = $hold !== null && ($this->session->clock)() - $checked >= $hold;
            $wait = $held ? 0 : min($delay, $remaining);
            // The next check must start before the call's deadline, too.
            if ($call instanceof CallDeadline && ($this->session->clock)() + $wait >= $call->at) {
                break;
            }
            if ($held) {
                continue;
            }
            ($this->session->sleep)($wait);
            $delay = min($delay * self::DECISION_INTERVAL_FACTOR, self::DECISION_MAX_INTERVAL);
        } while (true);
        $waited = round(($this->session->clock)() - $started, 3);
        throw CalmLensException::create('sdk/timeout', "Asset {$options['assetId']} had no moderation decision after {$waited}s",
            details: ['assetId' => $options['assetId'], 'classificationStatus' => $classification['status'] ?? null, 'moderationDecision' => $status]);
    }

    /** An upload's response must be an asset with its statuses. */
    private static function asset(mixed $data): array
    {
        if (!is_array($data) || !is_string($data['id'] ?? null) || $data['id'] === ''
            || !is_string($data['upload']['status'] ?? null) || !is_string($data['classification']['status'] ?? null)
            || !is_array($data['classification']['moderation'] ?? null)
            || !array_key_exists('decision', $data['classification']['moderation'])
            || ($data['classification']['moderation']['decision'] !== null
                && !is_string($data['classification']['moderation']['decision']))) {
            throw CalmLensException::create('sdk/invalid-response', 'Expected an asset response', 200);
        }
        return $data;
    }

    /**
     * Empty PHP `[]` encodes as a JSON array; convert an empty metadata map to `{}` while keeping
     * non-empty lists (such as `['source']`) as arrays for server validation.
     *
     * @param array<string, mixed> $payload
     * @return array<string, mixed>
     */
    private static function withMetadataObject(array $payload): array
    {
        if (array_key_exists('metadata', $payload) && $payload['metadata'] === []) {
            $payload['metadata'] = new \stdClass();
        }
        return $payload;
    }
}
