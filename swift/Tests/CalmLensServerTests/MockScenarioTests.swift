@testable import CalmLensServer
@testable import CalmLensTesting
import Foundation
import Testing

/// Replays the shared mock behaviour scenarios (mock-scenarios.json, packages/sdk-contract/mockScenarios.ts),
/// which every SDK's offline mock replays: each step runs through the real client against the mock.
struct MockScenarioTests {
  struct Scenario: Sendable, CustomTestStringConvertible {
    let value: JSONValue
    var testDescription: String { value["name"]?.string ?? "?" }
  }

  static let scenarios = (fixture("mock-scenarios")["scenarios"]?.array ?? []).map(Scenario.init)

  @Test(arguments: scenarios)
  func scenario(_ scenario: Scenario) async throws {
    let value = scenario.value
    if value["untypedArgs"]?.string != nil { return }  // Swift's option types can't hold its arguments; see untypedArgs.
    let options = value["mock"] ?? [:]
    let calls = Calls()
    let moderate: MockModerate? = options["moderate"].map { spec in recordingModerate(spec, calls) }
    let mock = try MockServerClient(
      projectId: "project-1", apiKey: MockServerClient.createApiKey(grants: options["apiKeyGrants"]?.array ?? []), moderate: moderate,
      completeProcessing: options["completeProcessing"]?.bool == true, maxRetries: options["maxRetries"]?.int ?? 0,
      partSizeBytes: options["partSizeBytes"]?.int ?? CalmLensServerClient.defaultPartSizeBytes)
    var saved: [String: JSONValue] = [:]
    let untypable = Self.untypableSteps[value["name"]?.string ?? ""] ?? []
    for (index, step) in (value["steps"]?.array ?? []).enumerated() where !untypable.contains(index + 1) {
      let runs = step["repeat"]?.int ?? 1
      for run in 0..<runs {
        let label = "step \(index + 1)\(step["repeat"] != nil ? " run \(run + 1)" : "") (\(step["operation"]?.string ?? ""))"
        try await check(mock, step, &saved, label, calls)
      }
    }
  }

  /// Steps (numbered from 1) whose arguments Swift's option types can't hold, as `untypedArgs` marks
  /// whole scenarios: a policy's `categorySettings` names every category, and `times` is an `Int`.
  static let untypableSteps = [
    "policies keep revisions, reset to their preset and can't be deleted while in use": [3],
    "injected failures repeat for times requests, or for every request until cleared": [15],
  ]

  /// The client's waits run on the mock's clock: waiting a minute for a decision that never comes
  /// takes no real time.
  @Test func waitsTakeNoRealTime() async throws {
    let mock = try MockServerClient(moderate: { _ in try MockDecision("pending") })
    let asset = try await mock.assets.create(.content(.text("hello")), AssetsCreateOptions(name: "queued.txt"))
    let started = Date()
    do {
      _ = try await mock.assets.waitForDecision(asset.id, timeout: 60)
      Issue.record("expected a timeout")
    } catch let error as CalmLensError {
      #expect(error.code == CalmLensError.timeout)
    }
    #expect(Date().timeIntervalSince(started) < 30)
    #expect(mock.requests.count > 2, "it polled")
  }

  // MARK: Steps

  /// What a step returned: JSON, or a CDN response.
  enum Outcome {
    case json(JSONValue?)
    case served(HTTPResponse)

    var json: JSONValue? {
      switch self {
      case .json(let value): value
      case .served(let response):
        [
          "status": .number(Double(response.status)), "code": Self.code(response).map(JSONValue.string) ?? .null,
          "headers": .object(response.headers.mapValues(JSONValue.string)),
        ]
      }
    }

    static func code(_ response: HTTPResponse) -> String? {
      guard (response.header("content-type") ?? "").hasPrefix("application/json") else { return nil }
      return JSONValue.parse(response.body)?["code"]?.string
    }
  }

