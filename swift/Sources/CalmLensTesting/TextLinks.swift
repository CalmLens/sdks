import Foundation

/// The links in a text asset, read as the API's link detection reads them (its
/// `textLinkDetection(collectLinks([], text))`): web links, `www.` hosts and bare hosts on a real or
/// test top-level domain, never email addresses, with `https://` added where the scheme was left
/// out, links OCR or a line break split joined first, and each link listed once.
/// testdata/text-links.json checks this reading against the API's own.
///
/// The patterns spell out what the API's JavaScript patterns mean: ASCII word characters and word
/// boundaries, case-insensitive ASCII letters only (no long s or Kelvin sign), and JavaScript's
/// whitespace (`\s`).
enum TextLinks {
  /// JavaScript's `\s`, for use inside a character class.
  private static let space = #"\t\n\x{0B}\f\r \x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}"#
  /// An ASCII word boundary, as `\b` is in a JavaScript pattern without the `u` flag.
  private static let boundary = "(?:(?<=[A-Za-z0-9_])(?![A-Za-z0-9_])|(?<![A-Za-z0-9_])(?=[A-Za-z0-9_]))"
  private static let scheme = "[hH][tT][tT][pP][sS]?"
  private static let www = #"[wW][wW][wW]\."#
  /// A character a link can hold.
  private static let linkCharacter = "[^\(space)<>\"'`]"
  private static let email = #"[A-Za-z0-9_.%+-]+@[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+"#
  private static let link =
    "\(boundary)(?:\(scheme)://|\(www))\(linkCharacter)+|"
    + "\(boundary)((?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\\.)+([xX][nN]--[a-zA-Z0-9-]{1,59}|[a-zA-Z]{2,63}))"
    + "\(boundary)(/\(linkCharacter)*)?"
  /// An email first, so neither its local part nor its domain is read as a bare host. Without an
  /// `@` no email can match, and skipping that alternative keeps a long run of letters from taking
  /// time quadratic in its length.
  private static let linkOrEmail = compile("(\(email))|\(link)")
  private static let linkOnly = compile("()\(link)")
  private static let trailingPunctuation = compile(#"[.,;:!?)\]}'"]+\z"#)
  private static let withScheme = compile("\\A\(scheme)://")
  private static let leadingWww = compile("\\A\(www)")
  private static let pathStart = compile("[/?#]")
  /// Reserved for documentation and testing (RFC 2606, RFC 6761).
  static let reservedTestDomains: Set<String> = ["example", "test"]
  /// Top-level domains that are also file extensions: a link only with a path or a subdomain.
  static let fileExtensionDomains: Set<String> = ["md", "mov", "py", "rs", "sh", "zip"]
  /// A link a line ends partway through, and the next line, unless that starts a link of its own.
  private static let wrappedLinkLine = compile(
    "\(boundary)((?:\(scheme)://|\(www))\(linkCharacter)*)[ \\t]*\\n[ \\t]*(?!(?:\(scheme):|\(www)))([a-zA-Z0-9]\(linkCharacter)*)")
  private static let unfinishedLinkEnd = compile(#"[-/_?=&#%~+]\z"#)
  private static let splitScheme = compile("\(boundary)(\(scheme)):[\(space)]*//[\(space)]*")
  private static let splitAfterDot = compile(
    "\(boundary)((?:\(scheme)://|\(www))[a-zA-Z0-9-]+)\\.[\(space)]+([a-zA-Z0-9-]+)")
  private static let splitBeforeDot = compile(
    "\(boundary)((?:\(scheme)://|\(www))\(linkCharacter)*[a-zA-Z0-9-])[\(space)]+\\.([a-zA-Z0-9-]+)")
  /// The most links a text asset lists.
  static let maxTextAssetLinks = 1000

  /// The links the API's link detection lists for a text asset with this text.
  static func links(_ text: String) -> [String] {
    let repaired = repairSplitLinks(text)
    let string = repaired as NSString
    var seen = Set<String>()
    var found: [String] = []
    let pattern = repaired.contains("@") ? linkOrEmail : linkOnly
    for match in pattern.matches(in: repaired, range: NSRange(location: 0, length: string.length)) {
      if let email = group(match, 1, string), !email.isEmpty { continue }
      if let host = group(match, 2, string), let domain = group(match, 3, string),
        !bareHostLink(host, domain, group(match, 4, string))
      {
        continue
      }
      let link = replace(trailingPunctuation, string.substring(with: match.range), "")
      let url = test(withScheme, link) ? link : "https://\(link)"
      if !seen.insert(url.lowercased()).inserted { continue }
      found.append(url)
    }
    return Array(found.prefix(maxTextAssetLinks))
  }

  static func knownDomain(_ domain: String) -> Bool {
    MockTopLevelDomains.all.contains(domain) || reservedTestDomains.contains(domain)
  }

  /// Whether a bare host (no scheme or `www.`) is a link.
  static func bareHostLink(_ host: String, _ tld: String, _ path: String?) -> Bool {
    let domain = tld.lowercased()
    // `Hello.World` is a sentence missing its space, not a host.
    if tld != domain && tld != tld.uppercased() { return false }
    if !knownDomain(domain) { return false }
    return !fileExtensionDomains.contains(domain) || path != nil || host.split(separator: ".").count > 2
  }

  /// Whether `link` stops partway: it ends on a joining character or its host lacks a domain.
  static func unfinishedLink(_ link: String) -> Bool {
    if test(unfinishedLinkEnd, link) { return true }

    let rest = replace(trailingPunctuation, replace(withScheme, link, ""), "")
    if test(pathStart, rest) { return false }

    let labels = replace(leadingWww, rest, "").components(separatedBy: ".")
    return labels.count < 2 || !knownDomain(labels.last!.lowercased())
  }

  /// `text` with the links OCR split around punctuation or a line ends partway through joined.
  static func repairSplitLinks(_ text: String) -> String {
    var repaired = replace(splitScheme, text, "$1://")
    repaired = replace(splitAfterDot, repaired, "$1.$2")
    repaired = replace(splitBeforeDot, repaired, "$1.$2")
    while true {
      let previous = repaired
      let string = previous as NSString
      var output = ""
      var last = 0
      for match in wrappedLinkLine.matches(in: previous, range: NSRange(location: 0, length: string.length)) {
        output += string.substring(with: NSRange(location: last, length: match.range.location - last))
        let start = group(match, 1, string)!
        output += unfinishedLink(start) ? start + group(match, 2, string)! : string.substring(with: match.range)
        last = match.range.location + match.range.length
      }
      output += string.substring(from: last)
      repaired = output
      if repaired == previous { return repaired }
    }
  }

  // MARK: Patterns

  private static func compile(_ pattern: String) -> NSRegularExpression {
    // The patterns are fixed, so one that doesn't compile is a bug here.
    try! NSRegularExpression(pattern: pattern)
  }

  private static func group(_ match: NSTextCheckingResult, _ index: Int, _ string: NSString) -> String? {
    let range = match.range(at: index)
    return range.location == NSNotFound ? nil : string.substring(with: range)
  }

  private static func test(_ pattern: NSRegularExpression, _ text: String) -> Bool {
    pattern.firstMatch(in: text, range: NSRange(location: 0, length: (text as NSString).length)) != nil
  }

  private static func replace(_ pattern: NSRegularExpression, _ text: String, _ template: String) -> String {
    pattern.stringByReplacingMatches(
      in: text, range: NSRange(location: 0, length: (text as NSString).length), withTemplate: template)
  }
}
