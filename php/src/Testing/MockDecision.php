<?php

declare(strict_types=1);

namespace CalmLens\Testing;

use CalmLens\Exception\InvalidArgumentException;
use CalmLens\SdkErrorCodes;

/**
 * A moderation decision for `MockServerClient`'s `moderate` callable or `completeProcessing`,
 * started with `MockDecision::of($status)`: flag the categories it found, with their scores and
 * qualifiers, mark the categories it couldn't assess, add regional outcomes, and optionally leave
 * it waiting for human review. Each call checks its names and scores and throws `InvalidArgumentException` (`sdk/invalid-argument`) for one CalmLens doesn't have.
 */
final class MockDecision
{
    /**
     * Where moderation leaves an asset: `pending` (still processing), `failed` (processing failed,
     * retryable), or a decision with that moderation status (`purged` also removes the content).
     */
    public const STATUSES = ['pending', 'failed', 'allowed', 'limited', 'age-restricted', 'blocked', 'purged'];
    /** The policy action that gives each decided status. */
    private const ACTIONS = ['allowed' => 'allow', 'limited' => 'limit', 'age-restricted' => 'age-restrict', 'blocked' => 'block', 'purged' => 'purge'];
    /** The statuses a regional outcome can give. */
    private const REGIONAL_STATUSES = ['limited', 'age-restricted', 'blocked', 'purged'];

    /** @var array<string, array{score: int|float, qualifiers: array<string, int|float>}> */
    private array $flags = [];
    /** @var array<string, true> */
    private array $notEvaluated = [];
    /** @var list<array{region: string, status: string, rule: string, category?: string}> */
    private array $regions = [];
    /** @var ?array{reason: string, uncertainCategories: list<string>} */
    private ?array $pendingReview = null;

    /** @var ?array{text: ?string, textRegions: list<array{box: array{left: int|float, top: int|float, width: int|float, height: int|float}, personalInformation: bool}>} */
    private ?array $ocr = null;
    /** @var ?array{qrCodes: list<array{value: string, box: array{left: int|float, top: int|float, width: int|float, height: int|float}}>, links: list<array{url: string, source: 'qr-code'|'text'}>} */
    private ?array $linkDetection = null;
    /** @var ?list<array{box: array{left: int|float, top: int|float, width: int|float, height: int|float}, confidence: int|float}> */
    private ?array $people = null;
    /** @var ?list<array{box: array{left: int|float, top: int|float, width: int|float, height: int|float}, confidence: int|float, ageRange?: array{low: int, high: int}}> */
    private ?array $faces = null;

    private function __construct(public readonly string $status)
    {
    }

    /** Starts a decision with this status: one of `STATUSES`. */
    public static function of(string $status): self
    {
        if (!in_array($status, self::STATUSES, true)) {
            throw self::invalid('status must be one of ' . implode(', ', self::STATUSES) . " (got $status)");
        }
        return new self($status);
    }

    /**
     * Records findings in `$category` with its `$score` (0 to 1) and, optionally, scores for its
     * qualifiers, such as `['violence-threat' => 0.9]`. The policy acts on a category at 0.5 and
     * above, so `flaggedCategories` lists it there unless the status is `allowed`.
     *
     * @param array<string, int|float> $qualifiers
     */
    public function flag(string $category, int|float $score, array $qualifiers = []): self
    {
        $this->checkFinding($category);
        if (!self::isScore($score)) {
            throw self::invalid("$category's score must be from 0 to 1");
        }
        foreach ($qualifiers as $qualifier => $qualifierScore) {
            if (!in_array($qualifier, $allowed = Classification::QUALIFIERS[$category], true)) {
                // The same details as a test input's unknown qualifier.
                throw self::invalid("Unknown $category qualifier \"$qualifier\": choose from " . implode(', ', $allowed),
                    ['category' => $category, 'qualifier' => $qualifier, 'reason' => 'unknown-qualifier', 'allowed' => $allowed]);
            }
            if (!self::isScore($qualifierScore)) {
                throw self::invalid("$qualifier's score must be from 0 to 1");
            }
        }
        $this->flags[$category] = ['score' => $score, 'qualifiers' => $qualifiers];
        return $this;
    }

    /** Marks `$category` as not assessed (`not-evaluated` for reason `not-supported`). */
    public function notEvaluated(string $category): self
    {
        $this->checkFinding($category);
        $this->notEvaluated[$category] = true;
        return $this;
    }

