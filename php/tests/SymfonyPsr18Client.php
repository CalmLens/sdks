<?php

declare(strict_types=1);

namespace Symfony\Component\HttpClient;

use Psr\Http\Client\ClientInterface;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;

/**
 * Stands in for Symfony HttpClient's PSR-18 client when it isn't installed: like it, it follows
 * redirects (sending the same headers) until withOptions(['max_redirects' => 0]) turns them off.
 * It sends with Guzzle, so requests still go over real HTTP.
 */
final class Psr18Client implements ClientInterface
{
    private int $maxRedirects = 20;

    public function withOptions(array $options): static
    {
        $client = clone $this;
        $client->maxRedirects = $options['max_redirects'] ?? $this->maxRedirects;
        return $client;
    }

    public function sendRequest(RequestInterface $request): ResponseInterface
    {
        return (new \GuzzleHttp\Client())->send($request, [
            'http_errors' => false,
            'allow_redirects' => $this->maxRedirects > 0 ? ['max' => $this->maxRedirects, 'strict' => true] : false,
        ]);
    }
}
