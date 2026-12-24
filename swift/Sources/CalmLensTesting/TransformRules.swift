import CalmLensServer
import Foundation

/// The selector rules every SDK writes transforms by (Ruby `Transforms`), as the mock CDN reads them.
private enum MockTransforms {
  // Options that hold colours, written as hex without `#` in a selector.
  static let colourKeys = ["background", "border.color", "tint", "duotone.dark", "duotone.light", "colorize.color", "outline.color", "replaceColor.from", "replaceColor.to", "makeTransparent.color", "shadow.color", "trim.border.color", "overlays.*.color", "overlays.*.strokeColor", "overlays.*.background"]
  static let optionName = #"\A[a-z][a-zA-Z0-9]*\z"#
  static let hexColour = #"\A#((?:[0-9A-Fa-f]{3}){1,2}|(?:[0-9A-Fa-f]{4}){1,2})\z"#
  /// A list item's index in a selector key (`overlays.0.asset`): no leading zeros.
  static let indexPart = #"\A(?:0|[1-9][0-9]{0,2})\z"#

  /// The key as `colourKeys` writes it: a list item's index as `*`.
  static func colourKey(_ key: String) -> String {
    key.split(separator: ".", omittingEmptySubsequences: false).map { transformMatches(String($0), indexPart) ? "*" : String($0) }
      .joined(separator: ".")
  }
}

nonisolated(unsafe) private var transformPatterns: [String: NSRegularExpression] = [:]
private let transformPatternsLock = NSLock()

/// Whether the whole pattern (with its own `\A`/`\z`) matches `text`.
private func transformMatches(_ text: String, _ pattern: String) -> Bool {
  transformPatternsLock.lock()
  let regex: NSRegularExpression
  if let cached = transformPatterns[pattern] {
    regex = cached
  } else {
    regex = try! NSRegularExpression(pattern: pattern)
    transformPatterns[pattern] = regex
  }
  transformPatternsLock.unlock()
  return regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil
}

/// The CDN's checks beyond the schema that a transform can be drawn (validateTransformOptions):
/// overlay text the fonts can draw, and colour options that are colours. The mock CDN refuses them
/// as `transform-options/invalid` and the mock API refuses a lens with them.
enum TransformDrawing {
  /// A colour: hex RGB or RGBA (3, 4, 6 or 8 digits), the `#` optional, or `transparent`.
  static let colour = #"\A#?(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})\z"#
  /// The characters overlay text may use, which every overlay font draws: printable ASCII, Latin-1
  /// less the soft hyphen, common Central/Eastern European Latin Extended-A letters, common
  /// punctuation, and newline.
  static let latinExtACharacters = "ĀāĂăĄąĆćČčĎďĒēĘęĚěĞğĪīİıŁłŃńŇňŌōŐőŒœŘřŚśŞşŠšŤťŪūŮůŰűŹźŻżŽž"
  static let overlayCharacters: Set<Unicode.Scalar> = {
    var characters = Set((0x20...0x7e).compactMap { Unicode.Scalar(UInt32($0)) })
    characters.formUnion((0xa0...0xff).filter { $0 != 0xad }.compactMap { Unicode.Scalar(UInt32($0)) })
    characters.formUnion(latinExtACharacters.unicodeScalars)
    characters.formUnion("‘’‚“”„–—…•€™‹›\n".unicodeScalars)
    return characters
  }()
  static let colourMessage = "Use a hex colour, such as `ff0000`, `ff000080` with alpha, or `transparent`."

  /// Each field the checks refuse (dotted, list items by index), with the API's message.
  static func issues(_ options: J) -> [(field: String, message: String)] {
    guard options.isObject else { return [] }

    var found: [(field: String, message: String)] = []
    for (index, overlay) in options["overlays"].items.enumerated() {
      let text = overlay.isObject ? overlay["text"].string : nil
      var unsupported: [Unicode.Scalar] = []
      for scalar in text?.unicodeScalars ?? "".unicodeScalars where !overlayCharacters.contains(scalar) && !unsupported.contains(scalar) {
        unsupported.append(scalar)
      }
      if unsupported.isEmpty { continue }

      let characters = unsupported.map { JSONValue.quoted(String($0)) }.joined(separator: ", ")
      found.append(
        ("overlays.\(index).text", "The overlay fonts can't draw \(characters). Use Western European (Latin-1) letters, digits and common punctuation."))
    }
    for key in MockTransforms.colourKeys {
      for (field, value) in colourValues(options, key.split(separator: ".").map(String.init), []) {
        if let text = value.string, text != "transparent", !transformMatches(text, colour) { found.append((field, colourMessage)) }
      }
    }
    return found
  }

