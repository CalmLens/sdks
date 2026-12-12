import Foundation
import Testing

@testable import CalmLensServer

/// Signing, webhooks and response parsing every SDK does identically: upload-tokens.json,
/// commenter-tokens.json, signed-asset-urls.json, webhooks.json, server-timing.json,
/// transform-options.json, rejections.json and upload-mime-types.json.
@Suite struct SigningContractTests {
  static let uploadTokens = fixture("upload-tokens")
  static let commenterTokens = fixture("commenter-tokens")
  static let signedUrls = fixture("signed-asset-urls")
  static let webhooks = fixture("webhooks")
  static let serverTiming = fixture("server-timing")
  static let transforms = fixture("transform-options")

  static func offline(apiKey: String = "key", projectId: String = "project-1", cdnBaseURL: String? = nil) throws -> CalmLensServerClient {
    try CalmLensServerClient(apiKey: apiKey, projectId: projectId, cdnBaseURL: cdnBaseURL, transport: ScriptedTransport([]))
  }

  /// The cases whose lifetime, if any, is a whole number of seconds. A lifetime is an `Int` in Swift,
  /// so a fractional one, which the other SDKs refuse at run time, doesn't compile.
  static func whole(_ cases: JSONValue?, _ key: String) -> [Int] {
    cases!.array!.indices.filter { index in
      let options = cases![index]!["options"]!
      return options[key].map { $0.int != nil } ?? true
    }
  }

  static func code(_ body: () throws -> Void) -> String? {
    do {
      try body()
      return nil
    } catch let error as CalmLensError {
      return error.code
    } catch {
      return "\(error)"
    }
  }

  // MARK: Upload tokens

  @Test(arguments: Array(uploadTokens["signing"]!.array!.indices)) func uploadTokenSigning(_ index: Int) throws {
    let entry = Self.uploadTokens["signing"]![index]!
    let options = entry["options"]!
    let signed = try CalmLensServerClient.UploadTokens.sign(
      apiKey: entry["apiKey"]!.string!, uploaderId: options["uploaderId"]!.string!,
      expiresIn: options["expiresIn"]?.int ?? Self.uploadTokens["defaultExpiresInSeconds"]!.int!, externalId: options["externalId"]?.string,
      authorId: options["authorId"]?.string, parentId: options["parentId"]?.string, now: Int64(entry["now"]!.int!), nonce: entry["nonce"]!.string!)
    #expect(signed.token == entry["expected"]!["token"]!.string!, "\(entry["name"]!)")
    #expect(signed.expiresAt == Int64(entry["expected"]!["expiresAt"]!.int!), "\(entry["name"]!)")
  }

  @Test(arguments: whole(uploadTokens["rejections"], "expiresIn")) func uploadTokenRejection(_ index: Int) throws {
    let entry = Self.uploadTokens["rejections"]![index]!
    let options = entry["options"]!
    let client = try Self.offline(apiKey: entry["apiKey"]!.string!)
    let expiresIn = options["expiresIn"]?.int ?? Self.uploadTokens["defaultExpiresInSeconds"]!.int!
    let code = Self.code {
      _ = try client.uploadTokens.sign(
        uploaderId: options["uploaderId"]!.string!, expiresIn: expiresIn, externalId: options["externalId"]?.string,
        authorId: options["authorId"]?.string, parentId: options["parentId"]?.string)
    }
    #expect(code == entry["error"]!.string!, "\(entry["name"]!)")
  }

  @Test func uploadTokensDefaultToTheSharedLifetime() throws {
    let client = try Self.offline()
    let before = Int64(Date().timeIntervalSince1970 * 1000)
    let signed = try client.uploadTokens.sign(uploaderId: "upl-1")
    let lifetime = Int64(Self.uploadTokens["defaultExpiresInSeconds"]!.int! * 1000)
    #expect((before + lifetime - 1000...before + lifetime + 5000).contains(signed.expiresAt))
    #expect(signed.token.hasPrefix(Self.uploadTokens["prefix"]!.string!))
  }

  // MARK: Commenter tokens

  static func commenter(_ user: JSONValue) -> CommenterUser {
    CommenterUser(id: user["id"]!.string!, name: user["name"]!.string!, avatarUrl: user["avatarUrl"]?.string, email: user["email"]?.string)
  }

  @Test(arguments: Array(commenterTokens["signing"]!.array!.indices)) func commenterTokenSigning(_ index: Int) throws {
    let entry = Self.commenterTokens["signing"]![index]!
    let options = entry["options"]!
    let signed = try CalmLensServerClient.CommenterTokens.sign(
      apiKey: entry["apiKey"]!.string!, siteId: options["siteId"]!.string!, user: Self.commenter(options["user"]!),
      expiresInSeconds: options["expiresInSeconds"]?.int ?? Self.commenterTokens["defaultExpiresInSeconds"]!.int!, now: Int64(entry["now"]!.int!))
    #expect(signed.token == entry["expected"]!["token"]!.string!, "\(entry["name"]!)")
    #expect(signed.expiresAt == Int64(entry["expected"]!["expiresAt"]!.int!), "\(entry["name"]!)")
  }

