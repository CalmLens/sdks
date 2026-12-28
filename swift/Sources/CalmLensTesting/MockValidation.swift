import CalmLensServer
import Foundation

/// The messages the mock's validation refusals carry, read from the API's own
/// (``MockValidationMessages``), so a refusal reads like the API's `validation/invalid-request`.
/// A missing field's value is `nil` (zod's `undefined`); a JSON `null` is ``J/null``.
enum MockValidation {
  /// The SDK operation each API route answers, by method and path (`*` for an ID), under the name
  /// the message table gives its request. The first matching route counts.
  static let routeOperations: [(route: String, operation: String)] = [
    ("GET projects/*/events", "events.list"),
    ("PUT projects/*/lenses", "lenses.ensure"),
    ("GET projects/*/lenses", "lenses.list"),
    ("POST projects/*/lenses", "lenses.create"),
    ("GET projects/*/folders", "folders.list"),
    ("POST projects/*/folders", "folders.create"),
    ("GET projects/*/authors", "authors.list"),
    ("PATCH projects/*/authors/*", "authors.update"),
    ("GET projects/*/authors/*/signals", "authors.listSignals"),
    ("GET projects/*/domains", "domains.list"),
    ("POST projects/*/domains", "domains.create"),
    ("GET projects/*/shared-pages", "sharedPages.list"),
    ("POST projects/*/shared-pages", "sharedPages.create"),
    ("GET projects/*/hash-lists", "hashLists.list"),
    ("POST projects/*/hash-lists", "hashLists.create"),
    ("PUT projects/*/policy", "policies.assign"),
    ("GET projects/*/assets", "assets.list"),
    ("POST projects/*/assets", "assets.create"),
    ("GET projects/*/assets/search", "assets.search"),
    ("GET projects/*/assets/by-external-id/*", "assets.retrieveByExternalId"),
    ("POST projects/*/assets/batch", "assets.batch"),
    ("GET projects/*/uploaders", "uploaders.list"),
    ("POST projects/*/uploaders", "uploaders.create"),
    ("PUT projects/*/uploaders", "uploaders.ensure"),
    ("GET uploaders/*", "uploaders.retrieve"),
    ("PATCH uploaders/*", "uploaders.update"),
    ("DELETE uploaders/*", "uploaders.delete"),
    ("GET projects/*/settings", "projects.retrieveSettings"),
    ("GET projects/*/usage", "projects.retrieveUsage"),
    ("PUT projects/*/settings", "projects.replaceSettings"),
    ("PATCH projects/*/settings", "projects.updateSettings"),
    ("GET projects/*/metadata-fields", "metadataFields.list"),
    ("POST projects/*/metadata-fields", "metadataFields.create"),
    ("PUT projects/*/metadata-fields", "metadataFields.ensure"),
    ("GET projects/*/metadata-fields/*", "metadataFields.retrieve"),
    ("PATCH projects/*/metadata-fields/*", "metadataFields.update"),
    ("DELETE projects/*/metadata-fields/*", "metadataFields.delete"),
    ("GET assets/*", "assets.retrieve"),
    ("PATCH assets/*", "assets.update"),
    ("GET assets/*/children", "assets.listChildren"),
    ("GET assets/*/versions", "assets.listVersions"),
    ("GET assets/*/timeline", "assets.listTimeline"),
    ("POST assets/*/restore", "assets.restore"),
    ("POST assets/*/rollback", "assets.rollback"),
    ("GET assets/*/similar", "assets.findSimilar"),
    ("POST assets/*/decisions", "assets.decide"),
    ("POST assets/*/review-requests", "assets.requestReview"),
    ("POST assets/*/move", "assets.move"),
    ("POST assets/*/classify-features", "assets.classifyFeatures"),
    ("POST assets/*/parts", "assets.uploadPart"),
    ("GET folders", "folders.list"),
    ("PATCH folders/*", "folders.update"),
    ("POST folders/*/move", "folders.move"),
    ("PATCH hash-lists/*", "hashLists.update"),
    ("GET hash-lists/*/entries", "hashLists.listEntries"),
    ("POST hash-lists/*/entries", "hashLists.addEntry"),
    ("GET policies", "policies.list"),
    ("POST policies", "policies.create"),
    ("PATCH policies/*", "policies.update"),
    ("POST policies/*/reset", "policies.reset"),
    ("POST policies/*/upgrade", "policies.upgrade"),
    ("PUT policies/*/automatic-updates", "policies.setAutomaticUpdates"),
    ("PATCH lenses/*", "lenses.update"),
    ("PATCH domains/*", "domains.update"),
    ("PATCH shared-pages/*", "sharedPages.update"),
    ("POST projects/*/discussion-imports", "discussions.import"),
    ("GET projects/*/threads", "threads.list"),
    ("POST projects/*/threads", "threads.create"),
    ("GET projects/*/posts", "posts.list"),
    ("PATCH threads/*", "threads.update"),
    ("PATCH posts/*", "posts.update"),
    ("POST posts/*/decisions", "posts.decide"),
  ]