  /// The values at a colour key's parts (`*` for each item of a list), with their dotted fields.
  static func colourValues(_ value: J, _ parts: [String], _ path: [String]) -> [(String, J)] {
    guard let part = parts.first else { return [(path.joined(separator: "."), value)] }
    let rest = Array(parts.dropFirst())
    if part == "*" {
      guard let items = value.array else { return [] }
      return items.enumerated().flatMap { index, item in colourValues(item, rest, path + [String(index)]) }
    }
    guard value.isObject else { return [] }

    let child = value[part]
    return child.isNull ? [] : colourValues(child, rest, path + [part])
  }
}

/// The CDN's rules for transforms: options checked against the image transform schema
/// (`TransformSchema.json`), and selectors read as the CDN reads them. Only the mock CDN uses them:
/// the real client leaves these checks to the CDN.
enum TransformRules {
  /// A selector the CDN refuses as `transform/invalid`.
  struct InvalidSelector: Error, CustomStringConvertible {
    let selector: String
    var description: String { "Invalid transform selector \(JSONValue.quoted(selector))" }
  }

  static let schema = J(TransformSchema.json)
  static let number = #"\A-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?\z"#
  static let lens = #"\A[a-z0-9-]{1,50}\z"#

  /// Checks transform options against the image transform schema, as the CDN does: the dotted keys
  /// it doesn't know, and those whose values it refuses (or that are required and missing) or that
  /// TransformDrawing refuses. Null options are left out of a selector, so they are not checked.
  static func check(_ options: J) -> (unknown: [String], invalid: [String]) {
    var unknown: [String] = []
    var invalid: [String] = []
    checkRule(schema, options, "", &unknown, &invalid)
    var refused: [String] = []
    for key in invalid + TransformDrawing.issues(options).map(\.field) where !refused.contains(key) { refused.append(key) }
    return (unknown, refused)
  }

  static func checkRule(_ schema: J, _ value: J, _ key: String, _ unknown: inout [String], _ invalid: inout [String]) {
    let rule = schema.has("oneOf") ? schema["oneOf"].items.first { ruleType($0["type"].string, value) } : schema
    guard let rule, ruleAllows(rule, value) else { return invalid.append(key) }
    if rule["type"].string == "array" { return checkItems(rule, value, key, &unknown, &invalid) }
    guard rule["type"].string == "object" else { return }

    let path = { (name: String) in key.isEmpty ? name : "\(key).\(name)" }
    for name in rule["required"].items.compactMap(\.string) where value[name].isNull { invalid.append(path(name)) }
    for name in value.keys.sorted(by: { $0.utf8.lexicographicallyPrecedes($1.utf8) }) {
      let item = value[name]
      if item.isNull { continue }

      if rule["properties"].has(name) {
        checkRule(rule["properties"][name], item, path(name), &unknown, &invalid)
      } else {
        unknown.append(path(name))
      }
    }
  }

  /// Checks each item of a list under its index (`overlays.0.asset`).
  static func checkItems(_ rule: J, _ items: J, _ key: String, _ unknown: inout [String], _ invalid: inout [String]) {
    for (index, item) in items.items.enumerated() { checkRule(rule["items"], item, "\(key).\(index)", &unknown, &invalid) }
  }

  static func ruleAllows(_ rule: J, _ value: J) -> Bool {
    guard ruleType(rule["type"].string, value) else { return false }
    if rule.has("enum") && !rule["enum"].items.contains(value) { return false }
    if let minimum = rule["minimum"].double, !(value.double.map { $0 >= minimum } ?? false) { return false }
    if let maximum = rule["maximum"].double, !(value.double.map { $0 <= maximum } ?? false) { return false }
    if let maxItems = rule["maxItems"].int {
      let length = value.array?.count ?? value.string?.count ?? 0
      if length > maxItems { return false }
    }
    return true
  }

  static func ruleType(_ type: String?, _ value: J) -> Bool {
    switch type {
    case "object": value.isObject
    case "array": value.isArray
    case "string": value.isString
    case "boolean": value.isBool
    case "number": value.double?.isFinite ?? false
    case "integer": value.double.map { $0.isFinite && $0 == $0.rounded(.down) } ?? false
    default: true
    }
  }

