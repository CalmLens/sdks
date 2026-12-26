@testable import CalmLensServer
@testable import CalmLensTesting
import Foundation
import Testing

/// An asset's fields, as the API sends them.
private func anAsset() async throws -> [String: JSONValue] {
  let mock = try MockServerClient()
  let asset = try await mock.assets.classify(.content(.text("text")), .init(name: "text"))
  return try JSONCoding.value(of: asset).object ?? [:]
}

/// An API that takes an upload of `count` parts in any order. It answers no later part until
/// `together` of them are in flight, or two seconds have passed.
private actor PartsAPI: CalmLensTransport {
  let count: Int
  let together: Int
  private(set) var parts: [Int: Data] = [:]
  private(set) var keys: [Int: String] = [:]
  private(set) var sent: [Int] = []
  private(set) var first: [String: String] = [:]
  private(set) var listed = 0
  private(set) var mostInFlight = 0
  private var inFlight = 0
  private var refused: Int?
  private let template: [String: JSONValue]

  init(count: Int, together: Int = 1) async throws {
    template = try await anAsset()
    self.count = count
    self.together = together
  }

  func refuse(_ number: Int?) {
    refused = number
    sent = []
  }

  private func asset() -> HTTPResponse {
    let done = parts.count == count
    var asset = template
    asset["upload"] = ["status": done ? "completed" : "uploading", "expiresAt": done ? .null : 1]
    return HTTPResponse(status: 200, headers: ["content-type": "application/json"], body: JSONValue.object(asset).jsonData)
  }

  func send(_ request: HTTPRequest) async throws -> HTTPResponse {
    let url = URLComponents(string: request.url.description)!
    if request.method == "GET", url.path.hasSuffix("/parts") {
      listed += 1
      let stored = parts.map { JSONValue.object(["partNumber": .number(Double($0.key)), "sha256": .string(Signing.sha256Hex($0.value))]) }
      return HTTPResponse(status: 200, headers: ["content-type": "application/json"], body: JSONValue.object(["parts": .array(stored)]).jsonData)
    }
    if request.method == "GET" || request.header("Idempotency-Replay-Only") == "true" { return asset() }
    let query = Dictionary(uniqueKeysWithValues: (url.queryItems ?? []).map { ($0.name, $0.value ?? "") })
    let number = Int(query["partNumber"] ?? "")!
    var body = request.body ?? Data()
    if number == 1 {
      first = query
      // The form holds the options, then the file.
      let gap = Data("\r\n\r\n".utf8)
      let options = body.range(of: gap)!
      let start = body.range(of: gap, in: options.upperBound..<body.endIndex)!.upperBound
      body = Data(body[start..<(start + Int(query["sizeInBytes"]!)!)])
    } else {
      inFlight += 1
      mostInFlight = max(mostInFlight, inFlight)
      let until = Date().addingTimeInterval(2)
      while mostInFlight < together, Date() < until { try await Task.sleep(nanoseconds: 5_000_000) }
      inFlight -= 1
    }
    if number == refused || query["sha256"] != Signing.sha256Hex(body) {
      let error: JSONValue = ["code": "upload/checksum-mismatch", "message": ""]
      return HTTPResponse(status: 400, headers: ["content-type": "application/json"], body: error.jsonData)
    }
    sent.append(number)
    parts[number] = body
    keys[number] = request.header("Idempotency-Key")
    return asset()
  }

  var stored: Data { parts.sorted { $0.key < $1.key }.reduce(into: Data()) { $0.append($1.value) } }
}

/// Uploads with checksums, and whose parts are sent several at once.
struct ParallelPartsTests {
  static let mib = 1024 * 1024
  static let part = 5 * mib

  /// Distinct bytes, so a part sent from the wrong offset shows.
  static func file(_ length: Int) -> Data { Data((0..<length).map { UInt8(truncatingIfNeeded: ($0 &* 7) % 251) }) }

  private func client(_ api: PartsAPI) throws -> CalmLensServerClient {
    try CalmLensServerClient(apiKey: "key", projectId: "p", maxRetries: 0, partSizeBytes: Self.part, transport: api)
  }

