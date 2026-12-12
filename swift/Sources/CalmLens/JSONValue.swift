import Foundation

/// A JSON value, for the API's dynamic fields (metadata values, error details) and the SDK contract's fixtures.
public enum JSONValue: Sendable, Equatable, Hashable {
  case null
  case bool(Bool)
  case number(Double)
  case string(String)
  case array([JSONValue])
  case object([String: JSONValue])

  /// Parses JSON text; nil when it isn't JSON.
  public static func parse(_ data: Data) -> JSONValue? {
    var parser = JSONParser(bytes: [UInt8](data))
    return try? parser.document()
  }

  /// Parses JSON text; nil when it isn't JSON.
  public static func parse(_ text: String) -> JSONValue? { parse(Data(text.utf8)) }

  /// The value as compact JSON text, with keys sorted, `/` unescaped and non-ASCII characters as they are.
  public var jsonData: Data { Data(jsonText.utf8) }

  /// The value as compact JSON text, with keys sorted.
  public var jsonText: String {
    var output = ""
    write(to: &output)
    return output
  }

  func write(to output: inout String) {
    switch self {
    case .null: output += "null"
    case .bool(let value): output += value ? "true" : "false"
    case .number(let value): output += JSONValue.numberText(value)
    case .string(let value): JSONValue.writeString(value, to: &output)
    case .array(let values):
      output += "["
      for (index, value) in values.enumerated() {
        if index > 0 { output += "," }
        value.write(to: &output)
      }
      output += "]"
    case .object(let values):
      output += "{"
      for (index, key) in values.keys.sorted().enumerated() {
        if index > 0 { output += "," }
        JSONValue.writeString(key, to: &output)
        output += ":"
        values[key]!.write(to: &output)
      }
      output += "}"
    }
  }

  /// A string as `JSON.stringify` writes it: only `"`, `\` and control characters escaped.
  public static func quoted(_ text: String) -> String {
    var output = ""
    writeString(text, to: &output)
    return output
  }

  static func writeString(_ text: String, to output: inout String) {
    output += "\""
    for scalar in text.unicodeScalars {
      switch scalar {
      case "\"": output += "\\\""
      case "\\": output += "\\\\"
      case "\n": output += "\\n"
      case "\r": output += "\\r"
      case "\t": output += "\\t"
      case "\u{08}": output += "\\b"
      case "\u{0C}": output += "\\f"
      default:
        if scalar.value < 0x20 {
          output += "\\u" + String(format: "%04x", scalar.value)
        } else {
          output.unicodeScalars.append(scalar)
        }
      }
    }
    output += "\""
  }

  /// A number as JavaScript's `String(number)` writes it.
  public static func numberText(_ value: Double) -> String {
    guard value.isFinite else { return "null" }
    if value == 0 { return "0" }
    if value.rounded() == value && abs(value) < 1e21 {
      if abs(value) < 9.007199254740992e15 { return String(Int64(value)) }
    }
    // Shortest round-trip digits, laid out like ECMAScript's Number::toString.
    let described = "\(abs(value))"
    let parts = described.lowercased().split(separator: "e", maxSplits: 1)
    let mantissa = String(parts[0])
    let exponent = parts.count > 1 ? Int(parts[1])! : 0
    let pieces = mantissa.split(separator: ".", maxSplits: 1, omittingEmptySubsequences: false)
    let whole = String(pieces[0])
    let fraction = pieces.count > 1 ? String(pieces[1]) : ""
    var digits = whole + fraction
    var point = whole.count + exponent
    let stripped = String(digits.drop { $0 == "0" })
    point -= digits.count - stripped.count
    digits = String(stripped.reversed().drop { $0 == "0" }.reversed())
    let size = digits.count
    let body: String
    if size <= point && point <= 21 {
      body = digits + String(repeating: "0", count: point - size)
    } else if point > 0 && point <= 21 {
      body = String(digits.prefix(point)) + "." + String(digits.dropFirst(point))
    } else if point > -6 && point <= 0 {
      body = "0." + String(repeating: "0", count: -point) + digits
    } else {
      let shown = size > 1 ? String(digits.prefix(1)) + "." + String(digits.dropFirst()) : digits
      body = shown + "e" + (point - 1 >= 0 ? "+" : "-") + String(abs(point - 1))
    }
    return (value < 0 ? "-" : "") + body
  }

  public subscript(key: String) -> JSONValue? {
    if case .object(let values) = self { return values[key] }
    return nil
  }

  public subscript(index: Int) -> JSONValue? {
    if case .array(let values) = self, values.indices.contains(index) { return values[index] }
    return nil
  }

