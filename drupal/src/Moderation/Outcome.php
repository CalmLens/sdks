<?php

namespace Drupal\calmlens\Moderation;

use CalmLens\Model\Asset;

/** What the module does with content once CalmLens has looked at it. */
enum Outcome: string
{
    /** Publish it as its author asked. */
    case Show = 'show';
    /** Keep it unpublished: in the comment approval queue, a held workflow state or unpublished. */
    case Hold = 'hold';
    /** No decision yet (media still processing): held until one arrives. */
    case Pending = 'pending';

    /**
     * The outcome of an asset's decision. `limited` is shown (CalmLens only asks for less reach),
     * a decision this module doesn't know is held, and a failed classification is held, so nothing
     * unmoderated is published.
     */
    public static function of(Asset $asset, string $ageRestricted): self
    {
        if ($asset->classification->status === 'failed') {
            return self::Hold;
        }
        return match ($asset->classification->moderation->decision) {
            null => self::Pending,
            'allowed', 'limited' => self::Show,
            'age-restricted' => $ageRestricted === 'show' ? self::Show : self::Hold,
            default => self::Hold,
        };
    }
}