  /// Checks that a call fails with the error `code`.
  private func refused<T>(_ code: String, _ body: () async throws -> T) async {
    do {
      _ = try await body()
      Issue.record("Not refused: \(code)")
    } catch { #expect((error as? CalmLensError)?.code == code, "\(error)") }
  }

  private func content(_ data: Data, sha256: String? = nil, totalSha256: String? = nil, parallelParts: Bool = false) -> UploadContent {
    var content = UploadContent.bytes(data, type: "video/mp4")
    content.sha256 = sha256
    content.totalSha256 = totalSha256
    content.parallelParts = parallelParts
    return content
  }

  @Test func laterPartsAreSentFourAtOnceWithTheirChecksums() async throws {
    let file = Self.file(27 * Self.mib)
    let api = try await PartsAPI(count: 6, together: 4)
    let whole = Signing.sha256Hex(file)
    let asset = try await client(api).assets.create(
      .content(content(file, sha256: whole)), .init(name: "clip.mp4"), requestOptions: .init(idempotencyKey: "K"))
    #expect(asset.upload.status.rawValue == "completed")
    #expect(await api.stored == file)
    #expect(await api.keys == [1: "K", 2: "K:part-2", 3: "K:part-3", 4: "K:part-4", 5: "K:part-5", 6: "K:part-6"])
    #expect(await api.first["parallelParts"] == "true")
    #expect(await api.first["totalSha256"] == whole)
    #expect(await api.mostInFlight == 4)
  }

  @Test func aResumedUploadListsItsPartsAndSendsOnlyTheMissingOnes() async throws {
    let file = Self.file(27 * Self.mib)
    let api = try await PartsAPI(count: 6)
    let assets = try client(api).assets
    let create = { try await assets.create(.content(self.content(file)), .init(name: "clip.mp4"), requestOptions: .init(idempotencyKey: "K")) }
    await api.refuse(3)
    await refused(ErrorCodes.uploadChecksumMismatch, create)
    #expect(await api.listed == 0)
    let missing = Set(1...6).subtracting(await api.parts.keys)
    await api.refuse(nil)
    #expect(try await create().upload.status.rawValue == "completed")
    #expect(await api.sent.sorted() == missing.sorted())
    #expect(await api.listed == 1)
    #expect(await api.stored == file)
  }

  @Test func checksumsAndParallelPartsOnUploadsSentByHand() async throws {
    var body = try await anAsset()
    body["upload"] = ["status": "uploading", "expiresAt": 5]
    let open: JSONValue = ["status": 200, "body": .object(body)]
    let transport = ScriptedTransport([open, open, open])
    let assets = try CalmLensServerClient(apiKey: "key", projectId: "p", transport: transport).assets
    let bytes = Data("bytes".utf8)
    let asset = try await assets.create(
      .part(content(bytes, sha256: "aa", totalSha256: "bb", parallelParts: true), totalSizeInBytes: 7), .init(name: "a"))
    #expect(asset.upload.expiresAt == 5)
    _ = try await assets.uploadPart("a", content(bytes, sha256: "cc"), partNumber: 2)
    _ = try await assets.create(.content(content(bytes, sha256: "dd")), .init(name: "a"))
    let queries = transport.requests.map { URLComponents(string: $0.url.description)?.queryItems ?? [] }
    #expect(queries.map { $0.first { $0.name == "sha256" }?.value } == ["aa", "cc", "dd"])
    #expect(queries[0].first { $0.name == "totalSha256" }?.value == "bb")
    #expect(queries[0].first { $0.name == "parallelParts" }?.value == "true")
    var text = UploadContent.text("x")
    text.sha256 = "aa"
    await refused(CalmLensError.invalidArgument) { try await assets.create(.content(content(bytes, parallelParts: true)), .init(name: "a")) }
    await refused(CalmLensError.invalidArgument) { try await assets.create(.content(content(bytes, totalSha256: "aa")), .init(name: "a")) }
    await refused(CalmLensError.invalidArgument) { [text] in try await assets.create(.content(text), .init(name: "a")) }
    await refused(CalmLensError.invalidArgument) { [text] in try await assets.uploadPart("a", text, partNumber: 2) }
    #expect(transport.requests.count == 3)
  }

  private func start(_ mock: MockServerClient, _ file: Data, whole: String) async throws -> Asset {
    let first = Data(file[0..<Self.part])
    return try await mock.assets.create(
      .part(content(first, sha256: Signing.sha256Hex(first), totalSha256: whole, parallelParts: true), totalSizeInBytes: file.count),
      .init(name: "clip.mp4"))
  }

  @Test func theMockTakesPartsOfAParallelUploadInAnyOrder() async throws {
    let mock = try MockServerClient()
    let file = Self.file(11 * Self.mib)
    let whole = Signing.sha256Hex(file)
    let middle = Data(file[Self.part..<(2 * Self.part)])
    let last = Data(file[(2 * Self.part)...])
    let asset = try await start(mock, file, whole: whole)
    let expiresAt = try #require(asset.upload.expiresAt)
    #expect(expiresAt > asset.createdAt)
    let send = { (number: Int, data: Data, checksum: String) in
      try await mock.assets.uploadPart(asset.id, self.content(data, sha256: checksum), partNumber: number)
    }
    await refused(ErrorCodes.uploadChecksumMismatch) { try await send(3, last, whole) }
    let third = try await send(3, last, Signing.sha256Hex(last))
    #expect(third.upload.status.rawValue == "uploading")
    #expect(third.upload.partsReceived == 2)
    let other = Data(count: last.count)
    await refused(ErrorCodes.uploadPartConflict) { try await send(3, other, Signing.sha256Hex(other)) }
    let done = try await send(2, middle, Signing.sha256Hex(middle))
    #expect(done.upload.status.rawValue == "completed")
    #expect(done.upload.expiresAt == nil)
    #expect(done.content.sizeInBytes == file.count)
  }

  @Test func theMockResumesAnUploadFromItsStoredParts() async throws {
    let mock = try MockServerClient(partSizeBytes: Self.part)
    let file = Self.file(11 * Self.mib)
    let create = { try await mock.assets.create(.content(self.content(file)), .init(name: "clip.mp4"), requestOptions: .init(idempotencyKey: "K")) }
    // Part 1 arrives and every later request is lost, then only the parts the mock lacks are sent.
    try mock.failRequests(operation: "assets.uploadPart")
    await refused(CalmLensError.transportError, create)
    mock.clearFailures()
    let id = try #require(try await mock.assets.list().items.first?.id)
    _ = try await mock.assets.uploadPart(id, content(Data(file[(2 * Self.part)...])), partNumber: 3)
    mock.clearRequests()
    // Part 3 was stored without a checksum, so it isn't sent again.
    #expect(try await create().upload.status.rawValue == "completed")
    #expect(mock.requests.map(\.path) == ["/projects/\(mock.projectId)/assets", "/assets/\(id)/parts", "/assets/\(id)/parts"])
    #expect(mock.requests.compactMap { $0.query["partNumber"] } == ["1", "2"])
  }

  @Test func theMockRemovesAFileThatIsNotTheOneDeclared() async throws {
    let mock = try MockServerClient()
    let file = Self.file(11 * Self.mib)
    let asset = try await start(mock, file, whole: Signing.sha256Hex(Data([1])))
    _ = try await mock.assets.uploadPart(asset.id, content(Data(file[Self.part..<(2 * Self.part)])), partNumber: 2)
    let last = content(Data(file[(2 * Self.part)...]))
    await refused(ErrorCodes.uploadChecksumMismatch) { try await mock.assets.uploadPart(asset.id, last, partNumber: 3) }
    await refused(ErrorCodes.assetNotFound) { try await mock.assets.retrieve(asset.id) }
  }

  private func sign(_ upload: ClientTokenUploadOptions) throws -> String {
    try CalmLensServerClient(apiKey: "clsk_test_key", projectId: "p").clientTokens.sign(upload: upload).token
  }

  @Test func anUploadTokenFixesItsAsset() throws {
    let token = try sign(
      .init(
        uploaderId: "uploader-1", singleUse: false, name: "photo.jpg", visibility: .private, processingOptions: .init(retainContent: .value(true)),
        maxSizeInBytes: 1024, allowedContentTypes: ["image/jpeg", "image/png"], metadata: ["orderId": 7], tags: ["source"], policyId: "pol_1"))
    var body = token.dropFirst(5).split(separator: ".")[0].replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    body += String(repeating: "=", count: (4 - body.count % 4) % 4)
    let json = try #require(Data(base64Encoded: body))
    let claims = try #require(JSONValue.parse(json))
    #expect(
      claims["u"] == [
        "u": "uploader-1", "l": "photo.jpg", "v": "private", "o": ["retainContent": true], "s": 1024, "c": "image/jpeg,image/png",
        "m": ["orderId": 7], "g": ["source"], "y": "pol_1",
      ])
  }

