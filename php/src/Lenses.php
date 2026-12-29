<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Internal\Values;
use CalmLens\Model\Lens;

/**
 * The project's lenses: named image transforms the CDN applies at `/@<identifier>`. The CDN serves
 * files made with each lens's current definition. `ensure` creates or changes lenses by identifier,
 * for applications that declare theirs in code.
 *
 * @phpstan-import-type LensType from Types
 * @phpstan-import-type RequestOptions from Types
 */
final class Lenses extends Resource
{
    protected const OPERATIONS = 'lenses';

    /**
     * One page of the project's lenses, newest first unless `sort` (`createdAt` and `id`,
     * descending when prefixed with `-`) says otherwise. Pass the page's `nextCursor` as `cursor`
     * and a `pageSize` (1 to 100, 50 by default). The built-in lenses are always available and
     * aren't listed.
     *
     * @param array{cursor?: string, pageSize?: int, sort?: string} $params
     * @param RequestOptions $requestOptions
     * @return Collection<Lens>
     */
    public function list(array $params = [], array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $page = $this->session->request('GET', $this->session->project('lenses'), query: $api, options: $request);
        return $this->collection(Collection::class, Lens::class, $page, fn (array $next) => $this->list($next, $requestOptions), $params);
    }

    /**
     * Yields every lens of the project, fetching pages as needed.
     *
     * @param array{cursor?: string, pageSize?: int, sort?: string} $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, Lens>
     */
    public function each(array $params = [], array $requestOptions = []): \Generator
    {
        yield from $this->list($params, $requestOptions)->autoPagingIterator();
    }