  @Test(arguments: whole(commenterTokens["rejections"], "expiresInSeconds")) func commenterTokenRejection(_ index: Int) throws {
    let entry = Self.commenterTokens["rejections"]![index]!
    let options = entry["options"]!
    let expiresIn = options["expiresInSeconds"]?.int ?? Self.commenterTokens["defaultExpiresInSeconds"]!.int!
    let client = try Self.offline(apiKey: entry["apiKey"]!.string!)
    let code = Self.code {
      _ = try client.commenterTokens.sign(siteId: options["siteId"]!.string!, user: Self.commenter(options["user"]!), expiresInSeconds: expiresIn)
    }
    #expect(code == entry["error"]!.string!, "\(entry["name"]!)")
  }

  // MARK: Signed asset URLs

  @Test(arguments: Array(signedUrls["signing"]!.array!.indices)) func signedAssetUrl(_ index: Int) throws {
    let entry = Self.signedUrls["signing"]![index]!
    let client = try Self.offline(apiKey: entry["apiKey"]!.string!, projectId: entry["clientProjectId"]!.string!, cdnBaseURL: entry["cdnBaseUrl"]!.string!)
    var options = entry["options"]!.object!
    let expiresIn = options.removeValue(forKey: "expiresIn")?.int ?? Self.signedUrls["defaultExpiresInSeconds"]!.int!
    let signed = try client.cdn.sign(cdnLocation(options), expiresIn: expiresIn, now: Int64(entry["now"]!.int!))
    #expect(signed.url == entry["expected"]!["url"]!.string!, "\(entry["name"]!)")
    #expect(signed.expiresAt == entry["expected"]!["expiresAt"]!.int!, "\(entry["name"]!)")
  }

  @Test(arguments: Array(signedUrls["transformSigning"]!.array!.indices)) func signedTransformUrl(_ index: Int) throws {
    let entry = Self.signedUrls["transformSigning"]![index]!
    let client = try Self.offline(apiKey: entry["apiKey"]!.string!, projectId: entry["clientProjectId"]!.string!, cdnBaseURL: entry["cdnBaseUrl"]!.string!)
    #expect(try client.cdn.signTransformUrl(cdnLocation(entry["options"]!.object!)) == entry["expected"]!["url"]!.string!, "\(entry["name"]!)")
  }

  @Test(arguments: whole(signedUrls["rejections"], "expiresIn")) func signedAssetUrlRejection(_ index: Int) throws {
    let entry = Self.signedUrls["rejections"]![index]!
    var options = entry["options"]!.object!
    let expiresIn = options.removeValue(forKey: "expiresIn")?.int ?? Self.signedUrls["defaultExpiresInSeconds"]!.int!
    let client = try Self.offline()
    #expect(Self.code { _ = try client.cdn.signAssetUrl(cdnLocation(options), expiresIn: expiresIn) } == entry["error"]!.string!, "\(entry["name"]!)")
  }

  // MARK: Transform selectors

  @Test(arguments: Array(transforms["cases"]!.array!.indices)) func transformSelector(_ index: Int) throws {
    let entry = Self.transforms["cases"]![index]!
    let client = try Self.offline()
    let url = try client.cdn.getAssetUrl(cdnLocation(["assetId": "asset-1", "transform": entry["options"]!]))
    #expect(url == "https://cdn.calmlens.com/v1/assets/project-1/asset-1/rendered/\(entry["selector"]!.string!)")
  }

  /// Options the CDN refuses are the CDN's to judge: the client still builds their URL.
  @Test(arguments: Array(transforms["invalid"]!.array!.indices)) func transformOptionsTheCdnRefuses(_ index: Int) throws {
    let entry = Self.transforms["invalid"]![index]!
    let client = try Self.offline()
    let url = try client.cdn.getAssetUrl(cdnLocation(["assetId": "asset-1", "transform": entry["options"]!]))
    let selector = url.components(separatedBy: "/rendered/")[1]
    for key in entry["unknownKeys"]!.array! {
      #expect(selector.range(of: "(^|,)\(NSRegularExpression.escapedPattern(for: key.string!))[=.]", options: .regularExpression) != nil, "\(key)")
    }
  }

  // MARK: Refused requests

