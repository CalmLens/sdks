<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Internal\AssetGrantSigner;
use CalmLens\Internal\Session;
use CalmLens\Internal\Transforms;
use CalmLens\Internal\Values;
use CalmLens\Model\AssetInfo;
use CalmLens\Model\SignedAssetUrl;

/**
 * Builds asset URLs, signs private assets' URLs, reads an asset URL's display info and fetches
 * CDN content.
 *
 * Every asset has one URL, `{cdnBaseUrl}/assets/{projectId}/{asset}`, and each resource is a path
 * beneath it. The asset segment is the asset ID, or `ext:` and the URL-encoded external ID, for a
 * public asset, or a signed grant for a private one: use `signAssetUrl` if the asset is private,
 * `getAssetUrl` otherwise, and add viewer claims to either.
 *
 * @phpstan-import-type RequestOptions from Types
 * @phpstan-import-type ViewerClaims from Types
 * @phpstan-import-type CdnResource from Types
 */
final class Cdn extends Resource
{
    protected const OPERATIONS = 'cdn';

    public function __construct(Session $session, #[\SensitiveParameter] private string $apiKey)
    {
        parent::__construct($session);
    }

    public function __debugInfo(): array { return ['apiKey' => '[REDACTED]']; }

    /** A signed URL's lifetime in seconds when `expiresIn` is omitted: 15 minutes. */
    public const DEFAULT_SIGNED_URL_EXPIRES_IN = 900;
    /** The longest signed URL lifetime in seconds the API accepts: 24 hours. */
    public const MAX_SIGNED_URL_EXPIRES_IN = 86400;

    /** `getAssetInfo`'s `availability`: the viewer can see the content now. */
    public const AVAILABILITY_AVAILABLE = 'available';
    /** `getAssetInfo`'s `availability`: the content needs the viewer's age confirmed (`viewerClaims.ageConfirmed`). */
    public const AVAILABILITY_AGE_RESTRICTED = 'age-restricted';
    /** `getAssetInfo`'s `availability`: held, blocked in the viewer's region, not yet moderated or removed. */
    public const AVAILABILITY_UNAVAILABLE = 'unavailable';
    public const AVAILABILITIES = [self::AVAILABILITY_AVAILABLE, self::AVAILABILITY_AGE_RESTRICTED, self::AVAILABILITY_UNAVAILABLE];

    /**
     * Where each resource is served beneath an asset URL, in the order messages list them. The
     * adaptive stream is its HLS master playlist; its media playlists and segments are the other
     * files beneath `hls/`.
     */
    private const RESOURCE_PATHS = ['original' => 'original', 'rendered' => 'rendered', 'preview' => 'preview',
        'placeholder' => 'placeholder', 'hls' => 'hls/index.m3u8', 'dash' => 'dash/manifest.mpd', 'captions' => 'captions.vtt',
        'embed' => 'embed', 'info' => 'info'];

    /** Every resource beneath an asset URL. */
    public const RESOURCES = ['original', 'rendered', 'preview', 'placeholder', 'hls', 'dash', 'captions', 'embed', 'info'];

    /**
     * The asset URL of a path: an asset URL (`…/assets/{projectId}/{asset}`) as it is, and a
     * resource URL beneath one, such as a URL signed for `original`, cut back to the asset URL its
     * resources are paths beneath.
     */
    private static function assetUrlOf(string $path): string
    {
        $path = rtrim($path, '/');
        $parts = explode('/', $path);
        $assets = array_search('assets', array_reverse($parts, true), true);
        return $assets !== false && $assets >= 3 && count($parts) > $assets + 3
            ? implode('/', array_slice($parts, 0, $assets + 3))
            : $path;
    }

    /** The asset segment that names an asset by its external ID starts with this. */
    private const EXTERNAL_ID_PREFIX = 'ext:';

    /**
     * Builds an asset's CDN URL without sending a request: the URL of `resource` (`rendered` unless
     * one is given) beneath the asset URL, with its lens or transform and the viewer claims, ready to
     * fetch. Use it for public assets; private ones need `signAssetUrl`.
     *
     * Name the asset by exactly one of `assetId` and `externalId` (the external ID it was uploaded
     * with); `projectId` defaults to the client's project. `resource` is `rendered` (the
     * displayable file: an image in the best format the client accepts, a PDF, or browser-safe
     * video or audio), `original` (the exact upload), `preview` (a still image for the asset),
     * `placeholder` (a small blurred PNG: a public asset's whatever its decision, a private asset's
     * with a signed URL or download permission, and `asset/not-available` until the preview is
     * made, shortly after upload), `hls` (the HLS master playlist of audio or video, at
     * `hls/index.m3u8`, once `content.hls.status` is `ready`), `captions` (WebVTT captions of the
     * speech in audio or video, at `captions.vtt`, once `content.captions` is set), `embed` (an HTML page that shows the
     * asset, for an iframe) or `info` (the display info `getAssetInfo` reads).
     * Only `rendered` and `preview` take a `lens` or `transform`, applied in one pass, with transform
     * options replacing the lens's same-named options; the CDN refuses them on rendered PDFs, video
     * and audio with `transform/invalid`.
     *
     * `viewerClaims` takes `region` (an ISO 3166-1 alpha-2 country, such as `DE`) and
     * `ageConfirmed`, and is added as the `viewerClaims` query, leaving out the defaults: a region
     * only when set, `ageConfirmed` only when true. They are assertions from your app; CalmLens
     * doesn't verify them. The CDN
     * requires `ageConfirmed` before it serves an age-restricted asset, even with a signed URL or an
     * API key.
     *
     * @param array{projectId?: string, assetId?: string, externalId?: string, resource?: string, lens?: string,
     *   transform?: string|array<string, mixed>, viewerClaims?: ViewerClaims} $params
     */
    public function getAssetUrl(array $params): string
    {
        $options = $params;
        Values::knownOptions($options, 'cdn.getAssetUrl');
        $options = Values::withoutNulls($options, 'cdn.getAssetUrl');
        $project = Values::segment($options['projectId'] ?? $this->session->projectId);
        return self::appendLocation($this->session->cdnBaseUrl . '/assets/' . $project . '/' . self::assetSegment($options), $options);
    }

    /**
     * Signs a transform locally with your API key. You can change format and dpr (1, 2 or 3)
     * without signing again. The signature works while the key is active. Sign on your server.
     *
     * @param array{projectId?: string, assetId?: string, externalId?: string, resource?: string, lens?: string,
     *   transform?: string|array<string, mixed>, viewerClaims?: ViewerClaims} $params
     */
    public function signTransformUrl(array $params): string
    {
        $url = $this->getAssetUrl($params);
        $projectId = $params['projectId'] ?? $this->session->projectId;
        return AssetGrantSigner::signTransformedUrl($url, Values::segment($projectId), $projectId, $this->apiKey);
    }

    /**
     * Signs a private asset's URL on your server, so browsers and apps can load it without an API
     * key until it expires. It is signed locally with the API key, sending nothing: the CDN serves it
     * while the key exists, belongs to the URL's project and has the Share assets permission
     * (`assets:share`) on the asset's folder, so revoking the key stops every URL it signed. It is
     * signed for `resource` (`rendered` unless one is given) and ends in it; only a URL signed for
     * `original` serves the exact upload, a URL signed with a `lens` serves only that lens's
     * `rendered` and `preview` files and its stream (with its overlays drawn), and any other serves
     * every other resource beneath its grant. A lens with a resource other than these is refused.
     *
     * Name the asset by exactly one of `assetId` and `externalId`; `projectId` defaults to the
     * client's project. `expiresIn` is the lifetime in whole seconds, from 1 to 86400
     * (`DEFAULT_SIGNED_URL_EXPIRES_IN`, 15 minutes, when omitted); `expiresAt` is when it ends, in
     * Unix milliseconds rounded up to the second. `transform` is bound to the grant when set,
     * matching the URL signed by `signTransformUrl`; `viewerClaims` stay outside the grant and are
     * appended like `getAssetUrl` so viewers or regions can vary without re-signing.
     *
     * @param array{
     *     assetId?: string, externalId?: string, expiresIn?: int, projectId?: string,
     *     resource?: CdnResource, lens?: string, transform?: string|array<string, mixed>,
     *     viewerClaims?: ViewerClaims,
     * } $params
     * @return SignedAssetUrl
     */
    public function signAssetUrl(array $params): SignedAssetUrl
    {
        Values::knownOptions($params, 'cdn.signAssetUrl');
        $api = Values::withoutNulls($params, 'cdn.signAssetUrl');
        $expiresIn = $api['expiresIn'] ?? self::DEFAULT_SIGNED_URL_EXPIRES_IN;
        if (!is_int($expiresIn) || $expiresIn < 1) {
            Values::invalid('expiresIn must be a whole number of seconds, at least 1');
        }
        self::assetSegment($api);
        $resource = $api['resource'] ?? 'rendered';
        $lens = array_key_exists('lens', $api) && $api['lens'] !== null ? self::normalizeLens($api['lens']) : null;
        if ($lens !== null && !in_array($resource, ['rendered', 'preview', 'hls', 'dash'], true)) {
            Values::invalid('A URL signed for a lens serves only its rendered or preview file, or its stream');
        }
        // The location is appended to the signed URL: check it before signing.
        $location = self::appendLocation('', $api);
        $locationPath = explode('?', $location, 2)[0];
        $hasTransform = array_key_exists('transform', $api) && Transforms::path($api['transform']) !== '';
        if ($hasTransform) {
            self::checkTransform($api['transform']);
        }
        $selector = $hasTransform ? implode('/', array_slice(explode('/', $locationPath), 2)) : '';
        $project = Values::segment($api['projectId'] ?? $this->session->projectId);
        $asset = array_key_exists('assetId', $api) ? $api['assetId'] : 'ext:' . $api['externalId'];
        // The grant carries its expiry rounded up to the second; the result reports that second.
        $expiry = intdiv(($this->session->wallClock)() + $expiresIn * 1000 + 999, 1000);
        $scope = AssetGrantSigner::scope($resource, $lens, $selector, $hasTransform);
        $token = AssetGrantSigner::sign($this->apiKey, $project, $asset, $scope, $expiry);
        $url = $this->session->cdnBaseUrl . '/assets/' . $project . '/' . $token . $location;
        if ($hasTransform) {
            $url = AssetGrantSigner::signTransformedUrl($url, $project, $api['projectId'] ?? $this->session->projectId, $this->apiKey);
        }
        return SignedAssetUrl::constructFrom(['url' => $url, 'expiresAt' => $expiry * 1000]);
    }

    /**
     * Fetches the display info of an asset URL, public or signed (`{url}/info`): the public asset
     * fields a viewer needs, with the same names as on an asset (`id`, `projectId`, `type`,
     * `externalUrl` and `content` with `format`, `width`, `height`, `durationSeconds`, `pageCount`,
     * `rendered`, `preview` and `hls`), and whether the viewer its claims describe can see it now
     * (`availability`, one of `AVAILABILITIES`). It never holds moderation results, metadata,
     * names, tags or extracted text.
     *
     * The claims are `viewerClaims`, else those the URL carries. It sends no API key, as a browser
     * would. A refusal throws the CDN's error, such as `signed-url/expired` or
     * `asset/not-available`.
     *
     * @param array{viewerClaims?: ViewerClaims} $params
     * @param RequestOptions $requestOptions
     * @return AssetInfo
     */
    public function getAssetInfo(string $url, array $params = [], array $requestOptions = []): AssetInfo
    {
        $options = $params;
        $request = $requestOptions;
        $this->session->operation = 'cdn.getAssetInfo';
        Values::knownOptions($options, 'cdn.getAssetInfo');
        $parts = parse_url($url);
        if (!is_array($parts) || !in_array(strtolower($parts['scheme'] ?? ''), ['http', 'https'], true) || empty($parts['host'])) {
            Values::invalid('The URL must be an absolute asset URL');
        }
        [$base, $query] = explode('?', explode('#', $url, 2)[0], 2) + [1 => ''];
        $claims = $options['viewerClaims'] ?? null;
        if ($claims === null) {
            foreach (explode('&', $query) as $pair) {
                [$key, $value] = explode('=', $pair, 2) + [1 => ''];
                if (urldecode($key) === 'viewerClaims') {
                    try {
                        $claims = json_decode(urldecode($value), true, 512, JSON_THROW_ON_ERROR);
                    } catch (\JsonException) {
                        Values::invalid("The asset URL's viewerClaims are not JSON");
                    }
                }
            }
        }
        $info = $this->session->cdnJson(self::assetUrlOf($base) . '/info' . self::claimsQuery($claims), $request);
        if (!is_string($info['id'] ?? null) || !is_string($info['projectId'] ?? null) || !is_string($info['type'] ?? null)
            || !is_array($info['content'] ?? null) || !in_array($info['availability'] ?? null, self::AVAILABILITIES, true)) {
            throw CalmLensException::create('sdk/invalid-response', 'The CDN returned no asset info');
        }
        return AssetInfo::constructFrom($info)->withLastResponse($this->session->lastResponse);
    }

    /**
     * Fetches CDN content with the client's API key and returns a PSR-7 response with a streaming
     * body; HTTP errors are returned, not thrown. It takes `getAssetUrl`'s options, with `resource`
     * defaulting to `rendered` as there, and `init` with a `method` (GET or HEAD) and extra `headers`.
     *
     * @param array{
     *     projectId?: string, assetId?: string, externalId?: string, resource?: string, lens?: string,
     *     transform?: string|array<string, mixed>, viewerClaims?: ViewerClaims,
     *     init?: array{method?: 'GET'|'HEAD', headers?: array<string, string>},
     * } $params
     * @param RequestOptions $requestOptions
     */
    public function serve(array $params, array $requestOptions = []): CdnResponse
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $init = $api['init'] ?? [];
        if (!is_array($init) || !is_array($init['headers'] ?? [])) {
            Values::invalid('init and headers must be arrays');
        }
        $method = strtoupper($init['method'] ?? 'GET');
        if (!in_array($method, ['GET', 'HEAD'], true)) {
            Values::invalid('CDN method must be GET or HEAD');
        }
        unset($api['init']);
        $response = $this->session->cdn($method, $this->getAssetUrl($api), $init['headers'] ?? [], $request);
        return new CdnResponse(
            $response->getStatusCode(),
            $response->getHeaders(),
            $response->getBody(),
            $response->getProtocolVersion(),
            $response->getReasonPhrase(),
        );
    }

