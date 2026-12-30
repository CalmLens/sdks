import Crypto
import Foundation

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

/// Signing with the API key: signed asset URLs, transforms and client tokens.
package enum Signing {
  static func hex(_ bytes: some Sequence<UInt8>) -> String { bytes.map { String(format: "%02x", $0) }.joined() }

  static func sha256Hex(_ text: String) -> String { sha256Hex(Data(text.utf8)) }

  package static func sha256Hex(_ data: Data) -> String { hex(SHA256.hash(data: data)) }

  static func hmac(_ key: String, _ message: Data) -> Data {
    Data(HMAC<SHA256>.authenticationCode(for: message, using: SymmetricKey(data: Data(key.utf8))))
  }

  static func base64url(_ data: Data) -> String {
    data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }

  static let keyIdContext = "calmlens-asset-grant-key-id:v1:"
  static let macContext = "calmlens-asset-grant-key:v1"
  static let transformMacContext = "calmlens-transform:v1"
  static let transformGrantContext = "calmlens-asset-grant-transform:v1"
  static let transformGrantHashBytes = 12

  /// Strips top-level `format=` and integer `dpr=1|2|3` entries from a selector.
  package static func signedTransformSelector(_ selector: String) -> String {
    selector.split(separator: ",", omittingEmptySubsequences: false)
      .filter { !$0.hasPrefix("format=") && $0 != "dpr=1" && $0 != "dpr=2" && $0 != "dpr=3" }
      .joined(separator: ",")
  }

  /// 16-character base64url SHA-256 prefix over `(resource, signedTransformSelector(selector))`, for `t:` grants.
  package static func transformGrantHash(resource: String, selector: String) -> String {
    let message = "\(transformGrantContext)\n\(resource)\n\(signedTransformSelector(selector))"
    return base64url(Data(SHA256.hash(data: Data(message.utf8))).prefix(transformGrantHashBytes))
  }

  static func keyId(_ secret: String) -> String {
    base64url(Data(SHA256.hash(data: Data((keyIdContext + secret).utf8))).prefix(9))
  }

  /// The grant token of a signed asset URL: `sig_` and the payload with its MAC.
  static func grant(apiKey: String, projectId: String, assetId: String?, externalId: String?, scope: String, expiresAt: Int64) -> String {
    let secret = sha256Hex(apiKey)
    let reference = assetId ?? "ext:\(externalId ?? "")"
    let payload = ["k1", keyId(secret), String(expiresAt / 1000, radix: 36), scope, reference].joined(separator: ".")
    let mac = hmac(secret, Data("\(macContext)\n\(projectId)\n\(payload)".utf8)).prefix(16)
    return "sig_" + base64url(Data(payload.utf8) + mac)
  }

  static func transformSignature(apiKey: String, projectId: String, assetSegment: String, resource: String, selector: String) -> String {
    let secret = sha256Hex(apiKey)
    let protectedSelector = signedTransformSelector(selector)
    let message = [transformMacContext, projectId, assetSegment, resource, protectedSelector].joined(separator: "\n")
    return keyId(secret) + base64url(hmac(secret, Data(message.utf8)).prefix(12))
  }

  /// Adds the transform signature (`s`) to a URL with a transform selector beneath the project's assets.
  static func signTransformedURL(_ url: String, projectSegment: String, projectId: String, apiKey: String) -> String {
    let split = url.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
    let path = String(split[0])
    let query = split.count > 1 ? String(split[1]) : ""
    let prefix = "/assets/\(projectSegment)/"
    guard let range = path.range(of: prefix) else { return url }
    let parts = path[range.upperBound...].split(separator: "/", omittingEmptySubsequences: false).map(String.init)
    guard parts.count >= 3 else { return url }
    let signature = transformSignature(
      apiKey: apiKey, projectId: projectId, assetSegment: parts[0], resource: parts[1], selector: parts[2...].joined(separator: "/"))
    let param = "s=\(signature)"
    return path + "?" + (query.isEmpty ? param : "\(query)&\(param)")
  }

  /// Ordered JSON field, preserving exact key order even in nested objects.
  enum OrderedField {
    case value(JSONValue)
    case object([(String, OrderedField)])

    var jsonText: String {
      switch self {
      case .value(let json): json.jsonText
      case .object(let pairs):
        "{" + pairs.map { "\(JSONValue.quoted($0.0)):\($0.1.jsonText)" }.joined(separator: ",") + "}"
      }
    }
  }

  /// Claims as compact JSON in the given key order, as JavaScript's `JSON.stringify` writes them.
  static func orderedJSON(_ pairs: [(String, JSONValue)]) -> String {
    "{" + pairs.map { "\(JSONValue.quoted($0.0)):\($0.1.jsonText)" }.joined(separator: ",") + "}"
  }

  static func orderedJSON(_ pairs: [(String, OrderedField)]) -> String {
    OrderedField.object(pairs).jsonText
  }

  static func seal(apiKey: String, prefix: String, context: String, claims: [(String, OrderedField)]) -> String {
    let body = base64url(Data(orderedJSON(claims).utf8))
    return prefix + body + "." + hex(hmac(sha256Hex(apiKey), Data((context + body).utf8)))
  }

  static func keyPrefix(_ apiKey: String) -> String { String(apiKey.prefix(apiKey.hasPrefix("clsk_") ? 13 : 8)) }
}