  func check(_ mock: MockServerClient, _ step: JSONValue, _ saved: inout [String: JSONValue], _ label: String, _ calls: Calls) async throws {
    let operation = step["operation"]?.string ?? ""
    let args = resolve(step["args"] ?? [:], saved)
    var requestOptions = RequestOptions()
    if let key = step["requestOptions"]?["idempotencyKey"]?.string { requestOptions.idempotencyKey = key }
    let expect = step["expect"] ?? [:]
    if let wanted = expect["error"] {
      do {
        _ = try await run(mock, operation, args, requestOptions, calls)
        Issue.record("\(label): expected \(wanted)")
      } catch let failure as IterationFailed {
        checkError(wanted, failure.error, saved, label)
      } catch let error as CalmLensError {
        checkError(wanted, error, saved, label)
      }
      return
    }
    let sent = mock.requests.count
    let outcome: Outcome
    do {
      outcome = try await run(mock, operation, args, requestOptions, calls)
    } catch {
      Issue.record("\(label): \(error)")
      return
    }
    if let status = expect["httpStatus"]?.int {
      #expect(mock.requests.dropFirst(sent).last?.status == status, "\(label): final response status")
    }
    if let wanted = expect["cdn"], case .served(let response) = outcome { checkCdn(resolve(wanted, saved), response, label) }
    let result = outcome.json
    if let name = expect["sameAs"]?.string {
      #expect(saved[name] != nil, "\(label): nothing saved as \(name)")
      #expect(jsonDiff(saved[name], result) == nil, "\(label): same as \(name): \(jsonDiff(saved[name], result) ?? "")")
    }
    for (path, raw) in (expect["result"]?.object ?? [:]).sorted(by: { $0.key < $1.key }) {
      let actual = at(result, path)
      if let contains = raw["$contains"] {
        #expect(actual?.array?.contains(resolve(contains, saved)) == true, "\(label): \(path) contains \(contains), got \(actual?.jsonText ?? "absent")")
      } else if let params = raw["$queryJson"]?.object {
        let query = URLComponents(string: actual?.string ?? "")?.queryItems ?? []
        for (name, value) in params {
          let sent = query.first { $0.name == name }?.value
          #expect(sent.flatMap { JSONValue.parse($0) } == value, "\(label): \(path) ?\(name)")
        }
      } else if let prefix = raw["$id"]?.string {
        #expect(actual?.string.map { matches($0, #"\A\#(prefix)_[0-9A-Za-z]{20}\z"#) } == true, "\(label): \(path) is a \(prefix) ID")
      } else {
        let wanted = resolve(raw, saved)
        if wanted == .null {
          #expect(actual == nil || actual == .null, "\(label): \(path) is null, got \(actual?.jsonText ?? "")")
        } else {
          #expect(jsonDiff(wanted, actual) == nil, "\(label): \(path): \(jsonDiff(wanted, actual) ?? "")")
        }
      }
    }
    if let name = step["save"]?.string { saved[name] = result ?? .null }
  }

  func run(_ mock: MockServerClient, _ operation: String, _ args: JSONValue, _ requestOptions: RequestOptions, _ calls: Calls) async throws -> Outcome {
    if operation.hasPrefix("mock.") { return try await runMock(mock, operation, args, calls) }
    if operation == "events.pages" {
      var options = try decodeOptions(EventsListOptions.self, args.object ?? [:])
      var pages: [JSONValue] = []
      while true {
        let page = try await mock.events.list(options, requestOptions: requestOptions)
        pages.append(page.json)
        guard page.hasMore else { break }
        options.cursor = page.nextCursor
      }
      return .json(.array(pages))
    }
    switch try await dispatch(mock.client, operation, args, requestOptions: requestOptions) {
    case .cdn(let response): return .served(HTTPResponse(status: response.status, headers: response.headers, body: response.body))
    case .void: return .json(nil)
    case let other: return .json(other.json)
    }
  }

