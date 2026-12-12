import CalmLensServer
import Foundation

/// Asset list filters as the API reads them (zodbase/rsql with @rsql/parser): comparisons joined by
/// `;` or `and` (binding tighter), `,` or `or`, and grouped with parentheses. A filter names only
/// ``MockAssetFilters/fields``, each with only its own operators; anything else, or bad syntax,
/// answers 400 `filter/invalid`. A number field's value must be a number, and `null` is a missing
/// value only on a nullable field. `*` in an `==` or `!=` text value matches any run of characters
/// regardless of case; without it `==` is exact. As in SQL, a comparison never matches a missing
/// value.
enum RSQL {
  /// A filter the API refuses, answered as `filter/invalid`.
  struct Invalid: Error {}

  typealias Test = (J) -> Bool

  static func filter(_ items: [J], _ expression: String?) throws -> [J] {
    guard let expression, !expression.isEmpty else { return items }
    do {
      var parser = Parser(try Lexer(expression).tokens)
      let test = try parser.parse()
      return items.filter(test)
    } catch is Invalid {
      throw Failure(ErrorCodes.filterInvalid, "Invalid filter", status: 400)
    }
  }

  /// A test for one comparison, refusing a field or operator the API doesn't accept.
  static func comparison(_ field: String, _ op: String, _ rawValues: [String]) throws -> Test {
    guard let rule = MockAssetFilters.fields[field], rule.operators.contains(op) else { throw Invalid() }

    let values = try rawValues.map { try typed(rule, $0) }
    let pattern: NSRegularExpression? =
      if let first = values.first ?? nil, let text = first.string, text.contains("*") { wildcard(text) } else { nil }
    return { item in
      var actual: J = item
      for key in field.split(separator: ".", omittingEmptySubsequences: false) {
        actual = actual.isObject ? actual[String(key)] : .null
      }
      // A list holds any of the values (=in=) or none of them (=out=); a missing list holds none.
      if rule.kind == "list" {
        let entries = actual.isNull ? [] : (actual.array ?? [actual])
        return values.contains { value in entries.contains { same($0, value) } } == (op == "=in=")
      }
      // Only `==null` matches a missing value.
      if actual.isNull { return op == "==" && values.first! == nil }
      return compare([actual], op, values, pattern)
    }
  }

  static func compare(_ entries: [J], _ op: String, _ values: [J?], _ pattern: NSRegularExpression?) -> Bool {
    let first = values.first ?? nil
    switch op {
    case "==":
      if let pattern { return entries.contains { matchesWhole(pattern, text($0)) } }
      return first != nil && entries.contains { same($0, first) }
    case "!=":
      if let pattern { return !entries.contains { matchesWhole(pattern, text($0)) } }
      return first == nil || !entries.contains { same($0, first) }
    case "=in=":
      return values.compactMap { $0 }.contains { value in entries.contains { same($0, value) } }
    case "=out=":
      return !values.contains { $0 == nil } && !values.contains { value in entries.contains { same($0, value) } }
    default:
      guard let first else { return false }
      return entries.contains { ordered($0, op, first) }
    }
  }

  /// A value as the API reads it for the field: `null` is missing (nil) on a nullable field, a number
  /// field's value must be a finite number (as JavaScript's `Number` reads it), and text stays text.
  static func typed(_ rule: MockAssetFilters.Field, _ raw: String) throws -> J? {
    if raw == "null" && rule.nullable { return nil }
    guard rule.kind == "number" else { return J(raw) }
    guard let value = number(raw) else { throw Invalid() }
    return J(value)
  }

  static func number(_ raw: String) -> Double? {
    // Ruby's strip, which the other mocks follow: ASCII whitespace and NUL.
    let text = raw.trimmingCharacters(in: CharacterSet(charactersIn: " \t\n\u{0B}\u{0C}\r\0"))
    if text.isEmpty { return 0 }
    if let radix = MockJsNumber.radixNumber(text) { return radix }
    guard MockJsNumber.decimal(text) else { return nil }
    let value = strtod(text, nil)
    return value.isFinite ? value : nil
  }

