<?php

declare(strict_types=1);

namespace CalmLens\Forum;

/** An add-on's settings, as the forum's admin screen stores them. */
final class Settings
{
    public function __construct(
        #[\SensitiveParameter] public readonly string $apiKey = '',
        public readonly string $projectId = '',
        public readonly string $siteId = '',
        #[\SensitiveParameter] public readonly string $webhookSecret = '',
        public readonly bool $checkImages = true,
        public readonly bool $holdUndecided = false,
        public readonly ?string $apiUrl = null,
    ) {}

    public function isConfigured(): bool
    {
        return $this->apiKey !== '' && $this->projectId !== '';
    }
}
