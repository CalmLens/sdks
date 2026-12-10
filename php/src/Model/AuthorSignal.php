<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A bot or spam signal CalmLens recorded on an author: posting faster than a person could
 * (`velocity`) or the same content again and again (`repetition`), the upload that gave it and
 * what it did. Signals never change an upload's decision.
 *
 * @property-read self::KIND_* $kind
 * @property-read string $assetId the upload that gave the signal
 * @property-read string $reason what CalmLens saw
 * @property-read self::OUTCOME_* $outcome what the signal did: gave a `strike`, started a `watch`, or
 *   `none` when the author was already watched, suspended or banned
 * @property-read int $createdAt when the signal was given, in milliseconds since the Unix epoch
 */
final class AuthorSignal extends CalmLensObject
{
    public const KIND_VELOCITY = 'velocity';
    public const KIND_REPETITION = 'repetition';

    public const OUTCOME_STRIKE = 'strike';
    public const OUTCOME_WATCH = 'watch';
    public const OUTCOME_NONE = 'none';
}
