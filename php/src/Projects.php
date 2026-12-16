<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\ProjectSettingsResource;
use CalmLens\Model\ProjectUsage;

/**
 * The project's settings, with defaults filled in. `replaceSettings` replaces them: settings left
 * out return to their defaults. `updateSettings` changes only the settings it names, as a JSON merge
 * patch. Send the `revision` you read to refuse a change made since
 * (`project-settings/revision-conflict`). The settings share their revision with the metadata fields.
 *
 * @phpstan-import-type DiscussionSettingsParams from Types
 * @phpstan-import-type DiscussionSettingsPatchParams from Types
 * @phpstan-import-type RequestOptions from Types
 * @phpstan-import-type SiteThemeParams from Types
 * @phpstan-import-type SiteThemePatchParams from Types
 * @phpstan-import-type StreamMaxResolution from Types
 */
final class Projects extends Resource
{
    protected const OPERATIONS = 'projects';

    /**
     * The project's `revision`, `settings`, `avatarUploaderId` and `attachmentUploaderId`.
     *
     * @param array{} $params
     * @param RequestOptions $requestOptions
     * @return ProjectSettingsResource
     */
    public function retrieveSettings(array $params = [], array $requestOptions = []): ProjectSettingsResource
    {
        [, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(ProjectSettingsResource::class, $this->session->request('GET', $this->session->project('settings'), options: $request));
    }

    /**
     * Get the project's usage totals and daily counts for the current billing period (`month`) or
     * the past year (`year`).
     *
     * @param array{period?: 'month'|'year'} $params
     * @param RequestOptions $requestOptions
     * @return ProjectUsage
     */
    public function retrieveUsage(array $params = [], array $requestOptions = []): ProjectUsage
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(ProjectUsage::class, $this->session->request('GET', $this->session->project('usage'), query: $api, options: $request));
    }

    /**
     * Replaces the project's `settings`, optionally at a `revision`. Switching on AI media search
     * takes the `searchIndexingBudgetUnits` you agree to spend indexing existing assets.
     *
     * @param array{
     *     revision?: int,
     *     settings: array{
     *         retainContent?: bool, blockUnmoderatedAssets?: bool,
     *         storeSensitiveMetadata?: bool, streamingEnabled?: bool,
     *         streamingMaxResolution?: StreamMaxResolution, autoTaggingEnabled?: bool,
     *         aiMediaSearchEnabled?: bool, trashRetentionDays?: int,
     *         origins?: list<string>, defaultFolderId?: ?string,
     *         remoteUrlRule?: array{mode: 'allow'|'deny', domains: list<string>}|null,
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
     *         humanCheck?: 'off'|'invisible'|'always',
     *         nativeApps?: bool,
     *         allowUploadsFromAnyOrigin?: bool,
     *         discussions?: DiscussionSettingsParams,
     *         theme?: SiteThemeParams,
     *     },
     *     searchIndexingBudgetUnits?: int|float,
     * } $params
     * @param RequestOptions $requestOptions
     * @return ProjectSettingsResource
     */
    public function replaceSettings(array $params, array $requestOptions = []): ProjectSettingsResource
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(ProjectSettingsResource::class, $this->session->request('PUT', $this->session->project('settings'), body: self::settingsBody($api), options: $request));
    }

    /**
     * Changes only the `settings` it names, as a JSON merge patch (RFC 7396), optionally at a
     * `revision`: a setting left out keeps its value, nested objects such as `humanReview`,
     * `authorSignals`' `velocity`, `discussions` and `theme` merge the same way, and `null` returns a
     * setting to its default (a `remoteUrlRule` needs both its `mode` and `domains`, so send the whole
     * rule, or `null` to remove it). Switching on AI media search takes the `searchIndexingBudgetUnits`
     * you agree to spend indexing existing assets.
     *
     * @param array{
     *     revision?: int,
     *     settings: array{
     *         retainContent?: ?bool, blockUnmoderatedAssets?: ?bool,
     *         storeSensitiveMetadata?: ?bool, streamingEnabled?: ?bool,
     *         streamingMaxResolution?: ?StreamMaxResolution, autoTaggingEnabled?: ?bool,
     *         aiMediaSearchEnabled?: ?bool, trashRetentionDays?: ?int,
     *         origins?: list<string>|null, defaultFolderId?: ?string,
     *         remoteUrlRule?: array{mode?: 'allow'|'deny'|null, domains?: list<string>|null}|null,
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
     *         humanCheck?: 'off'|'invisible'|'always'|null,
     *         nativeApps?: ?bool,
     *         allowUploadsFromAnyOrigin?: ?bool,
     *         discussions?: ?DiscussionSettingsPatchParams,
     *         theme?: ?SiteThemePatchParams,
     *     },
     *     searchIndexingBudgetUnits?: int|float,
     * } $params
     * @param RequestOptions $requestOptions
     * @return ProjectSettingsResource
     */
    public function updateSettings(array $params, array $requestOptions = []): ProjectSettingsResource
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        return $this->model(ProjectSettingsResource::class, $this->session->request('PATCH', $this->session->project('settings'), body: self::settingsBody($api), options: $request));
    }

    /** @param array<string, mixed> $api */
    private static function settingsBody(array $api): object
    {
        if (is_array($api['settings'] ?? null)) {
            $settings = $api['settings'];
            foreach (['authorSignals' => ['velocity', 'repetition'], 'discussions' => ['signIn'], 'theme' => ['light', 'dark']] as $parent => $children) {
                if (is_array($settings[$parent] ?? null)) {
                    foreach ($children as $child) {
                        if (is_array($settings[$parent][$child] ?? null)) {
                            $settings[$parent][$child] = (object) $settings[$parent][$child];
                        }
                    }
                }
            }
            foreach (['remoteUrlRule', 'humanReview', 'authorRules', 'authorSignals', 'discussions', 'theme'] as $nested) {
                if (is_array($settings[$nested] ?? null)) {
                    $settings[$nested] = (object) $settings[$nested];
                }
            }
            $api['settings'] = (object) $settings;
        }
        return (object) $api;
    }
}
