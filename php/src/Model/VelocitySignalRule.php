<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * The velocity signal: an author, or the visitor address their comments come from, posting
 * `uploads` uploads within `windowMinutes` minutes.
 *
 * @property-read bool $enabled whether the signal is on
 * @property-read int $uploads how many uploads within the window give the signal, 5 to 1000
 * @property-read int $windowMinutes how many minutes back uploads count, 1 to 1440
 * @property-read AuthorSignalRules::EFFECT_* $effect what the signal does: give the author a
 *   strike, or watch them
 * @property-read int $durationDays how many days a watch lasts, 1 to 365
 */
final class VelocitySignalRule extends CalmLensObject
{
}
