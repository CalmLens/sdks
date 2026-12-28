<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Internal\ClientTokenSigner;
use CalmLens\Internal\Values;
use CalmLens\Model\ClientToken;

/**
 * Signs unified `clct_…` client tokens on your server for browser and native widgets (`read`,
 * `upload`, `author`). Signing happens locally with your API key: it makes no request.
 *
 * @phpstan-import-type MetadataValue from Types
 * @phpstan-import-type ProcessingOptionsParams from Types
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
     * An upload token can fix its asset's `name`, `visibility`, `metadata` (by field ID, at most 100
     * fields and 8,192 bytes as JSON; whoever holds the token can read it) and `tags` (at most 100),
     * whatever the app sends, and its `processingOptions` override the uploader's. `policyId` is the
     * moderation policy for the upload, instead of the uploader's and the project's. `maxSizeInBytes` and
     * `allowedContentTypes` (1 to 20 file types, such as `image` or `image/jpeg`) limit it further than
     * the uploader does.
     *
     * `skipHumanCheck` lets uploads with the token, and posts by the author it signs in, skip the
     * project's human check. For automated tests only: never set it on tokens for real visitors.
     *
     * `update` allows renaming the files `read` lists and changing their alt text, and `delete` deleting
     * them: the API key needs `assets:update` and `assets:delete`. With `includeUnavailable`, `read` also
     * lists files that are still being checked or unavailable, with their status but without a preview.
     *
     * @param array{
     *     read?: bool|array{folderId?: ?string, accept?: ?string, includeUnavailable?: ?bool},
     *     upload?: array{uploaderId: string, singleUse?: ?bool, externalId?: ?string, parentId?: ?string,
     *         name?: ?string, visibility?: 'public'|'private'|null, processingOptions?: ProcessingOptionsParams|null,
     *         maxSizeInBytes?: ?int, allowedContentTypes?: list<string>|null, metadata?: array<string, MetadataValue>|null,
     *         tags?: list<string>|null, policyId?: ?string},
     *     author?: array{id: string, name?: ?string, avatarUrl?: ?string, email?: ?string, ageConfirmed?: bool},
     *     expiresIn?: int,
     *     skipHumanCheck?: bool,
     *     update?: bool,
     *     delete?: bool,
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
