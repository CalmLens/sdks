@testable import CalmLensServer
import Crypto
import Foundation
import Testing

/// The shared contract fixtures (packages/sdk-contract), read from Go's testdata as the Python and
/// JavaScript SDKs do.
let testdata = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../go/testdata").standardized

func fixture(_ name: String) -> JSONValue {
  guard let data = try? Data(contentsOf: testdata.appendingPathComponent("\(name).json")), let value = JSONValue.parse(data) else {
    fatalError("Missing fixture \(name).json in \(testdata.path)")
  }
  return value
}

func sha256Hex(_ data: Data) -> String { SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() }

/// What a dispatched call returned.
enum Dispatched {
  case value(JSONValue, last: LastResponse? = nil)
  case void
  case items(JSONValue)
  case cdn(CdnResponse)
  case text(String)

  var json: JSONValue? {
    switch self {
    case .value(let value, _), .items(let value): value
    case .void: nil
    case .text(let text): .string(text)
    case .cdn: nil
    }
  }
}

func returned<T: CalmLensResult>(_ result: T) -> Dispatched { .value(result.json, last: result.lastResponse) }
func returned<T: Encodable>(_ result: T) throws -> Dispatched { .value(try JSONCoding.value(of: result)) }

/// An iterator's failure, with the items it yielded first.
struct IterationFailed: Error {
  let partial: [JSONValue]
  let error: CalmLensError
}

struct UnknownOperation: Error, CustomStringConvertible {
  let operation: String
  var description: String { "No dispatch for \(operation)" }
}

/// Takes a path parameter out of the options.
func take(_ args: inout [String: JSONValue], _ name: String) throws -> String {
  guard let value = args.removeValue(forKey: name)?.string else { throw CalmLensError.testArgument("\(name) is required") }
  return value
}

func noOptions(_ args: [String: JSONValue]) throws {
  if !args.isEmpty { throw CalmLensError.testArgument("Unexpected options \(args.keys.sorted())") }
}

func decodeOptions<T: Decodable>(_ type: T.Type, _ args: [String: JSONValue]) throws -> T {
  do {
    return try JSONCoding.decode(T.self, from: .object(args))
  } catch {
    throw CalmLensError.testArgument("Options don't decode as \(T.self): \(error)")
  }
}

func collect<Item: CalmLensModel>(_ pages: CalmLensPages<Item>, stopAfter: Int?) async throws -> JSONValue {
  var items: [JSONValue] = []
  do {
    for try await item in pages {
      items.append(item.json)
      if let stopAfter, items.count >= stopAfter { break }
    }
  } catch let error as CalmLensError {
    throw IterationFailed(partial: items, error: error)
  }
  return .array(items)
}

extension CalmLensError {
  /// A fixture input Swift's types refuse at compile time, such as a fractional lifetime: the same refusal, raised by the dispatcher.
  static func testArgument(_ message: String) -> CalmLensError { CalmLensError(code: CalmLensError.invalidArgument, message: message) }
}

/// The upload content a fixture describes: `plainText`, `base64` or bytes (`data`, `uint8Array`,
/// `buffer`, each `$bytes`, `$fill` or a one-shot `$stream`).
func uploadContent(_ value: JSONValue) throws -> UploadContent {
  guard let object = value.object else { throw CalmLensError.argument("Upload content must be an object", code: ErrorCodes.uploadPayloadInvalid) }
  let type = object["type"]?.string ?? (object["plainText"] != nil ? "text/plain" : "")
  let payloads = ["plainText", "base64", "data", "uint8Array", "buffer"].filter { object[$0] != nil }
  guard payloads.count == 1, let key = payloads.first else {
    throw CalmLensError.argument("Supply exactly one payload representation", code: ErrorCodes.uploadPayloadInvalid)
  }
  let payload = object[key]!
  switch key {
  case "plainText": return .text(payload.string ?? "", type: type)
  case "base64": return .base64(payload.string ?? "", type: type)
  default:
    if let stream = payload["$stream"]?.string {
      return .stream(InputStream(data: Data(base64Encoded: stream)!), type: type, sizeInBytes: object["sizeInBytes"]?.int)
    }
    return .bytes(try bytes(payload), type: type)
  }
}