  public var string: String? { if case .string(let value) = self { return value } else { return nil } }
  public var double: Double? { if case .number(let value) = self { return value } else { return nil } }
  /// The number when it is whole.
  public var int: Int? {
    guard let value = double, value.rounded() == value, abs(value) < 9.2e18 else { return nil }
    return Int(value)
  }
  public var bool: Bool? { if case .bool(let value) = self { return value } else { return nil } }
  public var array: [JSONValue]? { if case .array(let values) = self { return values } else { return nil } }
  public var object: [String: JSONValue]? { if case .object(let values) = self { return values } else { return nil } }
  public var isNull: Bool { self == .null }
}

extension JSONValue: Codable {
  public init(from decoder: any Decoder) throws {
    let container = try decoder.singleValueContainer()
    if container.decodeNil() {
      self = .null
    } else if let value = try? container.decode(Bool.self) {
      self = .bool(value)
    } else if let value = try? container.decode(Double.self) {
      self = .number(value)
    } else if let value = try? container.decode(String.self) {
      self = .string(value)
    } else if let value = try? container.decode([JSONValue].self) {
      self = .array(value)
    } else {
      self = .object(try container.decode([String: JSONValue].self))
    }
  }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .null: try container.encodeNil()
    case .bool(let value): try container.encode(value)
    case .number(let value):
      if value.rounded() == value && abs(value) < 9.007199254740992e15 {
        try container.encode(Int64(value))
      } else {
        try container.encode(value)
      }
    case .string(let value): try container.encode(value)
    case .array(let values): try container.encode(values)
    case .object(let values): try container.encode(values)
    }
  }
}

extension JSONValue: CustomStringConvertible {
  public var description: String { jsonText }
}

extension JSONValue: ExpressibleByStringLiteral, ExpressibleByIntegerLiteral, ExpressibleByBooleanLiteral,
  ExpressibleByDictionaryLiteral, ExpressibleByArrayLiteral, ExpressibleByNilLiteral, ExpressibleByFloatLiteral
{
  public init(stringLiteral value: String) { self = .string(value) }
  public init(integerLiteral value: Int) { self = .number(Double(value)) }
  public init(floatLiteral value: Double) { self = .number(value) }
  public init(booleanLiteral value: Bool) { self = .bool(value) }
  public init(dictionaryLiteral elements: (String, JSONValue)...) { self = .object(Dictionary(elements, uniquingKeysWith: { $1 })) }
  public init(arrayLiteral elements: JSONValue...) { self = .array(elements) }
  public init(nilLiteral: ()) { self = .null }
}

extension [String: JSONValue] {
  func string(_ key: String) -> String? { self[key]?.string }
  func number(_ key: String) -> Double? { self[key]?.double }
  func bool(_ key: String) -> Bool { self[key]?.bool ?? false }
  func object(_ key: String) -> [String: JSONValue]? { self[key]?.object }
  func array(_ key: String) -> [JSONValue] { self[key]?.array ?? [] }

  func requiredString(_ key: String) throws -> String {
    guard let value = self[key]?.string else { throw CalmLensError.invalidResponse("The response has no \(key)") }
    return value
  }
}

/// A strict JSON parser (RFC 8259), so parsing is the same on every platform.
struct JSONParser {
  struct Invalid: Error {}

  let bytes: [UInt8]
  var index = 0

  init(bytes: [UInt8]) { self.bytes = bytes }

  mutating func document() throws -> JSONValue {
    // A UTF-8 byte order mark is allowed before the value.
    if bytes.starts(with: [0xEF, 0xBB, 0xBF]) { index = 3 }
    let value = try parseValue(depth: 0)
    skipWhitespace()
    guard index == bytes.count else { throw Invalid() }
    return value
  }

  mutating func skipWhitespace() {
    while index < bytes.count, [0x20, 0x0A, 0x0D, 0x09].contains(bytes[index]) { index += 1 }
  }

  mutating func parseValue(depth: Int) throws -> JSONValue {
    guard depth < 512 else { throw Invalid() }
    skipWhitespace()
    guard index < bytes.count else { throw Invalid() }
    switch bytes[index] {
    case UInt8(ascii: "{"):
      index += 1
      var object: [String: JSONValue] = [:]
      skipWhitespace()
      if index < bytes.count, bytes[index] == UInt8(ascii: "}") {
        index += 1
        return .object(object)
      }
      while true {
        skipWhitespace()
        guard index < bytes.count, bytes[index] == UInt8(ascii: "\"") else { throw Invalid() }
        let key = try parseString()
        skipWhitespace()
        guard index < bytes.count, bytes[index] == UInt8(ascii: ":") else { throw Invalid() }
        index += 1
        object[key] = try parseValue(depth: depth + 1)
        skipWhitespace()
        guard index < bytes.count else { throw Invalid() }
        if bytes[index] == UInt8(ascii: ",") {
          index += 1
        } else if bytes[index] == UInt8(ascii: "}") {
          index += 1
          return .object(object)
        } else {
          throw Invalid()
        }
      }
    case UInt8(ascii: "["):
      index += 1
      var array: [JSONValue] = []
      skipWhitespace()
      if index < bytes.count, bytes[index] == UInt8(ascii: "]") {
        index += 1
        return .array(array)
      }
      while true {
        array.append(try parseValue(depth: depth + 1))
        skipWhitespace()
        guard index < bytes.count else { throw Invalid() }
        if bytes[index] == UInt8(ascii: ",") {
          index += 1
        } else if bytes[index] == UInt8(ascii: "]") {
          index += 1
          return .array(array)
        } else {
          throw Invalid()
        }
      }
    case UInt8(ascii: "\""): return .string(try parseString())
    case UInt8(ascii: "t"): try expect("true"); return .bool(true)
    case UInt8(ascii: "f"): try expect("false"); return .bool(false)
    case UInt8(ascii: "n"): try expect("null"); return .null
    default: return .number(try parseNumber())
    }
  }