    /**
     * Adds a regional outcome, as `classification.moderation.regions` reports it: in `$region` (a
     * jurisdiction other than `global`: DE, AT, FR, GB, AU or BR), the asset is `$status`
     * (`limited`, `age-restricted`, `blocked` or `purged`) by the regional `$rule`, optionally for
     * `$category`. The mock CDN applies it to viewers whose `region` claim is in that jurisdiction.
     * Outcomes are reported in the order they are added.
     */
    public function region(string $region, string $status, string $rule, ?string $category = null): self
    {
        if (!isset(self::ACTIONS[$this->status])) {
            throw self::invalid("a {$this->status} decision has no regional outcomes");
        }
        if ($region === 'global' || !in_array($region, Jurisdictions::ALL, true)) {
            throw self::invalid("$region is not a regional jurisdiction");
        }
        if (!in_array($status, self::REGIONAL_STATUSES, true)) {
            throw self::invalid('a regional status must be one of ' . implode(', ', self::REGIONAL_STATUSES) . " (got $status)");
        }
        if ($category !== null && !in_array($category, Classification::CATEGORIES, true)) {
            throw self::invalid("$category is not a CalmLens category");
        }
        $this->regions[] = ['region' => $region, 'status' => $status, 'rule' => $rule] + ($category === null ? [] : ['category' => $category]);
        return $this;
    }

    /**
     * Leaves the decision waiting for human review, as `classification.moderation.pendingReview`
     * reports: `sampled`, or `uncertain` with the `$uncertainCategories` that made it so. The
     * reviewer's decision (`decide` on the mock) clears it; `assets->decide` doesn't, as with the API.
     *
     * @param list<string> $uncertainCategories
     */
    public function pendingReview(string $reason, array $uncertainCategories = []): self
    {
        if (!isset(self::ACTIONS[$this->status])) {
            throw self::invalid("a {$this->status} decision can't wait for review");
        }
        if ($reason !== 'sampled' && $reason !== 'uncertain') {
            throw self::invalid('reason must be sampled or uncertain');
        }
        if ($reason === 'sampled' && $uncertainCategories !== []) {
            throw self::invalid('a sampled review has no uncertain categories');
        }
        foreach ($uncertainCategories as $category) {
            if (!in_array($category, Classification::CATEGORIES, true)) {
                throw self::invalid(json_encode($category) . ' is not a CalmLens category');
            }
        }
        $this->pendingReview = ['reason' => $reason, 'uncertainCategories' => array_values($uncertainCategories)];
        return $this;
    }

    /**
     * Sets evaluated OCR findings for image uploads that enabled OCR. Text is kept only when the
     * mock retains the asset's content.
     *
     * @param list<array{box: array{left: int|float, top: int|float, width: int|float, height: int|float}, personalInformation: bool}> $textRegions
     */
    public function withOcr(?string $text, array $textRegions = []): self
    {
        $this->ocr = ['text' => $text, 'textRegions' => $textRegions];
        return $this;
    }

    /**
     * Sets the QR codes and links link detection finds, for image and text uploads that leave link
     * detection on. QR codes apply only to images: a text asset reports just the links, which take
     * the place of the links the mock reads in its text as the API does.
     *
     * @param list<array{value: string, box: array{left: int|float, top: int|float, width: int|float, height: int|float}}> $qrCodes
     * @param list<array{url: string, source: 'qr-code'|'text'}> $links
     */
    public function withLinkDetection(array $qrCodes = [], array $links = []): self
    {
        $this->linkDetection = ['qrCodes' => $qrCodes, 'links' => $links];
        return $this;
    }

    /**
     * Sets the people that person detection finds, for image uploads that enabled person detection:
     * each a box as fractions of the image width and height, from 0 to 1, and a confidence from
     * 0 to 1. Without them, the mock finds nobody.
     *
     * @param list<array{box: array{left: int|float, top: int|float, width: int|float, height: int|float}, confidence: int|float}> $people
     */
    public function withPersonDetection(array $people): self
    {
        $this->people = array_values($people);
        return $this;
    }

    /**
     * Sets the faces that face detection finds, for image uploads that enabled face detection: each a
     * box, a confidence and, optionally, an `ageRange`, reported only when the upload also asked
     * for age estimation. Without them, the mock finds no faces.
     *
     * @param list<array{box: array{left: int|float, top: int|float, width: int|float, height: int|float}, confidence: int|float, ageRange?: array{low: int, high: int}}> $faces
     */
    public function withFaceDetection(array $faces): self
    {
        $this->faces = array_values($faces);
        return $this;
    }

    /** @internal */
    public function personFindings(): ?array
    {
        return $this->people;
    }

