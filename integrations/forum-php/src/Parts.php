<?php

declare(strict_types=1);

namespace CalmLens\Forum;

/**
 * The CalmLens assets that make up one post: its text and each image uploaded with it, each with the
 * asset's ID and its latest decision. Add-ons store it as JSON with the post. Keys are `text:<digest>`
 * and `upload:<digest>`, from the content, so an edit that keeps the text or an image keeps its part.
 */
final class Parts
{
    /** The key of a post's text. */
    public static function textKey(string $text): string
    {
        return 'text:' . substr(hash('sha256', $text), 0, 16);
    }

    /** The key of an image, from any hex digest of the file. */
    public static function uploadKey(string $digest): string
    {
        return 'upload:' . substr(strtolower($digest), 0, 16);
    }

    /** @param array<string, Part> $parts */
    public function __construct(private readonly array $parts = []) {}

    /** What `toJson` stored, or null or '' for a post never checked; a damaged value reads as empty. */
    public static function fromJson(?string $json): self
    {
        $data = $json === null || $json === '' ? [] : json_decode($json, true);
        if (!is_array($data)) {
            return new self();
        }
        $parts = [];
        foreach ($data as $key => $part) {
            if (is_array($part) && is_string($part['assetId'] ?? null)) {
                $decision = $part['decision'] ?? null;
                $parts[(string) $key] = new Part($part['assetId'], is_string($decision) ? $decision : null);
            }
        }
        return new self($parts);
    }

    public function toJson(): string
    {
        $data = [];
        foreach ($this->parts as $key => $part) {
            $data[$key] = ['assetId' => $part->assetId, 'decision' => $part->decision];
        }
        return json_encode((object) $data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
    }

    /** @return array<string, Part> */
    public function all(): array
    {
        return $this->parts;
    }

    public function isEmpty(): bool
    {
        return $this->parts === [];
    }

    public function get(string $key): ?Part
    {
        return $this->parts[$key] ?? null;
    }

    public function with(string $key, Part $part): self
    {
        return new self([...$this->parts, $key => $part]);
    }

    /**
     * Only these keys, for a post whose text or images changed.
     *
     * @param list<string> $keys
     */
    public function only(array $keys): self
    {
        return new self(array_intersect_key($this->parts, array_flip($keys)));
    }

    /** The key of the part that is this asset, or null. */
    public function keyOf(string $assetId): ?string
    {
        foreach ($this->parts as $key => $part) {
            if ($part->assetId === $assetId) {
                return $key;
            }
        }
        return null;
    }

    /** @return list<string> the asset IDs of the post's text, for a reply's context */
    public function textAssetIds(): array
    {
        $ids = [];
        foreach ($this->parts as $key => $part) {
            if (str_starts_with($key, 'text:')) {
                $ids[] = $part->assetId;
            }
        }
        return $ids;
    }

    /**
     * These assets with a new decision, as when a moderator approves a held post.
     *
     * @param list<string> $assetIds
     */
    public function deciding(array $assetIds, ?string $decision): self
    {
        $parts = $this->parts;
        foreach ($parts as $key => $part) {
            if (in_array($part->assetId, $assetIds, true)) {
                $parts[$key] = new Part($part->assetId, $decision);
            }
        }
        return new self($parts);
    }

    /**
     * The asset IDs of the parts that hold the post: held ones, and undecided ones when the forum
     * holds undecided posts.
     *
     * @return list<string>
     */
    public function heldAssetIds(bool $holdPending = false): array
    {
        $ids = [];
        foreach ($this->parts as $part) {
            if (Outcome::of($part->decision)->isHeld($holdPending)) {
                $ids[] = $part->assetId;
            }
        }
        return $ids;
    }

    public function outcome(): Outcome
    {
        return Outcome::combine(array_values(array_map(static fn (Part $part) => $part->decision, $this->parts)));
    }
}