  @Test(arguments: whole(fixture("rejections"), "expiresIn")) func refusedRequest(_ index: Int) async throws {
    let entry = fixture("rejections")[index]!
    let args = entry["options"]!.object!
    let client = try Self.offline()
    do {
      _ = try await dispatch(client, entry["operation"]!.string!, .object(args))
      Issue.record("\(entry["name"]!) was sent")
    } catch let error as CalmLensError {
      #expect(error.code == entry["error"]!.string!, "\(entry["name"]!)")
      #expect(error.kind.rawValue == entry["kind"]!.string!, "\(entry["name"]!)")
    }
  }

  /// Which types the API takes is the API's to judge: the client sends an upload of any type and
  /// raises the API's error.
  @Test(arguments: fixture("upload-mime-types")["refused"]!.array!.map { $0.string! }) func uploadOfARefusedType(_ type: String) async throws {
    let refusal: JSONValue = [
      "status": 415, "headers": ["content-type": "application/json"],
      "body": ["code": .string(ErrorCodes.uploadUnsupportedType), "message": "Unsupported", "requestId": "req-1", "details": [:]],
    ]
    let transport = ScriptedTransport([refusal])
    let client = try CalmLensServerClient(apiKey: "key", projectId: "project-1", maxRetries: 0, transport: transport)
    await #expect(throws: CalmLensError.self) {
      _ = try await client.assets.create(.content(.bytes(Data("x".utf8), type: type)), .init(name: "file"))
    }
    #expect(transport.requests.count == 1)
  }

  // MARK: Webhooks

  static func headers(_ value: JSONValue) -> [String: [String]] {
    value.object!.mapValues { $0.array?.map { $0.string! } ?? [$0.string!] }
  }

  @Test(arguments: Array(webhooks["signatures"]!.array!.indices)) func webhookSignature(_ index: Int) throws {
    let entry = Self.webhooks["signatures"]![index]!
    let header = try Webhooks.signatureHeader(
      payload: Data(entry["body"]!.string!.utf8), timestamp: Int64(entry["timestamp"]!.string!)!, secret: entry["secret"]!.string!)
    #expect(header == entry["signature"]!.string!)
  }

  @Test(arguments: Array(webhooks["verification"]!.array!.indices)) func webhookVerification(_ index: Int) {
    let entry = Self.webhooks["verification"]![index]!
    let valid = Webhooks.verify(
      payload: Data(entry["body"]!.string!.utf8), signature: entry["signature"]?.string, timestamp: entry["timestamp"]?.string,
      secret: entry["secret"]!.string!, toleranceSeconds: entry["toleranceSeconds"]?.int ?? Webhooks.defaultToleranceSeconds,
      now: Int64(entry["now"]!.int!))
    #expect(valid == entry["valid"]!.bool!, "\(entry["name"]!)")
  }

  @Test(arguments: Array(webhooks["headerCases"]!.array!.indices)) func webhookHeaders(_ index: Int) {
    let entry = Self.webhooks["headerCases"]![index]!
    let valid = Webhooks.verifyRequest(
      payload: Data(entry["body"]!.string!.utf8), headers: Self.headers(entry["headers"]!), secret: entry["secret"]!.string!,
      now: Int64(entry["now"]!.int!))
    #expect(valid == entry["valid"]!.bool!, "\(entry["name"]!)")
  }

  @Test(arguments: Array(webhooks["parseErrors"]!.array!.indices)) func webhookParseError(_ index: Int) {
    let entry = Self.webhooks["parseErrors"]![index]!
    let code = Self.code {
      _ = try Webhooks.parseEvent(
        payload: Data(entry["body"]!.string!.utf8), signature: entry["signature"]?.string, timestamp: entry["timestamp"]?.string,
        secret: entry["secret"]!.string!, now: Int64(entry["now"]!.int!))
    }
    #expect(code == entry["error"]!.string!, "\(entry["name"]!)")
  }

  @Test(arguments: Array(webhooks["parsed"]!.array!.indices)) func webhookParsed(_ index: Int) throws {
    let entry = Self.webhooks["parsed"]![index]!
    let event = try Webhooks.parseEvent(
      payload: Data(entry["body"]!.string!.utf8), signature: entry["signature"]?.string, timestamp: entry["timestamp"]?.string,
      secret: entry["secret"]!.string!, now: Int64(entry["now"]!.int!))
    let actual = try JSONCoding.value(of: event).object!
    for (key, value) in entry["expected"]!.object! {
      #expect(actual[key] ?? .null == value, "\(entry["name"]!): \(key)")
    }
    #expect(Webhooks.isTest(event) == entry["isTest"]!.bool!, "\(entry["name"]!)")
  }

  @Test(arguments: Array(webhooks["parsing"]!.array!.indices)) func webhookParsing(_ index: Int) throws {
    let entry = Self.webhooks["parsing"]![index]!
    let event = try Webhooks.parseEvent(
      payload: Data(entry["body"]!.string!.utf8), signature: entry["signature"]?.string, timestamp: entry["timestamp"]?.string,
      secret: entry["secret"]!.string!, now: Int64(entry["now"]!.int!))
    #expect(event.type.rawValue == entry["expectedType"]!.string!)
    #expect(event.facts.first?.key.rawValue == entry["expectedFactKey"]!.string!)
  }

  static func event(_ value: JSONValue) throws -> Event { try JSONCoding.decode(Event.self, from: value) }

  @Test(arguments: Array(webhooks["payloads"]!.array!.indices)) func webhookPayload(_ index: Int) throws {
    let entry = Self.webhooks["payloads"]![index]!
    #expect(JSONValue.parse(Webhooks.toPayload(try Self.event(entry["event"]!))) == entry["payload"]!)
  }

  @Test(arguments: Array(webhooks["roundTrips"]!.array!.indices)) func webhookRoundTrip(_ index: Int) throws {
    let entry = Self.webhooks["roundTrips"]![index]!
    let payload = Webhooks.toPayload(try Self.event(entry["event"]!))
    #expect(String(decoding: payload, as: UTF8.self) == entry["body"]!.string!, "\(entry["name"]!)")
    let headers = try Webhooks.createHeaders(
      payload: payload, deliveryId: entry["deliveryId"]!.string!, secret: entry["secret"]!.string!,
      timestamp: Int64(entry["timestampSeconds"]!.int!))
    #expect(JSONValue.object(headers.mapValues(JSONValue.string)) == entry["headers"]!, "\(entry["name"]!)")
    let event = try Webhooks.parseEvent(
      payload: payload, headers: headers.mapValues { [$0] }, secret: entry["secret"]!.string!,
      now: Int64(entry["timestampSeconds"]!.int!))
    #expect(try JSONCoding.value(of: event) == JSONCoding.value(of: Self.event(entry["event"]!)), "\(entry["name"]!)")
    #expect(Webhooks.isTest(event) == entry["isTest"]!.bool!, "\(entry["name"]!)")
  }

  @Test(arguments: Array(webhooks["testFacts"]!.array!.indices)) func webhookTestFact(_ index: Int) throws {
    let entry = Self.webhooks["testFacts"]![index]!
    let event = try Self.event(entry["event"]!)
    #expect(Webhooks.isTest(event) == entry["isTest"]!.bool!, "\(entry["name"]!)")
    #expect(event.isTest == entry["isTest"]!.bool!, "\(entry["name"]!)")
  }

  @Test(arguments: Array(webhooks["resourceSequences"]!.array!.indices)) func webhookResourceSequence(_ index: Int) throws {
    let entry = Self.webhooks["resourceSequences"]![index]!
    #expect(Webhooks.isNewerEvent(try Self.event(entry["event"]!), after: entry["lastSequence"]?.int) == entry["newer"]!.bool!, "\(entry["name"]!)")
  }

  @Test(arguments: Array(webhooks["factLookups"]!.array!.indices)) func webhookFactLookup(_ index: Int) throws {
    let entry = Self.webhooks["factLookups"]![index]!
    let value = Webhooks.eventFact(try Self.event(entry["event"]!), EventFactKey(rawValue: entry["key"]!.string!))
    #expect(value ?? .null == entry["value"]!, "\(entry["name"]!)")
  }

  @Test(arguments: Array(webhooks["factObjects"]!.array!.indices)) func webhookFactObject(_ index: Int) throws {
    let entry = Self.webhooks["factObjects"]![index]!
    let event = try Self.event(entry["event"]!)
    #expect(JSONValue.object(Webhooks.eventFacts(event)) == entry["facts"]!, "\(entry["name"]!)")
  }

  // MARK: Server-Timing

  @Test(arguments: Array(serverTiming["parse"]!.array!.indices)) func serverTimingHeader(_ index: Int) {
    let entry = Self.serverTiming["parse"]![index]!
    let timing = ServerTiming.parse(entry["header"]?.string)
    let actual: JSONValue =
      timing.map {
        ["totalMs": .number($0.totalMs), "phases": .object($0.phases.mapValues(JSONValue.number)), "cold": .bool($0.cold)]
      } ?? .null
    #expect(actual == entry["expected"]!, "\(entry["name"]!)")
  }

  @Test(arguments: Array(serverTiming["overhead"]!.array!.indices)) func serverTimingOverhead(_ index: Int) {
    let entry = Self.serverTiming["overhead"]![index]!
    let overhead = ServerTiming.clientOverheadMs(durationMs: entry["durationMs"]!.double!, timing: ServerTiming.parse(entry["header"]?.string))
    #expect(overhead.map(JSONValue.number) ?? .null == entry["clientOverheadMs"]!)
  }
}
