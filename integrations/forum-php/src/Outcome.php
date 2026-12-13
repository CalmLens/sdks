<?php

declare(strict_types=1);

namespace CalmLens\Forum;

/**
 * What a post's CalmLens decisions mean for the forum. A post is shown when every part of it (its
 * text and each uploaded image) is `allowed` or `limited`. Forums have no age check, so
 * `age-restricted` is held like `blocked` and `purged`. A part CalmLens hasn't decided yet is
 * pending: the post is shown, or held when the forum holds undecided posts, until the decision
 * arrives by webhook.
 */
enum Outcome: string
{
    case Show = 'show';
    case Hold = 'hold';
    case Pending = 'pending';

    private const SHOWN = ['allowed', 'limited'];
    private const HELD = ['age-restricted', 'blocked', 'purged'];

    /** `classification.moderation.decision`; null or a status this package doesn't know is pending. */
    public static function of(?string $decision): self
    {
        return match (true) {
            in_array($decision, self::SHOWN, true) => self::Show,
            in_array($decision, self::HELD, true) => self::Hold,
            default => self::Pending,
        };
    }

    /**
     * The post's outcome from its parts' decisions: held when any part is held, else pending when any
     * part is undecided, else shown.
     *
     * @param list<?string> $decisions
     */
    public static function combine(array $decisions): self
    {
        $outcomes = array_map(self::of(...), $decisions);
        return match (true) {
            in_array(self::Hold, $outcomes, true) => self::Hold,
            in_array(self::Pending, $outcomes, true) => self::Pending,
            default => self::Show,
        };
    }

    /** Whether a post with this outcome is held, given the forum's choice for undecided posts. */
    public function isHeld(bool $holdPending): bool
    {
        return $this === self::Hold || ($this === self::Pending && $holdPending);
    }
}
