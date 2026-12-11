import Foundation

/// A JSON value, for the API's dynamic fields (error details) and the SDK contract's fixtures.
public enum JSONValue: Sendable, Equatable, Hashable {
  case null
  case bool(Bool)
  case number(Double)
  case string(String)
  case array([JSONValue])
  case object([String: JSONValue])

  /// Parses JSON text; nil when it isn't JSON.
  public static func parse(_ data: Data) -> JSONValue? {
    guard !data.isEmpty, let any = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) else { return nil }
    return JSONValue(any: any)
  }

  init?(any: Any) {
    switch any {
    case is NSNull: self = .null
    case let number as NSNumber:
      if CFGetTypeID(number) == CFBooleanGetTypeID() { self = .bool(number.boolValue) } else { self = .number(number.doubleValue) }
    case let string as String: self = .string(string)
    case let array as [Any]: self = .array(array.compactMap(JSONValue.init(any:)))
    case let object as [String: Any]: self = .object(object.compactMapValues(JSONValue.init(any:)))
    default: return nil
    }
  }

  /// The value as Foundation objects, for JSONSerialization.
  var foundation: Any {
    switch self {
    case .null: NSNull()
    case .bool(let value): value
    case .number(let value): value.rounded() == value && abs(value) < 1e15 ? Int64(value) as Any : value
    case .string(let value): value
    case .array(let values): values.map(\.foundation)
    case .object(let values): values.mapValues(\.foundation)
    }
  }

  /// The value as compact JSON text, with keys sorted.
  public var jsonData: Data {
    (try? JSONSerialization.data(withJSONObject: foundation, options: [.fragmentsAllowed, .sortedKeys, .withoutEscapingSlashes])) ?? Data()
  }

  public subscript(key: String) -> JSONValue? {
    if case .object(let values) = self { return values[key] }
    return nil
  }

  public var string: String? { if case .string(let value) = self { return value } else { return nil } }
  public var double: Double? { if case .number(let value) = self { return value } else { return nil } }
  public var int: Int? { double.map { Int($0) } }
  public var bool: Bool? { if case .bool(let value) = self { return value } else { return nil } }
  public var array: [JSONValue]? { if case .array(let values) = self { return values } else { return nil } }
  public var object: [String: JSONValue]? { if case .object(let values) = self { return values } else { return nil } }
  public var isNull: Bool { self == .null }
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