  /// `*` matches any run of characters, ignoring case; every other character matches itself.
  static func wildcard(_ value: String) -> NSRegularExpression {
    let pattern = value.components(separatedBy: "*").map { NSRegularExpression.escapedPattern(for: $0) }.joined(separator: ".*")
    // The escaped parts and `.*` always make a valid pattern.
    return try! NSRegularExpression(pattern: "\\A\(pattern)\\z", options: [.caseInsensitive, .dotMatchesLineSeparators])
  }

  /// Numbers compare as numbers, text by code point.
  static func ordered(_ entry: J, _ op: String, _ value: J) -> Bool {
    if let left = entry.double, let right = value.double {
      switch op {
      case "<": return left < right
      case "<=": return left <= right
      case ">": return left > right
      case ">=": return left >= right
      default: return false
      }
    }
    guard let left = entry.string, let right = value.string else { return false }
    let less = left.unicodeScalars.lexicographicallyPrecedes(right.unicodeScalars)
    let greater = right.unicodeScalars.lexicographicallyPrecedes(left.unicodeScalars)
    switch op {
    case "<": return less
    case "<=": return !greater
    case ">": return greater
    case ">=": return !less
    default: return false
    }
  }

  /// Whether a stored value equals a filter value; a nil filter value (`null`) matches a null one.
  private static func same(_ entry: J, _ value: J?) -> Bool {
    guard let value else { return entry.isNull }
    return entry == value
  }

  /// A value as text, as the wildcard reads it.
  private static func text(_ value: J) -> String {
    if let string = value.string { return string }
    if let number = value.int { return String(number) }
    return value.jsonText
  }

  private static func matchesWhole(_ pattern: NSRegularExpression, _ text: String) -> Bool {
    pattern.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil
  }

  enum TokenKind { case paren, logic, `operator`, quoted, unquoted }

  struct Token: Equatable {
    let kind: TokenKind
    let text: String
  }

  /// Tokens like @rsql/parser's lexer: quoted values (with backslash escapes), parentheses, `;` and
  /// `,` (or `and ` and `or `), comparison operators (`==`, `!=`, `<`, `<=`, `>`, `>=` and `=word=`)
  /// and unquoted runs up to a reserved character.
  struct Lexer {
    static let reserved: Set<Unicode.Scalar> = ["\"", "'", "(", ")", ";", ",", "=", "!", "~", "<", ">", " ", "\n", "\t", "\r"]
    static let whitespace: Set<Unicode.Scalar> = [" ", "\n", "\t", "\r"]

    private let input: [Unicode.Scalar]
    private var index = 0
    private(set) var tokens: [Token] = []

    init(_ text: String) throws {
      input = Array(text.unicodeScalars)
      while tokenAhead() { tokens.append(try nextToken()) }
    }

    /// Skips whitespace; true while input remains.
    private mutating func tokenAhead() -> Bool {
      while index < input.count && Self.whitespace.contains(input[index]) { index += 1 }
      return index < input.count
    }

    private mutating func nextToken() throws -> Token {
      let char = input[index]
      switch char {
      case "\"", "'": return try quoted(char)
      case "(", ")": return single(.paren, char)
      case ";", ",": return single(.logic, char)
      case "=", "!", "~", "<", ">": return try operatorToken()
      default: return verbose() ?? unquoted()
      }
    }

    private mutating func single(_ kind: TokenKind, _ char: Unicode.Scalar) -> Token {
      index += 1
      return Token(kind: kind, text: String(char))
    }

