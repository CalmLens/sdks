//! The links in a text asset, read as the API's link detection reads them (its
//! `textLinkDetection(collectLinks([], text))`): web links, `www.` hosts and bare hosts on a real
//! or test top-level domain, never email addresses, with `https://` added where the scheme was
//! left out, links OCR or a line break split joined first, and each link listed once.
//! `testdata/text-links.json` checks this reading against the API's own.
//!
//! The API's patterns are JavaScript's. `regex_lite` has their ASCII word characters, word
//! boundaries and case-insensitive letters; these patterns spell out JavaScript's whitespace, and
//! check in code the rule a line's next link starts a link of its own, since `regex_lite` has no
//! lookahead.

use std::collections::HashSet;
use std::sync::OnceLock;

use regex_lite::Regex;

use super::top_level_domains::MOCK_TOP_LEVEL_DOMAINS;

/// The characters JavaScript's `\s` matches.
const JS_SPACE: &str = r"\t\n\x0B\x0C\r \x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}";
/// The most links a text asset lists.
const MAX_TEXT_ASSET_LINKS: usize = 1000;
/// Reserved for documentation and testing (RFC 2606, RFC 6761).
const RESERVED_TEST_DOMAINS: [&str; 2] = ["example", "test"];
/// Top-level domains that are also file extensions: a link only with a path or a subdomain.
const FILE_EXTENSION_DOMAINS: [&str; 6] = ["md", "mov", "py", "rs", "sh", "zip"];

struct Patterns {
    link_or_email: Regex,
    link_only: Regex,
    trailing_punctuation: Regex,
    scheme_prefix: Regex,
    www_prefix: Regex,
    unfinished_link_end: Regex,
    split_scheme: Regex,
    split_after_dot: Regex,
    split_before_dot: Regex,
    wrapped_link_line: Regex,
    domains: HashSet<&'static str>,
}

fn patterns() -> &'static Patterns {
    static PATTERNS: OnceLock<Patterns> = OnceLock::new();
    PATTERNS.get_or_init(|| {
        let link_char = format!("[^{JS_SPACE}<>\"'`]");
        let start = r"(?:https?://|www\.)";
        let link = format!(
            r"\b{start}{link_char}+|\b((?:[a-z0-9](?:[a-z0-9-]{{0,61}}[a-z0-9])?\.)+(xn--[a-z0-9-]{{1,59}}|[a-z]{{2,63}}))\b(/{link_char}*)?"
        );
        let regex = |pattern: &str| Regex::new(&format!("(?i){pattern}")).expect("valid pattern");
        Patterns {
            // An email first, so neither its local part nor its domain is read as a bare host.
            // Without an `@` no email can match, and skipping that alternative keeps a long run of
            // letters from taking time quadratic in its length.
            link_or_email: regex(&format!(r"([\w.%+-]+@[\w-]+(?:\.[\w-]+)+)|{link}")),
            link_only: regex(&format!("(){link}")),
            trailing_punctuation: regex(r#"[.,;:!?)\]}'"]+$"#),
            scheme_prefix: regex("^https?://"),
            www_prefix: regex(r"^www\."),
            unfinished_link_end: regex(r"[-/_?=&#%~+]$"),
            split_scheme: regex(&format!(r"\b(https?):[{JS_SPACE}]*//[{JS_SPACE}]*")),
            split_after_dot: regex(&format!(r"\b({start}[a-z0-9-]+)\.[{JS_SPACE}]+([a-z0-9-]+)")),
            split_before_dot: regex(&format!(
                r"\b({start}{link_char}*[a-z0-9-])[{JS_SPACE}]+\.([a-z0-9-]+)"
            )),
            // Whether the link starts at a word boundary and the next line doesn't start a link
            // of its own are checked by `join_wrapped_links`.
            wrapped_link_line: regex(&format!(
                r"({start}{link_char}*)[ \t]*\n[ \t]*([a-z0-9]{link_char}*)"
            )),
            domains: MOCK_TOP_LEVEL_DOMAINS.split_whitespace().collect(),
        }
    })
}

/// The links the API's link detection lists for a text asset with this text.
pub(crate) fn text_links(text: &str) -> Vec<String> {
    // Every link, and every split one joined, holds a `.` or a `:`: without either a text has none,
    // which spares `regex_lite` a scan of a long text, such as a large upload's.
    if !text.as_bytes().contains(&b'.') && !text.as_bytes().contains(&b':') {
        return Vec::new();
    }
    let patterns = patterns();
    let repaired = repair_split_links(text);
    let pattern = if repaired.contains('@') {
        &patterns.link_or_email
    } else {
        &patterns.link_only
    };
    let mut seen = HashSet::new();
    let mut links = Vec::new();
    for captures in pattern.captures_iter(&repaired) {
        if captures.get(1).is_some_and(|email| !email.is_empty()) {
            continue;
        }
        if let (Some(host), Some(tld)) = (captures.get(2), captures.get(3)) {
            if !is_bare_host_link(host.as_str(), tld.as_str(), captures.get(4).is_some()) {
                continue;
            }
        }
        let link = patterns
            .trailing_punctuation
            .replace(&captures[0], "")
            .into_owned();
        let url = if patterns.scheme_prefix.is_match(&link) {
            link
        } else {
            format!("https://{link}")
        };
        if seen.insert(url.to_lowercase()) {
            links.push(url);
        }
    }
    links.truncate(MAX_TEXT_ASSET_LINKS);
    links
}

