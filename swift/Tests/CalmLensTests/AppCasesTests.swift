import Foundation
import Testing

@testable import CalmLens

/// Replays app-cases.json (packages/sdk-contract/appCases.ts) through the app clients, as the
/// JavaScript and Java app clients do.
@Suite(.serialized) struct AppCasesTests {
  static let cases: [JSONValue] = (try? fixture("app-cases.json"))?["cases"]?.array ?? []
  static var names: [String] { cases.map { $0["name"]!.string! } }

  @Test(arguments: names) func replays(_ name: String) async throws {
    let fixture = try fixture("app-cases.json")
    let appCase = try #require(Self.cases.first { $0["name"]?.string == name })
    let options = appCase["options"]?.object ?? [:]
    let script = Script(appCase["exchanges"]?.array ?? [], baseURL: fixture["baseUrl"]!.string!)
    let checks = Checks()
    await HumanPasses.shared.reset()
    let humanCheck: (any HumanCheck)? = options.string("humanCheckToken").map { token in
      HumanCheckClosure { required in
        await checks.add(required)
        return token
      }
    }
    let run: (String, [String: JSONValue]) async throws -> JSONValue
    if appCase["client"]?.string == "uploader" {
      let client = try CalmLensAppClient(
        uploaderId: options.string("uploaderId")!, uploadToken: options.string("uploadToken"), projectId: options.string("projectId"),
        baseURL: fixture["baseUrl"]!.string!, cdnBaseURL: fixture["cdnBaseUrl"]!.string!, humanCheck: humanCheck, transport: script,
        partSizeBytes: options.number("partSizeBytes").map { Int($0) } ?? CalmLensAppClient.defaultPartSizeBytes, retryBaseDelay: 0)
      run = { call, args in try await Self.uploader(client, call, args) }
    } else {
      let client = try CalmLensCommentsClient(
        siteId: options.string("siteId")!, baseURL: fixture["baseUrl"]!.string!, session: options.string("session"), humanCheck: humanCheck,
        transport: script, retryBaseDelay: 0)
      run = { call, args in try await Self.comments(client, call, args) }
    }
    for step in appCase["steps"]?.array ?? [] {
      let call = step["call"]!.string!
      let args = step["args"]?.object ?? [:]
      let expect = step["expect"]!
      do {
        let result = try await run(call, args)
        if let mismatch = script.mismatch { Issue.record("\(name): \(mismatch)"); return }
        #expect(result == expect["result"], "\(call)")
      } catch let error as CalmLensError {
        if let mismatch = script.mismatch { Issue.record("\(name): \(mismatch)"); return }
        let want = try #require(expect["error"], "\(call) failed: \(error)")
        #expect(error.code == want["code"]?.string)
        #expect(error.status.map { JSONValue.number(Double($0)) } ?? .null == want["status"])
      }
    }
    #expect(script.mismatch == nil, "\(script.mismatch ?? "")")
    #expect(script.index == script.expected, "every exchange happened")
    let wanted = appCase["humanChecks"]?.array?.map { HumanCheckRequired(mode: $0["mode"]!.string!, action: $0["action"]!.string!) } ?? []
    #expect(await checks.all == wanted)
  }

  actor Checks {
    var all: [HumanCheckRequired] = []
    func add(_ required: HumanCheckRequired) { all.append(required) }
  }

  static func bytes(_ content: JSONValue) -> Data {
    if let base64 = content["bytesBase64"]?.string { return Data(base64Encoded: base64)! }
    if let text = content["text"]?.string { return Data(text.utf8) }
    let fill = content["fill"]!
    return Data(repeating: UInt8(fill["byte"]!.int!), count: fill["length"]!.int!)
  }

  static func upload(_ args: [String: JSONValue]) -> AppUpload {
    let content = args["content"]!
    if let text = content["text"]?.string { return .text(text, name: args.string("name")!) }
    return .data(bytes(content), name: args.string("name")!, contentType: args.string("contentType")!)
  }

  static func project(_ asset: UploadedAsset) -> JSONValue {
    ["id": .string(asset.id), "uploadStatus": .string(asset.uploadStatus), "classificationStatus": .string(asset.classificationStatus),
     "decision": asset.decision.map(JSONValue.string) ?? .null]
  }

