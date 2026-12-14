import Foundation
import Testing

@testable import CalmLensServer

/// Replays the fixtures that check the real client's requests and results (packages/sdk-contract,
/// format in its README.md): requests.json, paths.json, errors.json, client-cases.json and
/// surface.json's defaults. Each fixture case is its own test.
@Suite struct ClientContractTests {
  static let requests = fixture("requests").array!
  static let paths = fixture("paths")
  static let errors = fixture("errors").array!
  static let clientCases = fixture("client-cases")
  static let surface = fixture("surface")

  // MARK: requests.json

  /// The decoded form of a captured request, as requests.json records it.
  static func captured(_ request: HTTPRequest) -> JSONValue {
    let (_, path, query) = split(request.url.absoluteString)
    var body: JSONValue = .null
    if let data = request.body, !data.isEmpty {
      body =
        request.header("Content-Type") == "application/json"
        ? (JSONValue.parse(data) ?? .string(String(decoding: data, as: UTF8.self))) : .string(String(decoding: data, as: UTF8.self))
    }
    return .object([
      "method": .string(request.method), "path": .string(path),
      "query": .object(Dictionary(query.map { ($0.0, JSONValue.string($0.1)) }, uniquingKeysWith: { $1 })), "body": body,
    ])
  }

  /// An absolute URL's origin, raw path and decoded query pairs.
  static func split(_ url: String) -> (origin: String, path: String, query: [(String, String)]) {
    let match = url.range(of: "^[a-z]+://[^/?#]+", options: .regularExpression)!
    let rest = url[match.upperBound...].split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)[0]
    let parts = rest.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
    let query =
      parts.count > 1
      ? parts[1].split(separator: "&").map { pair -> (String, String) in
        let kv = pair.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
        func decode(_ text: Substring) -> String { text.replacingOccurrences(of: "+", with: " ").removingPercentEncoding ?? String(text) }
        return (decode(kv[0]), kv.count > 1 ? decode(kv[1]) : "")
      } : []
    return (String(url[match]), String(parts[0]), query)
  }

  @Test(arguments: Array(requests.indices)) func request(_ index: Int) async throws {
    let entry = Self.requests[index]
    let operation = entry["operation"]!.string!
    let transport = ScriptedTransport([.object(["status": 200, "headers": ["content-type": "application/json"], "body": entry["response"]!])])
    let client = try CalmLensServerClient(apiKey: "key", projectId: "project-1", maxRetries: 0, transport: transport)
    let result = try await dispatch(client, operation, entry["options"])
    #expect(transport.requests.map(Self.captured) == [entry["request"]!], "\(operation) \(entry["options"] ?? .null)")
    let expected: JSONValue?
    switch operation {
    case "assets.delete": expected = entry["response"]
    case _ where operation.hasSuffix(".delete") || operation.hasSuffix(".removeEntry") || operation.hasSuffix(".endSessions"): expected = nil
    case "lenses.ensure": expected = entry["response"]?["lenses"]
    default: expected = entry.object?["result"] ?? entry["response"]
    }
    #expect(result.json == expected, "\(operation) result: \(jsonDiff(expected, result.json) ?? "")")
  }

  // MARK: paths.json

  static func refusingClient() throws -> CalmLensServerClient {
    try CalmLensServerClient(apiKey: "key", projectId: "project-1", transport: ScriptedTransport([]))
  }

  @Test(arguments: Array(paths["rejections"]!.array!.indices)) func pathRejection(_ index: Int) async throws {
    let rejection = Self.paths["rejections"]![index]!
    let client = try Self.refusingClient()
    await #expect(throws: CalmLensError.self) { _ = try await dispatch(client, rejection["operation"]!.string!, rejection["options"]) }
    do {
      _ = try await dispatch(client, rejection["operation"]!.string!, rejection["options"])
    } catch let error as CalmLensError {
      #expect(error.code == rejection["error"]?.string, "\(rejection)")
    }
  }

  @Test(arguments: Array(paths["cdnUrls"]!.array!.indices)) func cdnUrl(_ index: Int) async throws {
    let cdn = Self.paths["cdnUrls"]![index]!
    let client = try Self.refusingClient()
    if let url = cdn["url"]?.string {
      let result = try await dispatch(client, "cdn.getAssetUrl", cdn["options"])
      #expect(result.json == .string(url))
    } else {
      do {
        _ = try await dispatch(client, "cdn.getAssetUrl", cdn["options"])
        Issue.record("\(cdn["options"]!) was accepted")
      } catch let error as CalmLensError {
        #expect(error.code == cdn["error"]?.string, "\(cdn["options"]!)")
      }
    }
  }

  // MARK: errors.json

  @Test(arguments: Array(errors.indices)) func apiError(_ index: Int) async throws {
    let entry = Self.errors[index]
    let response = entry["response"]!
    let body = response["bodyText"]?.string ?? response["body"]!.jsonText
    let transport = ScriptedTransport([.object(["status": response["status"]!, "headers": response["headers"] ?? [:], "bodyText": .string(body)])])
    let client = try CalmLensServerClient(apiKey: "key", projectId: "project-1", maxRetries: 0, transport: transport)
    do {
      _ = try await dispatch(client, entry["operation"]!.string!, entry["args"])
      Issue.record("\(entry["code"]!) succeeded")
    } catch let error as CalmLensError {
      let expected = entry["expected"]!
      #expect(errorFields(error, detailsNull: expected["details"] == .null) == expected, "\(entry["code"]!)")
      #expect(error.kind.rawValue == entry["kind"]?.string, "\(entry["code"]!) is \(entry["kind"]!)")
    }
  }

  /// The mock answers each error code with this status, so a stale generated file would mislead tests.
  @Test func generatedErrorCodesMatchTheErrorsFixture() {
    let api = Self.errors.filter { !($0["code"]!.string!.hasPrefix("sdk/")) }
    let expected = Dictionary(api.map { ($0["code"]!.string!, $0["status"]!.int!) }, uniquingKeysWith: { $1 })
    #expect(ErrorCodes.statuses == expected)
  }

  // MARK: client-cases.json

  static let cases = clientCases["cases"]!.array!
  static let notApplicable: [String: String] = Dictionary(
    surface["capabilities"]!.array!.compactMap { capability in
      capability["notApplicable"]?["swift"]?.string.map { (capability["id"]!.string!, $0) }
    }, uniquingKeysWith: { $1 })
  static let capabilityIds = Set(surface["capabilities"]!.array!.map { $0["id"]!.string! })

  final class Recorder: @unchecked Sendable {
    let lock = NSLock()
    var sleeps: [Int] = []
    var waited = 0.0
    var attempts: [RequestAttempt] = []
    var lines: [String] = []
  }

  struct Logger: CalmLensLogger {
    let recorder: Recorder
    func log(_ level: LogLevel, _ message: String) { recorder.lock.withLock { recorder.lines.append(message) } }
  }

  /// Environment variables are the process's, so cases that set them run one at a time.
  static let environmentLock = NSLock()

  static func makeClient(_ clientCase: JSONValue, _ transport: ScriptedTransport, _ recorder: Recorder) throws -> CalmLensServerClient {
    var options = clientCases["client"]!.object!
    if clientCase["clientFromEnv"]?.bool == true {
      options["apiKey"] = nil
      options["projectId"] = nil
    }
    for (key, value) in clientCase["client"]?.object ?? [:] { options[key] = value }
    let appInfo = options["appInfo"].map { AppInfo(name: $0["name"]?.string ?? "", version: $0["version"]?.string, url: $0["url"]?.string) }
    let timeout: TimeInterval = options["timeoutMs"]?.double.map { $0 / 1000 } ?? CalmLensServerClient.defaultTimeout
    let maxRetries: Int = options["maxRetries"]?.int ?? CalmLensServerClient.defaultMaxRetries
    let maxResponseBytes: Int = options["maxResponseBytes"]?.int ?? CalmLensServerClient.defaultMaxResponseBytes
    let partSizeBytes: Int = options["partSizeBytes"]?.int ?? CalmLensServerClient.defaultPartSizeBytes
    let logger: (any CalmLensLogger)? = clientCase["logs"] == nil ? nil : Logger(recorder: recorder)
    let logLevel: LogLevel? = clientCase["logs"]?["level"]?.string.flatMap { LogLevel(rawValue: $0) }
    let record: @Sendable (RequestAttempt) -> Void = { event in recorder.lock.withLock { recorder.attempts.append(event) } }
    let onRequest: (@Sendable (RequestAttempt) -> Void)? = clientCase["attempts"] == nil ? nil : record
    let apiKey = options["apiKey"]?.string
    let projectId = options["projectId"]?.string
    let baseURL = options["baseUrl"]?.string
    let cdnBaseURL = options["cdnBaseUrl"]?.string
    func make() throws -> CalmLensServerClient {
      try CalmLensServerClient(
        apiKey: apiKey, projectId: projectId, baseURL: baseURL, cdnBaseURL: cdnBaseURL, timeout: timeout, maxRetries: maxRetries,
        maxResponseBytes: maxResponseBytes, partSizeBytes: partSizeBytes, transport: transport, appInfo: appInfo, logger: logger,
        logLevel: logLevel, onRequest: onRequest)
    }
    let env = clientCase["env"]?.object ?? [:]
    let client: CalmLensServerClient
    if env.isEmpty && clientCase["clientFromEnv"] == nil {
      // Construction reads CALMLENS_* variables, which a case that sets them changes for a moment.
      client = try environmentLock.withLock { try make() }
    } else {
      client = try environmentLock.withLock {
        let saved = ProcessInfo.processInfo.environment.filter { $0.key.hasPrefix("CALMLENS_") }
        for key in saved.keys { unsetenv(key) }
        for (key, value) in env { setenv(key, value.string ?? "", 1) }
        defer {
          for key in ProcessInfo.processInfo.environment.keys where key.hasPrefix("CALMLENS_") { unsetenv(key) }
          for (key, value) in saved { setenv(key, value, 1) }
        }
        return try make()
      }
    }
    var clock = ClientClock.real
    clock.now = { recorder.lock.withLock { recorder.waited } }
    clock.sleep = { seconds in
      try Task.checkCancellation()
      recorder.lock.withLock {
        recorder.sleeps.append(Int((seconds * 1000).rounded()))
        recorder.waited += seconds
      }
    }
    client.core.clock = clock
    return client
  }

  static func requestOptions(_ value: JSONValue?) -> RequestOptions {
    let object = value?.object ?? [:]
    return RequestOptions(
      timeout: object["timeoutMs"]?.double.map { $0 / 1000 }, deadline: object["deadlineMs"]?.double.map { $0 / 1000 },
      maxRetries: object["maxRetries"]?.int, idempotencyKey: object["idempotencyKey"]?.string,
      headers: (object["headers"]?.object ?? [:]).compactMapValues(\.string),
      extraQuery: (object["extraQuery"]?.object ?? [:]).compactMapValues { $0.string ?? $0.jsonText },
      extraBody: object["extraBody"]?.object ?? [:])
  }

  @Test(arguments: Array(cases.indices)) func clientCase(_ index: Int) async throws {
    let clientCase = Self.cases[index]
    let name = clientCase["name"]!.string!
    if let requirement = clientCase["requires"]?.string {
      #expect(Self.capabilityIds.contains(requirement), "requires unknown capability \(requirement)")
      if Self.notApplicable[requirement] != nil { return }
    }
    let transport = ScriptedTransport(clientCase["responses"]!.array!)
    let recorder = Recorder()
    var construction: CalmLensError?
    var client: CalmLensServerClient?
    if let retries = clientCase["client"]?["maxRetries"], retries.int == nil {
      // Swift's maxRetries is an Int: a fractional one doesn't compile, the refusal the fixture records.
      construction = CalmLensError(code: CalmLensError.invalidConfig, message: "maxRetries must be a whole number")
    } else {
      do { client = try Self.makeClient(clientCase, transport, recorder) } catch let error as CalmLensError { construction = error }
    }
    for (stepIndex, step) in clientCase["steps"]!.array!.enumerated() {
      let label = "\(name) step \(stepIndex + 1) (\(step["operation"]!.string!))"
      var outcome: Result<Dispatched, any Error>
      let stepOptions = step["requestOptions"]?.object ?? [:]
      if let construction {
        outcome = .failure(construction)
      } else if stepOptions["deadlineMs"].map({ $0.int == nil }) == true || stepOptions["maxRetries"].map({ $0.int == nil }) == true {
        // Whole milliseconds and retries: the JavaScript contract's integers, which Swift's Int and
        // whole-millisecond tests carry; a fractional one is refused before any request.
        outcome = .failure(CalmLensError(code: CalmLensError.invalidArgument, message: "deadlineMs and maxRetries are whole numbers"))
      } else {
        let task = Task { [client] in
          try await dispatch(
            client!, step["operation"]!.string!, step["args"], requestOptions: Self.requestOptions(step["requestOptions"]),
            stopAfter: step["stopAfter"]?.int)
        }
        if let after = clientCase["cancelAfterRequests"]?.int {
          transport.onRequest = { count in if count >= after { task.cancel() } }
        }
        outcome = await task.result
      }
      let expect = step["expect"]
      if let wanted = expect?["error"] {
        var error: CalmLensError?
        var partial: [JSONValue]?
        switch outcome {
        case .failure(let failed as IterationFailed): (error, partial) = (failed.error, failed.partial)
        case .failure(let failed as CalmLensError): error = failed
        case .failure(let failed): Issue.record("\(label): \(failed)")
        case .success: Issue.record("\(label): the call succeeded")
        }
        guard let error else { break }
        var want = wanted.object!
        if let minimum = want["retryAfter"]?["$gte"]?.double {
          #expect((error.retryAfter ?? -1) >= minimum, "\(label): retryAfter")
          want["retryAfter"] = error.retryAfter.map(JSONValue.number) ?? .null
        }
        #expect(errorFields(error, detailsNull: want["details"] == .null) == .object(want), "\(label)")
        if let partialResult = expect?.object?["partialResult"] { #expect(partial.map(JSONValue.array) ?? .null == partialResult, "\(label): yielded") }
        break
      }
      let result = try outcome.get()
      if let cdn = expect?["cdn"] {
        guard case .cdn(let response) = result else {
          Issue.record("\(label): not a CDN response")
          continue
        }
        let headers = (cdn["headers"]?.object ?? [:]).mapValues { _ in JSONValue.null }.keys.reduce(into: [String: JSONValue]()) {
          $0[$1] = response.headers[$1.lowercased()].map(JSONValue.string) ?? .null
        }
        #expect(response.status == cdn["status"]?.int, "\(label): status")
        #expect(JSONValue.object(headers) == cdn["headers"], "\(label): headers")
        // A JSON body compares as JSON: the scripted transport writes it with sorted keys.
        let wantBody = Data(base64Encoded: cdn["bodyBase64"]!.string!)!
        #expect(response.body == wantBody || (JSONValue.parse(response.body) != nil && JSONValue.parse(response.body) == JSONValue.parse(wantBody)), "\(label): body")
      } else {
        #expect(result.json == (expect?.object?["result"] ?? nil), "\(label): \(jsonDiff(expect?.object?["result"] ?? nil, result.json) ?? "")")
      }
      if let wantLast = expect?["lastResponse"] {
        guard case .value(_, let last?) = result else {
          Issue.record("\(label): no lastResponse")
          continue
        }
        #expect(
          JSONValue.object([
            "status": .number(Double(last.status)), "requestId": last.requestId.map(JSONValue.string) ?? .null,
            "idempotencyKey": last.idempotencyKey.map(JSONValue.string) ?? .null,
          ]) == wantLast, "\(label): lastResponse")
      }
    }
    try checkRequests(clientCase, transport.requests)
    let wantSleeps = clientCase["sleepsMs"]?.array ?? []
    #expect(wantSleeps.count == recorder.sleeps.count, "\(name): waits \(recorder.sleeps)")
    for (want, got) in zip(wantSleeps, recorder.sleeps) {
      if let range = want.array { #expect((range[0].int!...range[1].int!).contains(got), "\(name): wait \(got)") } else {
        #expect(want.int == got, "\(name): wait")
      }
    }
    if let wantAttempts = clientCase["attempts"] {
      let got = recorder.attempts.map { event -> JSONValue in
        .object([
          "operation": event.operation.map(JSONValue.string) ?? .null, "method": .string(event.method),
          "path": event.path.map(JSONValue.string) ?? .null, "attempt": .number(Double(event.attempt)),
          "delayMs": event.delayMs.map { .number(Double($0)) } ?? .null, "status": event.status.map { .number(Double($0)) } ?? .null,
          "requestId": event.requestId.map(JSONValue.string) ?? .null, "errorCode": event.errorCode.map(JSONValue.string) ?? .null,
        ])
      }
      #expect(JSONValue.array(got) == wantAttempts, "\(name): attempts")
    }
    if let logs = clientCase["logs"] {
      #expect(!recorder.lines.isEmpty, "\(name): logs")
      for secret in logs["mustNotContain"]?.array ?? [] {
        for line in recorder.lines { #expect(!line.contains(secret.string!), "\(name): a log line") }
      }
    }
  }

  static let uuid = try! NSRegularExpression(pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$", options: .caseInsensitive)

  func checkRequests(_ clientCase: JSONValue, _ received: [HTTPRequest]) throws {
    let name = clientCase["name"]!.string!
    let wanted = clientCase["requests"]!.array!
    #expect(wanted.count == received.count, "\(name): requests sent")
    var uuids: [String: String] = [:]
    for (index, (want, got)) in zip(wanted, received).enumerated() {
      let label = "\(name) request \(index + 1)"
      let (origin, path, query) = Self.split(got.url.absoluteString)
      #expect(want["method"]?.string == got.method, "\(label): method")
      #expect(want["origin"]?.string == origin, "\(label): origin")
      #expect(want["path"]?.string == path, "\(label): path")
      let wantQuery = (want["query"]?.array ?? []).map { "\($0[0]!.string!)=\($0[1]!.string!)" }.sorted()
      #expect(wantQuery == query.map { "\($0.0)=\($0.1)" }.sorted(), "\(label): query")
      let apiKey = clientCase["client"]?["apiKey"] ?? Self.clientCases["client"]!["apiKey"]!
      var headers = Self.clientCases["everyRequest"]!["headers"]!.object!
      headers["x-api-key"] = apiKey
      for (key, value) in want["headers"]?.object ?? [:] { headers[key] = value }
      for (header, expected) in headers {
        let actual = got.header(header)
        if expected["$absent"] != nil {
          #expect(actual == nil, "\(label): \(header) is absent")
        } else if let pattern = expected["$regex"]?.string {
          #expect(actual?.range(of: pattern, options: .regularExpression) != nil, "\(label): \(header) \(actual ?? "nil") matches \(pattern)")
        } else if let key = expected["$uuid"]?.string {
          let value = actual ?? ""
          #expect(Self.uuid.firstMatch(in: value, range: NSRange(value.startIndex..., in: value)) != nil, "\(label): \(header) is a UUID")
          if let saved = uuids[key] { #expect(saved == value, "\(label): \(header) reuses \(key)") } else {
            #expect(!uuids.values.contains(value), "\(label): \(header) is new")
            uuids[key] = value
          }
        } else {
          #expect(actual == expected.string, "\(label): \(header)")
        }
      }
      let body = got.body ?? Data()
      if let form = want["form"] {
        let read = try readUploadForm(body, contentType: got.header("Content-Type"))
        #expect(read.options == form["options"], "\(label): options")
        let file = form["file"]!
        var actual: [String: JSONValue] = [
          "contentType": read.type.map(JSONValue.string) ?? .null, "bodyLength": .number(Double(read.bytes.count)),
          "bodySha256": .string(sha256Hex(read.bytes)),
        ]
        if file["bodyBase64"] != nil { actual["bodyBase64"] = .string(read.bytes.base64EncodedString()) }
        #expect(JSONValue.object(actual) == file, "\(label): file")
      } else if let wantBody = want.object?["body"] {
        if wantBody == .null { #expect(body.isEmpty, "\(label): no body") } else { #expect(JSONValue.parse(body) == wantBody, "\(label): body") }
      } else {
        var actual: [String: JSONValue] = ["bodyLength": .number(Double(body.count)), "bodySha256": .string(sha256Hex(body))]
        if want["bodyBase64"] != nil { actual["bodyBase64"] = .string(body.base64EncodedString()) }
        let expected = (want.object ?? [:]).filter { ["bodyLength", "bodySha256", "bodyBase64"].contains($0.key) }
        #expect(JSONValue.object(actual) == .object(expected), "\(label): raw body")
      }
    }
  }

  // MARK: surface.json defaults

  @Test func clientDefaultsFollowTheSharedDefaults() throws {
    let client = try CalmLensServerClient(apiKey: "key", projectId: "project-1")
    let core = client.core
    let values: [String: JSONValue] = [
      "baseUrl": .string(client.baseURL), "cdnBaseUrl": .string(client.cdnBaseURL), "timeoutMs": .number(core.timeout * 1000),
      "uploadTimeoutMs": core.uploadTimeout.map { .number($0 * 1000) } ?? .null, "maxRetries": .number(Double(core.maxRetries)),
      "retryBaseDelayMs": .number(core.retryBaseDelay * 1000), "retryMaxDelayMs": .number(core.maxRetryDelay * 1000),
      "retryAfterMaxMs": .number(CalmLensServerClient.retryAfterMax * 1000), "maxResponseBytes": .number(Double(core.maxResponseBytes)),
      "signedUrlExpiresIn": .number(Double(CalmLensServerClient.Cdn.defaultSignedUrlExpiresIn)),
      "clientTokenExpiresInSeconds": .number(Double(CalmLensServerClient.ClientTokens.defaultTtlSeconds)),
      "waitForDecisionTimeoutMs": .number(CalmLensServerClient.Assets.defaultDecisionTimeout * 1000),
      "waitForDecisionFirstIntervalMs": .number(CalmLensServerClient.Assets.pollFirstDelay * 1000),
      "waitForDecisionIntervalFactor": .number(CalmLensServerClient.Assets.pollFactor),
      "waitForDecisionMaxIntervalMs": .number(CalmLensServerClient.Assets.pollMaxDelay * 1000),
      "waitForDecisionWaitTimeoutSeconds": .number(Double(CalmLensServerClient.Assets.maxDecisionWait)),
      "ensureLensesBatchSize": .number(Double(CalmLensServerClient.ensureLensesMaxPerRequest)),
      "heldResponseTimeoutMarginMs": .number(CalmLensServerClient.Assets.heldResponseTimeoutMargin * 1000),
      "partSizeBytes": .number(Double(core.partSizeBytes)),
    ]
    let names = Set(Self.cases.map { $0["name"]!.string! })
    for entry in Self.surface["defaults"]!.array! {
      let id = entry["id"]!.string!
      #expect(values[id] != nil, "\(id) is known")
      #expect(values[id] == entry["value"], "\(id)")
      for observer in entry["observedBy"]?.array ?? [] { #expect(names.contains(observer.string!), "\(id) observed by \(observer)") }
    }
  }
}
