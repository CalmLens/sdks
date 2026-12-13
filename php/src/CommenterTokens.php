<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Internal\CommenterTokenSigner;
use CalmLens\Model\CommenterToken;

/**
 * Signs commenter tokens on your server, so CalmLens Comments signs your signed-in user in
 * without a second account. Signing happens locally with your API key: it makes no request.
 */
final class CommenterTokens
{
    public const PREFIX = 'clct_';
    public const SIGNING_CONTEXT = 'calmlens-commenter-token:v1:';
    /** Token lifetime in seconds when `expiresInSeconds` is omitted. */
    public const DEFAULT_EXPIRES_IN = 600;
    /** The longest token lifetime, in seconds: a longer one is refused. */
    public const MAX_EXPIRES_IN = 3600;

    public function __construct(#[\SensitiveParameter] private string $apiKey, private string $projectId) {}
    public function __debugInfo(): array { return ['apiKey' => '[REDACTED]']; }

    /**
     * Signs a token for `user` (your user's `id`, the `name` readers see, and an optional
     * `avatarUrl` and `email` for reply emails) on the project, lasting `expiresInSeconds`
     * (1 to 3600, 600 by default). Give `token` to the comments widget
     * on your page; `expiresAt` is Unix milliseconds. CalmLens imports the `avatarUrl` picture
     * once per URL, moderates it and serves it from its CDN; a picture the commenter uploaded
     * themselves takes precedence.
     *
     * @param array{
     *     user: array{id: string, name: string, avatarUrl?: ?string, email?: ?string},
     *     expiresInSeconds?: int,
     * } $params
     */
    public function sign(array $params): CommenterToken
    {
        \CalmLens\Internal\Values::knownOptions($params, 'commenterTokens.sign');
        return CommenterTokenSigner::sign($this->apiKey, ['projectId' => $this->projectId] + $params, (int) floor(microtime(true) * 1000));
    }
}