// MARK: CDN

/// Where on the CDN an asset's content is: the asset (by ID or external ID), the resource, a lens
/// or transform, and the viewer's claims.
public struct CdnAssetLocation: Sendable {
  public var assetId: String?
  public var externalId: String?
  /// Another project's asset; the client's project by default.
  public var projectId: String?
  /// `original`, `rendered` (the default), `preview`, `hls`, `dash`, `captions`, `embed`, `placeholder` or `info`.
  public var resource: String
  /// A lens's identifier, applied before the transform.
  public var lens: String?
  public var transform: CdnTransform?
  /// The viewer's region and age confirmation, added unsigned; the defaults are left out.
  public var viewerClaims: ViewerClaims?

  public init(assetId: String? = nil, externalId: String? = nil, projectId: String? = nil, resource: String = "rendered", lens: String? = nil,
    transform: CdnTransform? = nil, viewerClaims: ViewerClaims? = nil)
  {
    self.assetId = assetId
    self.externalId = externalId
    self.projectId = projectId
    self.resource = resource
    self.lens = lens
    self.transform = transform
    self.viewerClaims = viewerClaims
  }
}

/// An asset URL's display info, from its `/info` resource.
public struct AssetInfo: Sendable, Hashable, Codable {
  public var id: String
  public var projectId: String
  public var type: String
  public var externalUrl: String?
  /// The format, size and renditions of the content.
  public var content: JSONValue
  /// `available`, `age-restricted` or `unavailable` for this viewer.
  public var availability: String
  /// Whether the content is unavailable only until its moderation finishes. Its blurred placeholder
  /// is served meanwhile.
  public var moderationPending: Bool
}

extension AssetInfo {
  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    id = try container.decode(String.self, forKey: .id)
    projectId = try container.decode(String.self, forKey: .projectId)
    type = try container.decode(String.self, forKey: .type)
    externalUrl = try container.decodeIfPresent(String.self, forKey: .externalUrl)
    content = try container.decode(JSONValue.self, forKey: .content)
    availability = try container.decode(String.self, forKey: .availability)
    // An older response leaves it out.
    moderationPending = try container.decodeIfPresent(Bool.self, forKey: .moderationPending) ?? false
  }
}

/// A CDN response, whatever its status.
public struct CdnResponse: Sendable {
  public let status: Int
  /// The response's headers, lower-cased.
  public let headers: [String: String]
  public let body: Data
}

extension CalmLensServerClient {
  /// Asset URLs on the CDN, signed with the API key without a request.
  public struct Cdn: Sendable {
    let client: ClientCore
    /// Seconds a signed URL lasts by default (15 minutes).
    public static let defaultSignedUrlExpiresIn = 15 * 60
    static let resources = ["original", "rendered", "preview", "hls", "dash", "captions", "embed", "placeholder", "info"]
  }
}

extension CalmLensServerClient.Cdn {
  /// An asset's public CDN URL, or a resource URL beneath it, without a request.
  public func getAssetUrl(_ location: CdnAssetLocation) throws -> String {
    try ClientCore.$operation.withValue("cdn.getAssetUrl") { try assetURL(location) }
  }

  /// Signs a transform locally with your API key. You can change format and dpr (1, 2 or 3)
  /// without signing again. The signature works while the key is active.
  public func signTransformUrl(_ location: CdnAssetLocation) throws -> String {
    let projectId = location.projectId ?? client.projectId
    return Signing.signTransformedURL(
      try assetURL(location), projectSegment: try PathSegment.encode(projectId), projectId: projectId, apiKey: client.signingKey)
  }

  /// Signs a URL for one asset until it expires, locally with the API key: it serves the asset
  /// whatever its decision, so use it for age-restricted assets behind your own age check.
  /// - Parameter expiresIn: whole seconds, 15 minutes by default; the expiry is rounded up to a second.
  public func signAssetUrl(_ location: CdnAssetLocation, expiresIn: Int = defaultSignedUrlExpiresIn) throws -> SignedAssetUrl {
    try sign(location, expiresIn: expiresIn, now: client.clock.epochMilliseconds())
  }