    /** @internal */
    public function faceFindings(): ?array
    {
        return $this->faces;
    }

    /** @internal */
    public function ocrFindings(): ?array
    {
        return $this->ocr;
    }

    /** @internal */
    public function linkFindings(): ?array
    {
        return $this->linkDetection;
    }

    /**
     * The report a decided asset gets, as the API sends it: every category (unflagged ones
     * evaluated with score 0), and the automated decision (`automated`) with its policy-adjusted
     * results and `flaggedCategories`, which is the decision in force. `$requestedAt` is when a
     * pending review joined the queue. Null for `pending` and `failed`.
     *
     * @return ?array{raw: array, decidedBy: string, flaggedCategories: list<string>, automated: array, review: null, pendingReview: ?array}
     */
    public function report(int $requestedAt = 0): ?array
    {
        $status = $this->status;
        if (!isset(self::ACTIONS[$status])) {
            return null;
        }
        $action = fn (int|float $score): string => $status !== 'allowed' && $score >= 0.5 ? self::ACTIONS[$status] : 'allow';
        $categories = [];
        $evaluated = [];
        foreach (Classification::CATEGORIES as $category) {
            if (isset($this->notEvaluated[$category])) {
                $categories[$category] = ['status' => 'not-evaluated', 'reason' => 'not-supported'];
                continue;
            }
            $flag = $this->flags[$category] ?? ['score' => 0, 'qualifiers' => []];
            $evaluated[$category] = $flag['score'];
            $categories[$category] = ['status' => 'evaluated', 'likelihood' => self::likelihood($flag['score']), 'score' => $flag['score']];
            foreach ($flag['qualifiers'] as $qualifier => $someScore) {
                $categories[$category]['qualifiers'][$qualifier] = ['status' => 'evaluated', 'someScore' => $someScore, 'likelihood' => self::likelihood($someScore)];
            }
        }
        $flagged = array_keys(array_filter($evaluated, fn ($score) => $action($score) !== 'allow'));
        $automated = ['decision' => $status, 'source' => 'policy',
            // The mock keeps no policies, so no policy is named.
            'policy' => null, 'rule' => null, 'explanationComplete' => true,
            'categories' => array_map(fn ($score) => ['score' => $score, 'action' => $action($score),
                'source' => ['kind' => $score >= 0.5 ? 'default' : 'below-threshold'],
                // The mock keeps no policies: the category's setting is the decision's own action.
                'settings' => ['action' => self::ACTIONS[$status], 'allowances' => [], 'restrictions' => []]], $evaluated),
            'flaggedCategories' => $flagged];
        return ['raw' => ['categories' => $categories, 'hashMatches' => []],
            'decidedBy' => 'automated', 'flaggedCategories' => $flagged, 'masked' => false, 'automated' => $automated, 'review' => null,
            'pendingReview' => $this->pendingReview === null ? null : ['requestedAt' => $requestedAt] + $this->pendingReview,
            // The mock analyses no audio or video, so a decision has no findings timeline.
            'regions' => $this->regions, 'timeline' => null];
    }

    /** The likelihood the API reports for a score. */
    private static function likelihood(int|float $score): string
    {
        return match (true) {
            $score >= 0.8 => 'very-likely',
            $score >= 0.6 => 'likely',
            $score >= 0.4 => 'possible',
            $score >= 0.2 => 'unlikely',
            default => 'very-unlikely',
        };
    }

    private static function isScore(mixed $score): bool
    {
        return (is_int($score) || is_float($score)) && is_finite((float) $score) && $score >= 0 && $score <= 1;
    }

    private function checkFinding(string $category): void
    {
        if (!in_array($category, Classification::CATEGORIES, true)) {
            throw self::invalid("$category is not a CalmLens category");
        }
        if (!isset(self::ACTIONS[$this->status])) {
            throw self::invalid("a {$this->status} decision has no findings");
        }
        if (isset($this->flags[$category]) || isset($this->notEvaluated[$category])) {
            throw self::invalid("$category is already in this decision");
        }
    }

    /** A status or a decision as a checked `MockDecision`. */
    public static function from(mixed $value): self
    {
        return match (true) {
            $value instanceof self => $value,
            is_string($value) => self::of($value),
            default => throw self::invalid('a decision must be a status or a MockDecision'),
        };
    }

    /** @param array<string, mixed> $details */
    private static function invalid(string $message, array $details = []): InvalidArgumentException
    {
        return new InvalidArgumentException(SdkErrorCodes::INVALID_ARGUMENT, $message, details: $details);
    }
}
