<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * The resource an event is about: an asset, a project member (by membership ID), an API key,
 * an author, a post, or a thread.
 * `sequence` numbers the resource's events from 1, so an event with a higher `sequence` happened
 * after one with a lower one. Kinds this SDK doesn't know yet are kept as sent.
 *
 * @property-read self::KIND_*|string $kind
 * @property-read string $id
 * @property-read string|null $externalId
 * @property-read int $sequence
 */
final class EventResource extends CalmLensObject
{
    public const KIND_ASSET = 'asset';
    public const KIND_MEMBER = 'member';
    public const KIND_API_KEY = 'api-key';
    public const KIND_AUTHOR = 'author';
    public const KIND_POST = 'post';
    public const KIND_THREAD = 'thread';
}