  package func sign(_ location: CdnAssetLocation, expiresIn: Int, now: Int64) throws -> SignedAssetUrl {
    guard expiresIn >= 1 else { throw CalmLensError.argument("expiresIn must be a whole number of seconds, 1 or more") }
    _ = try CdnUrls.assetSegment(assetId: location.assetId, externalId: location.externalId)
    let normalizedLens = try location.lens.map { try CdnUrls.normalizeLens($0) }
    if normalizedLens != nil && !["rendered", "preview", "hls", "dash"].contains(location.resource) {
      throw CalmLensError.argument("A URL signed for a lens serves only its rendered or preview file, or its stream")
    }
    let resourcePath = try CdnUrls.appendAssetLocation("", resource: location.resource, lens: normalizedLens, transform: location.transform)
    let pathWithoutQuery = String(resourcePath.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)[0])
    let resourceSegment = try CdnUrls.resourcePaths[location.resource] ?? CdnUrls.id(location.resource)
    let resourcePrefix = "/\(resourceSegment)/"
    let selector = pathWithoutQuery.hasPrefix(resourcePrefix)
      ? String(pathWithoutQuery.dropFirst(resourcePrefix.count))
      : ""
    let hasTransform = location.transform != nil && location.transform != .selector("")
    let projectId = location.projectId ?? client.projectId
    let projectSegment = try PathSegment.encode(projectId)
    let expiresAt = (now + Int64(expiresIn) * 1000 + 999) / 1000 * 1000
    let scope: String
    if let lens = normalizedLens {
      scope = "@\(lens)"
    } else if location.resource == "original" {
      scope = "o"
    } else if hasTransform && !selector.isEmpty && !Signing.signedTransformSelector(selector).isEmpty {
      scope = "t:\(Signing.transformGrantHash(resource: location.resource, selector: selector))"
    } else {
      scope = ""
    }
    let token = Signing.grant(
      apiKey: client.signingKey, projectId: projectId, assetId: location.assetId, externalId: location.externalId, scope: scope, expiresAt: expiresAt)
    var url = try CdnUrls.appendAssetLocation(
      "\(client.cdnBaseURL)/assets/\(projectSegment)/\(token)", resource: location.resource, lens: normalizedLens, transform: location.transform,
      viewerClaims: location.viewerClaims)
    if let transform = location.transform, transform != .selector("") {
      url = Signing.signTransformedURL(url, projectSegment: projectSegment, projectId: projectId, apiKey: client.signingKey)
    }
    return SignedAssetUrl(url: url, expiresAt: Int(expiresAt))
  }

  /// Fetches an asset URL's display info (`/info`) and its availability for the viewer, without the API key.
  /// - Parameters:
  ///   - url: an asset URL, public or signed, or a resource URL beneath one.
  ///   - viewerClaims: the viewer's claims, in place of those the URL carries.
  public func getAssetInfo(_ url: String, viewerClaims: ViewerClaims? = nil) async throws -> AssetInfo {
    try await client.call("cdn.getAssetInfo", .init()) { _ in
      guard url.range(of: "^https?://[^/?#]+/", options: [.regularExpression, .caseInsensitive]) != nil else {
        throw CalmLensError.argument("url must be an absolute asset URL")
      }
      let withoutFragment = url.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)[0]
      let split = withoutFragment.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
      var claims = viewerClaims
      if claims == nil, split.count > 1, let raw = URLComponents(string: "?" + split[1])?.queryItems?.first(where: { $0.name == "viewerClaims" })?.value {
        guard let json = JSONValue.parse(raw) else { throw CalmLensError.argument("The asset URL's viewerClaims are not JSON") }
        claims = ViewerClaims(region: json["region"]?.string, ageConfirmed: json["ageConfirmed"]?.bool ?? false)
      }
      let base = Self.assetURL(of: String(split[0]))
      let info = try await client.cdnJSON("\(base)/info\(CdnUrls.viewerClaimsQuery(claims))")
      guard info["id"]?.string != nil, info["projectId"]?.string != nil, info["type"]?.string != nil, info["content"]?.object != nil,
        ["available", "age-restricted", "unavailable"].contains(info["availability"]?.string ?? "")
      else { throw CalmLensError(code: CalmLensError.invalidResponse, message: "The CDN returned no asset info") }
      return try JSONCoding.decode(AssetInfo.self, from: info)
    }
  }

  /// Downloads to a new local file on success. The default transport writes to disk.
  /// Check the status before opening the file. The response body is empty.
  public func download(_ location: CdnAssetLocation, to destination: URL, headers: [String: String] = [:],
    requestOptions: RequestOptions = .init()) async throws -> CdnResponse
  {
    guard destination.isFileURL else { throw CalmLensError.argument("Expected a file URL") }
    return try await client.call("cdn.serve", requestOptions) { requestOptions in
      let response = try await client.execute("GET", try assetURL(location), headers: try ClientCore.checkHeaders(headers),
        body: .download(destination), requestOptions: requestOptions, allowHTTPErrors: true)
      return CdnResponse(status: response.status, headers: response.headers, body: Data())
    }
  }

  /// Fetches CDN content with the API key, so it serves any asset of the project whatever its
  /// decision. Returns the last response whatever its status; 429 and 5xx are retried first.
  /// - Parameters:
  ///   - method: `GET` or `HEAD`.
  ///   - headers: such as `Range`.
  public func serve(_ location: CdnAssetLocation, method: String = "GET", headers: [String: String] = [:], requestOptions: RequestOptions = .init())
    async throws -> CdnResponse
  {
    try await client.call("cdn.serve", requestOptions) { requestOptions in
      let verb = method.uppercased()
      guard verb == "GET" || verb == "HEAD" else { throw CalmLensError.argument("method must be GET or HEAD") }
      let url = try assetURL(location)
      let response = try await client.cdn(verb, url, headers: try ClientCore.checkHeaders(headers), requestOptions: requestOptions)
      return CdnResponse(status: response.status, headers: response.headers, body: try client.read(response))
    }
  }

  private func assetURL(_ location: CdnAssetLocation) throws -> String {
    let project = try PathSegment.encode(location.projectId ?? client.projectId)
    let segment = try CdnUrls.assetSegment(assetId: location.assetId, externalId: location.externalId)
    return try CdnUrls.appendAssetLocation(
      "\(client.cdnBaseURL)/assets/\(project)/\(segment)", resource: location.resource, lens: location.lens, transform: location.transform,
      viewerClaims: location.viewerClaims)
  }

  /// The asset URL a resource URL is beneath: up to the segment after `/assets/<project>/`.
  static func assetURL(of path: String) -> String {
    var path = path
    while path.hasSuffix("/") { path.removeLast() }
    let parts = path.split(separator: "/", omittingEmptySubsequences: false)
    guard let assets = parts.lastIndex(of: "assets"), assets >= 3, parts.count > assets + 3 else { return path }
    return parts[0..<(assets + 3)].joined(separator: "/")
  }
}

