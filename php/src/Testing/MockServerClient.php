<?php

declare(strict_types=1);

namespace CalmLens\Testing;

use CalmLens\Assets;
use CalmLens\CalmLensException;
use CalmLens\Cdn;
use CalmLens\ClientTokens;
use CalmLens\ErrorCodes;
use CalmLens\Internal\AssetGrantSigner;
use CalmLens\Internal\FileTypes;
use CalmLens\Internal\Session;
use CalmLens\Internal\Transforms;
use CalmLens\Internal\UploadForm;
use CalmLens\Internal\UploadMimeTypes;
use CalmLens\Internal\Values;
use CalmLens\Model\Asset;
use CalmLens\Model\ClientToken;
use CalmLens\Model\Event;
use CalmLens\Model\SignedAssetUrl;
use CalmLens\SdkErrorCodes;
use CalmLens\ServerClient;
use CalmLens\Webhooks;
use GuzzleHttp\Psr7\Response;
use GuzzleHttp\Psr7\ServerRequest;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Log\LoggerInterface;

/**
 * An offline CalmLens for tests. Calls run the real client's validation, encoding, retries and
 * error handling, then reach an in-memory stand-in for the API and CDN instead of the network.
 *
 * The stand-in is stateful: uploads (including multipart uploads) create assets you can
 * retrieve, list, search, update, move and delete; folders, authors, hash lists, policies, lenses, uploaders,
 * project settings, metadata fields, idempotency keys
 * the human review queue and the events feed behave like the API's (a decided image matches hash list entries
 * taken from the same bytes: see `matchHashLists`); URL uploads fetch only what `serveUrl` registered; the
 * CDN serves stored bytes and placeholders; and errors use
 * the API's codes, statuses, `X-Request-Id` header and body shape (schema errors are
 * `validation/invalid-request`, listing each field's `path`, `message` and issue `code`, such as
 * `validation/too-big`, in `details.issues`, with the API's wording for the operation). It does not classify content: the
 * `moderate` callable decides each asset the mock moderates (see the constructor), and
 * `completeProcessing` finishes a queued one. A decided asset gets the decision's full report.
 * Content retention follows upload, uploader and project settings; when disabled, content is removed once
 * classification completes, as in the API. A `purged` decision removes the content with reason
 * `policy`; a reviewer's purge (`decide`) with reason `requested`. Like the API, an asset whose
 * content is held reports its `content.rendered` file and `content.preview` (see `rendering`), a
 * decided one's preview with a ThumbHash for its placeholder, and both go with its content or
 * while a safety hold is on. Like the API, a completed upload adds
 * `asset.uploaded`, then `asset.classified` and the automated `asset.<status>` once decided, or
 * `asset.failed`; deleting an asset adds `asset.trashed` (it goes into the trash, unless the project's
 * `trashRetentionDays` is 0) or `asset.deleted` (for good, with `permanent`), restoring it `asset.restored`, and
 * removing its content and retrying it `asset.content-removed` and `asset.retried`. Like the API, a
 * trashed asset acts as deleted (`asset/not-found`) except to retrieving it with `includeTrashed`,
 * listing the trash, restoring it and deleting it for good with `permanent`, which need `assets:trash`
 * (deleting for good wherever the asset is) when the mock's key has grants; the test controls here, such as `decide`, still reach it. An `overwrite` upload
 * approved takes over its external ID from the asset holding it, which records `asset.replaced`. Every event names its `actor`: the mock API key
 * (`['type' => 'api-key', 'id' => MockServerClient::API_KEY_ID]`) for what the client does,
 * `automated` moderation for the pipeline's decisions, and a `user` for `decide`. The project starts on the organisation's own
 * General preset policy, `live`; the mock's presets have one release (version 1), every category at its default action with no rules, and policies never decide uploads.
 *
 * Like the CDN, an asset whose content was removed answers every resource but `info` as an unknown
 * asset does, 404 `asset/not-found`, and so does a private asset requested with neither the API key
 * nor a grant from `cdn->signAssetUrl`, whatever its state; `fetchCdn` loads a URL without the key,
 * as a browser would. Like the CDN, a grant counts only when the client's API key signed it for the
 * mock's project, it hasn't expired (by the mock's clock, which the client signs by) and isn't
 * more than 24 hours and a minute ahead (403 `signed-url/invalid` or `signed-url/expired`), and
 * the key may share the asset's folder (`assets:share`, checked after the asset is found, else 403
 * `signed-url/signer-cannot-share`; the default key may share any asset). A private asset's placeholder and
 * `info` also require a grant or download permission; a public asset's placeholder is served whatever its decision. Otherwise a safety hold refuses every resource, the placeholder
 * included, with 403 `asset/not-available`. Then it checks delivery: blocked, purged and failed
 * assets, and assets still uploading, return 403 `asset/not-available`. Then access: an age-restricted asset requested without
 * `'viewerClaims' => ['ageConfirmed' => true]` returns 403 `viewer/age-confirmation-required`, and
 * a private asset requested with the API key needs an `assets:download` grant for its folder (403
 * `auth/permission-denied`). Then whether the asset has the resource (404
 * `asset/no-rendered-version`), and lenses and transforms only on a still image: the preview, or a
 * rendered image. The mock converts nothing: an upload stands in for its rendered file and an
 * image's preview, and the placeholder PNG for a website screenshot, document page or audio
 * waveform. The default
 * key has no download grant, like a real key without `assets:download`; pass an `apiKey` from
 * `createApiKey()`, or call `setApiKeyGrants()`, to grant downloads or limit sharing.
 *
 * An API-key upload naming an `uploaderId` applies the uploader from `uploaders->ensure`, as
 * the API does: it gives the folder and visibility, which the upload can't change, and the
 * processing options unless the upload sets its own, and refuses types and sizes it doesn't accept.
 * An upload from a project without a folder of its own goes into the project's `defaultFolderId`.
 *
 * Waits (retry backoff and `assets->waitForDecision`) take no real time: they advance a virtual
 * clock, so a decision that never comes times out at once.
 *
 * `failNextRequest` failures come first (for any request, or the next to one operation), then
 * enqueued responses and exceptions in order, before the stand-in answers. Each failure fails one
 * request, so a client retry takes the next failure or reaches the stand-in.
 */
final class MockServerClient
{
    /** What `decide` accepts: a reviewer's decision. */
    public const DECISIONS = ['allowed', 'limited', 'age-restricted', 'blocked', 'purged'];
    private const DECISION_REASONS = ['fake', 'off-topic', 'duplicate', 'misleading', 'legal', 'other'];
    /** The ThumbHash the mock gives every processed asset's preview, standing in for one computed from its pixels. */
    public const THUMBHASH = '1QcSHQRnh493V4dIh4eXh1h4kJUI';
    /** Audio and video formats browsers play as uploaded, so the API serves them as stored. */
    /** How far ahead of the longest token lifetime a client token's expiry may be, for clock skew. */
    private const CLIENT_TOKEN_CLOCK_SKEW_MS = 60_000;
    private const BROWSER_SAFE_MEDIA_FORMATS = ['video/mp4', 'audio/mpeg', 'audio/aac', 'audio/mp4', 'audio/x-m4a', 'audio/ogg'];
    /** Spreadsheets, which have no rendered file or preview. */
    private const SPREADSHEET_MIME_TYPES = ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-excel.sheet.macroenabled.12', 'application/vnd.ms-excel', 'application/vnd.oasis.opendocument.spreadsheet'];
    /** Removing or withholding content removes its rendered file, stream, captions and preview, as the API does. */
    private const NO_RENDERING = ['rendered' => null, 'hls' => null, 'captions' => null, 'preview' => null];
    /** The size of the waveform the API makes as an audio asset's preview. */
    private const WAVEFORM_SIZE = ['width' => 1200, 'height' => 300];
    /** The resources an asset's CDN path names. */
    private const PATH_RESOURCES = ['original', 'rendered', 'preview', 'hls', 'captions', 'embed', 'placeholder', 'info'];
    /** The longest a signed asset URL and a client token may last, in seconds, as the CDN and API allow. */
    private const SIGNED_URL_MAX_EXPIRES_IN = 86400;
    private const CLIENT_TOKEN_MAX_EXPIRES_IN = 3600;
    /** The ISO 3166-1 alpha-2 countries a viewer's region can be, as the CDN reads claims. EU is not a viewer country. */
    private const VIEWER_COUNTRIES = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW';
    /** The largest uploads, in bytes, as the API's plan limits allow (with billing set up). */
    private const MAX_DIRECT_IMAGE_BYTES = 10 * 1024 * 1024;
    private const MAX_MULTIPART_IMAGE_BYTES = 20 * 1024 * 1024;
    private const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
    private const MAX_LONG_MEDIA_BYTES = 2 * 1024 * 1024 * 1024;
    private const MAX_PDF_BYTES = 2000 * 1024 * 1024;
    private const MAX_OTHER_DOCUMENT_BYTES = 50 * 1024 * 1024;
    private const MAX_FILE_BYTES = 5000 * 1024 * 1024;
    /** How strict each decision status is, for regional outcomes. */
    private const STATUS_RANK = ['allowed' => 0, 'limited' => 1, 'age-restricted' => 2, 'blocked' => 3, 'purged' => 4];

    /** The page the mock serves at `/embed`, standing in for the CDN's embed page. */
    private const EMBED_HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Embed</title></head><body></body></html>';
    private const MIB = 1024 * 1024;
    /** The most earlier posts a reply's context may reference. */
    private const CONTEXT_MAX_ITEMS = 20;
    /** The most recent earlier posts CalmLens uses. */
    private const CONTEXT_USED_ITEMS = 10;
    private const CONTEXT_MAX_DESCRIPTION = 1_000;
    /** The most characters (Unicode code points) of earlier posts CalmLens uses. */
    private const CONTEXT_USED_CHARACTERS = 8000;
    /** The most characters of one earlier post's text CalmLens reads. */
    private const CONTEXT_MAX_ITEM_CHARACTERS = 2000;
    /** Like the API: an upload has at most this many parts. */
    private const MAX_UPLOAD_PARTS = 10000;
    /** Like the API (MAX_BUNDLE_SUB_ASSETS): a bundle takes at most this many sub-assets. */
    private const MAX_BUNDLE_SUB_ASSETS = 20;
    /** Like the API (BUNDLE_OPEN_MS): how long a bundle stays open, in milliseconds. The mock never expires one. */
    private const BUNDLE_OPEN_MS = 3_600_000;
    /** How long an unfinished multipart upload takes parts, in milliseconds. The mock reports it, but keeps uploads open. */
    private const UPLOAD_EXPIRY_MS = 7 * 24 * 3_600_000;
    /** The fields a bundle's sub-asset may not set, in the order the API checks them. */
    private const BUNDLE_SUB_ASSET_REFUSED_FIELDS = ['externalId', 'overwrite', 'returnExisting', 'folderId', 'folder', 'visibility', 'policyId'];
    /** Like the API (MAX_FOLDER_PATH_DEPTH): an upload's `folder` path has at most this many names. */
    private const MAX_FOLDER_PATH_DEPTH = 10;
    /** An asset ID as the API's schema accepts it: `asset_` and 20 base62 characters. */
    private const ASSET_ID_PATTERN = '/^asset_[0-9A-Za-z]{20}$/D';
    /** A folder ID as the API's schema accepts it: `fldr_` and 20 base62 characters. */
    private const FOLDER_ID_PATTERN = '/^fldr_[0-9A-Za-z]{20}$/D';
    /**
     * The ID of every mock API key: the `id` of the `actor` of the events its requests record and of
     * the `actor` of its `assets->decide` history entries, where CalmLens gives your key's own ID.
     */
    public const API_KEY_ID = 'key_mock0000000000000000';
    /** The actor of the events and reviews the mock's API key causes. */
    public const API_KEY_ACTOR = ['type' => 'api-key', 'id' => self::API_KEY_ID];
    /**
     * How decision and review events name the mock API key as the reviewer (`reviewer-name`), as
     * CalmLens names a key without a name. Mock keys have none, so its history actor's `name` is null.
     */
    public const API_KEY_REVIEWER_NAME = 'An API key';
    /** The longest reporter reference a report can carry. */
    private const MAX_REPORTER_ID_LENGTH = 256;
    /** The actor of a reviewer's decision through the `decide` test hook. */
    public const REVIEWER_ACTOR = ['type' => 'user', 'id' => null];
    /** The actor of the pipeline's moderation events. */
    public const AUTOMATED_ACTOR = ['type' => 'automated', 'id' => null];
    /** An event type's shape (`resource.action`), as the mock checks `types` without the catalog. */
    private const EVENT_TYPE_PATTERN = '/^[a-z][a-z-]*\.[a-z][a-z-]*$/D';
    /** The client methods `failNextRequest` and `failRequests` can target. */
    public const OPERATIONS = ['assets.list', 'assets.each', 'assets.search', 'assets.retrieve', 'assets.retrieveByExternalId',
        'assets.waitForDecision', 'assets.update',
        'assets.listChildren', 'assets.eachChild', 'assets.findSimilar', 'assets.listTimeline', 'assets.eachTimelineSegment', 'assets.create', 'assets.classify',
        'assets.uploadPart', 'assets.move', 'assets.classifyFeatures', 'assets.retry', 'assets.completeBundle', 'assets.decide', 'assets.requestReview', 'assets.removeContent', 'assets.delete',
        'assets.restore', 'assets.rollback', 'assets.listVersions', 'assets.eachVersion', 'assets.batch', 'text.classify', 'cdn.serve', 'cdn.getAssetInfo', 'events.list', 'events.retrieveAsset', 'folders.list', 'folders.each',
        'folders.retrieve', 'folders.create', 'folders.update', 'folders.delete', 'folders.move', 'authors.list',
        'authors.retrieve', 'authors.listSignals', 'authors.update', 'authors.delete', 'authors.export', 'authors.deleteAvatar', 'authors.updateProfile', 'authors.endSessions',
        'discussions.import', 'domains.list', 'domains.each', 'domains.create', 'domains.retrieve',
        'domains.update', 'domains.delete',
        'sharedPages.list', 'sharedPages.each', 'sharedPages.create', 'sharedPages.retrieve', 'sharedPages.update', 'sharedPages.delete',
        'threads.list', 'threads.each', 'threads.retrieve', 'threads.create',
        'threads.update', 'threads.delete', 'posts.list', 'posts.each', 'posts.retrieve', 'posts.update', 'posts.decide', 'hashLists.list', 'hashLists.each',
        'hashLists.retrieve', 'hashLists.create', 'hashLists.update', 'hashLists.delete', 'hashLists.listEntries', 'hashLists.eachEntry',
        'hashLists.addEntry', 'hashLists.removeEntry', 'policies.list', 'policies.each', 'policies.retrieve', 'policies.create',
        'policies.update', 'policies.reset', 'policies.upgrade', 'policies.setAutomaticUpdates', 'policies.delete',
        'policies.retrieveAssigned', 'policies.assign', 'lenses.list', 'lenses.each', 'lenses.create', 'lenses.retrieve',
        'lenses.update', 'lenses.delete', 'lenses.ensure', 'uploaders.list', 'uploaders.each',
        'uploaders.retrieve', 'uploaders.create', 'uploaders.update', 'uploaders.ensure', 'uploaders.delete',
        'projects.retrieveSettings', 'projects.replaceSettings', 'projects.updateSettings', 'projects.retrieveUsage',
        'metadataFields.list', 'metadataFields.retrieve', 'metadataFields.create', 'metadataFields.update', 'metadataFields.ensure', 'metadataFields.delete'];
    private const ACTIVE_CONTENT_TYPES = ['image/svg+xml', 'application/xhtml+xml', 'text/html', 'application/xml', 'text/xml'];
    /** Content types a URL upload stores nothing for: the URL is a web page, a `website` asset. */
    private const WEBSITE_TYPES = ['text/html', 'application/xhtml+xml'];
    /** Hashes with a lower PDQ quality never match, like the API's. */
    private const HASH_MATCH_MIN_QUALITY = 50;
    /** Hashes this many bits apart or fewer match, like the API's. */
    private const HASH_MATCH_MAX_DISTANCE = 31;
    /** A block list blocks only matches this close, and flags looser ones, like the API. */
    private const HASH_BLOCK_MAX_DISTANCE = 16;
    /** The most hash list matches an asset records, like the API. */
    private const MAX_RECORDED_HASH_MATCHES = 10;
    /** The statuses an author can have, like the API's. */
    private const AUTHOR_STATUSES = ['active', 'watched', 'suspended', 'banned'];
    /** The fields an author update takes, like the API's strict schema. */
    private const AUTHOR_UPDATE_KEYS = ['status', 'statusUntil', 'reason', 'revision'];
    /** The fields `PATCH /assets/:assetId` takes (PATCH_ASSET_BODY_SCHEMA, which is strict). */
    private const ASSET_UPDATE_KEYS = ['name', 'externalId', 'externalUrl', 'metadata', 'tags', 'autoTags', 'altText', 'visibility'];
    /** The longest reason an author update takes, trimmed, like the API's schema. */
    private const AUTHOR_REASON_MAX_LENGTH = 500;
    /** The longest review request note, like the API's schema. */
    private const MAX_NOTE_LENGTH = 1499;

    /** @var array<string, array> Assets by ID, with the API's field names. Change them to arrange a test. */
    public array $assets = [];
    /** @var array<string, array{type: string, bytes: string}> Stored content by asset ID. */
    public array $content = [];
    /** @var array<string, array> Folders by ID. */
    public array $folders = [];
    /**
     * @var array<string, array> Authors by author ID, as uploads naming an `authorId` record them:
     *   the API's fields but `strikes`, `lastStrikeAt` and `firstSeenAt`, with the author ID as `id`
     *   and the record's start as `createdAt`. Strikes are counted from `assets` when read.
     */
    public array $authors = [];
    /** @var array<string, array> Custom domains by ID, oldest first, as the API returns them. */
    public array $domains = [];
    /** @var array<string, array> Shared pages by ID, oldest first: the API's fields but `status`, worked out when read. */
    public array $sharedPages = [];
    /** @var array<string, array> Discussion threads by ID, oldest first: the API's fields but `postCount`, counted when read. */
    public array $threads = [];
    /**
     * @var array<string, array> Discussion posts by ID, oldest first: the API's fields but `author`,
     *   `replyCount` and `assetId`, with `authorId`, the source `importId` and `updatedAt`.
     */
    public array $posts = [];
    /** @var array<string, array> Hash lists by ID, oldest first. */
    public array $hashLists = [];
    /** @var array<string, array> Hash list entries by ID, oldest first. */
    public array $hashListEntries = [];
    /** @var list<array> The events feed, oldest first. */
    public array $events = [];
    /**
     * @var array<string, int> Each asset's latest `resource.sequence`, which the API keeps on the
     *   asset row. It is the only place the mock keeps it: every asset leaving the mock gets it as
     *   its `sequence` (see `published`), so stored assets never need it.
     */
    private array $assetEventSequences = [];
    /** @var array<string, array> Lenses by identifier. */
    public array $lenses = [];
    /** @var array<string, array> Uploaders by key, oldest first. */
    public array $uploaders = [];
    /** The revision the project settings and metadata fields share. */
    private int $settingsRevision = 1;
    /** The settings last saved, without the defaults `toProjectSettings` fills in. */
    private array $projectSettingsValues = [];
    /** @var list<array> The project's metadata field definitions, in order. */
    private array $metadataFieldList = [];

    private ServerClient $client;
    private array $queue = [];
    /**
     * @var list<array{failure: string|\Throwable, operation: ?string, remaining: int|float, details: array, retryAfter: ?int}>
     *   Queued failures, oldest first: each fails `remaining` more requests (INF for `failRequests`).
     */
    private array $failures = [];
    /** @var array<string, array{type: string, bytes: string}> Each served URL's content, by its normalized URL (see `serveUrl`). */
    private array $servedUrls = [];
    /** @var array<string, array{hash: string, quality: int}> each image's hash `setPerceptualHash` declared, by its bytes */
    private array $perceptualHashes = [];
    /** @var array<string, array> The review the queue holds for each asset waiting for one, by asset ID. */
    private array $pendingReviews = [];
    /** @var array<string, array> The reviews of assets reported before their decision, which join the queue once it lands. */
    private array $earlyReports = [];
    /** @var array<string, true> Assets whose early report joined the queue with the decision being recorded. */
    private array $joinedReports = [];
    /** @var list<RecordedRequest> */
    private array $history = [];
    /** @var array<string, array{0: string, 1: int, 2: string}> Saved responses by idempotency key. */
    private array $idempotent = [];
    /**
     * @var array<string, array{queue: bool, total: ?int, totalSha256: ?string, partSize: ?int, parts: array<int, array{bytes: string, sha256: ?string}>}>
     *     Open multipart uploads: what their start declared (`partSize` for one started with `parallelParts`), and their parts.
     */
    private array $uploads = [];
    /** The processing options each asset was uploaded with, which the API keeps but doesn't return. */
    private array $processingOptions = [];
    /** @var ?list<mixed> The client's key's grants; null for the default mock key, which may share any asset. */
    private ?array $grants;
    /** The client's API key: a CDN request without it, as `fetchCdn` sends, has no grants. */
    private string $apiKey;
    /** @var array<string, true> the nonces of single-use client tokens a browser upload used */
    private array $usedClientTokens = [];
    /** Sends a CDN request through the mock without the API key, for `fetchCdn`. */
    private MockHttpClient $browser;
    private float $elapsed = 0.0;
    private int $requestCount = 0;
    /** Every API cursor list returns this many items unless `pageSize` says otherwise. */
    private const DEFAULT_PAGE_SIZE = 50;
    private const MAX_PAGE_SIZE = 100;
    /** The status of the response being answered: 200, 201 for a new folder, hash list, entry or policy, or 202 for a queued batch. */
    private int $status = 200;
    private \Closure $now;
    private \Closure $createId;
    private \Closure $moderate;
    /** Finishes processing queued uploads before answering each request (the `completeProcessing` option). */
    private bool $completesProcessing;
    private string $baseUrl;
    private string $cdnBaseUrl;

    /**
     * @param ?callable(MockModerationInput): (string|MockDecision) $moderate decides each asset the
     *   mock moderates: uploads (`assets->create`, `assets->classify`, `text->classify` and final
     *   parts), retries and `completeProcessing` without a decision. It receives the stored
     *   asset with its content, the trigger and whether the work is queued (`wait=false`, and always
     *   for audio, video, documents, websites and plain text over 4 MiB), and returns a status
     *   from `MockDecision::STATUSES` or a `MockDecision`. `pending` leaves the asset processing and
     *   `failed` fails it with `failureReason` `processing-error`, retryable. By default queued work
     *   stays `pending` until `completeProcessing`, which allows it, and everything else is `allowed`.
     * @param ?string $apiKey the client's API key. Its grants, from `createApiKey()`, decide CDN
     *   downloads of private and age-restricted content; the default key has none.
     * @param ?callable $createId receives the prefix of the new object's ID (`asset`, `fldr`, `hl`,
     *   `hle`, `pol`, `lens`, `upl`, `dom`, `cthr`, `cmt`, `cmtr`, `evt`, `rev`, `batch` or `dlv` for a webhook delivery) and returns the ID; by default, like the API, the prefix, `_`
     *   and 20 random base62 characters, such as `asset_e5Gm2Rk8XqT3wLp9VbN4`.
     * @param int $maxRetries retries for the mock's client; 0 by default so enqueued failures surface.
     * @param int $maxResponseBytes the largest response body the mock's client reads, as for `ServerClient`.
     * @param int|float|null $uploadTimeout the mock's client's binary upload timeout, as for `ServerClient`.
     * @param int $partSizeBytes content larger than this is uploaded in parts, as for `ServerClient`.
     * @param ?LoggerInterface $logger the mock's client's PSR-3 logger, as for `ServerClient`.
     * @param ?\Closure $onAttempt called after each of the mock's client's request attempts with the
     *   same event and operation names as `ServerClient`'s, so tests can check a request log offline;
     *   API responses carry `Server-Timing`, so `serverTiming` and `clientOverheadMs` are set as
     *   for live requests, with the time the in-memory API took as the server's total.
     * @param bool $completeProcessing true: before answering each request, the mock finishes
     *   processing every uploaded asset still processing, as `completeProcessing` would without a
     *   decision, so `waitForDecision` and polling see its decision without a call to
     *   `completeProcessing`. The upload itself still answers `processing`.
     */
    public function __construct(
        public readonly string $projectId = 'project-1',
        ?callable $moderate = null,
        ?callable $now = null,
        ?callable $createId = null,
        string $baseUrl = 'https://api.calmlens.invalid/v1',
        string $cdnBaseUrl = 'https://cdn.calmlens.invalid/v1',
        #[\SensitiveParameter] ?string $apiKey = null,
        int $maxRetries = 0,
        int|float $maxResponseBytes = ServerClient::DEFAULT_MAX_RESPONSE_BYTES,
        int|float|null $uploadTimeout = ServerClient::DEFAULT_UPLOAD_TIMEOUT,
        int|float $partSizeBytes = ServerClient::DEFAULT_PART_SIZE_BYTES,
        ?LoggerInterface $logger = null,
        ?\Closure $onAttempt = null,
        bool $completeProcessing = false,
    ) {
        $this->completesProcessing = $completeProcessing;
        $this->moderate = \Closure::fromCallable($moderate
            ?? fn (MockModerationInput $input): string => $input->queued && $input->trigger !== MockModerationInput::COMPLETE ? 'pending' : 'allowed');
        $last = 0;
        // The default clock moves on by at least a millisecond per reading, so assets created in a
        // row have increasing createdAt and orderings never depend on random IDs.
        $this->now = \Closure::fromCallable($now ?? function () use (&$last): int {
            return $last = max((int) floor(microtime(true) * 1000), $last + 1);
        });
        $this->createId = \Closure::fromCallable($createId ?? fn (string $prefix): string => Values::id($prefix));
        $this->grants = $apiKey === null ? null : self::grantsOf($apiKey);
        $this->apiKey = $apiKey ?? 'mock-key';
        $this->browser = new MockHttpClient(fn (RequestInterface $request): ResponseInterface => $this->handle($request));
        $this->client = new ServerClient($apiKey ?? 'mock-key', $projectId, $baseUrl, $cdnBaseUrl, maxRetries: $maxRetries,
            httpClient: $this->browser, maxResponseBytes: $maxResponseBytes,
            uploadTimeout: $uploadTimeout, partSizeBytes: $partSizeBytes, logger: $logger, onAttempt: $onAttempt);
        $session = (fn (): Session => $this->session)->call($this->client);
        $session->sleep = function (float $seconds): void { $this->elapsed += $seconds; };
        $session->clock = fn (): float => $this->elapsed;
        // URLs the client signs expire by the mock's clock, as its CDN checks them.
        $session->wallClock = fn (): int => ($this->now)();
        $this->baseUrl = rtrim($baseUrl, '/');
        $this->cdnBaseUrl = rtrim($cdnBaseUrl, '/');
    }

    public function __debugInfo(): array { return ['projectId' => $this->projectId]; }

    public function client(): ServerClient { return $this->client; }

    /**
     * A fake API key carrying grants, such as
     * `[['actions' => ['assets:download', 'assets:trash'], 'folderId' => null, 'includeSubfolders' => true]]`.
     * The mock checks `assets:download` and `assets:share` for the CDN and `assets:trash` for the
     * trash; a key without grants holds every permission.
     * A `folderId` limits a grant to that folder (and, with `includeSubfolders`, its subfolders).
     */
    public static function createApiKey(array $grants = []): string
    {
        return 'sk_test_' . rtrim(strtr(base64_encode(Values::json($grants)), '+/', '-_'), '=');
    }

    /**
     * Replaces the mock API key's grants (the `createApiKey()` shape), as editing the key in the
     * portal would: later requests, such as `cdn->serve`, use them. The key itself stays the same,
     * so idempotency keys it used still replay.
     */
    public function setApiKeyGrants(array $grants): self
    {
        $this->grants = self::grantsOf(self::createApiKey($grants));
        return $this;
    }

    /**
     * Signs a client token like `clientTokens->sign`, with the same validation, at a fixed clock
     * (`now`, epoch milliseconds) and `nonce`, so tests can compare exact tokens.
     *
     * @param array{
     *     projectId: string,
     *     read?: bool|array{folderId?: ?string, accept?: ?string, includeUnavailable?: ?bool},
     *     upload?: array{uploaderId: string, singleUse?: ?bool, externalId?: ?string, parentId?: ?string},
     *     author?: array{id: string, name?: ?string, avatarUrl?: ?string, email?: ?string, ageConfirmed?: bool},
     *     expiresIn?: int,
     *     skipHumanCheck?: bool,
     *     update?: bool,
     *     delete?: bool,
     * } $options
     */
    public static function signClientToken(#[\SensitiveParameter] string $apiKey, array $options, int $now, ?string $nonce = null): ClientToken
    {
        return \CalmLens\Internal\ClientTokenSigner::sign($apiKey, $options, $now, $nonce ?? Values::uuid());
    }

    /**
     * Simulates a browser uploading through an uploader, as CalmLens receives it at `POST
     * /uploaders/:id/assets`: the uploader (made with `uploaders->ensure`) must be on, its project
     * must accept the page's `origin` (a project without origins accepts any), its `token` must be a
     * `clct_…` client token this client's API key signed for the uploader (`clientTokens->sign`) and
     * still good, and an uploader that needs a token refuses an upload without one. Single-use tokens
     * upload one asset, under the external ID and author ID it was signed for. The asset then goes
     * through the uploader (its folder, visibility, content types, size and processing options) and is
     * processed like any upload, with its `asset.uploaded` event. It isn't one of `requests()`. A
     * refused upload throws the API's error, such as `client-token/required`, `client-token/invalid`,
     * `client-token/expired`, `client-token/used` or `uploader/origin-not-allowed`. Like CalmLens,
     * the upload waits for its decision unless `queue` is true, which returns as soon as it is stored,
     * with its decision pending, as an upload sent with `?wait=false` does.
     *
     * @param array{name: string, data: string, type: string, token?: ?string, origin?: ?string, queue?: bool} $upload
     *     the file's name, bytes and content type, and, as the page sends them, the client token and the page's origin
     */
    public function receiveBrowserUpload(string $uploaderId, array $upload): Asset
    {
        $uploader = $this->uploader($uploaderId);
        $settings = $this->toProjectSettings()['settings'];
        $origin = $upload['origin'] ?? null;
        if ($origin === null ? !$settings['nativeApps'] : (!$settings['allowUploadsFromAnyOrigin'] && !self::originAllowed($settings['origins'], $origin))) {
            self::fail(ErrorCodes::UPLOADER_ORIGIN_NOT_ALLOWED, null, 'This page may not upload through this uploader.');
        }
        $token = $upload['token'] ?? null;
        if ($uploader['access'] === 'token' && $token === null) {
            self::fail('client-token/required', 401, 'This uploader needs a client token.');
        }
        $claims = $token === null ? null : $this->verifyClientUploadToken($token, $uploaderId);
        $uploadClaims = is_array($claims['u'] ?? null) ? $claims['u'] : null;
        $authorClaims = is_array($claims['a'] ?? null) ? $claims['a'] : null;
        $nonce = null;
        if ($uploadClaims !== null && array_key_exists('n', $uploadClaims)) {
            if (!is_string($uploadClaims['n']) || $uploadClaims['n'] === '') {
                self::fail('client-token/invalid', 401, 'This client token is not valid.');
            }
            $nonce = $uploadClaims['n'];
            if (isset($this->usedClientTokens[$nonce])) {
                self::fail('client-token/used', 409, 'This client token was already used.');
            }
        }
        $options = ['name' => $upload['name'], 'uploaderId' => $uploaderId, 'contentType' => $upload['type']];
        if (is_string($uploadClaims['x'] ?? null)) {
            $options['externalId'] = $uploadClaims['x'];
        }
        if (is_string($authorClaims['u'] ?? null)) {
            $options['authorId'] = $authorClaims['u'];
        }
        // Like the API, the sub-asset of a bundle the server signed into the token.
        if (is_string($uploadClaims['p'] ?? null)) {
            $options['parentId'] = $uploadClaims['p'];
        }
        if (is_string($uploadClaims['y'] ?? null)) {
            $options['policyId'] = $uploadClaims['y'];
        }
        if ($nonce !== null) {
            $this->usedClientTokens[$nonce] = true;
        }
        try {
            $asset = $this->createAsset($options, (bool) ($upload['queue'] ?? false), $upload['data'], false);
        } catch (CalmLensException $refused) {
            // Like the API, a refused upload frees its token again.
            if ($nonce !== null) {
                unset($this->usedClientTokens[$nonce]);
            }
            throw $refused;
        }
        return Asset::constructFrom($this->published($asset));
    }

    /**
     * Whether `$origin` is one of a project's origins, as the API matches them: exactly, or on any port
     * (or none) of a loopback origin listed with `:*`, such as `http://localhost:*`.
     *
     * @param list<string> $origins
     */
    private static function originAllowed(array $origins, string $origin): bool
    {
        $origin = strtolower($origin);
        foreach ($origins as $allowed) {
            if ($allowed === $origin) {
                return true;
            }
            if (str_ends_with($allowed, ':*')) {
                $base = substr($allowed, 0, -2);
                if ($origin === $base || (str_starts_with($origin, $base . ':') && preg_match('/^\d{1,5}$/D', substr($origin, strlen($base) + 1)))) {
                    return true;
                }
            }
        }
        return false;
    }

    /** A client token's claims, when the client's API key signed it for this project and `$uploaderId` and it is still good. */
    private function verifyClientUploadToken(string $token, string $uploaderId): array
    {
        if (preg_match('/^clct_([A-Za-z0-9_-]+)\.([0-9a-f]{64})$/D', $token, $matches) !== 1) {
            self::fail('client-token/invalid', 401, 'This client token is not valid.');
        }
        [$body, $signature] = [$matches[1], $matches[2]];
        $decoded = base64_decode(strtr($body, '-_', '+/'), true);
        $claims = $decoded === false ? null : json_decode($decoded, true);
        if (!is_array($claims)
            || ($claims['v'] ?? null) !== 1
            || ($claims['p'] ?? null) !== $this->projectId
            || !is_string($claims['k'] ?? null) || $claims['k'] === ''
            || !is_array($claims['u'] ?? null)
            || ($claims['u']['u'] ?? null) !== $uploaderId
            || (!is_int($claims['e'] ?? null) && !(is_float($claims['e'] ?? null) && is_finite($claims['e'])))) {
            self::fail('client-token/invalid', 401, 'This client token is not valid.');
        }
        $now = ($this->now)();
        if ($claims['e'] <= $now) {
            self::fail('client-token/expired', 401, 'This client token has expired.');
        }
        if ($claims['e'] > $now + self::CLIENT_TOKEN_MAX_EXPIRES_IN * 1000 + self::CLIENT_TOKEN_CLOCK_SKEW_MS) {
            self::fail('client-token/invalid', 401, 'The client token lasts longer than ' . self::CLIENT_TOKEN_MAX_EXPIRES_IN
                . ' seconds, the longest a client token may last. Sign it with a shorter expiresIn.', ['maxExpiresInSeconds' => self::CLIENT_TOKEN_MAX_EXPIRES_IN]);
        }
        $expected = hash_hmac('sha256', ClientTokens::SIGNING_CONTEXT . $body, hash('sha256', $this->apiKey));
        if (!hash_equals($expected, $signature)) {
            self::fail('client-token/invalid', 401, 'This client token is not valid.');
        }
        return $claims;
    }

    /**
     * Signs an asset URL like `$client->cdn->signAssetUrl`, with the same checks, with `$apiKey` at
     * `$now` (Unix milliseconds), so a test can compare exact URLs. `$projectId` is the project
     * unless the options name one.
     *
     * @param array<string, mixed> $options `cdn->signAssetUrl`'s params
     */
    public static function signAssetUrl(#[\SensitiveParameter] string $apiKey, string $cdnBaseUrl, string $projectId, array $options, int $now): SignedAssetUrl
    {
        $signer = new ServerClient($apiKey, $projectId, cdnBaseUrl: $cdnBaseUrl);
        (fn (): Session => $this->session)->call($signer)->wallClock = fn (): int => $now;
        return $signer->cdn->signAssetUrl($options);
    }

    public function enqueueJson(mixed $body, int $status = 200, array $headers = []): self
    {
        return $this->enqueue(new Response($status, $headers + ['Content-Type' => 'application/json'], json_encode($body, JSON_THROW_ON_ERROR)));
    }

    public function enqueue(ResponseInterface|\Throwable $response): self
    {
        $this->queue[] = $response;
        return $this;
    }

    /**
     * Fails the next request (or, with `operation`, the next one that client method sends, one of
     * `OPERATIONS`, such as `assets.create` or `cdn.serve`), or the next `times` of them, instead
     * of answering it, leaving the stored state unchanged. A request takes the oldest queued failure
     * that matches it, using up one of its `times`, so a retry takes the same failure again until it
     * is used up, then the next failure or the stand-in. `transport-error` and `timeout` fail the
     * connection, so the client throws `ConnectionException` (`sdk/transport-error`) or
     * `TimeoutException` (`sdk/timeout`). An API error code, such as `usage/free-uploads-exhausted`,
     * is answered as the API answers it: its HTTP status, message and request ID, with `details`
     * and, with `retryAfter`, a `Retry-After` header of that many seconds. A `CalmLensException` is
     * answered with its status (or the API's status for its code), a JSON `{code, message, details}`
     * body and its headers (such as `Retry-After`). Any other exception is thrown by the transport
     * as given. Throws `InvalidArgumentException` (`sdk/invalid-argument`) for an unknown failure or
     * operation, a `times` that isn't a positive whole number, or `details` or `retryAfter` without
     * an API error code.
     */
    public function failNextRequest(string|\Throwable $failure = 'transport-error', ?string $operation = null, int|float $times = 1,
        array $details = [], ?int $retryAfter = null): self
    {
        if (!is_int($times) || $times < 1) {
            throw self::invalidArgument('times must be a positive whole number');
        }
        return $this->queueFailure($failure, $operation, $times, $details, $retryAfter);
    }

    /**
     * Fails every request (or every one `operation` sends) as `failNextRequest` would, until
     * `clearFailures`. Queued after other failures, it fails the requests they don't.
     */
    public function failRequests(string|\Throwable $failure = 'transport-error', ?string $operation = null, array $details = [], ?int $retryAfter = null): self
    {
        return $this->queueFailure($failure, $operation, INF, $details, $retryAfter);
    }

    /** Drops every failure `failNextRequest` and `failRequests` queued, so requests reach the stand-in again. */
    public function clearFailures(): self
    {
        $this->failures = [];
        return $this;
    }

    /** Queues a failure for `$times` matching requests, after checking it as `failNextRequest` says. */
    private function queueFailure(string|\Throwable $failure, ?string $operation, int|float $times, array $details, ?int $retryAfter): self
    {
        $code = is_string($failure) && isset(ErrorCodes::STATUSES[$failure]);
        if (is_string($failure) && !$code && !in_array($failure, ['transport-error', 'timeout'], true)) {
            throw self::invalidArgument("Mock failures are transport-error, timeout, an API error code or an exception (got $failure)");
        }
        if ($operation !== null && !in_array($operation, self::OPERATIONS, true)) {
            throw self::invalidArgument("$operation is not a client method the mock can fail; use one of MockServerClient::OPERATIONS");
        }
        if (!$code && ($details !== [] || $retryAfter !== null)) {
            throw self::invalidArgument('details and retryAfter apply only to an API error code');
        }
        if ($retryAfter !== null && $retryAfter < 0) {
            throw self::invalidArgument('retryAfter must be a whole number of seconds');
        }
        $this->failures[] = ['failure' => $failure, 'operation' => $operation, 'remaining' => $times, 'details' => $details, 'retryAfter' => $retryAfter];
        return $this;
    }

    /**
     * Makes `$url` answer with `$content` and its content `$type` when a URL upload fetches it, as
     * a project would. The upload then stores that content and is typed by `$type`, as an upload of the
     * bytes would be: `image/png` is an image, and `text/html` a website, which stores nothing. A
     * URL not served this way is typed by its path's extension and has no content. Serving a URL
     * again replaces its content. Throws `InvalidArgumentException` (`sdk/invalid-argument`) for a
     * URL that isn't absolute or an empty type.
     *
     * @param string $url an absolute URL, compared once normalized
     * @param string $content the bytes, or text, sent as they are
     * @param string $type the `Content-Type` it answers with, such as `image/png`
     */
    public function serveUrl(string $url, string $content, string $type): self
    {
        $key = self::urlKey($url) ?? throw self::invalidArgument('url must be an absolute URL');
        if (trim($type) === '') {
            throw self::invalidArgument('type must be a content type, such as image/png');
        }
        $this->servedUrls[$key] = ['type' => trim($type), 'bytes' => $content];
        return $this;
    }

    /**
     * Makes the mock hash an image upload of exactly `$content` as `$hash`, a PDQ hash of 64
     * hexadecimal characters, with `$quality` (0 to 100), instead of the SHA-256 of its bytes. Hash
     * list entries match hashes up to 31 bits away, as in CalmLens, so a test can make a resized or
     * recompressed copy a near match of a listed image: declare the copy's hash a few bits from the
     * entry's. Throws `InvalidArgumentException` (`sdk/invalid-argument`) for an invalid hash or
     * quality.
     *
     * @param string $content the image's bytes
     */
    public function setPerceptualHash(string $content, string $hash, int $quality = 100): self
    {
        $hash = strtolower(trim($hash));
        if (preg_match('/\A[0-9a-f]{64}\z/', $hash) !== 1) {
            throw self::invalidArgument('hash must be a PDQ hash of 64 hexadecimal characters');
        }
        if ($quality < 0 || $quality > 100) {
            throw self::invalidArgument('quality must be from 0 to 100');
        }
        $this->perceptualHashes[$content] = ['hash' => $hash, 'quality' => $quality];
        return $this;
    }

    /** How many bits two hex hashes of 64 characters differ by; 256 when either isn't one. */
    private static function hashDistance(string $a, string $b): int
    {
        $x = strlen($a) === 64 ? hex2bin($a) : false;
        $y = strlen($b) === 64 ? hex2bin($b) : false;
        if ($x === false || $y === false) {
            return 256;
        }
        $distance = 0;
        foreach (str_split($x ^ $y) as $byte) {
            $distance += substr_count(decbin(ord($byte)), '1');
        }
        return $distance;
    }

    /**
     * A URL as `serveUrl` compares it, normalized as a browser parses it: the scheme and host
     * lower-cased, the scheme's default port dropped and an empty path as `/`. Null for a URL that
     * isn't absolute.
     */
    private static function urlKey(string $url): ?string
    {
        $parts = parse_url(trim($url));
        if (!is_array($parts) || !isset($parts['scheme'], $parts['host']) || $parts['host'] === '') {
            return null;
        }
        $scheme = strtolower($parts['scheme']);
        $port = $parts['port'] ?? null;
        $port = $port === null || ([ 'http' => 80, 'https' => 443][$scheme] ?? null) === $port ? '' : ":$port";
        $user = isset($parts['user']) ? $parts['user'] . (isset($parts['pass']) ? ':' . $parts['pass'] : '') . '@' : '';
        return "$scheme://$user" . strtolower($parts['host']) . $port . (($parts['path'] ?? '') === '' ? '/' : $parts['path'])
            . (isset($parts['query']) ? '?' . $parts['query'] : '') . (isset($parts['fragment']) ? '#' . $parts['fragment'] : '');
    }

    /** Queued responses and failures not used yet. */
    public function pending(): int { return count($this->queue) + count($this->failures); }

    /** @return list<RecordedRequest> every request received, oldest first, with the status it was answered with. */
    public function requests(): array { return $this->history; }

    /** Forgets the recorded requests, so `requests()` lists only those sent afterwards. */
    public function clearRequests(): self
    {
        $this->history = [];
        return $this;
    }

    /**
     * Adds an event to the feed returned by `events.list`. Omitted `id`, `projectId`, `severity`,
     * `title`, `description`, `actor` (the mock API key, `API_KEY_ACTOR`), `facts` and `createdAt`
     * are filled in. With `assetId` the event is about that asset: its `resource` is
     * `['kind' => 'asset', 'id' => $assetId, 'externalId' => ..., 'sequence' => ...]` (the asset's
     * external ID now, or null), numbered like the API's with the
     * asset's next number from 1, and the asset's `sequence` becomes that number. Without one its
     * `resource` is null. Any `resource` given is ignored. Like the API's events, it carries no
     * copy of its asset: read that with `events->retrieveAsset`. Pass the result to
     * `webhookRequest` to simulate a delivery.
     */
    public function enqueueEvent(array $event): Event
    {
        return $this->recordEvent($event);
    }

    /** @param ?array{kind: string, id: string, sequence: int} $resource */
    private function recordEvent(array $event, ?array $resource = null): Event
    {
        $now = ($this->now)();
        $assetId = $event['assetId'] ?? null;
        // Like the API: each event about an asset takes the asset's next number; others have none.
        if (is_string($assetId) && $assetId !== '') {
            $sequence = $this->assetEventSequences[$assetId] = ($this->assetEventSequences[$assetId] ?? 0) + 1;
            // Like the API, the asset's external ID when the event was recorded.
            $resource = ['kind' => 'asset', 'id' => $assetId, 'externalId' => $this->assets[$assetId]['externalId'] ?? null, 'sequence' => $sequence];
        }
        unset($event['assetId'], $event['resource']);
        $event += ['id' => ($this->createId)('evt'), 'projectId' => $this->projectId, 'severity' => 'low',
            'title' => $event['type'] ?? '', 'description' => null, 'resource' => $resource,
            'actor' => self::API_KEY_ACTOR, 'facts' => [], 'createdAt' => $now];
        $this->events[] = $event;
        return Event::constructFrom($event);
    }

    /**
     * Creates a signed request for the event without sending it or changing the feed. Pass events
     * in reverse order to test late delivery, or pass an event twice to test replay handling.
     */
    public function webhookRequest(Event $event, string $url, #[\SensitiveParameter] string $secret,
        ?string $deliveryId = null, ?int $timestamp = null): ServerRequestInterface
    {
        $body = json_encode(Webhooks::toPayload($event), JSON_THROW_ON_ERROR);
        $headers = Webhooks::createHeaders($body, $deliveryId ?? ($this->createId)('dlv'), $secret,
            $timestamp ?? intdiv(($this->now)(), 1000));
        return new ServerRequest('POST', $url, $headers, $body);
    }

    /**
     * Applies a reviewer's decision (`allowed`, `limited`, `age-restricted`, `blocked` or `purged`) to a
     * stored asset, as the portal would: the moderation status changes (`purged` also removes the
     * content with reason `requested` and first adds an `asset.content-removed` event), a `decided`
     * entry by the mock API key joins `history`, and an `asset.<decision>` event with the catalog's severity (`low` for
     * `allowed` and `limited`, `high` otherwise) whose `actor` is a `user` joins the feed.
     * The moderation report stays as it was, except that this settles a review it was waiting for:
     * `pendingReview` becomes null, as it does for a decision through `assets->decide`. A review
     * waiting in the queue is settled as the queue does: a decision the asset already has (or one it
     * can't take yet) only records the review, with no `asset.<decision>` event, and either way
     * `asset.review-completed` follows. Throws
     * `InvalidArgumentException`
     * (`sdk/invalid-argument`) for another outcome, and `NotFoundException` (`asset/not-found`)
     * for an unknown asset. To finish processing as moderation would, use `completeProcessing`.
     */
    public function decide(string $assetId, string $outcome): Asset
    {
        if (!in_array($outcome, self::DECISIONS, true)) {
            throw self::invalidArgument('decide takes ' . implode(', ', self::DECISIONS) . " (got $outcome)");
        }
        $before = $this->ownAsset($assetId);
        $previous = $before['classification']['moderation']['decision'];
        $removes = $outcome === 'purged' && $before['content']['status'] !== 'removed';
        $reviewId = $this->pendingReviewOf($before)['id'] ?? null;
        // Like the review queue (HumanReviewApi.ts): agreeing with the asset's decision, or deciding
        // one still undecided, only records the review; a purge or a changed decision applies.
        if ($reviewId !== null && $outcome !== 'purged' && ($previous === null || $previous === $outcome)) {
            $before['classification']['moderation']['pendingReview'] = null;
            unset($this->pendingReviews[$assetId], $this->earlyReports[$assetId]);
            $this->assets[$assetId] = self::withHistory($before,
                $this->decidedEntry(($this->now)(), $outcome, $previous, false, null, [], $reviewId, self::REVIEWER_ACTOR));
            $this->reviewCompleted($this->assets[$assetId], $reviewId, $outcome, false, [], null, self::REVIEWER_ACTOR);
            return Asset::constructFrom($this->published($this->settleVersion($this->assets[$assetId])));
        }
        $asset = $this->applyOutcome($before, $outcome, 'requested');
        $asset['classification']['moderation']['pendingReview'] = null;
        unset($this->pendingReviews[$assetId], $this->earlyReports[$assetId]);
        $now = ($this->now)();
        // A reviewer in the queue decides, settling the review waiting.
        $asset = self::withReview($asset, $this->decidedEntry($now, $outcome, $previous, true, null, [], $reviewId, self::REVIEWER_ACTOR));
        if ($removes) {
            $asset = self::withHistory($asset, self::historyEntry('content-removed', $now, self::REVIEWER_ACTOR) + ['reason' => 'policy']);
        }
        $this->assets[$assetId] = $asset;
        if ($outcome === 'purged') {
            $this->lifecycleEvent('asset.content-removed', $asset, actor: self::REVIEWER_ACTOR);
        }
        $event = self::decisionEvent($asset, $outcome);
        $this->enqueueEvent(['type' => $event['type'], 'severity' => $event['severity'],
            'title' => $event['type'], 'assetId' => $assetId, 'actor' => self::REVIEWER_ACTOR,
            'facts' => [...$event['facts'], ['key' => 'asset-type', 'value' => $asset['type']],
                ['key' => 'asset-name', 'value' => $asset['name'], 'url' => 'https://calmlens.com/go/asset/' . $assetId], ['key' => 'note', 'value' => null]]]);
        if ($reviewId !== null) {
            $this->reviewCompleted($asset, $reviewId, $outcome, true, [], null, self::REVIEWER_ACTOR);
        }
        return Asset::constructFrom($this->published($this->settleVersion($this->assets[$assetId])));
    }

    /**
     * Finishes processing an asset as moderation would: with `$decision` (a status from
     * `MockDecision::STATUSES` or a `MockDecision`), or else what `moderate` returns for the
     * `complete` trigger. A decision adds `asset.classified` and the automated `asset.<status>`
     * event, `failed` adds `asset.failed`, and `pending` leaves the asset processing; no manual
     * review is recorded. Throws `NotFoundException` (`asset/not-found`) for an unknown asset and
     * `InvalidArgumentException` (`sdk/invalid-argument`) for one that isn't processing.
     */
    public function completeProcessing(string $assetId, string|MockDecision|null $decision = null): Asset
    {
        $asset = $this->ownAsset($assetId);
        if ($asset['classification']['status'] !== 'processing') {
            throw self::invalidArgument("asset $assetId isn't processing");
        }
        $decision = $decision === null ? null : MockDecision::from($decision);
        if ($decision === null && $asset['type'] === 'bundle') {
            $this->completeBundleChildren($assetId);
            $asset = $this->assets[$assetId];
        }
        return Asset::constructFrom($this->published($this->moderateStored($asset, MockModerationInput::COMPLETE, $decision)));
    }

    /**
     * Finishes processing every uploaded asset still processing, as `completeProcessing` would
     * without a decision, for the `completeProcessing` option. Decides child assets before
     * parent bundles so bundles aggregate their children's settled decisions.
     */
    private function completeQueued(): void
    {
        $queued = array_values(array_filter(
            $this->assets,
            static fn (array $asset): bool => $asset['classification']['status'] === 'processing' && $asset['upload']['status'] === 'completed',
        ));
        usort($queued, static fn (array $a, array $b): int => (($a['type'] === 'bundle' ? 1 : 0) <=> ($b['type'] === 'bundle' ? 1 : 0))
            ?: ($a['createdAt'] <=> $b['createdAt'])
            ?: strcmp($a['id'], $b['id']));
        foreach ($queued as $asset) {
            $current = $this->assets[$asset['id']] ?? null;
            if ($current !== null && $current['classification']['status'] === 'processing' && $current['upload']['status'] === 'completed') {
                $this->moderateStored($current, MockModerationInput::COMPLETE);
            }
        }
    }

    /** A history entry of `$type` (AssetHistory.ts); the mock's actors have no names. */
    private static function historyEntry(string $type, int $at, array $actor): array
    {
        return ['type' => $type, 'at' => $at, 'actor' => $actor + ['name' => null]];
    }

    /** The asset with `$entry` appended to its `classification.moderation.history`. */
    private static function withHistory(array $asset, array $entry): array
    {
        $asset['classification']['moderation']['history'][] = $entry;
        return $asset;
    }

    /**
     * Records a reviewer's decision that applied, like the API (toPublicModeration in Asset.ts): it
     * becomes the decision in force, so `review` copies its `decided` entry and `flaggedCategories`
     * becomes its categories; `automated` keeps the automated decision.
     */
    private static function withReview(array $asset, array $decided): array
    {
        $asset = self::withHistory($asset, $decided);
        $moderation = &$asset['classification']['moderation'];
        $moderation['decidedBy'] = 'reviewer';
        $moderation['review'] = array_intersect_key($decided, array_flip(['decision', 'categories', 'reason', 'note', 'at', 'actor', 'reviewId', 'appealId']));
        $moderation['flaggedCategories'] = $decided['categories'];
        unset($moderation);
        return $asset;
    }

    /**
     * A `decided` history entry: the API's handler decides as the mock API key, the test hook as a
     * reviewer in the queue.
     */
    private function decidedEntry(int $at, string $decision, ?string $previous, bool $applied, ?string $note, array $categories,
        ?string $reviewId, array $actor = self::API_KEY_ACTOR, ?string $reason = null): array
    {
        return self::historyEntry('decided', $at, $actor) + ['decision' => $decision, 'previousDecision' => $previous,
            'applied' => $applied, 'note' => $note, 'categories' => $categories, ...($reason === null ? [] : ['reason' => $reason]), 'reviewId' => $reviewId, 'appealId' => null];
    }

    /**
     * Like the API's history: a decided asset's history starts with its automated decision
     * (`moderated`), then the review queue entry it caused (`review-requested`).
     */
    private function recordModerated(array $asset): array
    {
        $moderation = $asset['classification']['moderation'];
        if ($moderation['decision'] === null) {
            return $asset;
        }
        $asset = self::withHistory($asset, self::historyEntry('moderated', $asset['classification']['completedAt'], self::AUTOMATED_ACTOR)
            + ['decision' => $moderation['decision'], 'source' => $moderation['automated']['source'] ?? null,
                'categories' => $moderation['automated']['flaggedCategories'] ?? []]);
        $review = $this->pendingReviewOf($asset);
        if ($review !== null) {
            // An early report joins the queue now, as its reporter's; the decision's own review when it asked.
            $joined = isset($this->joinedReports[$asset['id']]);
            $asset = self::withHistory($asset, self::historyEntry('review-requested', $joined ? $asset['classification']['completedAt'] : $review['createdAt'],
                $joined ? self::API_KEY_ACTOR : self::AUTOMATED_ACTOR)
                + ['reviewId' => $review['id'], 'reason' => $review['reason'], 'uncertainCategories' => $moderation['pendingReview']['uncertainCategories'] ?? []]);
        }
        return $asset;
    }

    /** The asset for a test's own control, like the review queue, which still reaches one in the trash. */
    private function ownAsset(string $assetId): array
    {
        return $this->assets[$assetId] ?? throw CalmLensException::create(ErrorCodes::ASSET_NOT_FOUND, 'Asset not found', 404);
    }

    /**
     * The asset an API route names, or `asset/not-found`. Like the API (uzeAssetWithAccessOrThrow),
     * an asset in the trash acts as deleted unless `$includeTrashed`: only the trash's own
     * operations (retrieving with `includeTrashed`, restoring, deleting for good) see it, and they
     * check `assets:trash` with `requireGrant`.
     */
    private function liveAsset(string $assetId, bool $includeTrashed = false): array
    {
        $asset = $this->assets[$assetId] ?? null;
        if ($asset === null || (!$includeTrashed && ($asset['trashedAt'] ?? null) !== null)) {
            self::fail(ErrorCodes::ASSET_NOT_FOUND, null, 'Asset not found');
        }
        return $asset;
    }

    /**
     * `auth/permission-denied` unless the API key holds `$action` in the folder, as the API's
     * permission check refuses it. The default mock key has no grants and holds every permission,
     * as a full-access key does; give it grants (`createApiKey`, `setApiKeyGrants`) to check what a
     * narrower key may do.
     */
    private function requireGrant(string $action, ?string $folderId): void
    {
        if (($this->grants ?? []) !== [] && !$this->hasGrant($folderId, $action)) {
            self::fail(ErrorCodes::AUTH_PERMISSION_DENIED, details: ['permission' => $action]);
        }
    }

    private static function invalidArgument(string $message): CalmLensException
    {
        return CalmLensException::create(SdkErrorCodes::INVALID_ARGUMENT, $message);
    }

    /**
     * Adds an `asset.deleted`, `asset.trashed`, `asset.restored`, `asset.replaced`,
     * `asset.content-removed` or `asset.retried` event, like the API: the mock API key's unless
     * `$actor` says otherwise, with a `batch-id` fact when a batch caused it and a
     * `replaced-by-asset-id` fact naming the version that replaced the asset.
     */
    private function lifecycleEvent(string $type, array $asset, ?string $batchId = null, array $actor = self::API_KEY_ACTOR,
        ?string $replacedByAssetId = null): void
    {
        $name = ['key' => 'asset-name', 'value' => $asset['name']];
        // A deleted asset has no portal page to link to.
        if ($type !== 'asset.deleted') {
            $name['url'] = 'https://calmlens.com/go/asset/' . $asset['id'];
        }
        $facts = [$name, ['key' => 'asset-type', 'value' => $asset['type']]];
        if ($batchId !== null) {
            $facts[] = ['key' => 'batch-id', 'value' => $batchId];
        }
        if ($replacedByAssetId !== null) {
            $facts[] = ['key' => 'replaced-by-asset-id', 'value' => $replacedByAssetId,
                'url' => 'https://calmlens.com/go/asset/' . $replacedByAssetId];
        }
        $this->enqueueEvent(['type' => $type, 'severity' => 'low', 'assetId' => $asset['id'],
            'actor' => $actor, 'facts' => $facts]);
    }

    /**
     * `$data` as the API returns it: every asset in it, at any depth (such as a page's items or a
     * search result's `asset`), gets its `sequence`, the `resource.sequence` of its latest event,
     * or 0 before its first. Applied as a response leaves the mock, it reflects the events the
     * same request recorded.
     */
    private function published(mixed $data): mixed
    {
        if (!is_array($data)) {
            return $data;
        }
        $data = array_map($this->published(...), $data);
        if (self::isAsset($data)) {
            $data['sequence'] = $this->assetEventSequences[$data['id']] ?? 0;
        }
        return $data;
    }

    /** Whether a value in a response is an asset: it has an ID and an asset's states. */
    private static function isAsset(array $value): bool
    {
        return is_string($value['id'] ?? null) && is_array($value['upload'] ?? null)
            && is_array($value['classification'] ?? null) && is_array($value['content'] ?? null);
    }

    private static function grantsOf(#[\SensitiveParameter] string $apiKey): array
    {
        if (!str_starts_with($apiKey, 'sk_test_')) {
            return [];
        }
        $grants = json_decode((string) base64_decode(strtr(substr($apiKey, 8), '-_', '+/'), true), true);
        return is_array($grants) && array_is_list($grants) ? $grants : [];
    }

    /**
     * The client methods that send a request like this one, named like `assets.create`. A text
     * upload (a JSON body with `content.plainText`) is `text.classify`'s request alone, and a file
     * or URL upload `assets.classify`'s.
     */
    private function operations(RequestInterface $request, bool $cdn, array $parts, array $query, string $body): array
    {
        if ($cdn) {
            return rawurldecode($this->cdnSegments($request)[3] ?? '') === 'info' ? ['cdn.getAssetInfo'] : ['cdn.serve'];
        }
        $method = $request->getMethod();
        if (($parts[0] ?? null) === 'projects') {
            if (($parts[2] ?? null) === 'metadata-fields' && count($parts) === 4) {
                $name = ['GET' => 'retrieve', 'PATCH' => 'update', 'DELETE' => 'delete'][$method] ?? null;
                return $name === null ? [] : ["metadataFields.$name"];
            }
            if (($parts[2] ?? null) === 'authors' && count($parts) === 4) {
                $name = ['GET' => 'retrieve', 'PATCH' => 'update', 'DELETE' => 'delete'][$method] ?? null;
                return $name === null ? [] : ["authors.$name"];
            }
            if (($parts[2] ?? null) === 'authors' && count($parts) === 5) {
                $name = ['GET export' => 'export', 'DELETE avatar' => 'deleteAvatar', 'PATCH profile' => 'updateProfile', 'DELETE sessions' => 'endSessions'][$method . ' ' . $parts[4]] ?? null;
                if ($name !== null) {
                    return ["authors.$name"];
                }
            }
            if (self::isAuthorSignalsRoute($method, $parts)) {
                return ['authors.listSignals'];
            }
            if (self::isExternalIdRoute($method, $parts)) {
                return ['assets.retrieveByExternalId'];
            }
            $route = $method . ' ' . implode('/', array_slice($parts, 2));
            return match ($route) {
                'GET events' => ['events.list'],
                'PUT lenses' => ['lenses.ensure'],
                'GET lenses' => ['lenses.list', 'lenses.each'],
                'POST lenses' => ['lenses.create'],
                'GET folders' => ['folders.list', 'folders.each'],
                'POST folders' => ['folders.create'],
                'GET authors' => ['authors.list'],
                'POST discussion-imports' => ['discussions.import'],
                'GET threads' => ['threads.list', 'threads.each'],
                'POST threads' => ['threads.create'],
                'GET posts' => ['posts.list', 'posts.each'],
                'GET domains' => ['domains.list', 'domains.each'],
                'POST domains' => ['domains.create'],
                'GET shared-pages' => ['sharedPages.list', 'sharedPages.each'],
                'POST shared-pages' => ['sharedPages.create'],
                'GET hash-lists' => ['hashLists.list', 'hashLists.each'],
                'POST hash-lists' => ['hashLists.create'],
                'GET policy' => ['policies.retrieveAssigned'],
                'PUT policy' => ['policies.assign'],
                'GET uploaders' => ['uploaders.list', 'uploaders.each'],
                'POST uploaders' => ['uploaders.create'],
                'PUT uploaders' => ['uploaders.ensure'],
                'GET settings' => ['projects.retrieveSettings'],
                'PUT settings' => ['projects.replaceSettings'],
                'PATCH settings' => ['projects.updateSettings'],
                'GET usage' => ['projects.retrieveUsage'],
                'GET metadata-fields' => ['metadataFields.list'],
                'POST metadata-fields' => ['metadataFields.create'],
                'PUT metadata-fields' => ['metadataFields.ensure'],
                'GET assets' => ['assets.list', 'assets.each'],
                'GET assets/search' => ['assets.search'],
                'POST assets/batch' => ['assets.batch'],
                'POST assets' => !self::waits($query) ? ['assets.create']
                    : (self::isTextUpload($request, $body) ? ['text.classify'] : ['assets.classify']),
                default => [],
            };
        }
        $suffix = $parts[2] ?? '';
        $resource = $parts[0] ?? '';
        if ($resource === 'policies' && count($parts) <= 3) {
            $name = isset($parts[1])
                ? ['GET ' => 'retrieve', 'PATCH ' => 'update', 'DELETE ' => 'delete', 'POST reset' => 'reset', 'POST upgrade' => 'upgrade',
                    'PUT automatic-updates' => 'setAutomaticUpdates'][$method . ' ' . $suffix] ?? null
                : ['GET' => 'list', 'POST' => 'create'][$method] ?? null;
            return $name === null ? [] : ($name === 'list' ? ['policies.list', 'policies.each'] : ["policies.$name"]);
        }
        if ($resource === 'uploaders' && isset($parts[1]) && !isset($parts[2])) {
            $name = ['GET' => 'retrieve', 'PATCH' => 'update', 'DELETE' => 'delete'][$method] ?? null;
            return $name === null ? [] : ["uploaders.$name"];
        }
        if ($resource === 'lenses' && isset($parts[1]) && !isset($parts[2])) {
            $name = ['GET' => 'retrieve', 'PATCH' => 'update', 'DELETE' => 'delete'][$method] ?? null;
            return $name === null ? [] : ["lenses.$name"];
        }
        if ($resource === 'hash-lists' && isset($parts[1])) {
            if ($suffix === 'entries' && isset($parts[3]) && !isset($parts[4]) && $method === 'DELETE') {
                return ['hashLists.removeEntry'];
            }
            $name = ['GET ' => 'retrieve', 'PATCH ' => 'update', 'DELETE ' => 'delete', 'GET entries' => 'listEntries', 'POST entries' => 'addEntry'][$method . ' ' . $suffix] ?? null;
            return $name === null ? [] : ($name === 'listEntries' ? ['hashLists.listEntries', 'hashLists.eachEntry'] : ["hashLists.$name"]);
        }
        if ($resource === 'domains' && isset($parts[1]) && !isset($parts[2])) {
            $name = ['GET' => 'retrieve', 'PATCH' => 'update', 'DELETE' => 'delete'][$method] ?? null;
            return $name === null ? [] : ["domains.$name"];
        }
        if ($resource === 'shared-pages' && isset($parts[1]) && !isset($parts[2])) {
            $name = ['GET' => 'retrieve', 'PATCH' => 'update', 'DELETE' => 'delete'][$method] ?? null;
            return $name === null ? [] : ["sharedPages.$name"];
        }
        if (in_array($resource, ['threads', 'posts'], true) && isset($parts[1]) && count($parts) <= 3) {
            $name = match ($resource) {
                'threads' => ['GET ' => ['threads.retrieve'], 'PATCH ' => ['threads.update'], 'DELETE ' => ['threads.delete']],
                default => ['GET ' => ['posts.retrieve'], 'PATCH ' => ['posts.update'], 'POST decisions' => ['posts.decide']],
            };
            return $name[$method . ' ' . $suffix] ?? [];
        }
        $names = ['GET ' => 'retrieve', 'PATCH ' => 'update', 'DELETE ' => 'delete', 'POST move' => 'move',
            'GET children' => 'listChildren', 'GET versions' => 'listVersions', 'GET timeline' => 'listTimeline', 'POST restore' => 'restore', 'POST rollback' => 'rollback', 'GET similar' => 'findSimilar', 'DELETE content' => 'removeContent', 'POST classify-features' => 'classifyFeatures', 'POST retry' => 'retry',
            'POST complete' => 'completeBundle', 'POST decisions' => 'decide', 'POST review-requests' => 'requestReview', 'POST parts' => 'uploadPart'];
        $name = $names[$method . ' ' . $suffix] ?? null;
        if ($name === null || !in_array($resource, ['assets', 'folders'], true)) {
            return [];
        }
        return match (true) {
            $name === 'retrieve' && $resource === 'assets' => ['assets.retrieve', 'assets.waitForDecision', 'events.retrieveAsset'],
            $name === 'listChildren' => ['assets.listChildren', 'assets.eachChild'],
            $name === 'listVersions' => ['assets.listVersions', 'assets.eachVersion'],
            $name === 'listTimeline' && $resource === 'assets' => ['assets.listTimeline', 'assets.eachTimelineSegment'],
            default => ["$resource.$name"],
        };
    }

    /**
     * The path segments of a CDN request after the CDN base URL, as sent, still percent-encoded:
     * like the CDN, the asset segment and the selector are read before decoding, as an external ID
     * may hold an encoded `/`.
     *
     * @return list<string>
     */
    private function cdnSegments(RequestInterface $request): array
    {
        return $this->rawSegments($request, $this->cdnBaseUrl);
    }

    /**
     * The path segments of a request after `$base`, still percent-encoded.
     *
     * @return list<string>
     */
    private function rawSegments(RequestInterface $request, string $base): array
    {
        $raw = substr((string) $request->getUri()->withQuery('')->withFragment(''), strlen($base));
        return array_values(array_filter(explode('/', $raw), fn ($part) => $part !== ''));
    }

    /** Records the request with the status it is answered with, null when it fails without a response. */
    private function handle(RequestInterface $request): ResponseInterface
    {
        if ($this->completesProcessing) {
            $this->completeQueued();
        }
        $body = (string) $request->getBody();
        $request = $request->withBody(\GuzzleHttp\Psr7\Utils::streamFor($body));
        $cdn = str_starts_with((string) $request->getUri()->withQuery(''), $this->cdnBaseUrl . '/');
        $recorded = RecordedRequest::of($request, null, $cdn ? $this->cdnBaseUrl : $this->baseUrl);
        $started = hrtime(true);
        try {
            $answer = $this->answer($request, $body, $cdn, $recorded->path);
            if (!$cdn && $answer instanceof ResponseInterface) {
                // Like the API's responses, with the time the in-memory API took as its total, so
                // attempts and errors get `serverTiming` and `clientOverheadMs` as live ones do.
                $answer = $answer->withHeader('Server-Timing', sprintf('total;dur=%.3f', (hrtime(true) - $started) / 1e6));
            }
        } finally {
            $this->history[] = new RecordedRequest($recorded->method, $recorded->path, $recorded->query,
                isset($answer) && $answer instanceof ResponseInterface ? $answer->getStatusCode() : null, $request);
        }
        return $answer instanceof ResponseInterface ? $answer : throw $answer;
    }

    private function answer(RequestInterface $request, string $body, bool $cdn, string $path): ResponseInterface|\Throwable
    {
        parse_str($request->getUri()->getQuery(), $query);
        // Each segment decoded on its own, as the API's router does, so an encoded `/` (in an
        // external ID, say) stays inside its segment.
        $parts = $cdn ? RecordedRequest::segments($path) : array_map('rawurldecode', $this->rawSegments($request, $this->baseUrl));
        $operations = $this->operations($request, $cdn, $parts, $query, $body);
        foreach ($this->failures as $index => $failure) {
            if ($failure['operation'] === null || in_array($failure['operation'], $operations, true)) {
                // The oldest matching failure, using up one of its `times`.
                if (--$this->failures[$index]['remaining'] <= 0) {
                    array_splice($this->failures, $index, 1);
                }
                return $this->failure($failure, $request);
            }
        }
        $queued = array_shift($this->queue);
        if ($queued !== null) {
            return $queued;
        }
        if ($cdn) {
            return $this->serve($request->getMethod(), $this->cdnSegments($request), $query, $request->getHeaderLine('X-Api-Key') === $this->apiKey);
        }
        // The HTTP library trims header values, as every HTTP stack does before the API sees them.
        // Every write honours the header, as the API does; reads ignore it.
        $key = $request->hasHeader('Idempotency-Key') && in_array($request->getMethod(), ['POST', 'PUT', 'PATCH', 'DELETE'], true)
            ? $request->getHeaderLine('Idempotency-Key') : null;
        if ($key !== null && (strlen($key) > 255 || !preg_match('/^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/D', $key))) {
            return $this->error(ErrorCodes::IDEMPOTENCY_INVALID_KEY, 'Invalid idempotency key');
        }
        // Like the API, an upload form is told apart by its options and query (which declares its
        // size), not its file or boundary.
        $form = null;
        if ($request->hasHeader('X-CalmLens-Upload') && end($parts) !== 'parts') {
            try {
                $form = UploadForm::parse($request->getHeaderLine('Content-Type'), $body);
            } catch (\UnexpectedValueException) {
                // The route refuses it below.
            }
        }
        $fingerprint = hash('sha256', Values::json([$request->getMethod(), $path, $request->getUri()->getQuery(),
            $form === null ? hash('sha256', $body) : ['multipart/form-data', $form['options']]]));
        // A first part's replay-only check sends the original options with an empty file: it reads
        // the asset that key started, as it is now, and never starts an upload.
        $replayOnly = $request->getHeaderLine('Idempotency-Replay-Only') === 'true';
        if ($replayOnly && ($key === null || $request->getHeaderLine('X-CalmLens-Upload') !== 'part' || $form === null
            || (string) ($query['partNumber'] ?? '') !== '1')) {
            return $this->error(ErrorCodes::VALIDATION_INVALID_REQUEST, "A replay-only check must be an upload's first part");
        }
        if ($key !== null && isset($this->idempotent[$key])) {
            [$saved, $status, $bytes] = $this->idempotent[$key];
            if ($saved !== $fingerprint) {
                return $this->error(ErrorCodes::IDEMPOTENCY_KEY_REUSED, 'Idempotency key reused with a different request');
            }
            if ($replayOnly) {
                $stored = $this->assets[json_decode($bytes, true)['id'] ?? ''] ?? null;
                return $stored === null
                    ? new Response(204, ['X-Request-Id' => $this->requestId()])
                    : $this->json(200, $this->published($stored), ['Idempotent-Replayed' => 'true']);
            }
            return new Response($status, ['Content-Type' => 'application/json', 'Idempotent-Replayed' => 'true', 'X-Request-Id' => $this->requestId()], $bytes);
        }
        if ($replayOnly) {
            return new Response(204, ['X-Request-Id' => $this->requestId()]);
        }
        try {
            $json = $request->getHeaderLine('Content-Type') === 'application/json' ? json_decode($body, true) : [];
            $this->status = 200;
            $data = $this->api($request, $parts, $query, is_array($json) ? $json : [], $body);
            // Like the API, deletes answer 200 with an empty object.
            $response = $this->json($this->status, $data === null ? new \stdClass() : $this->published($data));
        } catch (CalmLensException $failure) {
            // A test's own mistake, such as `moderate` returning an unknown status, is thrown as is.
            if ($failure->status === null) {
                throw $failure;
            }
            if ($failure instanceof MockValidationIssue) {
                $failure = $failure->forOperations($operations);
            }
            // Raised by fail(): answer like the API does, and leave the key unsaved.
            return $this->error($failure->errorCode, $failure->getMessage(), $failure->status, $failure->details);
        }
        if ($key !== null) {
            $this->idempotent[$key] = [$fingerprint, $response->getStatusCode(), (string) $response->getBody()];
            $response->getBody()->rewind();
        }
        return $response;
    }

    /** @param array{failure: string|\Throwable, details: array, retryAfter: ?int} $failure */
    private function failure(array $failure, RequestInterface $request): ResponseInterface|\Throwable
    {
        ['failure' => $failure, 'details' => $details, 'retryAfter' => $retryAfter] = $failure;
        if ($failure instanceof CalmLensException) {
            $status = $failure->status ?? ErrorCodes::STATUSES[$failure->errorCode] ?? 400;
            return $this->error($failure->errorCode, $failure->getMessage(), $status, $failure->details, $failure->headers, $failure->requestId);
        }
        if ($failure instanceof \Throwable) {
            return $failure;
        }
        if (isset(ErrorCodes::STATUSES[$failure])) {
            return $this->error($failure, "Simulated $failure", null, $details, $retryAfter === null ? [] : ['Retry-After' => (string) $retryAfter]);
        }
        return $failure === 'timeout' ? new MockNetworkException($request, 'Simulated timeout', true) : new MockNetworkException($request);
    }

    /** Fails the request being answered with an API error; the status defaults to the code's. */
    private static function fail(string $code, ?int $status = null, string $message = '', array $details = []): never
    {
        throw new CalmLensException($code, $message ?: $code, $status ?? ErrorCodes::STATUSES[$code] ?? 400, $details);
    }

    /**
     * A request the API's schema refuses: `validation/invalid-request` with HTTP 400, listing the
     * field, its issue code (such as `validation/too-big`) and the API's message for it in
     * `details.issues`. `$sent` is the value the request sent at `$path`, as the API read it (none
     * when it sent nothing there); answer() words the message for the operation answered.
     */
    private static function invalid(string $code, string $path, mixed ...$sent): never
    {
        throw new MockValidationIssue($code, $path, $sent !== [], $sent[0] ?? null);
    }

    /**
     * invalid() for the member `$key` of the object at `$parent` (empty for the whole body), sent
     * as `$object`: with its value when the object has one.
     */
    private static function invalidMember(string $code, string $parent, array $object, string $key): never
    {
        $path = $parent === '' ? $key : "$parent.$key";
        array_key_exists($key, $object) ? self::invalid($code, $path, $object[$key]) : self::invalid($code, $path);
    }

    /**
     * invalid() for a reason the API words apart (`$variant`, such as `too-long`), with the field
     * its message names as `$key` when it names one.
     */
    private static function invalidBecause(string $code, string $path, string $variant, mixed $value, ?string $key = null): never
    {
        throw new MockValidationIssue($code, $path, true, $value, $key, variant: $variant);
    }

    /**
     * Refuses a name the API reads as a sane string (trimmed, at least one character and under
     * 200): the wrong type, then too short, then too long. The name as the API keeps it, trimmed.
     */
    private static function saneName(mixed $name, string $parent, array $object, string $key = 'name'): string
    {
        $path = $parent === '' ? $key : "$parent.$key";
        if (!is_string($name)) {
            self::invalidMember('validation/invalid-type', $parent, $object, $key);
        }
        $trimmed = trim($name);
        if ($trimmed === '') {
            self::invalid(ErrorCodes::VALIDATION_INVALID_VALUE, $path, $name);
        }
        if (mb_strlen($trimmed) >= 200) {
            self::invalidBecause(ErrorCodes::VALIDATION_INVALID_VALUE, $path, 'too-long', $name);
        }
        return $trimmed;
    }

    /**
     * Refuses a folder name like the API's schema: trimmed, 1 to 100 characters, not `.` or `..`
     * and without a slash. The name as the API keeps it, trimmed.
     */
    private static function folderName(array $json): string
    {
        $name = $json['name'] ?? null;
        if (!is_string($name)) {
            self::invalidMember('validation/invalid-type', '', $json, 'name');
        }
        $trimmed = trim($name);
        if ($trimmed === '') {
            self::invalid('validation/too-small', 'name', $name);
        }
        if (mb_strlen($trimmed) > 100) {
            self::invalid('validation/too-big', 'name', $name);
        }
        if ($trimmed === '.' || $trimmed === '..') {
            self::invalidBecause(ErrorCodes::VALIDATION_INVALID_VALUE, 'name', 'reserved', $name);
        }
        if (str_contains($trimmed, '/')) {
            self::invalidBecause(ErrorCodes::VALIDATION_INVALID_VALUE, 'name', 'slash', $name);
        }
        return $trimmed;
    }

    /** @return list<string> the folder names in a path such as `users/123`, from the root down */
    private static function folderNames(string $path): array
    {
        return array_map(trim(...), explode('/', $path));
    }

    /**
     * An upload's `folder` as the API reads it: up to 10 folder names separated by slashes, sent
     * instead of `folderId`.
     */
    private static function checkUploadFolder(array $options): void
    {
        $folder = $options['folder'] ?? null;
        if ($folder === null) {
            return;
        }
        if (!is_array($folder)) {
            self::invalid('validation/invalid-type', 'folder', $folder);
        }
        $path = $folder['path'] ?? null;
        if (!is_string($path)) {
            self::invalidMember('validation/invalid-type', 'folder', $folder, 'path');
        }
        if (array_key_exists('createIfMissing', $folder) && !is_bool($folder['createIfMissing'])) {
            self::invalid('validation/invalid-type', 'folder.createIfMissing', $folder['createIfMissing']);
        }
        $names = self::folderNames($path);
        $invalid = array_filter($names, static fn (string $name): bool => in_array($name, ['', '.', '..'], true) || mb_strlen($name) > 100);
        if ($invalid !== [] || count($names) > self::MAX_FOLDER_PATH_DEPTH) {
            self::invalid('validation/invalid-value', 'folder.path', $path);
        }
        if (isset($options['folderId'])) {
            self::fail(ErrorCodes::VALIDATION_INVALID_REQUEST, null, 'Send either folderId or folder');
        }
    }

    /** A request the API's schema refuses for an unknown field `$key` in the object at `$parent`. */
    private static function unknownField(string $parent, string $key): never
    {
        throw new MockValidationIssue(ErrorCodes::VALIDATION_UNKNOWN_FIELD, $parent, true, null, $key);
    }

    /**
     * A query value for a whole-number field as the API reads it: a string of a whole number is
     * that number; anything else stays as sent, as the API reports a value its conversion didn't
     * make a whole number (such as `1.5`) as the string sent.
     */
    private static function queryInteger(mixed $value): mixed
    {
        if (!is_string($value) || trim($value) === '' || !is_numeric(trim($value))) {
            return $value;
        }
        $number = trim($value) + 0;
        return is_int($number) || (is_finite($number) && floor($number) === $number) ? $number : $value;
    }

    /** Normalizes a metadata map or legacy `[{ id, value }]` array into a `[fieldId => value]` map. */
    private static function normalizeMetadata(mixed $metadata): array
    {
        if (is_array($metadata) && array_is_list($metadata)) {
            $result = [];
            foreach ($metadata as $item) {
                if (self::isObject($item) && is_string($item['id'] ?? null)) {
                    $result[$item['id']] = $item['value'] ?? null;
                }
            }
            return $result;
        }
        return self::isObject($metadata) ? $metadata : [];
    }

    /**
     * Refuses `metadata` the API's schema refuses: it is null, a plain `{ [fieldId]: value }` map,
     * or a legacy `[{ id, value }]` array with at most 100 entries and 16 KiB as JSON.
     */
    private static function checkMetadata(mixed $metadata): void
    {
        if ($metadata === null) {
            return;
        }
        if (is_array($metadata) && array_is_list($metadata)) {
            foreach ($metadata as $index => $item) {
                if (!self::isObject($item)) {
                    self::invalid('validation/invalid-type', "metadata.$index", $item);
                }
                if (!array_key_exists('id', $item)) {
                    self::invalid('validation/invalid-type', "metadata.$index.id");
                }
                if (!is_string($item['id'])) {
                    self::invalid('validation/invalid-type', "metadata.$index.id", $item['id']);
                }
                if ($item['id'] === '' || mb_strlen($item['id']) >= 256) {
                    self::invalid('validation/invalid-value', "metadata.$index.id", $item['id']);
                }
                if (!array_key_exists('value', $item)) {
                    self::invalid('validation/invalid-value', "metadata.$index.value");
                }
            }
            $encoded = json_encode($metadata, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
            if (count($metadata) > 100 || ($encoded !== false && strlen($encoded) > 16384)) {
                self::invalid('validation/too-big', 'metadata', $metadata);
            }
            return;
        }
        if (!self::isObject($metadata)) {
            self::invalid('validation/invalid-value', 'metadata', $metadata);
        }
        $encoded = json_encode($metadata, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        if (count($metadata) > 100 || ($encoded !== false && strlen($encoded) > 16384)) {
            self::invalid('validation/too-big', 'metadata', $metadata);
        }
    }

    /** Removes null entries from an input metadata map or legacy array, returning a stored map. */
    private static function cleanMetadata(mixed $metadata): array
    {
        return array_filter(self::normalizeMetadata($metadata), static fn (mixed $value): bool => $value !== null);
    }

    /** Validates asset metadata structure and enforces declared field types (`string`, `number`, `boolean`, `date`, `url`, `select`). */
    private function assertValidMetadata(mixed $metadata): void
    {
        self::checkMetadata($metadata);
        if (!is_array($metadata) || $this->metadataFieldList === []) {
            return;
        }
        $byId = [];
        foreach ($this->metadataFieldList as $field) {
            $byId[$field['id']] = $field;
        }
        $issues = [];
        foreach (self::cleanMetadata($metadata) as $key => $value) {
            $field = $byId[(string) $key] ?? null;
            if ($field === null) {
                continue;
            }
            $path = "metadata.$key";
            switch ($field['type']) {
                case 'string':
                    if (!is_string($value)) {
                        $issues[] = ['path' => $path, 'message' => "Expected a string for $key", 'code' => 'validation/invalid-type'];
                    }
                    break;
                case 'number':
                    if (!is_int($value) && !(is_float($value) && is_finite($value))) {
                        $issues[] = ['path' => $path, 'message' => "Expected a finite number for $key", 'code' => 'validation/invalid-type'];
                    }
                    break;
                case 'boolean':
                    if (!is_bool($value)) {
                        $issues[] = ['path' => $path, 'message' => "Expected a boolean for $key", 'code' => 'validation/invalid-type'];
                    }
                    break;
                case 'date':
                    if (!is_string($value)) {
                        $issues[] = ['path' => $path, 'message' => "Expected an ISO-8601 date string for $key", 'code' => 'validation/invalid-type'];
                    } else {
                        $parsed = date_parse($value);
                        if (!preg_match('/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i', $value)
                            || strtotime($value) === false || ($parsed['error_count'] ?? 1) > 0 || ($parsed['warning_count'] ?? 1) > 0) {
                            $issues[] = ['path' => $path, 'message' => "Expected a valid ISO-8601 date for $key", 'code' => ErrorCodes::VALIDATION_INVALID_VALUE];
                        }
                    }
                    break;
                case 'select':
                    if (!is_string($value)) {
                        $issues[] = ['path' => $path, 'message' => "Expected a string for $key", 'code' => 'validation/invalid-type'];
                    } elseif (!in_array($value, $field['allowedValues'], true)) {
                        $allowed = implode(', ', $field['allowedValues']);
                        $issues[] = ['path' => $path, 'message' => "Expected one of the allowed values for $key: $allowed", 'code' => ErrorCodes::VALIDATION_INVALID_VALUE];
                    }
                    break;
                case 'url':
                    if (!is_string($value)) {
                        $issues[] = ['path' => $path, 'message' => "Expected a URL string for $key", 'code' => 'validation/invalid-type'];
                    } else {
                        $parsed = parse_url($value);
                        $scheme = is_array($parsed) ? strtolower((string) ($parsed['scheme'] ?? '')) : '';
                        if (!is_array($parsed) || !in_array($scheme, ['http', 'https'], true) || ($parsed['host'] ?? '') === '') {
                            $issues[] = ['path' => $path, 'message' => "Expected an HTTP or HTTPS URL for $key", 'code' => ErrorCodes::VALIDATION_INVALID_VALUE];
                        }
                    }
                    break;
            }
        }
        if ($issues === []) {
            return;
        }
        $message = count($issues) === 1
            ? "{$issues[0]['path']}: {$issues[0]['message']}"
            : 'The request has ' . count($issues) . ' problems; details.issues lists each.';
        self::fail(ErrorCodes::VALIDATION_INVALID_REQUEST, 400, $message, ['issues' => $issues]);
    }

    private function requestId(): string { return 'mock-request-' . ++$this->requestCount; }

    private function json(int $status, mixed $data, array $headers = [], ?string $requestId = null): Response
    {
        return new Response($status, ['Content-Type' => 'application/json', 'X-Request-Id' => $requestId ?? $this->requestId()] + $headers,
            json_encode(self::forJson($data), JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    }

    /** Ensures an asset with an empty metadata map encodes as `{}` rather than `[]` in HTTP JSON. */
    private static function forJson(mixed $data): mixed
    {
        if (!is_array($data)) {
            return $data;
        }
        $data = array_map(self::forJson(...), $data);
        if (self::isAsset($data) && ($data['metadata'] ?? null) === []) {
            $data['metadata'] = new \stdClass();
        }
        return $data;
    }

    /** The API's error body: `{ code, message, requestId, traceId, details }`, `requestId` as in the `X-Request-Id` header. */
    private function error(string $code, string $message, ?int $status = null, array $details = [], array $headers = [], ?string $requestId = null): Response
    {
        $requestId ??= $this->requestId();
        $headers = array_filter($headers, fn ($name) => strcasecmp((string) $name, 'X-Request-Id') !== 0, ARRAY_FILTER_USE_KEY);
        return $this->json($status ?? ErrorCodes::STATUSES[$code] ?? 400,
            ['code' => $code, 'message' => $message, 'requestId' => $requestId, 'traceId' => 'mock-trace-' . $code, 'details' => (object) $details], $headers, $requestId);
    }

    private function api(RequestInterface $request, array $parts, array $query, array $json, string $body): ?array
    {
        $method = $request->getMethod();
        $upload = $request->getHeaderLine('X-CalmLens-Upload');
        if (($parts[0] ?? null) === 'projects') {
            if (($parts[1] ?? null) !== $this->projectId) {
                self::fail(ErrorCodes::API_KEY_PROJECT_MISMATCH);
            }
            if (($parts[2] ?? null) === 'metadata-fields' && count($parts) === 4) {
                return match ($method) {
                    'GET' => $this->getMetadataField($parts[3]),
                    'PATCH' => $this->updateMetadataField($parts[3], $json),
                    'DELETE' => $this->deleteMetadataField($parts[3], $query),
                    default => throw new \LogicException("MockServerClient does not emulate $method /metadata-fields/{$parts[3]}; enqueue a response for it"),
                };
            }
            if (($parts[2] ?? null) === 'authors' && count($parts) === 4) {
                return $this->authorRoute($method, $parts[3], $json);
            }
            if (($parts[2] ?? null) === 'authors' && count($parts) === 5 && $method === 'GET' && $parts[4] === 'export') {
                return $this->exportAuthor($parts[3]);
            }
            if (($parts[2] ?? null) === 'authors' && count($parts) === 5 && $method === 'DELETE' && $parts[4] === 'avatar') {
                // The mock keeps no pictures, so there is none to remove.
                return $this->toAuthor($this->author($parts[3]));
            }
            if (($parts[2] ?? null) === 'authors' && count($parts) === 5 && $method === 'PATCH' && $parts[4] === 'profile') {
                return $this->updateAuthorProfile($parts[3], $json);
            }
            if (($parts[2] ?? null) === 'authors' && count($parts) === 5 && $method === 'DELETE' && $parts[4] === 'sessions') {
                // The mock keeps no comments sessions, so there is none to end.
                $this->author($parts[3]);
                return null;
            }
            if (self::isAuthorSignalsRoute($method, $parts)) {
                self::size($query, 'pageSize', 50, 100, true);
                // Like the API; the mock records no signals, so a known author has none.
                $this->author($parts[3]);
                return ['items' => []];
            }
            if (self::isExternalIdRoute($method, $parts)) {
                return $this->assetByExternalId($parts[4]);
            }
            $route = $method . ' ' . implode('/', array_slice($parts, 2));
            return match (true) {
                $route === 'GET events' => $this->listEvents($query),
                $route === 'GET uploaders' => $this->listUploaders($query),
                $route === 'POST uploaders' => $this->createUploader($json),
                $route === 'PUT uploaders' => $this->ensureUploaders($json),
                $route === 'GET settings' => $this->toProjectSettings(),
                $route === 'PUT settings' => $this->replaceProjectSettings($json),
                $route === 'PATCH settings' => $this->updateProjectSettings($json),
                $route === 'GET usage' => $this->toProjectUsage($query),
                $route === 'GET metadata-fields' => $this->toMetadataFields(),
                $route === 'POST metadata-fields' => $this->createMetadataField($json),
                $route === 'PUT metadata-fields' => $this->ensureMetadataFields($json),
                $route === 'PUT lenses' => $this->saveLenses($json['lenses'] ?? []),
                $route === 'GET lenses' => $this->page($this->lenses, $query, Values::json(['lenses', $this->projectId])),
                $route === 'POST lenses' => $this->createLens($json),
                $route === 'GET folders' => $this->listFolders($query),
                $route === 'POST folders' => $this->createFolder($json),
                $route === 'GET authors' => $this->listAuthors($query),
                $route === 'POST discussion-imports' => $this->importDiscussions($this->projectId, $json),
                $route === 'GET threads' => $this->listThreads($this->projectId, $query),
                $route === 'POST threads' => $this->createThread($this->projectId, $json),
                $route === 'GET posts' => $this->listPosts($this->projectId, $query),
                $route === 'GET domains' => $this->listDomains($query),
                $route === 'POST domains' => $this->createDomain($json),
                $route === 'GET shared-pages' => $this->listSharedPages($query),
                $route === 'POST shared-pages' => $this->createSharedPage($json),
                $route === 'GET hash-lists' => $this->page($this->hashLists, $query, $this->projectId . '/hash-lists'),
                $route === 'POST hash-lists' => $this->createHashList($json),
                $route === 'GET policy' => $this->toPolicy($this->policy($this->ensurePolicies())),
                $route === 'PUT policy' => $this->assignPolicy($json),
                $route === 'GET assets' => $this->listAssets($query),
                $route === 'GET assets/search' => $this->search($query),
                $route === 'POST assets/batch' => $this->batch($json),
                $route === 'POST assets' && in_array($upload, ['', 'content', 'part'], true) => $this->createUpload($request, $upload, $query, $json, $body),
                default => throw new \LogicException("MockServerClient does not emulate $route; enqueue a response for it"),
            };
        }
        if (($parts[0] ?? null) === 'policies' && count($parts) <= 3) {
            if (!isset($parts[1])) {
                return match ($method) {
                    'GET' => $this->listPolicies($query),
                    'POST' => $this->createPolicy($json),
                    default => throw new \LogicException("MockServerClient does not emulate $method /policies; enqueue a response for it"),
                };
            }
            return $this->policyRoute($method, $parts[1], $parts[2] ?? '', $json);
        }
        if (($parts[0] ?? null) === 'lenses' && isset($parts[1]) && !isset($parts[2])) {
            return $this->lensRoute($method, $parts[1], $json);
        }
        if (($parts[0] ?? null) === 'uploaders' && isset($parts[1]) && !isset($parts[2])) {
            return match ($method) {
                'GET' => $this->findUploaderById($parts[1]),
                'PATCH' => $this->updateUploader($parts[1], $json),
                'DELETE' => $this->deleteUploader($parts[1]),
                default => throw new \LogicException("MockServerClient does not emulate $method /uploaders/{$parts[1]}; enqueue a response for it"),
            };
        }
        if (($parts[0] ?? null) === 'folders' && isset($parts[1])) {
            return $this->folderRoute($method, $parts[1], $parts[2] ?? '', $json);
        }
        if (($parts[0] ?? null) === 'hash-lists' && isset($parts[1])) {
            return $this->hashListRoute($method, $parts, $query, $json);
        }
        if (($parts[0] ?? null) === 'domains' && isset($parts[1]) && !isset($parts[2])) {
            return $this->domainRoute($method, $parts[1], $json);
        }
        if (($parts[0] ?? null) === 'shared-pages' && isset($parts[1]) && !isset($parts[2])) {
            return $this->sharedPageRoute($method, $parts[1], $json);
        }
        if (($parts[0] ?? null) === 'threads' && isset($parts[1]) && !isset($parts[2])) {
            return $this->threadRoute($method, $parts[1], $json);
        }
        if (($parts[0] ?? null) === 'posts' && isset($parts[1]) && !isset($parts[2])) {
            return $this->postRoute($method, $parts[1], $json);
        }
        if ($method === 'POST' && ($parts[0] ?? null) === 'posts' && isset($parts[1]) && array_slice($parts, 2) === ['decisions']) {
            return $this->decidePost($parts[1], $json);
        }
        if (($parts[0] ?? null) !== 'assets' || !isset($parts[1])) {
            throw new \LogicException("MockServerClient does not emulate $method /" . implode('/', $parts) . '; enqueue a response for it');
        }
        $id = $parts[1];
        $route = $method . ' ' . ($parts[2] ?? '');
        // Like the API, the body is checked against its schema before the asset is looked up.
        if ($route === 'PATCH ') {
            // Like the API's strict schema: a field the asset can't be updated with is refused.
            self::rejectUnknownKeys($json, '', self::ASSET_UPDATE_KEYS);
            $this->assertValidMetadata($json['metadata'] ?? null);
            if (array_key_exists('altText', $json) && $json['altText'] !== null && !is_string($json['altText'])) {
                self::invalid('validation/invalid-type', 'altText', $json['altText']);
            }
            if (array_key_exists('name', $json) && $json['name'] === null) {
                self::invalid('validation/invalid-type', 'name', null);
            }
        }
        if ($route === 'POST review-requests') {
            self::checkReviewNote($json);
            self::checkReporterId($json);
        }
        // Like the API, a trashed asset acts as deleted: only the trash's own operations (retrieving
        // with `includeTrashed`, restoring, deleting with `permanent`) see it, with `assets:trash`.
        // Deleting for good bypasses the trash, so it needs `assets:trash` wherever the asset is.
        $includeTrashed = false;
        $flag = ['GET ' => 'includeTrashed', 'DELETE ' => 'permanent'][$route] ?? null;
        if ($flag !== null) {
            $raw = $query[$flag] ?? null;
            if ($raw !== null && $raw !== 'true' && $raw !== 'false') {
                self::invalid('validation/invalid-type', $flag, $raw);
            }
            $includeTrashed = $raw === 'true';
        }
        if (($route === 'GET ' || $route === 'POST decisions') && !preg_match(self::ASSET_ID_PATTERN, $id)) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_FORMAT, 'assetId', $id);
        }
        $asset = $this->liveAsset($id, $includeTrashed || $route === 'POST restore');
        if ($route === 'DELETE ' && ($asset['parentId'] ?? null) !== null) {
            self::fail(ErrorCodes::ASSET_CHILD_NOT_DELETABLE);
        }
        if ($includeTrashed || $route === 'POST restore') {
            $this->requireGrant('assets:trash', $asset['folderId'] ?? null);
        }
        switch ($route) {
            case 'GET ':
                return $asset;
            case 'GET children':
                return $this->page(array_filter($this->assets, fn ($child) => $child['parentId'] === $id), $query, $id);
            case 'GET similar':
                // Like the API's schema; offline there is no index to compare with, so nothing is found.
                $mode = $query['mode'] ?? 'similar';
                if ($mode !== 'similar' && $mode !== 'duplicates') {
                    self::invalid('validation/invalid-value', 'mode', $mode);
                }
                self::size($query, 'pageSize', 10, 20, true);
                return ['mode' => $mode, 'items' => [], 'status' => 'unavailable'];
            case 'PATCH ':
                $fields = $json;
                // Like the API: an externalId stays unique in the project; null clears a field.
                if (is_string($fields['externalId'] ?? null) && $fields['externalId'] !== '') {
                    $other = $this->externalIdHolder($fields['externalId'], $id);
                    if ($other !== null) {
                        self::fail(ErrorCodes::ASSET_DUPLICATE_EXTERNAL_ID, details: ['assetId' => $other['id']]);
                    }
                }
                if (array_key_exists('metadata', $fields)) {
                    $fields['metadata'] = self::cleanMetadata($fields['metadata']);
                }
                if (is_string($fields['altText'] ?? null)) {
                    $trimmed = trim($fields['altText']);
                    $fields['altText'] = $trimmed === '' ? null : $trimmed;
                }
                return $this->assets[$id] = $this->touch(array_replace($asset, $fields));
            case 'DELETE ':
                return ['asset' => $this->deleteOrTrash($asset, permanent: $includeTrashed)];
            case 'POST restore':
                if (($asset['trashedAt'] ?? null) === null) {
                    self::fail(ErrorCodes::ASSET_NOT_TRASHED, null, 'This asset is not in the trash');
                }
                // Like the API: an asset whose externalId a live asset took while it was in the trash
                // stays there until that externalId is free again.
                $holder = $this->externalIdHolder($asset['externalId'] ?? null, $asset['id']);
                if ($holder !== null) {
                    self::fail(ErrorCodes::ASSET_EXTERNAL_ID_TAKEN, details: ['assetId' => $holder['id']]);
                }
                return $this->restoreTrashed($asset);
            case 'POST rollback':
                return $this->rollbackVersion($asset);
            case 'GET versions':
                return $this->listVersions($asset, $query);
            case 'GET timeline':
                return $this->timeline($id, $query);
            case 'DELETE content':
                return $this->requestedRemoval($asset);
            case 'POST classify-features':
                if ($asset['type'] !== 'image' || $asset['classification']['status'] !== 'completed' || empty($json['features'])) {
                    self::fail(ErrorCodes::VALIDATION_INVALID_REQUEST);
                }
                if ($asset['content']['status'] !== 'stored') {
                    self::fail(ErrorCodes::ASSET_CONTENT_UNAVAILABLE);
                }
                foreach (['personDetection' => 'people', 'faceDetection' => 'faces'] as $key => $field) {
                    if (($json['features'][$key]['enabled'] ?? false) && ($asset['classification'][$key]['status'] ?? null) !== 'evaluated') {
                        $asset['classification'][$key] = ['status' => 'evaluated', $field => []];
                    }
                }
                $this->assets[$id] = $asset;
                return $asset;
            case 'POST retry':
                if ($asset['classification']['status'] !== 'failed' || $asset['classification']['moderation']['decision'] !== null) {
                    self::fail(ErrorCodes::ASSET_NOT_RETRYABLE);
                }
                if ($asset['content']['status'] === 'removed') {
                    self::fail(ErrorCodes::ASSET_CONTENT_UNAVAILABLE);
                }
                // Like the API: back to processing, to be moderated again, with an `asset.retried` event.
                $asset = $this->applyOutcome($asset, 'pending');
                $this->lifecycleEvent('asset.retried', $asset);
                return $this->moderateStored($asset, MockModerationInput::RETRY);
            case 'POST complete':
                return $this->completeBundle($asset);
            case 'POST decisions':
                return $this->reviewerDecision($asset, $json);
            case 'POST review-requests':
                return $this->requestReview($asset, $json);
            case 'POST move':
                // Like the API, a child asset stays in its parent's folder, moving only with it.
                if (($asset['parentId'] ?? null) !== null) {
                    self::fail(ErrorCodes::ASSET_CHILD_NOT_MOVABLE);
                }
                $folder = $json['folder'] ?? null;
                $folderId = $json['folderId'] ?? null;
                if ($folder !== null ? $folderId !== null : !array_key_exists('folderId', $json)) {
                    self::fail(ErrorCodes::VALIDATION_INVALID_REQUEST, null, 'Send either folderId or folder', ['field' => 'folderId']);
                }
                if ($folder !== null) {
                    self::checkUploadFolder(['folder' => $folder]);
                    $folderId = $this->folderAtPath($folder);
                } elseif ($folderId !== null) {
                    $this->folder($folderId);
                }
                return $this->moveWithChildren($asset, $folderId);
            case 'POST parts':
                return $this->uploadPart($asset, $query, $body);
            case 'GET parts':
                return $this->listParts($asset);
        }
        throw new \LogicException("MockServerClient does not emulate $route for an asset; enqueue a response for it");
    }

    /** `GET /projects/:projectId/assets/by-external-id/:externalId`. */
    private static function isExternalIdRoute(string $method, array $parts): bool
    {
        return $method === 'GET' && count($parts) === 5 && $parts[2] === 'assets' && $parts[3] === 'by-external-id';
    }

    /** The project's asset outside the trash with exactly this external ID, like the API, or `asset/not-found`. */
    private function assetByExternalId(string $externalId): array
    {
        return $this->externalIdHolder($externalId) ?? self::fail(ErrorCodes::ASSET_NOT_FOUND, null, 'Asset not found');
    }

    /**
     * The asset outside the trash, other than `$exceptId`, that holds `$externalId`, like the API: a
     * trashed asset keeps its externalId but no longer reserves it, and lookups by external ID skip it.
     */
    private function externalIdHolder(?string $externalId, ?string $exceptId = null): ?array
    {
        if ($externalId === null || $externalId === '') {
            return null;
        }
        foreach ($this->assets as $asset) {
            if ($asset['id'] !== $exceptId && ($asset['externalId'] ?? null) === $externalId && ($asset['trashedAt'] ?? null) === null) {
                return $asset;
            }
        }
        return null;
    }

    /** Like the API's schema: a reporter reference is 1 to 256 characters once trimmed. */
    private static function checkReporterId(array $json): void
    {
        if (!array_key_exists('reporterId', $json)) {
            return;
        }
        if (!is_string($json['reporterId'])) {
            self::invalid('validation/invalid-type', 'reporterId', $json['reporterId']);
        }
        $reporter = trim($json['reporterId']);
        if ($reporter === '') {
            self::invalid('validation/too-small', 'reporterId', $reporter);
        }
        if (mb_strlen($reporter) > self::MAX_REPORTER_ID_LENGTH) {
            self::invalid('validation/too-big', 'reporterId', $reporter);
        }
    }

    /** Like the API's schema, checked before the asset is looked up: a note is 1 to 1499 characters once trimmed. */
    private static function checkReviewNote(array $json): void
    {
        if (!array_key_exists('note', $json)) {
            return;
        }
        if (!is_string($json['note'])) {
            self::invalid('validation/invalid-type', 'note', $json['note']);
        }
        $note = trim($json['note']);
        if ($note === '') {
            self::invalid('validation/too-small', 'note', $note);
        }
        if (mb_strlen($note) > self::MAX_NOTE_LENGTH) {
            self::invalid('validation/too-big', 'note', $note);
        }
    }

    /**
     * The review the queue holds for an asset, or null when none is waiting. A review a decision
     * left waiting (`pendingReview`) gets its ID the first time it is read.
     */
    private function pendingReviewOf(array $asset): ?array
    {
        $pending = $asset['classification']['moderation']['pendingReview'] ?? null;
        if ($pending === null) {
            unset($this->pendingReviews[$asset['id']]);
            return null;
        }
        return $this->pendingReviews[$asset['id']] ??= ['id' => ($this->createId)('rev'), 'assetId' => $asset['id'],
            'reason' => $pending['reason'], 'status' => 'pending', 'note' => null, 'createdAt' => $pending['requestedAt']];
    }

    /**
     * `POST /assets/:assetId/review-requests`, like the API: a held asset is `asset/held`; a child
     * asset and a purged one or one whose content is gone are `asset/not-reviewable` with that
     * `reason`. Every report adds a `reported` history entry and sends `asset.reported`. A review
     * already waiting is returned with 200, the report joining it; otherwise a `reported` review is
     * created with 201. A decided asset's review joins the queue at once, setting its
     * `pendingReview`, with a `review-requested` entry and `asset.review-requested`, with the API
     * key as their actor; for an asset still uploading, being moderated or failed, nothing is
     * queued and `pendingReview` stays null until its decision lands (`joinEarlyReport`). The response's `note` is this report's.
     */
    private function requestReview(array $asset, array $json): array
    {
        if (($asset['content']['safetyHold'] ?? null) !== null) {
            self::fail(ErrorCodes::ASSET_HELD, null, 'Asset is held', ['hold' => 'safety']);
        }
        $decision = $asset['classification']['moderation']['decision'];
        $reason = match (true) {
            ($asset['parentId'] ?? null) !== null => 'child-asset',
            $decision === 'purged' || $asset['content']['status'] === 'removed' => 'content-unavailable',
            default => null,
        };
        if ($reason !== null) {
            self::fail(ErrorCodes::ASSET_NOT_REVIEWABLE, null, 'Asset is not reviewable', ['reason' => $reason]);
        }
        $now = ($this->now)();
        $note = is_string($json['note'] ?? null) ? trim($json['note']) : null;
        $reporterId = is_string($json['reporterId'] ?? null) ? trim($json['reporterId']) : null;
        if ($asset['upload']['status'] === 'uploading' || $asset['classification']['status'] !== 'completed' || $decision === null) {
            // Reported before the decision: nothing is queued, and `pendingReview` stays null, until it lands.
            $early = $this->earlyReports[$asset['id']] ?? null;
            $this->status = $early === null ? 201 : 200;
            $review = $this->earlyReports[$asset['id']] = $early ?? ['id' => ($this->createId)('rev'), 'assetId' => $asset['id'],
                'reason' => 'reported', 'status' => 'pending', 'note' => null, 'createdAt' => $now];
            $this->reported($asset, $review['id'], $note, $reporterId, $now);
            return ['note' => $note] + $review;
        }
        $waiting = $this->pendingReviewOf($asset);
        if ($waiting !== null) {
            $this->reported($asset, $waiting['id'], $note, $reporterId, $now);
            return ['note' => $note] + $waiting;
        }
        $review = ['id' => ($this->createId)('rev'), 'assetId' => $asset['id'], 'reason' => 'reported', 'status' => 'pending',
            'note' => $note, 'createdAt' => $now];
        $this->pendingReviews[$asset['id']] = $review;
        $asset['classification']['moderation']['pendingReview'] = ['requestedAt' => $now, 'reason' => 'reported', 'uncertainCategories' => []];
        $this->assets[$asset['id']] = $asset;
        $this->status = 201;
        // The report, then the queue entry it caused, at the same time.
        $asset = $this->reported($asset, $review['id'], $note, $reporterId, $now);
        $this->assets[$asset['id']] = self::withHistory($asset, self::historyEntry('review-requested', $now, self::API_KEY_ACTOR)
            + ['reviewId' => $review['id'], 'reason' => 'reported', 'uncertainCategories' => []]);
        $facts = [self::nameFact($asset), ['key' => 'asset-type', 'value' => $asset['type']], ['key' => 'review-id', 'value' => $review['id']],
            ['key' => 'automated-status', 'value' => $decision], ['key' => 'review-reason', 'value' => 'reported'],
            ['key' => 'uncertain-categories', 'value' => []]];
        $this->enqueueEvent(['type' => 'asset.review-requested', 'severity' => 'low', 'assetId' => $asset['id'], 'facts' => $facts]);
        return $review;
    }

    /** A report: its `reported` history entry and `asset.reported` event. */
    private function reported(array $asset, string $reviewId, ?string $note, ?string $reporterId, int $now): array
    {
        $asset = $this->assets[$asset['id']] = self::withHistory($asset, self::historyEntry('reported', $now, self::API_KEY_ACTOR)
            + ['reviewId' => $reviewId, 'note' => $note, 'reporterId' => $reporterId]);
        $this->enqueueEvent(['type' => 'asset.reported', 'severity' => 'low', 'assetId' => $asset['id'], 'facts' => [self::nameFact($asset),
            ['key' => 'asset-type', 'value' => $asset['type']], ['key' => 'review-id', 'value' => $reviewId],
            ['key' => 'note', 'value' => $note], ['key' => 'reporter-id', 'value' => $reporterId]]]);
        return $asset;
    }

    private static function flag(mixed $value): bool { return $value === 'true' || $value === true; }

    /** Whether an upload waits for its decision: unless it sends `wait=false`, like the API. */
    private static function waits(array $query): bool { return ($query['wait'] ?? null) !== 'false'; }

    /** A MIME type lower-cased without its parameters. */
    private static function baseMimeType(?string $type): string
    {
        return trim(explode(';', strtolower($type ?? ''), 2)[0]);
    }

    /**
     * The rendered file and preview the API reports for an asset with its content held. Once
     * uploaded, an image renders as itself with a preview that has no ThumbHash yet, and a PDF and
     * browser-safe audio and video render as uploaded. Once processed, a website renders as its
     * screenshot; a document or presentation as a PDF, with its first page as the preview; video
     * and audio as a browser-safe file (MP4 or M4A unless browsers play the upload), audio with a
     * waveform preview and video with no poster; and every preview has its ThumbHash. Text,
     * spreadsheets and other files have neither. The mock decodes nothing, so sizes are unknown,
     * audio has no peaks, and audio and video never get an adaptive stream.
     *
     * @return array{rendered: ?array, preview: ?array}
     */
    private static function rendering(array $asset, bool $processed): array
    {
        $format = $asset['content']['format'] ?? null;
        $mime = self::baseMimeType($format);
        $browserSafe = in_array($mime, self::BROWSER_SAFE_MEDIA_FORMATS, true);
        $unsized = ['width' => null, 'height' => null];
        $preview = fn (array $size) => $size + ['thumbhash' => $processed ? self::THUMBHASH : null, 'averageColor' => $processed ? '#7f7f7f' : null];
        $type = $asset['type'];
        $rendersOnUpload = $type === 'image' || $mime === 'application/pdf' || (in_array($type, ['video', 'audio'], true) && $browserSafe);
        if (!$processed && !$rendersOnUpload) {
            return self::NO_RENDERING;
        }
        // The mock prepares no adaptive stream, and transcribes nothing, so it makes no captions.
        return ['hls' => null, 'captions' => null] + match ($type) {
            'image' => ['rendered' => ['kind' => 'image', 'format' => $format ?? 'image/png'] + $unsized, 'preview' => $preview($unsized)],
            'website' => ['rendered' => ['kind' => 'image', 'format' => 'image/png'] + $unsized, 'preview' => $preview($unsized)],
            'multimedia-document' => in_array($mime, self::SPREADSHEET_MIME_TYPES, true) ? self::NO_RENDERING
                : ['rendered' => ['kind' => 'pdf', 'format' => 'application/pdf'] + $unsized, 'preview' => $processed ? $preview($unsized) : null],
            'video' => ['rendered' => ['kind' => 'video', 'format' => $browserSafe ? $format : 'video/mp4'] + $unsized, 'preview' => null],
            'audio' => ['rendered' => ['kind' => 'audio', 'format' => $browserSafe ? $format : 'audio/mp4'] + $unsized + ($processed ? ['peaks' => []] : []),
                'preview' => $processed ? $preview(self::WAVEFORM_SIZE) : null],
            default => self::NO_RENDERING,
        };
    }

    /**
     * Refuses an upload of `$mime` (an asset of `$type`) over the plan's limit, like the API: in one
     * request, images up to 10 MiB, audio and video up to 50 MiB and other files up to 5,000 MiB;
     * in parts (`$multipart`, at any size below the limit), images up to 20 MiB and audio and video
     * up to 2 GiB. However it is sent, a PDF can be up to 2,000 MiB and another document 50 MiB.
     */
    private static function checkSize(string $mime, string $type, int $size, bool $multipart): void
    {
        $base = self::baseMimeType($mime);
        $limit = match (true) {
            in_array($type, ['video', 'audio'], true) => $multipart ? self::MAX_LONG_MEDIA_BYTES : self::MAX_MEDIA_BYTES,
            $base === 'application/pdf' => self::MAX_PDF_BYTES,
            in_array($base, UploadMimeTypes::DOCUMENTS, true) => self::MAX_OTHER_DOCUMENT_BYTES,
            $type === 'image' => $multipart ? self::MAX_MULTIPART_IMAGE_BYTES : self::MAX_DIRECT_IMAGE_BYTES,
            default => self::MAX_FILE_BYTES,
        };
        if ($size > $limit) {
            self::fail(ErrorCodes::UPLOAD_TOO_LARGE, null, $multipart && $type === 'image' ? 'Multipart image uploads cannot exceed 20 MiB.'
                : 'The file is larger than allowed. details.limitBytes is the limit, and details.source says whether it is the plan\'s (`plan`) or the uploader\'s (`preset`).',
                ['limitBytes' => $limit, 'source' => 'plan']);
        }
    }

    /** Like the API: the parts may not overshoot a declared total, and must reach it at the end. */
    private static function totalSizeError(?int $total, int $received, bool $final): ?string
    {
        return $total !== null && ($received > $total || ($final && $received !== $total)) ? ErrorCodes::UPLOAD_SIZE_MISMATCH : null;
    }

    /** Fails with `$code`, when there is one. */
    private static function failIf(?string $code): void
    {
        if ($code !== null) {
            self::fail($code);
        }
    }

    /**
     * A positive whole number from the query, such as a part number or size, read with
     * `z.coerce.number()` and refused like the API's schema; null when the query doesn't send it.
     */
    private static function queryCount(array $query, string $key): ?int
    {
        return array_key_exists($key, $query) ? self::coercedCount($query[$key], $key) : null;
    }

    /**
     * A whole number from 1 (to `$max`) read as `z.coerce.number().int()` reads `$value`, refused
     * at `$path` like the API's schema: NaN or a fraction is the wrong type, then the range.
     */
    private static function coercedCount(mixed $value, string $path, ?int $max = null): int
    {
        $number = MockValidationIssue::coerced($value);
        if (!is_finite($number) || floor($number) !== (float) $number) {
            self::invalid('validation/invalid-type', $path, $value);
        }
        if ($number < 1) {
            self::invalid('validation/too-small', $path, $value);
        }
        if ($max !== null && $number > $max) {
            self::invalid('validation/too-big', $path, $value);
        }
        return (int) $number;
    }

    /** Like the API: an upload's first request sends its first part; later ones go to uploadPart. */
    private static function checkFirstPart(mixed $partNumber): void
    {
        if (is_int($partNumber) && $partNumber > 1) {
            self::fail(ErrorCodes::UPLOAD_USE_UPLOAD_PART, null, 'Use uploadPart for multipart upload parts after the first part');
        }
    }

    /**
     * `POST /projects/:projectId/assets`, read like the API: a URL or plain text as JSON, a file or a
     * first part as an upload form, its fields in the options part and its transport values in the
     * query. Asset fields in the query are refused.
     */
    private function createUpload(RequestInterface $request, string $upload, array $query, array $json, string $body): array
    {
        $named = array_values(array_intersect(UploadForm::FIELDS, array_keys($query)));
        if ($named !== []) {
            self::fail(ErrorCodes::UPLOAD_OPTIONS_IN_QUERY, null, 'Send the asset\'s fields in the request body, not the query', ['fields' => $named]);
        }
        $queue = !self::waits($query);
        if ($upload === '') {
            $fields = array_diff_key($json, array_flip(['content', 'part', 'sizeInBytes', 'totalSizeInBytes']));
            $multipart = array_key_exists('part', $json);
            if (!is_string($json['name'] ?? null)) {
                self::invalidMember('validation/invalid-type', '', $json, 'name');
            }
            if (array_key_exists('parentId', $json) && $json['parentId'] !== null && !is_string($json['parentId'])) {
                self::invalid('validation/invalid-type', 'parentId', $json['parentId']);
            }
            if (array_key_exists('type', $json)) {
                if ($json['type'] !== 'bundle') {
                    self::invalid('validation/invalid-value', 'type', $json['type']);
                }
                // An open bundle, which has no content of its own and waits for its sub-assets.
                return $this->createAsset($fields, true, null, false, type: 'bundle');
            }
            if (!$multipart && !array_key_exists('content', $json)) {
                return $this->createFromUrl($fields, $queue);
            }
            $text = $json[$multipart ? 'part' : 'content'];
            // As the API does, `content` text without a type is `text/plain`; a part needs its type.
            if (!$multipart && is_array($text) && !array_key_exists('type', $text)) {
                $text['type'] = 'text/plain';
            }
            if (!is_array($text) || !is_string($text['plainText'] ?? null) || !is_string($text['type'] ?? null)) {
                self::invalid('validation/invalid-value', $multipart ? 'part' : 'content', $text);
            }
            if (!$multipart && trim($text['plainText']) === '') {
                self::invalid(ErrorCodes::VALIDATION_INVALID_FORMAT, 'content.plainText', $text['plainText']);
            }
            if ($multipart) {
                self::checkFirstPart(array_key_exists('partNumber', $text) ? self::coercedCount($text['partNumber'], 'part.partNumber') : 1);
            }
            return $this->createAsset(array_replace($fields, ['contentType' => $text['type'], 'isFinal' => $text['isFinal'] ?? false,
                'totalSizeInBytes' => $json['totalSizeInBytes'] ?? null]), $queue, $text['plainText'], $multipart);
        }
        $type = $request->getHeaderLine('Content-Type');
        try {
            $form = UploadForm::parse($type, $body);
        } catch (\UnexpectedValueException $error) {
            self::fail(ErrorCodes::UPLOAD_PAYLOAD_INVALID, null, $error->getMessage());
        }
        if ($form === null) {
            $base = trim(explode(';', $type, 2)[0]);
            self::fail(ErrorCodes::REQUEST_UNSUPPORTED_CONTENT_TYPE, null, 'Send a raw upload as multipart/form-data: an options part, then a file part.',
                ['contentType' => $base === '' ? null : $base]);
        }
        if (!json_decode($form['options']) instanceof \stdClass) {
            self::fail(ErrorCodes::UPLOAD_PAYLOAD_INVALID, null, 'The options part must be a JSON object with the asset\'s fields');
        }
        $options = json_decode($form['options'], true);
        foreach (array_keys($options) as $key) {
            if (!in_array($key, UploadForm::FIELDS, true)) {
                self::unknownField('', (string) $key);
            }
        }
        if (!is_string($options['name'] ?? null)) {
            self::invalidMember('validation/invalid-type', '', $options, 'name');
        }
        $partNumber = self::queryCount($query, 'partNumber');
        $declared = self::queryCount($query, 'sizeInBytes');
        self::queryCount($query, 'totalSizeInBytes');
        $sha256 = self::querySha256($query, 'sha256');
        $totalSha256 = self::querySha256($query, 'totalSha256');
        if ($upload === 'part') {
            self::checkFirstPart($partNumber ?? 1);
        }
        // Like the API, a declared size the file doesn't have refuses the upload before anything is stored.
        if ($declared !== null && $declared !== strlen($form['file'])) {
            self::fail(ErrorCodes::UPLOAD_PAYLOAD_INVALID, null, 'Upload payload is invalid.');
        }
        self::checkSha256($sha256, 'part', $form['file']);
        if ($upload === 'part' && self::flag($query['isFinal'] ?? null)) {
            self::checkSha256($totalSha256, 'file', $form['file']);
        }
        $start = ['sha256' => $sha256, 'totalSha256' => $totalSha256, 'parallel' => self::flag($query['parallelParts'] ?? null), 'sized' => $declared !== null];
        return $this->createAsset($options + ['contentType' => $query['contentType'] ?? '', 'isFinal' => $query['isFinal'] ?? null,
            'totalSizeInBytes' => $query['totalSizeInBytes'] ?? null], $queue, $form['file'], $upload === 'part', start: $start);
    }

    /** The checksum the query sends as `$key`, in lower case, or null. */
    private static function querySha256(array $query, string $key): ?string
    {
        if (!array_key_exists($key, $query)) {
            return null;
        }
        if (!is_string($query[$key]) || preg_match('/^[0-9a-f]{64}$/iD', $query[$key]) !== 1) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_FORMAT, $key, $query[$key]);
        }
        return strtolower($query[$key]);
    }

    /** Refuses bytes that don't have the checksum sent with them, when one was. */
    private static function checkSha256(?string $expected, string $scope, string $bytes): void
    {
        if ($expected !== null && ($received = hash('sha256', $bytes)) !== $expected) {
            self::fail(ErrorCodes::UPLOAD_CHECKSUM_MISMATCH, details: ['scope' => $scope, 'expected' => $expected, 'received' => $received]);
        }
    }

    /**
     * A URL upload: the mock fetches a URL `serveUrl` registered, storing its content and typing it
     * by its content type as an upload of those bytes would be, except that a web page is a
     * `website` and stores nothing. Any other URL is typed by its path's extension, without content.
     */
    private function createFromUrl(array $fields, bool $queue): array
    {
        $url = is_string($fields['url'] ?? null) ? $fields['url'] : null;
        $key = $url === null ? null : self::urlKey($url);
        $served = $key === null ? null : ($this->servedUrls[$key] ?? null);
        if ($served === null) {
            return $this->createAsset($fields, $queue, null, false);
        }
        if (in_array(self::baseMimeType($served['type']), self::WEBSITE_TYPES, true)) {
            return $this->createAsset($fields, $queue, null, false, type: 'website');
        }
        return $this->createAsset(['contentType' => $served['type']] + $fields, $queue, $served['bytes'], false, fetchedFrom: $url);
    }

    /**
     * Stores an uploaded asset from its fields, with `contentType`, `isFinal` and `totalSizeInBytes`
     * for content (`$bytes`); without bytes, it is a URL upload. A URL upload of a served URL
     * (`$fetchedFrom`) has the bytes the URL answered with; `$type` overrides the asset type.
     * `$start` holds a first part's checksums and whether its later parts come in any order.
     *
     * @param array{sha256?: ?string, totalSha256?: ?string, parallel?: bool, sized?: bool} $start
     */
    private function createAsset(array $options, bool $queue, ?string $bytes, bool $multipart, ?string $fetchedFrom = null, ?string $type = null, array $start = []): array
    {
        $sent = $options;
        self::checkProcessingOptions($options['processingOptions'] ?? null, 'processingOptions');
        self::checkUploadFolder($options);
        $isBundle = $type === 'bundle';
        unset($options['type']);
        $options = $this->applyUploader($options, $bytes);
        if (isset($options['policyId']) && !isset($options['parentId'])) {
            $this->policy($options['policyId']);
        }
        $existing = $this->existingAsset($options, !$multipart && !$isBundle);
        if ($existing !== null) {
            return $existing;
        }
        $parentId = $options['parentId'] ?? null;
        if ($isBundle && $parentId !== null) {
            // Like the API (privatePostUploadAsset.ts), a bundle can't be a sub-asset of another.
            self::fail(ErrorCodes::BUNDLE_NESTED, null, 'A bundle can\'t be a sub-asset of another bundle.');
        }
        if ($parentId !== null) {
            // A bundle's sub-assets are always queued: their bundle answers for them.
            $options = $this->asBundleSubAsset($sent, $options, $parentId);
            $queue = true;
        }
        $mime = (string) ($options['contentType'] ?? '');
        $this->assertValidMetadata($options['metadata'] ?? null);
        if (array_key_exists('altText', $options) && $options['altText'] !== null && !is_string($options['altText'])) {
            self::invalid('validation/invalid-type', 'altText', $options['altText']);
        }
        // Like the API: content and a first part must be of a type CalmLens moderates; a URL is exempt.
        if ($bytes !== null && $fetchedFrom === null && !Values::acceptedUploadMimeType($mime)) {
            self::fail(ErrorCodes::UPLOAD_UNSUPPORTED_TYPE, null, Values::refusedUploadMimeTypeMessage($mime), ['mimeType' => $mime, 'source' => 'calmlens']);
        }
        $url = $fetchedFrom ?? ($bytes === null ? ($options['url'] ?? null) : null);
        $type ??= self::kind($fetchedFrom === null ? $mime : self::baseMimeType($mime), $fetchedFrom === null ? $url : null);
        $size = $bytes === null ? null : strlen($bytes);
        $final = !$multipart || self::flag($options['isFinal'] ?? null);
        $total = isset($options['totalSizeInBytes']) ? (int) $options['totalSizeInBytes'] : null;
        if ($multipart) {
            // Like the API, a declared total is checked before anything is stored, then a single
            // final part as the whole upload, then the part itself.
            if ($total !== null) {
                self::checkSize($mime, $type, $total, true);
            }
            if ($final) {
                self::failIf(self::totalSizeError($total, $size, true));
                self::checkSize($mime, $type, $size, true);
            }
            if (!$final && $size < 5 * self::MIB) {
                self::fail(ErrorCodes::UPLOAD_PAYLOAD_INVALID, null, 'Parts before the last must be at least 5 MiB');
            }
            self::failIf($final ? null : self::totalSizeError($total, $size, false));
            if (!$final && ($start['parallel'] ?? false)) {
                // Like the API, parts in any order need the file's size and the first part's, and more than one part.
                self::failIf($total === null || !($start['sized'] ?? false) ? ErrorCodes::UPLOAD_PAYLOAD_INVALID : null);
                self::failIf($total <= $size ? ErrorCodes::UPLOAD_SIZE_MISMATCH : null);
            }
        } elseif ($bytes !== null && $fetchedFrom === null) {
            self::checkSize($mime, $type, $size, false);
        }
        if (isset($options['folder']) && $parentId === null) {
            $options['folderId'] = $this->folderAtPath($options['folder']);
        } elseif (isset($options['folderId'])) {
            $this->folder($options['folderId']);
        }
        [$externalId, $versionExternalId] = $this->resolveOverwriteExternalId($options);
        $now = ($this->now)();
        $processing = $options['processingOptions'] ?? [];
        $processing['retainContent'] = $processing['retainContent'] ?? $this->toProjectSettings()['settings']['retainContent'];
        $keep = is_array($processing) && ($processing['retainContent'] ?? false) === true;
        // Like the API, only the posts CalmLens uses are kept, and only while the content is held.
        $context = $this->selectContext($options['context']['items'] ?? [], $options['context']['description'] ?? null);
        // Fields the API returns as null when they are not set.
        $asset = [
            'id' => ($this->createId)('asset'), 'projectId' => $this->projectId, 'parentId' => $parentId, 'parentPages' => [],
            'folderId' => $options['folderId'] ?? null, 'uploaderId' => $options['uploaderId'] ?? null,
            'policyId' => $options['policyId'] ?? null,
            'createdAt' => $now, 'updatedAt' => $now, 'name' => $options['name'] ?? null,
            'externalId' => $externalId,
            'externalUrl' => $url ?? ($multipart ? null : ($options['externalUrl'] ?? null)),
            'trashedAt' => null, 'versionExternalId' => $versionExternalId, 'previousAssetId' => null, 'replacedByAssetId' => null,
            'type' => $type, 'metadata' => self::cleanMetadata($options['metadata'] ?? null),
            'authorId' => $options['authorId'] ?? null, 'context' => $context, 'tags' => $options['tags'] ?? [],
            // Written when the asset is decided, when it asks for automatic tagging (`withAutoTags`).
            'autoTags' => [], 'altText' => is_string($options['altText'] ?? null) && trim($options['altText']) !== '' ? trim($options['altText']) : null,
            'autoTaggingStatus' => $this->asksForAutoTagging($processing) ? 'pending' : null,
            'visibility' => $options['visibility'] ?? 'private',
            // Only a bundle has a bundle state; an open bundle expires an hour after it is created.
            'bundle' => $isBundle ? ['status' => 'open', 'expiresAt' => $now + self::BUNDLE_OPEN_MS] : null,
            'content' => ['status' => $keep ? 'stored' : 'temporary', 'removalReason' => null, 'updatedAt' => $now,
                'safetyHold' => null, 'format' => $mime === '' ? null : $mime, 'extension' => null, 'sizeInBytes' => $size,
                // The mock decodes nothing, so the file's own details are unknown.
                'checksums' => null, 'width' => null, 'height' => null, 'durationSeconds' => null, 'pageCount' => null,
                'perceptualHash' => null, 'perceptualHashQuality' => null, 'metadata' => null, 'extractedText' => null, 'maskedText' => null,
                // Like the API, the rendered file and preview come with processing.
                ...self::NO_RENDERING],
            'upload' => ['status' => $final ? 'completed' : 'uploading', 'updatedAt' => $now, 'partsReceived' => $final ? null : 1,
                'expiresAt' => $final ? null : $now + self::UPLOAD_EXPIRY_MS],
            'classification' => ['status' => $final ? 'processing' : 'queued', 'failureReason' => null, 'updatedAt' => $now, 'completedAt' => null,
                // The mock analyses nothing in sections, and never reads test inputs.
                'progress' => null, 'testInput' => false,
                'moderation' => ['decision' => null, 'history' => [], 'decidedBy' => null, 'flaggedCategories' => [], 'masked' => false,
                    'automated' => null, 'review' => null, 'pendingReview' => null, 'regions' => [], 'raw' => null,
                    'timeline' => null],
                // Like the API, a feature's result is null until it has run.
                'ocr' => null, 'linkDetection' => null, 'personDetection' => null, 'faceDetection' => null],
        ];
        if ($bytes !== null && $final) {
            $asset['content'] = array_replace($asset['content'], self::rendering($asset, false));
        }
        $this->assets[$asset['id']] = $asset;
        // Like the API (UploadAuthor.ts), the response reports the author's status as the upload
        // arrived: `active` for an author not seen before, and once a status's `statusUntil` passes.
        // It is never stored on the asset.
        $author = null;
        if (is_string($asset['authorId']) && $asset['authorId'] !== '') {
            $author = $this->uploadAuthor($asset['authorId']);
            $this->touchAuthor($asset['authorId'], $now);
        }
        $withAuthor = fn (array $response) => $author === null ? $response : $response + ['author' => $author];
        $this->processingOptions[$asset['id']] = $processing;
        if ($bytes !== null) {
            $this->content[$asset['id']] = ['type' => $mime, 'bytes' => $bytes];
        }
        if (!$final) {
            $this->uploads[$asset['id']] = ['queue' => $queue, 'total' => $total, 'totalSha256' => $start['totalSha256'] ?? null,
                'partSize' => ($start['parallel'] ?? false) ? $size : null, 'parts' => [1 => ['bytes' => (string) $bytes, 'sha256' => $start['sha256'] ?? null]]];
            return $withAuthor($asset);
        }
        if ($isBundle) {
            // An open bundle waits, queued, until it is completed.
            $asset['classification']['status'] = 'queued';
            $this->assets[$asset['id']] = $asset;
            $this->recordUploaded($asset);
            return $withAuthor($asset);
        }
        return $withAuthor($this->finish($asset, $queue));
    }

    /**
     * An upload joining the open bundle `$parentId` names, as the API takes one (Bundles.ts,
     * resolveBundleForSubAsset, and privatePostUploadAsset.ts): one of the project's bundles, not in
     * the trash, still open, with room for another sub-asset; the fields the upload sent (`$sent`) may
     * not set its external ID, overwrite, returnExisting, folder, visibility or policy. The sub-asset takes the
     * bundle's folder, visibility and policy, and its author unless it names its own.
     */
    private function asBundleSubAsset(array $sent, array $options, mixed $parentId): array
    {
        $bundle = is_string($parentId) ? ($this->assets[$parentId] ?? null) : null;
        if ($bundle === null || ($bundle['trashedAt'] ?? null) !== null) {
            self::fail(ErrorCodes::ASSET_NOT_FOUND, null, 'Asset not found', ['assetId' => $parentId]);
        }
        if ($bundle['type'] !== 'bundle') {
            self::fail(ErrorCodes::BUNDLE_NOT_A_BUNDLE, null, 'This asset is not a bundle.');
        }
        $status = $bundle['bundle']['status'] ?? null;
        if ($status !== 'open') {
            self::fail(ErrorCodes::BUNDLE_CLOSED, null, 'The bundle is no longer open.', ['status' => $status]);
        }
        if (count($this->subAssetsOf($bundle['id'])) >= self::MAX_BUNDLE_SUB_ASSETS) {
            self::fail(ErrorCodes::BUNDLE_TOO_MANY_SUB_ASSETS, null, 'The bundle has as many sub-assets as it can take.', ['limit' => self::MAX_BUNDLE_SUB_ASSETS]);
        }
        foreach (self::BUNDLE_SUB_ASSET_REFUSED_FIELDS as $field) {
            $value = $sent[$field] ?? null;
            if ($value !== null && $value !== false) {
                self::fail(ErrorCodes::BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED, null, "A bundle's sub-asset can't set $field.", ['field' => $field]);
            }
        }
        return ['folderId' => $bundle['folderId'] ?? null, 'visibility' => $bundle['visibility'],
            'policyId' => $bundle['policyId'] ?? null, 'authorId' => $options['authorId'] ?? $bundle['authorId'] ?? null] + $options;
    }

    /** @return list<array> the sub-assets uploaded into the bundle `$bundleId` */
    private function subAssetsOf(string $bundleId): array
    {
        return array_values(array_filter($this->assets, fn (array $asset) => ($asset['parentId'] ?? null) === $bundleId));
    }

    /**
     * `POST /assets/:assetId/complete`, as the API completes a bundle (Bundles.ts, completeBundle):
     * one that is still open and has a sub-asset. It takes no more sub-assets and is `processing` until its
     * decision; the mock decides it as any processing asset, with `completeProcessing` or the
     * `completeProcessing` option.
     */
    private function completeBundle(array $bundle): array
    {
        if ($bundle['type'] !== 'bundle') {
            self::fail(ErrorCodes::BUNDLE_NOT_A_BUNDLE, null, 'This asset is not a bundle.');
        }
        $status = $bundle['bundle']['status'] ?? null;
        if ($status !== 'open') {
            self::fail(ErrorCodes::BUNDLE_CLOSED, null, 'The bundle is no longer open.', ['status' => $status]);
        }
        if ($this->subAssetsOf($bundle['id']) === []) {
            self::fail(ErrorCodes::BUNDLE_EMPTY, null, 'Upload a sub-asset before completing the bundle.');
        }
        $now = ($this->now)();
        $bundle['bundle']['status'] = 'completed';
        $bundle['classification'] = ['status' => 'processing', 'updatedAt' => $now] + $bundle['classification'];
        $bundle['updatedAt'] = $now;
        $this->assets[$bundle['id']] = $bundle;
        if ($this->completesProcessing) {
            $this->completeBundleChildren($bundle['id']);
            return $this->moderateStored($this->assets[$bundle['id']], MockModerationInput::COMPLETE);
        }
        return $bundle;
    }

    /**
     * The status an upload's response reports for its author (UploadAuthor.ts, `statusOf`).
     *
     * @return array{status: string, statusUntil: int|null}
     */
    private function uploadAuthor(string $authorId): array
    {
        $author = $this->authors[$authorId] ?? null;
        if ($author === null || ($author['statusUntil'] !== null && $author['statusUntil'] <= ($this->now)())) {
            return ['status' => 'active', 'statusUntil' => null];
        }
        return ['status' => $author['status'], 'statusUntil' => $author['statusUntil']];
    }

    /**
     * Like the API, a reply's context references the project's own assets, each read for its text:
     * a text asset's own text or the text found in it, to the most CalmLens reads of one post. Only
     * the references CalmLens uses are kept: the most recent ones, newest first, while at most
     * `CONTEXT_USED_ITEMS` posts and `CONTEXT_USED_CHARACTERS` characters allow, returned oldest
     * first; the newest is always kept. References to assets the project doesn't have count for
     * nothing and are listed in `missingItems`; a post whose content isn't retained is refused with
     * `context/content-not-retained`. Null when nothing sent counts.
     *
     * @return array{description?: string, items: list<array{assetId: string}>, missingItems?: list<array{assetId: string}>}|null
     */
    private function selectContext(mixed $items, mixed $description = null): ?array
    {
        $described = [];
        if ($description !== null) {
            if (!is_string($description)) {
                self::invalid('validation/invalid-type', 'context.description', $description);
            }
            $described = ['description' => trim($description)];
            if ($described['description'] === '') {
                self::invalid('validation/too-small', 'context.description', $description);
            }
            // The API counts UTF-16 units.
            if (strlen(mb_convert_encoding($described['description'], 'UTF-16LE', 'UTF-8')) / 2 > self::CONTEXT_MAX_DESCRIPTION) {
                self::invalid('validation/too-big', 'context.description', $description);
            }
        }
        if (!is_array($items) || !array_is_list($items)) {
            self::invalid('validation/invalid-type', 'context.items', $items);
        }
        if (count($items) > self::CONTEXT_MAX_ITEMS) {
            self::invalid('validation/too-big', 'context.items', $items);
        }
        // Like the API's schema, every reference is checked, a malformed asset ID included, before any lookup.
        foreach ($items as $index => $item) {
            if (!is_array($item) || ($item !== [] && array_is_list($item))) {
                self::invalid('validation/invalid-type', "context.items.$index", $item);
            }
            $id = $item['assetId'] ?? null;
            if (!is_string($id)) {
                self::invalidMember('validation/invalid-type', "context.items.$index", $item, 'assetId');
            }
            if (!preg_match(self::ASSET_ID_PATTERN, $id)) {
                self::invalid('validation/invalid-format', "context.items.$index.assetId", $id);
            }
            foreach (array_keys($item) as $key) {
                if ($key !== 'assetId') {
                    self::unknownField("context.items.$index", (string) $key);
                }
            }
        }
        $posts = [];
        $missing = [];
        foreach ($items as ['assetId' => $id]) {
            $asset = $this->assets[$id] ?? null;
            if ($asset === null || $asset['projectId'] !== $this->projectId) {
                $missing[] = ['assetId' => $id];
                continue;
            }
            if (($this->processingOptions[$id]['retainContent'] ?? false) !== true) {
                self::fail(ErrorCodes::CONTEXT_CONTENT_NOT_RETAINED, details: ['assetId' => $id]);
            }
            $posts[] = [['assetId' => $id], $this->contextText($asset)];
        }
        $selected = [];
        $characters = 0;
        for ($index = count($posts) - 1; $index >= 0 && count($selected) < self::CONTEXT_USED_ITEMS; $index--) {
            [$item, $text] = $posts[$index];
            $length = mb_strlen($text, 'UTF-8');
            if ($selected !== [] && $characters + $length > self::CONTEXT_USED_CHARACTERS) {
                break;
            }
            array_unshift($selected, $item);
            $characters += $length;
        }
        if ($selected === [] && $missing === [] && $described === []) {
            return null;
        }
        return $described + ['items' => $selected] + ($missing === [] ? [] : ['missingItems' => $missing]);
    }

    /**
     * The text CalmLens keeps for keyword search: a text upload's bytes while its content is
     * stored, or else its extracted text (such as OCR); empty once its content is gone.
     */
    private function retainedText(array $asset): string
    {
        $bytes = $asset['content']['status'] === 'stored' ? ($this->content[$asset['id']]['bytes'] ?? null) : null;
        $extracted = $asset['content']['extractedText'] ?? null;
        return $bytes !== null && $asset['type'] === 'plaintext-document' ? mb_scrub($bytes, 'UTF-8')
            : (($extracted['type'] ?? null) === 'string' ? $extracted['content'] : '');
    }

    /** An earlier post's text, to the most CalmLens reads of one post; empty once its content is gone. */
    private function contextText(array $asset): string
    {
        $bytes = $asset['content']['status'] === 'removed' ? null : ($this->content[$asset['id']]['bytes'] ?? null);
        $extracted = $asset['content']['extractedText'] ?? null;
        $text = $bytes !== null && $asset['type'] === 'plaintext-document' ? mb_scrub($bytes, 'UTF-8')
            : (($extracted['type'] ?? null) === 'string' ? $extracted['content'] : '');
        return mb_substr(trim($text), 0, self::CONTEXT_MAX_ITEM_CHARACTERS, 'UTF-8');
    }

    /** The uploader `$id`, which must be on. */
    private function uploader(string $id): array
    {
        $found = null;
        foreach ($this->uploaders as $candidate) {
            if ($candidate['id'] === $id) {
                $found = $candidate;
            }
        }
        if ($found === null) {
            self::fail(ErrorCodes::UPLOADER_NOT_FOUND, null, 'Uploader not found.');
        }
        if (!$found['enabled']) {
            self::fail(ErrorCodes::UPLOADER_DISABLED, null, 'This uploader is disabled.');
        }
        return $found;
    }

    /**
     * The uploader fixes the visibility and folder and sets processing defaults.
     * Use the project's default folder when neither the upload nor the uploader names one.
     */
    private function applyUploader(array $options, ?string $bytes): array
    {
        $id = $options['uploaderId'] ?? null;
        if ($id === null) {
            return $options;
        }
        $uploader = $this->uploader($id);
        if ($uploader['folderId'] !== null && isset($options['folderId']) && $options['folderId'] !== $uploader['folderId']) {
            self::fail(ErrorCodes::UPLOADER_FIELD_NOT_ALLOWED, null, 'The uploader sets the folder.', ['field' => 'folderId']);
        }
        if ($uploader['folderId'] !== null && isset($options['folder'])) {
            self::fail(ErrorCodes::UPLOADER_FIELD_NOT_ALLOWED, null, 'The uploader sets the folder.', ['field' => 'folder']);
        }
        if (isset($options['visibility']) && $options['visibility'] !== $uploader['visibility']) {
            self::fail(ErrorCodes::UPLOADER_FIELD_NOT_ALLOWED, null, 'The uploader sets the visibility.', ['field' => 'visibility']);
        }
        // Like the API, replacing an asset by external ID is the uploader's to allow.
        if (($options['overwrite'] ?? false) === true && !$uploader['allowOverwrite']) {
            self::fail(ErrorCodes::UPLOADER_FIELD_NOT_ALLOWED, null, 'This uploader does not allow overwrites.', ['field' => 'overwrite']);
        }
        $allowed = $uploader['allowedContentTypes'];
        if ($allowed !== null && isset($options['contentType']) && !FileTypes::matchesAny($allowed, $options['contentType'])) {
            self::fail(ErrorCodes::UPLOAD_UNSUPPORTED_TYPE, null, 'This uploader does not accept this type.',
                ['source' => 'uploader', 'contentType' => $options['contentType'], 'allowedContentTypes' => $allowed]);
        }
        $size = isset($options['totalSizeInBytes']) ? (int) $options['totalSizeInBytes'] : ($bytes === null ? null : strlen($bytes));
        $limits = array_map(static fn (array $settings): ?int => $settings['maxSizeInBytes'] ?? null, $uploader['byType'] ?? []);
        $limit = FileTypes::largest($limits, $options['contentType'] ?? '') ?? $uploader['maxSizeInBytes'];
        if ($limit && $size !== null && $size > $limit) {
            self::fail(ErrorCodes::UPLOAD_TOO_LARGE, null, 'This upload is larger than the uploader allows.',
                ['limitBytes' => $limit, 'source' => 'uploader']);
        }
        $options['folderId'] = $uploader['folderId'] ?? $options['folderId'] ?? null;
        $options = self::withDefaultFolder($options, $this->toProjectSettings()['settings']);
        $options['visibility'] = $uploader['visibility'];
        $overrides = self::mergePatch([], $options['processingOptions'] ?? []);
        $options['processingOptions'] = self::mergePatch($uploader['processingOptions'] ?? [], $overrides);
        return $options;
    }

    /** Upload options going into `$site`'s default folder when they name no folder. */
    private static function withDefaultFolder(array $options, array $site): array
    {
        $options['folderId'] ??= $site['defaultFolderId'] ?? null;
        return $options;
    }

    /**
     * Moderates an asset whose upload just completed, as the pipeline would: `asset.uploaded` with
     * the asset as it was, then the decision's events.
     */
    private function finish(array $asset, bool $queue): array
    {
        $queue = $queue || self::classifiesInBackground($asset);
        $decision = $this->decisionFor($asset, MockModerationInput::UPLOAD, $queue);
        $stored = $decision->status === 'pending' ? $asset : $this->decided($asset, $decision);
        $this->recordUploaded($asset);
        $this->recordProcessingEvents($stored, $decision);
        return $this->settleVersion($stored);
    }

    /**
     * Like the API, audio, video, documents, websites and plain text over 4 MiB are always
     * moderated in the background, even when the caller waits.
     */
    private static function classifiesInBackground(array $asset): bool
    {
        return in_array($asset['type'], ['audio', 'video', 'multimedia-document', 'website'], true)
            || ($asset['type'] === 'plaintext-document' && ($asset['content']['sizeInBytes'] ?? 0) > 4 * self::MIB);
    }

    /** Asks `moderate` how to decide a processing asset, with its stored content (none once removed). */
    private function decisionFor(array $asset, string $trigger, bool $queued): MockDecision
    {
        $bytes = $asset['content']['status'] === 'removed' ? null : ($this->content[$asset['id']]['bytes'] ?? null);
        $text = $bytes !== null && $asset['type'] === 'plaintext-document' ? mb_scrub($bytes, 'UTF-8') : null;
        return MockDecision::from(($this->moderate)(new MockModerationInput(Asset::constructFrom($this->published($asset)), new MockModerationContent($bytes, $text), $trigger, $queued)));
    }

    /**
     * Stores `$asset` decided as `$decision` says, with its report. The mock reads nothing in an
     * image, so a decided image reports the findings the decision supplies (`withOcr`,
     * `withLinkDetection`, `withPersonDetection`, `withFaceDetection`), and nothing without them,
     * for the features its upload turned on: OCR and person and face detection when requested,
     * link detection unless turned off. Like the API, a face has its `ageRange` only when the
     * upload asked for age estimation. A decided text asset reports link detection, unless turned
     * off, with the links the API would read in its text, or the decision's links when it supplies
     * them, and never any QR codes.
     */
    private function decided(array $asset, MockDecision $decision): array
    {
        $next = self::withAutoTags($this->settle($asset, $decision));
        return $this->assets[$next['id']] = $this->recordModerated($next);
    }

    /** Whether an upload asks for automatic tagging: by its own option, else the project's setting. */
    private function asksForAutoTagging(array $processing): bool
    {
        $own = $processing['features']['autoTagging']['enabled'] ?? null;
        return is_bool($own) ? $own : $this->toProjectSettings()['settings']['autoTaggingEnabled'] === true;
    }

    /**
     * The `auto-tag` batch operation, like the API's requestAutoTagging: an asset not described yet
     * asks for automatic tagging from now on and is tagged in place, as `withAutoTags` tags an
     * upload once it is decided; one still being processed stays `pending` until then. A child
     * asset, or one already described, is left as it is. No event is recorded.
     */
    private function requestAutoTagging(array $asset): void
    {
        if ($asset['parentId'] !== null || ($asset['autoTaggingStatus'] ?? null) === 'done' || ($asset['autoTags'] ?? []) !== []) {
            return;
        }
        $options = $this->processingOptions[$asset['id']] ?? [];
        $options['features']['autoTagging'] = ['enabled' => true];
        $this->processingOptions[$asset['id']] = $options;
        $pending = ['autoTaggingStatus' => 'pending'] + $asset;
        $decided = $asset['classification']['moderation']['decision'] !== null;
        $this->assets[$asset['id']] = $this->touch($decided ? self::withAutoTags($pending) : $pending);
    }

    /**
     * Like the API's automatic tagging (AssetTaggingQueue.ts), at once instead of in a job: a decided
     * asset that asks for it gets fake tags (`mock` and its type) and alt text (`A mock description
     * of <name>`) when it is shown, is a type tagging describes and keeps its content; otherwise its
     * tagging is `skipped`.
     */
    private static function withAutoTags(array $asset): array
    {
        if (($asset['autoTaggingStatus'] ?? null) !== 'pending' || $asset['parentId'] !== null) {
            return $asset;
        }
        $taggable = in_array($asset['type'], ['image', 'audio', 'video', 'plaintext-document', 'multimedia-document'], true)
            && in_array($asset['classification']['moderation']['decision'], ['allowed', 'limited', 'age-restricted'], true)
            && $asset['content']['status'] === 'stored';
        return array_replace($asset, $taggable
            ? ['autoTags' => ['mock', $asset['type']], 'altText' => $asset['altText'] ?? 'A mock description of ' . $asset['name'],
                'autoTaggingStatus' => 'done']
            : ['autoTaggingStatus' => 'skipped']);
    }

    private function settle(array $asset, MockDecision $decision): array
    {
        // Read before the outcome removes content kept only for processing.
        $stored = $asset['content']['status'] !== 'removed' ? ($this->content[$asset['id']]['bytes'] ?? null) : null;
        $image = $asset['type'] === 'image' ? $stored : null;
        $text = $asset['type'] === 'plaintext-document' && $stored !== null ? mb_scrub($stored, 'UTF-8') : '';
        $next = $this->joinEarlyReport($this->applyOutcome($asset, $decision->status, 'policy', $decision->report(($this->now)())));
        if ($next['classification']['status'] !== 'completed') {
            return $next;
        }
        $features = $this->processingOptions[$asset['id']]['features'] ?? null;
        if ($asset['type'] === 'plaintext-document') {
            // Link detection reads text too, as the API does, unless the decision supplies the
            // links; text holds no QR codes.
            if (($features['linkDetection']['enabled'] ?? null) !== false) {
                $links = $decision->linkFindings()['links']
                    ?? array_map(static fn (string $url): array => ['url' => $url, 'source' => 'text'], MockTextLinks::links($text));
                $next['classification']['linkDetection'] = ['status' => 'evaluated', 'qrCodes' => [], 'links' => $links];
            }
            return $this->assets[$next['id']] = $next;
        }
        if ($asset['type'] !== 'image') {
            return $next;
        }
        if ($image !== null) {
            $next = $this->matchHashLists($next, $image);
        }
        if (($features['ocr']['enabled'] ?? null) === true) {
            $ocr = $decision->ocrFindings();
            $next['classification']['ocr'] = ['status' => 'evaluated', 'textRegions' => $ocr['textRegions'] ?? []];
            $text = $ocr['text'] ?? null;
            if ($text !== null && $next['content']['status'] === 'stored') {
                $next['content']['extractedText'] = ['type' => 'string', 'content' => $text];
            }
        }
        if (($features['linkDetection']['enabled'] ?? null) !== false) {
            $next['classification']['linkDetection'] = ['status' => 'evaluated']
                + ($decision->linkFindings() ?? ['qrCodes' => [], 'links' => []]);
        }
        if (($features['personDetection']['enabled'] ?? null) === true) {
            $next['classification']['personDetection'] = ['status' => 'evaluated', 'people' => $decision->personFindings() ?? []];
        }
        if (($features['faceDetection']['enabled'] ?? null) === true) {
            $ages = ($features['faceDetection']['ageEstimation'] ?? null) === true;
            $next['classification']['faceDetection'] = ['status' => 'evaluated', 'faces' => array_map(
                static fn (array $face) => $ages ? $face : array_diff_key($face, ['ageRange' => true]),
                $decision->faceFindings() ?? [],
            )];
            if (isset($features['faceDetection']['require'])) {
                $next['classification']['faceDetection'] += self::faceRequirementResult(
                    (array) $features['faceDetection']['require'], $next['classification']['faceDetection']['faces']);
            }
        }
        return $this->assets[$next['id']] = $next;
    }

    /**
     * Gives a decided image its hash and the project's hash list matches, as the API records them.
     * The mock computes no PDQ hash: an image's `content.perceptualHash` is the SHA-256 of its bytes
     * in lowercase hex, with quality 100, unless `setPerceptualHash` declared one for those bytes. An
     * entry matches a hash up to 31 bits away, so different images' SHA-256 stand-ins never match,
     * and an entry taken from an image matches the same bytes at distance 0. Hashes below quality 50
     * never match. A match takes its list's action, except that a block list only flags matches more
     * than 16 bits away; blocking matches come first, then the closest. A block raises an allowed,
     * limited or age-restricted decision to `blocked`, with `source` `hash-list`, and a flag only
     * records the match.
     */
    private function matchHashLists(array $asset, string $bytes): array
    {
        ['hash' => $hash, 'quality' => $quality] = $this->perceptualHashes[$bytes] ?? ['hash' => hash('sha256', $bytes), 'quality' => 100];
        $asset['content']['perceptualHash'] = $hash;
        $asset['content']['perceptualHashQuality'] = $quality;
        $matches = [];
        foreach ($quality < self::HASH_MATCH_MIN_QUALITY ? [] : $this->hashListEntries as $entry) {
            $list = $this->hashLists[$entry['hashListId']] ?? null;
            if ($list === null || ($entry['quality'] !== null && $entry['quality'] < self::HASH_MATCH_MIN_QUALITY)) {
                continue;
            }
            $distance = self::hashDistance($hash, $entry['hash']);
            if ($distance <= self::HASH_MATCH_MAX_DISTANCE) {
                $matches[] = ['source' => 'hash-list', 'hashListId' => $list['id'], 'hashListEntryId' => $entry['id'], 'distance' => $distance,
                    'action' => $list['action'] === 'block' && $distance <= self::HASH_BLOCK_MAX_DISTANCE ? 'block' : 'flag'];
            }
        }
        // Blocking matches first, then the closest, then in the order the entries were added (usort is stable).
        usort($matches, fn (array $a, array $b): int => [$a['action'] === 'block' ? 0 : 1, $a['distance']] <=> [$b['action'] === 'block' ? 0 : 1, $b['distance']]);
        $matches = array_slice($matches, 0, self::MAX_RECORDED_HASH_MATCHES);
        $moderation = &$asset['classification']['moderation'];
        if ($matches !== []) {
            $blocks = array_filter($matches, fn (array $match): bool => $match['action'] === 'block') !== [];
            if ($blocks && in_array($moderation['decision'], ['allowed', 'limited', 'age-restricted'], true)) {
                $moderation['decision'] = 'blocked';
                if (isset($moderation['automated'])) {
                    $moderation['automated']['decision'] = 'blocked';
                    $moderation['automated']['source'] = 'hash-list';
                }
            }
            $moderation['raw'] = ['hashMatches' => $matches] + ($moderation['raw'] ?? []);
        }
        unset($moderation);
        return $this->assets[$asset['id']] = $asset;
    }

    /**
     * Like the API, a report made before the decision joins the review queue once the decision
     * lands, under its own review ID with the reason `reported` and no uncertain categories: one
     * review, even when the decision asked for one too. Failed processing, or a decision that
     * can't be reviewed (purged, or its content gone), queues none; a failed asset can be reported
     * again, and that report joins the queue once a retry decides it.
     */
    private function joinEarlyReport(array $asset): array
    {
        $id = $asset['id'];
        $review = $this->earlyReports[$id] ?? null;
        if ($review === null || $asset['classification']['status'] === 'processing') {
            return $asset;
        }
        unset($this->earlyReports[$id]);
        if ($asset['classification']['status'] !== 'completed') {
            return $asset;
        }
        $moderation = &$asset['classification']['moderation'];
        if ($moderation['decision'] === 'purged' || $asset['content']['status'] === 'removed') {
            $moderation['pendingReview'] = null;
            unset($this->pendingReviews[$id]);
        } else {
            $moderation['pendingReview'] = ['requestedAt' => $review['createdAt'], 'reason' => 'reported', 'uncertainCategories' => []];
            $this->pendingReviews[$id] = $review;
            $this->joinedReports[$id] = true;
        }
        unset($moderation);
        return $this->assets[$id] = $asset;
    }

    /** Asks `moderate` (unless `$decision` is given) and settles a processing asset; `pending` leaves it processing. */
    private function moderateStored(array $asset, string $trigger, ?MockDecision $decision = null): array
    {
        $decision ??= $asset['type'] === 'bundle'
            ? $this->bundleDecision($asset, $trigger)
            : $this->decisionFor($asset, $trigger, true);
        if ($decision->status === 'pending') {
            return $asset;
        }
        $stored = $this->decided($asset, $decision);
        $this->recordProcessingEvents($stored, $decision);
        return $this->settleVersion($stored);
    }

    private function completeBundleChildren(string $bundleId): void
    {
        $children = $this->subAssetsOf($bundleId);
        usort($children, static fn (array $a, array $b): int => ($a['createdAt'] <=> $b['createdAt']) ?: strcmp($a['id'], $b['id']));
        foreach ($children as $child) {
            $current = $this->assets[$child['id']] ?? null;
            if ($current !== null && $current['classification']['status'] === 'processing' && $current['upload']['status'] === 'completed') {
                $this->moderateStored($current, MockModerationInput::COMPLETE);
            }
        }
    }

    private static function bundleOutcomeRank(string $status): int
    {
        return match ($status) {
            'purged' => 6,
            'blocked' => 5,
            'failed' => 4,
            'pending' => 3,
            'age-restricted' => 2,
            'limited' => 1,
            default => 0,
        };
    }

    private function bundleDecision(array $bundle, string $trigger): MockDecision
    {
        $children = $this->subAssetsOf($bundle['id']);
        usort($children, static fn (array $a, array $b): int => ($a['createdAt'] <=> $b['createdAt']) ?: strcmp($a['id'], $b['id']));
        if ($children === []) {
            return $this->decisionFor($bundle, $trigger, true);
        }
        $winning = 'allowed';
        $childOutcomes = [];
        foreach ($children as $child) {
            $clsStatus = $child['classification']['status'];
            $childDecision = $child['classification']['moderation']['decision'] ?? null;
            $effective = 'pending';
            if ($childDecision === 'purged') {
                $effective = 'purged';
            } elseif ($childDecision === 'blocked') {
                $effective = 'blocked';
            } elseif ($clsStatus === 'failed') {
                $effective = 'failed';
            } elseif ($clsStatus === 'completed' && $childDecision !== null && $childDecision !== 'pending') {
                $effective = $childDecision;
            }
            $childOutcomes[] = $effective;
            if (self::bundleOutcomeRank($effective) > self::bundleOutcomeRank($winning)) {
                $winning = $effective;
            }
        }
        if ($winning === 'pending' || $winning === 'failed') {
            return MockDecision::of($winning);
        }
        $decision = MockDecision::of($winning);
        if ($winning !== 'allowed') {
            $flagScores = [];
            foreach ($children as $i => $child) {
                if ($childOutcomes[$i] !== $winning) {
                    continue;
                }
                $mod = $child['classification']['moderation'];
                $rawCats = $mod['raw']['categories'] ?? [];
                foreach ($mod['flaggedCategories'] ?? [] as $cat) {
                    $rawScore = $rawCats[$cat]['score'] ?? null;
                    $score = (is_int($rawScore) || is_float($rawScore)) && $rawScore >= 0.5 ? $rawScore : 1.0;
                    if (!isset($flagScores[$cat]) || $score > $flagScores[$cat]) {
                        $flagScores[$cat] = $score;
                    }
                }
            }
            foreach ($flagScores as $cat => $score) {
                $decision->flag((string) $cat, $score);
            }
        }
        $bestRegions = [];
        foreach ($children as $child) {
            foreach ($child['classification']['moderation']['regions'] ?? [] as $entry) {
                $reg = $entry['region'] ?? '';
                $regStatus = $entry['status'] ?? '';
                if ($reg === '' || self::bundleOutcomeRank($regStatus) <= self::bundleOutcomeRank($winning)) {
                    continue;
                }
                if (!isset($bestRegions[$reg]) || self::bundleOutcomeRank($regStatus) > self::bundleOutcomeRank($bestRegions[$reg]['status'])) {
                    $bestRegions[$reg] = $entry;
                }
            }
        }
        ksort($bestRegions);
        foreach ($bestRegions as $entry) {
            $decision->region($entry['region'], $entry['status'], $entry['rule'], $entry['category'] ?? null);
        }
        $uncertainCategories = [];
        $hasUncertain = false;
        $hasSampled = false;
        foreach ($children as $child) {
            $review = $child['classification']['moderation']['pendingReview'] ?? null;
            if (!is_array($review)) {
                continue;
            }
            if (($review['reason'] ?? null) === 'uncertain') {
                $hasUncertain = true;
                foreach ($review['uncertainCategories'] ?? [] as $cat) {
                    $uncertainCategories[(string) $cat] = true;
                }
            } elseif (($review['reason'] ?? null) === 'sampled') {
                $hasSampled = true;
            }
        }
        if ($hasUncertain) {
            $ordered = array_values(array_filter(
                Classification::CATEGORIES,
                static fn (string $cat): bool => isset($uncertainCategories[$cat]),
            ));
            $decision->pendingReview('uncertain', $ordered);
        } elseif ($hasSampled) {
            $decision->pendingReview('sampled');
        }
        return $decision;
    }

    /** `asset.uploaded`, as the API records it when an upload completes. */
    private function recordUploaded(array $asset): void
    {
        $this->enqueueEvent(['type' => 'asset.uploaded', 'severity' => 'low', 'assetId' => $asset['id'],
            'facts' => [['key' => 'asset-type', 'value' => $asset['type']], self::nameFact($asset),
                ['key' => 'file-format', 'value' => $asset['content']['format'] ?? null]]]);
    }

    /**
     * The events the pipeline records when it settles an asset: `asset.classified` and the
     * automated `asset.<status>`, or `asset.failed`.
     */
    private function recordProcessingEvents(array $asset, MockDecision $decision): void
    {
        $status = $decision->status;
        if ($status === 'pending') {
            return;
        }
        $event = ['assetId' => $asset['id'], 'actor' => self::AUTOMATED_ACTOR];
        if ($status === 'failed') {
            $this->enqueueEvent($event + ['type' => 'asset.failed', 'severity' => 'high', 'facts' => [self::nameFact($asset),
                ['key' => 'asset-type', 'value' => $asset['type']], ['key' => 'previous-status', 'value' => 'processing'],
                ['key' => 'failure-reason', 'value' => $asset['classification']['failureReason'] ?? 'processing-error']]]);
            return;
        }
        $flagged = $decision->report()['flaggedCategories'];
        // A hash list match can block what the decision allowed.
        $status = $asset['classification']['moderation']['decision'] ?? $status;
        $this->enqueueEvent($event + ['type' => 'asset.classified', 'severity' => 'low', 'facts' => [
            ['key' => 'flagged-categories', 'value' => $flagged], ['key' => 'moderation-status', 'value' => $status],
            ['key' => 'asset-type', 'value' => $asset['type']], self::nameFact($asset)]]);
        $outcome = self::decisionEvent($asset, $status);
        $this->enqueueEvent($event + ['type' => $outcome['type'], 'severity' => $outcome['severity'],
            'facts' => [...$outcome['facts'], ['key' => 'flagged-categories', 'value' => $flagged],
                ['key' => 'asset-type', 'value' => $asset['type']], self::nameFact($asset)]]);
        // `asset.hash-matched` for the closest match, after the decision.
        $match = $asset['classification']['moderation']['raw']['hashMatches'][0] ?? null;
        if ($match !== null) {
            $listId = $match['hashListId'];
            $this->enqueueEvent($event + ['type' => 'asset.hash-matched', 'severity' => 'high', 'facts' => [
                ['key' => 'hash-list-id', 'value' => $listId],
                ['key' => 'hash-list-name', 'value' => $this->hashLists[$listId]['name'] ?? '', 'url' => 'https://calmlens.com/go/hash-list/' . rawurlencode($listId)],
                ['key' => 'distance', 'value' => $match['distance']], ['key' => 'match-action', 'value' => $match['action']],
                ['key' => 'asset-type', 'value' => $asset['type']], self::nameFact($asset)]]);
        }
        if (isset($this->joinedReports[$asset['id']])) {
            unset($this->joinedReports[$asset['id']]);
            $review = $this->pendingReviews[$asset['id']];
            $this->enqueueEvent(['type' => 'asset.review-requested', 'severity' => 'low', 'assetId' => $asset['id'], 'actor' => self::API_KEY_ACTOR,
                'facts' => [self::nameFact($asset), ['key' => 'asset-type', 'value' => $asset['type']], ['key' => 'review-id', 'value' => $review['id']],
                    ['key' => 'automated-status', 'value' => $status], ['key' => 'review-reason', 'value' => 'reported'],
                    ['key' => 'uncertain-categories', 'value' => $asset['classification']['moderation']['pendingReview']['uncertainCategories']]]]);
        }
    }

    /**
     * The type, severity and leading facts of a decision's event, like the API: an image that
     * doesn't meet its upload's face rule isn't reported as allowed.
     */
    private static function decisionEvent(array $asset, string $status): array
    {
        if (self::requirementNotMet($asset) && $status !== 'blocked' && $status !== 'purged') {
            return ['type' => 'asset.requirement-not-met', 'severity' => 'low', 'facts' => [
                ['key' => 'feature', 'value' => 'face-detection'],
                ['key' => 'unmet-reason', 'value' => $asset['classification']['faceDetection']['unmetReason']],
                ['key' => 'moderation-status', 'value' => $status],
            ]];
        }
        return ['type' => 'asset.' . $status, 'severity' => in_array($status, ['allowed', 'limited'], true) ? 'low' : 'high', 'facts' => []];
    }

    private static function requirementNotMet(array $asset): bool
    {
        return ($asset['classification']['faceDetection']['requirement'] ?? null) === 'not-met';
    }

    /** How the faces found compare with the upload's rule; only large, confident detections count. */
    private static function faceRequirementResult(array $rule, array $faces): array
    {
        $count = count(array_filter($faces, static fn (array $face): bool => $face['confidence'] >= 0.9 && $face['box']['width'] >= 0.1));
        if ($count < ($rule['min'] ?? 0)) {
            return ['requirement' => 'not-met', 'unmetReason' => 'too-few'];
        }
        if (isset($rule['max']) && $count > $rule['max']) {
            return ['requirement' => 'not-met', 'unmetReason' => 'too-many'];
        }
        return ['requirement' => 'met'];
    }

    /** An asset's name with its portal link, as event facts carry it. */
    private static function nameFact(array $asset): array
    {
        return ['key' => 'asset-name', 'value' => $asset['name'], 'url' => 'https://calmlens.com/go/asset/' . $asset['id']];
    }

    /** What an unfinished multipart upload has received. */
    private function listParts(array $asset): array
    {
        $upload = $this->uploads[$asset['id']] ?? self::fail(ErrorCodes::UPLOAD_NOT_OPEN);
        ksort($upload['parts']);
        $parts = [];
        foreach ($upload['parts'] as $number => $part) {
            $parts[] = ['partNumber' => $number, 'sizeInBytes' => strlen($part['bytes']), 'sha256' => $part['sha256']];
        }
        return ['assetId' => $asset['id'], 'parallel' => $upload['partSize'] !== null, 'partSizeInBytes' => $parts[0]['sizeInBytes'],
            'totalSizeInBytes' => $upload['total'], 'expiresAt' => $asset['upload']['expiresAt'], 'parts' => $parts];
    }

    /**
     * Checks a part of an upload started with `parallelParts`, whose parts come in any order: null when
     * the upload has it already, otherwise whether it is the last one missing.
     */
    private static function parallelPart(array $upload, int $number, int $size, ?string $sha256): ?bool
    {
        $count = intdiv($upload['total'] + $upload['partSize'] - 1, $upload['partSize']);
        if ($number > $count) {
            self::fail(ErrorCodes::UPLOAD_PART_INVALID_NUMBER, details: ['partCount' => $count, 'receivedPartNumber' => $number]);
        }
        $expected = $number === $count ? $upload['total'] - ($count - 1) * $upload['partSize'] : $upload['partSize'];
        if ($size !== $expected) {
            self::fail(ErrorCodes::UPLOAD_SIZE_MISMATCH, details: ['expectedSizeInBytes' => $expected, 'receivedSizeInBytes' => $size]);
        }
        if (!isset($upload['parts'][$number])) {
            return count($upload['parts']) + 1 === $count;
        }
        $stored = $upload['parts'][$number]['sha256'];
        if ($sha256 !== null && $stored !== null && $sha256 !== $stored) {
            self::fail(ErrorCodes::UPLOAD_PART_CONFLICT, details: ['partNumber' => $number]);
        }
        return null;
    }

    /** Continues a multipart upload, in the API's order of checks. */
    private function uploadPart(array $asset, array $query, string $bytes): array
    {
        $id = $asset['id'];
        // Like the API, the query is checked against its schema first.
        $number = self::queryCount($query, 'partNumber') ?? 0;
        $declared = self::queryCount($query, 'sizeInBytes');
        if ($asset['upload']['status'] !== 'uploading') {
            self::fail(ErrorCodes::UPLOAD_NOT_OPEN);
        }
        $sha256 = self::querySha256($query, 'sha256');
        $final = self::flag($query['isFinal'] ?? null);
        $upload = $this->uploads[$id] ?? ['queue' => false, 'total' => null, 'totalSha256' => null, 'partSize' => null, 'parts' => []];
        if ($upload['partSize'] !== null) {
            $final = self::parallelPart($upload, $number, strlen($bytes), $sha256);
            if ($final === null) {
                return $asset;
            }
        } else {
            $expected = ($asset['upload']['partsReceived'] ?? 0) + 1;
            // Like the API, an upload has at most 10,000 parts.
            if ($number !== $expected || $number > self::MAX_UPLOAD_PARTS) {
                self::fail(ErrorCodes::UPLOAD_PART_INVALID_NUMBER, null, "Expected part $expected", ['expectedPartNumber' => $expected, 'receivedPartNumber' => $number]);
            }
        }
        self::checkSha256($sha256, 'part', $bytes);
        // Like the API, a declared size the part doesn't have refuses it before anything is stored.
        if ($declared !== null && $declared !== strlen($bytes)) {
            self::fail(ErrorCodes::UPLOAD_PAYLOAD_INVALID, null, 'Upload payload is invalid.');
        }
        $received = ($asset['content']['sizeInBytes'] ?? 0) + strlen($bytes);
        self::checkSize((string) $asset['content']['format'], $asset['type'], $received, true);
        self::failIf(self::totalSizeError($upload['total'], $received, $final));
        if (!$final && $upload['partSize'] === null && strlen($bytes) < 5 * self::MIB) {
            self::fail(ErrorCodes::UPLOAD_PAYLOAD_INVALID, null, 'Parts before the last must be at least 5 MiB');
        }
        $upload['parts'][$number] = ['bytes' => $bytes, 'sha256' => $sha256];
        ksort($upload['parts']);
        $joined = implode('', array_column($upload['parts'], 'bytes'));
        if ($final && $upload['totalSha256'] !== null && hash('sha256', $joined) !== $upload['totalSha256']) {
            // Like the API, a file that isn't the one declared is removed.
            unset($this->assets[$id], $this->content[$id], $this->uploads[$id], $this->processingOptions[$id]);
            self::checkSha256($upload['totalSha256'], 'file', $joined);
        }
        $this->uploads[$id] = $upload;
        $this->content[$id] = ['type' => $this->content[$id]['type'] ?? (string) $asset['content']['format'], 'bytes' => $joined];
        $now = ($this->now)();
        $asset['content']['sizeInBytes'] = $received;
        // Like the API, a completed upload no longer counts parts.
        $asset['upload'] = ['updatedAt' => $now, 'partsReceived' => $final ? null : count($upload['parts'])]
            + ($final ? ['expiresAt' => null] : []) + $asset['upload'];
        $asset['updatedAt'] = $now;
        $this->assets[$id] = $asset;
        if (!$final) {
            return $asset;
        }
        // `wait=false` queues the final part; without `wait`, the choice saved when the upload started applies.
        $queue = array_key_exists('wait', $query) ? !self::waits($query) : $upload['queue'];
        unset($this->uploads[$id]);
        return $this->finish($this->applyOutcome($asset, 'pending'), $queue);
    }

    /**
     * Moves an asset to an outcome like the pipeline would, and stores it: a decision finishes
     * processing (with its `$report`, when moderation made it), `purged` removes the content (with
     * `$purgeReason`), and finished processing removes content kept only temporarily. Like the API,
     * an asset whose content is held has its rendered file and preview, completed by its decision
     * (with a ThumbHash for its placeholder); removing the content removes them with it, and a
     * safety hold withholds them.
     */
    private function applyOutcome(array $asset, string $outcome, string $purgeReason = 'policy', ?array $report = null): array
    {
        $now = ($this->now)();
        $decided = !in_array($outcome, ['pending', 'failed'], true);
        $status = $decided ? 'completed' : ($outcome === 'failed' ? 'failed' : 'processing');
        $purge = $outcome === 'purged' && $asset['content']['status'] !== 'removed';
        $remove = $purge || ($status === 'completed' && $asset['content']['status'] === 'temporary');
        $held = $asset['content']['status'] !== 'removed' && !$purge && ($asset['content']['safetyHold'] ?? null) === null;
        $asset['content'] = array_replace($asset['content'], $held ? self::rendering($asset, $decided) : self::NO_RENDERING);
        if ($remove) {
            $asset = $this->removeContent($asset, $purge ? $purgeReason : 'retention');
        }
        $asset['upload'] = ['status' => 'completed', 'updatedAt' => $now] + $asset['upload'];
        // Like the API, a failure carries its reason; the mock never decodes content, so it fails processing.
        $asset['classification'] = ['status' => $status, 'failureReason' => $status === 'failed' ? 'processing-error' : null,
            'updatedAt' => $now, 'completedAt' => $decided ? $now : null] + $asset['classification'];
        $asset['classification']['moderation'] = array_replace($asset['classification']['moderation'],
            ['decision' => $decided ? $outcome : null], $report ?? []);
        $asset['updatedAt'] = $now;
        return $this->assets[$asset['id']] = $asset;
    }

    /**
     * DELETE /assets/:id/content, like the API: the record and report stay; stored content,
     * extracted text, metadata, the rendered file and the preview go. Content already removed keeps its reason, and an
     * `asset.content-removed` event is recorded either way.
     */
    /**
     * POST /assets/:id/decisions, like the API: the body is validated, an asset still uploading or
     * processing is refused, a pending asset can only be blocked or purged, and purged content can
     * only be blocked. The same status settles a review the asset is waiting for, recorded as a
     * `decided` entry that leaves the decision as it is, and is refused when none is waiting.
     * Otherwise the status changes and a `decided` entry is added; purging removes the content
     * (after an `asset.content-removed` event), and an `asset.<status>` event records the reviewer's
     * decision with its note and categories. Settling a waiting review also sends
     * `asset.review-completed`. Categories are kept for restricting decisions, each once.
     */
    private function reviewerDecision(array $asset, array $json): array
    {
        [$decision, $note, $categories, $reason] = self::readDecision($json, self::DECISIONS);
        if ($asset['upload']['status'] === 'uploading' || $asset['classification']['status'] === 'processing') {
            self::fail(ErrorCodes::ASSET_PROCESSING);
        }
        $status = $asset['classification']['moderation']['decision'];
        $restrictive = in_array($decision, ['blocked', 'purged'], true);
        if (!$restrictive && $status === null) {
            self::fail(ErrorCodes::ASSET_DECISION_NOT_ALLOWED);
        }
        if ($decision === $status) {
            // Like the API: agreeing with the decision a queued review waits on settles the review,
            // leaving the decision as it is.
            $waiting = $this->pendingReviewOf($asset);
            if ($waiting === null) {
                self::fail(ErrorCodes::ASSET_DECISION_UNCHANGED);
            }
            $asset['classification']['moderation']['pendingReview'] = null;
            unset($this->pendingReviews[$asset['id']]);
            $asset = $this->assets[$asset['id']] = self::withHistory($asset,
                $this->decidedEntry(($this->now)(), $decision, $status, false, $note, $categories, $waiting['id'], reason: $reason));
            $this->reviewCompleted($asset, $waiting['id'], $decision, false, $categories, $note, reason: $reason);
            return $this->settleVersion($asset);
        }
        if (!$restrictive && $status === 'purged') {
            self::fail(ErrorCodes::ASSET_CONTENT_PURGED);
        }
        $waiting = $this->pendingReviewOf($asset);
        $asset['classification']['moderation']['decision'] = $decision;
        // Like the API: an app's own decision settles a review the asset is waiting for.
        $asset['classification']['moderation']['pendingReview'] = null;
        unset($this->pendingReviews[$asset['id']]);
        $asset = self::withReview($asset, $this->decidedEntry(($this->now)(), $decision, $status, true, $note, $categories, $waiting['id'] ?? null,
            reason: $reason));
        $asset = $this->assets[$asset['id']] = $this->touch($asset);
        if ($decision === 'purged') {
            $asset = $this->requestedRemoval($asset, historyReason: 'policy');
        }
        $facts = [['key' => 'asset-type', 'value' => $asset['type']],
            ['key' => 'asset-name', 'value' => $asset['name'], 'url' => 'https://calmlens.com/go/asset/' . $asset['id']],
            ['key' => 'reviewer-name', 'value' => self::API_KEY_REVIEWER_NAME]];
        if ($categories !== []) {
            $facts[] = ['key' => 'reviewer-categories', 'value' => $categories];
        }
        if ($reason !== null) {
            $facts[] = ['key' => 'reason', 'value' => $reason];
        }
        $facts[] = ['key' => 'note', 'value' => $note];
        $event = self::decisionEvent($asset, $decision);
        $this->enqueueEvent(['type' => $event['type'], 'severity' => $event['severity'],
            'title' => $event['type'], 'assetId' => $asset['id'], 'facts' => [...$event['facts'], ...$facts]]);
        if ($waiting !== null) {
            $this->reviewCompleted($asset, $waiting['id'], $decision, true, $categories, $note, reason: $reason);
        }
        return $this->settleVersion($asset);
    }

    /**
     * A decision on an asset or a post as the API's schema reads it. Allowing records no
     * categories or reason.
     *
     * @param list<string> $decisions
     * @return array{string, string, list<string>, ?string}
     */
    private static function readDecision(array $json, array $decisions): array
    {
        $decision = $json['decision'] ?? null;
        if (!is_string($decision) || !in_array($decision, $decisions, true)) {
            self::invalidMember('validation/invalid-value', '', $json, 'decision');
        }
        if (!is_string($json['note'] ?? null)) {
            self::invalidMember('validation/invalid-type', '', $json, 'note');
        }
        $note = trim($json['note']);
        if ($note === '') {
            self::invalid('validation/too-small', 'note', $note);
        }
        if (mb_strlen($note) > 1499) {
            self::invalid('validation/too-big', 'note', $note);
        }
        if ($decision === 'purged' && ($json['confirmPurge'] ?? null) !== true) {
            self::invalidMember('validation/invalid-value', '', $json, 'confirmPurge');
        }
        $categories = self::decisionCategories($json['categories'] ?? null, $decision);
        $reason = array_key_exists('reason', $json) ? self::checkEnum($json['reason'], 'reason', self::DECISION_REASONS) : null;
        return [$decision, $note, $categories, $decision === 'allowed' ? null : $reason];
    }

    /**
     * A decision's `categories`, like the API: each a category, at most one of each, and none kept
     * for `allowed`.
     *
     * @return list<string>
     */
    private static function decisionCategories(mixed $categories, string $decision): array
    {
        if ($categories === null) {
            return [];
        }
        if (!is_array($categories) || !array_is_list($categories)) {
            self::invalid('validation/invalid-type', 'categories', $categories);
        }
        foreach ($categories as $index => $category) {
            if (!is_string($category) || !in_array($category, Classification::CATEGORIES, true)) {
                self::invalid('validation/invalid-value', "categories.$index", $category);
            }
        }
        if (count(array_unique($categories)) !== count($categories)) {
            self::invalid('validation/invalid-value', 'categories', $categories);
        }
        return $decision === 'allowed' ? [] : $categories;
    }

    /**
     * `asset.review-completed` for a queued review a decision settled (ReviewCompletedEvent.ts): the
     * API key's, or a reviewer's in the queue, whose name the mock doesn't know.
     */
    private function reviewCompleted(array $asset, string $reviewId, string $decision, bool $applied, array $categories, ?string $note,
        array $actor = self::API_KEY_ACTOR, ?string $reason = null): void
    {
        $byKey = $actor === self::API_KEY_ACTOR;
        $facts = [self::nameFact($asset), ['key' => 'asset-type', 'value' => $asset['type']], ['key' => 'review-id', 'value' => $reviewId],
            ['key' => 'decision', 'value' => $decision], ['key' => 'applied-to-asset', 'value' => $applied],
            ['key' => 'reviewer-name', 'value' => $byKey ? self::API_KEY_REVIEWER_NAME : null]];
        if ($categories !== []) {
            $facts[] = ['key' => 'reviewer-categories', 'value' => $categories];
        }
        if ($reason !== null) {
            $facts[] = ['key' => 'reason', 'value' => $reason];
        }
        $facts[] = ['key' => 'note', 'value' => $note];
        $this->enqueueEvent(['type' => 'asset.review-completed', 'severity' => 'low', 'assetId' => $asset['id'], 'actor' => $actor, 'facts' => $facts]);
    }

    private function requestedRemoval(array $asset, ?string $batchId = null, string $historyReason = 'requested'): array
    {
        unset($this->content[$asset['id']]);
        // Like the API, a `content-removed` history entry: purged (`policy`) or on request.
        $asset = self::withHistory($asset, self::historyEntry('content-removed', ($this->now)(), self::API_KEY_ACTOR) + ['reason' => $historyReason]);
        if ($asset['content']['status'] !== 'removed') {
            $asset = $this->touch($this->removeContent($asset, 'requested'));
        } else {
            $asset['content'] = array_replace($asset['content'], self::NO_RENDERING);
        }
        $this->assets[$asset['id']] = $asset;
        $this->lifecycleEvent('asset.content-removed', $asset, $batchId);
        return $asset;
    }

    /**
     * The grant a signed URL's asset segment (`sig_…`) carries, when the client's API key signed it
     * for the mock's project: its asset (an ID, or `ext:` and an external ID), its scope (empty for
     * every resource but the original, `o` for the original too, or `@` and a lens for only that
     * lens's images) and its expiry in Unix milliseconds. Null for any other segment.
     *
     * @return ?array{asset: string, scope: string, expiresAt: int}
     */
    private function verifiedGrant(string $segment): ?array
    {
        $body = substr($segment, strlen(AssetGrantSigner::PREFIX));
        $bytes = preg_match('/^[A-Za-z0-9_-]+$/D', $body) ? base64_decode(strtr($body, '-_', '+/'), true) : false;
        if ($bytes === false || strlen($bytes) <= AssetGrantSigner::MAC_BYTES) {
            return null;
        }
        $parts = explode('.', substr($bytes, 0, -AssetGrantSigner::MAC_BYTES), 5);
        if (count($parts) !== 5 || $parts[0] !== 'k1' || !preg_match('/^(|o|@[a-z0-9-]{1,50}|t:[0-9A-Za-z_-]{16})$/D', $parts[3]) || !preg_match('/^[0-9a-z]{1,10}$/D', $parts[2])) {
            return null;
        }
        $expiry = (int) base_convert($parts[2], 36, 10);
        // Like the CDN, only a grant the key signed, byte for byte, counts.
        $expected = AssetGrantSigner::sign($this->apiKey, $this->projectId, $parts[4], $parts[3], $expiry);
        return hash_equals($expected, $segment) ? ['asset' => $parts[4], 'scope' => $parts[3], 'expiresAt' => $expiry * 1000] : null;
    }

    /**
     * Whether a grant's scope serves `$resource` with `$selector` and `$transform` (its lens and
     * options), as the CDN decides (isGrantScopeCovering): `o` serves everything, an empty scope
     * everything but the original, a `t:` scope only that resource with matching normalized
     * transform options, and a lens's scope only that lens's `rendered` and `preview` images, with
     * no overlays of the URL's own; info stays readable.
     *
     * @param array{lens: ?string, options: ?array<string, mixed>} $transform
     */
    private static function grantCovers(string $scope, string $resource, string $selector, array $transform): bool
    {
        if ($scope === 'o') {
            return true;
        }
        if ($scope === '') {
            return $resource !== 'original';
        }
        if ($resource === 'info') {
            return true;
        }
        if (str_starts_with($scope, 't:')) {
            return $resource !== 'original'
                && $selector !== ''
                && AssetGrantSigner::signedTransformSelector($selector) !== ''
                && AssetGrantSigner::transformHash($resource, $selector) === substr($scope, 2);
        }
        return in_array($resource, ['rendered', 'preview'], true)
            && $transform['lens'] === substr($scope, 1)
            && !isset($transform['options']['overlays']);
    }

    /**
     * Fetches a URL of the mock's CDN as a browser would, with a GET and without the API key: a
     * signed asset URL from `cdn->signAssetUrl`, or a public one from `cdn->getAssetUrl`. The request is recorded like any other, and an HTTP error is returned,
     * not thrown.
     */
    public function fetchCdn(string $url): ResponseInterface
    {
        try {
            return $this->browser->sendRequest(new \GuzzleHttp\Psr7\Request('GET', $url));
        } catch (\Psr\Http\Client\ClientExceptionInterface $error) {
            throw CalmLensException::create(SdkErrorCodes::TRANSPORT_ERROR, 'Request failed', previous: $error);
        }
    }

    /**
     * POST /projects/:id/assets/batch. Checks every asset like the API (an ID that is not an
     * asset ID is `validation/invalid-format`, an unknown one `asset/not-found`, as is one in the
     * trash except to `restore` and `delete-permanently`, which need `assets:trash` for each asset,
     * a child asset named by `delete`, `delete-permanently` or `restore` `asset/child-not-deletable`
     * and by `move` `asset/child-not-movable`, and each refuses the whole batch), and
     * each operation's own argument (`tags`, `folderId` or `metadata`, refusing the others), then
     * answers 202 and applies the operation at once, in request order, instead of in the
     * background: `delete` trashes or deletes each asset as DELETE /assets/:id does, and
     * `delete-permanently` deletes it for good as DELETE /assets/:id with `permanent` does;
     * `restore` restores each trashed one; `auto-tag` has each asset ask for automatic tagging and
     * describes it in place (`requestAutoTagging`); `remove-content` removes the content like
     * DELETE /assets/:id/content; `add-tags`, `remove-tags`, `move` and `update-metadata` edit each
     * asset without an event. It answers with a `batch_` ID, which each event it causes names in a
     * `batch-id` fact. Mock assets carry no safety holds, so none is skipped.
     */
    private function batch(array $json): array
    {
        $ids = self::checkAssetIds($json, Assets::MAX_BATCH_ASSETS);
        $operation = $json['operation'] ?? null;
        if (!in_array($operation, Assets::BATCH_OPERATIONS, true)) {
            self::invalidMember('validation/invalid-value', '', $json, 'operation');
        }
        self::checkBatchArguments($json);
        if (array_key_exists('metadata', $json)) {
            $this->assertValidMetadata($json['metadata']);
        }
        // Like the API's schema, each operation takes the one argument it needs and no other.
        $needed = self::BATCH_ARGUMENTS[$operation] ?? null;
        if ($needed !== null && !array_key_exists($needed, $json)) {
            self::invalid('validation/invalid-value', $needed);
        }
        foreach (['tags', 'folderId', 'visibility', 'metadata'] as $field) {
            if ($field !== $needed && array_key_exists($field, $json)) {
                self::invalid('validation/invalid-value', $field, $json[$field]);
            }
        }
        if ($operation === Assets::BATCH_MOVE && $json['folderId'] !== null) {
            $this->folder($json['folderId']);
        }
        $assets = [];
        // Like the API, only restoring and deleting for good see assets in the trash, and both need
        // `assets:trash`: deleting for good bypasses the trash, so wherever the asset is.
        $includeTrashed = in_array($operation, [Assets::BATCH_DELETE_PERMANENTLY, Assets::BATCH_RESTORE], true);
        foreach (array_unique($ids) as $id) {
            $asset = $this->liveAsset($id, $includeTrashed);
            if ($includeTrashed) {
                $this->requireGrant('assets:trash', $asset['folderId'] ?? null);
            }
            // A child is part of its parent's one decision: deleted and restored only with it.
            if (in_array($operation, [Assets::BATCH_DELETE, Assets::BATCH_DELETE_PERMANENTLY, Assets::BATCH_RESTORE], true)
                && ($asset['parentId'] ?? null) !== null) {
                self::fail(ErrorCodes::ASSET_CHILD_NOT_DELETABLE);
            }
            if ($operation === Assets::BATCH_MOVE && ($asset['parentId'] ?? null) !== null) {
                self::fail(ErrorCodes::ASSET_CHILD_NOT_MOVABLE);
            }
            $assets[] = $asset;
        }
        $batchId = ($this->createId)('batch');
        foreach ($assets as $asset) {
            // An earlier asset's tree may have changed or removed this one.
            $asset = $this->assets[$asset['id']] ?? $asset;
            switch ($operation) {
                case Assets::BATCH_DELETE:
                    $this->deleteOrTrash($asset, $batchId);
                    break;
                case Assets::BATCH_DELETE_PERMANENTLY:
                    $this->deleteOrTrash($asset, $batchId, true);
                    break;
                case Assets::BATCH_AUTO_TAG:
                    $this->requestAutoTagging($asset);
                    break;
                case Assets::BATCH_RESTORE:
                    // Like the API, an asset whose externalId a live asset holds stays in the trash.
                    if (($asset['trashedAt'] ?? null) !== null && $this->externalIdHolder($asset['externalId'] ?? null, $asset['id']) === null) {
                        $this->restoreTrashed($asset, $batchId);
                    }
                    break;
                case Assets::BATCH_REMOVE_CONTENT:
                    $this->requestedRemoval($asset, $batchId);
                    break;
                case Assets::BATCH_MOVE:
                    // Its children move with it.
                    $this->moveWithChildren($asset, $json['folderId']);
                    break;
                default:
                    $edited = self::batchEditedValues($asset, $operation, $json);
                    if ($edited !== null) {
                        $this->assets[$asset['id']] = $this->touch(array_replace($asset, $edited));
                    }
            }
        }
        $this->status = 202;
        return ['batchId' => $batchId, 'status' => 'queued', 'assetCount' => count($assets)];
    }

    /** The argument each batch operation needs (POST_ASSET_BATCH_OPERATION_BODY_SCHEMA). */
    private const BATCH_ARGUMENTS = [Assets::BATCH_ADD_TAGS => 'tags', Assets::BATCH_REMOVE_TAGS => 'tags',
        Assets::BATCH_MOVE => 'folderId', Assets::BATCH_SET_VISIBILITY => 'visibility',
        Assets::BATCH_UPDATE_METADATA => 'metadata'];

    /** Checks a batch's `tags`, `folderId`, `visibility` and `metadata` as the API's schema does, when sent. */
    private static function checkBatchArguments(array $json): void
    {
        if (array_key_exists('tags', $json)) {
            $tags = $json['tags'];
            if (!is_array($tags) || !array_is_list($tags)) {
                self::invalid('validation/invalid-type', 'tags', $tags);
            }
            foreach ($tags as $index => $tag) {
                if (!is_string($tag)) {
                    self::invalid('validation/invalid-type', "tags.$index", $tag);
                }
                if (mb_strlen(trim($tag)) >= 200) {
                    self::invalid('validation/invalid-value', "tags.$index", $tag);
                }
            }
            if ($tags === []) {
                self::invalid('validation/too-small', 'tags', $tags);
            }
            if (count($tags) > 50) {
                self::invalid('validation/too-big', 'tags', $tags);
            }
        }
        $folderId = $json['folderId'] ?? null;
        if ($folderId !== null) {
            if (!is_string($folderId)) {
                self::invalid('validation/invalid-type', 'folderId', $folderId);
            }
            if (!preg_match(self::FOLDER_ID_PATTERN, $folderId)) {
                self::invalid('validation/invalid-format', 'folderId', $folderId);
            }
        }
        if (array_key_exists('visibility', $json) && !in_array($json['visibility'], ['public', 'private'], true)) {
            self::invalid('validation/invalid-value', 'visibility', $json['visibility']);
        }
        if (array_key_exists('metadata', $json)) {
            $metadata = $json['metadata'];
            if ($metadata === null) {
                self::invalid('validation/invalid-value', 'metadata', null);
            }
            self::checkMetadata($metadata);
            if (self::normalizeMetadata($metadata) === []) {
                self::invalid('validation/too-small', 'metadata', $metadata);
            }
        }
    }

    /**
     * What a batch edit changes on an asset, as the API applies it (editedValues), or null when it
     * changes nothing: tags added or removed keep the asset's others, and metadata keys are set,
     * a null value removing one.
     */
    private static function batchEditedValues(array $asset, string $operation, array $json): ?array
    {
        $tags = $asset['tags'] ?? [];
        switch ($operation) {
            case Assets::BATCH_ADD_TAGS:
                $added = array_values(array_unique([...$tags, ...array_map('trim', $json['tags'])]));
                return count($added) === count($tags) ? null : ['tags' => $added];
            case Assets::BATCH_REMOVE_TAGS:
                $removing = array_map('trim', $json['tags']);
                $kept = array_values(array_filter($tags, fn (string $tag): bool => !in_array($tag, $removing, true)));
                return count($kept) === count($tags) ? null : ['tags' => $kept];
            case Assets::BATCH_SET_VISIBILITY:
                return ($asset['visibility'] ?? null) === $json['visibility'] ? null : ['visibility' => $json['visibility']];
            default:
                $items = $asset['metadata'] ?? [];
                foreach (self::normalizeMetadata($json['metadata']) as $key => $value) {
                    if ($value === null) {
                        unset($items[(string) $key]);
                    } else {
                        $items[(string) $key] = $value;
                    }
                }
                return self::sameJson($items, $asset['metadata'] ?? []) ? null : ['metadata' => $items];
        }
    }

    /**
     * Like the API (deleteOrTrashAsset): into the project's trash, with its child assets, recording
     * `asset.trashed`; or for good, recording `asset.deleted`, when `$permanent` (DELETE with
     * `permanent=true`, or the `delete-permanently` batch operation) or the project keeps no trash
     * (`trashRetentionDays` 0). Returns the trashed asset, or null once it is deleted for good.
     */
    private function deleteOrTrash(array $asset, ?string $batchId = null, bool $permanent = false): ?array
    {
        if ($permanent || $this->toProjectSettings()['settings']['trashRetentionDays'] === 0) {
            $this->deleteTree($asset['id']);
            $this->unlinkDeletedVersion($asset);
            $this->lifecycleEvent('asset.deleted', $asset, $batchId);
            return null;
        }
        $trashed = $this->setTrashedAt($asset, ($this->now)());
        $this->lifecycleEvent('asset.trashed', $trashed, $batchId);
        return $trashed;
    }

    /** Brings a trashed asset back with its child assets, recording `asset.restored`. */
    private function restoreTrashed(array $asset, ?string $batchId = null): array
    {
        $restored = $this->setTrashedAt($asset, null);
        $this->lifecycleEvent('asset.restored', $restored, $batchId);
        return $restored;
    }

    /** Sets `trashedAt` on the asset and its child assets, as the API's trash does. */
    private function setTrashedAt(array $asset, ?int $trashedAt): array
    {
        foreach ($this->descendantIds($asset['id']) as $id) {
            $this->assets[$id] = $this->touch(['trashedAt' => $trashedAt] + $this->assets[$id]);
        }
        return $this->assets[$asset['id']] = $this->touch(['trashedAt' => $trashedAt] + $asset);
    }

    /** Files the asset and every asset extracted from it, at any depth, in `$folderId`. */
    private function moveWithChildren(array $asset, ?string $folderId): array
    {
        foreach ($this->descendantIds($asset['id']) as $id) {
            $this->assets[$id] = $this->touch(['folderId' => $folderId] + $this->assets[$id]);
        }
        return $this->assets[$asset['id']] = $this->touch(['folderId' => $folderId] + $asset);
    }

    /**
     * The IDs of the asset's descendants: its child assets, theirs, and so on.
     *
     * @return list<string>
     */
    private function descendantIds(string $id): array
    {
        $found = [];
        foreach ($this->assets as $childId => $child) {
            if (($child['parentId'] ?? null) === $id) {
                $found = [...$found, (string) $childId, ...$this->descendantIds((string) $childId)];
            }
        }
        return $found;
    }

    /**
     * The asset an upload with `returnExisting` returns instead of being stored, if there is one.
     * `$whole` is false for a first part and a bundle, which can't ask for it.
     */
    private function existingAsset(array $options, bool $whole): ?array
    {
        $returnExisting = $options['returnExisting'] ?? null;
        if ($returnExisting !== null && !is_bool($returnExisting)) {
            self::invalid('validation/invalid-type', 'returnExisting', $returnExisting);
        }
        // A bundle's sub-asset is refused for it by asBundleSubAsset().
        if ($returnExisting !== true || ($options['parentId'] ?? null) !== null) {
            return null;
        }
        $externalId = $options['externalId'] ?? null;
        if (!is_string($externalId) || $externalId === '' || ($options['overwrite'] ?? false) !== false || !$whole) {
            self::fail(ErrorCodes::VALIDATION_INVALID_REQUEST, null, 'returnExisting needs an externalId, and one whole upload that isn\'t an overwrite',
                ['field' => 'returnExisting']);
        }
        return $this->externalIdHolder($externalId);
    }

    /**
     * The `externalId` and `versionExternalId` an upload is stored with, as the API resolves them
     * (resolveOverwriteExternalId): without `overwrite`, an external ID another asset holds is
     * refused with `asset/duplicate-external-id`; with it, that external ID is only claimed, for
     * settleVersion() to take over once the upload is approved.
     *
     * @return array{0: ?string, 1: ?string}
     */
    private function resolveOverwriteExternalId(array $options): array
    {
        $overwrite = $options['overwrite'] ?? null;
        if ($overwrite !== null && !is_bool($overwrite)) {
            self::invalid('validation/invalid-type', 'overwrite', $overwrite);
        }
        $externalId = $options['externalId'] ?? null;
        $externalId = is_string($externalId) && $externalId !== '' ? $externalId : null;
        if ($overwrite === true && $externalId === null) {
            self::fail(ErrorCodes::VALIDATION_INVALID_REQUEST, null, 'overwrite needs the externalId of the asset to replace', ['field' => 'overwrite']);
        }
        if ($externalId === null) {
            return [null, null];
        }
        $holder = $this->externalIdHolder($externalId);
        if ($holder !== null) {
            if ($overwrite !== true) {
                self::fail(ErrorCodes::ASSET_DUPLICATE_EXTERNAL_ID, details: ['assetId' => $holder['id']]);
            }
            return [null, $externalId];
        }
        return [$externalId, null];
    }

    /**
     * Like the API (settleAssetVersion), after every decision: an overwrite upload still claiming
     * its external ID takes it over once it is approved (allowed or limited, and not held for a
     * person to decide). The earlier holder gives it up, keeping `versionExternalId` and recording
     * `replacedByAssetId` and `asset.replaced`; the new asset records `previousAssetId`. A refused
     * upload keeps waiting, so a reviewer who later allows it moves the external ID then.
     */
    private function settleVersion(array $asset): array
    {
        $externalId = $asset['versionExternalId'] ?? null;
        $claiming = $externalId !== null && ($asset['externalId'] ?? null) === null && ($asset['previousAssetId'] ?? null) === null
            && ($asset['replacedByAssetId'] ?? null) === null && ($asset['parentId'] ?? null) === null && ($asset['trashedAt'] ?? null) === null;
        $moderation = $asset['classification']['moderation'];
        $approved = in_array($moderation['decision'], ['allowed', 'limited'], true)
            && !self::requirementNotMet($asset)
            && !in_array($moderation['pendingReview']['reason'] ?? null, ['held', 'uncertain'], true);
        if (!$claiming || !$approved || $asset['content']['status'] === 'removed') {
            return $asset;
        }
        $previous = $this->externalIdHolder($externalId, $asset['id']);
        if ($previous !== null) {
            // Recorded first, so the event names the external ID the earlier version held.
            $this->lifecycleEvent('asset.replaced', $previous, actor: self::AUTOMATED_ACTOR, replacedByAssetId: $asset['id']);
            $this->assets[$previous['id']] = $this->touch(['externalId' => null, 'versionExternalId' => $externalId,
                'replacedByAssetId' => $asset['id']] + $previous);
        }
        return $this->assets[$asset['id']] = $this->touch(['externalId' => $externalId, 'previousAssetId' => $previous['id'] ?? null] + $asset);
    }

    /**
     * POST /assets/:assetId/rollback, as the API makes an earlier version current again
     * (rollbackAssetVersion): the versions after it leave the chain as standalone assets without
     * an external ID, and it takes the external ID back. The current version is returned as it is;
     * anything else that can't be made current fails with `asset/version-not-restorable` and why.
     */
    private function rollbackVersion(array $asset): array
    {
        if (($asset['externalId'] ?? null) !== null && $asset['externalId'] !== '' && ($asset['replacedByAssetId'] ?? null) === null) {
            return $asset;
        }
        $externalId = $asset['versionExternalId'] ?? null;
        $notRestorable = fn (string $reason) => self::fail(ErrorCodes::ASSET_VERSION_NOT_RESTORABLE, details: ['reason' => $reason]);
        if (($asset['replacedByAssetId'] ?? null) === null || $externalId === null || $externalId === '') {
            $notRestorable('not-a-version');
        }
        if ($asset['content']['status'] === 'removed') {
            $notRestorable('content-removed');
        }
        $moderation = $asset['classification']['moderation'];
        if (!in_array($moderation['decision'], ['allowed', 'limited'], true)
            || self::requirementNotMet($asset)
            || in_array($moderation['pendingReview']['reason'] ?? null, ['held', 'uncertain'], true)) {
            $notRestorable('not-approved');
        }
        $seen = [$asset['id'] => true];
        for ($newer = $this->assets[$asset['replacedByAssetId']] ?? null; $newer !== null && !isset($seen[$newer['id']]);) {
            $seen[$newer['id']] = true;
            $next = $newer['replacedByAssetId'] ?? null;
            // Recorded while the holder still has the external ID, as the event names it.
            if (($newer['externalId'] ?? null) === $externalId && ($newer['trashedAt'] ?? null) === null) {
                $this->lifecycleEvent('asset.replaced', $newer, replacedByAssetId: $asset['id']);
            }
            $this->assets[$newer['id']] = $this->touch(['externalId' => null, 'versionExternalId' => null,
                'previousAssetId' => null, 'replacedByAssetId' => null] + $newer);
            $newer = $next === null ? null : ($this->assets[$next] ?? null);
        }
        return $this->assets[$asset['id']] = $this->touch(['externalId' => $externalId, 'versionExternalId' => null,
            'replacedByAssetId' => null] + $asset);
    }

    /**
     * Keeps a version chain whole when a version is deleted for good, as the API does
     * (unlinkDeletedVersion): its newer version now replaces its older one.
     */
    private function unlinkDeletedVersion(array $asset): void
    {
        $older = $asset['previousAssetId'] ?? null;
        $newer = $asset['replacedByAssetId'] ?? null;
        if ($older !== null && isset($this->assets[$older])) {
            $this->assets[$older] = $this->touch(['replacedByAssetId' => $newer] + $this->assets[$older]);
        }
        if ($newer !== null && isset($this->assets[$newer])) {
            $this->assets[$newer] = $this->touch(['previousAssetId' => $older] + $this->assets[$newer]);
        }
    }

    /**
     * GET /projects/:projectId/assets/:assetId/versions, as the API lists them (listAssetVersions):
     * newest first, from the version holding the external ID back through each one it replaced.
     * `cursor` is the ID of the next, older version, as `nextCursor` gave it.
     */
    private function listVersions(array $asset, array $query): array
    {
        $pageSize = self::size($query, 'pageSize', self::DEFAULT_PAGE_SIZE, self::MAX_PAGE_SIZE, true);
        $cursor = $query['cursor'] ?? null;
        $seen = [];
        if (is_string($cursor) && $cursor !== '') {
            $next = $this->assets[$cursor] ?? null;
        } else {
            $next = $asset;
            $seen[$asset['id']] = true;
            while (($newer = $this->assets[$next['replacedByAssetId'] ?? ''] ?? null) !== null && !isset($seen[$newer['id']])) {
                $seen[$newer['id']] = true;
                $next = $newer;
            }
        }
        $items = [];
        $listed = [];
        while ($next !== null && count($items) < $pageSize && !isset($listed[$next['id']])) {
            $listed[$next['id']] = true;
            $items[] = $next;
            $next = $this->assets[$next['previousAssetId'] ?? ''] ?? null;
        }
        $nextCursor = $next !== null && !isset($listed[$next['id']]) ? $next['id'] : null;
        return ['items' => $items, 'nextCursor' => $nextCursor, 'hasMore' => $nextCursor !== null];
    }



    /** Deletes an asset, its stored child assets and their content. */
    private function deleteTree(string $id): void
    {
        foreach ($this->assets as $childId => $child) {
            if (($child['parentId'] ?? null) === $id) {
                $this->deleteTree((string) $childId);
            }
        }
        unset($this->assets[$id], $this->content[$id], $this->uploads[$id], $this->processingOptions[$id]);
    }

    private function removeContent(array $asset, string $reason): array
    {
        unset($this->content[$asset['id']]);
        $asset['context'] = null;
        $asset['content'] = ['status' => 'removed', 'removalReason' => $reason, 'updatedAt' => ($this->now)(), 'extractedText' => null, 'maskedText' => null,
            'metadata' => null, ...self::NO_RENDERING] + $asset['content'];
        return $asset;
    }

    private function touch(array $record): array
    {
        $record['updatedAt'] = ($this->now)();
        return $record;
    }

    /** Whether a request is a text upload: a JSON body whose `content.plainText` is text, as `text->classify` sends. */
    private static function isTextUpload(RequestInterface $request, string $body): bool
    {
        if ($request->getHeaderLine('X-CalmLens-Upload') !== '' || !str_starts_with($request->getHeaderLine('Content-Type'), 'application/json')) {
            return false;
        }
        $json = json_decode($body, true);
        return is_array($json) && is_array($json['content'] ?? null) && is_string($json['content']['plainText'] ?? null);
    }

    /**
     * A URL upload's type: the type of its path's file extension (`MockUrlAssetTypes`), compared
     * lower-case without the query or fragment, or `website` for any other extension or none. The
     * mock fetches nothing, so the extension stands in for the fetched content's type.
     */
    private static function urlAssetType(string $url): string
    {
        $path = parse_url($url, PHP_URL_PATH);
        if (!is_string($path)) {
            $path = preg_split('/[?#]/', $url, 2)[0] ?? '';
        }
        $slash = strrpos($path, '/');
        $segment = $slash === false ? $path : substr($path, $slash + 1);
        $dot = strrpos($segment, '.');
        return $dot === false ? 'website' : (MockUrlAssetTypes::EXTENSIONS[strtolower(substr($segment, $dot + 1))] ?? 'website');
    }

    private static function kind(string $mime, ?string $url): string
    {
        return match (true) {
            $url !== null => self::urlAssetType($url),
            str_starts_with($mime, 'image/') => 'image',
            str_starts_with($mime, 'video/') => 'video',
            str_starts_with($mime, 'audio/') => 'audio',
            str_starts_with($mime, 'text/') => 'plaintext-document',
            str_contains($mime, 'pdf') || str_contains($mime, 'document') => 'multimedia-document',
            default => 'file',
        };
    }

    private function listAssets(array $query): array
    {
        // Like the API: the trash only with `trashed=true`, and never a version a newer one replaced.
        $trashed = $query['trashed'] ?? null;
        if ($trashed !== null && $trashed !== 'true' && $trashed !== 'false') {
            self::invalid('validation/invalid-type', 'trashed', $trashed);
        }
        $uploaderId = $query['uploaderId'] ?? null;
        $folderId = $query['folderId'] ?? null;
        $subtree = $folderId !== null && $folderId !== '' && $folderId !== 'null' ? $this->folderSubtree((string) $folderId) : null;
        $accept = isset($query['accept']) && $query['accept'] !== '' ? (string) $query['accept'] : null;
        // Like the API (trashListCondition): the trash lists only the folders where the key holds
        // `assets:trash`, and is refused when it holds it nowhere.
        $grants = $this->grants ?? [];
        if ($trashed === 'true' && $grants !== [] && !array_filter($grants, fn ($grant) => is_array($grant) && in_array('assets:trash', (array) ($grant['actions'] ?? []), true))) {
            self::fail(ErrorCodes::AUTH_PERMISSION_DENIED, details: ['permission' => 'assets:trash']);
        }
        $listed = array_filter($this->assets, fn (array $asset): bool => (($asset['trashedAt'] ?? null) !== null) === ($trashed === 'true')
            && ($trashed !== 'true' || $grants === [] || $this->hasGrant($asset['folderId'] ?? null, 'assets:trash'))
            && ($asset['replacedByAssetId'] ?? null) === null && self::fromUploader($asset, $query)
            && ($folderId !== 'null' || ($asset['folderId'] ?? null) === null)
            && ($subtree === null || in_array($asset['folderId'] ?? null, $subtree, true))
            && ($accept === null || FileTypes::matchesAny(FileTypes::parseList($accept), (string) ($asset['content']['format'] ?? ''))));
        return $this->page($listed, $query, Values::json([$this->projectId, $query['filter'] ?? null, $trashed === 'true', $uploaderId, $folderId, $accept]));
    }

    private static function fromUploader(array $asset, array $query): bool
    {
        return !isset($query['uploaderId']) || ($asset['uploaderId'] ?? null) === $query['uploaderId'];
    }

    private function listUploaders(array $query): array
    {
        $uploaders = $this->uploaders;
        return $this->page($uploaders, $query, Values::json(['uploaders', $this->projectId]),
            [['field' => 'createdAt', 'direction' => 'asc']]);
    }

    /**
     * A page size from the query, refused like the API's schema outside 1 to `$max`. With
     * `$coerce`, the schema reads it with `z.coerce.number()`.
     */
    private static function size(array $query, string $key, int $default, int $max, bool $coerce = false): int
    {
        if (!array_key_exists($key, $query)) {
            return $default;
        }
        if ($coerce) {
            return self::coercedCount($query[$key], $key, $max);
        }
        $value = self::queryInteger($query[$key]);
        if (!is_int($value) && !(is_float($value) && floor($value) === $value)) {
            self::invalid('validation/invalid-type', $key, $value);
        }
        if ($value < 1) {
            self::invalid('validation/too-small', $key, $value);
        }
        if ($value > $max) {
            self::invalid('validation/too-big', $key, $value);
        }
        return (int) $value;
    }

    /**
     * GET /projects/:projectId/assets/:assetId/timeline, like the API: refused while a safety hold
     * is on. The mock analyses no audio or video, so it keeps no segments: every timeline is empty,
     * and no cursor continues one.
     */
    private function timeline(string $assetId, array $query): array
    {
        $asset = $this->liveAsset($assetId);
        self::size($query, 'pageSize', self::DEFAULT_PAGE_SIZE, self::MAX_PAGE_SIZE);
        if (($asset['content']['safetyHold'] ?? null) !== null) {
            self::fail(ErrorCodes::ASSET_HELD, null, 'This asset is held', ['hold' => 'safety']);
        }
        if (array_key_exists('cursor', $query)) {
            self::fail(ErrorCodes::CURSOR_INVALID, null, 'The cursor is invalid or belongs to a different query.');
        }
        return ['items' => [], 'nextCursor' => null, 'hasMore' => false];
    }

    /**
     * A `sort` query value as the API reads it: comma-separated fields from `$fields`, each
     * descending when prefixed with `-`, none repeated and at most `$max`; anything else is
     * `validation/invalid-value` at `sort`. Null when the query sends none.
     *
     * @return ?list<array{field: string, direction: string}>
     */
    private static function sort(array $query, array $fields, int $max): ?array
    {
        if (!array_key_exists('sort', $query)) {
            return null;
        }
        $value = $query['sort'];
        if (!is_string($value)) {
            self::invalid('validation/invalid-type', 'sort', $value);
        }
        $sort = [];
        foreach (explode(',', $value) as $part) {
            $part = trim((string) $part);
            $field = ltrim($part, '-');
            if (!preg_match('/^-?[A-Za-z][A-Za-z0-9.]*$/D', $part) || !in_array($field, $fields, true)) {
                self::invalid(ErrorCodes::VALIDATION_INVALID_VALUE, 'sort', $value);
            }
            if (in_array($field, array_column($sort, 'field'), true)) {
                self::invalidBecause(ErrorCodes::VALIDATION_INVALID_VALUE, 'sort', 'duplicate', $value, $field);
            }
            $sort[] = ['field' => $field, 'direction' => str_starts_with($part, '-') ? 'desc' : 'asc'];
        }
        if (count($sort) > $max) {
            self::invalidBecause(ErrorCodes::VALIDATION_INVALID_VALUE, 'sort', 'too-many', $value);
        }
        return $sort;
    }

    /**
     * One keyset page like the API's: the query's `sort` is checked first, like its schema
     * (`$sortFields`, by default `createdAt` or `id`, at most two), then the filter, then the cursor. Ordered by `sort`
     * (`$defaultSort` without one) with an `id` tie-breaker, resuming after the cursor's values. A
     * cursor only continues the query (`$scope` and sort) it came from.
     */
    private function page(array $items, array $query, string $scope, array $defaultSort = [['field' => 'createdAt', 'direction' => 'desc']],
        array $sortFields = ['createdAt', 'id']): array
    {
        $size = self::size($query, 'pageSize', self::DEFAULT_PAGE_SIZE, self::MAX_PAGE_SIZE);
        $sort = self::sort($query, $sortFields, 2) ?: $defaultSort;
        $items = array_values($items);
        if (($query['filter'] ?? '') !== '') {
            $items = array_values(array_filter($items, self::filter((string) $query['filter'])));
        }
        if (!in_array('id', array_column($sort, 'field'), true)) {
            $sort[] = ['field' => 'id', 'direction' => $sort[0]['direction']];
        }
        $compare = fn ($a, $b): int => is_string($a) || is_string($b) ? strcmp((string) $a, (string) $b) : $a <=> $b;
        usort($items, function (array $a, array $b) use ($sort, $compare): int {
            foreach ($sort as $order) {
                $result = $compare($a[$order['field']] ?? null, $b[$order['field']] ?? null);
                if ($result !== 0) {
                    return $order['direction'] === 'desc' ? -$result : $result;
                }
            }
            return 0;
        });
        $signature = Values::json([$scope, $sort]);
        if (isset($query['cursor'])) {
            $decoded = base64_decode((string) $query['cursor'], true);
            $cursor = $decoded === false ? null : json_decode($decoded, true);
            $after = $cursor['values'] ?? null;
            if (!is_array($cursor) || ($cursor['scope'] ?? null) !== $signature || !is_array($after) || !array_is_list($after) || count($after) !== count($sort)) {
                self::fail(ErrorCodes::CURSOR_INVALID, null, 'The cursor is invalid or belongs to a different query.');
            }
            // Keyset: resume strictly after the last returned item's values.
            $items = array_values(array_filter($items, function (array $item) use ($sort, $after, $compare): bool {
                foreach ($sort as $i => $order) {
                    $result = $compare($item[$order['field']] ?? null, $after[$i]);
                    if ($result !== 0) {
                        return ($order['direction'] === 'desc' ? -$result : $result) > 0;
                    }
                }
                return false;
            }));
        }
        $more = count($items) > $size;
        $taken = array_slice($items, 0, $size);
        $last = $taken === [] ? null : $taken[array_key_last($taken)];
        $cursor = $more && $last !== null
            ? base64_encode(Values::json(['scope' => $signature, 'values' => array_map(fn (array $order) => $last[$order['field']] ?? null, $sort)])) : null;
        return ['items' => $taken, 'hasMore' => $more, 'nextCursor' => $cursor];
    }

    /**
     * An RSQL filter like the API's (zodbase/rsql with @rsql/parser): comparisons on the fields in
     * {@see AssetFilters::FIELDS}, each with its own operators, joined by
     * `;` or `and` (which bind tighter) and `,` or `or`, grouped with parentheses. Anything else
     * fails with `filter/invalid`, like the API.
     */
    private static function filter(string $expression): \Closure
    {
        $tokens = self::filterTokens($expression);
        $position = 0;
        $test = self::alternatives($tokens, $position);
        if ($position !== count($tokens)) {
            self::invalidFilter();
        }
        return $test;
    }

    private static function invalidFilter(): never
    {
        self::fail(ErrorCodes::FILTER_INVALID, 400, 'Invalid filter');
    }

    /**
     * The filter's tokens, as `[type, text]` pairs: `value` (unquoted), `quoted` (unescaped),
     * `(`, `)`, `and`, `or` and `operator`. Like @rsql/parser, whitespace separates tokens and an
     * unquoted run stops at a reserved character.
     *
     * @return list<array{string, string}>
     */
    private static function filterTokens(string $expression): array
    {
        $tokens = [];
        $length = strlen($expression);
        $position = 0;
        while ($position < $length) {
            $char = $expression[$position];
            $rest = substr($expression, $position);
            if (str_contains(" \n\t\r", $char)) {
                $position++;
            } elseif ($char === '"' || $char === "'") {
                if (!preg_match('/^' . $char . '((?:[^' . $char . '\\\\]|\\\\.)*)' . $char . '/s', $rest, $match)) {
                    self::invalidFilter();
                }
                $tokens[] = ['quoted', (string) preg_replace('/\\\\(.)/s', '$1', $match[1])];
                $position += strlen($match[0]);
            } elseif ($char === '(' || $char === ')') {
                $tokens[] = [$char, $char];
                $position++;
            } elseif ($char === ';' || $char === ',') {
                $tokens[] = [$char === ';' ? 'and' : 'or', $char];
                $position++;
            } elseif (preg_match('/^(==|!=|<=|>=|<|>|=[a-z]*=)/', $rest, $match)) {
                $tokens[] = ['operator', $match[1]];
                $position += strlen($match[1]);
            } elseif (str_contains('=!~<>', $char)) {
                self::invalidFilter();
            } elseif (preg_match('/^(and|or) /', $rest, $match)) {
                $tokens[] = [$match[1], $match[1]];
                $position += strlen($match[1]);
            } else {
                preg_match('/^[^"\'();,=!~<> \n\t\r]+/', $rest, $match);
                $tokens[] = ['value', $match[0]];
                $position += strlen($match[0]);
            }
        }
        if ($tokens === []) {
            self::invalidFilter();
        }
        return $tokens;
    }

    /** `or` of `and` terms, read from `$tokens` until a closing `)` or the end. */
    private static function alternatives(array $tokens, int &$position): \Closure
    {
        $alternatives = [[]];
        while (true) {
            $alternatives[array_key_last($alternatives)][] = self::term($tokens, $position);
            $type = $tokens[$position][0] ?? null;
            if ($type === 'and') {
                $position++;
            } elseif ($type === 'or') {
                $position++;
                $alternatives[] = [];
            } else {
                break;
            }
        }
        return function (array $asset) use ($alternatives): bool {
            foreach ($alternatives as $tests) {
                if (array_reduce($tests, fn (bool $all, \Closure $test) => $all && $test($asset), true)) {
                    return true;
                }
            }
            return false;
        };
    }

    /** A `( … )` group, or a comparison: a field, an operator and a value or `( … )` value list. */
    private static function term(array $tokens, int &$position): \Closure
    {
        if (($tokens[$position][0] ?? null) === '(') {
            $position++;
            $group = self::alternatives($tokens, $position);
            if (($tokens[$position][0] ?? null) !== ')') {
                self::invalidFilter();
            }
            $position++;
            return $group;
        }
        [$type, $name] = $tokens[$position] ?? [null, ''];
        [$opType, $operator] = $tokens[$position + 1] ?? [null, ''];
        if ($type !== 'value' || $opType !== 'operator') {
            self::invalidFilter();
        }
        $position += 2;
        $values = [];
        if (($tokens[$position][0] ?? null) === '(') {
            $position++;
            while (true) {
                [$valueType, $value] = $tokens[$position] ?? [null, ''];
                if ($valueType !== 'value' && $valueType !== 'quoted') {
                    self::invalidFilter();
                }
                $values[] = $value;
                $position++;
                $next = $tokens[$position][0] ?? null;
                $position++;
                if ($next === ')') {
                    break;
                }
                if ($next !== 'or') {
                    self::invalidFilter();
                }
            }
        } else {
            [$valueType, $value] = $tokens[$position] ?? [null, ''];
            if ($valueType !== 'value' && $valueType !== 'quoted') {
                self::invalidFilter();
            }
            $values[] = $value;
            $position++;
        }
        return self::comparison($name, $operator, $values);
    }

    /**
     * One comparison, read like zodbase/rsql: the value is a number for a number field (anything
     * else is refused), `null` is a missing value only on a nullable field, and other values stay
     * text. `*` in an `==` or `!=` text value matches any run of characters regardless of case;
     * every other character matches itself. As in SQL, no comparison matches a missing value.
     *
     * @param list<string> $raw
     */
    private static function comparison(string $name, string $operator, array $raw): \Closure
    {
        $field = AssetFilters::FIELDS[$name] ?? null;
        if ($field === null || !in_array($operator, $field['operators'], true)) {
            self::invalidFilter();
        }
        $values = array_map(function (string $value) use ($field): int|float|string|null {
            if ($value === 'null' && $field['nullable']) {
                return null;
            }
            if ($field['kind'] !== 'number') {
                return $value;
            }
            $number = trim($value);
            if (!is_numeric($number) || !is_finite((float) $number)) {
                self::invalidFilter();
            }
            return $number + 0;
        }, $raw);
        $value = $values[0];
        $pattern = is_string($value) && str_contains($value, '*') && ($operator === '==' || $operator === '!=')
            ? '/^' . implode('.*', array_map(fn (string $part) => preg_quote($part, '/'), explode('*', $value))) . '$/isu'
            : null;
        $list = $field['kind'] === 'list';
        return function (array $asset) use ($name, $operator, $values, $value, $pattern, $list): bool {
            $actual = $asset;
            foreach (explode('.', $name) as $key) {
                $actual = is_array($actual) ? ($actual[$key] ?? null) : null;
            }
            if ($list) {
                // A list holds any of the values (=in=) or none of them (=out=); a missing list holds none.
                $held = array_intersect($values, is_array($actual) ? $actual : []) !== [];
                return $held === ($operator === '=in=');
            }
            if ($actual === null) {
                return $operator === '==' && $value === null && $pattern === null;
            }
            $equals = fn ($item, $expected): bool => $expected !== null && (is_string($expected) ? $item === $expected : (is_int($item) || is_float($item)) && $item == $expected);
            $matches = fn ($item): bool => $pattern !== null
                ? is_string($item) && preg_match($pattern, $item) === 1
                : $equals($item, $value);
            $items = [$actual];
            $any = fn (callable $test): bool => array_filter($items, $test) !== [];
            return match ($operator) {
                '==' => $value !== null && $any($matches),
                '!=' => $value === null || !$any($matches),
                '=in=' => $any(fn ($item) => array_filter($values, fn ($expected) => $equals($item, $expected)) !== []),
                '=out=' => !in_array(null, $values, true)
                    && !$any(fn ($item) => array_filter($values, fn ($expected) => $equals($item, $expected)) !== []),
                default => $value !== null && match ($operator) {
                    '>' => self::compareFilterValues($actual, $value) > 0,
                    '>=' => self::compareFilterValues($actual, $value) >= 0,
                    '<' => self::compareFilterValues($actual, $value) < 0,
                    default => self::compareFilterValues($actual, $value) <= 0,
                },
            };
        };
    }

    /** Numbers compare numerically and text by code point, like the database. */
    private static function compareFilterValues(mixed $actual, int|float|string $value): int
    {
        return is_string($value) ? strcmp((string) $actual, $value) : $actual <=> $value;
    }

    /**
     * Keyword search fields, in the order matches are reported, and where each value sits in the
     * asset. `content.extractedText`, the asset's retained text, comes last. The API leaves
     * autoTags and altText out while the content is withheld, as the asset's own fields are then.
     */
    private const SEARCH_FIELDS = ['name' => ['name'], 'id' => ['id'], 'externalId' => ['externalId'],
        'tags' => ['tags'], 'autoTags' => ['autoTags'], 'altText' => ['altText'], 'type' => ['type'], 'content.format' => ['content', 'format'],
        'content.extension' => ['content', 'extension'], 'classification.moderation.decision' => ['classification', 'moderation', 'decision']];

    /**
     * Keyword search like the API: every whitespace-separated token (case-insensitive, at most 8
     * distinct) must match some field (name, tags, autoTags and altText at the start of a word,
     * the others anywhere), including the asset's retained text. Results rank by the API's score, then newest first;
     * the mock has no semantic index.
     */
    private function search(array $query): array
    {
        // Like the API's query schema: a trimmed query of 1 to 200 characters, 1 to 20 results.
        $text = $query['query'] ?? null;
        if (!is_string($text)) {
            self::invalidMember('validation/invalid-type', '', $query, 'query');
        }
        $text = trim($text);
        if ($text === '') {
            self::invalid('validation/too-small', 'query', $text);
        }
        if (mb_strlen($text) > 200) {
            self::invalid('validation/too-big', 'query', $text);
        }
        $limit = self::size($query, 'pageSize', 10, 20, true);
        $mode = $query['mode'] ?? 'hybrid';
        if (!in_array($mode, ['keyword', 'semantic', 'hybrid'], true)) {
            self::invalid('validation/invalid-value', 'mode', $mode);
        }
        $uploaderId = isset($query['uploaderId']) && $query['uploaderId'] !== '' ? (string) $query['uploaderId'] : null;
        $folderId = isset($query['folderId']) && $query['folderId'] !== '' ? (string) $query['folderId'] : null;
        $subtree = $folderId !== null ? $this->folderSubtree($folderId) : null;
        $accept = isset($query['accept']) && $query['accept'] !== '' ? (string) $query['accept'] : null;
        $decision = $query['decision'] ?? null;
        if ($decision !== null && !in_array($decision, ['pending', 'allowed', 'limited', 'age-restricted', 'blocked', 'purged'], true)) {
            self::invalid('validation/invalid-value', 'decision', $decision);
        }
        $offset = 0;
        if (array_key_exists('cursor', $query) && $query['cursor'] !== null) {
            $offset = self::decodeSearchCursor($query['cursor'], $text, $mode, $uploaderId, $folderId, $accept, $decision);
        }
        $normalized = strtolower($text);
        $tokens = array_slice(array_values(array_unique(preg_split('/\s+/', $normalized))), 0, 8);
        $items = [];
        foreach ($this->assets as $asset) {
            if (!self::fromUploader($asset, $query)) {
                continue;
            }
            if ($subtree !== null && !in_array($asset['folderId'] ?? null, $subtree, true)) {
                continue;
            }
            if ($accept !== null && !FileTypes::matchesAny(FileTypes::parseList($accept), (string) ($asset['content']['format'] ?? ''))) {
                continue;
            }
            if ($decision !== null && ($asset['classification']['moderation']['decision'] ?? 'pending') !== $decision) {
                continue;
            }
            $values = [];
            foreach (self::SEARCH_FIELDS as $field => $path) {
                $value = $asset;
                foreach ($path as $key) {
                    $value = is_array($value) ? ($value[$key] ?? null) : null;
                }
                // An undecided asset matches `pending`, as in the API.
                if ($field === 'classification.moderation.decision') {
                    $value ??= 'pending';
                }
                $values[$field] = strtolower(implode(' ', array_map('strval', is_array($value) ? $value : ($value === null ? [] : [$value]))));
            }
            $values['content.extractedText'] = mb_strtolower($this->retainedText($asset), 'UTF-8');
            $matches = fn (string $field, string $value) => array_filter($tokens, fn ($token) => self::matchesField($field, $value, $token)) !== [];
            foreach ($tokens as $token) {
                if (array_filter($values, fn ($value, $field) => self::matchesField($field, $value, $token), ARRAY_FILTER_USE_BOTH) === []) {
                    continue 2;
                }
            }
            $items[] = ['asset' => $asset, 'score' => self::searchScore($values, $normalized),
                'matchedFields' => array_keys(array_filter($values, fn ($value, $field) => $matches($field, $value), ARRAY_FILTER_USE_BOTH))];
        }
        usort($items, fn ($a, $b) => [$b['score'], $b['asset']['createdAt']] <=> [$a['score'], $a['asset']['createdAt']]);
        $page = array_slice($items, $offset, $limit);
        $hasMore = $offset + $limit < count($items);
        $nextCursor = $hasMore ? self::encodeSearchCursor($offset + $limit, $text, $mode, $uploaderId, $folderId, $accept, $decision) : null;
        return ['query' => $text, 'items' => $page, 'semanticStatus' => 'disabled', 'nextCursor' => $nextCursor, 'hasMore' => $hasMore];
    }

    /** @return list<string> folder ID and every descendant folder ID */
    private function folderSubtree(string $rootId): array
    {
        $this->folder($rootId);
        $children = [];
        foreach ($this->folders as $folder) {
            $children[$folder['parentId'] ?? ''][] = $folder['id'];
        }
        $ids = [];
        $queue = [$rootId];
        while ($queue !== []) {
            $current = array_shift($queue);
            $ids[] = $current;
            foreach ($children[$current] ?? [] as $child) {
                $queue[] = $child;
            }
        }
        return $ids;
    }

    private static function encodeSearchCursor(int $offset, string $query, string $mode, ?string $uploaderId, ?string $folderId, ?string $accept, ?string $decision = null): string
    {
        $tuple = [$offset, $query, $mode, $uploaderId, $folderId, $accept];
        if ($decision !== null) {
            $tuple[] = $decision;
        }
        return rtrim(strtr(base64_encode(Values::json($tuple)), '+/', '-_'), '=');
    }

    private static function decodeSearchCursor(mixed $token, string $query, string $mode, ?string $uploaderId, ?string $folderId, ?string $accept, ?string $decision = null): int
    {
        if (!is_string($token) || $token === '' || strlen($token) > 2048) {
            self::fail(ErrorCodes::CURSOR_INVALID, null, 'The cursor is invalid or belongs to a different query.');
        }
        $padded = strtr($token, '-_', '+/') . str_repeat('=', (4 - strlen($token) % 4) % 4);
        $raw = base64_decode($padded, true);
        $parsed = $raw === false ? null : json_decode($raw, true);
        if (!is_array($parsed) || !array_is_list($parsed) || !in_array(count($parsed), [6, 7], true) || !is_int($parsed[0]) || $parsed[0] < 1
            || $parsed[1] !== $query || $parsed[2] !== $mode || ($parsed[3] ?? null) !== $uploaderId
            || ($parsed[4] ?? null) !== $folderId || ($parsed[5] ?? null) !== $accept
            || ($parsed[6] ?? null) !== $decision) {
            self::fail(ErrorCodes::CURSOR_INVALID, null, 'The cursor is invalid or belongs to a different query.');
        }
        return $parsed[0];
    }

    /** The API's keyword score for the whole normalized query. */
    private static function searchScore(array $values, string $query): int
    {
        ['id' => $id, 'externalId' => $externalId, 'name' => $name] = $values;
        return match (true) {
            $id === $query => 1000,
            $externalId === $query => 950,
            $name === $query => 900,
            str_starts_with($id, $query) => 800,
            str_starts_with($externalId, $query) => 750,
            str_starts_with($name, $query) => 700,
            self::startsWord($name, $query) => 600,
            self::startsWord($values['tags'], $query) => 500,
            self::startsWord($values['autoTags'], $query) => 450,
            default => 100,
        };
    }

    /** The fields a token matches only at the start of a word, like the API's (AssetSearch.ts). */
    private const WORD_SEARCH_FIELDS = ['name', 'tags', 'autoTags', 'altText'];

    /** Whether `$token` matches the field: at the start of a word of a word field, anywhere in others. */
    private static function matchesField(string $field, string $value, string $token): bool
    {
        return in_array($field, self::WORD_SEARCH_FIELDS, true) ? self::startsWord($value, $token) : str_contains($value, $token);
    }

    /** Whether `$token` starts a word of `$value`: at its start, or after a space, `-`, `_`, `.`, `/` or `"`. */
    private static function startsWord(string $value, string $token): bool
    {
        for ($index = strpos($value, $token); $index !== false; $index = strpos($value, $token, $index + 1)) {
            if ($index === 0 || str_contains(' -_./"', $value[$index - 1])) {
                return true;
            }
        }
        return false;
    }

    private function folder(mixed $id): array
    {
        $folder = is_string($id) ? ($this->folders[$id] ?? null) : null;
        return $folder ?? self::fail(ErrorCodes::FOLDER_NOT_FOUND, null, 'Folder not found');
    }

    private function uniqueFolderName(string $name, ?string $parentId, ?string $except = null): void
    {
        foreach ($this->folders as $folder) {
            if ($folder['id'] !== $except && $folder['name'] === $name && $folder['parentId'] === $parentId) {
                self::fail(ErrorCodes::FOLDER_DUPLICATE_NAME, null, "A folder named \"$name\" already exists in this location.");
            }
        }
    }

    private function createFolder(array $json): array
    {
        $json['name'] = self::folderName($json);
        $parentId = $json['parentId'] ?? null;
        if ($parentId !== null) {
            $this->folder($parentId);
        }
        $this->uniqueFolderName($json['name'], $parentId);
        // Like the API, a new folder is 201 Created.
        $this->status = 201;
        return $this->storeFolder($json['name'], $parentId);
    }

    private function storeFolder(string $name, ?string $parentId): array
    {
        $now = ($this->now)();
        $folder = ['id' => ($this->createId)('fldr'), 'projectId' => $this->projectId, 'parentId' => $parentId, 'name' => $name,
            'createdAt' => $now, 'updatedAt' => $now];
        return $this->folders[$folder['id']] = $folder;
    }

    /**
     * The ID of the folder at a checked path from the root, made with those above it when
     * `createIfMissing` says so.
     */
    private function folderAtPath(array $folder): string
    {
        $parentId = null;
        foreach (self::folderNames($folder['path']) as $name) {
            $found = null;
            foreach ($this->folders as $candidate) {
                if ($candidate['parentId'] === $parentId && $candidate['name'] === $name) {
                    $found = $candidate;
                    break;
                }
            }
            if ($found === null && ($folder['createIfMissing'] ?? false) !== true) {
                self::fail(ErrorCodes::FOLDER_NOT_FOUND, null, 'Folder not found');
            }
            $parentId = ($found ?? $this->storeFolder($name, $parentId))['id'];
        }
        return (string) $parentId;
    }

    /**
     * One page of a folder level (optionally matching a name search) with its visible ancestors, like the API: keyset
     * pages ordered by `name` (by code point, the default, ascending) or `createdAt`, with the
     * folder ID breaking ties. A cursor only continues the query it came from.
     */
    private function listFolders(array $query): array
    {
        $size = self::size($query, 'pageSize', self::DEFAULT_PAGE_SIZE, self::MAX_PAGE_SIZE);
        $search = strtolower((string) ($query['search'] ?? ''));
        $parentId = $query['parentId'] ?? null;
        // The folder list sorts by one field, `name` or `createdAt`.
        ['field' => $field, 'direction' => $direction] = (self::sort($query, ['name', 'createdAt'], 1) ?: [['field' => 'name', 'direction' => 'asc']])[0];
        $sign = $direction === 'desc' ? -1 : 1;
        // Like the database: names compare by code point, so case matters; IDs break ties.
        $compare = fn ($a, $b, string $aId, string $bId): int => $sign * ((is_string($a) ? strcmp($a, (string) $b) : $a <=> $b) ?: strcmp($aId, $bId));
        $found = array_values(array_filter($this->folders, fn ($folder) => $folder['parentId'] === $parentId
            && ($search === '' || str_contains(strtolower($folder['name']), $search))));
        usort($found, fn ($a, $b) => $compare($a[$field], $b[$field], $a['id'], $b['id']));
        $signature = Values::json([$this->projectId, $parentId, $search, $field, $direction]);
        if (isset($query['cursor']) && $query['cursor'] !== '') {
            $decoded = base64_decode((string) $query['cursor'], true);
            $cursor = $decoded === false ? null : json_decode($decoded, true);
            if (!is_array($cursor) || ($cursor['scope'] ?? null) !== $signature || !is_string($cursor['id'] ?? null) || !array_key_exists('value', $cursor)
                || !($field === 'name' ? is_string($cursor['value']) : is_int($cursor['value']))) {
                self::fail(ErrorCodes::CURSOR_INVALID, null, 'The cursor is invalid or belongs to a different query.');
            }
            $found = array_values(array_filter($found, fn ($folder) => $compare($folder[$field], $cursor['value'], $folder['id'], $cursor['id']) > 0));
        }
        $page = array_slice($found, 0, $size);
        $more = count($found) > $size;
        $ids = array_fill_keys(array_merge($parentId === null ? [] : [$parentId], array_column($page, 'id')), true);
        $queue = array_keys($ids);
        while ($queue !== []) {
            $parent = $this->folders[array_pop($queue)]['parentId'] ?? null;
            if ($parent !== null && !isset($ids[$parent])) {
                $ids[$parent] = true;
                $queue[] = $parent;
            }
        }
        $inPage = array_column($page, 'id');
        $ancestors = array_values(array_filter($this->folders, fn ($folder) => isset($ids[$folder['id']]) && !in_array($folder['id'], $inPage, true)));
        $last = $page === [] ? null : $page[array_key_last($page)];
        $next = $more ? base64_encode(Values::json(['scope' => $signature, 'value' => $last[$field], 'id' => $last['id']])) : null;
        return ['items' => $page, 'ancestors' => $ancestors, 'nextCursor' => $next, 'hasMore' => $more];
    }

    private function folderRoute(string $method, string $id, string $suffix, array $json): ?array
    {
        $folder = $this->folder($id);
        switch ($method . ' ' . $suffix) {
            case 'GET ':
                return $folder;
            case 'PATCH ':
                if (array_key_exists('name', $json)) {
                    $json['name'] = self::folderName($json);
                }
                if (isset($json['name']) && $json['name'] !== $folder['name']) {
                    $this->uniqueFolderName($json['name'], $folder['parentId'], $id);
                }
                if (isset($json['name'])) {
                    $folder['name'] = $json['name'];
                }
                return $this->folders[$id] = $this->touch($folder);
            case 'DELETE ':
                $hasAssets = array_filter($this->assets, fn ($asset) => $asset['folderId'] === $id) !== [];
                $hasChildren = array_filter($this->folders, fn ($child) => $child['parentId'] === $id) !== [];
                if ($hasAssets || $hasChildren) {
                    self::fail(ErrorCodes::FOLDER_NOT_EMPTY, null, 'The folder is not empty', ['hasAssets' => $hasAssets, 'hasChildren' => $hasChildren]);
                }
                unset($this->folders[$id]);
                return null;
            case 'POST move':
                $parentId = $json['parentId'] ?? null;
                for ($current = $parentId, $seen = []; $current !== null; $current = $this->folder($current)['parentId']) {
                    if ($current === $id || isset($seen[$current])) {
                        self::fail(ErrorCodes::FOLDER_PARENT_CYCLE);
                    }
                    $seen[$current] = true;
                }
                if ($parentId !== $folder['parentId']) {
                    $this->uniqueFolderName($folder['name'], $parentId, $id);
                }
                return $this->folders[$id] = $this->touch(['parentId' => $parentId] + $folder);
        }
        throw new \LogicException("MockServerClient does not emulate $method $suffix for a folder; enqueue a response for it");
    }

    private function hashList(string $id): array
    {
        return $this->hashLists[$id] ?? self::fail(ErrorCodes::HASH_LIST_NOT_FOUND, null, 'Hash list not found.');
    }

    private static function hashListAction(mixed $action): bool { return $action === 'flag' || $action === 'block'; }

    private function createHashList(array $json): array
    {
        $name = self::saneName($json['name'] ?? null, '', $json);
        if (!self::hashListAction($json['action'] ?? null)) {
            self::invalidMember(ErrorCodes::VALIDATION_INVALID_VALUE, '', $json, 'action');
        }
        $now = ($this->now)();
        $list = ['id' => ($this->createId)('hl'), 'projectId' => $this->projectId, 'name' => trim($name),
            'description' => is_string($json['description'] ?? null) ? $json['description'] : null, 'action' => $json['action'],
            'createdAt' => $now, 'updatedAt' => $now];
        // Like the API, a new hash list is 201 Created.
        $this->status = 201;
        return $this->hashLists[$list['id']] = $list;
    }

    // Authors, like the API: an upload naming an `authorId` creates or touches its author, and the
    // author's strikes are their uploads whose current decision blocks or purges them, counted when
    // the author is read from the uploads since the author's record began (so a deleted author's
    // earlier uploads don't count again). The mock has no author rule, and a watched author's
    // uploads aren't held.

    private function touchAuthor(string $authorId, int $seenAt): void
    {
        if (isset($this->authors[$authorId])) {
            $this->authors[$authorId]['lastSeenAt'] = max($this->authors[$authorId]['lastSeenAt'], $seenAt);
            return;
        }
        $this->authors[$authorId] = ['id' => $authorId, 'authorId' => $authorId, 'status' => 'active', 'statusUntil' => null,
            'statusReason' => null, 'statusActor' => null, 'statusChangedAt' => null, 'createdAt' => $seenAt,
            'lastSeenAt' => $seenAt, 'revision' => 1, 'subject' => null, 'name' => null, 'email' => null, 'replyEmails' => true];
    }

    private function author(string $authorId): array
    {
        return $this->authors[$authorId] ?? self::fail(ErrorCodes::AUTHOR_NOT_FOUND, null, 'Author not found.');
    }

    /**
     * The author's `strikes` and `lastStrikeAt`: the project's top-level assets naming them, created
     * since their record began, whose decision is `blocked` or `purged`; the latest one's
     * `updatedAt` (or `createdAt`).
     *
     * @return array{strikes: int, lastStrikeAt: ?int}
     */
    private function strikes(array $author): array
    {
        $strikes = 0;
        $last = null;
        foreach ($this->assets as $asset) {
            if (($asset['authorId'] ?? null) !== $author['authorId'] || ($asset['parentId'] ?? null) !== null
                || $asset['createdAt'] < $author['createdAt']
                || !in_array($asset['classification']['moderation']['decision'] ?? null, ['blocked', 'purged'], true)) {
                continue;
            }
            // A reviewer's reason alone, except a fake, is about the content rather than the author.
            $review = $asset['classification']['moderation']['review'] ?? null;
            if (($review['reason'] ?? 'fake') !== 'fake' && $review['categories'] === []) {
                continue;
            }
            $strikes++;
            $last = max($last ?? 0, $asset['updatedAt'] ?? $asset['createdAt']);
        }
        return ['strikes' => $strikes, 'lastStrikeAt' => $last];
    }

    /** The author as the API returns it: a status whose `statusUntil` has passed has ended. */
    private function toAuthor(array $author): array
    {
        $ended = $author['statusUntil'] !== null && $author['statusUntil'] <= ($this->now)();
        return ['authorId' => $author['authorId'], 'status' => $ended ? 'active' : $author['status'],
            'statusUntil' => $ended ? null : $author['statusUntil'], 'statusReason' => $ended ? null : $author['statusReason'],
            'statusActor' => $ended ? null : $author['statusActor'],
            'statusChangedAt' => $ended ? $author['statusUntil'] : $author['statusChangedAt'],
            ...$this->strikes($author), 'firstSeenAt' => $author['createdAt'], 'lastSeenAt' => $author['lastSeenAt'],
            'revision' => $author['revision'], 'profile' => $this->profile($author['authorId'])];
    }

    /**
     * The Discussions profile stored on an author who signed in or was imported, or null for an
     * author only uploads name. The mock imports and moderates no pictures.
     */
    private function profile(string $authorId): ?array
    {
        $author = $this->authors[$authorId] ?? null;
        if ($author === null || $author['name'] === null) {
            return null;
        }
        $published = 0;
        foreach ($this->posts as $post) {
            if ($post['authorId'] === $authorId && self::isVisibleStatus($post['status'])) {
                $published++;
            }
        }
        return ['name' => $author['name'], 'avatar' => null, 'email' => $author['email'],
            'replyEmails' => $author['replyEmails'], 'publishedPosts' => $published, 'createdAt' => $author['createdAt']];
    }

    /**
     * `GET /projects/:projectId/authors/:authorId/export`: the author, and their discussion posts
     * other than deleted ones, oldest first. The mock records no likes.
     */
    private function exportAuthor(string $authorId): array
    {
        $author = $this->toAuthor($this->author($authorId));
        $posts = array_values(array_filter($this->posts, fn (array $post) => $post['authorId'] === $authorId
            && $post['status'] !== 'deleted'));
        usort($posts, fn (array $a, array $b) => [$a['createdAt'], $a['id']] <=> [$b['createdAt'], $b['id']]);
        return ['author' => $author, 'posts' => array_map(fn (array $post) => [
            'id' => $post['id'], 'threadNamespace' => $this->threads[$post['threadId']]['namespace'] ?? 'default', 'threadKey' => $this->threads[$post['threadId']]['key'] ?? '',
            'threadUrl' => $this->threads[$post['threadId']]['url'] ?? null, 'parentId' => $post['parentId'],
            'body' => $post['body'], 'title' => $post['title'] ?? null, 'rating' => $post['rating'] ?? null,
            'verified' => (bool) ($post['verified'] ?? false), 'attachments' => [], 'status' => $post['status'], 'createdAt' => $post['createdAt'],
            'editedAt' => $post['editedAt'], 'revision' => $post['revision']], $posts), 'likes' => []];
    }

    /**
     * `GET /projects/:projectId/authors`: most recently seen first unless `sort` (`lastSeenAt`,
     * `createdAt`, `strikes` and `id`) says otherwise, filtered by stored `status` and `email`.
     */
    private function listAuthors(array $query): array
    {
        $status = $query['status'] ?? null;
        if ($status !== null && !in_array($status, self::AUTHOR_STATUSES, true)) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_VALUE, 'status', $status);
        }
        $email = isset($query['email']) ? strtolower(trim((string) $query['email'])) : null;
        if ($email !== null && !preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/D', $email)) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_FORMAT, 'email', $email);
        }
        if ($email !== null && strlen($email) > 320) {
            self::invalid(ErrorCodes::VALIDATION_TOO_BIG, 'email', $email);
        }
        unset($query['email']);
        $authors = array_filter($this->authors, fn (array $author) => ($status === null || $author['status'] === $status)
            && ($email === null || $author['email'] === $email));
        $authors = array_map(fn (array $author) => $this->strikes($author) + $author, $authors);
        $rows = $authors;
        $page = $this->page($rows, $query, Values::json(['authors', $this->projectId, $status ?? '', $email ?? '']),
            [['field' => 'lastSeenAt', 'direction' => 'desc']], ['lastSeenAt', 'createdAt', 'strikes', 'id']);
        $page['items'] = array_map(fn (array $row) => $this->toAuthor($this->authors[$row['authorId']])
            , $page['items']);
        return $page;
    }

    /**
     * `PATCH /projects/:projectId/authors/:authorId/profile`: sets a reader's `replyEmails`. An
     * author without a profile (one only uploads name) is `author/not-found`.
     */
    private function updateAuthorProfile(string $authorId, array $json): array
    {
        foreach (array_keys($json) as $key) {
            if ($key !== 'replyEmails') {
                self::unknownField('', (string) $key);
            }
        }
        if (!is_bool($json['replyEmails'] ?? null)) {
            self::invalidMember(ErrorCodes::VALIDATION_INVALID_TYPE, '', $json, 'replyEmails');
        }
        $author = $this->author($authorId);
        if ($author['name'] === null) {
            self::fail(ErrorCodes::AUTHOR_NOT_FOUND, null, 'Author not found.');
        }
        $this->authors[$authorId]['replyEmails'] = $json['replyEmails'];
        return $this->toAuthor($this->authors[$authorId]);
    }

    /** `GET /projects/:projectId/authors/:authorId/signals`. */
    private static function isAuthorSignalsRoute(string $method, array $parts): bool
    {
        return $method === 'GET' && count($parts) === 5 && $parts[2] === 'authors' && $parts[4] === 'signals';
    }

    /**
     * GET, PATCH and DELETE /projects/:projectId/authors/:authorId, like the API. Deleting an author
     * deletes their record and strikes, and turns their discussion posts into deleted placeholders with no text.
     */
    private function authorRoute(string $method, string $authorId, array $json): ?array
    {
        switch ($method) {
            case 'GET':
                return $this->toAuthor($this->author($authorId));
            case 'PATCH':
                return $this->updateAuthor($authorId, $json);
            case 'DELETE':
                $this->author($authorId);
                unset($this->authors[$authorId]);
                $now = ($this->now)();
                foreach ($this->posts as $id => $post) {
                    if ($post['authorId'] === $authorId && $post['status'] !== 'deleted') {
                        $this->posts[$id] = ['status' => 'deleted', 'body' => '', 'removedBy' => null, 'removal' => null, 'updatedAt' => $now] + $post;
                    }
                }
                return null;
        }
        throw new \LogicException("MockServerClient does not emulate $method on an author; enqueue a response for it");
    }

    /**
     * Like the API: the body is checked first, then the author is looked up, then a `revision`
     * other than the author's is `author/changed`, then `statusUntil` must be a future time for
     * `suspended`, may be one for `watched` and is refused for `active` and `banned`. A change of
     * status or `statusUntil` records `author.status-changed`.
     */
    private function updateAuthor(string $authorId, array $json): array
    {
        foreach (array_keys($json) as $key) {
            if (!in_array($key, self::AUTHOR_UPDATE_KEYS, true)) {
                self::unknownField('', (string) $key);
            }
        }
        if (!in_array($json['status'] ?? null, self::AUTHOR_STATUSES, true)) {
            self::invalidMember(ErrorCodes::VALIDATION_INVALID_VALUE, '', $json, 'status');
        }
        $until = $json['statusUntil'] ?? null;
        if ($until !== null && !is_int($until)) {
            self::invalid('validation/invalid-type', 'statusUntil', $until);
        }
        $reason = $json['reason'] ?? null;
        if ($reason !== null && !is_string($reason)) {
            self::invalid('validation/invalid-type', 'reason', $reason);
        }
        $reason = $reason === null ? null : trim($reason);
        if ($reason !== null && mb_strlen($reason) > self::AUTHOR_REASON_MAX_LENGTH) {
            self::invalid('validation/too-big', 'reason', $json['reason']);
        }
        if (array_key_exists('revision', $json) && !is_int($json['revision'])) {
            self::invalid('validation/invalid-type', 'revision', $json['revision']);
        }
        $now = ($this->now)();
        $author = $this->authors[$authorId] ?? null;
        if ($author === null) {
            if (preg_match('/^athr_[A-Za-z0-9]+$/D', $authorId) === 1) {
                self::fail(ErrorCodes::AUTHOR_NOT_FOUND, null, 'Author not found.');
            }
            $this->touchAuthor($authorId, $now);
            $author = $this->authors[$authorId];
        }
        if (array_key_exists('revision', $json) && $json['revision'] !== $author['revision']) {
            self::fail(ErrorCodes::AUTHOR_CHANGED, null, 'The author changed after you read it.');
        }
        $status = $json['status'];
        $invalidUntil = match ($status) {
            'suspended' => $until === null || $until <= $now,
            'watched' => $until !== null && $until <= $now,
            default => $until !== null,
        };
        if ($invalidUntil) {
            self::fail(ErrorCodes::AUTHOR_STATUS_UNTIL_INVALID, null, 'Invalid statusUntil for this status.');
        }
        $previous = $this->toAuthor($author)['status'];
        $changed = $previous !== $status || $author['statusUntil'] !== $until;
        $author = $this->authors[$authorId] = ['status' => $status, 'statusUntil' => $until,
            'statusReason' => $reason === '' ? null : $reason, 'statusActor' => self::API_KEY_ACTOR, 'statusChangedAt' => $now,
            'revision' => $author['revision'] + 1] + $author;
        $result = $this->toAuthor($author);
        if ($changed) {
            $this->recordEvent(['type' => 'author.status-changed', 'severity' => 'high', 'facts' => [
                ['key' => 'author-id', 'value' => $author['authorId']], ['key' => 'status', 'value' => $status],
                ['key' => 'previous-status', 'value' => $previous], ['key' => 'status-until', 'value' => $until],
                ['key' => 'reason', 'value' => $result['statusReason']], ['key' => 'strikes', 'value' => $result['strikes']],
                ['key' => 'revision', 'value' => $author['revision']]]],
                ['kind' => 'author', 'id' => $author['authorId'], 'sequence' => $author['revision']]);
        }
        return $result;
    }

    // Platform settings and discussions, like the API's. Posts come only from imports: the mock
    // has no widget. Counts (`postCount`, `replyCount`, `publishedPosts`) are counted when read; a
    // post counts when readers can see it (`published` or `limited`).
    // Imports ignore `classify`, keep each line's status and record no likes.

    /** The most origins a site has, like the API's. */
    private const SITE_ORIGINS_MAX = 20;
    /** The longest site origin, page URL, thread title, thread key, source ID, author name and post body the API takes. */
    private const SITE_ORIGIN_MAX_LENGTH = 253;
    private const HTTP_URL_MAX_LENGTH = 2048;
    private const THREAD_TITLE_MAX_LENGTH = 300;
    private const THREAD_KEY_MAX_LENGTH = 256;
    private const AUTHOR_ID_MAX_LENGTH = 256;
    private const PRIVATE_THREAD_MAX_MEMBERS = 100;
    private const THREAD_VISIBILITIES = ['public', 'private'];
    private const IMPORT_ID_MAX_LENGTH = 256;
    private const AUTHOR_NAME_MAX_LENGTH = 64;
    private const POST_BODY_MAX_LENGTH = 5000;
    private const POST_ATTACHMENTS_MAX = 4;
    /** The most lines an import takes, like the API's. */
    private const DISCUSSION_IMPORT_MAX_LINES = 1000;
    /** The earliest time an imported post may have (1990), and how far ahead of the clock it may be, like the API's. */
    private const DISCUSSION_IMPORT_EARLIEST_CREATED_AT = 631152000000;
    private const DISCUSSION_IMPORT_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;
    private const POST_STATUSES = ['published', 'limited', 'pending', 'removed', 'deleted'];
    private const DISCUSSION_PREMODERATIONS = ['off', 'new-authors', 'all'];
    private const DISCUSSION_SORTS = ['newest', 'oldest', 'top'];
    /** How a site checks its visitors are people, like the API's. */
    private const HUMAN_CHECK_MODES = ['off', 'invisible', 'always'];
    private const STREAM_MAX_RESOLUTIONS = ['1080p', '1440p', '2160p'];
    private const DISCUSSION_SETTING_BOOLEANS = ['enabled', 'reactions', 'replyEmails', 'avatarUploads', 'attachments', 'branding'];
    private const SITE_THEME_COLORS = ['primary', 'surface'];
    /** A new site's discussions settings, like the API's. */
    private const DEFAULT_DISCUSSION_SETTINGS = ['enabled' => true, 'signIn' => ['sso' => true, 'email' => true], 'premoderation' => 'off',
        'newAuthorPosts' => 3, 'sort' => 'newest', 'reactions' => true, 'replyEmails' => true, 'avatarUploads' => true,
        'attachments' => false, 'closeAfterDays' => null, 'branding' => true];
    /** A new site's theme, like the API's. */
    private const DEFAULT_SITE_THEME = ['colorScheme' => 'auto', 'light' => ['primary' => null, 'surface' => null],
        'dark' => ['primary' => null, 'surface' => null], 'radius' => null, 'fontFamily' => null];

    /** Stands for a field the request left out, so a refusal reports no value for it. */
    private static function absent(): \stdClass
    {
        static $absent = new \stdClass();
        return $absent;
    }

    /** The member `$key` of `$object`, or absent(). */
    private static function member(array $object, string $key): mixed
    {
        return array_key_exists($key, $object) ? $object[$key] : self::absent();
    }

    /** invalid() at `$path` with the value sent there, or none when it was left out. */
    private static function refuse(string $code, string $path, mixed $value): never
    {
        $value === self::absent() ? self::invalid($code, $path) : self::invalid($code, $path, $value);
    }

    private static function isObject(mixed $value): bool
    {
        return is_array($value) && ($value === [] || !array_is_list($value));
    }

    /** A strict schema's check: the first key it doesn't take is `validation/unknown-field`. */
    private static function rejectUnknownKeys(array $object, string $path, array $keys): void
    {
        foreach (array_keys($object) as $key) {
            if (!in_array((string) $key, $keys, true)) {
                self::unknownField($path, (string) $key);
            }
        }
    }

    private static function checkProcessingOptions(mixed $value, string $path): void
    {
        if ($value !== null) {
            self::rejectUnknownKeys(self::checkObject($value, $path), $path, ['retainContent', 'storeSensitiveMetadata', 'detectRepeats', 'features']);
        }
    }

    private static function checkObject(mixed $value, string $path): array
    {
        if (!self::isObject($value)) {
            self::refuse('validation/invalid-type', $path, $value);
        }
        return $value;
    }

    private static function checkEnum(mixed $value, string $path, array $values): string
    {
        if (!is_string($value) || !in_array($value, $values, true)) {
            self::refuse(ErrorCodes::VALIDATION_INVALID_VALUE, $path, $value);
        }
        return $value;
    }

    /** A string the schema trims, of `$min` to `$max` characters. */
    private static function checkString(mixed $value, string $path, int $min, int $max): string
    {
        if (!is_string($value)) {
            self::refuse('validation/invalid-type', $path, $value);
        }
        $trimmed = trim($value);
        if (mb_strlen($trimmed) < $min) {
            self::invalid('validation/too-small', $path, $trimmed);
        }
        if (mb_strlen($trimmed) > $max) {
            self::invalid('validation/too-big', $path, $trimmed);
        }
        return $trimmed;
    }

    /** A whole number of `$min` to `$max`. */
    private static function checkInteger(mixed $value, string $path, int $min, int $max): int
    {
        if (!is_int($value) && !(is_float($value) && is_finite($value) && floor($value) === $value)) {
            self::refuse('validation/invalid-type', $path, $value);
        }
        if ($value < $min) {
            self::invalid('validation/too-small', $path, $value);
        }
        if ($value > $max) {
            self::invalid('validation/too-big', $path, $value);
        }
        return (int) $value;
    }

    /** A site's origins: up to 20, each trimmed and lowercased, a scheme and host with no path. */
    private static function checkSiteOrigins(mixed $origins, string $path = 'origins'): array
    {
        if (!is_array($origins) || !array_is_list($origins)) {
            self::refuse('validation/invalid-type', $path, $origins);
        }
        $checked = [];
        foreach ($origins as $index => $origin) {
            $itemPath = "$path.$index";
            if (!is_string($origin)) {
                self::invalid('validation/invalid-type', $itemPath, $origin);
            }
            $normalized = strtolower(trim($origin));
            if (mb_strlen($normalized) > self::SITE_ORIGIN_MAX_LENGTH) {
                self::invalid('validation/too-big', $itemPath, $normalized);
            }
            if (!preg_match('/^(?:https?:\/\/(?:[a-z0-9.-]+(?::\d{1,5})?|(?:localhost|127\.0\.0\.1):\*)|(?:capacitor|ionic|tauri):\/\/[a-z0-9.-]+)$/D', $normalized)) {
                self::invalid(ErrorCodes::VALIDATION_INVALID_FORMAT, $itemPath, $normalized);
            }
            $checked[] = $normalized;
        }
        if (count($checked) > self::SITE_ORIGINS_MAX) {
            self::invalid('validation/too-big', $path, $origins);
        }
        return $checked;
    }

    /** An http or https URL of up to 2,048 characters, or null. */
    private static function checkHttpUrl(mixed $url, string $path): ?string
    {
        if ($url === null) {
            return null;
        }
        if (!is_string($url)) {
            self::refuse('validation/invalid-type', $path, $url);
        }
        $trimmed = trim($url);
        if (mb_strlen($trimmed) > self::HTTP_URL_MAX_LENGTH) {
            self::invalid('validation/too-big', $path, $trimmed);
        }
        if (!preg_match('/^https?:\/\//', $trimmed)) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_FORMAT, $path, $trimmed);
        }
        return $trimmed;
    }

    /** A thread title of up to 300 characters, or null. */
    private static function checkThreadTitle(mixed $title, string $path): ?string
    {
        return $title === null ? null : self::checkString($title, $path, 0, self::THREAD_TITLE_MAX_LENGTH);
    }

    /**
     * Discussion settings to change, as the API's schema reads them. Null when left out (or reset on PATCH).
     */
    private static function checkDiscussionSettings(mixed $raw, string $path = 'settings.discussions', bool $patch = false): ?array
    {
        if ($patch && $raw === null) {
            return null;
        }
        $settings = self::checkObject($raw, $path);
        self::rejectUnknownKeys($settings, $path, array_keys(self::DEFAULT_DISCUSSION_SETTINGS));
        foreach (self::DISCUSSION_SETTING_BOOLEANS as $key) {
            if (array_key_exists($key, $settings) && (!$patch || $settings[$key] !== null) && !is_bool($settings[$key])) {
                self::invalid('validation/invalid-type', "$path.$key", $settings[$key]);
            }
        }
        if (array_key_exists('signIn', $settings) && (!$patch || $settings['signIn'] !== null)) {
            $signIn = self::checkObject($settings['signIn'], "$path.signIn");
            self::rejectUnknownKeys($signIn, "$path.signIn", ['sso', 'email']);
            foreach (['sso', 'email'] as $key) {
                if (array_key_exists($key, $signIn) && (!$patch || $signIn[$key] !== null) && !is_bool($signIn[$key])) {
                    self::invalid('validation/invalid-type', "$path.signIn.$key", $signIn[$key]);
                }
            }
        }
        if (array_key_exists('premoderation', $settings) && (!$patch || $settings['premoderation'] !== null)) {
            self::checkEnum($settings['premoderation'], "$path.premoderation", self::DISCUSSION_PREMODERATIONS);
        }
        if (array_key_exists('newAuthorPosts', $settings) && (!$patch || $settings['newAuthorPosts'] !== null)) {
            self::checkInteger($settings['newAuthorPosts'], "$path.newAuthorPosts", 1, 50);
        }
        if (array_key_exists('sort', $settings) && (!$patch || $settings['sort'] !== null)) {
            self::checkEnum($settings['sort'], "$path.sort", self::DISCUSSION_SORTS);
        }
        if (($settings['closeAfterDays'] ?? null) !== null) {
            self::checkInteger($settings['closeAfterDays'], "$path.closeAfterDays", 1, 3650);
        }
        return $settings;
    }

    /** `$settings` over `$base`, `signIn` merged key by key, as the API keeps them. */
    private static function resolveDiscussionSettings(?array $settings, array $base = self::DEFAULT_DISCUSSION_SETTINGS): array
    {
        $resolved = array_replace($base, $settings ?? []);
        $resolved['signIn'] = array_replace($base['signIn'], is_array($settings['signIn'] ?? null) ? $settings['signIn'] : []);
        return $resolved;
    }

    /** `$theme` over `DEFAULT_SITE_THEME`, each palette resolved key by key. */
    private static function resolveSiteTheme(?array $theme): array
    {
        $resolved = array_replace(self::DEFAULT_SITE_THEME, $theme ?? []);
        foreach (['light', 'dark'] as $scheme) {
            $resolved[$scheme] = array_replace(self::DEFAULT_SITE_THEME[$scheme], is_array($theme[$scheme] ?? null) ? $theme[$scheme] : []);
        }
        return $resolved;
    }

    /**
     * Theme values to change, as the API's schema reads them, colours and font trimmed. Null on reset.
     */
    private static function checkSiteTheme(mixed $raw, string $path = 'settings.theme', bool $patch = false): ?array
    {
        if ($patch && $raw === null) {
            return null;
        }
        $theme = self::checkObject($raw, $path);
        self::rejectUnknownKeys($theme, $path, array_keys(self::DEFAULT_SITE_THEME));
        if (array_key_exists('colorScheme', $theme) && (!$patch || $theme['colorScheme'] !== null)) {
            self::checkEnum($theme['colorScheme'], "$path.colorScheme", ['auto', 'light', 'dark']);
        }
        foreach (['light', 'dark'] as $scheme) {
            if (!array_key_exists($scheme, $theme) || ($patch && $theme[$scheme] === null)) {
                continue;
            }
            $palette = self::checkObject($theme[$scheme], "$path.$scheme");
            self::rejectUnknownKeys($palette, "$path.$scheme", self::SITE_THEME_COLORS);
            foreach (self::SITE_THEME_COLORS as $key) {
                $color = array_key_exists($key, $palette) ? $palette[$key] : self::absent();
                if ($color === null || ($color === self::absent())) {
                    continue;
                }
                if (!is_string($color)) {
                    self::refuse('validation/invalid-type', "$path.$scheme.$key", $color);
                }
                if (!preg_match('/^#[0-9a-fA-F]{6}$/D', trim($color))) {
                    self::invalid(ErrorCodes::VALIDATION_INVALID_FORMAT, "$path.$scheme.$key", trim($color));
                }
                $palette[$key] = trim($color);
            }
            $theme[$scheme] = $palette;
        }
        if (($theme['radius'] ?? null) !== null) {
            self::checkInteger($theme['radius'], "$path.radius", 0, 24);
        }
        if (($theme['fontFamily'] ?? null) !== null) {
            // The API also refuses a family missing from Google Fonts; the mock takes any name.
            $theme['fontFamily'] = self::checkString($theme['fontFamily'], "$path.fontFamily", 1, 100);
        }
        return $theme;
    }

    private static function checkSourceId(mixed $value, string $path): string
    {
        if (!is_string($value)) {
            self::refuse('validation/invalid-type', $path, $value);
        }
        if ($value === '') {
            self::invalid('validation/too-small', $path, $value);
        }
        if (mb_strlen($value) > self::IMPORT_ID_MAX_LENGTH) {
            self::invalid('validation/too-big', $path, $value);
        }
        return $value;
    }

    /**
     * An import's lines, as the API's schema reads them: 1 to 1,000, each with its thread and
     * author, its status `published` unless it says otherwise, and `deleted` when it has no text.
     *
     * @return list<array{id: string, parentId: ?string, thread: array{namespace: string, key: string, url: ?string, title: ?string, status: ?string},
     *     author: array{id: ?string, name: string, email: ?string}, body: string, title: ?string, rating: ?int, verified: bool,
     *     createdAt: int, status: string}>
     */
    private static function checkImportLines(mixed $lines, int $now): array
    {
        if (!is_array($lines) || !array_is_list($lines)) {
            self::refuse('validation/invalid-type', 'posts', $lines);
        }
        if (count($lines) < 1) {
            self::invalid('validation/too-small', 'posts', $lines);
        }
        if (count($lines) > self::DISCUSSION_IMPORT_MAX_LINES) {
            self::invalid('validation/too-big', 'posts', $lines);
        }
        $checked = [];
        foreach ($lines as $index => $value) {
            $path = "posts.$index";
            $line = self::checkObject($value, $path);
            self::rejectUnknownKeys($line, $path, ['id', 'parentId', 'thread', 'author', 'body', 'title', 'rating', 'verified', 'attachments', 'createdAt', 'status']);
            $id = self::checkSourceId(self::member($line, 'id'), "$path.id");
            // The mock fetches and moderates no attachments, so it only checks them.
            if (array_key_exists('attachments', $line)) {
                $attachments = $line['attachments'];
                if (!is_array($attachments) || !array_is_list($attachments)) {
                    self::invalid('validation/invalid-type', "$path.attachments", $attachments);
                }
                if (count($attachments) > self::POST_ATTACHMENTS_MAX) {
                    self::invalid('validation/too-big', "$path.attachments", $attachments);
                }
                foreach ($attachments as $at => $attachment) {
                    $entry = self::checkObject($attachment, "$path.attachments.$at");
                    self::rejectUnknownKeys($entry, "$path.attachments.$at", ['url']);
                    $attachmentUrl = self::member($entry, 'url');
                    if ($attachmentUrl === null || $attachmentUrl === self::absent()) {
                        self::refuse('validation/invalid-type', "$path.attachments.$at.url", $attachmentUrl);
                    }
                    self::checkHttpUrl($attachmentUrl, "$path.attachments.$at.url");
                }
            }
            $parentId = ($line['parentId'] ?? null) === null ? null : self::checkSourceId($line['parentId'], "$path.parentId");
            $thread = self::checkObject(self::member($line, 'thread'), "$path.thread");
            self::rejectUnknownKeys($thread, "$path.thread", ['key', 'url', 'title', 'namespace', 'status']);
            $key = self::checkString(self::member($thread, 'key'), "$path.thread.key", 1, self::THREAD_KEY_MAX_LENGTH);
            $namespace = array_key_exists('namespace', $thread) ? self::checkString($thread['namespace'], "$path.thread.namespace", 1, 64) : 'default';
            $url = array_key_exists('url', $thread) ? self::checkHttpUrl($thread['url'], "$path.thread.url") : null;
            $title = array_key_exists('title', $thread) ? self::checkThreadTitle($thread['title'], "$path.thread.title") : null;
            $threadStatus = ($thread['status'] ?? null) === null ? null : self::checkEnum($thread['status'], "$path.thread.status", ['open', 'closed']);
            $author = self::checkObject(self::member($line, 'author'), "$path.author");
            self::rejectUnknownKeys($author, "$path.author", ['id', 'name', 'email']);
            $authorId = ($author['id'] ?? null) === null ? null : self::checkSourceId($author['id'], "$path.author.id");
            $name = self::checkString(self::member($author, 'name'), "$path.author.name", 0, self::AUTHOR_NAME_MAX_LENGTH);
            $email = null;
            if (($author['email'] ?? null) !== null) {
                $email = strtolower(self::checkString($author['email'], "$path.author.email", 0, 320));
                if (!preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/D', $email)) {
                    self::invalid(ErrorCodes::VALIDATION_INVALID_FORMAT, "$path.author.email", $email);
                }
            }
            // A guest known only by their email address belongs to whoever signs in with it.
            if ($authorId === null && $email === null) {
                array_key_exists('id', $author)
                    ? self::invalid(ErrorCodes::VALIDATION_INVALID_VALUE, "$path.author.id", $author['id'])
                    : self::invalid(ErrorCodes::VALIDATION_INVALID_VALUE, "$path.author.id");
            }
            $body = self::member($line, 'body');
            if (!is_string($body)) {
                self::refuse('validation/invalid-type', "$path.body", $body);
            }
            if (mb_strlen($body) > self::POST_BODY_MAX_LENGTH) {
                self::invalid('validation/too-big', "$path.body", $body);
            }
            $postTitle = null;
            if (array_key_exists('title', $line) && $line['title'] !== null) {
                $postTitle = self::checkString($line['title'], "$path.title", 1, 140);
            }
            $rating = null;
            if (array_key_exists('rating', $line)) {
                $rawRating = $line['rating'];
                if (!is_int($rawRating)) {
                    self::refuse('validation/invalid-type', "$path.rating", $rawRating);
                }
                if ($rawRating < 1) {
                    self::invalid('validation/too-small', "$path.rating", $rawRating);
                }
                if ($rawRating > 5) {
                    self::invalid('validation/too-big', "$path.rating", $rawRating);
                }
                $rating = $rawRating;
            }
            $verified = false;
            if (array_key_exists('verified', $line)) {
                if (!is_bool($line['verified'])) {
                    self::refuse('validation/invalid-type', "$path.verified", $line['verified']);
                }
                $verified = $line['verified'];
            }
            $createdAt = self::member($line, 'createdAt');
            if (!is_int($createdAt)) {
                self::refuse('validation/invalid-type', "$path.createdAt", $createdAt);
            }
            if ($createdAt < self::DISCUSSION_IMPORT_EARLIEST_CREATED_AT) {
                self::invalid('validation/too-small', "$path.createdAt", $createdAt);
            }
            if ($createdAt > $now + self::DISCUSSION_IMPORT_CLOCK_SKEW_MS) {
                self::invalid('validation/invalid-value', "$path.createdAt", $createdAt);
            }
            $status = self::checkEnum($line['status'] ?? 'published', "$path.status", ['published', 'removed', 'deleted']);
            if (preg_match('/^[\s\x{FEFF}]*$/Du', $body)) {
                $status = 'deleted';
            }
            $checked[] = ['id' => $id, 'parentId' => $parentId, 'thread' => ['namespace' => $namespace, 'key' => $key, 'url' => $url, 'title' => $title, 'status' => $threadStatus],
                'author' => ['id' => $authorId, 'name' => $name, 'email' => $email],
                'body' => $body, 'title' => $postTitle, 'rating' => $rating, 'verified' => $verified, 'createdAt' => $createdAt, 'status' => $status];
        }
        return $checked;
    }

    /** Whether readers can see a post with this status, so it counts. */
    private static function isVisibleStatus(string $status): bool
    {
        return $status === 'published' || $status === 'limited';
    }

    private function thread(string $threadId): array
    {
        return $this->threads[$threadId] ?? self::fail(ErrorCodes::THREAD_NOT_FOUND, null, 'Thread not found.');
    }

    private function post(string $postId): array
    {
        return $this->posts[$postId] ?? self::fail(ErrorCodes::POST_NOT_FOUND, null, 'Post not found.');
    }

    /**
     * Checks a list query that takes only `cursor`, `pageSize` and `$filters`: any other key is
     * `validation/unknown-field`, then the page size is checked.
     */
    private static function checkCursorQuery(array $query, array $filters = []): void
    {
        foreach (array_keys($query) as $key) {
            if (!in_array((string) $key, ['cursor', 'pageSize', ...$filters], true)) {
                self::unknownField('', (string) $key);
            }
        }
        self::size($query, 'pageSize', self::DEFAULT_PAGE_SIZE, self::MAX_PAGE_SIZE);
    }

    /**
     * A body's `assetIds`: one to `$max` asset IDs.
     *
     * @return list<string>
     */
    private static function checkAssetIds(array $json, int $max): array
    {
        $ids = $json['assetIds'] ?? null;
        if (!is_array($ids) || !array_is_list($ids)) {
            self::invalidMember('validation/invalid-type', '', $json, 'assetIds');
        }
        if (count($ids) < 1) {
            self::invalid('validation/too-small', 'assetIds', $ids);
        }
        if (count($ids) > $max) {
            self::invalid('validation/too-big', 'assetIds', $ids);
        }
        foreach ($ids as $index => $id) {
            if (!is_string($id)) {
                self::invalid('validation/invalid-type', "assetIds.$index", $id);
            }
            if (!preg_match(self::ASSET_ID_PATTERN, $id)) {
                self::invalid('validation/invalid-format', "assetIds.$index", $id);
            }
        }
        return $ids;
    }

    // Shared pages, like the API's (SharedPages.ts). The mock serves none of them: `url` is a link of
    // the API's shape that opens nothing, and no files arrive through it.

    /** What shared pages may hold, like the API's (SharedPage.ts). */
    private const SHARED_PAGES_MAX_PER_PROJECT = 1000;
    private const SHARED_PAGE_MAX_SECTIONS = 12;
    private const SHARED_PAGE_SECTION_MAX_ASSETS = 100;
    private const SHARED_PAGE_MAX_ALLOWED_EMAILS = 500;
    private const SHARED_PAGE_DEFAULT_LIFETIME_MS = 7 * 24 * 60 * 60_000;
    private const SHARED_PAGE_MAX_DOWNLOAD_LIMIT = 1_000_000;
    private const SHARED_PAGE_KEYS = ['sections', 'collect', 'title', 'message', 'slug', 'coverAssetId', 'allowDownload', 'maxDownloads',
        'notifyCreator', 'excludeAiSafetyFlagged', 'allowedEmails', 'allowAccessRequests', 'password', 'expiresAt'];
    /** What takes `null`, and what only an update does, to clear it. */
    private const SHARED_PAGE_NULLABLE_KEYS = ['collect', 'maxDownloads', 'allowedEmails', 'expiresAt'];
    private const SHARED_PAGE_CLEARABLE_KEYS = ['title', 'message', 'slug', 'coverAssetId', 'password'];
    /** A readable address: words joined by hyphens, never one that could be a page's random address or a path its host uses. */
    private const SHARED_PAGE_SLUG = '/^(?![0-9a-z]{22}$)(?!(?:share-assets|favicon|robots|sitemap|well-known)$)[a-z0-9]+(?:-[a-z0-9]+)*$/D';
    /** Who may open a page: an address, or `@example.com` for everyone at a domain. */
    private const SHARED_PAGE_ALLOWED_EMAIL = '/^[^\s@,;<>"]*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/D';

    private function sharedPage(string $sharedPageId): array
    {
        return $this->sharedPages[$sharedPageId] ?? self::fail(ErrorCodes::SHARED_PAGE_NOT_FOUND, null, 'Shared page not found.');
    }

    private function toSharedPage(array $page): array
    {
        $expired = $page['expiresAt'] !== null && $page['expiresAt'] <= ($this->now)();
        return [...$page, 'url' => 'https://mock.calmlens.page/' . ($page['slug'] ?? substr($page['id'], strlen('shr_'))),
            'status' => $expired ? 'expired' : 'active'];
    }

    /** The settings a body holds, as a page keeps them. Only an update takes `null` for what it can remove. */
    private static function checkSharedPageBody(array $json, bool $update): array
    {
        self::rejectUnknownKeys($json, '', self::SHARED_PAGE_KEYS);
        $clearable = [...self::SHARED_PAGE_NULLABLE_KEYS, ...($update ? self::SHARED_PAGE_CLEARABLE_KEYS : [])];
        $settings = [];
        foreach ($json as $field => $value) {
            $settings[$field] = $value === null && in_array($field, $clearable, true) ? null : self::checkSharedPageField($field, $value);
        }
        if (array_key_exists('password', $settings)) {
            $settings['passwordProtected'] = $settings['password'] !== null;
        }
        // `notifyCreator` is checked but not kept: an API key has nobody to email.
        unset($settings['password'], $settings['notifyCreator']);
        return $settings;
    }

    private static function checkSharedPageField(string $field, mixed $value): mixed
    {
        return match ($field) {
            'sections' => self::checkSharedPageSections($value),
            'collect' => self::checkSharedPageCollection($value),
            'title' => self::checkString($value, $field, 1, 120),
            'message' => self::checkString($value, $field, 1, 1000),
            'slug' => self::checkSharedPageSlug($value),
            'coverAssetId' => self::checkSharedPageId($value, 'asset', $field),
            'maxDownloads' => self::checkInteger($value, $field, 1, self::SHARED_PAGE_MAX_DOWNLOAD_LIMIT),
            'allowedEmails' => self::checkSharedPageEmails($value),
            'password' => self::checkSharedPagePassword($value),
            'expiresAt' => self::checkInteger($value, $field, 1, 2 ** 53 - 1),
            default => self::checkBoolean($value, $field),
        };
    }

    private static function checkBoolean(mixed $value, string $path): bool
    {
        if (!is_bool($value)) {
            self::invalid('validation/invalid-type', $path, $value);
        }
        return $value;
    }

    /** The ID of an asset or folder: `$prefix` and 20 base62 characters. */
    private static function checkSharedPageId(mixed $value, string $prefix, string $path): string
    {
        if (!is_string($value)) {
            self::invalid('validation/invalid-type', $path, $value);
        }
        if (!preg_match("/^{$prefix}_[0-9A-Za-z]{20}$/D", $value)) {
            self::invalid('validation/invalid-format', $path, $value);
        }
        return $value;
    }

    private static function checkSharedPageList(mixed $value, string $path, int $max): array
    {
        if (!is_array($value) || !array_is_list($value)) {
            self::invalid('validation/invalid-type', $path, $value);
        }
        if (count($value) > $max) {
            self::invalid('validation/too-big', $path, $value);
        }
        return $value;
    }

    /** Each section shows a folder or assets, never both or neither. */
    private static function checkSharedPageSections(mixed $value): array
    {
        $sections = [];
        foreach (self::checkSharedPageList($value, 'sections', self::SHARED_PAGE_MAX_SECTIONS) as $index => $section) {
            $path = "sections.$index";
            $section = self::checkObject($section, $path);
            $title = isset($section['title']) ? self::checkString($section['title'], "$path.title", 1, 120) : null;
            $folderId = isset($section['folderId']) ? self::checkSharedPageId($section['folderId'], 'fldr', "$path.folderId") : null;
            $subfolders = !array_key_exists('includeSubfolders', $section)
                || self::checkBoolean($section['includeSubfolders'], "$path.includeSubfolders");
            $assetIds = null;
            if (isset($section['assetIds'])) {
                $assetIds = self::checkSharedPageList($section['assetIds'], "$path.assetIds", self::SHARED_PAGE_SECTION_MAX_ASSETS);
                if ($assetIds === []) {
                    self::invalid('validation/too-small', "$path.assetIds", $assetIds);
                }
                foreach ($assetIds as $position => $assetId) {
                    self::checkSharedPageId($assetId, 'asset', "$path.assetIds.$position");
                }
                $assetIds = array_values(array_unique($assetIds));
            }
            self::rejectUnknownKeys($section, $path, ['title', 'folderId', 'includeSubfolders', 'assetIds']);
            if (($folderId === null) === ($assetIds === null)) {
                self::invalid('validation/invalid-value', $path, $section);
            }
            $sections[] = ['title' => $title, 'folderId' => $folderId, 'includeSubfolders' => $folderId !== null && $subfolders,
                'assetIds' => $assetIds];
        }
        return $sections;
    }

    private static function checkSharedPageCollection(mixed $value): array
    {
        $collect = self::checkObject($value, 'collect');
        $folderId = isset($collect['folderId']) ? self::checkSharedPageId($collect['folderId'], 'fldr', 'collect.folderId') : null;
        self::rejectUnknownKeys($collect, 'collect', ['folderId']);
        return ['folderId' => $folderId];
    }

    private static function checkSharedPageSlug(mixed $value): string
    {
        if (!is_string($value)) {
            self::invalid('validation/invalid-type', 'slug', $value);
        }
        $slug = strtolower(trim($value));
        if (strlen($slug) < 3 || strlen($slug) > 60 || !preg_match(self::SHARED_PAGE_SLUG, $slug)) {
            self::invalid('validation/invalid-value', 'slug', $slug);
        }
        return $slug;
    }

    private static function checkSharedPageEmails(mixed $value): array
    {
        $entries = [];
        foreach (self::checkSharedPageList($value, 'allowedEmails', self::SHARED_PAGE_MAX_ALLOWED_EMAILS) as $index => $email) {
            if (!is_string($email)) {
                self::invalid('validation/invalid-type', "allowedEmails.$index", $email);
            }
            $entry = mb_strtolower(trim($email));
            if (mb_strlen($entry) > 254 || !preg_match(self::SHARED_PAGE_ALLOWED_EMAIL, $entry)) {
                self::invalid('validation/invalid-value', "allowedEmails.$index", $entry);
            }
            $entries[] = $entry;
        }
        return array_values(array_unique($entries));
    }

    private static function checkSharedPagePassword(mixed $password): string
    {
        if (!is_string($password)) {
            self::invalid('validation/invalid-type', 'password', $password);
        }
        if (mb_strlen($password) < 6) {
            self::invalid('validation/too-small', 'password', $password);
        }
        if (mb_strlen($password) > 128) {
            self::invalid('validation/too-big', 'password', $password);
        }
        return $password;
    }

    /** One of the project's assets that a page can show: not a child asset, nor in the trash. */
    private function sharedAsset(string $id): ?array
    {
        $asset = $this->assets[$id] ?? null;
        return $asset === null || ($asset['trashedAt'] ?? null) !== null || ($asset['parentId'] ?? null) !== null ? null : $asset;
    }

    /** The folders and assets of new sections must exist, unless `$kept` showed them already. */
    private function checkSharedPageContent(array $sections, array $kept): void
    {
        foreach (array_diff(array_filter(array_column($sections, 'folderId')), array_filter(array_column($kept, 'folderId'))) as $folderId) {
            $this->folder($folderId);
        }
        $named = array_unique(array_merge(...array_filter(array_column($sections, 'assetIds'))));
        $known = array_merge(...array_filter(array_column($kept, 'assetIds')));
        $missing = array_values(array_filter(array_diff($named, $known), fn (string $id): bool => $this->sharedAsset($id) === null));
        if ($missing !== []) {
            self::fail(ErrorCodes::ASSET_NOT_FOUND, null, 'Asset not found', ['assetIds' => $missing]);
        }
    }

    /** Keeps `$page` with `$settings`, in the order the API checks them. */
    private function putSharedPage(array $page, array $settings): array
    {
        $this->checkSharedPageContent($settings['sections'] ?? [], $page['sections']);
        $cover = $settings['coverAssetId'] ?? null;
        if ($cover !== null && $cover !== $page['coverAssetId'] && ($this->sharedAsset($cover)['type'] ?? null) !== 'image') {
            self::fail(ErrorCodes::ASSET_NOT_FOUND, null, 'Asset not found', ['assetIds' => [$cover]]);
        }
        if (isset($settings['expiresAt']) && $settings['expiresAt'] <= ($this->now)()) {
            self::fail(ErrorCodes::SHARED_PAGE_EXPIRY_INVALID, null, 'The expiry has passed.');
        }
        $updated = [...$page, ...$settings];
        if ($updated['sections'] === [] && $updated['collect'] === null) {
            self::fail(ErrorCodes::SHARED_PAGE_EMPTY, null, 'The page has nothing to show or collect.');
        }
        if (!isset($this->sharedPages[$page['id']]) && count($this->sharedPages) >= self::SHARED_PAGES_MAX_PER_PROJECT) {
            self::fail(ErrorCodes::SHARED_PAGE_LIMIT_REACHED, null, 'The project has the most shared pages it can have.',
                ['limit' => self::SHARED_PAGES_MAX_PER_PROJECT]);
        }
        foreach ($this->sharedPages as $other) {
            if (isset($settings['slug']) && $other['slug'] === $settings['slug'] && $other['id'] !== $page['id']) {
                self::fail(ErrorCodes::SHARED_PAGE_SLUG_TAKEN, null, 'Another page has this address.', ['slug' => $settings['slug']]);
            }
        }
        if (isset($settings['collect'])) {
            $folderId = $settings['collect']['folderId'];
            // Files come through an uploader, which refuses a folder the project doesn't have.
            if ($folderId !== null && !isset($this->folders[$folderId])) {
                self::fail(ErrorCodes::UPLOADER_INVALID_FOLDER, null, "The folder isn't in this project.");
            }
            $updated['collect'] = ['fileCount' => 0, 'lastFileAt' => null, ...($page['collect'] ?? []), ...$settings['collect']];
        }
        return $this->toSharedPage($this->sharedPages[$page['id']] = $updated);
    }

    /** `GET /projects/:projectId/shared-pages`: newest first, or only those showing `folderId`. */
    private function listSharedPages(array $query): array
    {
        self::checkCursorQuery($query, ['folderId']);
        $folderId = $query['folderId'] ?? null;
        if ($folderId !== null) {
            $this->folder(self::checkSharedPageId($folderId, 'fldr', 'folderId'));
        }
        $pages = array_filter($this->sharedPages, static fn (array $page): bool => $folderId === null
            || in_array($folderId, array_column($page['sections'], 'folderId'), true));
        return $this->page(array_map($this->toSharedPage(...), $pages), $query, "shared-pages:{$this->projectId}:$folderId");
    }

    /**
     * `POST /projects/:projectId/shared-pages`: a page that shows folders and assets, collects files,
     * or both, for seven days unless `expiresAt` says otherwise.
     */
    private function createSharedPage(array $json): array
    {
        $settings = self::checkSharedPageBody($json, false);
        $now = ($this->now)();
        $page = $this->putSharedPage(['id' => ($this->createId)('shr'), 'projectId' => $this->projectId, 'slug' => null,
            'title' => null, 'message' => null, 'coverAssetId' => null, 'sections' => [], 'collect' => null,
            'allowDownload' => true, 'maxDownloads' => null, 'notifyCreator' => false, 'excludeAiSafetyFlagged' => false,
            'allowedEmails' => null, 'allowAccessRequests' => false, 'viewCount' => 0, 'downloadCount' => 0,
            'lastViewedAt' => null, 'passwordProtected' => false,
            'expiresAt' => $now + self::SHARED_PAGE_DEFAULT_LIFETIME_MS, 'createdAt' => $now, 'updatedAt' => $now], $settings);
        // Like the API, a new page is 201 Created.
        $this->status = 201;
        return $page;
    }

    /** GET, PATCH and DELETE /shared-pages/:sharedPageId, like the API. */
    private function sharedPageRoute(string $method, string $sharedPageId, array $json): ?array
    {
        switch ($method) {
            case 'GET':
                return $this->toSharedPage($this->sharedPage($sharedPageId));
            case 'PATCH':
                // Changes only what the body holds.
                $settings = self::checkSharedPageBody($json, true);
                return $this->putSharedPage([...$this->sharedPage($sharedPageId), 'updatedAt' => ($this->now)()], $settings);
            case 'DELETE':
                // The page stops opening; its assets stay.
                $this->sharedPage($sharedPageId);
                unset($this->sharedPages[$sharedPageId]);
                return null;
        }
        throw new \LogicException("MockServerClient does not emulate $method for a shared page; enqueue a response for it");
    }

    // Custom domains, like the API's (CustomDomains.ts). The mock has no edge provider: a new
    // domain waits for its DNS record (`pending-dns`) and is never checked, so it stays there.

    /** The most custom domains a project has, like the API's. */
    private const DOMAINS_MAX_PER_PROJECT = 10;
    /** A custom domain's hostname: a subdomain, ending in an alphabetic top-level domain (CustomDomain.ts). */
    private const DOMAIN_HOSTNAME_PATTERN = '/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,63}$/D';
    private const DOMAIN_HOSTNAME_MAX_LENGTH = 253;
    /** What every domain's CNAME record points to, like the API's. */
    private const DOMAIN_CNAME_TARGET = 'domains.calmlens.com';

    private function domain(string $domainId): array
    {
        return $this->domains[$domainId] ?? self::fail(ErrorCodes::CUSTOM_DOMAIN_NOT_FOUND, null, 'Custom domain not found.');
    }

    /** A custom domain's hostname, trimmed and lowercased: a subdomain that isn't CalmLens's own. */
    private static function checkDomainHostname(mixed $hostname): string
    {
        if (!is_string($hostname)) {
            self::refuse('validation/invalid-type', 'hostname', $hostname);
        }
        $normalized = strtolower(trim($hostname));
        if (strlen($normalized) > self::DOMAIN_HOSTNAME_MAX_LENGTH) {
            self::invalid('validation/too-big', 'hostname', $normalized);
        }
        if (!preg_match(self::DOMAIN_HOSTNAME_PATTERN, $normalized)) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_FORMAT, 'hostname', $normalized);
        }
        if ($normalized === 'calmlens.com' || str_ends_with($normalized, '.calmlens.com')) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_VALUE, 'hostname', $normalized);
        }
        return $normalized;
    }

    /** What a domain serves, of the options the body holds. */
    private static function checkDomainOptions(array $json): array
    {
        $options = array_intersect_key($json, ['cloudinaryPaths' => true, 'sharedPages' => true]);
        foreach ($options as $key => $value) {
            self::checkBoolean($value, $key);
        }
        return $options;
    }

    private function listDomains(array $query): array
    {
        self::checkCursorQuery($query);
        return $this->page($this->domains, $query, "domains:{$this->projectId}");
    }

    /**
     * `POST /projects/:projectId/domains`: the project must be the project's, the 11th domain is
     * `custom-domain/limit-reached` and a hostname already added is `custom-domain/hostname-taken`.
     */
    private function createDomain(array $json): array
    {
        self::rejectUnknownKeys($json, '', ['hostname', 'cloudinaryPaths', 'sharedPages']);
        $hostname = self::checkDomainHostname(self::member($json, 'hostname'));
        $options = self::checkDomainOptions($json);
        if (count($this->domains) >= self::DOMAINS_MAX_PER_PROJECT) {
            self::fail(ErrorCodes::CUSTOM_DOMAIN_LIMIT_REACHED, null, 'The project has the most custom domains it can have.',
                ['limit' => self::DOMAINS_MAX_PER_PROJECT]);
        }
        foreach ($this->domains as $domain) {
            if ($domain['hostname'] === $hostname) {
                self::fail(ErrorCodes::CUSTOM_DOMAIN_HOSTNAME_TAKEN, null, 'The hostname is already added.', ['hostname' => $hostname]);
            }
        }
        $now = ($this->now)();
        $domainId = ($this->createId)('dom');
        $domain = ['id' => $domainId, 'projectId' => $this->projectId, 'hostname' => $hostname,
            'status' => 'pending-dns',
            'verificationRecord' => ['type' => 'TXT', 'name' => '_calmlens-verification.' . $hostname, 'value' => 'calmlens-verification=' . $domainId],
            'dnsRecord' => ['type' => 'CNAME', 'name' => $hostname, 'value' => self::DOMAIN_CNAME_TARGET],
            'problems' => [], 'cloudinaryPaths' => false, 'sharedPages' => false, 'checkedAt' => null, 'createdAt' => $now, 'updatedAt' => $now, ...$options];
        // Like the API, a new domain is 201 Created.
        $this->status = 201;
        return $this->domains[$domain['id']] = $domain;
    }

    /** GET, PATCH and DELETE /domains/:domainId, like the API. */
    private function domainRoute(string $method, string $domainId, array $json): ?array
    {
        switch ($method) {
            case 'GET':
                return $this->domain($domainId);
            case 'PATCH':
                return $this->updateDomain($domainId, $json);
            case 'DELETE':
                // The domain stops serving; its assets stay.
                $this->domain($domainId);
                unset($this->domains[$domainId]);
                return null;
        }
        throw new \LogicException("MockServerClient does not emulate $method for a custom domain; enqueue a response for it");
    }

    /** `PATCH /domains/:domainId`: changes only what the body holds. */
    private function updateDomain(string $domainId, array $json): array
    {
        self::rejectUnknownKeys($json, '', ['cloudinaryPaths', 'sharedPages']);
        $options = self::checkDomainOptions($json);
        return $this->domains[$domainId] = [...$this->domain($domainId), ...$options, 'updatedAt' => ($this->now)()];
    }

    /**
     * `POST /projects/:projectId/discussion-imports`, line by line in order, like the API: a line imported
     * before is skipped, or with `update` corrected; a line with no text is
     * a deleted placeholder; otherwise its thread is found by key (or created), and a reply whose
     * parent isn't imported in that thread fails with `post/parent-not-found`.
     */
    private function importDiscussions(string $projectId, array $json): array
    {
        self::rejectUnknownKeys($json, '', ['posts', 'classify', 'update']);
        $lines = self::checkImportLines(self::member($json, 'posts'), ($this->now)());
        foreach (['classify', 'update'] as $flag) {
            if (array_key_exists($flag, $json) && !is_bool($json[$flag])) {
                self::invalid('validation/invalid-type', $flag, $json[$flag]);
            }
        }
        $update = ($json['update'] ?? null) === true;
        $result = ['imported' => 0, 'updated' => 0, 'skipped' => 0, 'failed' => []];
        $seen = [];
        foreach ($lines as $line) {
            $first = !isset($seen[$line['id']]);
            $seen[$line['id']] = true;
            $existing = $this->importedPost($projectId, $line['id']);
            if ($existing !== null) {
                if ($update && $first && $this->updateImportedPost($existing, $line)) {
                    $result['updated']++;
                } else {
                    $result['skipped']++;
                }
                continue;
            }
            $threadId = $this->importThread($projectId, $line['thread'], $line['createdAt']);
            $parent = $line['parentId'] === null ? null : $this->importedPost($projectId, $line['parentId']);
            if ($line['parentId'] !== null && ($parent['threadId'] ?? null) !== $threadId) {
                $result['failed'][] = ['id' => $line['id'], 'code' => ErrorCodes::POST_PARENT_NOT_FOUND];
                continue;
            }
            $authorId = $this->importDiscussionAuthor($line['author'], $line['createdAt']);
            $post = ['id' => ($this->createId)('post'), 'projectId' => $projectId, 'threadId' => $threadId, 'parentId' => $parent['id'] ?? null,
                'depth' => $parent === null ? 0 : $parent['depth'] + 1, 'authorId' => $authorId, 'body' => $line['status'] === 'deleted' ? '' : $line['body'],
                'title' => $line['status'] === 'deleted' ? null : $line['title'], 'rating' => $line['rating'],
                'verified' => $line['status'] !== 'deleted' && $line['verified'],
                'status' => $line['status'], 'removedBy' => $line['status'] === 'removed' ? 'moderator' : null, 'removal' => null, 'featured' => false,
                'likes' => 0, 'source' => 'imported', 'importId' => $line['id'], 'createdAt' => $line['createdAt'], 'editedAt' => null,
                'revision' => 1, 'updatedAt' => ($this->now)()];
            $this->posts[$post['id']] = $post;
            if (self::isVisibleStatus($post['status'])) {
                $last = $this->threads[$threadId]['lastPostAt'];
                $this->threads[$threadId]['lastPostAt'] = max($last ?? 0, $post['createdAt']);
            }
            $result['imported']++;
        }
        return $result;
    }

    /**
     * Corrects a post imported before from its line again and says whether it changed: an import
     * takes a post down or deletes it but never brings one back, and a deleted post stays as it is.
     */
    private function updateImportedPost(array $post, array $line): bool
    {
        $current = $post['status'];
        if ($current === 'deleted') {
            return false;
        }
        $status = in_array($line['status'], ['deleted', 'removed'], true) ? $line['status'] : $current;
        $body = $status === 'deleted' ? '' : $line['body'];
        if ($status === $current && $body === $post['body']) {
            return false;
        }
        $removedBy = match ($status) {
            'removed' => $post['removedBy'] ?? 'moderator',
            'deleted' => null,
            default => $post['removedBy'],
        };
        $this->posts[$post['id']] = ['status' => $status, 'body' => $body, 'removedBy' => $removedBy,
            'removal' => $status === 'deleted' ? null : $post['removal'],
            'revision' => $post['revision'] + 1, 'updatedAt' => ($this->now)()] + $post;
        return true;
    }

    private function importedPost(string $projectId, string $importId): ?array
    {
        foreach ($this->posts as $post) {
            if ($post['projectId'] === $projectId && $post['importId'] === $importId) {
                return $post;
            }
        }
        return null;
    }

    /**
     * The ID of the project's thread for the line's key, created at `$createdAt` on first use; the
     * line's URL and title, when it has them, replace the thread's.
     */
    private function importThread(string $projectId, array $line, int $createdAt): string
    {
        $id = null;
        foreach ($this->threads as $candidate) {
            if ($candidate['projectId'] === $projectId && $candidate['key'] === $line['key'] && $candidate['namespace'] === $line['namespace']) {
                $id = $candidate['id'];
                break;
            }
        }
        if ($id === null) {
            $id = ($this->createId)('thr');
            $this->threads[$id] = ['id' => $id, 'projectId' => $this->projectId, 'namespace' => $line['namespace'], 'key' => $line['key'],
                'url' => null, 'title' => null, 'status' => $line['status'] ?? 'open', 'visibility' => 'public', 'members' => [],
                'premoderation' => null, 'createdAt' => $createdAt,
                'lastPostAt' => null, 'revision' => 1];
        } elseif ($line['status'] !== null) {
            $this->threads[$id]['status'] = $line['status'];
        }
        foreach (['url', 'title'] as $field) {
            if (($line[$field] ?? '') !== '') {
                $this->threads[$id][$field] = $line[$field];
            }
        }
        return $id;
    }

    /**
     * Finds or creates the unified `Author` for an imported post's author. SSO users share their
     * project `authorId`; email-only guests get a generated `athr_` ID keyed by `subject`.
     */
    private function importDiscussionAuthor(array $author, int $seenAt): string
    {
        $subject = $author['id'] !== null ? 'sso:' . $author['id'] : 'email:' . $author['email'];
        $name = $author['name'] === '' ? 'Reader' : $author['name'];
        $existingId = null;
        if ($author['id'] !== null && isset($this->authors[$author['id']])) {
            $existingId = $author['id'];
        } elseif ($author['id'] === null) {
            foreach ($this->authors as $id => $candidate) {
                if ($candidate['subject'] === $subject) {
                    $existingId = $id;
                    break;
                }
            }
        }
        if ($existingId !== null) {
            $candidate = $this->authors[$existingId];
            $this->authors[$existingId] = [
                'subject' => $subject,
                'name' => $name,
                'email' => ($author['email'] ?? '') !== '' ? $author['email'] : $candidate['email'],
                'lastSeenAt' => max($candidate['lastSeenAt'], $seenAt),
            ] + $candidate;
            return $existingId;
        }
        $id = $author['id'] ?? ($this->createId)('athr');
        $this->touchAuthor($id, $seenAt);
        $this->authors[$id] = ['subject' => $subject, 'name' => $name, 'email' => $author['email']] + $this->authors[$id];
        return $id;
    }

    /**
     * The thread as the API returns it, with its visible posts counted. Its `lastPostAt` is
     * stored: an import raises it, and nothing lowers it.
     */
    private function toThread(array $thread): array
    {
        $count = 0;
        $buckets = [0, 0, 0, 0, 0];
        $ratingTotal = 0;
        $ratingSum = 0;
        foreach ($this->posts as $post) {
            if ($post['threadId'] === $thread['id'] && self::isVisibleStatus($post['status'])) {
                $count++;
                $rating = $post['rating'] ?? null;
                if ($post['parentId'] === null && is_int($rating) && $rating >= 1 && $rating <= 5) {
                    $buckets[$rating - 1]++;
                    $ratingTotal++;
                    $ratingSum += $rating;
                }
            }
        }
        $average = $ratingTotal > 0 ? round($ratingSum / $ratingTotal, 1) : 0;
        return [
            'postCount' => $count,
            'ratingSummary' => [
                'count' => $ratingTotal,
                'average' => $average,
                'counts' => ['1' => $buckets[0], '2' => $buckets[1], '3' => $buckets[2], '4' => $buckets[3], '5' => $buckets[4]],
            ],
        ] + $thread;
    }

    /** `GET /projects/:projectId/threads`: newest first, by `status`, `key`/`keys`, `namespace`, `visibility` and `memberId`. */
    private function listThreads(string $projectId, array $query): array
    {
        self::checkCursorQuery($query, ['status', 'key', 'keys', 'namespace', 'visibility', 'memberId']);
        $status = $query['status'] ?? null;
        if ($status !== null && $status !== 'open' && $status !== 'closed') {
            self::invalid(ErrorCodes::VALIDATION_INVALID_VALUE, 'status', $status);
        }
        $key = $query['key'] ?? null;
        if ($key !== null && !is_string($key)) {
            self::invalid('validation/invalid-type', 'key', $key);
        }
        $key = $key === null ? null : trim($key);
        if ($key === '') {
            self::invalid('validation/too-small', 'key', $key);
        }
        $keys = null;
        if (array_key_exists('keys', $query)) {
            $rawKeys = $query['keys'];
            $keys = is_string($rawKeys) ? explode(',', $rawKeys) : (is_array($rawKeys) ? $rawKeys : [$rawKeys]);
            if (count($keys) === 0) {
                self::invalid('validation/too-small', 'keys', $keys);
            }
            if (count($keys) > 50) {
                self::invalid('validation/too-big', 'keys', $keys);
            }
            foreach ($keys as $index => $entry) {
                if (!is_string($entry)) {
                    self::invalid('validation/invalid-type', "keys.$index", $entry);
                }
                $keys[$index] = self::checkString(trim($entry), "keys.$index", 1, self::THREAD_KEY_MAX_LENGTH);
            }
        }
        $namespace = isset($query['namespace']) ? self::checkString($query['namespace'], 'namespace', 1, 64) : null;
        $visibility = isset($query['visibility']) ? self::checkEnum($query['visibility'], 'visibility', self::THREAD_VISIBILITIES) : null;
        $memberId = isset($query['memberId']) ? self::checkAuthorId($query['memberId'], 'memberId') : null;
        $threads = array_filter($this->threads, fn (array $thread) => $thread['projectId'] === $projectId && ($namespace === null || $thread['namespace'] === $namespace)
            && ($status === null || $thread['status'] === $status) && ($key === null || $thread['key'] === $key)
            && ($keys === null || in_array($thread['key'], $keys, true))
            && ($visibility === null || $thread['visibility'] === $visibility)
            && ($memberId === null || in_array($memberId, $thread['members'], true)));
        $sortedKeys = $keys ?? [];
        sort($sortedKeys);
        $page = $this->page($threads, $query, "threads:$projectId:$namespace:" . ($status ?? '') . ':' . ($key ?? '') . ':' . implode(',', $sortedKeys)
            . ":$visibility:$memberId");
        $page['items'] = array_map(fn (array $thread) => $this->toThread($thread), $page['items']);
        return $page;
    }

    private static function checkPositiveRevision(array $json): ?int
    {
        if (!array_key_exists('revision', $json)) {
            return null;
        }
        $revision = $json['revision'];
        if (!is_int($revision)) {
            self::invalid('validation/invalid-type', 'revision', $revision);
        }
        if ($revision < 1) {
            self::invalid('validation/too-small', 'revision', $revision);
        }
        return $revision;
    }

    /** An author ID, kept as given. */
    private static function checkAuthorId(mixed $value, string $path): string
    {
        if (!is_string($value)) {
            self::invalid('validation/invalid-type', $path, $value);
        }
        if ($value === '') {
            self::invalid('validation/too-small', $path, $value);
        }
        // UTF-16 code units, as the API counts.
        if (strlen(mb_convert_encoding($value, 'UTF-16LE', 'UTF-8')) / 2 > self::AUTHOR_ID_MAX_LENGTH) {
            self::invalid('validation/too-big', $path, $value);
        }
        return $value;
    }

    /**
     * A private thread's members: up to 100 author IDs, each listed once, and at least `$min`.
     *
     * @return list<string>
     */
    private static function checkThreadMembers(mixed $members, int $min): array
    {
        if (!is_array($members) || !array_is_list($members)) {
            self::invalid('validation/invalid-type', 'members', $members);
        }
        foreach ($members as $index => $member) {
            self::checkAuthorId($member, "members.$index");
        }
        if (count($members) < $min) {
            self::invalid('validation/too-small', 'members', $members);
        }
        if (count($members) > self::PRIVATE_THREAD_MAX_MEMBERS) {
            self::invalid('validation/too-big', 'members', $members);
        }
        if (count(array_unique($members)) !== count($members)) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_VALUE, 'members', $members);
        }
        return $members;
    }

    /**
     * `POST /projects/:projectId/threads`: a thread with no posts yet, public unless `visibility`
     * says `private`, which needs `members`.
     */
    private function createThread(string $projectId, array $json): array
    {
        $namespace = array_key_exists('namespace', $json) ? self::checkString($json['namespace'], 'namespace', 1, 64) : 'default';
        $key = self::checkString(self::member($json, 'key'), 'key', 1, self::THREAD_KEY_MAX_LENGTH);
        $visibility = array_key_exists('visibility', $json)
            ? self::checkEnum($json['visibility'], 'visibility', self::THREAD_VISIBILITIES) : 'public';
        $members = array_key_exists('members', $json) ? self::checkThreadMembers($json['members'], 1) : null;
        $title = self::checkThreadTitle($json['title'] ?? null, 'title');
        $url = self::checkHttpUrl($json['url'] ?? null, 'url');
        $premoderation = isset($json['premoderation'])
            ? self::checkEnum($json['premoderation'], 'premoderation', self::DISCUSSION_PREMODERATIONS) : null;
        self::rejectUnknownKeys($json, '', ['namespace', 'key', 'visibility', 'members', 'title', 'url', 'premoderation']);
        if (($visibility === 'private') !== ($members !== null)) {
            self::refuse(ErrorCodes::VALIDATION_INVALID_VALUE, 'members', self::member($json, 'members'));
        }
        foreach ($this->threads as $thread) {
            if ($thread['projectId'] === $projectId && $thread['namespace'] === $namespace && $thread['key'] === $key) {
                self::fail(ErrorCodes::THREAD_ALREADY_EXISTS, null, 'The project already has a thread with this key.',
                    ['threadId' => $thread['id']]);
            }
        }
        $id = ($this->createId)('thr');
        $this->threads[$id] = ['id' => $id, 'projectId' => $projectId, 'namespace' => $namespace, 'key' => $key,
            'url' => $url, 'title' => $title, 'status' => 'open', 'visibility' => $visibility, 'members' => $members ?? [],
            'premoderation' => $premoderation, 'createdAt' => ($this->now)(), 'lastPostAt' => null, 'revision' => 1];
        // Like the API, a new thread is 201 Created.
        $this->status = 201;
        return $this->toThread($this->threads[$id]);
    }

    /** GET, PATCH and DELETE /threads/:threadId, like the API. */
    private function threadRoute(string $method, string $threadId, array $json): array
    {
        if ($method === 'GET') {
            return $this->toThread($this->thread($threadId));
        }
        if ($method === 'DELETE') {
            $this->thread($threadId);
            unset($this->threads[$threadId]);
            $this->posts = array_filter($this->posts, fn (array $post) => $post['threadId'] !== $threadId);
            return [];
        }
        if ($method !== 'PATCH') {
            throw new \LogicException("MockServerClient does not emulate $method on a thread; enqueue a response for it");
        }
        // Like the API: the strict body first, then the thread; each field given changes.
        self::rejectUnknownKeys($json, '', ['status', 'premoderation', 'title', 'url', 'members', 'revision']);
        $changes = [];
        if (array_key_exists('members', $json)) {
            $changes['members'] = self::checkThreadMembers($json['members'], 0);
        }
        if (array_key_exists('status', $json)) {
            $changes['status'] = self::checkEnum($json['status'], 'status', ['open', 'closed']);
        }
        if (array_key_exists('premoderation', $json)) {
            $changes['premoderation'] = $json['premoderation'] === null ? null
                : self::checkEnum($json['premoderation'], 'premoderation', self::DISCUSSION_PREMODERATIONS);
        }
        if (array_key_exists('title', $json)) {
            $changes['title'] = self::checkThreadTitle($json['title'], 'title');
        }
        if (array_key_exists('url', $json)) {
            $changes['url'] = self::checkHttpUrl($json['url'], 'url');
        }
        $revision = self::checkPositiveRevision($json);
        $thread = $this->thread($threadId);
        if (isset($changes['members']) && $thread['visibility'] !== 'private') {
            self::fail(ErrorCodes::THREAD_NOT_PRIVATE);
        }
        if ($revision !== null && $revision !== $thread['revision']) {
            self::fail(ErrorCodes::THREAD_CHANGED);
        }
        if ($changes !== []) {
            $thread = $this->threads[$threadId] = ['revision' => $thread['revision'] + 1] + $changes + $thread;
        }
        return $this->toThread($thread);
    }

    /** The post as the API returns it: its author and its visible replies counted. */
    private function toPost(array $post): array
    {
        $author = $this->authors[$post['authorId']] ?? null;
        $replies = 0;
        foreach ($this->posts as $reply) {
            if ($reply['parentId'] === $post['id'] && self::isVisibleStatus($reply['status'])) {
                $replies++;
            }
        }
        return ['id' => $post['id'], 'projectId' => $post['projectId'], 'threadId' => $post['threadId'], 'parentId' => $post['parentId'],
            'depth' => $post['depth'], 'author' => ['authorId' => $post['authorId'], 'name' => $author['name'] ?? '',
                'avatarUrl' => null],
            'body' => $post['body'], 'title' => $post['title'] ?? null, 'rating' => $post['rating'] ?? null,
            'verified' => (bool) ($post['verified'] ?? false), 'attachments' => [], 'status' => $post['status'],
            'removedBy' => $post['removedBy'], 'removal' => $post['removal'], 'assetId' => null,
            // The mock masks no words.
            'maskedBody' => null, 'maskedTitle' => null,
            'featured' => $post['featured'], 'likes' => $post['likes'], 'replyCount' => $replies, 'source' => $post['source'],
            'createdAt' => $post['createdAt'], 'editedAt' => $post['editedAt'], 'revision' => $post['revision']];
    }

    /** `GET /projects/:projectId/posts`: newest first, in any status, by thread, author or status. */
    private function listPosts(string $projectId, array $query): array
    {
        self::checkCursorQuery($query, ['threadId', 'authorId', 'status']);
        $threadId = $query['threadId'] ?? null;
        $authorId = $query['authorId'] ?? null;
        $status = $query['status'] ?? null;
        if ($threadId !== null && (!is_string($threadId) || !preg_match('/^thr_[0-9A-Za-z]{20}$/D', $threadId))) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_FORMAT, 'threadId', $threadId);
        }
        if ($authorId !== null) {
            self::checkString($authorId, 'authorId', 1, 256);
        }
        if ($status !== null) {
            self::checkEnum($status, 'status', self::POST_STATUSES);
        }
        $posts = array_filter($this->posts, fn (array $post) => $post['projectId'] === $projectId
            && ($threadId === null || $post['threadId'] === $threadId)
            && ($authorId === null || $post['authorId'] === $authorId)
            && ($status === null || $post['status'] === $status));
        $page = $this->page($posts, $query, "posts:$projectId:" . ($threadId ?? '') . ':' . ($authorId ?? '') . ':' . ($status ?? ''));
        $page['items'] = array_map(fn (array $post) => $this->toPost($post), $page['items']);
        return $page;
    }

    /**
     * GET and PATCH /posts/:postId, like the API: `featured` features it.
     */
    private function postRoute(string $method, string $postId, array $json): array
    {
        if ($method === 'GET') {
            return $this->toPost($this->post($postId));
        }
        if ($method !== 'PATCH') {
            throw new \LogicException("MockServerClient does not emulate $method on a post; enqueue a response for it");
        }
        self::rejectUnknownKeys($json, '', ['featured', 'revision']);
        if (array_key_exists('featured', $json) && !is_bool($json['featured'])) {
            self::invalid('validation/invalid-type', 'featured', $json['featured']);
        }
        $revision = self::checkPositiveRevision($json);
        $post = $this->post($postId);
        if ($revision !== null && $revision !== $post['revision']) {
            self::fail(ErrorCodes::POST_CHANGED);
        }
        if (($json['featured'] ?? null) === true && !self::isVisibleStatus($post['status'])) {
            self::fail(ErrorCodes::POST_NOT_VISIBLE);
        }
        $wasFeatured = $post['featured'];
        if (array_key_exists('featured', $json)) {
            $post = ['featured' => $json['featured'], 'revision' => $post['revision'] + 1, 'updatedAt' => ($this->now)()] + $post;
            $this->posts[$postId] = $post;
        }
        if ($post['featured'] !== $wasFeatured) {
            $thread = $this->threads[$post['threadId']] ?? null;
            $this->recordEvent([
                'type' => $post['featured'] ? 'post.featured' : 'post.unfeatured',
                'facts' => [
                    ['key' => 'thread-namespace', 'value' => $thread['namespace'] ?? 'default'],
                    ['key' => 'thread-id', 'value' => $post['threadId']],
                    ['key' => 'thread-key', 'value' => $thread['key'] ?? ''],
                    ['key' => 'post-id', 'value' => $post['id']],
                    ['key' => 'author-id', 'value' => $post['authorId']],
                ],
            ]);
        }
        return $this->toPost($post);
    }

    /**
     * `POST /posts/:postId/decisions`: the mock's posts are imported without an asset, so the
     * decision is kept on the post itself.
     */
    private function decidePost(string $postId, array $json): array
    {
        [$decision, $note, $categories, $reason] = self::readDecision($json, array_values(array_diff(self::DECISIONS, ['purged'])));
        $post = $this->post($postId);
        if ($post['status'] === 'deleted') {
            self::fail(ErrorCodes::POST_NOT_FOUND, null, 'Post not found.');
        }
        $status = ['allowed' => 'published', 'limited' => 'limited'][$decision] ?? 'removed';
        if ($status === $post['status']) {
            self::fail(ErrorCodes::ASSET_DECISION_UNCHANGED);
        }
        $removed = $status === 'removed';
        $this->posts[$postId] = ['status' => $status, 'removedBy' => $removed ? 'moderator' : null,
            'removal' => $removed ? ['reason' => $reason, 'categories' => $categories, 'note' => $note] : null,
            'revision' => $post['revision'] + 1, 'updatedAt' => ($this->now)()] + $post;
        return $this->toPost($this->posts[$postId]);
    }

    /** GET, PATCH and DELETE /hash-lists/:id and its entries, like the API. Deleting a list deletes its entries. */
    private function hashListRoute(string $method, array $parts, array $query, array $json): ?array
    {
        $id = $parts[1];
        $suffix = $parts[2] ?? '';
        $list = $this->hashList($id);
        if ($method === 'DELETE' && $suffix === 'entries' && isset($parts[3]) && !isset($parts[4])) {
            $entry = $this->hashListEntries[$parts[3]] ?? null;
            if ($entry === null || $entry['hashListId'] !== $id) {
                self::fail(ErrorCodes::HASH_LIST_ENTRY_NOT_FOUND, null, 'Hash list entry not found.');
            }
            unset($this->hashListEntries[$parts[3]]);
            return null;
        }
        if (isset($parts[3])) {
            throw new \LogicException("MockServerClient does not emulate $method /" . implode('/', $parts) . '; enqueue a response for it');
        }
        switch ($method . ' ' . $suffix) {
            case 'GET ':
                return $list;
            case 'PATCH ':
                if (array_key_exists('name', $json)) {
                    $list['name'] = self::saneName($json['name'], '', $json);
                }
                if (array_key_exists('description', $json)) {
                    $list['description'] = is_string($json['description']) ? $json['description'] : null;
                }
                if (self::hashListAction($json['action'] ?? null)) {
                    $list['action'] = $json['action'];
                }
                $list['updatedAt'] = ($this->now)();
                return $this->hashLists[$id] = $list;
            case 'DELETE ':
                unset($this->hashLists[$id]);
                $this->hashListEntries = array_filter($this->hashListEntries, fn (array $entry) => $entry['hashListId'] !== $id);
                return null;
            case 'GET entries':
                return $this->page(array_filter($this->hashListEntries, fn (array $entry) => $entry['hashListId'] === $id),
                    $query, Values::json(['hash-list-entries', $id]));
            case 'POST entries':
                return $this->addHashListEntry($list, $json);
        }
        throw new \LogicException("MockServerClient does not emulate $method $suffix for a hash list; enqueue a response for it");
    }

    /** A hash, or an image asset's perceptual hash; a hash the list already holds returns its entry with 200. */
    private function addHashListEntry(array $list, array $json): array
    {
        $hash = is_string($json['hash'] ?? null) ? strtolower(trim($json['hash'])) : null;
        $quality = is_int($json['quality'] ?? null) ? $json['quality'] : null;
        $assetId = is_string($json['assetId'] ?? null) ? $json['assetId'] : null;
        if (($hash === null) === ($assetId === null)) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_VALUE, '', $json);
        }
        if ($hash !== null && !preg_match('/^[0-9a-f]{64}$/D', $hash)) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_FORMAT, 'hash', $json['hash']);
        }
        if ($assetId !== null) {
            $content = $this->liveAsset($assetId)['content'];
            if (!is_string($content['perceptualHash'] ?? null) || $content['perceptualHash'] === '') {
                self::fail(ErrorCodes::HASH_LIST_ASSET_NOT_HASHED, null, 'This asset has no perceptual hash.');
            }
            $hash = $content['perceptualHash'];
            $quality = $content['perceptualHashQuality'] ?? null;
        }
        foreach ($this->hashListEntries as $entry) {
            if ($entry['hashListId'] === $list['id'] && $entry['hash'] === $hash) {
                return $entry;
            }
        }
        $entry = ['id' => ($this->createId)('hle'), 'projectId' => $this->projectId, 'hashListId' => $list['id'], 'hash' => $hash,
            'quality' => $quality, 'label' => is_string($json['label'] ?? null) ? $json['label'] : null,
            'assetId' => $assetId, 'createdAt' => ($this->now)()];
        $this->status = 201;
        return $this->hashListEntries[$entry['id']] = $entry;
    }

    /**
     * Without `cursor` the page is empty and its `nextCursor` is now, like the API, unless `since`
     * (Unix milliseconds) starts it at the first event from then; `pageSize` is 1 to 100, 50 by default. `types` (comma-separated event types) and `assetId` narrow the feed.
     * Cursors are `mock_<n>~<filters>`: the feed position when taken and the filters they were
     * issued with, so a cursor used with other filters is `cursor/invalid`, like the API's. The
     * mock's key holds every permission, so no event type is excluded.
     */
    private function listEvents(array $query): array
    {
        $size = self::size($query, 'pageSize', self::DEFAULT_PAGE_SIZE, self::MAX_PAGE_SIZE);
        $typesValue = $query['types'] ?? null;
        // Like the API, a comma-separated list, each item an event type.
        $types = $typesValue === null ? [] : (is_string($typesValue) ? explode(',', $typesValue) : $typesValue);
        if (!is_array($types) || !array_is_list($types)) {
            self::invalid('validation/invalid-type', 'types', $types);
        }
        foreach ($types as $index => $type) {
            if (!is_string($type) || !preg_match(self::EVENT_TYPE_PATTERN, $type)) {
                self::invalid(ErrorCodes::VALIDATION_INVALID_VALUE, "types.$index", $type);
            }
        }
        $assetId = $query['assetId'] ?? null;
        if ($assetId !== null && !is_string($assetId)) {
            self::invalid('validation/invalid-type', 'assetId', $assetId);
        }
        if ($assetId !== null && !preg_match(self::ASSET_ID_PATTERN, $assetId)) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_FORMAT, 'assetId', $assetId);
        }
        // Like the API, a cursor belongs to the filters it was issued with.
        $unique = array_values(array_unique($types));
        sort($unique);
        $filter = rtrim(strtr(base64_encode(Values::json([$unique, $assetId])), '+/', '-_'), '=');
        $matches = fn (array $event): bool => ($types === [] || in_array($event['type'] ?? null, $types, true))
            && ($assetId === null || ($event['resource']['id'] ?? null) === $assetId);
        $continuing = isset($query['cursor']) && $query['cursor'] !== '';
        // Like the API, `since` starts the feed at that time (0 reads every event kept), not with a cursor.
        if (isset($query['since'])) {
            $since = self::queryInteger($query['since']);
            if (!is_string($query['since']) || !preg_match('/^-?\d{1,15}$/D', $query['since'])) {
                self::invalid('validation/invalid-type', 'since', $since);
            }
            if ($since < 0) {
                self::invalid('validation/too-small', 'since', $since);
            }
            if ($continuing) {
                self::invalid(ErrorCodes::VALIDATION_INVALID_VALUE, 'since', $since);
            }
            $next = 0;
            while ($next < count($this->events) && $this->events[$next]['createdAt'] < (int) $query['since']) {
                $next++;
            }
        } elseif (!$continuing) {
            $next = 0;
        } else {
            if (!preg_match('/^mock_(\d+)~(.*)$/D', (string) $query['cursor'], $match) || $match[2] !== $filter || (int) $match[1] > count($this->events)) {
                self::fail(ErrorCodes::CURSOR_INVALID, null, 'The cursor is invalid or belongs to a different query.');
            }
            $next = (int) $match[1];
        }
        $items = [];
        while ($next < count($this->events) && count($items) < $size) {
            $event = $this->events[$next++];
            if ($matches($event)) {
                $items[] = $event;
            }
        }
        $hasMore = array_filter(array_slice($this->events, $next), $matches) !== [];
        return ['items' => $items, 'nextCursor' => "mock_$next~$filter", 'hasMore' => $hasMore, 'excludedTypes' => []];
    }

    // Policies: the project starts on the organisation's own General preset policy, following
    // automatic updates (mode `live`). The mock's presets have one release, version 1, with
    // `presetSettings()`, and uploads are never decided by a policy.

    /** The built-in presets the mock knows, by display name. */
    private const PRESET_NAMES = ['general-community' => 'General', 'children-platform' => 'Kids',
        'education-support' => 'Learning and support', 'wholesome-community' => 'Teen-safe',
        'dating-app' => 'Dating'];

    /**
     * @var array<string, array> Policies by ID, without `preset.latestVersion`, `preset.mode` and
     *   `projectIds`, each with its reset `baseline`, its `preset.own` and whether it follows its
     *   preset (`followsPreset`, mode `live`).
     */
    private array $policies = [];
    private ?string $projectPolicyId = null;

    /** The project's policy, after creating the organisation's own General policy on first use. */
    private function ensurePolicies(): string
    {
        return $this->projectPolicyId ??= $this->newPolicy('General', '', self::presetSettings(), true, 'general-community', true)['id'];
    }

    /**
     * The settings of the mock's presets: every category with its default action (`allow` for
     * personal information and profanity, `block` otherwise) and no rules.
     */
    private static function presetSettings(): array
    {
        $categories = [];
        foreach (Classification::CATEGORIES as $category) {
            $categories[$category] = ['action' => in_array($category, ['personal-information', 'profanity'], true) ? 'allow' : 'block',
                'allowances' => [], 'restrictions' => []];
        }
        return ['categorySettings' => $categories];
    }

    /**
     * Refuses settings the API refuses: every category, each with an `action` and its `allowances`
     * and `restrictions` lists, and no other category. Like the API, settings without `ai-safety`
     * allow it.
     */
    private static function checkPolicySettings(mixed &$settings): void
    {
        $categories = is_array($settings) ? ($settings['categorySettings'] ?? null) : null;
        if (!is_array($settings) || ($settings !== [] && array_is_list($settings))) {
            self::invalid('validation/invalid-type', 'settings', $settings);
        }
        if (!is_array($categories) || ($categories !== [] && array_is_list($categories))) {
            self::invalidMember('validation/invalid-type', 'settings', $settings, 'categorySettings');
        }
        if (!array_key_exists('ai-safety', $categories)) {
            $categories['ai-safety'] = ['action' => 'allow', 'allowances' => [], 'restrictions' => []];
            $settings['categorySettings'] = $categories;
        }
        foreach (Classification::CATEGORIES as $category) {
            $value = $categories[$category] ?? null;
            if (!is_array($value) || ($value !== [] && array_is_list($value))) {
                self::invalidMember('validation/invalid-type', 'settings.categorySettings', $categories, $category);
            }
            foreach (['allowances', 'restrictions'] as $key) {
                if (!is_array($value[$key] ?? null) || !array_is_list($value[$key])) {
                    self::invalidMember('validation/invalid-type', "settings.categorySettings.$category", $value, $key);
                }
            }
            if (!is_string($value['action'] ?? null)) {
                self::invalidMember(ErrorCodes::VALIDATION_INVALID_VALUE, "settings.categorySettings.$category", $value, 'action');
            }
        }
        foreach (array_keys($categories) as $key) {
            if (!in_array($key, Classification::CATEGORIES, true)) {
                self::unknownField('settings.categorySettings', (string) $key);
            }
        }
    }

    private function newPolicy(string $name, string $description, array $settings, bool $followsPreset, ?string $preset, bool $presetOwn): array
    {
        $now = ($this->now)();
        $policy = ['id' => ($this->createId)('pol'), 'name' => $name, 'description' => $description, 'settings' => $settings,
            'revision' => 1, 'followsPreset' => $followsPreset,
            'preset' => $preset === null ? null : ['id' => $preset, 'version' => 1, 'own' => $presetOwn],
            'createdAt' => $now, 'updatedAt' => $now, 'baseline' => $settings];
        return $this->policies[$policy['id']] = $policy;
    }

    /** A stored policy as the API shows it. */
    private function toPolicy(array $policy): array
    {
        $shown = array_diff_key($policy, ['baseline' => true, 'followsPreset' => true, 'createdAt' => true, 'updatedAt' => true]);
        if ($shown['preset'] !== null) {
            $preset = $shown['preset'];
            $shown['preset'] = ['id' => $preset['id'], 'version' => $preset['version'], 'latestVersion' => 1,
                'mode' => $preset['own'] ? ($policy['followsPreset'] ? 'live' : 'pinned') : 'copy'];
        }
        return $shown + ['projectIds' => $policy['id'] === $this->projectPolicyId ? [$this->projectId] : [],
            'createdAt' => $policy['createdAt'], 'updatedAt' => $policy['updatedAt']];
    }

    private function policy(mixed $id): array
    {
        $this->ensurePolicies();
        return (is_string($id) ? $this->policies[$id] ?? null : null) ?? self::fail(ErrorCodes::POLICY_NOT_FOUND, null, 'Policy not found.');
    }

    /** A page of the organisation's policies, oldest first unless `sort` says otherwise. */
    private function listPolicies(array $query): array
    {
        $this->ensurePolicies();
        return $this->page(array_map(fn (array $policy) => $this->toPolicy($policy), $this->policies), $query,
            Values::json(['policies', $this->projectId]), [['field' => 'createdAt', 'direction' => 'asc']]);
    }

    private function createPolicy(array $json): array
    {
        $this->ensurePolicies();
        $name = $json['name'] ?? null;
        $preset = is_string($json['presetId'] ?? null) ? $json['presetId'] : null;
        $settings = $json['settings'] ?? null;
        // Like the API's schema: a known preset, then either settings or a preset, and settings with a name.
        if (array_key_exists('presetId', $json) && ($preset === null || !isset(self::PRESET_NAMES[$preset]))) {
            self::invalidMember(ErrorCodes::VALIDATION_INVALID_VALUE, '', $json, 'presetId');
        }
        if (($settings === null) === ($preset === null)) {
            self::invalidMember(ErrorCodes::VALIDATION_INVALID_VALUE, '', $json, 'settings');
        }
        if ($name !== null && !is_string($name)) {
            self::invalid('validation/invalid-type', 'name', $name);
        }
        if ($preset === null && (!is_string($name) || trim($name) === '')) {
            self::invalidMember(ErrorCodes::VALIDATION_INVALID_VALUE, '', $json, 'name');
        }
        if ($preset === null) {
            self::checkPolicySettings($settings);
        }
        $policy = $this->newPolicy(is_string($name) && trim($name) !== '' ? trim($name) : self::PRESET_NAMES[$preset],
            is_string($json['description'] ?? null) ? $json['description'] : '', $preset !== null ? self::presetSettings() : $settings,
            false, $preset, false);
        // Like the API, a new policy is 201 Created.
        $this->status = 201;
        return $this->toPolicy($policy);
    }

    /** Saves `$values` under the next revision, once `$revision` is the current one. */
    private function savePolicy(array $policy, mixed $revision, array $values): array
    {
        if ($revision !== $policy['revision']) {
            self::fail(ErrorCodes::POLICY_REVISION_CONFLICT, null, 'The policy changed.');
        }
        $saved = array_replace($policy, $values, ['revision' => $policy['revision'] + 1, 'updatedAt' => ($this->now)()]);
        return $this->toPolicy($this->policies[$policy['id']] = $saved);
    }

    /** GET, PATCH and DELETE /policies/:policyId, its reset, upgrade and automatic updates, like the API. */
    private function policyRoute(string $method, string $id, string $action, array $json): ?array
    {
        $policy = $this->policy($id);
        $preset = $policy['preset'];
        switch ($method . ' ' . $action) {
            case 'GET ':
                return $this->toPolicy($policy);
            case 'PATCH ':
                // Like the API, `settings` is a JSON Merge Patch, and the patched settings are checked whole.
                $settings = null;
                if (array_key_exists('settings', $json)) {
                    if (!is_array($json['settings']) || ($json['settings'] !== [] && array_is_list($json['settings']))) {
                        self::invalid('validation/invalid-type', 'settings', $json['settings']);
                    }
                    $settings = self::mergePatch($policy['settings'], $json['settings']);
                    self::checkPolicySettings($settings);
                }
                return $this->savePolicy($policy, $json['revision'] ?? null, array_filter([
                    'name' => is_string($json['name'] ?? null) ? trim($json['name']) : null,
                    'description' => is_string($json['description'] ?? null) ? $json['description'] : null,
                    'settings' => $settings,
                ], fn ($value) => $value !== null) + [
                    // Saving a `live` policy pins it.
                    'followsPreset' => false,
                ]);
            case 'DELETE ':
                if ($id === $this->projectPolicyId) {
                    self::fail(ErrorCodes::POLICY_IN_USE, null, 'Projects still use this policy.');
                }
                unset($this->policies[$id]);
                return null;
            case 'POST reset':
            case 'POST upgrade':
                if ($preset === null || $policy['followsPreset']) {
                    self::fail(ErrorCodes::POLICY_NO_PRESET, null, 'This policy has no preset baseline.');
                }
                if (($json['presetVersion'] ?? null) !== $preset['version']) {
                    self::fail(ErrorCodes::POLICY_PRESET_VERSION_CONFLICT, null, 'The preset changed.');
                }
                // The mock's presets have one release, so an upgrade never has a newer one to apply.
                if ($action === 'upgrade') {
                    self::fail(ErrorCodes::POLICY_PRESET_UPDATE_UNAVAILABLE, null, 'Only an unchanged policy on an older preset release can be upgraded.');
                }
                return $this->savePolicy($policy, $json['revision'] ?? null, ['settings' => $policy['baseline']]);
            case 'PUT automatic-updates':
                $enabled = ($json['enabled'] ?? null) === true;
                if (!($preset['own'] ?? false) || $policy['followsPreset'] === $enabled) {
                    self::fail(ErrorCodes::POLICY_AUTOMATIC_UPDATES_UNAVAILABLE, null, "Automatic updates can't be switched this way for this policy.");
                }
                if (($json['revision'] ?? null) !== $policy['revision']) {
                    self::fail(ErrorCodes::POLICY_REVISION_CONFLICT, null, 'The policy changed.');
                }
                if (($json['presetVersion'] ?? null) !== 1) {
                    self::fail(ErrorCodes::POLICY_PRESET_VERSION_CONFLICT, null, 'The preset changed.');
                }
                return $this->savePolicy($policy, $json['revision'], ['followsPreset' => $enabled] + ($enabled
                    ? ['name' => self::PRESET_NAMES[$preset['id']], 'description' => '', 'settings' => $policy['baseline']] : []));
        }
        throw new \LogicException("MockServerClient does not emulate $method /policies/$id/$action; enqueue a response for it");
    }

    private function assignPolicy(array $json): array
    {
        $policy = $this->policy($json['policyId'] ?? null);
        $this->projectPolicyId = $policy['id'];
        return $this->toPolicy($policy);
    }

    /**
     * Saves each definition in order, like the API: a new identifier creates a lens, an unchanged
     * definition returns the stored lens, and a changed one updates it in place.
     */
    private function saveLenses(array $definitions): array
    {
        foreach ($definitions as $index => $definition) {
            self::checkLensTransform($definition, "lenses.$index");
        }
        $saved = [];
        foreach ($definitions as $definition) {
            // Like the API, a definition without `active` is an active lens.
            $definition += ['active' => true];
            $old = $this->lenses[$definition['identifier']] ?? null;
            $saved[] = $old === null ? $this->saveNewLens($definition) : $this->changeLens($old, $definition);
        }
        return ['lenses' => $saved];
    }

    private function saveNewLens(array $definition): array
    {
        $now = ($this->now)();
        return $this->lenses[$definition['identifier']] = ['id' => ($this->createId)('lens'), 'projectId' => $this->projectId]
            + $definition + ['active' => true, 'renderOnUpload' => false, 'createdAt' => $now, 'updatedAt' => $now];
    }

    /** `$old` with `$definition`'s fields, saved unless nothing changed. */
    private function changeLens(array $old, array $definition): array
    {
        $same = true;
        foreach (['name', 'description', 'type', 'active', 'renderOnUpload'] as $field) {
            if (array_key_exists($field, $definition) && ($old[$field] ?? null) !== $definition[$field]) {
                $same = false;
            }
        }
        if (array_key_exists('transform', $definition)
            && Values::json(Values::canonical($old['transform'] ?? null)) !== Values::json(Values::canonical($definition['transform']))) {
            $same = false;
        }
        if ($same) {
            return $old;
        }
        return $this->lenses[$old['identifier']] = array_replace($old, $definition, ['updatedAt' => ($this->now)()]);
    }

    /**
     * Refuses a lens definition (at `$parent`, empty for the whole body) whose transform the CDN
     * couldn't apply, like the API, which checks it as the CDN does so that what saves renders: an
     * option it doesn't know or whose value it refuses, such as a colour that isn't hex or
     * `transparent`, or overlay text the fonts can't draw.
     */
    private static function checkLensTransform(array $definition, string $parent): void
    {
        $transform = $definition['transform'] ?? null;
        if (!is_array($transform)) {
            return;
        }
        ['unknownKeys' => $unknown, 'invalidKeys' => $invalid] = Transforms::check($transform);
        $key = [...$unknown, ...$invalid][0] ?? null;
        if ($key === null) {
            return;
        }
        $path = ($parent === '' ? '' : "$parent.") . "transform.$key";
        $value = $transform;
        foreach (explode('.', $key) as $part) {
            if (!is_array($value) || !array_key_exists($part, $value)) {
                self::invalid('validation/invalid-value', $path);
            }
            $value = $value[$part];
        }
        self::invalid('validation/invalid-value', $path, $value);
    }

    /** POST /projects/:projectId/lenses: a lens whose identifier is new to the project. */
    private function createLens(array $json): array
    {
        if (!is_string($json['identifier'] ?? null)) {
            self::invalidMember('validation/invalid-type', '', $json, 'identifier');
        }
        if ($json['identifier'] === '') {
            self::invalid('validation/too-small', 'identifier', '');
        }
        self::checkLensTransform($json, '');
        if (isset($this->lenses[$json['identifier']])) {
            self::fail(ErrorCodes::LENS_IDENTIFIER_TAKEN, null, 'The project already has a lens with this identifier.', ['identifier' => $json['identifier']]);
        }
        $this->status = 201;
        return $this->saveNewLens($json);
    }

    /** GET, PATCH and DELETE /lenses/:lensId, like the API; an update can't change the identifier. */
    private function lensRoute(string $method, string $id, array $json): ?array
    {
        $lens = null;
        foreach ($this->lenses as $candidate) {
            if ($candidate['id'] === $id) {
                $lens = $candidate;
            }
        }
        $lens ??= self::fail(ErrorCodes::LENS_NOT_FOUND, null, 'Lens not found.');
        switch ($method) {
            case 'GET':
                return $lens;
            case 'PATCH':
                self::checkLensTransform($json, '');
                return $this->changeLens($lens, array_diff_key($json, ['identifier' => true, 'id' => true, 'projectId' => true]));
            case 'DELETE':
                unset($this->lenses[$lens['identifier']]);
                return null;
        }
        throw new \LogicException("MockServerClient does not emulate $method /lenses/$id; enqueue a response for it");
    }

    // Configuration: uploaders, project settings and metadata fields, like the API's.

    /** The API's defaults for the project settings. */
    private const DEFAULT_PROJECT_SETTINGS = ['retainContent' => true, 'blockUnmoderatedAssets' => true, 'storeSensitiveMetadata' => false,
        'streamingEnabled' => false, 'streamingMaxResolution' => '2160p', 'autoTaggingEnabled' => false, 'aiMediaSearchEnabled' => false,
        'origins' => [], 'defaultFolderId' => null, 'remoteUrlRule' => null, 'trashRetentionDays' => 30,
        'humanCheck' => 'invisible', 'nativeApps' => false, 'allowUploadsFromAnyOrigin' => false,
        'discussions' => self::DEFAULT_DISCUSSION_SETTINGS, 'theme' => self::DEFAULT_SITE_THEME];
    private const DEFAULT_HUMAN_REVIEW = ['allowedSamplePercent' => 0, 'restrictedSamplePercent' => 0, 'uncertaintyMarginPercent' => 0,
        'reviewMissingEvidence' => false];
    private const DEFAULT_AUTHOR_RULES = ['enabled' => false, 'strikes' => 3, 'windowDays' => 30, 'status' => 'watched', 'durationDays' => 7];
    private const DEFAULT_AUTHOR_SIGNALS = [
        'velocity' => ['enabled' => false, 'uploads' => 30, 'windowMinutes' => 10, 'effect' => 'watch', 'durationDays' => 1],
        'repetition' => ['enabled' => true, 'copies' => 5, 'windowHours' => 24, 'acrossAuthors' => false, 'effect' => 'watch', 'durationDays' => 7],
    ];
    private const UPLOADER_MUTABLE_KEYS = ['name', 'access', 'enabled', 'allowedContentTypes', 'maxSizeInBytes', 'byType',
        'folderId', 'policyId', 'visibility', 'processingOptions', 'revealDecision', 'allowOverwrite', 'dailyUploadLimit'];

    /**
     * Settings by file type as the API stores them: types in lower case, those with no settings
     * dropped, and none at all is null.
     */
    private static function uploaderByType(mixed $byType, string $path): ?array
    {
        if ($byType === null) {
            return null;
        }
        $stored = [];
        foreach (self::checkObject($byType, $path) as $type => $settings) {
            if (!FileTypes::isValid(FileTypes::normalize((string) $type))) {
                self::invalid('validation/invalid-value', "$path.$type", $settings);
            }
            self::rejectUnknownKeys(self::checkObject($settings, "$path.$type"), "$path.$type", ['maxSizeInBytes']);
            if ($settings) {
                $stored[FileTypes::normalize($type)] = $settings;
            }
        }
        return $stored ?: null;
    }

    private static function sameJson(mixed $a, mixed $b): bool
    {
        return Values::json(Values::canonical($a)) === Values::json(Values::canonical($b));
    }

    private function findUploaderById(string $id): array
    {
        foreach ($this->uploaders as $uploader) {
            if ($uploader['id'] === $id) {
                return $uploader;
            }
        }
        self::fail(ErrorCodes::UPLOADER_NOT_FOUND, null, 'Uploader not found.');
    }

    /** Checks and normalizes one uploader definition; `$allowRevision` controls whether `revision` is accepted. */
    private function parseUploaderDefinition(array $definition, string $path, bool $allowRevision): array
    {
        if (!self::isObject($definition)) {
            self::invalid('validation/invalid-type', $path, $definition);
        }
        $allowed = [...($allowRevision ? ['revision'] : []), 'key', ...self::UPLOADER_MUTABLE_KEYS];
        self::rejectUnknownKeys($definition, $path, $allowed);
        $fieldPath = static fn (string $name): string => $path === '' ? $name : "$path.$name";
        self::checkProcessingOptions($definition['processingOptions'] ?? null, $fieldPath('processingOptions'));
        if (!is_string($definition['key'] ?? null)) {
            self::invalidMember('validation/invalid-type', $path, $definition, 'key');
        }
        if ($definition['key'] === '') {
            self::invalid('validation/too-small', $fieldPath('key'), '');
        }
        self::saneName($definition['name'] ?? null, $path, $definition);
        $allowed = $definition['allowedContentTypes'] ?? null;
        $values = [
            'key' => $definition['key'],
            'name' => $definition['name'],
            'access' => $definition['access'] ?? 'token',
            'enabled' => $definition['enabled'] ?? true,
            'allowedContentTypes' => is_array($allowed) && $allowed !== [] ? array_values(array_unique(array_map(FileTypes::normalize(...), $allowed))) : null,
            'maxSizeInBytes' => $definition['maxSizeInBytes'] ?? null,
            'byType' => self::uploaderByType($definition['byType'] ?? null, $fieldPath('byType')),
            'folderId' => $definition['folderId'] ?? null,
            'policyId' => $definition['policyId'] ?? null,
            'visibility' => $definition['visibility'] ?? 'private',
            'processingOptions' => $definition['processingOptions'] ?? null,
            'revealDecision' => $definition['revealDecision'] ?? false,
            'allowOverwrite' => $definition['allowOverwrite'] ?? false,
            'dailyUploadLimit' => $definition['dailyUploadLimit'] ?? null,
        ];
        if ($values['access'] === 'anyone' && !$values['dailyUploadLimit']) {
            self::fail(ErrorCodes::UPLOADER_DAILY_LIMIT_REQUIRED, null, 'An uploader anyone can upload through needs a daily upload limit.');
        }
        return $values;
    }

    private function createUploader(array $json): array
    {
        $values = $this->parseUploaderDefinition($json, '', false);
        if (isset($this->uploaders[$values['key']])) {
            self::fail(ErrorCodes::UPLOADER_KEY_TAKEN, null, 'An uploader with this key already exists.', ['key' => $values['key']]);
        }
        $now = ($this->now)();
        $uploader = $this->uploaders[$values['key']] = [
            'id' => ($this->createId)('upl'), 'projectId' => $this->projectId, 'createdByUserId' => null,
        ] + $values + ['revision' => 1, 'createdAt' => $now, 'updatedAt' => $now];
        $this->status = 201;
        return $uploader;
    }

    private function updateUploader(string $id, array $json): array
    {
        $existing = $this->findUploaderById($id);
        self::rejectUnknownKeys($json, '', ['revision', ...self::UPLOADER_MUTABLE_KEYS]);
        if (array_key_exists('revision', $json) && $json['revision'] !== $existing['revision']) {
            self::fail(ErrorCodes::UPLOADER_REVISION_CONFLICT, null, 'The uploader changed since you read it.',
                ['key' => $existing['key'], 'revision' => $existing['revision']]);
        }
        $merged = ['key' => $existing['key']];
        foreach (self::UPLOADER_MUTABLE_KEYS as $key) {
            $merged[$key] = array_key_exists($key, $json) ? $json[$key] : $existing[$key];
        }
        $values = $this->parseUploaderDefinition($merged, '', false);
        if (self::sameJson($values, array_intersect_key($existing, $values))) {
            return $existing;
        }
        return $this->uploaders[$existing['key']] = array_replace($existing, $values, [
            'revision' => $existing['revision'] + 1,
            'updatedAt' => ($this->now)(),
        ]);
    }

    /**
     * Creates or replaces each uploader by key, like the API: every uploader's revision (0 for one
     * that must not exist), project and settings are checked before any is saved, fields left out
     * return to their defaults, and an unchanged uploader keeps its revision.
     */
    private function ensureUploaders(array $json): array
    {
        $definitions = $json['uploaders'] ?? null;
        if (!is_array($definitions) || !array_is_list($definitions)) {
            self::invalidMember('validation/invalid-type', '', $json, 'uploaders');
        }
        if ($definitions === []) {
            self::invalid('validation/too-small', 'uploaders', []);
        }
        $plans = [];
        foreach ($definitions as $index => $definition) {
            $values = $this->parseUploaderDefinition(is_array($definition) ? $definition : [], "uploaders.$index", true);
            $existing = $this->uploaders[$values['key']] ?? null;
            if (array_key_exists('revision', $definition) && $definition['revision'] !== ($existing['revision'] ?? 0)) {
                self::fail(ErrorCodes::UPLOADER_REVISION_CONFLICT, null, 'The uploader changed since you read it.',
                    ['key' => $values['key'], 'revision' => $existing['revision'] ?? 0]);
            }
            $plans[] = [$existing, $values];
        }
        $saved = [];
        foreach ($plans as [$existing, $values]) {
            if ($existing !== null && self::sameJson($values, array_intersect_key($existing, $values))) {
                $saved[] = $existing;
                continue;
            }
            $now = ($this->now)();
            $saved[] = $this->uploaders[$values['key']] = ['id' => $existing['id'] ?? ($this->createId)('upl'), 'projectId' => $this->projectId,
                'createdByUserId' => null] + $values + ['revision' => ($existing['revision'] ?? 0) + 1, 'createdAt' => $existing['createdAt'] ?? $now,
                'updatedAt' => $now];
        }
        return ['uploaders' => $saved];
    }

    private function deleteUploader(string $id): null
    {
        foreach ($this->uploaders as $key => $uploader) {
            if ($uploader['id'] === $id) {
                unset($this->uploaders[$key]);
                return null;
            }
        }
        self::fail(ErrorCodes::UPLOADER_NOT_FOUND, null, 'Uploader not found.');
    }

    /** The project settings with the API's defaults filled in. */
    private function toProjectSettings(): array
    {
        $values = $this->projectSettingsValues;
        $humanReview = is_array($values['humanReview'] ?? null) ? $values['humanReview'] : [];
        return [
            'projectId' => $this->projectId,
            'revision' => $this->settingsRevision,
            'avatarUploaderId' => null,
            'attachmentUploaderId' => null,
            'settings' => array_replace(self::DEFAULT_PROJECT_SETTINGS, $values, [
                'humanReview' => array_replace(self::DEFAULT_HUMAN_REVIEW, $humanReview),
                // Like the API, which merges a patch with the settings' defaults: what is stored
                // changes the defaults member by member.
                'authorRules' => self::mergePatch(self::DEFAULT_AUTHOR_RULES, is_array($values['authorRules'] ?? null) ? $values['authorRules'] : []),
                'authorSignals' => self::mergePatch(self::DEFAULT_AUTHOR_SIGNALS, is_array($values['authorSignals'] ?? null) ? $values['authorSignals'] : []),
                'discussions' => self::resolveDiscussionSettings(is_array($values['discussions'] ?? null) ? $values['discussions'] : null),
                'theme' => self::resolveSiteTheme(is_array($values['theme'] ?? null) ? $values['theme'] : null),
            ]),
        ];
    }

    /** Usage totals and daily counts for the current billing period (`month`) or past year (`year`). */
    private function toProjectUsage(array $query): array
    {
        self::rejectUnknownKeys($query, '', ['period']);
        $periodKind = array_key_exists('period', $query)
            ? self::checkEnum($query['period'], 'period', ['month', 'year'])
            : 'month';
        $now = ($this->now)();
        $utc = new \DateTimeZone('UTC');
        $current = (new \DateTimeImmutable('@' . (int) floor($now / 1000)))->setTimezone($utc);
        $year = (int) $current->format('Y');
        $month = (int) $current->format('m');
        $day = (int) $current->format('d');
        if ($periodKind === 'year') {
            $startDt = (new \DateTimeImmutable('1970-01-01 00:00:00', $utc))->setDate($year - 1, $month, $day);
            $end = $now;
        } else {
            $startDt = (new \DateTimeImmutable('1970-01-01 00:00:00', $utc))->setDate($year, $month, 1);
            $nextMonth = $month === 12
                ? (new \DateTimeImmutable('1970-01-01 00:00:00', $utc))->setDate($year + 1, 1, 1)
                : (new \DateTimeImmutable('1970-01-01 00:00:00', $utc))->setDate($year, $month + 1, 1);
            $end = ($nextMonth->getTimestamp() * 1000) - 1;
        }
        $start = $startDt->getTimestamp() * 1000;
        $today = $current->format('Y-m-d');
        $imageCount = 0;
        $textCount = 0;
        foreach ($this->assets as $asset) {
            if (($asset['type'] ?? null) === 'image') {
                $imageCount++;
            } elseif (($asset['type'] ?? null) === 'text') {
                $textCount++;
            }
        }
        $meter = static fn (string $name, int $quantity): array => [
            'meter' => $name,
            'quantity' => $quantity,
            'daily' => $quantity > 0 ? [['date' => $today, 'quantity' => $quantity]] : [],
        ];
        return [
            'projectId' => $this->projectId,
            'period' => ['kind' => $periodKind, 'start' => $start, 'end' => $end],
            'updatedAt' => $now,
            'meters' => [
                $meter('asset_search', 0),
                $meter('asset_media_search_indexing', 0),
                $meter('asset_storage_mb_hours', 0),
                $meter('asset_read', 0),
                $meter('image_transformed', 0),
                $meter('website_ingestion', 0),
                $meter('text_classification_tokens', $textCount),
                $meter('image_classification', $imageCount),
                $meter('ocr_classification', 0),
                $meter('stream_encoding_minutes', 0),
            ],
        ];
    }

    /** Refuses a stale `revision` with `project-settings/revision-conflict`; none skips the check. */
    private function checkSettingsRevision(mixed $revision): void
    {
        if ($revision !== null && (!is_numeric($revision) || (float) $revision !== (float) $this->settingsRevision)) {
            self::fail(ErrorCodes::PROJECT_SETTINGS_REVISION_CONFLICT, null, 'The project settings changed since you read them.');
        }
    }

    private function checkProjectFolderId(mixed $folderId): void
    {
        if ($folderId === null) {
            return;
        }
        if (!is_string($folderId)) {
            self::invalid('validation/invalid-type', 'settings.defaultFolderId', $folderId);
        }
        $this->folder($folderId);
    }

    /** Restores explicit null defaults stripped by RFC 7396 JSON Merge Patch. */
    private static function normalizePatchedProjectSettings(array $settings): array
    {
        if (is_array($settings['discussions'] ?? null)) {
            $settings['discussions']['closeAfterDays'] ??= null;
        }
        if (is_array($settings['theme'] ?? null)) {
            $settings['theme']['radius'] ??= null;
            $settings['theme']['fontFamily'] ??= null;
            foreach (['light', 'dark'] as $scheme) {
                if (is_array($settings['theme'][$scheme] ?? null)) {
                    $settings['theme'][$scheme] = array_replace(self::DEFAULT_SITE_THEME[$scheme], $settings['theme'][$scheme]);
                }
            }
        }
        return $settings;
    }

    /** Replaces the settings: those left out return to their defaults. Only a real change bumps the revision. */
    private function replaceProjectSettings(array $json): array
    {
        $this->checkSettingsRevision($json['revision'] ?? null);
        $settings = $json['settings'] ?? null;
        if (!self::isObject($settings)) {
            self::invalidMember('validation/invalid-type', '', $json, 'settings');
        }
        if (array_key_exists('origins', $settings)) {
            $settings['origins'] = self::checkSiteOrigins($settings['origins'], 'settings.origins');
        }
        if (array_key_exists('defaultFolderId', $settings)) {
            $this->checkProjectFolderId($settings['defaultFolderId']);
        }
        if (array_key_exists('humanCheck', $settings)) {
            self::checkEnum($settings['humanCheck'], 'settings.humanCheck', self::HUMAN_CHECK_MODES);
        }
        if (array_key_exists('streamingMaxResolution', $settings)) {
            self::checkEnum($settings['streamingMaxResolution'], 'settings.streamingMaxResolution', self::STREAM_MAX_RESOLUTIONS);
        }
        if (array_key_exists('nativeApps', $settings) && !is_bool($settings['nativeApps'])) {
            self::invalid('validation/invalid-type', 'settings.nativeApps', $settings['nativeApps']);
        }
        if (array_key_exists('allowUploadsFromAnyOrigin', $settings) && !is_bool($settings['allowUploadsFromAnyOrigin'])) {
            self::invalid('validation/invalid-type', 'settings.allowUploadsFromAnyOrigin', $settings['allowUploadsFromAnyOrigin']);
        }
        if (array_key_exists('discussions', $settings)) {
            $settings['discussions'] = self::resolveDiscussionSettings(self::checkDiscussionSettings($settings['discussions'], 'settings.discussions', false));
        }
        if (array_key_exists('theme', $settings)) {
            $settings['theme'] = self::resolveSiteTheme(self::checkSiteTheme($settings['theme'], 'settings.theme', false));
        }
        $before = $this->toProjectSettings()['settings'];
        $previous = $this->projectSettingsValues;
        $this->projectSettingsValues = $settings;
        if (self::sameJson($this->toProjectSettings()['settings'], $before)) {
            $this->projectSettingsValues = $previous;
        } else {
            $this->settingsRevision++;
        }
        return $this->toProjectSettings();
    }

    /** Changes the settings `settings` sends, as a JSON Merge Patch, keeping the rest: `null` returns a setting to its default. */
    private function updateProjectSettings(array $json): array
    {
        $this->checkSettingsRevision($json['revision'] ?? null);
        $settings = $json['settings'] ?? null;
        if (!self::isObject($settings)) {
            self::invalidMember('validation/invalid-type', '', $json, 'settings');
        }
        if (array_key_exists('origins', $settings) && $settings['origins'] !== null) {
            $settings['origins'] = self::checkSiteOrigins($settings['origins'], 'settings.origins');
        }
        if (array_key_exists('defaultFolderId', $settings)) {
            $this->checkProjectFolderId($settings['defaultFolderId']);
        }
        if (array_key_exists('humanCheck', $settings) && $settings['humanCheck'] !== null) {
            self::checkEnum($settings['humanCheck'], 'settings.humanCheck', self::HUMAN_CHECK_MODES);
        }
        if (array_key_exists('streamingMaxResolution', $settings) && $settings['streamingMaxResolution'] !== null) {
            self::checkEnum($settings['streamingMaxResolution'], 'settings.streamingMaxResolution', self::STREAM_MAX_RESOLUTIONS);
        }
        if (array_key_exists('nativeApps', $settings) && $settings['nativeApps'] !== null && !is_bool($settings['nativeApps'])) {
            self::invalid('validation/invalid-type', 'settings.nativeApps', $settings['nativeApps']);
        }
        if (array_key_exists('allowUploadsFromAnyOrigin', $settings) && $settings['allowUploadsFromAnyOrigin'] !== null && !is_bool($settings['allowUploadsFromAnyOrigin'])) {
            self::invalid('validation/invalid-type', 'settings.allowUploadsFromAnyOrigin', $settings['allowUploadsFromAnyOrigin']);
        }
        if (array_key_exists('discussions', $settings) && $settings['discussions'] !== null) {
            $settings['discussions'] = self::checkDiscussionSettings($settings['discussions'], 'settings.discussions', true);
        }
        if (array_key_exists('theme', $settings) && $settings['theme'] !== null) {
            $settings['theme'] = self::checkSiteTheme($settings['theme'], 'settings.theme', true);
        }
        $merged = self::normalizePatchedProjectSettings(self::mergePatch($this->toProjectSettings()['settings'], $settings));
        return $this->replaceProjectSettings(['settings' => $merged] + $json);
    }

    /**
     * `$target` with `$patch` applied as a JSON Merge Patch (RFC 7396), like the API's PATCH endpoints:
     * objects merge member by member, `null` removes a member, and anything else (lists included) replaces it.
     */
    private static function mergePatch(mixed $target, mixed $patch): mixed
    {
        if (!is_array($patch) || ($patch !== [] && array_is_list($patch))) {
            return $patch;
        }
        $result = is_array($target) && ($target === [] || !array_is_list($target)) ? $target : [];
        foreach ($patch as $key => $value) {
            if ($value === null) {
                unset($result[$key]);
            } else {
                $result[$key] = self::mergePatch($result[$key] ?? null, $value);
            }
        }
        return $result;
    }

    private function toMetadataFields(): array
    {
        return ['projectId' => $this->projectId, 'revision' => $this->settingsRevision, 'fields' => $this->metadataFieldList];
    }

    /** Validates and fills optional defaults (`icon` = `tag`, `color` = `#64748b`) on one metadata field. */
    private static function normalizeMetadataField(mixed $raw, string $path = ''): array
    {
        $field = self::checkObject($raw, $path);
        $fieldPath = static fn (string $name): string => $path === '' ? $name : "$path.$name";
        $id = $field['id'] ?? null;
        if (!is_string($id)) {
            self::invalidMember('validation/invalid-type', $path, $field, 'id');
        }
        if ($id === '') {
            self::invalid('validation/too-small', $fieldPath('id'), $id);
        }
        if (mb_strlen($id) > 128) {
            self::invalid('validation/too-big', $fieldPath('id'), $id);
        }
        if (!preg_match('/^[a-zA-Z][a-zA-Z0-9._-]*$/D', $id)) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_FORMAT, $fieldPath('id'), $id);
        }
        $title = self::checkString(self::member($field, 'title'), $fieldPath('title'), 1, 100);
        $description = ($field['description'] ?? null) === null
            ? null
            : self::checkString($field['description'], $fieldPath('description'), 0, 500);
        $type = self::checkEnum(self::member($field, 'type'), $fieldPath('type'), ['string', 'number', 'boolean', 'date', 'url', 'select']);
        $allowedValues = ($field['allowedValues'] ?? null) === null
            ? null
            : self::checkAllowedValues($field['allowedValues'], $fieldPath('allowedValues'));
        $icon = self::checkEnum($field['icon'] ?? 'tag', $fieldPath('icon'), ['tag', 'hash', 'user', 'folder', 'layers', 'photo', 'link']);
        $color = $field['color'] ?? '#64748b';
        if (!is_string($color)) {
            self::invalid('validation/invalid-type', $fieldPath('color'), $color);
        }
        if (!preg_match('/^#[0-9a-fA-F]{6}$/D', $color)) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_FORMAT, $fieldPath('color'), $color);
        }
        // Only a `select` field lists its allowed values, and it must.
        if (($type === 'select') !== ($allowedValues !== null)) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_VALUE, $fieldPath('allowedValues'), $allowedValues);
        }
        return ['id' => $id, 'title' => $title]
            + ($description !== null ? ['description' => $description] : [])
            + ['type' => $type]
            + ($allowedValues !== null ? ['allowedValues' => $allowedValues] : [])
            + ['icon' => $icon, 'color' => $color];
    }

    /**
     * The values a `select` metadata field takes: 1 to 100, each once.
     *
     * @return list<string>
     */
    private static function checkAllowedValues(mixed $value, string $path): array
    {
        if (!is_array($value) || !array_is_list($value)) {
            self::invalid('validation/invalid-type', $path, $value);
        }
        $values = [];
        foreach ($value as $index => $item) {
            $values[] = self::checkString($item, "$path.$index", 1, 100);
        }
        if ($values === []) {
            self::invalid('validation/too-small', $path, $values);
        }
        if (count($values) > 100) {
            self::invalid('validation/too-big', $path, $values);
        }
        if (count(array_unique($values, SORT_STRING)) !== count($values)) {
            self::invalid(ErrorCodes::VALIDATION_INVALID_VALUE, $path, $values);
        }
        return $values;
    }

    private function getMetadataField(string $fieldId): array
    {
        foreach ($this->metadataFieldList as $field) {
            if ($field['id'] === $fieldId) {
                return $field;
            }
        }
        self::fail(ErrorCodes::METADATA_FIELD_NOT_FOUND, null, 'Metadata field not found.', ['fieldId' => $fieldId]);
    }

    private function createMetadataField(array $json): array
    {
        self::rejectUnknownKeys($json, '', ['revision', 'id', 'title', 'description', 'type', 'allowedValues', 'icon', 'color']);
        $this->checkSettingsRevision($json['revision'] ?? null);
        $created = self::normalizeMetadataField($json);
        if (in_array($created['id'], array_column($this->metadataFieldList, 'id'), true)) {
            self::fail(ErrorCodes::METADATA_FIELD_ALREADY_EXISTS, null, 'A metadata field with this ID already exists.', ['fieldId' => $created['id']]);
        }
        $this->metadataFieldList[] = $created;
        $this->settingsRevision++;
        $this->status = 201;
        return $created;
    }

    private function updateMetadataField(string $fieldId, array $json): array
    {
        self::rejectUnknownKeys($json, '', ['revision', 'title', 'description', 'type', 'allowedValues', 'icon', 'color']);
        $index = null;
        foreach ($this->metadataFieldList as $idx => $entry) {
            if ($entry['id'] === $fieldId) {
                $index = $idx;
                break;
            }
        }
        if ($index === null) {
            self::fail(ErrorCodes::METADATA_FIELD_NOT_FOUND, null, 'Metadata field not found.', ['fieldId' => $fieldId]);
        }
        $this->checkSettingsRevision($json['revision'] ?? null);
        $existing = $this->metadataFieldList[$index];
        $input = $existing;
        // A field that stops being a `select` loses its list.
        if (($json['type'] ?? $existing['type']) !== 'select') {
            unset($input['allowedValues']);
        }
        foreach (['title', 'type', 'allowedValues', 'icon', 'color'] as $key) {
            if (array_key_exists($key, $json)) {
                $input[$key] = $json[$key];
            }
        }
        if (array_key_exists('description', $json)) {
            $input['description'] = $json['description'];
        }
        $merged = self::normalizeMetadataField($input);
        if (!self::sameJson($merged, $existing)) {
            $this->metadataFieldList[$index] = $merged;
            $this->settingsRevision++;
        }
        return $merged;
    }

    /** Creates or replaces fields by ID, keeping the others in order. */
    private function ensureMetadataFields(array $json): array
    {
        $this->checkSettingsRevision($json['revision'] ?? null);
        $fields = $json['fields'] ?? null;
        if (!is_array($fields) || !array_is_list($fields)) {
            self::invalidMember('validation/invalid-type', '', $json, 'fields');
        }
        if ($fields === []) {
            self::invalid('validation/too-small', 'fields', []);
        }
        $byId = [];
        foreach ($fields as $index => $raw) {
            $field = self::normalizeMetadataField($raw, "fields.$index");
            $byId[$field['id']] = $field;
        }
        $merged = [];
        foreach ($this->metadataFieldList as $field) {
            $merged[] = $byId[$field['id']] ?? $field;
            unset($byId[$field['id']]);
        }
        $merged = [...$merged, ...array_values($byId)];
        if (!self::sameJson($merged, $this->metadataFieldList)) {
            $this->metadataFieldList = $merged;
            $this->settingsRevision++;
        }
        return $this->toMetadataFields();
    }

    private function deleteMetadataField(string $fieldId, array $query): array
    {
        // Like the API, the query is checked against its schema first.
        $revision = self::queryCount($query, 'revision');
        if (!in_array($fieldId, array_column($this->metadataFieldList, 'id'), true)) {
            self::fail(ErrorCodes::METADATA_FIELD_NOT_FOUND, null, 'Metadata field not found.', ['fieldId' => $fieldId]);
        }
        $this->checkSettingsRevision($revision);
        $this->metadataFieldList = array_values(array_filter($this->metadataFieldList, fn (array $field) => $field['id'] !== $fieldId));
        $this->settingsRevision++;
        return $this->toMetadataFields();
    }

    /** Whether the client's key may download assets in the folder (`assets:download`). */
    private function canDownload(?string $folderId): bool
    {
        return $this->hasGrant($folderId, 'assets:download');
    }

    /**
     * Whether the client's key may share assets in the folder (`assets:share`), as the URLs it
     * signs need: always for a key without grants, such as the default mock key, as a server
     * integration's key can, else as its grants allow.
     */
    private function canShare(?string $folderId): bool
    {
        return ($this->grants ?? []) === [] || $this->hasGrant($folderId, 'assets:share');
    }

    private function hasGrant(?string $folderId, string $action): bool
    {
        foreach ($this->grants ?? [] as $grant) {
            if (!is_array($grant) || !in_array($action, (array) ($grant['actions'] ?? []), true)) {
                continue;
            }
            if (($grant['folderId'] ?? null) === null) {
                return true;
            }
            for ($current = $folderId, $seen = []; $current !== null && !isset($seen[$current]); $current = $this->folders[$current]['parentId'] ?? null) {
                if ($current === $grant['folderId']) {
                    return true;
                }
                if (!($grant['includeSubfolders'] ?? false)) {
                    break;
                }
                $seen[$current] = true;
            }
        }
        return false;
    }

    /**
     * Serves an asset's resources like the CDN, with its headers: `original` is the upload;
     * `rendered` the image, PDF, video or audio file `content.rendered` describes; `preview` the
     * still `content.preview` describes; `hls` the adaptive stream's files, which the mock never
     * prepares; `captions` (at `captions.vtt`) the captions, which it never makes; `embed` a small page standing in for the embed page of any asset; `placeholder` the preview's
     * ThumbHash as a PNG; and `info` the display info. The asset is named by its ID, `ext:` and its
     * URL-encoded external ID, or a grant from `signAssetUrl`. The mock converts
     * nothing: an upload stands in for its rendered file and an image's preview, and the placeholder
     * PNG for a website screenshot, document page or audio waveform.
     */
    private function serve(string $method, array $segments, array $query, bool $keyed): Response
    {
        [$root, $project, $assetSegment, $resource] = array_map('rawurldecode', array_slice($segments, 0, 4)) + ['', '', '', ''];
        // The captions are served at `captions.vtt`.
        $resource = $resource === 'captions.vtt' ? 'captions' : $resource;
        $assetSegment = $segments[2] ?? '';
        $selector = implode('/', array_slice($segments, 4));
        $noRenderedVersion = fn () => $this->json(404, ['code' => 'asset/no-rendered-version', 'message' => 'This asset has no such resource']);
        $invalidTransform = fn () => $this->json(400, ['code' => ErrorCodes::TRANSFORM_INVALID, 'message' => 'Invalid transform selector']);
        $notFound = fn () => $this->json(404, ['code' => 'asset/not-found', 'message' => 'Asset not found']);
        // Like the CDN, the adaptive stream's files sit beneath `/hls/` (its master playlist is
        // `/hls/index.m3u8`). Otherwise the selector after the resource is read; the original, the
        // captions, the embed page and the info take none.
        $transform = Transforms::parse($resource === 'hls' ? '' : $selector);
        $selected = $transform !== null && ($transform['lens'] !== null || $transform['options'] !== null);
        if ($transform === null || (in_array($resource, ['original', 'captions', 'embed', 'info'], true) && $selected)) {
            return $invalidTransform();
        }
        if ($root !== 'assets' || $project !== $this->projectId || $assetSegment === '') {
            return $notFound();
        }
        // Like the CDN, the asset is `ext:` and its URL-encoded external ID, a grant (`sig_…`) or its ID.
        $grant = null;
        $find = function (string $field, string $value): ?array {
            foreach ($this->assets as $candidate) {
                // Lookups by external ID skip the trash, as the API's do.
                if (($candidate[$field] ?? null) === $value && ($field !== 'externalId' || ($candidate['trashedAt'] ?? null) === null)) {
                    return $candidate;
                }
            }
            return null;
        };
        $invalidGrant = fn () => $this->json(403, ['code' => ErrorCodes::SIGNED_URL_INVALID, 'message' => "The signed asset URL's grant is invalid"]);
        if (str_starts_with($assetSegment, AssetGrantSigner::PREFIX)) {
            $grant = $this->verifiedGrant($assetSegment);
            if ($grant === null) {
                return $invalidGrant();
            }
            // The CDN refuses a grant expiring more than 24 hours (and a minute's clock skew) ahead.
            if ($grant['expiresAt'] > ($this->now)() + (self::SIGNED_URL_MAX_EXPIRES_IN + 60) * 1000) {
                return $this->json(403, ['code' => ErrorCodes::SIGNED_URL_INVALID, 'message' => 'The signed URL lasts longer than '
                    . self::SIGNED_URL_MAX_EXPIRES_IN . ' seconds (24 hours), the longest a signed URL may last. Sign it with a shorter expiresIn.',
                    'details' => ['maxExpiresInSeconds' => self::SIGNED_URL_MAX_EXPIRES_IN]]);
            }
            if ($grant['expiresAt'] <= ($this->now)()) {
                return $this->json(403, ['code' => ErrorCodes::SIGNED_URL_EXPIRED, 'message' => 'The signed URL has expired']);
            }
            $asset = str_starts_with($grant['asset'], 'ext:') ? $find('externalId', substr($grant['asset'], strlen('ext:'))) : $find('id', $grant['asset']);
        } elseif (str_starts_with($assetSegment, 'ext:')) {
            $externalId = rawurldecode(substr($assetSegment, strlen('ext:')));
            $asset = $externalId === '' ? null : $find('externalId', $externalId);
        } else {
            $asset = $find('id', rawurldecode($assetSegment));
        }
        // Like the CDN, an asset in the trash is served as an unknown one.
        if ($asset === null || ($asset['trashedAt'] ?? null) !== null || !in_array($resource, self::PATH_RESOURCES, true)) {
            return $notFound();
        }
        // Like the CDN, a grant counts only while its key may share the asset's folder.
        if ($grant !== null && !$this->canShare($asset['folderId'] ?? null)) {
            return $this->json(403, ['code' => ErrorCodes::SIGNED_URL_SIGNER_CANNOT_SHARE, 'message' => "The API key that signed this URL can't share the asset"]);
        }
        // Like the CDN: the original only with an original grant, a transform grant only that
        // resource with matching normalized options, and under a lens's grant only that
        // lens's rendered and preview images, without overlays of the URL's own.
        if ($grant !== null && !self::grantCovers($grant['scope'], $resource, $selector, $transform)) {
            return $this->json(403, ['code' => ErrorCodes::SIGNED_URL_NOT_GRANTED, 'message' => "This signed asset URL doesn't grant this resource"]);
        }
        // Like the CDN (isAssetContentNotKept), removed content answers everyone as an unknown asset
        // does, before any access check and on every resource but info, which reports it unavailable.
        if ($resource !== 'info' && $asset['content']['status'] === 'removed') {
            return $notFound();
        }
        // Like the CDN, a private asset answers anyone without a grant or the project's API key as an
        // unknown asset does, whatever its state. Its placeholder requires download access, and its info has its own rule.
        if ($asset['visibility'] !== 'public' && $grant === null && !$keyed && $resource !== 'info') {
            return $notFound();
        }
        // A grant authorises a private asset without the API key; a request without the key has no grants.
        $canDownload = fn (): bool => $grant !== null || ($keyed && $this->canDownload($asset['folderId'] ?? null));
        if ($resource === 'info') {
            return $this->serveInfo($method, $asset, $query, $canDownload());
        }
        $notAvailable = fn () => $this->json(403, ['code' => 'asset/not-available', 'message' => 'Asset is not available']);
        $status = $asset['classification']['moderation']['decision'];
        $rendered = $asset['content']['rendered'] ?? null;
        $preview = $asset['content']['preview'] ?? null;
        // Like the CDN, a safety hold refuses every resource.
        if (($asset['content']['safetyHold'] ?? null) !== null) {
            return $notAvailable();
        }
        if ($resource === 'placeholder') {
            // Like the CDN, a public asset's placeholder stands in for it whatever its decision, a
            // block included; a private one needs a grant or download access. It disappears with its content.
            $public = $asset['visibility'] === 'public';
            if (!$public && !$canDownload()) {
                return $notFound();
            }
            $thumbhash = $preview['thumbhash'] ?? null;
            if ($thumbhash === null || $status === 'purged') {
                return $notAvailable();
            }
            return $this->cdnResponse($method, Placeholder::png($thumbhash), ['Content-Type' => 'image/png',
                'Cache-Control' => $public ? 'public, no-cache' : 'private, no-store', 'Cache-Tag' => 'asset-' . $asset['id'],
                'ETag' => '"' . $thumbhash . '"']);
        }
        // Delivery checks come first and refuse everyone, like the CDN.
        $stored = $this->content[$asset['id']] ?? null;
        if ($asset['upload']['status'] === 'uploading' || in_array($status, ['blocked', 'purged'], true)
            || $asset['classification']['status'] === 'failed' || $this->moderationPending($asset) || self::requirementNotMet($asset)
            || ($resource === 'original' && $stored === null)) {
            return $notAvailable();
        }
        $claims = self::viewerClaims($query);
        if ($claims === null) {
            return $this->json(400, ['code' => ErrorCodes::VIEWER_CLAIMS_INVALID, 'message' => self::VIEWER_CLAIMS_INVALID_MESSAGE]);
        }
        // Then the decision's regional outcomes for the viewer's region, like the CDN.
        $regional = $this->regionalOutcome($asset, $status, $claims);
        if ($regional === 'region-required') {
            return $this->json(403, ['code' => ErrorCodes::VIEWER_REGION_REQUIRED, 'message' => 'Supply the viewer region when regional delivery controls apply.']);
        }
        if ($regional === 'blocked' || $regional === 'purged') {
            return $notAvailable();
        }
        // Age-restricted assets, and those a regional outcome age-restricts, need
        // `viewerClaims.ageConfirmed=true` whatever the key.
        if (($status === 'age-restricted' || $regional === 'age-restricted') && ($claims['ageConfirmed'] ?? false) !== true) return $this->json(403, ['code' => 'viewer/age-confirmation-required']);
        $private = $asset['visibility'] !== 'public';
        if ($private && !$canDownload()) {
            return $this->json(403, ['code' => ErrorCodes::AUTH_PERMISSION_DENIED, 'message' => 'This API key needs assets:download permission for this asset’s folder.',
                'details' => ['permission' => 'assets:download', 'role' => 'viewer']]);
        }
        // The embed page shows any asset that may be delivered, as its viewer for the asset's type
        // or a notice that the type has none.
        if ($resource === 'embed') {
            return $this->cdnResponse($method, self::EMBED_HTML, ['Content-Type' => 'text/html; charset=utf-8',
                'Cache-Control' => 'private, no-store',
                'Cache-Tag' => 'asset-' . $asset['id'], 'X-Content-Type-Options' => 'nosniff']);
        }
        // Then whether the asset has the resource, and whether it is a still image that takes a
        // lens or transform: the preview always is, the rendered file only when it is an image.
        $renderedPlaintext = $asset['type'] === 'plaintext-document' && $stored !== null;
        if (($resource === 'rendered' && $rendered === null && !$renderedPlaintext) || ($resource === 'preview' && $preview === null)) {
            return $noRenderedVersion();
        }
        // The mock prepares no stream and transcribes nothing, so it has no HLS files or captions.
        if ($resource === 'hls' || $resource === 'captions') {
            return $noRenderedVersion();
        }
        $still = $resource === 'preview' || ($resource === 'rendered' && ($rendered['kind'] ?? null) === 'image');
        if (!$still && $selected) {
            return $invalidTransform();
        }
        // Then the options, the lens's and the URL's, each checked against the transform schema once
        // the asset may be served.
        $lensOptions = $transform['lens'] === null ? null : ($this->lenses[$transform['lens']]['transform'] ?? null);
        foreach ([$lensOptions, $transform['options']] as $options) {
            if (!is_array($options)) {
                continue;
            }
            ['unknownKeys' => $unknown, 'invalidKeys' => $invalid] = Transforms::check($options);
            if ($unknown !== [] || $invalid !== []) {
                return $this->json(400, ['code' => ErrorCodes::TRANSFORM_OPTIONS_INVALID,
                    'message' => 'Invalid transform options: ' . implode(', ', [...$unknown, ...$invalid])]);
            }
        }
        // The bytes: the upload, which stands in for its own rendered file and an image's preview,
        // or the placeholder PNG for a still the mock doesn't make.
        if ($resource === 'original' || ($resource === 'rendered' && ($rendered['kind'] ?? null) !== 'image') || $asset['type'] === 'image') {
            if ($stored === null) {
                return $notAvailable();
            }
            $bytes = $stored['bytes'];
            $type = match (true) {
                $resource === 'rendered' && $renderedPlaintext => (($mime = self::baseMimeType($stored['type'])) !== '' ? $mime : 'text/plain') . '; charset=utf-8',
                $resource === 'rendered' && is_array($rendered) => $rendered['format'],
                default => $stored['type'] === '' ? 'application/octet-stream' : $stored['type'],
            };
        } else {
            $bytes = Placeholder::png($preview['thumbhash'] ?? self::THUMBHASH);
            $type = 'image/png';
        }
        $imageResponse = $still || ($resource === 'original' && $asset['type'] === 'image');
        $base = strtolower(trim(explode(';', $type)[0]));
        $maxAge = $grant === null ? 86400 : max(0, min(86400, intdiv($grant['expiresAt'] - ($this->now)(), 1000)));
        $cacheControl = array_key_exists('viewerClaims', $query) ? 'private, no-store'
            : ($private && $grant === null ? 'private, no-cache'
                : ($private ? 'private' : 'public') . ", max-age=$maxAge, must-revalidate");
        return $this->cdnResponse($method, $bytes, ['Content-Type' => $type,
            'Cache-Control' => $cacheControl, 'Cache-Tag' => 'asset-' . $asset['id']]
            + ($imageResponse ? ['ETag' => '"' . $asset['id'] . '"'] : [])
            + ['X-Content-Type-Options' => 'nosniff', 'Content-Security-Policy' => "sandbox; default-src 'none'"]
            // Content a browser could run as a document is served as a download.
            + (in_array($base, self::ACTIVE_CONTENT_TYPES, true) || str_ends_with($base, '+xml') ? ['Content-Disposition' => 'attachment'] : []));
    }

    private const VIEWER_CLAIMS_INVALID_MESSAGE = 'Supply a viewerClaims object with an optional region and boolean ageConfirmed.';

    /**
     * The viewer claims a CDN request sends, read as the CDN reads them: a JSON object whose
     * `region`, when given, is a viewer country and whose `ageConfirmed`, when given, is a boolean.
     * Empty without claims; null when the CDN refuses them (`viewer-claims/invalid`).
     */
    private static function viewerClaims(array $query): ?array
    {
        if (!array_key_exists('viewerClaims', $query)) {
            return [];
        }
        $claims = is_string($query['viewerClaims']) ? json_decode($query['viewerClaims']) : null;
        if (!$claims instanceof \stdClass) {
            return null;
        }
        $claims = (array) $claims;
        $region = $claims['region'] ?? null;
        if (array_key_exists('region', $claims) && (!is_string($region) || !in_array($region, explode(' ', self::VIEWER_COUNTRIES), true))) {
            return null;
        }
        if (array_key_exists('ageConfirmed', $claims) && !is_bool($claims['ageConfirmed'])) {
            return null;
        }
        return $claims;
    }

    /**
     * The display info at `/info`, like the CDN's: the allowlisted fields and whether the viewer
     * the claims describe can see the content, decided as the other resources decide it. A private
     * asset's needs a grant or an API key with `assets:download`.
     */
    private function serveInfo(string $method, array $asset, array $query, bool $authorised): Response
    {
        $private = $asset['visibility'] !== 'public';
        if ($private && !$authorised) {
            return $this->json(404, ['code' => 'asset/not-found', 'message' => 'Asset not found']);
        }
        $claims = self::viewerClaims($query);
        if ($claims === null) {
            return $this->json(400, ['code' => ErrorCodes::VIEWER_CLAIMS_INVALID, 'message' => self::VIEWER_CLAIMS_INVALID_MESSAGE]);
        }
        $content = $asset['content'];
        $status = $asset['classification']['moderation']['decision'];
        $restricted = $private || in_array($status, ['blocked', 'purged'], true);
        if ($restricted && !$authorised) {
            return $this->json(403, ['code' => 'asset/not-available', 'message' => 'Asset is not available']);
        }
        $blocked = ($content['safetyHold'] ?? null) !== null || $asset['upload']['status'] === 'uploading' || in_array($status, ['blocked', 'purged'], true)
            || $asset['classification']['status'] === 'failed' || $this->moderationPending($asset) || $content['status'] === 'removed' || self::requirementNotMet($asset);
        $regional = $blocked ? null : $this->regionalOutcome($asset, $status, $claims);
        $availability = match (true) {
            $blocked, in_array($regional, ['region-required', 'blocked', 'purged'], true) => Cdn::AVAILABILITY_UNAVAILABLE,
            ($status === 'age-restricted' || $regional === 'age-restricted') && ($claims['ageConfirmed'] ?? null) !== true => Cdn::AVAILABILITY_AGE_RESTRICTED,
            default => Cdn::AVAILABILITY_AVAILABLE,
        };
        $info = ['id' => $asset['id'], 'projectId' => $asset['projectId'], 'type' => $asset['type'], 'externalUrl' => $asset['externalUrl'] ?? null,
            'content' => ['format' => $content['format'] ?? null, 'width' => $content['width'] ?? null, 'height' => $content['height'] ?? null,
                'durationSeconds' => $content['durationSeconds'] ?? null, 'pageCount' => $content['pageCount'] ?? null,
                'rendered' => $content['rendered'] ?? null, 'preview' => $content['preview'] ?? null, 'hls' => $content['hls'] ?? null,
                'captions' => $content['captions'] ?? null],
            'availability' => $availability,
            // One whose moderation failed waits for nothing.
            'moderationPending' => $availability === Cdn::AVAILABILITY_UNAVAILABLE && $asset['upload']['status'] !== 'uploading'
                && ($content['safetyHold'] ?? null) === null && $this->moderationPending($asset)];
        return $this->cdnResponse($method, json_encode($info, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
            ['Content-Type' => 'application/json', 'Cache-Control' => $restricted ? 'private, no-store' : 'public, no-cache', 'Cache-Tag' => 'asset-' . $asset['id']]);
    }

    /**
     * Like the CDN (AssetAvailability.ts), an asset still queued or processing is withheld from
     * everyone while the project's `blockUnmoderatedAssets` is on.
     */
    private function moderationPending(array $asset): bool
    {
        return in_array($asset['classification']['status'], ['queued', 'processing'], true)
            && $this->toProjectSettings()['settings']['blockUnmoderatedAssets'] === true;
    }

    /**
     * The regional outcome that applies to this viewer, like the CDN: `region-required` when an
     * outcome is stricter than the asset's own decision and the claims have no `region`, else the
     * strictest stricter action for the viewer's region as its status, or null when none applies.
     *
     * @param array<mixed> $claims
     */
    private function regionalOutcome(array $asset, ?string $status, array $claims): ?string
    {
        $base = $status === null ? 0 : self::STATUS_RANK[$status] ?? 0;
        $stricter = array_filter($asset['classification']['moderation']['regions'] ?? [],
            fn (array $entry): bool => in_array($entry['region'], Jurisdictions::ALL, true) && self::STATUS_RANK[$entry['status']] > $base);
        if ($stricter === []) {
            return null;
        }
        $region = $claims['region'] ?? null;
        if (!is_string($region) || $region === '') {
            return 'region-required';
        }
        $outcome = null;
        foreach ($stricter as $entry) {
            if ($entry['region'] === $region && ($outcome === null || self::STATUS_RANK[$entry['status']] > self::STATUS_RANK[$outcome])) {
                $outcome = $entry['status'];
            }
        }
        return $outcome;
    }

    private function cdnResponse(string $method, string $bytes, array $headers): Response
    {
        return new Response(200, $headers + ['Content-Length' => (string) strlen($bytes), 'X-Request-Id' => $this->requestId()],
            $method === 'HEAD' ? '' : $bytes);
    }
}
