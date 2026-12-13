@testable import CalmLensServer
import CalmLensTesting
import Foundation
import Testing

/// The mock's part of surface.json: every `mock.*` capability and `mock-*` kind exists under its
/// Swift name, and the mock's constants have their contract values.
struct MockSurfaceTests {
  static let capabilities = fixture("surface")["capabilities"]!.array!.filter { capability in
    capability["id"]!.string!.hasPrefix("mock.") || capability["kind"]!.string!.hasPrefix("mock-")
  }

  /// Each Swift name the mock capabilities use, with a call through it: a name that no longer
  /// exists stops this file compiling, and one missing here fails `everyCapabilityHasASwiftName`.
  static let names: [String: @Sendable () async throws -> Void] = [
    "MockServerClient": { _ = try MockServerClient() },
    "moderate": { _ = try MockServerClient(moderate: { _ in try MockDecision("blocked") }) },
    "MockDecision": { _ = try MockDecision("allowed") },
    "completeProcessing": { _ = try? MockServerClient().completeProcessing("asset-1") },
    "failNextRequest": { try MockServerClient().failNextRequest() },
    "failRequests": { try MockServerClient().failRequests() },
    "clearFailures": { try MockServerClient().clearFailures() },
    "serveUrl": { try MockServerClient().serveUrl("https://example.com/a.png", content: Data(), type: "image/png") },
    "decide": { _ = try? MockServerClient().decide("asset-1", "allowed") },
    "enqueueEvent": { _ = try MockServerClient().enqueueEvent(["type": "asset.decided"]) },
    "MockServerClient.apiKeyId": { _ = MockServerClient.apiKeyId },
    "MockServerClient.createApiKey": { _ = MockServerClient.createApiKey() },
    "MockServerClient.signAssetUrl": {
      _ = try MockServerClient.signAssetUrl(apiKey: "key", CdnAssetLocation(assetId: "asset-1"), projectId: "project-1", now: 0)
    },
    "MockServerClient.signCommenterToken": {
      _ = try MockServerClient.signCommenterToken(apiKey: "key", projectId: "project-1", user: CommenterUser(id: "user-1", name: "User"), now: 0)
    },
    "MockServerClient.signUploadToken": {
      _ = try MockServerClient.signUploadToken(apiKey: "key", uploaderId: "uploader-1", now: 0, nonce: "nonce")
    },
  ]

  @Test func everyCapabilityHasASwiftName() {
    let wanted = Set(Self.capabilities.compactMap { $0["names"]?["swift"]?.string })
    #expect(wanted.count == Self.capabilities.count, "every mock capability has a Swift name")
    #expect(wanted == Set(Self.names.keys))
  }

  @Test(arguments: names.keys.sorted()) func capabilityWorks(_ name: String) async throws {
    try await Self.names[name]!()
  }

  @Test func apiKeyIdMatchesTheContract() {
    let constant = Self.capabilities.first { $0["id"] == "mock.apiKeyId" }
    #expect(constant?["value"]?.string == MockServerClient.apiKeyId)
  }
}
