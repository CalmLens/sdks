<?php

namespace Drupal\calmlens\Moderation;

/** A piece of content the module moderates: a comment, node or media item, as one translation. */
interface Moderated
{
    public function entityTypeId(): string;

    public function uuid(): string;

    public function langcode(): string;

    /** A short label for the asset's name in CalmLens, such as `comment 12`. */
    public function label(): string;

    /** The text readers see, or '' for none. */
    public function text(): string;

    /**
     * The media file CalmLens moderates, or null: `uuid` identifies the file (files don't change
     * under one), `open` returns a readable stream of its bytes.
     *
     * @return ?array{uuid: string, name: string, type: string, open: callable(): mixed}
     */
    public function file(): ?array;

    /** Whether the content is, or is being saved as, public. */
    public function isPublished(): bool;

    /**
     * Keeps the content from the public, without saving it. `withdraw` is for content that is
     * already public (a later decision), which must come down, not just stay a draft.
     */
    public function hold(bool $withdraw = false): void;

    /** Publishes the content, without saving it. */
    public function release(): void;

    public function save(): void;
}