    /**
     * The asset segment of an asset URL: the path-encoded asset ID, or `ext:` and the URL-encoded
     * external ID. Exactly one of them must be given.
     */
    private static function assetSegment(array $options): string
    {
        $byId = array_key_exists('assetId', $options);
        if ($byId === array_key_exists('externalId', $options)) {
            Values::invalid('Pass either assetId or externalId');
        }
        if ($byId) {
            return Values::segment($options['assetId']);
        }
        if (!is_string($options['externalId']) || $options['externalId'] === '') {
            Values::invalid('externalId must be a non-empty string');
        }
        return self::EXTERNAL_ID_PREFIX . Values::component($options['externalId']);
    }

    /**
     * Appends a resource (`rendered` unless one is given), its `@lens` and transform selector, and
     * the viewer claims to an asset URL (public or signed).
     */
    private static function appendLocation(string $assetUrl, array $options): string
    {
        $resource = $options['resource'] ?? 'rendered';
        // A resource this SDK doesn't list is sent as one path segment, for the CDN to judge.
        $path = is_string($resource) && isset(self::RESOURCE_PATHS[$resource])
            ? self::RESOURCE_PATHS[$resource] : Values::segment($resource);
        // One path segment: the lens, then options that replace the lens's same-named options.
        $selector = [];
        if (array_key_exists('lens', $options)) {
            $lens = '@' . Values::segment(self::normalizeLens($options['lens']));
            if ($resource === 'hls' || $resource === 'dash') {
                // A lens's stream has files of its own, so its name comes before the playlist or manifest.
                $path = implode("/$lens/", explode('/', $path, 2));
            } else {
                $selector[] = $lens;
            }
        }
        if (array_key_exists('transform', $options) && ($transform = Transforms::path($options['transform'])) !== '') {
            $selector[] = $transform;
        }
        $url = $assetUrl . '/' . $path;
        if ($selector !== []) {
            $url .= '/' . implode(',', $selector);
        }
        return $url . self::claimsQuery($options['viewerClaims'] ?? null);
    }

