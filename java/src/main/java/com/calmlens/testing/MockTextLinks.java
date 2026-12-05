package com.calmlens.testing;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The links in a text asset, read as the API's link detection reads them (its {@code
 * textLinkDetection(collectLinks([], text))}): web links, {@code www.} hosts and bare hosts on a real
 * or test top-level domain, never email addresses, with {@code https://} added where the scheme was
 * left out, links OCR or a line break split joined first, and each link listed once. {@code
 * testdata/text-links.json} checks this reading against the API's own.
 *
 * <p>The API's patterns are JavaScript's: ASCII word characters and boundaries, case-insensitive for
 * ASCII letters only, and JavaScript's whitespace. These patterns spell out the word boundaries and
 * whitespace, which Java's own can read differently.
 */
final class MockTextLinks {
  private MockTextLinks() {}

  /** The characters JavaScript's {@code \s} matches. */
  private static final String SPACE =
      "\\t\\n\\x0B\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF";
  /** A word boundary before a word character, and after one. */
  private static final String WORD_START = "(?<![A-Za-z0-9_])";
  private static final String WORD_END = "(?![A-Za-z0-9_])";
  private static final String LINK_CHAR = "[^" + SPACE + "<>\"'`]";
  private static final String START = "(?:https?://|www\\.)";
  private static final String LINK = WORD_START + START + LINK_CHAR + "+|" + WORD_START
      + "((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(xn--[a-z0-9-]{1,59}|[a-z]{2,63}))" + WORD_END
      + "(/" + LINK_CHAR + "*)?";
  // An email first, so neither its local part nor its domain is read as a bare host. Without an @
  // no email can match, and skipping that alternative keeps a long run of letters from taking time
  // quadratic in its length.
  private static final Pattern LINK_OR_EMAIL =
      Pattern.compile("([A-Za-z0-9_.%+-]+@[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)+)|" + LINK, Pattern.CASE_INSENSITIVE);
  private static final Pattern LINK_ONLY = Pattern.compile("()" + LINK, Pattern.CASE_INSENSITIVE);
  private static final Pattern TRAILING_PUNCTUATION = Pattern.compile("[.,;:!?)\\]}'\"]+\\z");
  private static final Pattern SCHEME_PREFIX = Pattern.compile("^https?://", Pattern.CASE_INSENSITIVE);
  private static final Pattern WWW_PREFIX = Pattern.compile("^www\\.", Pattern.CASE_INSENSITIVE);
  private static final Pattern UNFINISHED_LINK_END = Pattern.compile("[-/_?=&#%~+]\\z");
  private static final Pattern SPLIT_SCHEME =
      Pattern.compile(WORD_START + "(https?):[" + SPACE + "]*//[" + SPACE + "]*", Pattern.CASE_INSENSITIVE);
  private static final Pattern SPLIT_AFTER_DOT = Pattern.compile(
      WORD_START + "(" + START + "[a-z0-9-]+)\\.[" + SPACE + "]+([a-z0-9-]+)", Pattern.CASE_INSENSITIVE);
  private static final Pattern SPLIT_BEFORE_DOT = Pattern.compile(
      WORD_START + "(" + START + LINK_CHAR + "*[a-z0-9-])[" + SPACE + "]+\\.([a-z0-9-]+)", Pattern.CASE_INSENSITIVE);
  // A link a line ends partway through, and the next line, unless that starts a link of its own.
  private static final Pattern WRAPPED_LINK_LINE = Pattern.compile(WORD_START + "(" + START + LINK_CHAR
      + "*)[ \\t]*\\n[ \\t]*(?!(?:https?:|www\\.))([a-z0-9]" + LINK_CHAR + "*)", Pattern.CASE_INSENSITIVE);
  /** Reserved for documentation and testing (RFC 2606, RFC 6761). */
  private static final Set<String> RESERVED_TEST_DOMAINS = Set.of("example", "test");
  /** Top-level domains that are also file extensions: a link only with a path or a subdomain. */
  private static final Set<String> FILE_EXTENSION_DOMAINS = Set.of("md", "mov", "py", "rs", "sh", "zip");
  private static final Set<String> DOMAINS = Set.copyOf(Arrays.asList(MockTopLevelDomains.DOMAINS.trim().split("\\s+")));
  /** The most links a text asset lists. */
  private static final int MAX_TEXT_ASSET_LINKS = 1000;

  /** @return the links the API's link detection lists for a text asset with this text */
  static List<String> links(String text) {
    String repaired = repairSplitLinks(text);
    Matcher matcher = (repaired.indexOf('@') >= 0 ? LINK_OR_EMAIL : LINK_ONLY).matcher(repaired);
    Set<String> seen = new HashSet<>();
    List<String> links = new ArrayList<>();
    while (matcher.find()) {
      String email = matcher.group(1);
      if (email != null && !email.isEmpty()) continue;
      String host = matcher.group(2);
      String tld = matcher.group(3);
      if (host != null && tld != null && !isBareHostLink(host, tld, matcher.group(4) != null)) continue;
      String link = TRAILING_PUNCTUATION.matcher(matcher.group()).replaceFirst("");
      String url = SCHEME_PREFIX.matcher(link).find() ? link : "https://" + link;
      if (seen.add(url.toLowerCase(Locale.ROOT))) links.add(url);
    }
    return links.size() > MAX_TEXT_ASSET_LINKS ? List.copyOf(links.subList(0, MAX_TEXT_ASSET_LINKS)) : links;
  }

  private static boolean isKnownDomain(String domain) {
    return DOMAINS.contains(domain) || RESERVED_TEST_DOMAINS.contains(domain);
  }

  /** Whether a bare host (no scheme or {@code www.}) is a link. */
  private static boolean isBareHostLink(String host, String tld, boolean hasPath) {
    String domain = tld.toLowerCase(Locale.ROOT);
    // Hello.World is a sentence missing its space, not a host.
    if (!tld.equals(domain) && !tld.equals(tld.toUpperCase(Locale.ROOT))) return false;
    if (!isKnownDomain(domain)) return false;
    return !FILE_EXTENSION_DOMAINS.contains(domain) || hasPath || host.split("\\.", -1).length > 2;
  }

  /** Whether {@code link} stops partway: it ends on a joining character or its host lacks a domain. */
  private static boolean isUnfinishedLink(String link) {
    if (UNFINISHED_LINK_END.matcher(link).find()) return true;
    String rest = TRAILING_PUNCTUATION.matcher(SCHEME_PREFIX.matcher(link).replaceFirst("")).replaceFirst("");
    if (rest.indexOf('/') >= 0 || rest.indexOf('?') >= 0 || rest.indexOf('#') >= 0) return false;
    String[] labels = WWW_PREFIX.matcher(rest).replaceFirst("").split("\\.", -1);
    return labels.length < 2 || !isKnownDomain(labels[labels.length - 1].toLowerCase(Locale.ROOT));
  }

  /** {@code text} with the links OCR split around punctuation, or a line ends partway through, joined. */
  private static String repairSplitLinks(String text) {
    String repaired = SPLIT_SCHEME.matcher(text).replaceAll("$1://");
    repaired = SPLIT_AFTER_DOT.matcher(repaired).replaceAll("$1.$2");
    repaired = SPLIT_BEFORE_DOT.matcher(repaired).replaceAll("$1.$2");
    // Again until nothing joins, for a link wrapped over more than two lines.
    for (String previous = null; !repaired.equals(previous); ) {
      previous = repaired;
      repaired = WRAPPED_LINK_LINE.matcher(repaired).replaceAll(match ->
          Matcher.quoteReplacement(isUnfinishedLink(match.group(1)) ? match.group(1) + match.group(2) : match.group()));
    }
    return repaired;
  }
}