// MARK: Tokens

/// A signed token and when it expires, in milliseconds since the Unix epoch.
public struct SignedToken: Sendable, Hashable {
  public let token: String
  public let expiresAt: Int64
}

extension CalmLensServerClient {
  /// Client tokens (`clct_…`), short-lived capability tokens your server signs locally for
  /// browsers and apps.
  public struct ClientTokens: Sendable {
    let client: ClientCore
    public static let defaultTtlSeconds = 600
    public static let maxTtlSeconds = 3600
  }
}

/// Read capability options for ``CalmLensServerClient/ClientTokens/sign(read:upload:author:expiresIn:skipHumanCheck:update:delete:)``.
/// Pass `true` (or `.all`) to allow reading across the project, or pass a folder ID and/or accept filter.
public struct ClientTokenReadOptions: Sendable, Hashable, ExpressibleByBooleanLiteral {
  public var folderId: String?
  /// Comma-separated file types to limit reading to: asset types, MIME types or extensions, such as
  /// `image,video/mp4,.pdf`, at most 20 in 500 characters.
  public var accept: String?
  /// Also lists files that are still being checked or unavailable, with their status but without a
  /// preview, for someone who manages the files.
  public var includeUnavailable: Bool
  var enabled: Bool

  public init(booleanLiteral value: Bool) {
    self.enabled = value
    self.folderId = nil
    self.accept = nil
    self.includeUnavailable = false
  }

  public init(folderId: String? = nil, accept: String? = nil, includeUnavailable: Bool = false) {
    self.enabled = true
    self.folderId = folderId
    self.accept = accept
    self.includeUnavailable = includeUnavailable
  }

  public static let all = ClientTokenReadOptions()
}

/// Upload capability options for ``CalmLensServerClient/ClientTokens/sign(read:upload:author:expiresIn:skipHumanCheck:update:delete:)``.
public struct ClientTokenUploadOptions: Sendable, Hashable {
  public var uploaderId: String
  public var singleUse: Bool?
  public var externalId: String?
  public var parentId: String?
  /// The asset's name, whatever the app sends: 1 to 1,024 characters.
  public var name: String?
  /// The asset's visibility, instead of the uploader's.
  public var visibility: Asset.Visibility?
  /// Processing options that override the uploader's.
  public var processingOptions: AssetsCreateOptions.ProcessingOptions?
  /// The largest file the token uploads, in bytes, within the uploader's own limit.
  public var maxSizeInBytes: Int?
  /// The file types the token uploads, within the uploader's own: 1 to 20 asset types, MIME types or
  /// extensions, such as `image` or `image/jpeg`.
  public var allowedContentTypes: [String]?
  /// The asset's metadata by field ID, whatever the app sends: at most 100 fields and 8,192 bytes as
  /// JSON. Whoever holds the token can read it.
  public var metadata: [String: JSONValue]?
  /// The asset's tags, whatever the app sends: at most 100, of 1 to 256 characters.
  public var tags: [String]?
  /// The moderation policy for the upload, instead of the uploader's and the project's.
  public var policyId: String?