  func runMock(_ mock: MockServerClient, _ operation: String, _ args: JSONValue, _ calls: Calls) async throws -> Outcome {
    switch operation {
    case "mock.decide": return .json(try mock.decide(args["assetId"]?.string ?? "", args["outcome"]?.string ?? "").json)
    case "mock.completeProcessing":
      return .json(try mock.completeProcessing(args["assetId"]?.string ?? "", try args["decision"].map(buildDecision)).json)
    case "mock.moderateCalls": return .json(.array(calls.all))
    case "mock.buildDecision":
      _ = try buildDecision(args)
      return .json(nil)
    case "mock.requests":
      return .json(
        .array(
          mock.requests.map { request in
            [
              "method": .string(request.method), "path": .string(request.path), "query": .object(request.query.mapValues(JSONValue.string)),
              "status": request.status.map { .number(Double($0)) } ?? .null,
            ]
          }))
    case "mock.clearRequests":
      mock.clearRequests()
      return .json(nil)
    case "mock.enqueueEvent": return .json(try mock.enqueueEvent(args.object ?? [:]).json)
    case "mock.grant":
      mock.setApiKeyGrants(args["grants"]?.array ?? [])
      return .json(nil)
    case "mock.fetchCdn": return .served(try await mock.fetchCdn(args["url"]?.string ?? ""))
    case "mock.failNext":
      if let times = args["times"]?.int {
        try mock.failNextRequest(
          args["failure"]?.string ?? "transport-error", operation: args["operation"]?.string, times: times, details: args["details"]?.object,
          retryAfter: args["retryAfter"]?.int)
      } else {
        try mock.failNextRequest(
          args["failure"]?.string ?? "transport-error", operation: args["operation"]?.string, details: args["details"]?.object,
          retryAfter: args["retryAfter"]?.int)
      }
      return .json(nil)
    case "mock.failRequests":
      try mock.failRequests(
        args["failure"]?.string ?? "transport-error", operation: args["operation"]?.string, details: args["details"]?.object,
        retryAfter: args["retryAfter"]?.int)
      return .json(nil)
    case "mock.clearFailures":
      mock.clearFailures()
      return .json(nil)
    case "mock.serveUrl":
      let content = args["content"] ?? [:]
      try mock.serveUrl(
        args["url"]?.string ?? "", content: Data(base64Encoded: content["base64"]?.string ?? "") ?? Data(), type: content["type"]?.string ?? "")
      return .json(nil)
    case "mock.receiveUploaderUpload":
      let content = args["content"] ?? [:]
      let asset = try mock.receiveUploaderUpload(
        args["uploaderId"]?.string ?? "", content: Data(base64Encoded: content["base64"]?.string ?? "") ?? Data(), name: args["name"]?.string ?? "",
        contentType: content["type"]?.string ?? "application/octet-stream", wait: args["wait"]?.bool != false)
      return .json(asset.json)
    default:
      throw UnknownOperation(operation: operation)
    }
  }

  // MARK: Checks

