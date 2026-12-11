<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Preview. What CalmLens does when an author posts faster than a person plausibly could
 * (`velocity`) or repeats the same content (`repetition`). A signal never changes an upload's
 * decision. The default has repetition on (5 copies in 24 hours watch the author for 7 days) and
 * velocity off. A signal's `effect` is `strike`, which gives the author a strike that the author
 * rule counts, or `watch`, which watches the author for the signal's `durationDays`.
 *
 * @property-read VelocitySignalRule $velocity posting faster than a person plausibly could
 * @property-read RepetitionSignalRule $repetition the same or near-identical text or image posted
 *   again and again
 */
final class AuthorSignalRules extends CalmLensObject
{
    public const EFFECT_STRIKE = 'strike';
    public const EFFECT_WATCH = 'watch';

    protected const FIELDS = [
        'velocity' => VelocitySignalRule::class,
        'repetition' => RepetitionSignalRule::class,
    ];
}