  /// The SDK operation whose request `method` sends to the path `parts`, nil for one the table
  /// doesn't cover (such as a browser upload through an uploader).
  static func operationFor(_ method: String, _ parts: [String]) -> String? {
    routeOperations.first { route, _ in
      let words = route.split(whereSeparator: { $0 == " " || $0 == "/" }).map(String.init)
      let pattern = words.dropFirst()
      return words.first == method && pattern.count == parts.count
        && zip(pattern, parts).allSatisfy { want, part in want == "*" || want == part }
    }?.operation
  }

  /// The issue message the API gives for `code` at `path` (`.`-separated, array items by index) in
  /// a request `operation` sends (a JavaScript method path such as `assets.decide`): `value` is what
  /// was sent there (nil for a missing field), `key` an unknown field's name (or the field a sort
  /// lists twice) and `variant` the reason for a refusal that has one, such as `too-long`. A field
  /// the API reads with `z.coerce.number()` has its value read as JavaScript's Number does.
  /// "Invalid input" when the table has no message for it.
  static func message(
    _ operation: String?, _ path: String, _ code: String, _ value: J? = nil, key: String? = nil, variant: String? = nil
  ) -> String {
    let base = "\(operation ?? "") \(pattern(path)) \(code)"
    guard
      let index = variant.flatMap({ MockValidationMessages.index["\(base) \($0)"] }) ?? MockValidationMessages.index[base]
    else { return "Invalid input" }

    var value = value
    if coerced(operation, path) { value = J(MockJsNumber.read(value)) }
    return MockValidationMessages.messages[index]
      .replacingOccurrences(of: "{received}", with: receivedType(value))
      .replacingOccurrences(of: "{number}", with: fractional(value) ? "int" : "number")
      .replacingOccurrences(of: "{key}", with: key ?? "")
  }

  /// The API's refusal for one issue: `validation/invalid-request` (400) with its message, which
  /// leads with the path unless the issue is about the whole request.
  static func failure(
    _ operation: String?, _ path: String, _ code: String, _ value: J? = nil, key: String? = nil, variant: String? = nil
  ) -> Failure {
    let issue = message(operation, path, code, value, key: key, variant: variant)
    let details: J = ["issues": [["path": J(path), "message": J(issue), "code": J(code)]]]
    return Failure(
      ErrorCodes.validationInvalidRequest, path.isEmpty ? issue : "\(path): \(issue)", details: details, status: 400)
  }

  /// zod's name for the type of a JSON value.
  static func receivedType(_ value: J?) -> String {
    guard let value else { return "undefined" }
    switch value.kind {
    case .null: return "null"
    case .array: return "array"
    case .string: return "string"
    case .bool: return "boolean"
    case .number(let number): return number.isNaN ? "NaN" : "number"
    case .object: return "object"
    }
  }

