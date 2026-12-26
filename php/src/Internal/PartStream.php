<?php

declare(strict_types=1);

namespace CalmLens\Internal;

use GuzzleHttp\Psr7\StreamDecoratorTrait;
use Psr\Http\Message\StreamInterface;

/**
 * One part of a file, with a position of its own: it moves the file to its place before each read,
 * so several parts can be sent from one file at once. Closing it leaves the file open.
 *
 * @internal
 */
final class PartStream implements StreamInterface
{
    use StreamDecoratorTrait;

    private int $position = 0;

    public function __construct(private StreamInterface $stream, private int $offset, private int $size) {}

    public function getSize(): int { return $this->size; }
    public function tell(): int { return $this->position; }
    public function eof(): bool { return $this->position >= $this->size; }
    public function isSeekable(): bool { return true; }
    public function isWritable(): bool { return false; }
    public function write(string $string): int { throw new \RuntimeException('An upload part is read-only'); }
    public function rewind(): void { $this->position = 0; }
    public function close(): void {}

    public function seek(int $offset, int $whence = SEEK_SET): void
    {
        $target = match ($whence) {
            SEEK_SET => $offset,
            SEEK_CUR => $this->position + $offset,
            SEEK_END => $this->size + $offset,
            default => -1,
        };
        if ($target < 0 || $target > $this->size) {
            throw new \RuntimeException('Invalid stream position');
        }
        $this->position = $target;
    }

    public function read(int $length): string
    {
        $length = min($length, $this->size - $this->position);
        if ($length <= 0) {
            return '';
        }
        $this->stream->seek($this->offset + $this->position);
        $chunk = $this->stream->read($length);
        $this->position += strlen($chunk);
        return $chunk;
    }

    public function getContents(): string
    {
        $contents = '';
        while (!$this->eof()) {
            $contents .= $this->read(1024 * 1024);
        }
        return $contents;
    }

    /** The SHA-256 checksum of the whole part, in hexadecimal, leaving it at its start. */
    public function sha256(): string
    {
        $this->rewind();
        $hash = hash_init('sha256');
        while (!$this->eof()) {
            hash_update($hash, $this->read(1024 * 1024));
        }
        $this->rewind();
        return hash_final($hash);
    }
}
