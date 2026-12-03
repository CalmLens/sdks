<?php

declare(strict_types=1);

namespace CalmLens\Internal;

/**
 * Reads a response's `Server-Timing` header into the server's own time on a request: `totalMs`
 * (the whole handler), its named `phases` (such as `db` or `moderation`) in milliseconds, and
 * `cold` (the request was a new server instance's first). @internal
 */
final class ServerTiming
{
    /**
     * Parses `Server-Timing` header values. It never throws: a header without a valid `total`
     * duration gives null, and a metric it can't read is left out.
     *
     * @param string|list<string>|null $header the header, or each of its values
     * @return ?array{totalMs: float, phases: array<string, float>, cold: bool}
     */
    public static function parse(string|array|null $header): ?array
    {
        if ($header === null || $header === []) {
            return null;
        }
        $total = null;
        $cold = false;
        $seen = [];
        $phases = [];
        foreach (self::split(is_array($header) ? implode(',', $header) : $header, ',') as $metric) {
            $parts = self::split($metric, ';');
            $name = trim($parts[0], " \t");
            // Only the first metric of each name counts.
            if ($name === '' || isset($seen[$name])) {
                continue;
            }
            $seen[$name] = true;
            $dur = null;
            $hasDur = false;
            foreach (array_slice($parts, 1) as $parameter) {
                $equals = strpos($parameter, '=');
                $key = strtolower(trim($equals === false ? $parameter : substr($parameter, 0, $equals), " \t"));
                if ($key !== 'dur' || $hasDur) {
                    continue;
                }
                $hasDur = true;
                $dur = $equals === false ? null : trim(substr($parameter, $equals + 1), " \t");
            }
            $duration = $dur !== null && preg_match('/^[0-9]+(\.[0-9]+)?$/D', $dur) ? (float) $dur : null;
            if ($name === 'cold') {
                $cold = true;
            } elseif ($duration === null) {
                continue;
            } elseif ($name === 'total') {
                $total = $duration;
            } else {
                $phases[$name] = $duration;
            }
        }
        return $total === null ? null : ['totalMs' => $total, 'phases' => $phases, 'cold' => $cold];
    }

    /**
     * The time outside CalmLens: `$durationMs` less the server's total, never below 0; null without
     * server timing.
     *
     * @param ?array{totalMs: float, phases: array<string, float>, cold: bool} $timing
     */
    public static function clientOverheadMs(?array $timing, float $durationMs): ?float
    {
        return $timing === null ? null : max(0.0, $durationMs - $timing['totalMs']);
    }

    /**
     * The log summary: `server 380 ms: db 120, moderation 210; client 860 ms`, with the three
     * largest phases.
     *
     * @param array{totalMs: float, phases: array<string, float>, cold: bool} $timing
     */
    public static function summary(array $timing, float $clientOverheadMs): string
    {
        $phases = $timing['phases'];
        arsort($phases);
        $largest = array_map(fn ($name, $ms) => "$name " . round($ms), array_keys($phases), $phases);
        $largest = array_slice($largest, 0, 3);
        if ($timing['cold']) {
            $largest[] = 'cold start';
        }
        return 'server ' . round($timing['totalMs']) . ' ms' . ($largest === [] ? '' : ': ' . implode(', ', $largest))
            . '; client ' . round($clientOverheadMs) . ' ms';
    }

    /**
     * Splits at `$separator` outside double-quoted strings, where a backslash escapes the next character.
     *
     * @return non-empty-list<string>
     */
    private static function split(string $text, string $separator): array
    {
        $parts = [];
        $part = '';
        $quoted = false;
        $length = strlen($text);
        for ($i = 0; $i < $length; $i++) {
            $c = $text[$i];
            if ($quoted && $c === '\\' && $i + 1 < $length) {
                $part .= $c . $text[++$i];
                continue;
            }
            if ($c === '"') {
                $quoted = !$quoted;
            }
            if ($c === $separator && !$quoted) {
                $parts[] = $part;
                $part = '';
            } else {
                $part .= $c;
            }
        }
        $parts[] = $part;
        return $parts;
    }
}