  public init(
    uploaderId: String, singleUse: Bool? = nil, externalId: String? = nil, parentId: String? = nil, name: String? = nil,
    visibility: Asset.Visibility? = nil, processingOptions: AssetsCreateOptions.ProcessingOptions? = nil, maxSizeInBytes: Int? = nil,
    allowedContentTypes: [String]? = nil, metadata: [String: JSONValue]? = nil, tags: [String]? = nil, policyId: String? = nil
  ) {
    self.uploaderId = uploaderId
    self.singleUse = singleUse
    self.externalId = externalId
    self.parentId = parentId
    self.name = name
    self.visibility = visibility
    self.processingOptions = processingOptions
    self.maxSizeInBytes = maxSizeInBytes
    self.allowedContentTypes = allowedContentTypes
    self.metadata = metadata
    self.tags = tags
    self.policyId = policyId
  }

  /// The claims for what the token fixes for its asset and allows within the uploader's limits.
  func assetClaims() throws -> [(String, Signing.OrderedField)] {
    func isText(_ text: String, _ longest: Int) -> Bool {
      text.contains { !$0.isWhitespace } && text.utf16.count <= longest
    }
    var pairs: [(String, Signing.OrderedField)] = []
    if let name {
      guard isText(name, 1024) else { throw CalmLensError.argument("upload.name must be a string of 1 to 1024 characters") }
      pairs.append(("l", .value(.string(name))))
    }
    if let visibility {
      guard ["public", "private"].contains(visibility.rawValue) else { throw CalmLensError.argument("upload.visibility must be public or private") }
      pairs.append(("v", .value(.string(visibility.rawValue))))
    }
    if let processingOptions { pairs.append(("o", .value(try JSONCoding.value(of: processingOptions)))) }
    if let maxSizeInBytes {
      guard maxSizeInBytes > 0 else { throw CalmLensError.argument("upload.maxSizeInBytes must be at least 1") }
      pairs.append(("s", .value(.number(Double(maxSizeInBytes)))))
    }
    if let allowedContentTypes {
      let accept = allowedContentTypes.joined(separator: ",")
      guard FileTypes.parseAccept(accept) != nil else {
        throw CalmLensError.argument("upload.allowedContentTypes must be 1 to 20 file types such as image, video/mp4 or .pdf")
      }
      pairs.append(("c", .value(.string(accept))))
    }
    if let metadata {
      let json = JSONValue.object(metadata)
      guard metadata.count <= 100, metadata.keys.allSatisfy({ isText($0, .max) }), json.jsonData.count <= 8192 else {
        throw CalmLensError.argument("upload.metadata must have at most 100 named fields and 8192 bytes as JSON")
      }
      pairs.append(("m", .value(json)))
    }
    if let tags {
      guard tags.count <= 100, tags.allSatisfy({ isText($0, 256) }) else {
        throw CalmLensError.argument("upload.tags must be at most 100 tags of 1 to 256 characters")
      }
      pairs.append(("g", .value(.array(tags.map(JSONValue.string)))))
    }
    if let policyId {
      guard isText(policyId, 64) else { throw CalmLensError.argument("upload.policyId must be a string of 1 to 64 characters") }
      pairs.append(("y", .value(.string(policyId))))
    }
    return pairs
  }
}

/// Whether a signed-in author is verified across all threads or specific thread keys.
public enum ClientTokenAuthorVerified: Sendable, Hashable {
  case all(Bool)
  case threads([String])
}

/// Author identity options for ``CalmLensServerClient/ClientTokens/sign(read:upload:author:expiresIn:skipHumanCheck:update:delete:)``.
public struct ClientTokenAuthorOptions: Sendable, Hashable {
  /// Your ID for the user, 1 to 256 characters.
  public var id: String
  public var name: String?
  public var avatarUrl: String?
  public var email: String?
  public var verified: ClientTokenAuthorVerified?
  /// Whether your server has confirmed that this person is an adult. In a private thread, an adult's
  /// age-restricted message reaches the other members covered instead of being removed, and only
  /// members who are confirmed adults can open it.
  public var ageConfirmed: Bool?

  public init(
    id: String, name: String? = nil, avatarUrl: String? = nil, email: String? = nil,
    verified: ClientTokenAuthorVerified? = nil, ageConfirmed: Bool? = nil
  ) {
    self.id = id
    self.name = name
    self.avatarUrl = avatarUrl
    self.email = email
    self.verified = verified
    self.ageConfirmed = ageConfirmed
  }
}

extension CalmLensServerClient.ClientTokens {
  /// Signs a client token (`clct_…`) locally for browsers and apps.
  /// - Parameters:
  ///   - read: allow reading project assets/folders (`true`, or scoped with ``ClientTokenReadOptions``).
  ///   - upload: allow uploading through an uploader (``ClientTokenUploadOptions``).
  ///   - author: sign the user in as a discussion author (``ClientTokenAuthorOptions``).
  ///   - expiresIn: whole seconds, 1 to 3600 (600 by default).
  ///   - skipHumanCheck: let uploads with the token, and posts by the author it signs in, skip the project's human
  ///     check. For automated tests only: never set it on tokens for real visitors.
  ///   - update: allow renaming the files `read` lists and changing their alt text. The API key needs `assets:update`.
  ///   - delete: allow deleting the files `read` lists. The API key needs `assets:delete`.
  public func sign(
    read: ClientTokenReadOptions? = nil, upload: ClientTokenUploadOptions? = nil, author: ClientTokenAuthorOptions? = nil,
    expiresIn: Int = defaultTtlSeconds, skipHumanCheck: Bool = false, update: Bool = false, delete: Bool = false
  ) throws -> SignedToken {
    try Self.sign(
      apiKey: client.signingKey, projectId: client.projectId, read: read, upload: upload, author: author, expiresIn: expiresIn,
      skipHumanCheck: skipHumanCheck, update: update, delete: delete, now: client.clock.epochMilliseconds(), nonce: UUID().uuidString.lowercased())
  }

