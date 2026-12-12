<?php

namespace Drupal\calmlens;

use CalmLens\ServerClient;
use Drupal\calmlens\Moderation\EntityItem;
use Drupal\calmlens\Moderation\Moderated;
use Drupal\calmlens\Moderation\Moderator;
use Drupal\comment\CommentInterface;
use Drupal\content_moderation\ModerationInformationInterface;
use Drupal\Core\Config\ConfigFactoryInterface;
use Drupal\Core\Entity\ContentEntityInterface;
use Drupal\Core\Entity\EntityInterface;
use Drupal\Core\Entity\EntityPublishedInterface;
use Drupal\Core\Entity\EntityRepositoryInterface;
use Drupal\Core\Logger\LoggerChannelInterface;
use Drupal\Core\Site\Settings;
use Drupal\media\MediaInterface;
use Drupal\node\NodeInterface;

/**
 * The module's settings and the CalmLens client and moderator built from them. The project ID
 * and choices are configuration; the API key and webhook secret are secrets, read from
 * settings.php (`$settings['calmlens_api_key']`, `$settings['calmlens_webhook_secret']`) or the
 * `CALMLENS_API_KEY` and `CALMLENS_WEBHOOK_SECRET` environment variables, so configuration
 * exports never carry them.
 */
class CalmLens
{
    public const DEFAULT_BASE_URL = 'https://api.calmlens.com/v1';

    private ?ServerClient $client = null;
    private ?Moderator $moderator = null;

    public function __construct(
        private readonly ConfigFactoryInterface $configFactory,
        private readonly EntityRepositoryInterface $entityRepository,
        private readonly LoggerChannelInterface $logger,
        private readonly ?ModerationInformationInterface $moderationInformation = null,
    ) {}

    public static function secret(string $name): string
    {
        $value = Settings::get('calmlens_' . $name);
        if (!is_string($value) || $value === '') {
            $value = getenv('CALMLENS_' . strtoupper($name));
        }
        return is_string($value) ? $value : '';
    }

    /** @return mixed a value of the `calmlens.settings` configuration */
    public function setting(string $key): mixed
    {
        return $this->configFactory->get('calmlens.settings')->get($key);
    }

    public function baseUrl(): string
    {
        $url = Settings::get('calmlens_base_url');
        return is_string($url) && $url !== '' ? $url : self::DEFAULT_BASE_URL;
    }

    /** The client, or null until an API key and project ID are set. */
    public function client(): ?ServerClient
    {
        $apiKey = self::secret('api_key');
        $projectId = (string) $this->setting('project_id');
        if ($apiKey === '' || $projectId === '') {
            return null;
        }
        return $this->client ??= new ServerClient($apiKey, $projectId, $this->baseUrl());
    }

    public function moderator(): ?Moderator
    {
        $client = $this->client();
        if ($client === null) {
            return null;
        }
        return $this->moderator ??= new Moderator($client, \Closure::fromCallable([$this, 'load']), [
            'age_restricted' => (string) ($this->setting('age_restricted') ?? 'hold'),
            'on_error' => (string) ($this->setting('on_error') ?? 'hold'),
            'media_wait_seconds' => (int) ($this->setting('media_wait_seconds') ?? 15),
        ], $this->logger);
    }

    /** Whether the settings moderate this entity: comments, or a chosen content or media type. */
    public function moderates(EntityInterface $entity): bool
    {
        if (!$entity instanceof ContentEntityInterface || !$entity instanceof EntityPublishedInterface) {
            return false;
        }
        return match (true) {
            $entity instanceof CommentInterface => (bool) $this->setting('comments'),
            $entity instanceof NodeInterface => in_array($entity->bundle(), (array) $this->setting('node_types'), true),
            $entity instanceof MediaInterface => in_array($entity->bundle(), (array) $this->setting('media_types'), true),
            default => false,
        };
    }

    public function item(ContentEntityInterface&EntityPublishedInterface $entity): EntityItem
    {
        return new EntityItem($entity, $this->moderationInformation, (string) ($this->setting('held_state') ?: 'draft'));
    }

    /** Finds moderated content for a later decision: the entity's translation in `langcode`. */
    public function load(string $entityTypeId, string $uuid, string $langcode): ?Moderated
    {
        $entity = $this->entityRepository->loadEntityByUuid($entityTypeId, $uuid);
        if (!$entity instanceof ContentEntityInterface || !$entity instanceof EntityPublishedInterface || !$this->moderates($entity)) {
            return null;
        }
        if ($langcode !== '' && $entity->hasTranslation($langcode)) {
            $entity = $entity->getTranslation($langcode);
        }
        return $this->item($entity);
    }
}
