<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\ProjectSettingsResource;

/**
 * The project's settings, with defaults filled in. `update` replaces them: settings left out
 * return to their defaults. `patch` changes only the settings it names, as a JSON merge patch.
 * Send the `revision` you read to refuse a change made since
 * (`project-settings/revision-conflict`). The settings share their revision with the metadata fields.
 *
 * @phpstan-import-type RequestOptions from Types
 */
final class ProjectSettings extends Resource
{
    protected const OPERATIONS = 'projectSettings';

    /**
     * The project's `revision` and `settings`.
     *
     * @param array{} $params
     * @param RequestOptions $requestOptions
     * @return ProjectSettingsResource
     */
    public function get(array $params = [], array $requestOptions = []): ProjectSettingsResource
    {
        [, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(ProjectSettingsResource::class, $this->session->request('GET', $this->session->project('settings'), options: $request));
    }

    /**
     * Replaces the project's `settings`, optionally at a `revision`. Switching on AI media search
     * takes the `searchIndexingBudgetUnits` you agree to spend indexing existing assets.
     *
     * @param array{
     *     revision?: int,
     *     settings: array{
     *         retainContent?: bool, blockUnmoderatedAssets?: bool,
     *         storeSensitiveMetadata?: bool, streamingEnabled?: bool, autoTaggingEnabled?: bool,
     *         aiMediaSearchEnabled?: bool, trashRetentionDays?: int,
     *         remoteUrlRule?: array{mode: 'allow'|'deny', domains: list<string>}|null,
     *         unsignedTransforms?: array{widths: list<int>, heights: list<int>},
     *         humanReview?: array{
     *             allowedSamplePercent?: int|float, restrictedSamplePercent?: int|float,
     *             uncertaintyMarginPercent?: int|float, reviewMissingEvidence?: bool,
     *         },
     *         authorRules?: array{
     *             enabled: bool, strikes: int, windowDays: int, status: 'watched'|'suspended',
     *             durationDays: int,
     *         },
     *         authorSignals?: array{
     *             velocity: array{
     *                 enabled: bool, uploads: int, windowMinutes: int, effect: 'strike'|'watch',
     *                 durationDays: int,
     *             },
     *             repetition: array{
     *                 enabled: bool, copies: int, windowHours: int, acrossAuthors: bool,
     *                 effect: 'strike'|'watch', durationDays: int,
     *             },
     *         },
     *     },
     *     searchIndexingBudgetUnits?: int|float,
     * } $params
     * @param RequestOptions $requestOptions
     * @return ProjectSettingsResource
     */
    public function update(array $params, array $requestOptions = []): ProjectSettingsResource
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        if (is_array($api['settings'] ?? null)) {
            $api['settings'] = (object) $api['settings'];
        }
        return $this->model(ProjectSettingsResource::class, $this->session->request('PUT', $this->session->project('settings'), body: (object) $api, options: $request));
    }

    /**
     * Changes only the `settings` it names, as a JSON merge patch (RFC 7396), optionally at a
     * `revision`: a setting left out keeps its value, a nested object such as `humanReview` or
     * `authorSignals`' `velocity` merges the same way, and `null` returns a setting to its default (a `remoteUrlRule` needs both its
     * `mode` and `domains`, so send the whole rule, or `null` to remove it). Switching on AI media search takes
     * the `searchIndexingBudgetUnits` you agree to spend indexing existing assets.
     *
     * @param array{
     *     revision?: int,
     *     settings: array{
     *         retainContent?: ?bool, blockUnmoderatedAssets?: ?bool,
     *         storeSensitiveMetadata?: ?bool, streamingEnabled?: ?bool, autoTaggingEnabled?: ?bool,
     *         aiMediaSearchEnabled?: ?bool, trashRetentionDays?: ?int,
     *         remoteUrlRule?: array{mode?: 'allow'|'deny'|null, domains?: list<string>|null}|null,
     *         unsignedTransforms?: array{widths?: list<int>|null, heights?: list<int>|null}|null,
     *         humanReview?: array{
     *             allowedSamplePercent?: int|float|null, restrictedSamplePercent?: int|float|null,
     *             uncertaintyMarginPercent?: int|float|null, reviewMissingEvidence?: ?bool,
     *         }|null,
     *         authorRules?: array{
     *             enabled?: ?bool, strikes?: ?int, windowDays?: ?int,
     *             status?: 'watched'|'suspended'|null, durationDays?: ?int,
     *         }|null,
     *         authorSignals?: array{
     *             velocity?: array{
     *                 enabled?: ?bool, uploads?: ?int, windowMinutes?: ?int,
     *                 effect?: 'strike'|'watch'|null, durationDays?: ?int,
     *             }|null,
     *             repetition?: array{
     *                 enabled?: ?bool, copies?: ?int, windowHours?: ?int, acrossAuthors?: ?bool,
     *                 effect?: 'strike'|'watch'|null, durationDays?: ?int,
     *             }|null,
     *         }|null,
     *     },
     *     searchIndexingBudgetUnits?: int|float,
     * } $params
     * @param RequestOptions $requestOptions
     * @return ProjectSettingsResource
     */
    public function patch(array $params, array $requestOptions = []): ProjectSettingsResource
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        if (is_array($api['settings'] ?? null)) {
            $settings = $api['settings'];
            if (is_array($settings['authorSignals'] ?? null)) {
                foreach (['velocity', 'repetition'] as $signal) {
                    if (is_array($settings['authorSignals'][$signal] ?? null)) {
                        $settings['authorSignals'][$signal] = (object) $settings['authorSignals'][$signal];
                    }
                }
            }
            foreach (['humanReview', 'unsignedTransforms', 'authorRules', 'authorSignals'] as $nested) {
                if (is_array($settings[$nested] ?? null)) {
                    $settings[$nested] = (object) $settings[$nested];
                }
            }
            $api['settings'] = (object) $settings;
        }
        return $this->model(ProjectSettingsResource::class, $this->session->request('PATCH', $this->session->project('settings'), body: (object) $api, options: $request));
    }
}
