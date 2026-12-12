<?php

namespace Drupal\calmlens\Hook;

use Drupal\calmlens\CalmLens;
use Drupal\calmlens\Moderation\Outcome;
use Drupal\Core\Entity\ContentEntityInterface;
use Drupal\Core\Entity\EntityInterface;
use Drupal\Core\Entity\EntityPublishedInterface;
use Drupal\Core\Hook\Attribute\Hook;
use Drupal\Core\Messenger\MessengerInterface;
use Drupal\Core\StringTranslation\StringTranslationTrait;

/** Moderates comments, nodes and media as they're saved. */
class CalmLensHooks
{
    use StringTranslationTrait;

    public function __construct(
        private readonly CalmLens $calmLens,
        private readonly MessengerInterface $messenger,
    ) {}

    #[Hook('entity_presave')]
    public function entityPresave(EntityInterface $entity): void
    {
        if (!$this->calmLens->moderates($entity) || !$entity instanceof ContentEntityInterface || !$entity instanceof EntityPublishedInterface) {
            return;
        }
        $moderator = $this->calmLens->moderator();
        if ($moderator === null) {
            return;
        }
        $original = $entity->isNew() ? null : $entity->getOriginal();
        if ($original instanceof ContentEntityInterface && $original->hasTranslation($entity->language()->getId())) {
            $original = $original->getTranslation($entity->language()->getId());
        }
        $outcome = $moderator->beforeSave(
            $this->calmLens->item($entity),
            $original instanceof EntityPublishedInterface ? $this->calmLens->item($original) : null,
        );
        if ($outcome === Outcome::Hold) {
            $this->messenger->addWarning($this->t('CalmLens held this content for review, so it was saved but not published.'));
        } elseif ($outcome === Outcome::Pending) {
            $this->messenger->addStatus($this->t('CalmLens is still checking this media. It will be published once it is allowed.'));
        }
    }
}
