<?php

declare(strict_types=1);

namespace CalmLens\Forum\Tests;

use CalmLens\Forum\Outcome;
use PHPUnit\Framework\TestCase;

final class OutcomeTest extends TestCase
{
    public function testShowsAllowedAndLimitedAndHoldsTheRest(): void
    {
        self::assertSame(Outcome::Show, Outcome::of('allowed'));
        self::assertSame(Outcome::Show, Outcome::of('limited'));
        self::assertSame(Outcome::Hold, Outcome::of('age-restricted'));
        self::assertSame(Outcome::Hold, Outcome::of('blocked'));
        self::assertSame(Outcome::Hold, Outcome::of('purged'));
        self::assertSame(Outcome::Pending, Outcome::of(null));
    }

    public function testAHeldPartHoldsThePostAndAnUndecidedOneLeavesItPending(): void
    {
        self::assertSame(Outcome::Hold, Outcome::combine(['allowed', null, 'blocked']));
        self::assertSame(Outcome::Pending, Outcome::combine(['allowed', null]));
        self::assertSame(Outcome::Show, Outcome::combine(['allowed', 'limited']));
    }

    public function testHoldsUndecidedPostsOnlyWhenTheForumAsks(): void
    {
        self::assertFalse(Outcome::Pending->isHeld(false));
        self::assertTrue(Outcome::Pending->isHeld(true));
        self::assertTrue(Outcome::Hold->isHeld(false));
        self::assertFalse(Outcome::Show->isHeld(true));
    }
}
