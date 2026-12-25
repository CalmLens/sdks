<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Internal\ClientTokenSigner;
use CalmLens\Internal\Values;
use CalmLens\Model\ClientToken;

/**
 * Signs unified `clct_…` client tokens on your server for browser and native widgets (`read`,
 * `upload`, `author`). Signing happens locally with your API key: it makes no request.
 */
final class ClientTokens
{
    public const PREFIX = 'clct_';
    public const SIGNING_CONTEXT = 'calmlens-client-token:v1:';
    /** Token lifetime in seconds when `expiresIn` is omitted. */
    public const DEFAULT_EXPIRES_IN = 600;
    /** The longest token lifetime, in seconds: a longer one is refused. */
    public const MAX_EXPIRES_IN = 3600;

    public function __construct(#[\SensitiveParameter] private string $apiKey, private string $projectId) {}
    public function __debugInfo(): array { return ['apiKey' => '[REDACTED]']; }

    /**
     * Signs a client token (`clct_…`) scoped to `read`, `upload`, and/or `author` for this project.
     * `read.accept` limits reading to comma-separated file types, such as `image,video/mp4,.pdf`.
     * An author's `ageConfirmed` says your server has confirmed that they are an adult: in a private
     * thread, an adult's age-restricted message reaches the other members covered instead of being
     * removed, and only members who are confirmed adults can open it.
     *
     * @param array{
     *     read?: bool|array{folderId?: ?string, accept?: ?string},
     *     upload?: array{uploaderId: string, singleUse?: ?bool, externalId?: ?string, parentId?: ?string},
     *     author?: array{id: string, name?: ?string, avatarUrl?: ?string, email?: ?string, ageConfirmed?: bool},
     *     expiresIn?: int,
     * } $params
     */
    public function sign(array $params): ClientToken
    {
        Values::knownOptions($params, 'clientTokens.sign');
        return ClientTokenSigner::sign(
            $this->apiKey,
            ['projectId' => $this->projectId] + $params,
            (int) floor(microtime(true) * 1000),
            Values::uuid(),
        );
    }
}
