<?php

declare(strict_types=1);

namespace CalmLens;

use CalmLens\Internal\Session;
use CalmLens\Internal\Values;
use CalmLens\Model\Asset;
use CalmLens\Model\Event;
use CalmLens\Model\EventCollection;
use CalmLens\Model\EventResource;

/**
 * @phpstan-import-type EventType from Types
 * @phpstan-import-type RequestOptions from Types
 */
final class Events extends Resource
{
    protected const OPERATIONS = 'events';

    /** @internal */
    public function __construct(Session $session, private readonly Assets $assets)
    {
        parent::__construct($session);
    }

    /**
     * One page of events after `cursor` (a previous page's `nextCursor`), oldest first, with
     * `pageSize` 1 to 100 (50 by default). Without `cursor` or `since`, the feed starts from the
     * beginning (`since = 0`). `excludedTypes` lists the event types the feed never includes, because the API key
     * lacks the permission to see them. `types` (a list of event types, such as `asset.blocked`)
     * and `assetId` narrow the feed to those types or one asset's events; a cursor belongs to the
     * filters it was issued with, so pass the same ones with each `cursor`. `since` (Unix
     * milliseconds, 0 or more) starts the feed at a time instead: the first page holds the events
     * from then on, and later pages follow its `nextCursor` alone. Send it without `cursor`; the API
     * refuses both (`validation/invalid-request`).
     *
     * @param array{
     *     cursor?: string, since?: int, pageSize?: int, types?: list<EventType>, assetId?: string,
     * } $params
     * @param RequestOptions $requestOptions
     * @return EventCollection
     */
    public function list(array $params = [], array $requestOptions = []): EventCollection
    {
        [$api, $request] = $this->split($params, __FUNCTION__, $requestOptions);
        if (array_key_exists('types', $api)) {
            $types = $api['types'];
            if (!is_array($types) || !array_is_list($types)) {
                Values::invalid('types must be a list of event types');
            }
            foreach ($types as $type) {
                if (!is_string($type) || $type === '' || str_contains($type, ',')) {
                    Values::invalid('Every event type must be a non-empty string without commas');
                }
            }
            // The API takes the types as one comma-separated value.
            $api['types'] = $types === [] ? null : implode(',', $types);
        }
        // Later pages follow the cursor alone: it already starts after `since`.
        return $this->collection(EventCollection::class, null, $this->session->request('GET', $this->session->project('events'), query: $api, options: $request),
            fn (array $next) => $this->list(array_diff_key($next, ['since' => true]), $requestOptions), $params);
    }

    /**
     * Yields every event from `cursor` until `hasMore` is false. To work page by page, such as to save
     * each page's `nextCursor` and resume from it, iterate `list()->autoPagingPages()`.
     *
     * @param array{cursor?: string, since?: int, pageSize?: int, types?: list<EventType>, assetId?: string} $params
     * @param RequestOptions $requestOptions
     * @return \Generator<int, Event>
     */
    public function each(array $params = [], array $requestOptions = []): \Generator
    {
        yield from $this->list($params, $requestOptions)->autoPagingIterator();
    }

    /**
     * The asset `event` is about, as it is now, such as for an event from `list()` or a parsed
     * webhook delivery: events carry only the asset's ID, in `resource`. Returns null, sending
     * nothing, for an event that isn't about an asset; throws `asset/not-found` once the asset is
     * deleted. The asset's `sequence` orders it against events: an event with a higher
     * `resource->sequence` happened after this state, one with an equal or lower one is reflected in it.
     *
     * @param Event|array<string, mixed> $event
     * @param RequestOptions $requestOptions
     */
    public function retrieveAsset(Event|array $event, array $requestOptions = []): ?Asset
    {
        $resource = $event['resource'] ?? null;
        if ($resource !== null && !is_array($resource) && !$resource instanceof EventResource) {
            Values::invalid('The event\'s resource must be an object or null');
        }
        if ($resource === null || ($resource['kind'] ?? null) !== EventResource::KIND_ASSET) {
            return null;
        }
        $assetId = $resource['id'] ?? null;
        if (!is_string($assetId) || $assetId === '') {
            Values::invalid('The event\'s resource id must be a non-empty string');
        }
        return $this->assets->retrieve(['assetId' => $assetId], $requestOptions);
    }
}
