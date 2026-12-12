<?php

namespace Drupal\calmlens\Form;

use Drupal\calmlens\CalmLens;
use Drupal\Core\Entity\EntityTypeBundleInfoInterface;
use Drupal\Core\Extension\ModuleHandlerInterface;
use Drupal\Core\Form\ConfigFormBase;
use Drupal\Core\Form\FormStateInterface;
use Drupal\Core\Url;

/** The settings page: the project, what to moderate, and the comments site. */
class SettingsForm extends ConfigFormBase
{
    protected function getEditableConfigNames(): array
    {
        return ['calmlens.settings'];
    }

    public function getFormId(): string
    {
        return 'calmlens_settings';
    }

    private function bundles(string $entityTypeId): array
    {
        /** @var EntityTypeBundleInfoInterface $info */
        $info = \Drupal::service('entity_type.bundle.info');
        return array_map(static fn (array $bundle): string => (string) $bundle['label'], $info->getBundleInfo($entityTypeId));
    }

    public function buildForm(array $form, FormStateInterface $form_state): array
    {
        $config = $this->config('calmlens.settings');
        /** @var ModuleHandlerInterface $modules */
        $modules = \Drupal::service('module_handler');
        $hasKey = CalmLens::secret('api_key') !== '';
        $hasSecret = CalmLens::secret('webhook_secret') !== '';

        $form['secrets'] = [
            '#type' => 'item',
            '#title' => $this->t('API key and webhook secret'),
            '#markup' => $this->t('Set them in settings.php as <code>$settings[\'calmlens_api_key\']</code> and <code>$settings[\'calmlens_webhook_secret\']</code>, or as the CALMLENS_API_KEY and CALMLENS_WEBHOOK_SECRET environment variables, so configuration exports never hold them. API key: @key. Webhook secret: @secret. Point the CalmLens webhook connector at @url.', [
                '@key' => $hasKey ? $this->t('set') : $this->t('not set'),
                '@secret' => $hasSecret ? $this->t('set') : $this->t('not set'),
                '@url' => Url::fromRoute('calmlens.webhook', [], ['absolute' => TRUE])->toString(),
            ]),
        ];
        $form['project_id'] = [
            '#type' => 'textfield',
            '#title' => $this->t('Project ID'),
            '#description' => $this->t('Shown with your API keys under Developer → API Keys in the CalmLens portal.'),
            '#default_value' => $config->get('project_id'),
        ];
        $form['moderate'] = ['#type' => 'details', '#title' => $this->t('What CalmLens moderates'), '#open' => TRUE];
        if ($modules->moduleExists('comment')) {
            $form['moderate']['comments'] = [
                '#type' => 'checkbox',
                '#title' => $this->t('Comments'),
                '#description' => $this->t('Comments CalmLens holds wait in the unapproved comments queue.'),
                '#default_value' => $config->get('comments'),
            ];
        }
        if ($modules->moduleExists('node')) {
            $form['moderate']['node_types'] = [
                '#type' => 'checkboxes',
                '#title' => $this->t('Content types'),
                '#options' => $this->bundles('node'),
                '#default_value' => (array) $config->get('node_types'),
            ];
        }
        if ($modules->moduleExists('media')) {
            $form['moderate']['media_types'] = [
                '#type' => 'checkboxes',
                '#title' => $this->t('Media types'),
                '#description' => $this->t('Files are sent to CalmLens; media is held until CalmLens allows it.'),
                '#options' => $this->bundles('media'),
                '#default_value' => (array) $config->get('media_types'),
            ];
        }
        $form['moderate']['age_restricted'] = [
            '#type' => 'radios',
            '#title' => $this->t('Age-restricted content'),
            '#options' => ['hold' => $this->t('Hold it'), 'show' => $this->t('Publish it')],
            '#default_value' => $config->get('age_restricted'),
        ];
        $form['moderate']['on_error'] = [
            '#type' => 'radios',
            '#title' => $this->t('When CalmLens can’t be reached'),
            '#options' => ['hold' => $this->t('Hold the content'), 'show' => $this->t('Publish it unmoderated')],
            '#default_value' => $config->get('on_error'),
        ];
        if ($modules->moduleExists('content_moderation')) {
            $form['moderate']['held_state'] = [
                '#type' => 'textfield',
                '#title' => $this->t('Workflow state for held edits'),
                '#description' => $this->t('For content under a content moderation workflow, the state an edit CalmLens holds is saved in, such as draft.'),
                '#default_value' => $config->get('held_state'),
            ];
        }
        $form['comments_site'] = [
            '#type' => 'textfield',
            '#title' => $this->t('CalmLens Comments site ID'),
            '#description' => $this->t('To show CalmLens Comments, choose the CalmLens Comments display for a comment field under Manage display. Find the site ID under Comments → Sites in the CalmLens portal.'),
            '#default_value' => $config->get('comments_site'),
        ];
        return parent::buildForm($form, $form_state);
    }

    public function validateForm(array &$form, FormStateInterface $form_state): void
    {
        $site = trim((string) $form_state->getValue('comments_site'));
        if ($site !== '' && preg_match('/^site_[A-Za-z0-9]{1,64}$/', $site) !== 1) {
            $form_state->setErrorByName('comments_site', $this->t('A site ID looks like site_ followed by letters and numbers.'));
        }
        parent::validateForm($form, $form_state);
    }

    public function submitForm(array &$form, FormStateInterface $form_state): void
    {
        $checked = static fn (mixed $values): array => array_values(array_filter((array) $values, 'is_string'));
        $this->config('calmlens.settings')
            ->set('project_id', trim((string) $form_state->getValue('project_id')))
            ->set('comments', (bool) $form_state->getValue('comments'))
            ->set('node_types', $checked($form_state->getValue('node_types')))
            ->set('media_types', $checked($form_state->getValue('media_types')))
            ->set('age_restricted', (string) $form_state->getValue('age_restricted'))
            ->set('on_error', (string) $form_state->getValue('on_error'))
            ->set('held_state', trim((string) ($form_state->getValue('held_state') ?? 'draft')) ?: 'draft')
            ->set('comments_site', trim((string) $form_state->getValue('comments_site')))
            ->save();
        parent::submitForm($form, $form_state);
    }
}
