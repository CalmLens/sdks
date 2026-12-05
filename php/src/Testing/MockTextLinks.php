<?php

declare(strict_types=1);

namespace CalmLens\Testing;

/**
 * The links in a text asset, read as the API's link detection reads them (its
 * `textLinkDetection(collectLinks([], text))`): web links, `www.` hosts and bare hosts on a real or
 * test top-level domain, never email addresses, with `https://` added where the scheme was left
 * out, links OCR or a line break split joined first, and each link listed once.
 * `testdata/text-links.json` checks this reading against the API's own.
 *
 * The API's patterns are JavaScript's: ASCII word characters and boundaries, case-insensitive for
 * ASCII letters only, and JavaScript's whitespace. PCRE's `/u` reads `\w`, `\b` and caseless
 * letters as Unicode ones, so these patterns spell out word boundaries, whitespace and letters'
 * cases.
 *
 * @internal
 */
final class MockTextLinks
{
    /** The characters JavaScript's `\s` matches. */
    private const SPACE = '\t\n\x{0B}\f\r \x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}';
    /** A word boundary before a word character, and after one. */
    private const WORD_START = '(?<![A-Za-z0-9_])';
    private const WORD_END = '(?![A-Za-z0-9_])';
    private const LINK_CHAR = '[^' . self::SPACE . '<>"\'`]';
    /** A scheme or `www.`, any case. */
    private const START = '(?:[hH][tT][tT][pP][sS]?://|[wW][wW][wW]\.)';
    private const LINK = self::WORD_START . self::START . self::LINK_CHAR . '+|' . self::WORD_START
        . '((?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+([xX][nN]--[a-zA-Z0-9-]{1,59}|[a-zA-Z]{2,63}))'
        . self::WORD_END . '(/' . self::LINK_CHAR . '*)?';
    // An email first, so neither its local part nor its domain is read as a bare host. Without an @
    // no email can match, and skipping that alternative keeps a long run of letters from taking time
    // quadratic in its length.
    private const LINK_OR_EMAIL = '~([A-Za-z0-9_.%+-]+@[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+)|' . self::LINK . '~u';
    private const LINK_ONLY = '~()' . self::LINK . '~u';
    private const TRAILING_PUNCTUATION = '~[.,;:!?)\]}\'"]+\z~u';
    private const SCHEME_PREFIX = '~^[hH][tT][tT][pP][sS]?://~u';
    private const WWW_PREFIX = '~^[wW][wW][wW]\.~u';
    private const UNFINISHED_LINK_END = '~[-/_?=&#%\~+]\z~u';
    private const SPLIT_SCHEME = '~' . self::WORD_START . '([hH][tT][tT][pP][sS]?):[' . self::SPACE . ']*//[' . self::SPACE . ']*~u';
    private const SPLIT_AFTER_DOT = '~' . self::WORD_START . '(' . self::START . '[a-zA-Z0-9-]+)\.[' . self::SPACE . ']+([a-zA-Z0-9-]+)~u';
    private const SPLIT_BEFORE_DOT = '~' . self::WORD_START . '(' . self::START . self::LINK_CHAR . '*[a-zA-Z0-9-])[' . self::SPACE . ']+\.([a-zA-Z0-9-]+)~u';
    /** A link a line ends partway through, and the next line, unless that starts a link of its own. */
    private const WRAPPED_LINK_LINE = '~' . self::WORD_START . '(' . self::START . self::LINK_CHAR
        . '*)[ \t]*\n[ \t]*(?!(?:[hH][tT][tT][pP][sS]?:|[wW][wW][wW]\.))([a-zA-Z0-9]' . self::LINK_CHAR . '*)~u';
    /** Reserved for documentation and testing (RFC 2606, RFC 6761). */
    private const RESERVED_TEST_DOMAINS = ['example', 'test'];
    /** Top-level domains that are also file extensions: a link only with a path or a subdomain. */
    private const FILE_EXTENSION_DOMAINS = ['md', 'mov', 'py', 'rs', 'sh', 'zip'];
    /** The most links a text asset lists. */
    private const MAX_TEXT_ASSET_LINKS = 1000;