func bytes(_ value: JSONValue) throws -> Data {
  if let text = value["$bytes"]?.string { return Data(base64Encoded: text)! }
  if let fill = value["$fill"], let byte = fill["byte"]?.int, let length = fill["length"]?.int {
    return Data(repeating: UInt8(byte), count: length)
  }
  throw CalmLensError.testArgument("Unknown byte marker \(value)")
}

func viewerClaims(_ value: JSONValue?) throws -> ViewerClaims? {
  guard let value, value != .null else { return nil }
  guard let object = value.object, Set(object.keys).isSubset(of: ["region", "ageConfirmed"]),
    object["region"].map({ $0.string != nil }) ?? true, object["ageConfirmed"].map({ $0.bool != nil }) ?? true
  else { throw CalmLensError.testArgument("Invalid viewerClaims") }
  return ViewerClaims(region: object["region"]?.string, ageConfirmed: object["ageConfirmed"]?.bool ?? false)
}

func transformValue(_ value: JSONValue) throws -> TransformValue {
  switch value {
  case .string(let text): return .string(text)
  case .bool(let flag): return .bool(flag)
  case .number(let number): return .number(number)
  case .object(let object): return .options(try object.filter { $0.value != .null }.mapValues(transformValue))
  case .array(let list):
    return .list(
      try list.map { item in
        guard let object = item.object else { throw CalmLensError.testArgument("A transform list holds option sets") }
        return try object.filter { $0.value != .null }.mapValues(transformValue)
      })
  case .null: throw CalmLensError.testArgument("A transform option can't be null")
  }
}

func cdnLocation(_ args: [String: JSONValue]) throws -> CdnAssetLocation {
  let known: Set<String> = ["assetId", "externalId", "projectId", "resource", "lens", "transform", "viewerClaims", "expiresIn", "init"]
  if let unknown = args.keys.first(where: { !known.contains($0) }) { throw CalmLensError.testArgument("Unknown CDN option \(unknown)") }
  var transform: CdnTransform?
  switch args["transform"] {
  case .string(let text)?: transform = .selector(text)
  // An option set to null is left out, as a Swift dictionary leaves it out.
  case .object(let options)?: transform = .options(try options.filter { $0.value != .null }.mapValues(transformValue))
  case nil, .null?: transform = nil
  default: throw CalmLensError.testArgument("transform is a string or options")
  }
  return CdnAssetLocation(
    assetId: args["assetId"]?.string, externalId: args["externalId"]?.string, projectId: args["projectId"]?.string,
    resource: args["resource"]?.string ?? "rendered", lens: args["lens"]?.string, transform: transform,
    viewerClaims: try viewerClaims(args["viewerClaims"]))
}

