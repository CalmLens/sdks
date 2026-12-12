@_exported import CalmLens
import Foundation

/// A value the API sends or receives: every result and option type. Each keeps the fields this
/// version of the SDK doesn't know in `additionalFields`, so it re-encodes as it was sent.
public protocol CalmLensModel: Codable, Sendable, Hashable {
  /// The fields this version of the SDK knows, by their names in the API.
  static var knownKeys: Set<String> { get }
  var additionalFields: [String: JSONValue] { get set }
}

extension CalmLensModel {
  /// The value as JSON, with the API's field names.
  public var json: JSONValue { (try? JSONCoding.value(of: self)) ?? .null }
}

/// A value the API returns, with what the API answered to the request that returned it.
public protocol CalmLensResult: CalmLensModel {
  var lastResponse: LastResponse? { get set }
}

/// Keeps a result's ``LastResponse`` out of its comparisons and hashing.
@propertyWrapper
public struct ResponseMetadata: Sendable, Hashable {
  public var wrappedValue: LastResponse?
  public init(wrappedValue: LastResponse? = nil) { self.wrappedValue = wrappedValue }
  public static func == (lhs: ResponseMetadata, rhs: ResponseMetadata) -> Bool { true }
  public func hash(into hasher: inout Hasher) {}
}

/// A string the API limits to a documented set of values, open to values added later, so a new
/// value never fails a response. Compare with the static values, such as `.blocked`.
public protocol CalmLensOpenEnum: RawRepresentable, Codable, Sendable, Hashable, ExpressibleByStringLiteral,
  CustomStringConvertible
where RawValue == String, StringLiteralType == String {
  init(rawValue: String)
  static var allCases: [Self] { get }
}

extension CalmLensOpenEnum {
  public init(stringLiteral value: String) { self.init(rawValue: value) }
  public init(from decoder: any Decoder) throws { self.init(rawValue: try decoder.singleValueContainer().decode(String.self)) }
  public func encode(to encoder: any Encoder) throws {
    var container = encoder.singleValueContainer()
    try container.encode(rawValue)
  }
  public var description: String { rawValue }
  /// Whether the API documents this value; false for one added after this version of the SDK.
  public var isKnown: Bool { Self.allCases.contains(self) }
}

/// An option that can be cleared: `.null` sends `null` (such as `externalId: .null` to remove an
/// asset's external ID), `.value` sends the value. Leave the option `nil` to send nothing.
public enum Nullable<Wrapped: Codable & Sendable & Hashable>: Codable, Sendable, Hashable {
  case null
  case value(Wrapped)

  /// The value, or nil for `.null`.
  public var value: Wrapped? {
    if case .value(let wrapped) = self { return wrapped }
    return nil
  }

  public init(_ value: Wrapped?) { self = value.map(Nullable.value) ?? .null }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.singleValueContainer()
    self = container.decodeNil() ? .null : .value(try container.decode(Wrapped.self))
  }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .null: try container.encodeNil()
    case .value(let wrapped): try container.encode(wrapped)
    }
  }
}

extension Nullable: ExpressibleByUnicodeScalarLiteral, ExpressibleByExtendedGraphemeClusterLiteral, ExpressibleByStringLiteral
where Wrapped: ExpressibleByStringLiteral, Wrapped.StringLiteralType == String {
  public init(stringLiteral value: String) { self = .value(Wrapped(stringLiteral: value)) }
  public init(unicodeScalarLiteral value: String) { self = .value(Wrapped(stringLiteral: value)) }
  public init(extendedGraphemeClusterLiteral value: String) { self = .value(Wrapped(stringLiteral: value)) }
}

extension Nullable: ExpressibleByIntegerLiteral where Wrapped: ExpressibleByIntegerLiteral {
  public init(integerLiteral value: Wrapped.IntegerLiteralType) { self = .value(Wrapped(integerLiteral: value)) }
}

extension Nullable: ExpressibleByFloatLiteral where Wrapped: ExpressibleByFloatLiteral {
  public init(floatLiteral value: Wrapped.FloatLiteralType) { self = .value(Wrapped(floatLiteral: value)) }
}

extension Nullable: ExpressibleByBooleanLiteral where Wrapped: ExpressibleByBooleanLiteral {
  public init(booleanLiteral value: Wrapped.BooleanLiteralType) { self = .value(Wrapped(booleanLiteral: value)) }
}

/// A coding key for any field name.
public struct JSONKey: CodingKey, Hashable, Sendable, ExpressibleByStringLiteral {
  public let stringValue: String
  public init(stringValue: String) { self.stringValue = stringValue }
  public init(stringLiteral value: String) { stringValue = value }
  public var intValue: Int? { nil }
  public init?(intValue: Int) { nil }
}

extension KeyedDecodingContainer where Key == JSONKey {
  /// A field that may be `null`: nil when absent, `.null` when null.
  public func decodeNullable<T>(_ type: T.Type, forKey key: JSONKey) throws -> Nullable<T>? {
    guard contains(key) else { return nil }
    return try decodeNil(forKey: key) ? .null : .value(try decode(T.self, forKey: key))
  }

  /// Every field not in `known`, and every known one sent as null, so it re-encodes as null.
  public func unknownFields(known: Set<String>) throws -> [String: JSONValue] {
    var fields: [String: JSONValue] = [:]
    for key in allKeys {
      if !known.contains(key.stringValue) {
        fields[key.stringValue] = try decode(JSONValue.self, forKey: key)
      } else if try decodeNil(forKey: key) {
        fields[key.stringValue] = .null
      }
    }
    return fields
  }
}

extension KeyedEncodingContainer where Key == JSONKey {
  public mutating func encodeNullable<T>(_ value: Nullable<T>?, forKey key: JSONKey) throws {
    switch value {
    case nil: break
    case .null?: try encodeNil(forKey: key)
    case .value(let wrapped)?: try encode(wrapped, forKey: key)
    }
  }

