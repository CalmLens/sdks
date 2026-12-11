<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * The repetition signal: `copies` copies of the same or near-identical text or image within
 * `windowHours` hours.
 *
 * @property-read bool $enabled whether the signal is on
 * @property-read int $copies how many copies within the window give the signal, 2 to 100
 * @property-read int $windowHours how many hours back copies count, 1 to 168
 * @property-read bool $acrossAuthors whether copies from other authors count too; `false` counts
 *   only the author's own
 * @property-read AuthorSignalRules::EFFECT_* $effect what the signal does: give the author a
 *   strike, or watch them
 * @property-read int $durationDays how many days a watch lasts, 1 to 365
 */
final class RepetitionSignalRule extends CalmLensObject
{
}