/// Calls an operation as the fixtures name it (JavaScript's method), with the API's option names.
func dispatch(_ client: CalmLensServerClient, _ operation: String, _ args: JSONValue?, requestOptions: RequestOptions = .init(),
  stopAfter: Int? = nil) async throws -> Dispatched
{
  var args = args?.object ?? [:]
  var requestOptions = requestOptions
  if let key = args.removeValue(forKey: "idempotencyKey")?.string { requestOptions.idempotencyKey = key }
  if let generated = try await dispatchGenerated(client, operation, args, requestOptions: requestOptions, stopAfter: stopAfter) {
    return generated
  }
  switch operation {
  case "assets.create", "assets.createVersion", "assets.classify":
    let source: UploadSource
    if let url = args.removeValue(forKey: "url") {
      source = .url(url.string ?? "")
    } else if let part = args.removeValue(forKey: "part") {
      source = .part(
        try uploadContent(part), partNumber: part["partNumber"]?.int ?? 1, isFinal: part["isFinal"]?.bool ?? false,
        totalSizeInBytes: args.removeValue(forKey: "totalSizeInBytes")?.int)
    } else if let content = args.removeValue(forKey: "content") {
      source = .content(try uploadContent(content))
    } else if operation == "assets.create" {
      // A bundle (`type: "bundle"`) has no content of its own.
      return returned(try await client.assets.create(try decodeOptions(AssetsCreateOptions.self, args), requestOptions: requestOptions))
    } else {
      throw CalmLensError.argument("Supply exactly one of content, part, or url", code: ErrorCodes.uploadPayloadInvalid)
    }
    if args["content"] != nil || args["part"] != nil || args["url"] != nil {
      throw CalmLensError.argument("Supply exactly one of content, part, or url", code: ErrorCodes.uploadPayloadInvalid)
    }
    let options = try decodeOptions(AssetsCreateOptions.self, args)
    if operation == "assets.createVersion" {
      return returned(try await client.assets.createVersion(source, options, requestOptions: requestOptions))
    }
    let asset =
      operation == "assets.create"
      ? try await client.assets.create(source, options, requestOptions: requestOptions)
      : try await client.assets.classify(source, options, requestOptions: requestOptions)
    return returned(asset)
  case "assets.createBundle":
    let subAssets = try (args.removeValue(forKey: "subAssets")?.array ?? []).map { subAsset -> BundleSubAsset in
      var fields = subAsset.object ?? [:]
      let source: UploadSource
      if let url = fields.removeValue(forKey: "url") {
        source = .url(url.string ?? "")
      } else if let content = fields.removeValue(forKey: "content") {
        source = .content(try uploadContent(content))
      } else {
        throw CalmLensError.argument("Supply exactly one of content, part, or url", code: ErrorCodes.uploadPayloadInvalid)
      }
      return BundleSubAsset(source, try decodeOptions(AssetsCreateOptions.self, fields))
    }
    return returned(
      try await client.assets.createBundle(try decodeOptions(AssetsCreateOptions.self, args), subAssets: subAssets, requestOptions: requestOptions))
  case "assets.uploadPart":
    let assetId = try take(&args, "assetId")
    let part = args["part"] ?? .null
    guard let number = part["partNumber"]?.int else {
      throw CalmLensError.argument("partNumber must be a whole number", code: ErrorCodes.uploadPartInvalidNumber)
    }
    return returned(
      try await client.assets.uploadPart(
        assetId, try uploadContent(part), partNumber: number, isFinal: part["isFinal"]?.bool ?? false, wait: args["wait"]?.bool,
        requestOptions: requestOptions
      ))
  case "assets.retrieve":
    let assetId = try take(&args, "assetId")
    return returned(try await client.assets.retrieve(assetId, try decodeOptions(AssetsRetrieveOptions.self, args), requestOptions: requestOptions))
  case "assets.waitForDelivery":
    let assetId = try take(&args, "assetId")
    let resource: DeliveryResource
    switch args["resource"]?.string {
    case "preview": resource = .preview
    case "rendered": resource = .rendered
    case "hls": resource = .hls
    default: throw CalmLensError.argument("Missing resource")
    }
    return returned(try await client.assets.waitForDelivery(assetId, resource: resource, requestOptions: requestOptions))
  case "assets.waitForDecision":
    let assetId = try take(&args, "assetId")
    let timeout = args["timeoutMs"]?.double.map { $0 / 1000 } ?? CalmLensServerClient.Assets.defaultDecisionTimeout
    return returned(try await client.assets.waitForDecision(assetId, timeout: timeout, requestOptions: requestOptions))
  case "text.classify":
    let text = try take(&args, "text")
    return returned(try await client.text.classify(text, try decodeOptions(TextClassifyOptions.self, args), requestOptions: requestOptions))
  case "lenses.ensure":
    let lenses = try await client.lenses.ensure(try decodeOptions(LensesEnsureOptions.self, args), requestOptions: requestOptions)
    return .value(.array(lenses.map(\.json)))
  case "lenses.create":
    return returned(try await client.lenses.create(try decodeOptions(LensesCreateOptions.self, args), requestOptions: requestOptions))
  case "lenses.update":
    let lensId = try take(&args, "lensId")
    return returned(try await client.lenses.update(lensId, try decodeOptions(LensesUpdateOptions.self, args), requestOptions: requestOptions))
  case "lenses.delete":
    let lensId = try take(&args, "lensId")
    try noOptions(args)
    try await client.lenses.delete(lensId, requestOptions: requestOptions)
    return .void
  case "events.list":
    return returned(try await client.events.list(try decodeOptions(EventsListOptions.self, args), requestOptions: requestOptions))
  case "events.iterate":
    return .items(
      try await collect(client.events.iterate(try decodeOptions(EventsListOptions.self, args), requestOptions: requestOptions), stopAfter: stopAfter))
  case "cdn.getAssetUrl":
    return .text(try client.cdn.getAssetUrl(try cdnLocation(args)))
  case "cdn.signTransformUrl":
    return .text(try client.cdn.signTransformUrl(try cdnLocation(args)))
  case "cdn.signAssetUrl":
    var expiresIn = CalmLensServerClient.Cdn.defaultSignedUrlExpiresIn
    if let value = args["expiresIn"] {
      // A fractional or non-numeric lifetime doesn't compile in Swift, which takes an Int.
      guard let whole = value.int else { throw CalmLensError.testArgument("expiresIn must be a whole number of seconds") }
      expiresIn = whole
    }
    return returned(try client.cdn.signAssetUrl(try cdnLocation(args), expiresIn: expiresIn))
  case "cdn.getAssetInfo":
    let info = try await client.cdn.getAssetInfo(args["url"]?.string ?? "", viewerClaims: try viewerClaims(args["viewerClaims"]))
    return .value(try JSONCoding.value(of: info))
  case "events.retrieveAsset":
    let event = try JSONCoding.decode(Event.self, from: args["event"] ?? .null)
    return try await client.events.retrieveAsset(event).map { returned($0) } ?? .value(.null)
  case "clientTokens.sign":
    var read: ClientTokenReadOptions?
    if let r = args["read"] {
      if let b = r.bool {
        read = ClientTokenReadOptions(booleanLiteral: b)
      } else if let obj = r.object {
        read = ClientTokenReadOptions(folderId: obj["folderId"]?.string, accept: obj["accept"]?.string)
      }
    }
    let upload = args["upload"]?.object.map {
      ClientTokenUploadOptions(
        uploaderId: $0["uploaderId"]?.string ?? "", singleUse: $0["singleUse"]?.bool,
        externalId: $0["externalId"]?.string, parentId: $0["parentId"]?.string)
    }
    let author = args["author"]?.object.map {
      ClientTokenAuthorOptions(
        id: $0["id"]?.string ?? "", name: $0["name"]?.string,
        avatarUrl: $0["avatarUrl"]?.string, email: $0["email"]?.string)
    }
    let signed = try client.clientTokens.sign(
      read: read, upload: upload, author: author,
      expiresIn: args["expiresIn"]?.int ?? CalmLensServerClient.ClientTokens.defaultTtlSeconds)
    return .value(["token": .string(signed.token), "expiresAt": .number(Double(signed.expiresAt))])
  case "cdn.serve":
    let initial = args["init"]?.object ?? [:]
    let headers = (initial["headers"]?.object ?? [:]).compactMapValues(\.string)
    return .cdn(
      try await client.cdn.serve(
        try cdnLocation(args), method: initial["method"]?.string ?? "GET", headers: headers, requestOptions: requestOptions))
  case "request":
    let result = try await client.request(
      args["method"]?.string ?? "GET", args["path"]?.string ?? "", query: (args["query"]?.object ?? [:]).compactMapValues(\.string),
      body: args["body"], headers: (args["headers"]?.object ?? [:]).compactMapValues(\.string), requestOptions: requestOptions)
    return result.map { .value($0) } ?? .void
  default:
    throw UnknownOperation(operation: operation)
  }
}