  /// An optional field: written when set, or as null when the API sent it as null.
  public mutating func encodeIfPresent<T: Encodable>(_ value: T?, forKey key: JSONKey, sentNull: Bool) throws {
    if let value { try encode(value, forKey: key) } else if sentNull { try encodeNil(forKey: key) }
  }

  /// A field the API always sends: `null` when it has no value.
  public mutating func encodeOrNull<T: Encodable>(_ value: T?, forKey key: JSONKey) throws {
    if let value { try encode(value, forKey: key) } else { try encodeNil(forKey: key) }
  }

  public mutating func encodeUnknownFields(_ fields: [String: JSONValue], known: Set<String>) throws {
    for (name, value) in fields where !known.contains(name) { try encode(value, forKey: JSONKey(stringValue: name)) }
  }
}

/// Converts between models and JSON values.
public enum JSONCoding {
  /// A model as a JSON value.
  public static func value<T: Encodable>(of model: T) throws -> JSONValue {
    let data = try JSONEncoder().encode(model)
    guard let value = JSONValue.parse(data) else { throw CalmLensError.argument("The value isn't JSON") }
    return value
  }

  /// A model from a JSON value.
  public static func decode<T: Decodable>(_ type: T.Type, from value: JSONValue) throws -> T {
    try JSONDecoder().decode(T.self, from: value.jsonData)
  }

  /// A model from JSON text.
  public static func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
    try JSONDecoder().decode(T.self, from: data)
  }
}

/// The options of a method that takes none.
public struct NoOptions: CalmLensModel {
  public static let knownKeys: Set<String> = []
  public var additionalFields: [String: JSONValue] = [:]
  public init() {}
  public init(from decoder: any Decoder) throws {}
  public func encode(to encoder: any Encoder) throws { _ = encoder.container(keyedBy: JSONKey.self) }
}

/// The empty body the API answers deletes with.
struct EmptyResponse: Decodable, Sendable {
  init(from decoder: any Decoder) throws {}
  func discard() {}
}

/// Options for one call, beside its own options.
public struct RequestOptions: Sendable {
  /// Seconds each attempt may take, in place of the client's `timeout`.
  public var timeout: TimeInterval?
  /// Seconds the whole call may take, retries and waits included. No attempt starts once it has passed.
  public var deadline: TimeInterval?
  /// Retries in place of the client's `maxRetries`.
  public var maxRetries: Int?
  /// The `Idempotency-Key`, so the API runs a create or upload at most once however often it is sent.
  public var idempotencyKey: String?
  /// Extra headers; the API key and user agent are the client's.
  public var headers: [String: String]
  /// Extra query parameters, for API fields this version of the SDK has no option for.
  public var extraQuery: [String: String]
  /// Extra JSON body fields, for API fields this version of the SDK has no option for.
  public var extraBody: [String: JSONValue]

  public init(timeout: TimeInterval? = nil, deadline: TimeInterval? = nil, maxRetries: Int? = nil, idempotencyKey: String? = nil,
    headers: [String: String] = [:], extraQuery: [String: String] = [:], extraBody: [String: JSONValue] = [:])
  {
    self.timeout = timeout
    self.deadline = deadline
    self.maxRetries = maxRetries
    self.idempotencyKey = idempotencyKey
    self.headers = headers
    self.extraQuery = extraQuery
    self.extraBody = extraBody
  }
}

/// What the API answered to a call's last request.
public struct LastResponse: Sendable, Equatable {
  public let status: Int
  /// The response's headers, lower-cased.
  public let headers: [String: String]
  public let requestId: String?
  /// The `Idempotency-Key` the request carried.
  public let idempotencyKey: String?
}

/// Every item of a paged list, fetching each page as iteration reaches it. Iterate it with
/// `for try await item in pages`. A page that says no more follow ends it, and so does one with no
/// items, except in the event feed, which pages past empty pages while `hasMore` is true.
public struct CalmLensPages<Item: Sendable>: AsyncSequence, Sendable {
  public typealias Element = Item
  typealias Fetch = @Sendable (_ cursor: String?) async throws -> (items: [Item], nextCursor: String?, hasMore: Bool?)

  let fetch: Fetch
  let firstCursor: String?
  let emptyEnds: Bool

  init(firstCursor: String? = nil, emptyEnds: Bool = true, _ fetch: @escaping Fetch) {
    self.fetch = fetch
    self.firstCursor = firstCursor
    self.emptyEnds = emptyEnds
  }

  public func makeAsyncIterator() -> Iterator { Iterator(pages: self) }

  public struct Iterator: AsyncIteratorProtocol {
    let pages: CalmLensPages
    var buffer: [Item] = []
    var cursor: String?
    var started = false
    var finished = false
    var sent: Set<String> = []

    init(pages: CalmLensPages) {
      self.pages = pages
      cursor = pages.firstCursor
      if let cursor = pages.firstCursor { sent.insert(cursor) }
    }

    public mutating func next() async throws -> Item? {
      while buffer.isEmpty {
        if finished { return nil }
        let page = try await pages.fetch(cursor)
        started = true
        buffer = page.items
        guard page.hasMore == true, let next = page.nextCursor, !next.isEmpty, !(pages.emptyEnds && page.items.isEmpty) else {
          finished = true
          continue
        }
        if sent.contains(next) {
          finished = true
          buffer = []
          throw CalmLensError(
            code: CalmLensError.invalidResponse, message: "The API returned a cursor it had already returned, with more pages to follow",
            details: ["cursor": .string(next)])
        }
        sent.insert(next)
        cursor = next
      }
      return buffer.removeFirst()
    }
  }
}