  package static func sign(
    apiKey: String, projectId: String, read: ClientTokenReadOptions? = nil, upload: ClientTokenUploadOptions? = nil,
    author: ClientTokenAuthorOptions? = nil, expiresIn: Int = defaultTtlSeconds, skipHumanCheck: Bool = false,
    update: Bool = false, delete: Bool = false, now: Int64, nonce: String
  ) throws -> SignedToken {
    guard !projectId.isEmpty else { throw CalmLensError.argument("projectId is required") }
    guard (1...maxTtlSeconds).contains(expiresIn) else {
      throw CalmLensError.argument("expiresIn must be a whole number of seconds, 1 to \(maxTtlSeconds)")
    }

    var readClaims: [(String, Signing.OrderedField)]?
    if let read, read.enabled {
      var pairs: [(String, Signing.OrderedField)] = []
      if let folderId = read.folderId {
        _ = try PathSegment.encode(folderId)
        pairs.append(("f", .value(.string(folderId))))
      }
      if let accept = read.accept {
        guard FileTypes.parseAccept(accept) != nil else {
          throw CalmLensError.argument("read.accept must be comma-separated file types such as image, video/mp4 or .pdf")
        }
        pairs.append(("t", .value(.string(accept))))
      }
      if read.includeUnavailable { pairs.append(("s", .value(.bool(true)))) }
      readClaims = pairs
    }
    if readClaims == nil, update || delete {
      throw CalmLensError.argument("update and delete need read, which sets the files they reach")
    }

    var uploadClaims: [(String, Signing.OrderedField)]?
    if let upload {
      _ = try PathSegment.encode(upload.uploaderId)
      if let externalId = upload.externalId, externalId.isEmpty {
        throw CalmLensError.argument("upload.externalId must be a non-empty string")
      }
      if let parentId = upload.parentId, parentId.isEmpty {
        throw CalmLensError.argument("upload.parentId must be a non-empty string")
      }
      var pairs: [(String, Signing.OrderedField)] = [("u", .value(.string(upload.uploaderId)))]
      if upload.singleUse != false { pairs.append(("n", .value(.string(nonce)))) }
      if let externalId = upload.externalId { pairs.append(("x", .value(.string(externalId)))) }
      if let parentId = upload.parentId { pairs.append(("p", .value(.string(parentId)))) }
      uploadClaims = pairs + (try upload.assetClaims())
    }

    var authorClaims: [(String, Signing.OrderedField)]?
    if let author {
      guard !author.id.isEmpty, author.id.utf16.count <= 256 else {
        throw CalmLensError.argument("author.id must be a string of 1 to 256 characters")
      }
      let avatar = author.avatarUrl.flatMap { $0.isEmpty ? nil : $0 }
      let email = author.email.flatMap { $0.isEmpty ? nil : $0 }
      if let email, email.count > 320 || email.range(of: "^[^\\s@]+@[^\\s@]+$", options: .regularExpression) == nil {
        throw CalmLensError.argument("author.email must be an email address")
      }
      var pairs: [(String, Signing.OrderedField)] = [("u", .value(.string(author.id)))]
      if let name = author.name { pairs.append(("n", .value(.string(name)))) }
      if let avatar { pairs.append(("a", .value(.string(avatar)))) }
      if let email { pairs.append(("m", .value(.string(email)))) }
      if author.ageConfirmed == true { pairs.append(("g", .value(.bool(true)))) }
      if let verified = author.verified {
        switch verified {
        case .all(let flag):
          pairs.append(("v", .value(.bool(flag))))
        case .threads(let keys):
          guard (1...50).contains(keys.count), keys.allSatisfy({ !$0.isEmpty }) else {
            throw CalmLensError.argument("author.verified must be a boolean or an array of 1 to 50 non-empty thread keys")
          }
          pairs.append(("v", .value(.array(keys.map(JSONValue.string)))))
        }
      }
      authorClaims = pairs
    }

    if readClaims == nil && uploadClaims == nil && authorClaims == nil {
      throw CalmLensError.argument("Pass at least one capability: read, upload, or author")
    }

    let expiresAt = now + Int64(expiresIn) * 1000
    var claims: [(String, Signing.OrderedField)] = [
      ("v", .value(1)), ("p", .value(.string(projectId))), ("k", .value(.string(Signing.keyPrefix(apiKey)))),
      ("e", .value(.number(Double(expiresAt)))),
    ]
    if let readClaims { claims.append(("r", .object(readClaims))) }
    if let uploadClaims { claims.append(("u", .object(uploadClaims))) }
    if let authorClaims { claims.append(("a", .object(authorClaims))) }
    if skipHumanCheck { claims.append(("h", .value(.bool(true)))) }
    if update { claims.append(("w", .value(.bool(true)))) }
    if delete { claims.append(("d", .value(.bool(true)))) }
    return SignedToken(
      token: Signing.seal(apiKey: apiKey, prefix: "clct_", context: "calmlens-client-token:v1:", claims: claims), expiresAt: expiresAt)
  }
}