  mutating func expect(_ word: String) throws {
    let utf8 = Array(word.utf8)
    guard index + utf8.count <= bytes.count, Array(bytes[index..<index + utf8.count]) == utf8 else { throw Invalid() }
    index += utf8.count
  }

  mutating func parseNumber() throws -> Double {
    let start = index
    func digits() -> Int {
      let from = index
      while index < bytes.count, (UInt8(ascii: "0")...UInt8(ascii: "9")).contains(bytes[index]) { index += 1 }
      return index - from
    }
    if index < bytes.count, bytes[index] == UInt8(ascii: "-") { index += 1 }
    guard index < bytes.count else { throw Invalid() }
    if bytes[index] == UInt8(ascii: "0") {
      index += 1
    } else if digits() == 0 {
      throw Invalid()
    }
    if index < bytes.count, bytes[index] == UInt8(ascii: ".") {
      index += 1
      guard digits() > 0 else { throw Invalid() }
    }
    if index < bytes.count, bytes[index] == UInt8(ascii: "e") || bytes[index] == UInt8(ascii: "E") {
      index += 1
      if index < bytes.count, bytes[index] == UInt8(ascii: "+") || bytes[index] == UInt8(ascii: "-") { index += 1 }
      guard digits() > 0 else { throw Invalid() }
    }
    guard let value = Double(String(decoding: bytes[start..<index], as: UTF8.self)) else { throw Invalid() }
    return value
  }

  mutating func parseString() throws -> String {
    index += 1
    var scalars = String.UnicodeScalarView()
    var run = index
    func flush(_ end: Int) throws {
      guard run < end else { return }
      guard let text = String(bytes: bytes[run..<end], encoding: .utf8) else { throw Invalid() }
      scalars.append(contentsOf: text.unicodeScalars)
    }
    while true {
      guard index < bytes.count else { throw Invalid() }
      let byte = bytes[index]
      if byte == UInt8(ascii: "\"") {
        try flush(index)
        index += 1
        return String(scalars)
      }
      if byte < 0x20 { throw Invalid() }
      if byte != UInt8(ascii: "\\") {
        index += 1
        continue
      }
      try flush(index)
      index += 1
      guard index < bytes.count else { throw Invalid() }
      let escape = bytes[index]
      index += 1
      switch escape {
      case UInt8(ascii: "\""): scalars.append("\"")
      case UInt8(ascii: "\\"): scalars.append("\\")
      case UInt8(ascii: "/"): scalars.append("/")
      case UInt8(ascii: "b"): scalars.append("\u{08}")
      case UInt8(ascii: "f"): scalars.append("\u{0C}")
      case UInt8(ascii: "n"): scalars.append("\n")
      case UInt8(ascii: "r"): scalars.append("\r")
      case UInt8(ascii: "t"): scalars.append("\t")
      case UInt8(ascii: "u"):
        var unit = try hex4()
        if (0xD800...0xDBFF).contains(unit), index + 1 < bytes.count, bytes[index] == UInt8(ascii: "\\"),
          bytes[index + 1] == UInt8(ascii: "u")
        {
          let saved = index
          index += 2
          let low = try hex4()
          if (0xDC00...0xDFFF).contains(low) {
            unit = 0x10000 + ((unit - 0xD800) << 10) + (low - 0xDC00)
          } else {
            index = saved
          }
        }
        // A lone surrogate becomes U+FFFD, as JavaScript's TextEncoder writes it.
        scalars.append(Unicode.Scalar(unit) ?? "\u{FFFD}")
      default: throw Invalid()
      }
      run = index
    }
  }

  mutating func hex4() throws -> UInt32 {
    guard index + 4 <= bytes.count, let value = UInt32(String(decoding: bytes[index..<index + 4], as: UTF8.self), radix: 16) else {
      throw Invalid()
    }
    index += 4
    return value
  }
}