    /** @var ?array<string, true> */
    private static ?array $domains = null;

    private function __construct()
    {
    }

    /**
     * The links the API's link detection lists for a text asset with this text, which must be
     * valid UTF-8.
     *
     * @return list<string>
     */
    public static function links(string $text): array
    {
        // Every link, and every split one joined, holds a `.` or a `:`.
        if (strpbrk($text, '.:') === false) {
            return [];
        }
        $repaired = self::repairSplitLinks($text);
        preg_match_all(str_contains($repaired, '@') ? self::LINK_OR_EMAIL : self::LINK_ONLY, $repaired, $matches, PREG_SET_ORDER | PREG_UNMATCHED_AS_NULL);
        $seen = [];
        $links = [];
        foreach ($matches as $match) {
            if (($match[1] ?? '') !== '') {
                continue;
            }
            $host = $match[2] ?? null;
            $tld = $match[3] ?? null;
            if ($host !== null && $tld !== null && !self::isBareHostLink($host, $tld, ($match[4] ?? null) !== null)) {
                continue;
            }
            $link = (string) preg_replace(self::TRAILING_PUNCTUATION, '', (string) $match[0]);
            $url = preg_match(self::SCHEME_PREFIX, $link) === 1 ? $link : 'https://' . $link;
            $key = mb_strtolower($url, 'UTF-8');
            if (!isset($seen[$key])) {
                $seen[$key] = true;
                $links[] = $url;
            }
        }
        return array_slice($links, 0, self::MAX_TEXT_ASSET_LINKS);
    }

    private static function isKnownDomain(string $domain): bool
    {
        self::$domains ??= array_fill_keys(preg_split('~\s+~', trim(MockTopLevelDomains::DOMAINS)) ?: [], true);
        return isset(self::$domains[$domain]) || in_array($domain, self::RESERVED_TEST_DOMAINS, true);
    }

    /** Whether a bare host (no scheme or `www.`) is a link. */
    private static function isBareHostLink(string $host, string $tld, bool $hasPath): bool
    {
        $domain = strtolower($tld);
        // Hello.World is a sentence missing its space, not a host.
        if ($tld !== $domain && $tld !== strtoupper($tld)) {
            return false;
        }
        if (!self::isKnownDomain($domain)) {
            return false;
        }
        return !in_array($domain, self::FILE_EXTENSION_DOMAINS, true) || $hasPath || count(explode('.', $host)) > 2;
    }

    /** Whether `$link` stops partway: it ends on a joining character or its host lacks a domain. */
    private static function isUnfinishedLink(string $link): bool
    {
        if (preg_match(self::UNFINISHED_LINK_END, $link) === 1) {
            return true;
        }
        $rest = (string) preg_replace(self::TRAILING_PUNCTUATION, '', (string) preg_replace(self::SCHEME_PREFIX, '', $link));
        if (strpbrk($rest, '/?#') !== false) {
            return false;
        }
        $labels = explode('.', (string) preg_replace(self::WWW_PREFIX, '', $rest));
        return count($labels) < 2 || !self::isKnownDomain(strtolower($labels[count($labels) - 1]));
    }

    /** `$text` with the links OCR split around punctuation, or a line ends partway through, joined. */
    private static function repairSplitLinks(string $text): string
    {
        $repaired = (string) preg_replace(self::SPLIT_SCHEME, '$1://', $text);
        $repaired = (string) preg_replace(self::SPLIT_AFTER_DOT, '$1.$2', $repaired);
        $repaired = (string) preg_replace(self::SPLIT_BEFORE_DOT, '$1.$2', $repaired);
        // Again until nothing joins, for a link wrapped over more than two lines.
        do {
            $previous = $repaired;
            $repaired = (string) preg_replace_callback(
                self::WRAPPED_LINK_LINE,
                static fn (array $match): string => self::isUnfinishedLink($match[1]) ? $match[1] . $match[2] : $match[0],
                $repaired,
            );
        } while ($repaired !== $previous);
        return $repaired;
    }
}