// MARK: Webhooks

/// Verifies and reads CalmLens webhook deliveries, and builds them for tests.
public enum Webhooks {
  public static let deliveryHeader = "x-calmlens-delivery"
  public static let timestampHeader = "x-calmlens-timestamp"
  public static let signatureHeaderName = "x-calmlens-signature"
  /// How far a delivery's timestamp may be from now, in seconds.
  public static let defaultToleranceSeconds = 300

  /// Whether a delivery's signature matches its raw body and its timestamp is recent.
  /// - Parameters:
  ///   - payload: the raw request body, before any JSON parsing.
  ///   - signature: the `X-CalmLens-Signature` header.
  ///   - timestamp: the `X-CalmLens-Timestamp` header.
  ///   - secret: the webhook's signing secret.
  public static func verify(payload: Data, signature: String?, timestamp: String?, secret: String, toleranceSeconds: Int = defaultToleranceSeconds,
    now: Int64? = nil) -> Bool
  {
    let stamp = (timestamp ?? "").trimmingCharacters(in: .whitespaces)
    guard !secret.isEmpty, let signature, !signature.isEmpty, !stamp.isEmpty, stamp.allSatisfy({ $0.isASCII && $0.isNumber }),
      let sent = Int64(stamp)
    else { return false }
    let current = now ?? Int64(Date().timeIntervalSince1970.rounded(.down))
    guard abs(current - sent) <= toleranceSeconds else { return false }
    let candidates = signature.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { $0.hasPrefix("v1=") }
    guard !candidates.isEmpty else { return false }
    let expected = Array(Signing.hex(Signing.hmac(secret, Data("\(stamp).".utf8) + payload)).utf8)
    var matched = false
    for candidate in candidates {
      let bytes = Array(candidate.dropFirst(3).lowercased().utf8)
      var difference: UInt8 = bytes.count == expected.count ? 0 : 1
      for (a, b) in zip(bytes, expected) { difference |= a ^ b }
      if difference == 0 { matched = true }
    }
    return matched
  }

  /// Verifies a delivery from its request headers: names in any case, repeated values joined with commas.
  public static func verifyRequest(payload: Data, headers: [String: [String]], secret: String, toleranceSeconds: Int = defaultToleranceSeconds,
    now: Int64? = nil) -> Bool
  {
    verify(
      payload: payload, signature: header(headers, signatureHeaderName), timestamp: header(headers, timestampHeader), secret: secret,
      toleranceSeconds: toleranceSeconds, now: now)
  }

  /// Verifies a delivery and returns its event.
  /// - Throws: `sdk/invalid-webhook-signature` when the signature or timestamp doesn't verify,
  ///   `sdk/invalid-webhook-payload` when the body isn't a CalmLens event.
  public static func parseEvent(payload: Data, headers: [String: [String]], secret: String, toleranceSeconds: Int = defaultToleranceSeconds,
    now: Int64? = nil) throws -> Event
  {
    try parseEvent(
      payload: payload, signature: header(headers, signatureHeaderName), timestamp: header(headers, timestampHeader), secret: secret,
      toleranceSeconds: toleranceSeconds, now: now)
  }

  /// Verifies a delivery from its signature and timestamp headers and returns its event.
  public static func parseEvent(payload: Data, signature: String?, timestamp: String?, secret: String,
    toleranceSeconds: Int = defaultToleranceSeconds, now: Int64? = nil) throws -> Event
  {
    guard verify(payload: payload, signature: signature, timestamp: timestamp, secret: secret, toleranceSeconds: toleranceSeconds, now: now)
    else { throw CalmLensError(code: CalmLensError.invalidWebhookSignature, message: "Webhook signature or timestamp did not verify") }
    guard let body = JSONValue.parse(payload) else {
      throw CalmLensError(code: CalmLensError.invalidWebhookPayload, message: "Webhook body is not JSON")
    }
    guard isEvent(body), let event = try? JSONCoding.decode(Event.self, from: body) else {
      throw CalmLensError(code: CalmLensError.invalidWebhookPayload, message: "Webhook body is not a CalmLens event")
    }
    return event
  }