  /// Reads a CDN selector, the path text after the resource as sent (still percent-encoded), as the
  /// CDN does: an optional first `@lens`, then `key=value` options with dotted keys for nested ones
  /// and a list item's index for an item of a list (`overlays.0.asset`, numbered from 0 with none
  /// missing; a bare key is `true`). Values are numbers, `true`, `false`, hex colours (`#` added)
  /// for colour options, or text. Throws ``InvalidSelector`` on anything the CDN refuses as
  /// `transform/invalid`. Used by the mock CDN.
  /// - Returns: the lens and the options, each nil when absent.
  static func parseSelector(_ selector: String) throws -> (lens: String?, options: J?) {
    if selector.isEmpty { return (nil, nil) }
    if selector.contains("/") { throw InvalidSelector(selector: selector) }

    var entries = selector.split(separator: ",", omittingEmptySubsequences: false).map(String.init)
    var lens: String?
    if entries[0].hasPrefix("@") {
      let text = try selectorText(String(entries.removeFirst().dropFirst()), selector)
      if !transformMatches(text, Self.lens) { throw InvalidSelector(selector: selector) }
      lens = text
    }
    if entries.isEmpty { return (lens, nil) }

    let options = J.object()
    for entry in entries { try addSelectorEntry(options, entry, selector) }
    try selectorLists(options, selector)
    return (lens, options)
  }

  /// Makes each object keyed by indexes a list: indexes only, numbered from 0, each item an object.
  static func selectorLists(_ options: J, _ selector: String) throws {
    for (name, value) in options.entries where value.isObject {
      try selectorLists(value, selector)
      let names = value.keys
      guard names.contains(where: { transformMatches($0, MockTransforms.indexPart) }) else { continue }

      let indexes = names.map { transformMatches($0, MockTransforms.indexPart) ? Int($0) ?? -1 : -1 }.sorted()
      let items = indexes.enumerated().map { position, index in index == position ? value[String(index)] : J.null }
      guard items.allSatisfy(\.isObject) else { throw InvalidSelector(selector: selector) }

      options[name] = J(items)
    }
  }

  static func addSelectorEntry(_ options: J, _ entry: String, _ selector: String) throws {
    let invalid = InvalidSelector(selector: selector)
    if entry.isEmpty || entry.hasPrefix("@") { throw invalid }

    let pair = entry.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
    let key = pair[0]
    let parts = key.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
    guard transformMatches(parts[0], MockTransforms.optionName),
      parts.allSatisfy({ transformMatches($0, MockTransforms.optionName) || transformMatches($0, MockTransforms.indexPart) })
    else { throw invalid }

    let value = pair.count == 1 ? J(true) : selectorValue(key, try selectorText(pair[1], selector))
    if value.string == "" { throw invalid }

    var target = options
    for part in parts.dropLast() {
      if !target.has(part) {
        target[part] = J.object()
      } else if !target[part].isObject {
        throw invalid
      }
      target = target[part]
    }
    if target.has(parts[parts.count - 1]) { throw invalid }

    target[parts[parts.count - 1]] = value
  }

  /// Options that are text even when it reads as a number, such as `aspectRatio=1.5`.
  static let textKeys: Set<String> = ["overlays.*.text", "pages", "aspectRatio"]

  static func selectorValue(_ key: String, _ text: String) -> J {
    if text.isEmpty || textKeys.contains(MockTransforms.colourKey(key)) { return J(text) }
    if MockTransforms.colourKeys.contains(MockTransforms.colourKey(key)) && transformMatches("#\(text)", MockTransforms.hexColour) {
      return J("#\(text.lowercased())")
    }
    if transformMatches(text, number), let parsed = Double(text) { return J(parsed) }
    if text == "true" || text == "false" { return J(text == "true") }

    return J(text)
  }

  /// Percent-decodes selector text, refusing malformed escapes and text that isn't UTF-8.
  static func selectorText(_ text: String, _ selector: String) throws -> String {
    let source = Array(text.utf8)
    var bytes: [UInt8] = []
    var index = 0
    while index < source.count {
      guard source[index] == UInt8(ascii: "%") else {
        bytes.append(source[index])
        index += 1
        continue
      }
      guard index + 2 < source.count, let high = selectorHex(source[index + 1]), let low = selectorHex(source[index + 2]) else {
        throw InvalidSelector(selector: selector)
      }
      bytes.append(high << 4 | low)
      index += 3
    }
    guard let decoded = String(data: Data(bytes), encoding: .utf8) else { throw InvalidSelector(selector: selector) }
    return decoded
  }

  private static func selectorHex(_ byte: UInt8) -> UInt8? {
    switch byte {
    case UInt8(ascii: "0")...UInt8(ascii: "9"): byte - UInt8(ascii: "0")
    case UInt8(ascii: "a")...UInt8(ascii: "f"): byte - UInt8(ascii: "a") + 10
    case UInt8(ascii: "A")...UInt8(ascii: "F"): byte - UInt8(ascii: "A") + 10
    default: nil
    }
  }
}
