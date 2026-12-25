import Foundation

/// One of a project's assets, as the media picker lists it and returns it once chosen.
public struct PickedAsset: Sendable, Equatable, Identifiable {
  public let id: String
  public let name: String
  public let mimeType: String
  /// `image`, `video`, `audio`, `document` or `file`.
  public let kind: String
  /// Its size in bytes.
  public let size: Int
  public let width: Int?
  public let height: Int?
  /// The folder ID it is in, nil for the project root.
  public let folderId: String?
  /// When it was uploaded, in milliseconds since the Unix epoch.
  public let createdAt: Double
  /// Its CDN URL, to show it with ``CalmLensAsset`` or store it.
  public let url: String
  /// A small preview image's URL, when it has one.
  public let previewURL: String?
  public let altText: String?

  public init(id: String, name: String, mimeType: String, kind: String, size: Int, width: Int?, height: Int?, folderId: String?,
    createdAt: Double, url: String, previewURL: String?, altText: String?)
  {
    self.id = id
    self.name = name
    self.mimeType = mimeType
    self.kind = kind
    self.size = size
    self.width = width
    self.height = height
    self.folderId = folderId
    self.createdAt = createdAt
    self.url = url
    self.previewURL = previewURL
    self.altText = altText
  }

  init(_ o: [String: JSONValue]) throws {
    id = try o.requiredString("id")
    name = o.string("name") ?? ""
    mimeType = o.string("mimeType") ?? ""
    kind = o.string("kind") ?? "file"
    size = Int(o.number("size") ?? 0)
    width = o.number("width").map { Int($0) }
    height = o.number("height").map { Int($0) }
    folderId = o.string("folderId")
    createdAt = o.number("createdAt") ?? 0
    url = try o.requiredString("url")
    previewURL = o.string("previewUrl")
    altText = o.string("altText")
  }
}

/// A folder the media picker can open.
public struct PickerFolder: Sendable, Equatable, Hashable, Identifiable {
  public let id: String
  public let name: String

  public init(id: String, name: String) {
    self.id = id
    self.name = name
  }
}

/// One page of a folder's assets, with its subfolders, or of a search's.
public struct PickerPage: Sendable, Equatable {
  public let items: [PickedAsset]
  public let folders: [PickerFolder]
  /// Pass it as the next query's `cursor` for the following page; nil on the last.
  public let nextCursor: String?
}

/// What to list: a folder, or a search across every folder.
public struct PickerQuery: Sendable, Equatable {
  /// The folder ID to list, nil for the token's root folder or the project root. Ignored while searching.
  public var folderId: String?
  public var search: String?
  /// Assets to look up, such as files the picker just uploaded: the page holds those of them it
  /// lists, from every folder, in place of a folder or a search.
  public var ids: [String]?
  /// File types to list, comma-separated: asset types, MIME types or extensions, such as `image,video/mp4,.pdf`.
  public var accept: String?
  public var cursor: String?
  public var limit: Int

  public init(folderId: String? = nil, search: String? = nil, ids: [String]? = nil, accept: String? = nil, cursor: String? = nil,
    limit: Int = CalmLensPickerClient.pageSize)
  {
    self.folderId = folderId
    self.search = search
    self.ids = ids
    self.accept = accept
    self.cursor = cursor
    self.limit = limit
  }
}

