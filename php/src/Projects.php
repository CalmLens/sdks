<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Model\DiscussionImportResult;

/**
 * Discussion imports.
 *
 * @phpstan-import-type RequestOptions from Types
 * @phpstan-import-type DiscussionImportLineParams from Types
 */
final class Projects extends Resource
{
    protected const OPERATIONS = 'projects';

    /**
     * Imports up to 1,000 `posts` from another discussion system, parents before their replies.
     * Posts imported before are skipped, so a failed import can be sent again, or corrected with
     * `update`, which applies their text and status again (an import never brings back a post
     * that is down).
     *
     * @param array{posts: list<DiscussionImportLineParams>, classify?: bool, update?: bool} $params
     * @param RequestOptions $requestOptions
     * @return DiscussionImportResult
     */
    public function importDiscussions(array $params, array $requestOptions = []): DiscussionImportResult
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        $path = $this->session->project('discussion-imports');
        return $this->model(DiscussionImportResult::class, $this->session->request('POST', $path, body: (object) $api, options: $request));
    }

}
