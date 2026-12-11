<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\CustomDomain;

/**
 * Custom domains are hostnames of your own, such as `images.example.com`, that serve the project's
 * assets. Add the returned `verificationRecord` (TXT) and `dnsRecord` (CNAME) at your DNS provider:
 * a domain becomes `active` once both are found and its certificate is issued.
 *
 * @phpstan-import-type RequestOptions from Types
 */
final class Domains extends Resource
{
    protected const OPERATIONS = 'domains';

    /**
     * One page of the project's custom domains, newest first, or only a site's with `siteId`. Pass
     * the page's `nextCursor` as `cursor` and a `pageSize` (1 to 100, 50 by default).
     *
     * @param array{cursor?: string, pageSize?: int, siteId?: string} $params
     * @param RequestOptions $requestOptions
     * @return Collection<CustomDomain>
     */
    public function list(array $params = [], array $requestOptions = []): Collection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $page = $this->session->request('GET', $this->session->project('domains'), query: $api, options: $request);
        return $this->collection(Collection::class, CustomDomain::class, $page, fn (array $next) => $this->list($next, $requestOptions), $params);
    }

    /**
     * Yields every custom domain of the project, or a site's with `siteId`, fetching pages as needed.
     *
     * @param array{cursor?: string, pageSize?: int, siteId?: string} $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, CustomDomain>
     */
    public function each(array $params = [], array $requestOptions = []): \Generator
    {
        yield from $this->list($params, $requestOptions)->autoPagingIterator();
    }

    /**
     * Adds a custom domain from its `hostname` (a subdomain such as `images.example.com`), for the
     * project as a whole or for one site with `siteId`. Set `cloudinaryPaths` to also serve
     * Cloudinary-style delivery paths. The domain starts `pending-dns`: add its `verificationRecord`
     * and `dnsRecord` at your DNS provider.
     *
     * @param array{hostname: string, siteId?: null|string, cloudinaryPaths?: bool} $params
     * @param RequestOptions $requestOptions
     * @return CustomDomain
     */
    public function create(array $params, array $requestOptions = []): CustomDomain
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(CustomDomain::class, $this->session->request('POST', $this->session->project('domains'), body: (object) $api, options: $request));
    }

    /**
     * @param array{domainId: string} $params
     * @param RequestOptions $requestOptions
     * @return CustomDomain
     */
    public function retrieve(array $params, array $requestOptions = []): CustomDomain
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(CustomDomain::class, $this->session->request('GET', $this->path($api, 'domains', 'domainId'), options: $request));
    }

    /**
     * Changes a custom domain's site or `cloudinaryPaths`; fields left out stay. `siteId: null`
     * makes the domain the project's as a whole.
     *
     * @param array{domainId: string, siteId?: null|string, cloudinaryPaths?: bool} $params
     * @param RequestOptions $requestOptions
     * @return CustomDomain
     */
    public function update(array $params, array $requestOptions = []): CustomDomain
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->path($api, 'domains', 'domainId');
        return $this->model(CustomDomain::class, $this->session->request('PATCH', $path, body: (object) $api, options: $request));
    }

    /**
     * Removes a custom domain: it stops serving the project's assets, which stay.
     *
     * @param array{domainId: string} $params
     * @param RequestOptions $requestOptions
     */
    public function delete(array $params, array $requestOptions = []): void
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $this->session->request('DELETE', $this->path($api, 'domains', 'domainId'), options: $request);
    }
}
