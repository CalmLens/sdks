<?php

namespace Drupal\calmlens\Moderation;

use CalmLens\CalmLensException;
use CalmLens\ErrorCodes;
use CalmLens\Model\Asset;
use CalmLens\SdkErrorCodes;
use CalmLens\ServerClient;
use Psr\Log\LoggerInterface;

/**
 * Moderates content with CalmLens before it's published, and applies CalmLens's later decisions
 * (a reviewer's, or a media decision that arrives after the upload) to the content they're about.
 * Independent of Drupal: `EntityItem` adapts Drupal entities to `Moderated`.
 */
final class Moderator
{
    /**
     * @param \Closure(string, string, string): ?Moderated $load finds content by entity type, UUID
     *   and langcode, for later decisions.
     * @param array{age_restricted: string, on_error: string, media_wait_seconds: int|float} $settings
     */
    public function __construct(
        private readonly ServerClient $client,
        private readonly \Closure $load,
        private readonly array $settings,
        private readonly ?LoggerInterface $logger = null,
    ) {}

    /** The content's text fingerprint, or its file's, or '' when it has neither. */
    public static function fingerprint(Moderated $item): string
    {
        $file = $item->file();
        if ($file !== null) {
            return 'file-' . $file['uuid'];
        }
        $text = $item->text();
        return trim($text) === '' ? '' : ExternalId::textFingerprint($text);
    }

    /**
     * Called before content is saved. Content that is being published, and whose text or file
     * differs from what was published before, is moderated; content CalmLens doesn't allow (or
     * hasn't decided yet) is held. Returns the outcome, or null when nothing was moderated.
     */
    public function beforeSave(Moderated $item, ?Moderated $original): ?Outcome
    {
        if (!$item->isPublished()) {
            return null;
        }
        $fingerprint = self::fingerprint($item);
        if ($fingerprint === '') {
            return null;
        }
        if ($original !== null && $original->isPublished() && self::fingerprint($original) === $fingerprint) {
            return null;
        }
        $outcome = $this->moderate($item, $fingerprint);
        if ($outcome !== Outcome::Show) {
            $item->hold();
        }
        return $outcome;
    }

    /** CalmLens's outcome for this version of the content, reusing a decision it already has. */
    public function moderate(Moderated $item, string $fingerprint): Outcome
    {
        $externalId = (string) ExternalId::for($item, $fingerprint);
        try {
            $asset = $this->existing($externalId) ?? $this->submit($item, $externalId);
            return Outcome::of($asset, $this->settings['age_restricted']);
        } catch (CalmLensException $error) {
            if ($error->errorCode === ErrorCodes::ASSET_DUPLICATE_EXTERNAL_ID) {
                // Another request moderated the same version at the same moment.
                $asset = $this->existing($externalId);
                if ($asset !== null) {
                    return Outcome::of($asset, $this->settings['age_restricted']);
                }
            }
            $this->logger?->error('CalmLens could not moderate @label: @message', ['@label' => $item->label(), '@message' => $error->getMessage()]);
            return $this->settings['on_error'] === 'show' ? Outcome::Show : Outcome::Hold;
        }
    }

    private function existing(string $externalId): ?Asset
    {
        try {
            return $this->client->assets->retrieveByExternalId(['externalId' => $externalId]);
        } catch (CalmLensException $error) {
            if ($error->errorCode === ErrorCodes::ASSET_NOT_FOUND) {
                return null;
            }
            throw $error;
        }
    }

    private function submit(Moderated $item, string $externalId): Asset
    {
        $metadata = [['id' => 'drupal.entityType', 'value' => $item->entityTypeId()]];
        $file = $item->file();
        if ($file === null) {
            return $this->client->text->classify([
                'text' => $item->text(),
                'name' => $item->label(),
                'externalId' => $externalId,
                'metadata' => $metadata,
            ]);
        }
        $asset = $this->client->assets->create([
            'name' => $file['name'],
            'content' => ['data' => ($file['open'])(), 'type' => $file['type']],
            'externalId' => $externalId,
            'metadata' => $metadata,
        ]);
        try {
            return $this->client->assets->waitForDecision(['assetId' => $asset->id, 'timeout' => $this->settings['media_wait_seconds']]);
        } catch (CalmLensException $error) {
            if ($error->errorCode === SdkErrorCodes::TIMEOUT) {
                // Held for now; the decision arrives by webhook.
                return $asset;
            }
            throw $error;
        }
    }

    /**
     * Applies an asset's current decision to the content it moderated, while that content still
     * has the text or file CalmLens decided: held content is unpublished, and content CalmLens now
     * allows that isn't published is published. Returns what it did: `held`, `released` or `none`.
     */
    public function apply(Asset $asset): string
    {
        $id = ExternalId::parse($asset->externalId);
        if ($id === null) {
            return 'none';
        }
        $outcome = Outcome::of($asset, $this->settings['age_restricted']);
        if ($outcome === Outcome::Pending) {
            return 'none';
        }
        $item = ($this->load)($id->entityTypeId, $id->uuid, $id->langcode);
        if ($item === null || self::fingerprint($item) !== $id->fingerprint) {
            return 'none';
        }
        if ($outcome === Outcome::Hold && $item->isPublished()) {
            $item->hold(withdraw: true);
            $item->save();
            return 'held';
        }
        if ($outcome === Outcome::Show && !$item->isPublished()) {
            $item->release();
            $item->save();
            return 'released';
        }
        return 'none';
    }
}
