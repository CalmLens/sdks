<?php

namespace Drupal\calmlens\Moderation;

use Drupal\Component\Utility\Html;
use Drupal\content_moderation\ContentModerationState;
use Drupal\content_moderation\ModerationInformationInterface;
use Drupal\Core\Entity\ContentEntityInterface;
use Drupal\Core\Entity\EntityPublishedInterface;
use Drupal\file\Entity\File;
use Drupal\file\FileInterface;
use Drupal\media\MediaInterface;
use Drupal\workflows\WorkflowTypeInterface;

/**
 * A comment, node or media item as `Moderated` content. Under a content moderation workflow,
 * holding an edit moves it to the configured held state (`draft` by default), withdrawing published
 * content moves it to an unpublished default-revision state (such as `archived`), and releasing
 * moves it to `published`; without a workflow they unpublish and publish the entity.
 */
final class EntityItem implements Moderated
{
    /** Field types whose values readers see as text. */
    private const TEXT_FIELD_TYPES = ['string', 'string_long', 'text', 'text_long', 'text_with_summary'];

    public function __construct(
        private readonly ContentEntityInterface&EntityPublishedInterface $entity,
        private readonly ?ModerationInformationInterface $moderation,
        private readonly string $heldState,
    ) {}

    public function entity(): ContentEntityInterface&EntityPublishedInterface
    {
        return $this->entity;
    }

    public function entityTypeId(): string
    {
        return $this->entity->getEntityTypeId();
    }

    public function uuid(): string
    {
        return (string) $this->entity->uuid();
    }

    public function langcode(): string
    {
        return $this->entity->language()->getId();
    }

    public function label(): string
    {
        $id = $this->entity->id();
        return $this->entityTypeId() . ' ' . ($id === null ? $this->uuid() : (string) $id);
    }

    /**
     * The entity's label (a node's title, a comment's subject, a media item's name) and its
     * text fields, each on its own line, as plain text. Base fields other than the label, such as
     * a comment's host name or a node's revision log, aren't shown to readers and are left out.
     */
    public function text(): string
    {
        $lines = [];
        $labelKey = $this->entity->getEntityType()->getKey('label');
        foreach ($this->entity->getFieldDefinitions() as $name => $definition) {
            $isLabel = $name === $labelKey;
            if (!in_array($definition->getType(), self::TEXT_FIELD_TYPES, true)
                || (!$isLabel && $definition->getFieldStorageDefinition()->isBaseField())) {
                continue;
            }
            foreach ($this->entity->get($name)->getValue() as $values) {
                foreach (['value', 'summary'] as $property) {
                    $value = $values[$property] ?? null;
                    if (is_string($value)) {
                        $text = trim(Html::decodeEntities(strip_tags($value)));
                        if ($text !== '') {
                            $lines[] = $text;
                        }
                    }
                }
            }
        }
        return implode("\n", $lines);
    }

    public function file(): ?array
    {
        if (!$this->entity instanceof MediaInterface) {
            return null;
        }
        $fileId = $this->entity->getSource()->getSourceFieldValue($this->entity);
        $file = is_scalar($fileId) && $fileId !== '' ? File::load($fileId) : null;
        if (!$file instanceof FileInterface) {
            // Remote media, such as an oEmbed video, has no file here to moderate.
            return null;
        }
        $uri = (string) $file->getFileUri();
        return [
            'uuid' => (string) $file->uuid(),
            'name' => (string) $file->getFilename(),
            'type' => (string) $file->getMimeType(),
            // Through the stream wrapper, so remote storage such as S3 works too.
            'open' => static fn () => fopen($uri, 'rb'),
        ];
    }

    private function workflowStates(): ?WorkflowTypeInterface
    {
        if ($this->moderation === null || !$this->moderation->isModeratedEntity($this->entity)) {
            return null;
        }
        return $this->moderation->getWorkflowForEntity($this->entity)?->getTypePlugin();
    }

    public function isPublished(): bool
    {
        $states = $this->workflowStates();
        if ($states !== null) {
            // The workflow sets the published flag from the state later in the save.
            $state = (string) $this->entity->get('moderation_state')->value;
            $current = $states->hasState($state) ? $states->getState($state) : null;
            return $current instanceof ContentModerationState && $current->isPublishedState();
        }
        return $this->entity->isPublished();
    }

    public function hold(bool $withdraw = false): void
    {
        $states = $this->workflowStates();
        if ($states !== null) {
            // An edit held in a draft state leaves the published revision as it was. Published
            // content that must come down needs an unpublished state that is the default
            // revision, such as the editorial workflow's `archived`.
            $state = $withdraw ? $this->withdrawnState($states) : $this->heldState;
            if ($state !== null && $states->hasState($state)) {
                $this->entity->set('moderation_state', $state);
                return;
            }
        }
        $this->entity->setUnpublished();
    }

    private function withdrawnState(WorkflowTypeInterface $states): ?string
    {
        foreach ($states->getStates() as $id => $state) {
            if ($state instanceof ContentModerationState && !$state->isPublishedState() && $state->isDefaultRevisionState()) {
                return (string) $id;
            }
        }
        return null;
    }

    public function release(): void
    {
        $states = $this->workflowStates();
        if ($states !== null && $states->hasState('published')) {
            $this->entity->set('moderation_state', 'published');
            return;
        }
        $this->entity->setPublished();
    }

    public function save(): void
    {
        $this->entity->save();
    }
}
