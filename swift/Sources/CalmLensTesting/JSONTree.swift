import CalmLensServer
import Foundation

/// A mutable JSON value with reference semantics, for the fake API's stored records: reading a
/// nested object and changing it changes the record that holds it, as with the API's rows. Objects
/// keep their keys in insertion order.
///
/// Reading a missing key or index gives a new `null` (so chains such as
/// `asset["classification"]["moderation"]["decision"].string` never trap); use ``has(_:)`` to tell
/// a missing key from a `null` one.
final class J: @unchecked Sendable, CustomStringConvertible {
  enum Kind {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([J])
    case object(keys: [String], values: [String: J])
  }

  private(set) var kind: Kind

  init(kind: Kind) { self.kind = kind }

  static var null: J { J(kind: .null) }

  convenience init(_ value: String) { self.init(kind: .string(value)) }
  convenience init(_ value: String?) { self.init(kind: value.map { .string($0) } ?? .null) }
  convenience init(_ value: Bool) { self.init(kind: .bool(value)) }
  convenience init(_ value: Bool?) { self.init(kind: value.map { .bool($0) } ?? .null) }
  convenience init(_ value: Double) { self.init(kind: .number(value)) }
  convenience init(_ value: Double?) { self.init(kind: value.map { .number($0) } ?? .null) }
  convenience init(_ value: Int) { self.init(kind: .number(Double(value))) }
  convenience init(_ value: Int?) { self.init(kind: value.map { .number(Double($0)) } ?? .null) }
  convenience init(_ value: Int64) { self.init(kind: .number(Double(value))) }
  convenience init(_ value: [J]) { self.init(kind: .array(value)) }
  convenience init(_ value: [String]) { self.init(kind: .array(value.map { J($0) })) }
  /// An object with these entries, in order.
  convenience init(_ entries: [(String, J)]) {
    var keys: [String] = []
    var values: [String: J] = [:]
    for (key, value) in entries {
      if values[key] == nil { keys.append(key) }
      values[key] = value
    }
    self.init(kind: .object(keys: keys, values: values))
  }
  /// An empty object.
  static func object() -> J { J(kind: .object(keys: [], values: [:])) }
  /// An empty array.
  static func array() -> J { J(kind: .array([])) }

  /// A copy of a JSON value.
  convenience init(_ value: JSONValue) {
    switch value {
    case .null: self.init(kind: .null)
    case .bool(let flag): self.init(kind: .bool(flag))
    case .number(let number): self.init(kind: .number(number))
    case .string(let text): self.init(kind: .string(text))
    case .array(let items): self.init(kind: .array(items.map { J($0) }))
    case .object(let fields):
      // JSONValue holds no order: sorted keys keep it deterministic.
      let keys = fields.keys.sorted()
      self.init(kind: .object(keys: keys, values: Dictionary(uniqueKeysWithValues: keys.map { ($0, J(fields[$0]!)) })))
    }
  }

  /// A value from JSON text; nil when it isn't JSON.
  static func parse(_ data: Data) -> J? { JSONValue.parse(data).map { J($0) } }
  static func parse(_ text: String) -> J? { parse(Data(text.utf8)) }

  // MARK: Reading

  var json: JSONValue {
    switch kind {
    case .null: .null
    case .bool(let flag): .bool(flag)
    case .number(let number): .number(number)
    case .string(let text): .string(text)
    case .array(let items): .array(items.map(\.json))
    case .object(let keys, let values): .object(Dictionary(uniqueKeysWithValues: keys.map { ($0, values[$0]!.json) }))
    }
  }

  /// Compact JSON text with keys in insertion order, as `JSON.stringify` writes it.
  var jsonText: String {
    var output = ""
    write(&output)
    return output
  }

  var jsonData: Data { Data(jsonText.utf8) }

  private func write(_ output: inout String) {
    switch kind {
    case .object(let keys, let values):
      output += "{"
      for (index, key) in keys.enumerated() {
        if index > 0 { output += "," }
        output += JSONValue.quoted(key) + ":"
        values[key]!.write(&output)
      }
      output += "}"
    case .array(let items):
      output += "["
      for (index, item) in items.enumerated() {
        if index > 0 { output += "," }
        item.write(&output)
      }
      output += "]"
    default: output += json.jsonText
    }
  }

  var description: String { jsonText }

  /// A deep copy, as `JSON.parse(JSON.stringify(value))` makes one.
  func copy() -> J {
    switch kind {
    case .array(let items): J(kind: .array(items.map { $0.copy() }))
    case .object(let keys, let values): J(kind: .object(keys: keys, values: values.mapValues { $0.copy() }))
    default: J(kind: kind)
    }
  }

  /// A copy of the object or array whose entries are the same values.
  func shallowCopy() -> J { J(kind: kind) }