  /// Header names are case-insensitive; the mock's are lower-case.
  func checkCdn(_ wanted: JSONValue, _ response: HTTPResponse, _ label: String) {
    if let status = wanted["status"]?.int { #expect(response.status == status, "\(label): CDN status") }
    if let code = wanted["code"] { #expect(Outcome.code(response).map(JSONValue.string) ?? .null == code, "\(label): CDN code") }
    if let body = wanted["body"]?.string { #expect(String(decoding: response.body, as: UTF8.self) == body, "\(label): CDN body") }
    for (name, value) in wanted["headers"]?.object ?? [:] {
      #expect(response.header(name).map(JSONValue.string) ?? .null == value, "\(label): \(name) header")
    }
    for name in wanted["headersPresent"]?.array ?? [] { #expect(response.header(name.string ?? "") != nil, "\(label): \(name) header present") }
    if let prefix = wanted["bodyPrefixBase64"]?.string.flatMap({ Data(base64Encoded: $0) }) {
      #expect(response.body.prefix(prefix.count) == prefix, "\(label): body prefix")
    }
  }

  func checkError(_ wanted: JSONValue, _ error: CalmLensError, _ saved: [String: JSONValue], _ label: String) {
    if let code = wanted["code"]?.string { #expect(error.code == code, "\(label): code (\(error.message))") }
    if let status = wanted["status"] { #expect(error.status.map { JSONValue.number(Double($0)) } ?? .null == status, "\(label): status") }
    if let message = wanted["message"]?.string { #expect(error.message == message, "\(label): message") }
    if let retryAfter = wanted["retryAfter"] { #expect(error.retryAfter.map(JSONValue.number) ?? .null == retryAfter, "\(label): retryAfter") }
    // `details` lists only the keys to compare, and objects in them only the fields to compare.
    for (key, value) in wanted["details"]?.object ?? [:] {
      let expected = resolve(value, saved)
      let actual = error.details[key]
      if expected == .null {
        #expect(actual == nil || actual == .null, "\(label): details.\(key)")
      } else {
        let narrowed = listedFields(expected, actual)
        #expect(jsonDiff(expected, narrowed) == nil, "\(label): details.\(key): \(jsonDiff(expected, narrowed) ?? "")")
      }
    }
  }

  /// `actual` with each object in it narrowed to the keys `expected` lists.
  func listedFields(_ expected: JSONValue, _ actual: JSONValue?) -> JSONValue? {
    switch (expected, actual) {
    case (.object(let fields), .object(let values)?):
      .object(Dictionary(uniqueKeysWithValues: fields.map { key, field in (key, listedFields(field, values[key]) ?? .null) }))
    case (.array(let items), .array(let values)?): .array(values.enumerated().map { index, item in index < items.count ? (listedFields(items[index], item) ?? .null) : item })
    default: actual
    }
  }

  // MARK: Fixture markers

  /// Follows a dotted path: numeric segments index arrays, `length` is an array's length.
  func at(_ value: JSONValue?, _ path: String) -> JSONValue? {
    path.split(separator: ".").reduce(value) { current, segment in
      switch current {
      case .array(let items)?:
        if segment == "length" { return .number(Double(items.count)) }
        guard let index = Int(segment), items.indices.contains(index) else { return nil }
        return items[index]
      case .object(let fields)?: return fields[String(segment)]
      default: return nil
      }
    }
  }

  /// Resolves the `$ref`, `$concat`, `$withoutSuffix` and `$base64Repeat` markers.
  func resolve(_ value: JSONValue, _ saved: [String: JSONValue]) -> JSONValue {
    if let reference = value["$ref"]?.string {
      let pieces = reference.split(separator: ".", maxSplits: 1)
      let base = saved[String(pieces[0])]
      return (pieces.count > 1 ? at(base, String(pieces[1])) : base) ?? .null
    }
    if let parts = value["$concat"]?.array {
      return .string(parts.map { part in let resolved = resolve(part, saved); return resolved.string ?? resolved.jsonText }.joined())
    }
    if let spec = value["$withoutSuffix"] {
      let text = resolve(spec["value"] ?? .null, saved).string ?? ""
      let suffix = spec["suffix"]?.string ?? ""
      return .string(text.hasSuffix(suffix) ? String(text.dropLast(suffix.count)) : text)
    }
    if let spec = value["$base64Repeat"] {
      let text = String(repeating: spec["text"]?.string ?? "", count: spec["count"]?.int ?? 0)
      return .string(Data(text.utf8).base64EncodedString())
    }
    switch value {
    case .array(let items): return .array(items.map { resolve($0, saved) })
    case .object(let fields): return .object(fields.mapValues { resolve($0, saved) })
    default: return value
    }
  }

  // MARK: Moderation

  /// The `moderate` calls a scenario's mock received.
  final class Calls: @unchecked Sendable {
    private let lock = NSLock()
    private var calls: [JSONValue] = []
    func add(_ call: JSONValue) { lock.withLock { calls.append(call) } }
    var all: [JSONValue] { lock.withLock { calls } }
  }

  /// A `moderate` callback that records what it receives and answers by name, then by queue mode
  /// for uploads, else like the mock's default.
  func recordingModerate(_ spec: JSONValue, _ calls: Calls) -> MockModerate {
    { input in
      calls.add([
        "trigger": .string(input.trigger), "queued": .bool(input.queued), "assetId": .string(input.asset.id), "name": .string(input.asset.name),
        "text": input.content.text.map(JSONValue.string) ?? .null,
        "bytesBase64": input.content.bytes.map { .string($0.base64EncodedString()) } ?? .null,
      ])
      var answer = spec["byName"]?[input.asset.name]
      if answer == nil && input.trigger == "upload" { answer = spec[input.queued ? "queued" : "analyzed"] }
      if let answer { return try buildDecision(answer) }
      return try MockDecision(input.queued && input.trigger != "complete" ? "pending" : "allowed")
    }
  }
}

/// Builds a decision spec with the decision builder, in the order the fixture lists its calls.
func buildDecision(_ spec: JSONValue) throws -> MockDecision {
  if let status = spec.string { return try MockDecision(status) }
  var decision = try MockDecision(spec["status"]?.string ?? "")
  for flag in spec["flags"]?.array ?? [] {
    decision = try decision.flag(
      flag["category"]?.string ?? "", flag["score"]?.double ?? -1, qualifiers: (flag["qualifiers"]?.object ?? [:]).compactMapValues(\.double))
  }
  for category in spec["notEvaluated"]?.array ?? [] { decision = try decision.notEvaluated(category.string ?? "") }
  for region in spec["regions"]?.array ?? [] {
    decision = try decision.region(
      region["region"]?.string ?? "", region["status"]?.string ?? "", rule: region["rule"]?.string ?? "", category: region["category"]?.string)
  }
  if let review = spec["pendingReview"] {
    decision = try decision.pendingReview(
      review["reason"]?.string ?? "", uncertainCategories: (review["uncertainCategories"]?.array ?? []).compactMap(\.string))
  }
  if let ocr = spec["ocr"] { decision = try decision.withOcr(ocr["text"]?.string ?? "", textRegions: ocr["textRegions"]?.array ?? []) }
  if let links = spec["linkDetection"] {
    decision = try decision.withLinkDetection(qrCodes: links["qrCodes"]?.array ?? [], links: links["links"]?.array ?? [])
  }
  if let people = spec["personDetection"] { decision = try decision.withPersonDetection(people["people"]?.array ?? []) }
  if let faces = spec["faceDetection"] { decision = try decision.withFaceDetection(faces["faces"]?.array ?? []) }
  return decision
}