    private mutating func quoted(_ quote: Unicode.Scalar) throws -> Token {
      var finish = index
      while true {
        guard let next = input[(finish + 1)...].firstIndex(of: quote) else { throw Invalid() }
        finish = next
        var slashes = 0
        while input[finish - 1 - slashes] == "\\" && finish - 1 - slashes > index { slashes += 1 }
        if slashes % 2 == 0 { break }
      }
      // A backslash keeps the character after it.
      var text = String.UnicodeScalarView()
      var position = index + 1
      while position < finish {
        if input[position] == "\\" && position + 1 < finish { position += 1 }
        text.append(input[position])
        position += 1
      }
      index = finish + 1
      return Token(kind: .quoted, text: String(text))
    }

    private mutating func operatorToken() throws -> Token {
      let rest = String(String.UnicodeScalarView(input[index...]))
      var found: String?
      for candidate in ["==", "!=", "<=", ">=", "<", ">"] where rest.hasPrefix(candidate) {
        found = candidate
        break
      }
      if found == nil, input[index] == "=" {
        // `=word=`: lower-case ASCII letters between two `=`.
        var end = index + 1
        while end < input.count, ("a"..."z").contains(input[end]) { end += 1 }
        if end < input.count, input[end] == "=" { found = String(String.UnicodeScalarView(input[index...end])) }
      }
      guard let found else { throw Invalid() }
      index += found.unicodeScalars.count
      return Token(kind: .operator, text: found)
    }

    private mutating func verbose() -> Token? {
      for word in ["and", "or"] {
        let scalars = Array(word.unicodeScalars)
        let end = index + scalars.count
        guard end < input.count, Array(input[index..<end]) == scalars, input[end] == " " else { continue }
        index = end
        return Token(kind: .logic, text: word == "and" ? ";" : ",")
      }
      return nil
    }

    private mutating func unquoted() -> Token {
      var finish = index + 1
      while finish < input.count && !Self.reserved.contains(input[finish]) { finish += 1 }
      let token = Token(kind: .unquoted, text: String(String.UnicodeScalarView(input[index..<finish])))
      index = finish
      return token
    }
  }

  /// Builds the test for a whole filter: `,` (or) of `;` (and) of comparisons and groups.
  struct Parser {
    private let tokens: [Token]
    private var position = 0

    init(_ tokens: [Token]) { self.tokens = tokens }

    mutating func parse() throws -> Test {
      let test = try disjunction()
      guard position == tokens.count else { throw Invalid() }
      return test
    }

    private var peek: Token? { position < tokens.count ? tokens[position] : nil }

    private mutating func take() throws -> Token {
      guard let token = peek else { throw Invalid() }
      position += 1
      return token
    }

    private mutating func takeIf(_ kind: TokenKind, _ text: String) -> Bool {
      guard peek == Token(kind: kind, text: text) else { return false }
      position += 1
      return true
    }

    private mutating func disjunction() throws -> Test {
      var alternatives = [try conjunction()]
      while takeIf(.logic, ",") { alternatives.append(try conjunction()) }
      let tests = alternatives
      return { item in tests.contains { $0(item) } }
    }

    private mutating func conjunction() throws -> Test {
      var terms = [try term()]
      while takeIf(.logic, ";") { terms.append(try term()) }
      let tests = terms
      return { item in tests.allSatisfy { $0(item) } }
    }

    private mutating func term() throws -> Test {
      if takeIf(.paren, "(") {
        let test = try disjunction()
        guard try take() == Token(kind: .paren, text: ")") else { throw Invalid() }
        return test
      }
      let selector = try take()
      let op = try take()
      guard selector.kind == .unquoted && op.kind == .operator else { throw Invalid() }
      return try RSQL.comparison(selector.text, op.text, try arguments())
    }

    private mutating func arguments() throws -> [String] {
      guard takeIf(.paren, "(") else { return [try value()] }
      var values = [try value()]
      while takeIf(.logic, ",") { values.append(try value()) }
      guard try take() == Token(kind: .paren, text: ")") else { throw Invalid() }
      return values
    }

    private mutating func value() throws -> String {
      let token = try take()
      guard token.kind == .unquoted || token.kind == .quoted else { throw Invalid() }
      return token.text
    }
  }
}