fn is_known_domain(domain: &str) -> bool {
    patterns().domains.contains(domain) || RESERVED_TEST_DOMAINS.contains(&domain)
}

/// Whether a bare host (no scheme or `www.`) is a link.
fn is_bare_host_link(host: &str, tld: &str, has_path: bool) -> bool {
    let domain = tld.to_lowercase();
    // `Hello.World` is a sentence missing its space, not a host.
    if tld != domain && tld != tld.to_uppercase() {
        return false;
    }
    if !is_known_domain(&domain) {
        return false;
    }
    !FILE_EXTENSION_DOMAINS.contains(&domain.as_str()) || has_path || host.split('.').count() > 2
}

/// Whether `link` stops partway: it ends on a joining character or its host lacks a top-level
/// domain.
fn is_unfinished_link(link: &str) -> bool {
    let patterns = patterns();
    if patterns.unfinished_link_end.is_match(link) {
        return true;
    }
    let without_scheme = patterns.scheme_prefix.replace(link, "");
    let rest = patterns.trailing_punctuation.replace(&without_scheme, "");
    if rest.contains(['/', '?', '#']) {
        return false;
    }
    let host = patterns.www_prefix.replace(&rest, "");
    let labels: Vec<&str> = host.split('.').collect();
    labels.len() < 2 || !is_known_domain(&labels[labels.len() - 1].to_lowercase())
}

/// `text` with the links OCR split around punctuation, or a line ends partway through, joined.
fn repair_split_links(text: &str) -> String {
    let patterns = patterns();
    let repaired = patterns.split_scheme.replace_all(text, "${1}://");
    let repaired = patterns.split_after_dot.replace_all(&repaired, "${1}.${2}");
    let mut repaired = patterns
        .split_before_dot
        .replace_all(&repaired, "${1}.${2}")
        .into_owned();
    // Again until nothing joins, for a link wrapped over more than two lines.
    loop {
        let joined = join_wrapped_links(&repaired);
        if joined == repaired {
            return repaired;
        }
        repaired = joined;
    }
}

/// Joins each unfinished link at a line's end with the next line's start, in one pass, as
/// JavaScript's `replace` does: a candidate that doesn't start at a word boundary, or whose next
/// line starts a link of its own, is passed over for the next one after its start.
fn join_wrapped_links(text: &str) -> String {
    let pattern = &patterns().wrapped_link_line;
    let mut out = String::with_capacity(text.len());
    let (mut copied, mut from) = (0, 0);
    while from < text.len() {
        let Some(captures) = pattern.captures_at(text, from) else {
            break;
        };
        let whole = captures.get(0).expect("the whole match");
        let (link, rest) = (&captures[1], &captures[2]);
        let after_word = text[..whole.start()]
            .bytes()
            .next_back()
            .is_some_and(|byte| byte == b'_' || byte.is_ascii_alphanumeric());
        if after_word || starts_link(rest) {
            // The match starts at an ASCII letter, so the next byte starts a character.
            from = whole.start() + 1;
            continue;
        }
        out.push_str(&text[copied..whole.start()]);
        if is_unfinished_link(link) {
            out.push_str(link);
            out.push_str(rest);
        } else {
            out.push_str(whole.as_str());
        }
        copied = whole.end();
        from = whole.end();
    }
    out.push_str(&text[copied..]);
    out
}

/// Whether `text` starts with `http:`, `https:` or `www.`, any case.
fn starts_link(text: &str) -> bool {
    let start: String = text
        .chars()
        .take(6)
        .collect::<String>()
        .to_ascii_lowercase();
    start.starts_with("http:") || start.starts_with("https:") || start.starts_with("www.")
}

#[cfg(test)]
mod tests {
    use super::text_links;

    /// The links the mock lists for a text asset, which the API's own link detection found in each
    /// text of testdata/text-links.json (packages/sdk-contract/mockTextLinks.ts).
    #[test]
    fn text_links_match_the_api() {
        let fixture: serde_json::Value =
            serde_json::from_str(include_str!("../../testdata/text-links.json"))
                .expect("text-links.json parses");
        let cases = fixture["cases"].as_array().expect("cases");
        assert!(!cases.is_empty());
        for case in cases {
            let text = case["text"].as_str().expect("text");
            let links: Vec<String> = serde_json::from_value(case["links"].clone()).expect("links");
            assert_eq!(text_links(text), links, "{text:?}");
        }
    }
}