  @Test(arguments: [
    ClientTokenUploadOptions(uploaderId: "u", name: " "), .init(uploaderId: "u", name: String(repeating: "x", count: 1025)),
    .init(uploaderId: "u", visibility: "hidden"), .init(uploaderId: "u", maxSizeInBytes: 0), .init(uploaderId: "u", allowedContentTypes: []),
    .init(uploaderId: "u", allowedContentTypes: ["not a type"]),
    .init(uploaderId: "u", metadata: ["a": .string(String(repeating: "x", count: 8192))]), .init(uploaderId: "u", tags: [""]),
    .init(uploaderId: "u", tags: Array(repeating: "a", count: 101)),
    .init(uploaderId: "u", policyId: " "), .init(uploaderId: "u", policyId: String(repeating: "p", count: 65)),
  ])
  func anUploadTokenTheAPIWouldRefuseIsNotSigned(_ upload: ClientTokenUploadOptions) async {
    await refused(CalmLensError.invalidArgument) { try sign(upload) }
  }

  @Test func theMockModeratesAnUploadWithItsTokensPolicy() async throws {
    let mock = try MockServerClient()
    let policy = try await mock.policies.create(.init(presetId: .childrenPlatform))
    let uploader = try await mock.uploaders.create(.init(key: "photos", name: "Photos", access: .token))
    func upload(_ policyId: String) throws -> Asset {
      let signed = try mock.client.clientTokens.sign(upload: .init(uploaderId: uploader.id, policyId: policyId))
      return try mock.receiveUploaderUpload(uploader.id, text: "hello", name: "note.txt", clientToken: signed.token)
    }
    let asset = try upload(policy.id)
    #expect(asset.policyId == policy.id)
    await refused(ErrorCodes.policyNotFound) { try upload("pol_" + String(repeating: "0", count: 20)) }
  }
}