    /**
     * The `?viewerClaims=` query of a URL with these claims, or an empty string for the defaults: no
     * region and no age confirmation are left out, so default URLs stay cacheable.
     */
    private static function claimsQuery(mixed $claims): string
    {
        if ($claims === null) {
            return '';
        }
        if (!is_array($claims) || ($claims !== [] && array_is_list($claims))
            || array_diff(array_map('strval', array_keys($claims)), ['region', 'ageConfirmed']) !== []) {
            Values::invalid('viewerClaims takes only region and ageConfirmed');
        }
        $region = $claims['region'] ?? null;
        if ($region !== null && !is_string($region)) {
            Values::invalid('viewerClaims.region must be a string, such as DE');
        }
        $ageConfirmed = $claims['ageConfirmed'] ?? null;
        if ($ageConfirmed !== null && !is_bool($ageConfirmed)) {
            Values::invalid('viewerClaims.ageConfirmed must be a boolean');
        }
        $sent = ($region !== null ? ['region' => $region] : []) + ($ageConfirmed === true ? ['ageConfirmed' => true] : []);
        return $sent === [] ? '' : '?viewerClaims=' . rawurlencode(Values::json($sent));
    }

    /** Validates direct transform options or selector before signing an asset URL. */
    private static function checkTransform(mixed $transform): void
    {
        $options = is_string($transform)
            ? (Transforms::parse(Transforms::path($transform))['options'] ?? null)
            : ($transform instanceof \stdClass ? (array) $transform : $transform);
        if (!is_array($options)) {
            Values::invalid('Transform options are invalid');
        }
        ['unknownKeys' => $unknown, 'invalidKeys' => $invalid] = Transforms::check($options);
        if ($unknown === [] && $invalid === [] && is_string($transform)) {
            ['unknownKeys' => $unknown, 'invalidKeys' => $invalid] = Transforms::check(self::decodePercentUtf8Options($options));
        }
        if ($unknown !== [] || $invalid !== []) {
            Values::invalid('Invalid transform options: ' . implode(', ', [...$unknown, ...$invalid]));
        }
    }