/// Lists a project's assets and folders for the media picker with a client token (`clct_…`): a
/// short-lived grant with `read` capability your server signs (`clientTokens.sign`). The app never
/// holds an API key. When the token expires, the picker asks `getToken` or `tokenURL` for a new one
/// and lists again.
public actor CalmLensPickerClient {
  /// The most assets asked for in one page.
  public static let pageSize = 40

  public nonisolated let projectId: String
  private let connection: Connection
  private let getToken: (@Sendable () async throws -> String)?
  private let tokenURL: String?
  private var token: String?

  /// - Parameters:
  ///   - token: a client token from your server. Pass `getToken` or `tokenURL` too, to renew it.
  ///   - getToken: returns a fresh client token from your server, called first when there is no
  ///     `token` and once it expires.
  ///   - tokenURL: an endpoint on your server that answers a `POST` of `{ projectId }` with `{ token }`.
  public init(projectId: String, token: String? = nil, getToken: (@Sendable () async throws -> String)? = nil,
    tokenURL: String? = nil, baseURL: String? = nil, transport: (any CalmLensTransport)? = nil, timeout: TimeInterval = 30) throws
  {
    if projectId.isEmpty { throw CalmLensError.config("projectId is required") }
    if token == nil && getToken == nil && tokenURL == nil { throw CalmLensError.config("Pass a token, getToken, or tokenURL") }
    self.projectId = projectId
    self.token = token
    self.getToken = getToken
    self.tokenURL = try tokenURL.map { try Connection.trimBase($0, name: "tokenURL") }
    connection = try Connection(baseURL: baseURL, transport: transport, timeout: timeout, maxRetries: 0, retryBaseDelay: 0)
  }

  /// One page of assets and the folder's subfolders (none while searching or looking up `ids`).
  public func list(_ query: PickerQuery) async throws -> PickerPage {
    let projectPath = "/projects/" + (try CdnUrls.id(projectId))
    let search = query.search?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let hasRenewable = getToken != nil || tokenURL != nil

    func encodeQuery(_ params: [(String, String)]) -> String {
      params.map { CdnUrls.encodeComponent($0.0) + "=" + CdnUrls.encodeComponent($0.1) }.joined(separator: "&")
    }

    func execute(with token: String) async throws -> PickerPage {
      let effectiveFolderId = query.folderId ?? ClientTokenCodec.rootFolderId(from: token)

      if let ids = query.ids {
        var params: [(String, String)] = [("filter", "id=in=(\(ids.joined(separator: ",")))")]
        if let accept = query.accept, !accept.isEmpty { params.append(("accept", accept)) }
        params.append(("pageSize", String(query.limit)))
        let assetsData = try await send(projectPath + "/assets?" + encodeQuery(params), token)
        return try PickerPage(
          items: assetsData.array("items").compactMap { $0.object }.map(PickedAsset.init),
          folders: [],
          nextCursor: assetsData.string("nextCursor"))
      }

      if !search.isEmpty {
        var params: [(String, String)] = [("query", search)]
        if let effectiveFolderId, !effectiveFolderId.isEmpty { params.append(("folderId", effectiveFolderId)) }
        if let accept = query.accept, !accept.isEmpty { params.append(("accept", accept)) }
        if let cursor = query.cursor { params.append(("cursor", cursor)) }
        params.append(("pageSize", String(min(query.limit, 20))))
        let data = try await send(projectPath + "/assets/search?" + encodeQuery(params), token)
        let items = try data.array("items").compactMap { $0.object?["asset"]?.object }.map(PickedAsset.init)
        return PickerPage(items: items, folders: [], nextCursor: data.string("nextCursor"))
      }

      var assetParams: [(String, String)] = [("folderId", effectiveFolderId ?? "null")]
      if let accept = query.accept, !accept.isEmpty { assetParams.append(("accept", accept)) }
      if let cursor = query.cursor { assetParams.append(("cursor", cursor)) }
      assetParams.append(("pageSize", String(query.limit)))
      let assetsData = try await send(projectPath + "/assets?" + encodeQuery(assetParams), token)

      var folders: [PickerFolder] = []
      if query.cursor == nil {
        var folderParams: [(String, String)] = []
        if let effectiveFolderId, !effectiveFolderId.isEmpty { folderParams.append(("parentId", effectiveFolderId)) }
        folderParams.append(("pageSize", "100"))
        let foldersData = try await send(projectPath + "/folders?" + encodeQuery(folderParams), token)
        folders = foldersData.array("items").compactMap { $0.object }.compactMap { folder in
          guard let id = folder.string("id") else { return nil }
          return PickerFolder(id: id, name: folder.string("name") ?? id)
        }
      }

      return try PickerPage(
        items: assetsData.array("items").compactMap { $0.object }.map(PickedAsset.init),
        folders: folders,
        nextCursor: assetsData.string("nextCursor"))
    }

    let current = try await currentToken()
    do {
      return try await execute(with: current)
    } catch let error as CalmLensError where Self.renewable.contains(error.code) && hasRenewable {
      return try await execute(with: try await freshToken())
    }
  }

  private static let renewable: Set<String> = ["client-token/expired", "client-token/invalid"]

  private func send(_ path: String, _ token: String) async throws -> [String: JSONValue] {
    try await connection.json("GET", path, headers: ["Authorization": "Bearer \(token)"], retryable: false)
  }

  private func currentToken() async throws -> String {
    if let token { return token }
    return try await freshToken()
  }

  private func freshToken() async throws -> String {
    let fresh: String
    if let getToken {
      fresh = try await getToken()
    } else if let tokenURL {
      fresh = try await ClientTokenCodec.fetchRequiredToken(
        from: tokenURL, body: ["projectId": .string(projectId)], connection: connection)
    } else {
      throw CalmLensError(code: "client-token/missing", message: "No client token")
    }
    token = fresh
    return fresh
  }
}