/// A transport that answers each request with the next scripted response and records what was sent.
final class ScriptedTransport: CalmLensTransport, @unchecked Sendable {
  struct Hang: Error {}
  private let lock = NSLock()
  private var responses: [JSONValue]
  private(set) var received: [HTTPRequest] = []
  /// Called before each request is answered, with how many were received.
  var onRequest: (@Sendable (Int) -> Void)?

  init(_ responses: [JSONValue]) { self.responses = responses }

  func send(_ request: HTTPRequest) async throws -> HTTPResponse {
    if request.header("Idempotency-Replay-Only") == "true" { return HTTPResponse(status: 204) }
    let (scripted, count): (JSONValue?, Int) = lock.withLock {
      received.append(request)
      return (received.count <= responses.count ? responses[received.count - 1] : nil, received.count)
    }
    onRequest?(count)
    guard let scripted else { throw CalmLensError.testArgument("request \(count) has no scripted response") }
    if scripted["hang"]?.bool == true {
      try await Task.sleep(nanoseconds: UInt64(request.timeout * 1e9) + 50_000_000)
      throw URLError(.timedOut)
    }
    if scripted["transportError"]?.bool == true { throw URLError(.networkConnectionLost) }
    let status = scripted["status"]?.int ?? 200
    let body: Data
    if let json = scripted.object?["body"] {
      body = json.jsonData
    } else if let base64 = scripted["bodyBase64"]?.string {
      body = Data(base64Encoded: base64)!
    } else {
      body = Data((scripted["bodyText"]?.string ?? "").utf8)
    }
    return HTTPResponse(status: status, headers: (scripted["headers"]?.object ?? [:]).compactMapValues(\.string), body: status == 204 ? Data() : body)
  }

