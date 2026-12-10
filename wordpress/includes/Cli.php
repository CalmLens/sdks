<?php

namespace CalmLens\WordPress;

/**
 * Imports WordPress comments into CalmLens Comments.
 */
final class Cli
{
    /**
     * Sends the site's approved comments to CalmLens Comments, 1,000 at a time, parents first.
     *
     * An import that stops carries on from its last batch when run again. Comments imported before
     * are skipped, so running it again after it finishes picks up comments posted since.
     *
     * ## OPTIONS
     *
     * [--restart]
     * : Start from the first comment instead of carrying on.
     *
     * [--classify]
     * : Moderate each imported comment as an upload, billed as one. Without it, imported comments are
     * published as they are.
     *
     * ## EXAMPLES
     *
     *     wp calmlens-comments import
     *
     * @param list<string> $args
     * @param array<string, string|bool> $assocArgs
     */
    public function import(array $args, array $assocArgs): void
    {
        if (!Settings::hasSite() || Settings::apiKey() === '') {
            \WP_CLI::error(__('Set the site ID and API key under Settings → CalmLens Comments first.', 'calmlens-comments'));
        }
        $importer = Plugin::importer();
        if (\WP_CLI\Utils\get_flag_value($assocArgs, 'restart', false)) {
            $importer->restart();
        }
        $state = $importer->state();
        if ($state !== null && $state['status'] === 'running') {
            /* translators: %d: comments already sent */
            \WP_CLI::log(sprintf(__('Carrying on after %d comments.', 'calmlens-comments'), $state['offset']));
        }
        try {
            $state = $importer->run(
                (bool) \WP_CLI\Utils\get_flag_value($assocArgs, 'classify', false),
                static function (array $state): void {
                    \WP_CLI::log(sprintf(
                        /* translators: 1: comments sent, 2: comments to send */
                        __('Sent %1$d of %2$d comments.', 'calmlens-comments'),
                        $state['offset'],
                        count($state['ids']),
                    ));
                },
            );
        } catch (ApiException $error) {
            \WP_CLI::error(sprintf(
                /* translators: 1: error code, 2: error message */
                __('The import stopped (%1$s: %2$s). Run it again to carry on.', 'calmlens-comments'),
                $error->errorCode,
                $error->getMessage(),
            ));
        }
        foreach ($state['failures'] as $failure) {
            \WP_CLI::warning(sprintf('%s: %s', $failure['id'], $failure['code']));
        }
        \WP_CLI::success(sprintf(
            /* translators: 1: imported, 2: skipped, 3: failed */
            __('Imported %1$d comments, skipped %2$d imported before, %3$d failed.', 'calmlens-comments'),
            $state['imported'],
            $state['skipped'],
            $state['failed'],
        ));
    }
}