  /// Whether a value is a finite number that isn't whole, which zod expects as an `int`.
  static func fractional(_ value: J?) -> Bool {
    guard let number = value?.double else { return false }
    return number.isFinite && number.rounded(.towardZero) != number
  }

  /// Whether the API reads the field at `path` of `operation`'s request with `z.coerce.number()`.
  static func coerced(_ operation: String?, _ path: String) -> Bool {
    MockValidationMessages.coerced.contains("\(operation ?? "") \(pattern(path))")
  }

  /// The value at `key` of an object, or nil when it has no such key (or isn't an object).
  static func at(_ object: J, _ key: String) -> J? { object.isObject && object.has(key) ? object[key] : nil }

  /// A path with each array index as `*`, as the message table keys it.
  private static func pattern(_ path: String) -> String {
    var segments = path.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
    // Ruby's split, which the other mocks follow, drops trailing empty segments.
    while segments.last == "" { segments.removeLast() }
    return segments.map { segment in
      !segment.isEmpty && segment.allSatisfy({ ("0"..."9").contains($0) }) ? "*" : segment
    }.joined(separator: ".")
  }
}

/// Numbers as the API's `z.coerce.number()` fields read them, for the mock's validation.
enum MockJsNumber {
  /// A value as JavaScript's Number reads it: text as a decimal (or 0x/0o/0b) number, empty text
  /// as 0, true as 1, false and null as 0, a number as it is and anything else (a missing value, an
  /// array or an object) as NaN.
  static func read(_ value: J?) -> Double {
    guard let value else { return .nan }
    switch value.kind {
    case .number(let number): return number
    case .bool(let flag): return flag ? 1 : 0
    case .null: return 0
    case .string(let text): return readText(text)
    case .array, .object: return .nan
    }
  }

  static func readText(_ text: String) -> Double {
    let text = text.trimmingCharacters(in: CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: "\u{FEFF}")))
    if text.isEmpty { return 0 }
    if text == "Infinity" || text == "+Infinity" { return .infinity }
    if text == "-Infinity" { return -.infinity }
    if let radix = radixNumber(text) { return radix }
    guard decimal(text) else { return .nan }
    return strtod(text, nil)
  }

  /// A `0x`, `0o` or `0b` number, nil for other text.
  static func radixNumber(_ text: String) -> Double? {
    let characters = Array(text)
    guard characters.count > 2, characters[0] == "0" else { return nil }
    let radix: Int
    switch characters[1] {
    case "x", "X": radix = 16
    case "o", "O": radix = 8
    case "b", "B": radix = 2
    default: return nil
    }
    var number = 0.0
    for character in characters.dropFirst(2) {
      guard character.isASCII, let digit = character.hexDigitValue, digit < radix else { return nil }
      number = number * Double(radix) + Double(digit)
    }
    return number
  }

  /// Whether text is a decimal number: `[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?`, ASCII digits only.
  static func decimal(_ text: String) -> Bool {
    var characters = Substring(text)
    let isDigit = { (character: Character) in ("0"..."9").contains(character) }
    if let first = characters.first, first == "+" || first == "-" { characters = characters.dropFirst() }
    let whole = characters.prefix(while: isDigit)
    characters = characters.dropFirst(whole.count)
    var fraction = Substring("")
    if characters.first == "." {
      characters = characters.dropFirst()
      fraction = characters.prefix(while: isDigit)
      characters = characters.dropFirst(fraction.count)
    }
    if whole.isEmpty && fraction.isEmpty { return false }
    if let marker = characters.first, marker == "e" || marker == "E" {
      characters = characters.dropFirst()
      if let sign = characters.first, sign == "+" || sign == "-" { characters = characters.dropFirst() }
      let exponent = characters.prefix(while: isDigit)
      if exponent.isEmpty { return false }
      characters = characters.dropFirst(exponent.count)
    }
    return characters.isEmpty
  }
}