    /**
     * Creates a lens from `identifier`, `name`, `type` and an optional `description`, `transform`,
     * `active` (whether the CDN serves it, true by default) and `renderOnUpload` (whether to render
     * each image through it as soon as it is uploaded and allowed, off by default). The identifier must
     * be new to the project (`lens/identifier-taken` otherwise).
     *
     * @param array{
     *     identifier: string, name: string, description?: ?string, type: LensType, active?: bool,
     *     renderOnUpload?: bool, transform?: array<string, mixed>|null,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Lens
     */
    public function create(array $params, array $requestOptions = []): Lens
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $lens = $this->session->request('POST', $this->session->project('lenses'), body: (object) $api, options: $request);
        $this->forget(fn (array $cached) => ($cached['identifier'] ?? null) === ($lens['identifier'] ?? null));
        return $this->model(Lens::class, $lens);
    }

    /**
     * @param array{lensId: string} $params
     * @param RequestOptions $requestOptions
     * @return Lens
     */
    public function retrieve(array $params, array $requestOptions = []): Lens
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(Lens::class, $this->session->request('GET', $this->path($api, 'lenses', 'lensId'), options: $request));
    }

    /**
     * Changes a lens's `name`, `description`, `type`, `transform` or whether the CDN serves it
     * (`active`) or renders each image as soon as it is uploaded and allowed (`renderOnUpload`);
     * fields left out stay as they are. The CDN serves the new transform from then on.
     *
     * @param array{
     *     lensId: string, name?: string, description?: ?string, type?: LensType, active?: bool,
     *     renderOnUpload?: bool, transform?: array<string, mixed>|null,
     * } $params
     * @param RequestOptions $requestOptions
     * @return Lens
     */
    public function update(array $params, array $requestOptions = []): Lens
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'lenses', 'lensId');
        $lens = $this->session->request('PATCH', $path, body: (object) $api, options: $request);
        $this->forget(fn (array $cached) => ($cached['id'] ?? null) === ($lens['id'] ?? null));
        return $this->model(Lens::class, $lens);
    }

    /**
     * Creates or changes several named lenses; `active` is true unless it says otherwise. New
     * definitions are sent in one request, or in consecutive requests of at most
     * `ServerClient::ENSURE_LENSES_BATCH_SIZE`, in order; with an `idempotencyKey`, request n of
     * those carries `<idempotencyKey>:chunk-<n>`, so the key can be at most 240 characters. Sending
     * the same definition again returns the lens unchanged, from the client's lens cache once it
     * has seen it.
     *
     * @param array{
     *     lenses: list<array{
     *         identifier: string, name: string, description?: ?string, type: LensType, active?: bool,
     *         renderOnUpload?: bool, transform?: array<string, mixed>|null,
     *     }>,
     * } $params
     * @param RequestOptions $requestOptions
     * @return list<Lens>
     */
    public function ensure(array $params, array $requestOptions = []): array
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $definitions = $api['lenses'] ?? null;
        if (!is_array($definitions) || !array_is_list($definitions) || $definitions === []) {
            Values::invalid('Supply a non-empty list of lenses');
        }
        $keys = [];
        $missing = [];
        foreach ($definitions as $definition) {
            if (!is_array($definition) || !is_string($definition['identifier'] ?? null) || $definition['identifier'] === '') {
                Values::invalid('Every lens needs an identifier');
            }
            // The API takes a lens without `active` as active, so both name the same definition.
            $key = Values::json(Values::canonical($definition + ['active' => true]));
            $keys[] = $key;
            if (!isset($this->session->ensuredLenses[$key])) {
                $missing[$key] = $definition;
            }
        }
        $resolved = $this->session->ensuredLenses;
        // A key belongs to one request: when the lenses take several, request n carries `<key>:chunk-<n>`.
        $chunks = array_chunk($missing, ServerClient::ENSURE_LENSES_BATCH_SIZE, true);
        $idempotencyKey = $request['idempotencyKey'] ?? null;
        $split = is_string($idempotencyKey) && count($chunks) > 1;
        if ($split && strlen($idempotencyKey) > Assets::MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH) {
            Values::invalid('idempotencyKey can be at most ' . Assets::MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH . ' characters for lenses sent in more than one request');
        }
        foreach ($chunks as $position => $chunk) {
            $sent = array_values($chunk);
            $options = $split ? ['idempotencyKey' => $idempotencyKey . ':chunk-' . ($position + 1)] + $request : $request;
            $response = $this->session->request('PUT', $this->session->project('lenses'), body: ['lenses' => $sent], options: $options);
            $returned = is_array($response['lenses'] ?? null) && array_is_list($response['lenses']) ? $response['lenses'] : [];
            if (count($returned) !== count($sent)) {
                throw CalmLensException::create('sdk/invalid-response', 'Unexpected lens response');
            }
            foreach ($sent as $index => $definition) {
                if (($returned[$index]['identifier'] ?? null) !== $definition['identifier']) {
                    throw CalmLensException::create('sdk/invalid-response', 'Unexpected lens identifier');
                }
            }
            foreach (array_keys($chunk) as $index => $key) {
                foreach ($this->session->ensuredLenses as $oldKey => $old) {
                    if ($old['identifier'] === $returned[$index]['identifier']) {
                        unset($this->session->ensuredLenses[$oldKey]);
                    }
                }
                $resolved[$key] = $returned[$index];
                $this->session->rememberLens($key, $returned[$index]);
            }
        }
        $last = $missing === [] ? null : $this->session->lastResponse;
        return array_map(fn ($key) => Lens::constructFrom($resolved[$key])->withLastResponse($last), $keys);
    }

    /**
     * Deletes a lens. URLs that select it stop being served; files the CDN already delivered may
     * stay in caches until they expire.
     *
     * @param array{lensId: string} $params
     * @param RequestOptions $requestOptions
     */
    public function delete(array $params, array $requestOptions = []): void
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $lensId = $api['lensId'] ?? null;
        $this->session->request('DELETE', $this->path($api, 'lenses', 'lensId'), options: $request);
        $this->forget(fn (array $cached) => ($cached['id'] ?? null) === $lensId);
    }

    /** A lens changed here no longer has the definition `lenses->ensure` cached for it. */
    private function forget(callable $matches): void
    {
        $this->session->ensuredLenses = array_filter($this->session->ensuredLenses, fn (array $lens) => !$matches($lens));
    }
}
