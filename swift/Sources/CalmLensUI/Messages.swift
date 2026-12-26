import Foundation

#if SWIFT_PACKAGE
  private let resources = Bundle.module
#else
  // Built into another module (the React Native package's pod), with the messages in its bundle.
  private final class BundleToken {}
  private let resources: Bundle = {
    let host = Bundle(for: BundleToken.self)
    return host.url(forResource: "CalmLensUI", withExtension: "bundle").flatMap(Bundle.init(url:)) ?? host
  }()
#endif

/// The text a CalmLens view shows, by key: the same keys and defaults as the JavaScript and Android
/// views, from the SDK contract's `ui-messages.json`. Keys other than the named ones are error
/// codes, so any ``CalmLensError`` code can have its own message. Override some to translate or
/// reword them:
///
/// ```swift
/// CalmLensComments(projectId: "proj_…", thread: "article-1", messages: .comments.with(["post": "Send"]))
/// ```
public struct CalmLensMessages: Sendable, Equatable {
  private let values: [String: String]

  init(_ values: [String: String]) { self.values = values }

  /// The message for `key`, or the key itself when there is none.
  public subscript(key: String) -> String { values[key] ?? key }

  /// Whether there is a message for `key`, such as an error code.
  public func has(_ key: String) -> Bool { values[key] != nil }

  /// The message for `key` with each `{name}` replaced by its value.
  public func format(_ key: String, _ values: [String: CustomStringConvertible]) -> String { Self.fill(self[key], values) }

  /// The message for an error code, or the generic failure message.
  public func error(_ code: String?) -> String { code.flatMap { has($0) ? self[$0] : nil } ?? self["failed"] }

  /// These messages with `overrides` replacing some of them.
  public func with(_ overrides: [String: String]) -> CalmLensMessages { CalmLensMessages(values.merging(overrides) { $1 }) }

  /// The comments view's defaults.
  public static let comments = load("comments")
  /// The reviews view's defaults.
  public static let reviews = load("reviews")
  /// The uploader's and asset view's defaults.
  public static let uploader = load("uploader")
  /// The standalone composer's defaults.
  public static let composer = load("composer")
  /// The standalone document, spreadsheet and video viewers' defaults.
  public static let viewer = load("viewer")
  /// The chat's defaults.
  public static let chat = load("chat")
  /// The report dialog's defaults.
  public static let report = load("report")
  /// The photo editor's defaults. Its uploads show the uploader's.
  public static let photos = load("photos")
  /// The review queue's defaults.
  public static let queue = load("queue")
  /// The page strip's defaults.
  public static let pages = load("pages")

  private static func load(_ view: String) -> CalmLensMessages {
    guard let url = resources.url(forResource: "ui-messages", withExtension: "json"), let data = try? Data(contentsOf: url),
      let all = try? JSONSerialization.jsonObject(with: data) as? [String: [String: String]], let messages = all[view]
    else { fatalError("CalmLens: ui-messages.json is missing from the library") }
    return CalmLensMessages(messages)
  }

  static func fill(_ message: String, _ values: [String: CustomStringConvertible]) -> String {
    var out = ""
    var rest = Substring(message)
    while let open = rest.firstIndex(of: "{"), let close = rest[open...].firstIndex(of: "}") {
      let name = String(rest[rest.index(after: open)..<close])
      out += rest[..<open]
      if let value = values[name], !name.isEmpty, name.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "_" }) {
        out += value.description
      } else {
        out += rest[open...close]
      }
      rest = rest[rest.index(after: close)...]
    }
    return out + rest
  }
}