    /**
     * Decodes valid percent-encoded UTF-8 sequences inside parsed string-selector options so
     * pre-encoded selector strings cannot bypass drawable character checks via `%` -> `%25`.
     *
     * @param array<array-key, mixed> $options
     * @return array<array-key, mixed>
     */
    private static function decodePercentUtf8Options(array $options): array
    {
        foreach ($options as $key => $value) {
            if (is_array($value)) {
                $options[$key] = self::decodePercentUtf8Options($value);
            } elseif (is_string($value)) {
                $options[$key] = preg_replace_callback(
                    '/(?:%[0-7][0-9a-fA-F]|%[cCdD][0-9a-fA-F]%[89aAbB][0-9a-fA-F]|%[eE][0-9a-fA-F](?:%[89aAbB][0-9a-fA-F]){2}|%[fF][0-7](?:%[89aAbB][0-9a-fA-F]){3})/',
                    static function (array $match): string {
                        $decoded = rawurldecode($match[0]);
                        return mb_check_encoding($decoded, 'UTF-8') ? $decoded : $match[0];
                    },
                    $value,
                ) ?? $value;
            }
        }
        return $options;
    }

    /** Strips an optional single leading `@` and rejects empty or bare `@` lenses. */
    private static function normalizeLens(mixed $lens): string
    {
        if (!is_string($lens)) {
            Values::invalid('A lens must be a non-empty string');
        }
        $normalized = str_starts_with($lens, '@') ? substr($lens, 1) : $lens;
        if ($normalized === '') {
            Values::invalid('A lens must be a non-empty string');
        }
        return $normalized;
    }
}
