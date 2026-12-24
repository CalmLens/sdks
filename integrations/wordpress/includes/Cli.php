<?php

namespace CalmLens\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Imports WordPress comments into CalmLens Comments.
 */
final class Cli
{
    /**
     * Sends the site's comments to CalmLens Comments, parents first: approved comments are
     * published, held ones arrive removed (a moderator can restore them), trashed ones as deleted
     * placeholders; spam is left out.
     *
     * Batches are 500 comments (50 when moderating). A batch that times out or meets a server
     * error is sent again at half the size, a few times. An import that stops carries on from its
     * last batch when run again. Comments imported before are skipped, so running it again after
     * it finishes picks up comments posted since.
     *
     * ## OPTIONS
     *
     * [--restart]
     * : Start from the first comment instead of carrying on.
     *
     * [--classify]
     * : Moderate each imported comment as an upload, billed as one. Without it, imported comments
     * keep their status.
     *
     * [--update]
     * : Apply comments' current text and status to those imported before (an edit, a comment since
     * held or trashed). It never brings back a comment that is down in CalmLens.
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
        if (!Settings::hasProject() || Settings::apiKey() === '') {
            \WP_CLI::error(__('Set the project ID and API key under Settings → CalmLens Comments first.', 'calmlens-comments'));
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
        $update = (bool) \WP_CLI\Utils\get_flag_value($assocArgs, 'update', false);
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
                $update,
            );
        } catch (ApiException $error) {
            \WP_CLI::error(sprintf(
                $error->isRetryable()
                    /* translators: 1: error code, 2: error message */
                    ? __('The import stopped (%1$s: %2$s). Run it again to carry on.', 'calmlens-comments')
                    /* translators: 1: error code, 2: error message */
                    : __('The import stopped (%1$s: %2$s). Fix that, then run it again to carry on.', 'calmlens-comments'),
                $error->errorCode,
                $error->getMessage(),
            ));
        }
        foreach ($state['failures'] as $failure) {
            \WP_CLI::warning(sprintf('%s: %s', $failure['id'], $failure['code']));
        }
        if ($state['shortened'] > 0) {
            \WP_CLI::warning(sprintf(
                /* translators: 1: comments, 2: comment IDs */
                __('Cut %1$d comments to the 5,000 characters a comment may have: %2$s', 'calmlens-comments'),
                $state['shortened'],
                implode(', ', $state['shortenedIds']),
            ));
        }
        \WP_CLI::success(sprintf(
            /* translators: 1: imported, 2: updated, 3: skipped, 4: failed */
            __('Imported %1$d comments, updated %2$d, skipped %3$d already there, %4$d failed.', 'calmlens-comments'),
            $state['imported'],
            $state['updated'],
            $state['skipped'],
            $state['failed'],
        ));
    }
}
