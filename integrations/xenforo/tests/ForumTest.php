<?php

declare(strict_types=1);

namespace CalmLens\Moderation\Tests;

use CalmLens\Moderation\Forum;
use PHPUnit\Framework\TestCase;

final class ForumTest extends TestCase
{
    public function testChecksImageAttachmentsByTheirFileType(): void
    {
        self::assertSame('image/jpeg', Forum::imageType('Holiday.JPG'));
        self::assertSame('image/webp', Forum::imageType('a.b.webp'));
        self::assertNull(Forum::imageType('report.pdf'));
        self::assertNull(Forum::imageType('no-extension'));
    }

    public function testReadsAThreadsFirstPostWithItsTitle(): void
    {
        self::assertSame("A title\n\nThe post", Forum::text('The post', 'A title'));
        self::assertSame('A reply', Forum::text('A reply'));
    }
}