  /// The `X-CalmLens-Signature` value for a body, for tests.
  public static func signatureHeader(payload: Data, timestamp: Int64, secret: String) throws -> String {
    guard !secret.isEmpty else { throw CalmLensError.argument("secret must be a non-empty string") }
    return "v1=" + Signing.hex(Signing.hmac(secret, Data("\(timestamp).".utf8) + payload))
  }

  /// The headers CalmLens sends with a delivery, for tests.
  public static func createHeaders(payload: Data, deliveryId: String, secret: String, timestamp: Int64? = nil) throws -> [String: String] {
    let timestamp = timestamp ?? Int64(Date().timeIntervalSince1970.rounded(.down))
    return [
      "content-type": "application/json", deliveryHeader: deliveryId, timestampHeader: String(timestamp),
      signatureHeaderName: try signatureHeader(payload: payload, timestamp: timestamp, secret: secret),
    ]
  }

  /// The body CalmLens delivers for an event, for tests: the event's delivered fields, in order.
  public static func toPayload(_ event: Event) -> Data {
    let json = event.json
    /// An object's fields in the order CalmLens writes them, then any others.
    func ordered(_ value: JSONValue?, _ keys: [String]) -> String {
      guard let object = value?.object else { return (value ?? .null).jsonText }
      let known = keys.compactMap { key in object[key].map { (key, $0) } }
      let others = object.keys.filter { !keys.contains($0) }.sorted().map { ($0, object[$0]!) }
      return Signing.orderedJSON(known + others)
    }
    var fields: [(String, String)] = [("id", (json["id"] ?? .null).jsonText), ("projectId", (json["projectId"] ?? .null).jsonText)]
    if json.object?["actor"] != nil { fields.append(("actor", ordered(json["actor"], ["type", "id"]))) }
    for key in ["type", "severity", "title", "description"] { fields.append((key, (json[key] ?? .null).jsonText)) }
    fields.append(("resource", ordered(json["resource"], ["kind", "id", "externalId", "sequence"])))
    fields.append(("facts", "[" + (json["facts"]?.array ?? []).map { ordered($0, ["key", "value", "url"]) }.joined(separator: ",") + "]"))
    fields.append(("createdAt", (json["createdAt"] ?? .null).jsonText))
    return Data(("{" + fields.map { "\(JSONValue.quoted($0.0)):\($0.1)" }.joined(separator: ",") + "}").utf8)
  }

  /// Whether CalmLens sent the event as a test delivery (its `test` fact is true).
  public static func isTest(_ event: Event) -> Bool { event.facts.contains { $0.key.rawValue == "test" && $0.value == .bool(true) } }

  /// Whether to apply an event after the highest resource sequence already applied for its resource:
  /// true for a higher sequence, an event about no resource, or nothing applied yet.
  public static func isNewerEvent(_ event: Event, after lastSequence: Int?) -> Bool {
    guard let resource = event.resource, let lastSequence else { return true }
    return resource.sequence > lastSequence
  }

  /// One of an event's facts by key: its value, or nil when the event lacks it.
  public static func eventFact(_ event: Event, _ key: EventFactKey) -> JSONValue? { event.facts.first { $0.key == key }?.value }

  /// An event's facts by key; the first of a repeated key wins.
  public static func eventFacts(_ event: Event) -> [String: JSONValue] {
    var found: [String: JSONValue] = [:]
    for fact in event.facts where !found.keys.contains(fact.key.rawValue) { found[fact.key.rawValue] = fact.value }
    return found
  }

  static func header(_ headers: [String: [String]], _ name: String) -> String? {
    let rack = "HTTP_" + name.uppercased().replacingOccurrences(of: "-", with: "_")
    let found = headers.filter { $0.key.caseInsensitiveCompare(name) == .orderedSame || $0.key == rack }.sorted { $0.key < $1.key }
      .flatMap(\.value)
    return found.isEmpty ? nil : found.joined(separator: ",")
  }

  static func isEvent(_ body: JSONValue) -> Bool {
    guard body["id"]?.string != nil, body["type"]?.string != nil, body["projectId"]?.string != nil, body["createdAt"]?.double != nil,
      let object = body.object
    else { return false }
    func optional(_ key: String, nullable: Bool = false) -> Bool {
      guard let value = object[key] else { return true }
      return value.string != nil || (nullable && value == .null)
    }
    guard optional("severity"), optional("title"), optional("description", nullable: true) else { return false }
    let actor = object["actor"] ?? .object(["type": ""])
    guard actor["type"]?.string != nil, actor["id"] == nil || actor["id"] == .null || actor["id"]?.string != nil else { return false }
    if let resource = object["resource"], resource != .null {
      guard resource["kind"]?.string != nil, resource["id"]?.string != nil, resource["sequence"]?.double != nil else { return false }
    }
    if let facts = object["facts"] {
      guard let list = facts.array,
        list.allSatisfy({ $0["key"]?.string != nil && $0.object?["value"] != nil && ($0["url"] == nil || $0["url"]?.string != nil) })
      else { return false }
    }
    return true
  }
}
