<?php

namespace Drupal\calmlens\Plugin\Field\FieldFormatter;

use Drupal\calmlens\CalmLens;
use Drupal\calmlens\CommentsElement;
use Drupal\Core\Field\Attribute\FieldFormatter;
use Drupal\Core\Field\FieldItemListInterface;
use Drupal\Core\Field\FormatterBase;
use Drupal\Core\StringTranslation\TranslatableMarkup;

/**
 * Shows CalmLens Comments in place of Drupal's comments and comment form, signing in the Drupal
 * user who views it. Choose it for a comment field under Manage display.
 */
#[FieldFormatter(
    id: 'calmlens_comments',
    label: new TranslatableMarkup('CalmLens Comments'),
    field_types: ['comment'],
)]
class CalmLensCommentsFormatter extends FormatterBase
{
    public function viewElements(FieldItemListInterface $items, $langcode): array
    {
        /** @var CalmLens $calmLens */
        $calmLens = \Drupal::service(CalmLens::class);
        $project = (string) $calmLens->setting('project_id');
        $entity = $items->getEntity();
        if ($project === '' || $entity->isNew() || !$entity->access('view')) {
            return [];
        }
        $account = \Drupal::currentUser();
        $client = $calmLens->client();
        $user = $account->isAuthenticated()
            ? ['id' => $account->id(), 'name' => (string) $account->getDisplayName(), 'email' => $account->getEmail()]
            : null;
        $attributes = CommentsElement::attributes(
            $project,
            CommentsElement::threadId($entity->getEntityTypeId(), (string) $entity->id()),
            $entity->toUrl('canonical', ['absolute' => TRUE])->toString(),
            (string) $entity->label(),
            $user,
            $client?->commenterTokens,
            $calmLens->baseUrl(),
        );
        return [[
            '#type' => 'html_tag',
            '#tag' => 'calmlens-comments',
            '#attributes' => $attributes,
            '#attached' => ['library' => ['calmlens/comments']],
            // A signed-in user's element carries their own token, so it's cached per user and for
            // less than the token lasts.
            '#cache' => [
                'contexts' => ['user'],
                'tags' => ['config:calmlens.settings'],
                'max-age' => $user === null ? -1 : CommentsElement::TOKEN_SECONDS / 2,
            ],
        ]];
    }
}
