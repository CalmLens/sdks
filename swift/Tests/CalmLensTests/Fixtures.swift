import CryptoKit
import Foundation
import Testing

@testable import CalmLens

/// Reads a fixture the SDK contract wrote (packages/sdk-contract).
func fixture(_ name: String) throws -> JSONValue {
  let url = try #require(Bundle.module.url(forResource: name, withExtension: nil, subdirectory: "Resources"))
  return try #require(JSONValue.parse(try Data(contentsOf: url)))
}

func sha256(_ data: Data) -> String { SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() }

/// Answers each request with the case's next exchange, after checking it is the one expected. The
/// first mismatch is kept: a client may retry what reads as a transport failure.
final class Script: CalmLensTransport, @unchecked Sendable {
  private let lock = NSLock()
  private let exchanges: [JSONValue]
  private let origin: String
  private var labels: [String: String] = [:]
  private(set) var index = 0
  private(set) var mismatch: String?

  init(_ exchanges: [JSONValue], baseURL: String) {
    self.exchanges = exchanges
    let url = URL(string: baseURL)!
    origin = "\(url.scheme!)://\(url.host!)"
  }

  var expected: Int { exchanges.count }

  struct Mismatch: Error, CustomStringConvertible { let description: String }

  func send(_ request: HTTPRequest) async throws -> HTTPResponse {
    try lock.withLock {
      do {
        return try answer(request)
      } catch let error as Mismatch {
        if mismatch == nil { mismatch = error.description }
        throw URLError(.cannotConnectToHost)
      }
    }
  }

  private func check(_ ok: Bool, _ message: @autoclosure () -> String) throws {
    if !ok { throw Mismatch(description: "request \(index): \(message())") }
  }

  private func answer(_ request: HTTPRequest) throws -> HTTPResponse {
    guard index < exchanges.count else { throw Mismatch(description: "request \(index + 1) wasn't expected: \(request.method) \(request.url)") }
    let exchange = exchanges[index]
    index += 1
    let want = exchange["request"]!
    let components = URLComponents(url: request.url, resolvingAgainstBaseURL: false)!
    let sentPath = "\(request.method) \(components.scheme!)://\(components.host!)\(components.percentEncodedPath)"
    let wantPath = "\(want["method"]!.string!) \(origin)\(want["path"]!.string!)"
    let samePath = sentPath == wantPath || sentPath.removingPercentEncoding == wantPath.removingPercentEncoding
    try check(samePath, "\(sentPath) is not \(wantPath)")
    if let query = want["query"]?.array {
      let wanted = query.map { "\($0.array![0].string!)=\($0.array![1].string!)" }.sorted()
      let sent = (components.queryItems ?? []).map { "\($0.name)=\($0.value ?? "")" }.sorted()
      try check(wanted == sent, "query \(sent) is not \(wanted)")
    }
    for (name, value) in want["headers"]?.object ?? [:] { try checkHeader(name, request.header(name), value) }
    let body = request.body ?? Data()
    if want["empty"]?.bool == true { try check(body.isEmpty, "the body isn't empty") }
    if let json = want["json"] { try check(JSONValue.parse(body) == json, "body \(String(decoding: body, as: UTF8.self)) is not \(json)") }
    if let raw = want["raw"] {
      try check(Double(body.count) == raw["length"]?.double && sha256(body) == raw["sha256"]?.string, "the raw body differs")
    }
    if let form = want["form"] {
      let parts = try readForm(body, contentType: request.header("Content-Type") ?? "")
      try check(parts.count == 2, "the form has \(parts.count) parts")
      try check(parts[0].headers.contains("name=\"options\""), "the first part isn't options")
      try check(JSONValue.parse(parts[0].content) == form["options"], "options \(String(decoding: parts[0].content, as: UTF8.self))")
      try check(parts[1].headers.contains("name=\"file\""), "the second part isn't the file")
      try check(parts[1].headers.contains("Content-Type: \(form["fileContentType"]!.string!)"), "the file's type differs")
      try check(Double(parts[1].content.count) == form["fileLength"]?.double && sha256(parts[1].content) == form["fileSha256"]?.string,
        "the file differs")
    }
    let response = exchange["response"]!
    if response["transportError"]?.bool == true { throw URLError(.networkConnectionLost) }
    var headers = ["content-type": "application/json"]
    for (name, value) in response["headers"]?.object ?? [:] { headers[name] = value.string }
    return HTTPResponse(status: response["status"]!.int!, headers: headers, body: response["body"].map(\.jsonData) ?? Data())
  }

  private func checkHeader(_ name: String, _ actual: String?, _ want: JSONValue) throws {
    if let matcher = want.object {
      if matcher["$absent"] != nil { return try check(actual == nil, "header \(name) is \(actual ?? "")") }
      if let pattern = matcher["$regex"]?.string { return try check(actual?.range(of: pattern, options: .regularExpression) != nil, "header \(name)") }
      if let label = matcher["$uuid"]?.string {
        let suffix = matcher["suffix"]?.string ?? ""
        guard let actual, actual.hasSuffix(suffix) else { throw Mismatch(description: "header \(name) has no \(suffix)") }
        let key = String(actual.dropLast(suffix.count))
        if let known = labels[label] {
          try check(known == key, "header \(name): \(label) is a different key")
        } else {
          try check(!labels.values.contains(key), "header \(name): \(label) reuses a key")
          labels[label] = key
        }
        return
      }
    }
    try check(actual == want.string, "header \(name) is \(actual ?? "nil"), not \(want.string ?? "")")
  }

  private func readForm(_ body: Data, contentType: String) throws -> [(headers: String, content: Data)] {
    guard let range = contentType.range(of: "boundary=") else { throw Mismatch(description: "the form has no boundary") }
    let boundary = Data("--\(contentType[range.upperBound...])".utf8)
    var parts: [(String, Data)] = []
    var cursor = body.startIndex
    var starts: [Data.Index] = []
    while let found = body.range(of: boundary, in: cursor..<body.endIndex) {
      starts.append(found.lowerBound)
      cursor = found.upperBound
    }
    for (start, end) in zip(starts, starts.dropFirst()) {
      let part = body[(start + boundary.count + 2)..<(end - 2)]
      guard let split = part.range(of: Data("\r\n\r\n".utf8)) else { continue }
      parts.append((String(decoding: part[part.startIndex..<split.lowerBound], as: UTF8.self), Data(part[split.upperBound...])))
    }
    return parts
  }
}