  static func transform(_ value: JSONValue?) -> CdnTransform? {
    guard let value else { return nil }
    if let selector = value.string { return .selector(selector) }
    func convert(_ value: JSONValue) -> TransformValue {
      switch value {
      case .string(let s): return .string(s)
      case .number(let n): return .number(n)
      case .bool(let b): return .bool(b)
      case .array(let items): return .list(items.compactMap { $0.object?.mapValues(convert) })
      case .object(let o): return .options(o.mapValues(convert))
      case .null: return .string("")
      }
    }
    return .options(value.object!.mapValues(convert))
  }

  static func claims(_ value: JSONValue?) -> ViewerClaims? {
    value.map { ViewerClaims(region: $0["region"]?.string, ageConfirmed: $0["ageConfirmed"]?.bool ?? false) }
  }

  static func uploader(_ client: CalmLensAppClient, _ call: String, _ args: [String: JSONValue]) async throws -> JSONValue {
    switch call {
    case "create": return project(try await client.create(upload(args)))
    case "classify": return project(try await client.classify(upload(args)))
    case "retrieve": return project(try await client.retrieve(args.string("assetId")!))
    case "getTheme":
      let theme = try await client.getTheme()
      return ["colorScheme": .string(theme.colorScheme), "primary": theme.primary.map(JSONValue.string) ?? .null,
        "background": theme.background.map(JSONValue.string) ?? .null, "surface": theme.surface.map(JSONValue.string) ?? .null,
        "radius": theme.radius.map { .number(Double($0)) } ?? .null, "fontFamily": theme.fontFamily.map(JSONValue.string) ?? .null]
    case "getAssetUrl":
      return ["url": .string(try client.getAssetURL(assetId: args.string("assetId"), externalId: args.string("externalId"),
        projectId: args.string("projectId"), resource: args.string("resource") ?? "rendered", lens: args.string("lens"),
        transform: transform(args["transform"]), viewerClaims: claims(args["viewerClaims"])))]
    default: throw CalmLensError.argument("Unknown uploader call \(call)")
    }
  }

  static func comments(_ client: CalmLensCommentsClient, _ call: String, _ args: [String: JSONValue]) async throws -> JSONValue {
    let reader = { (commenter: Commenter) async -> JSONValue in
      ["commenterId": .string(commenter.id), "name": .string(commenter.name), "signedIn": .bool(await client.isSignedIn)]
    }
    switch call {
    case "signIn": return await reader(try await client.signIn(commenterToken: args.string("token")!).commenter)
    case "list":
      let page = try await client.list(thread: args.string("thread")!, sort: args.string("sort"), cursor: args.string("cursor"),
        parentId: args.string("parentId"))
      var replies: [String: JSONValue] = [:]
      for comment in page.comments where !comment.replies.isEmpty { replies[comment.id] = .array(comment.replies.map { .string($0.id) }) }
      return ["threadStatus": .string(page.thread.status), "commentIds": .array(page.comments.map { .string($0.id) }),
        "replyIds": .object(replies), "nextCursor": page.nextCursor.map(JSONValue.string) ?? .null]
    case "post":
      let posted = try await client.post(thread: args.string("thread")!, parentId: args.string("parentId"), body: args.string("body")!)
      return ["id": .string(posted.id), "status": .string(posted.status)]
    case "edit":
      let edited = try await client.edit(commentId: args.string("commentId")!, body: args.string("body")!)
      return ["id": .string(edited.id), "status": .string(edited.status)]
    case "delete":
      try await client.delete(commentId: args.string("commentId")!)
      return .null
    case "setLiked": return ["likes": .number(Double(try await client.setLiked(commentId: args.string("commentId")!, args["liked"]!.bool!)))]
    case "report":
      try await client.report(commentId: args.string("commentId")!, reason: args.string("reason"))
      return .null
    case "count":
      let threads = args["threads"]!.array!.map { $0.string! }
      let counts = try await client.count(threads: threads)
      return .object(Dictionary(uniqueKeysWithValues: threads.map { ($0, JSONValue.number(Double(counts[$0] ?? 0))) }))
    case "me": return await reader(try await client.me())
    case "deleteMe":
      try await client.deleteMe()
      return ["signedIn": .bool(await client.isSignedIn)]
    case "signOut":
      try await client.signOut()
      return ["signedIn": .bool(await client.isSignedIn)]
    default: throw CalmLensError.argument("Unknown comments call \(call)")
    }
  }
}
