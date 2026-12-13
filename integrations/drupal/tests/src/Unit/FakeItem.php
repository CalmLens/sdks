<?php

namespace Drupal\Tests\calmlens\Unit;

use Drupal\calmlens\Moderation\Moderated;

/** Content held in memory, as a comment, node or media item would be. */
final class FakeItem implements Moderated
{
    public int $saves = 0;
    public ?string $heldAs = null;

    /** @param ?array{uuid: string, name: string, type: string, bytes: string} $file */
    public function __construct(
        public string $text,
        public bool $published = true,
        public ?array $file = null,
        public string $uuid = '7d6a1f1e-0000-4000-8000-000000000001',
        public string $type = 'comment',
    ) {}

    public function entityTypeId(): string { return $this->type; }

    public function uuid(): string { return $this->uuid; }

    public function langcode(): string { return 'en'; }

    public function label(): string { return $this->type . ' 1'; }

    public function text(): string { return $this->text; }

    public function file(): ?array
    {
        if ($this->file === null) {
            return null;
        }
        $bytes = $this->file['bytes'];
        return ['uuid' => $this->file['uuid'], 'name' => $this->file['name'], 'type' => $this->file['type'],
            'open' => static function () use ($bytes) {
                $stream = fopen('php://memory', 'r+b');
                fwrite($stream, $bytes);
                rewind($stream);
                return $stream;
            }];
    }

    public function isPublished(): bool { return $this->published; }

    public function hold(bool $withdraw = false): void
    {
        $this->published = false;
        $this->heldAs = $withdraw ? 'withdrawn' : 'held';
    }

    public function release(): void { $this->published = true; }

    public function save(): void { $this->saves++; }
}
