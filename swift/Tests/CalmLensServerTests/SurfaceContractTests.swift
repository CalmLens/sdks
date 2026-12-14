import Foundation
import Testing

@testable import CalmLensServer

/// The SDK's surface against types.json and surface.json: every operation with its path
/// parameters, options and fields, every method, constant and error kind, and which errors are
/// retryable.
@Suite struct SurfaceContractTests {
  static let types = fixture("types")
  static let surface = fixture("surface")
  static let operations = types["operations"]!.array!

  /// Each operation's generated signature takes its path parameters in order, and its options type
  /// knows exactly the other options the API takes.
  @Test(arguments: Array(operations.indices)) func operationSignature(_ index: Int) throws {
    let operation = Self.operations[index]
    let id = operation["id"]!.string!
    #expect(operation["names"]?["swift"]?.string == id)
    // CDN URLs are signed locally from a location (CdnAssetLocation), not an options type.
    if id == "cdn.signAssetUrl" { return }
    let signature = try #require(operationSignatures[id], "\(id) has no generated signature")
    let properties = operation["options"]?["properties"]?.object ?? [:]
    let params = properties.filter { $0.value["location"]?.string == "params" }.map(\.key)
    #expect(Set(signature.params) == Set(params), "\(id): path parameters")
    let options = Set(properties.filter { $0.value["location"]?.string != "params" }.map(\.key))
      .union((operation["options"]?["clientOptions"]?.array ?? []).map { $0.string! })
      // The idempotency key is a request option in Swift (RequestOptions.idempotencyKey).
      .subtracting(["idempotencyKey"])
    if let type = signature.options as? any CalmLensModel.Type {
      #expect(type.knownKeys == options, "\(id): options")
    } else {
      // Uploads take their content as an argument, not an option.
      #expect(options.subtracting(["content", "part", "url", "partNumber", "isFinal", "sizeInBytes"]).isEmpty, "\(id): options")
    }
    if operation["result"] == nil || operation["result"] == .null {
      #expect(signature.result == nil, "\(id): result")
    } else if id != "lenses.ensure" {
      #expect(signature.result != nil, "\(id): result")
    }
  }

  static let client = try! CalmLensServerClient(apiKey: "key", projectId: "project-1", maxRetries: 0, transport: ScriptedTransport([]))

  /// Every method surface.json lists is one the client has: the dispatcher reaches each through
  /// its Swift name (a call with no response to read fails, but not as an unknown operation).
  @Test(arguments: surface["capabilities"]!.array!.filter { $0["kind"] == "method" && $0["notApplicable"]?["swift"] == nil }.map { $0["names"]!["swift"]!.string! })
  func method(_ name: String) async {
    do {
      _ = try await dispatch(Self.client, name, ["assetId": "asset-1"])
    } catch is UnknownOperation {
      Issue.record("\(name) is not a client method")
    } catch {}
  }

  /// Each constant's Swift name and value.
  static let constants: [String: String] = [
    "Webhooks.deliveryHeader": Webhooks.deliveryHeader,
    "Webhooks.timestampHeader": Webhooks.timestampHeader,
    "Webhooks.signatureHeaderName": Webhooks.signatureHeaderName,
    "ErrorCodes.assetNotFound": ErrorCodes.assetNotFound,
    "CalmLensError.transportError": CalmLensError.transportError,
    "CalmLensError.timeout": CalmLensError.timeout,
    "CalmLensError.cancelled": CalmLensError.cancelled,
    "CalmLensError.invalidResponse": CalmLensError.invalidResponse,
    "CalmLensError.httpError": CalmLensError.httpError,
    "CalmLensError.responseTooLarge": CalmLensError.responseTooLarge,
    "CalmLensError.invalidArgument": CalmLensError.invalidArgument,
    "CalmLensError.invalidConfig": CalmLensError.invalidConfig,
    "CalmLensError.invalidWebhookSignature": CalmLensError.invalidWebhookSignature,
    "CalmLensError.invalidWebhookPayload": CalmLensError.invalidWebhookPayload,
  ]

  @Test func constants() {
    // The mock's constants are checked with the mock (MockContractTests).
    let listed = Self.surface["capabilities"]!.array!.filter {
      $0["kind"] == "constant" && $0["notApplicable"]?["swift"] == nil && !$0["id"]!.string!.hasPrefix("mock.")
    }
    #expect(Set(listed.map { $0["names"]!["swift"]!.string! }) == Set(Self.constants.keys))
    for capability in listed {
      #expect(Self.constants[capability["names"]!["swift"]!.string!] == capability["value"]?.string, "\(capability["id"]!)")
    }
  }

  /// The CDN resources are the ones the CDN serves.
  @Test func cdnResources() {
    let listed = Self.surface["capabilities"]!.array!.filter { $0["kind"] == "cdn-resource" }.map { $0["names"]!["swift"]!.string! }
    #expect(Set(listed) == Set(CalmLensServerClient.Cdn.resources))
  }

  /// Each error kind, its parent and its Swift name.
  @Test func errorKinds() {
    let kinds = Self.surface["errorKinds"]!.array!
    #expect(Set(kinds.map { $0["id"]!.string! }) == Set(CalmLensError.Kind.allCases.map(\.rawValue)))
    for kind in kinds {
      let swift = CalmLensError.Kind(rawValue: kind["id"]!.string!)
      #expect(swift?.parent?.rawValue == kind["parent"]?.string, "\(kind["id"]!)")
      let name = swift == .error ? "CalmLensError" : "CalmLensError.Kind.\(swift.map { "\($0)" } ?? "")"
      #expect(name == kind["names"]?["swift"]?.string, "\(kind["id"]!)")
    }
  }

  /// Whether each error is retryable, local and of which kind.
  @Test(arguments: Array(surface["retryable"]!.array!.indices)) func retryable(_ index: Int) {
    let entry = Self.surface["retryable"]![index]!
    let error = CalmLensError(code: entry["code"]!.string!, message: "", status: entry["status"]?.int)
    #expect(error.isRetryable == entry["retryable"]!.bool!, "\(entry)")
    #expect(error.kind.rawValue == entry["kind"]!.string!, "\(entry)")
    #expect((error.status == nil) == entry["local"]!.bool!, "\(entry)")
  }

  /// The error fields every SDK reads from one API error response.
  @Test func errorFields() async throws {
    let response = Self.surface["errorResponse"]!
    let transport = ScriptedTransport([.object(["status": response["status"]!, "headers": response["headers"]!, "body": response["body"]!])])
    let client = try CalmLensServerClient(apiKey: "key", projectId: "project-1", maxRetries: 0, transport: transport)
    let error = await #expect(throws: CalmLensError.self) {
      _ = try await dispatch(client, response["operation"]!.string!, response["options"])
    }
    let expected = response["expected"]!
    #expect(error?.code == expected["code"]?.string)
    #expect(error?.status == expected["status"]?.int)
    #expect(error?.requestId == expected["requestId"]?.string)
    #expect(error?.traceId == expected["traceId"]?.string)
    #expect(error?.retryAfter == expected["retryAfterSeconds"]?.double)
  }
}