  var isNull: Bool { if case .null = kind { true } else { false } }
  /// Whether it is neither null nor false, as JavaScript and Ruby read a condition (but `0` and `""` are true).
  var truthy: Bool {
    switch kind {
    case .null: false
    case .bool(let flag): flag
    default: true
    }
  }
  var string: String? { if case .string(let text) = kind { text } else { nil } }
  var double: Double? { if case .number(let number) = kind { number } else { nil } }
  var bool: Bool? { if case .bool(let flag) = kind { flag } else { nil } }
  /// The number when it is whole.
  var int: Int? {
    guard let number = double, number.isFinite, number.rounded() == number, abs(number) < 9.2e18 else { return nil }
    return Int(number)
  }
  var isString: Bool { string != nil }
  var isNumber: Bool { double != nil }
  var isBool: Bool { bool != nil }
  var isArray: Bool { if case .array = kind { true } else { false } }
  var isObject: Bool { if case .object = kind { true } else { false } }
  /// The items of an array, else nil.
  var array: [J]? { if case .array(let items) = kind { items } else { nil } }
  /// The items of an array, else none.
  var items: [J] { array ?? [] }
  /// An object's keys in order, else none.
  var keys: [String] { if case .object(let keys, _) = kind { keys } else { [] } }
  /// An object's values in key order, else none.
  var values: [J] { if case .object(let keys, let values) = kind { keys.map { values[$0]! } } else { [] } }
  /// An object's entries in order, else none.
  var entries: [(key: String, value: J)] {
    if case .object(let keys, let values) = kind { keys.map { ($0, values[$0]!) } } else { [] }
  }
  var count: Int {
    switch kind {
    case .array(let items): items.count
    case .object(let keys, _): keys.count
    default: 0
    }
  }
  var isEmpty: Bool { count == 0 }

  func has(_ key: String) -> Bool { if case .object(_, let values) = kind { values[key] != nil } else { false } }

  /// The value at `key`, a new null when absent. Setting it on an object adds or replaces the key.
  subscript(key: String) -> J {
    get {
      if case .object(_, let values) = kind, let value = values[key] { return value }
      return .null
    }
    set {
      guard case .object(var keys, var values) = kind else { return }
      if values[key] == nil { keys.append(key) }
      values[key] = newValue
      kind = .object(keys: keys, values: values)
    }
  }

  /// The value at `index`, a new null when out of range. Setting it replaces an item.
  subscript(index: Int) -> J {
    get {
      if case .array(let items) = kind, items.indices.contains(index) { return items[index] }
      return .null
    }
    set {
      guard case .array(var items) = kind, items.indices.contains(index) else { return }
      items[index] = newValue
      kind = .array(items)
    }
  }

  /// Follows keys and array indexes (numeric segments), as Ruby's `dig` does.
  func dig(_ path: String...) -> J {
    var current = self
    for segment in path {
      if current.isArray, let index = Int(segment) { current = current[index] } else { current = current[segment] }
    }
    return current
  }

  // MARK: Changing

  /// Removes a key, returning its value.
  @discardableResult
  func delete(_ key: String) -> J? {
    guard case .object(var keys, var values) = kind, let removed = values.removeValue(forKey: key) else { return nil }
    keys.removeAll { $0 == key }
    kind = .object(keys: keys, values: values)
    return removed
  }

  /// Sets each entry, in place, as Ruby's `merge!` does.
  @discardableResult
  func merge(_ entries: [(String, J)]) -> J {
    for (key, value) in entries { self[key] = value }
    return self
  }

  /// Sets each of another object's entries, in place.
  @discardableResult
  func merge(_ other: J) -> J {
    for (key, value) in other.entries { self[key] = value }
    return self
  }

  /// A new object with this one's entries, then these, as Ruby's `merge` makes one.
  func merging(_ entries: [(String, J)]) -> J { shallowCopy().merge(entries) }
  func merging(_ other: J) -> J { shallowCopy().merge(other) }

  /// The object without these keys, as a new object.
  func except(_ keys: String...) -> J { except(keys) }
  func except(_ removed: [String]) -> J { J(entries.filter { !removed.contains($0.key) }.map { ($0.key, $0.value) }) }

  /// The object with only these keys that it holds, in their order.
  func slice(_ keys: [String]) -> J { J(keys.filter { has($0) }.map { ($0, self[$0]) }) }

  func append(_ item: J) {
    guard case .array(var items) = kind else { return }
    items.append(item)
    kind = .array(items)
  }

  /// Replaces an array's items.
  func setItems(_ items: [J]) {
    guard isArray else { return }
    kind = .array(items)
  }

  func removeAll(where shouldRemove: (J) -> Bool) {
    guard case .array(var items) = kind else { return }
    items.removeAll(where: shouldRemove)
    kind = .array(items)
  }
}

extension J: Equatable {
  /// Deep equality, ignoring key order.
  static func == (lhs: J, rhs: J) -> Bool { lhs.json == rhs.json }
}

extension J: ExpressibleByStringLiteral, ExpressibleByIntegerLiteral, ExpressibleByFloatLiteral, ExpressibleByBooleanLiteral,
  ExpressibleByArrayLiteral, ExpressibleByDictionaryLiteral
{
  convenience init(stringLiteral value: String) { self.init(kind: .string(value)) }
  convenience init(integerLiteral value: Int) { self.init(kind: .number(Double(value))) }
  convenience init(floatLiteral value: Double) { self.init(kind: .number(value)) }
  convenience init(booleanLiteral value: Bool) { self.init(kind: .bool(value)) }
  convenience init(arrayLiteral elements: J...) { self.init(kind: .array(elements)) }
  convenience init(dictionaryLiteral elements: (String, J)...) { self.init(elements) }
}