  var requests: [HTTPRequest] { lock.withLock { received } }
}

/// An error's fields as the fixtures record them; empty details read as null.
func errorFields(_ error: CalmLensError, detailsNull: Bool) -> JSONValue {
  .object([
    "code": .string(error.code), "status": error.status.map { .number(Double($0)) } ?? .null,
    "requestId": error.requestId.map(JSONValue.string) ?? .null, "retryAfter": error.retryAfter.map(JSONValue.number) ?? .null,
    "details": error.details.isEmpty && detailsNull ? .null : .object(error.details),
  ])
}

/// Reads an upload form as the API does: an `options` part, then a `file` part, then the closing boundary.
func readUploadForm(_ body: Data, contentType: String?) throws -> (options: JSONValue, type: String?, bytes: Data) {
  let pattern = try NSRegularExpression(pattern: "^multipart/form-data;\\s*boundary=(?:\"([^\"]+)\"|([^;\\s]+))", options: .caseInsensitive)
  let text = contentType ?? ""
  guard let match = pattern.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) else {
    throw CalmLensError.testArgument("not an upload form: \(text)")
  }
  let boundaryRange = Range(match.range(at: 1), in: text) ?? Range(match.range(at: 2), in: text)!
  let delimiter = Data("\r\n--\(text[boundaryRange])".utf8)
  let framed = Data("\r\n".utf8) + body
  var parts: [(name: String, type: String?, bytes: Data)] = []
  var at = framed.startIndex
  guard framed.starts(with: delimiter) else { throw CalmLensError.testArgument("the form doesn't start with its boundary") }
  while framed[(at + delimiter.count)..<(at + delimiter.count + 2)] != Data("--".utf8) {
    guard let headerEnd = framed.range(of: Data("\r\n\r\n".utf8), in: at..<framed.endIndex),
      let following = framed.range(of: delimiter, in: headerEnd.upperBound..<framed.endIndex)
    else { throw CalmLensError.testArgument("the form ends before its closing boundary") }
    let headers = String(decoding: framed[(at + delimiter.count + 2)..<headerEnd.lowerBound], as: UTF8.self)
    let name = headers.range(of: "name=\"[^\"]*\"", options: .regularExpression).map { String(headers[$0].dropFirst(6).dropLast()) } ?? ""
    let type = headers.split(separator: "\r\n").first { $0.lowercased().hasPrefix("content-type:") }.map {
      $0.dropFirst("content-type:".count).trimmingCharacters(in: .whitespaces)
    }
    parts.append((name, type, Data(framed[headerEnd.upperBound..<following.lowerBound])))
    at = following.lowerBound
  }
  guard parts.map(\.name) == ["options", "file"], let options = JSONValue.parse(parts[0].bytes) else {
    throw CalmLensError.testArgument("the form holds \(parts.map(\.name)), not options then file")
  }
  return (options, parts[1].type, parts[1].bytes)
}

/// The first place two JSON values differ, for failure messages.
func jsonDiff(_ expected: JSONValue?, _ actual: JSONValue?, path: String = "$") -> String? {
  switch (expected, actual) {
  case (nil, nil): return nil
  case (.object(let a)?, .object(let b)?):
    for key in Set(a.keys).union(b.keys).sorted() {
      if let diff = jsonDiff(a[key], b[key], path: "\(path).\(key)") { return diff }
    }
    return nil
  case (.array(let a)?, .array(let b)?):
    if a.count != b.count { return "\(path): \(a.count) items, got \(b.count)" }
    for (index, (x, y)) in zip(a, b).enumerated() { if let diff = jsonDiff(x, y, path: "\(path)[\(index)]") { return diff } }
    return nil
  default:
    return expected == actual ? nil : "\(path): expected \(expected.map { $0.jsonText.prefix(200) } ?? "absent"), got \(actual.map { $0.jsonText.prefix(200) } ?? "absent")"
  }
}
