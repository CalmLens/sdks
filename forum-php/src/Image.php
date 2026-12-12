<?php

declare(strict_types=1);

namespace CalmLens\Forum;

/** An image uploaded with a post. Its bytes are read only when it needs checking. */
final class Image
{
    /**
     * @param string $digest any hex digest of the file, such as its SHA-1 or SHA-256
     * @param \Closure(): (string|resource) $read returns the bytes, or a stream of them
     */
    public function __construct(
        public readonly string $digest,
        public readonly string $name,
        public readonly string $type,
        public readonly \Closure $read,
    ) {}
}
