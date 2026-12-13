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
  /// The folder it is in, `/` for the top.
  public let folder: String
  /// When it was uploaded, in milliseconds since the Unix epoch.
  public let createdAt: Double
  /// Its CDN URL, to show it with ``CalmLensAsset`` or store it.
  public let url: String
  /// A small preview image's URL, when it has one.
  public let previewURL: String?
  public let altText: String?

  public init(id: String, name: String, mimeType: String, kind: String, size: Int, width: Int?, height: Int?, folder: String,
    createdAt: Double, url: String, previewURL: String?, altText: String?)
  {
    self.id = id
    self.name = name
    self.mimeType = mimeType
    self.kind = kind
    self.size = size
    self.width = width
    self.height = height
    self.folder = folder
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
    folder = o.string("folder") ?? "/"
    createdAt = o.number("createdAt") ?? 0
    url = try o.requiredString("url")
    previewURL = o.string("previewUrl")
    altText = o.string("altText")
  }
}

/// A folder the media picker can open.
public struct PickerFolder: Sendable, Equatable, Hashable {
  /// Its path from the top, such as `/Photos/2026`.
  public let path: String
  public let name: String

  public init(path: String, name: String) {
    self.path = path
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
  /// The folder to list, `/` for the top. Ignored while searching.
  public var folder: String
  public var search: String?
  /// Assets to look up, such as files the picker just uploaded: the page holds those of them it
  /// lists, from every folder, in place of a folder or a search.
  public var ids: [String]?
  /// File types to list, as in an HTML `accept` attribute: `image/*`, `video/mp4`.
  public var accept: String?
  public var cursor: String?
  public var limit: Int

  public init(folder: String = "/", search: String? = nil, ids: [String]? = nil, accept: String? = nil, cursor: String? = nil,
    limit: Int = CalmLensPickerClient.pageSize)
  {
    self.folder = folder
    self.search = search
    self.ids = ids
    self.accept = accept
    self.cursor = cursor
    self.limit = limit
  }
}

/// Lists a project's assets and folders for the media picker with a picker token: a short-lived,
/// read-only grant your server creates for one project (`projects.createPickerToken`). The app never holds
/// an API key. When the token expires, the picker asks `getToken` for a new one and lists again.
public actor CalmLensPickerClient {
  /// The most assets asked for in one page.
  public static let pageSize = 40

  public nonisolated let projectId: String
  private let connection: Connection
  private let getToken: (@Sendable () async throws -> String)?
  private var token: String?

  /// - Parameters:
  ///   - token: a picker token from your server. Pass `getToken` too, to renew it.
  ///   - getToken: returns a fresh picker token from your server, called first when there is no
  ///     `token` and once it expires.
  public init(projectId: String, token: String? = nil, getToken: (@Sendable () async throws -> String)? = nil, baseURL: String? = nil,
    transport: (any CalmLensTransport)? = nil, timeout: TimeInterval = 30) throws
  {
    if projectId.isEmpty { throw CalmLensError.config("projectId is required") }
    if token == nil && getToken == nil { throw CalmLensError.config("Pass a picker token or getToken") }
    self.projectId = projectId
    self.token = token
    self.getToken = getToken
    connection = try Connection(baseURL: baseURL, transport: transport, timeout: timeout, maxRetries: 0, retryBaseDelay: 0)
  }

  /// One page of assets and the folder's subfolders (none while searching or looking up `ids`).
  public func list(_ query: PickerQuery) async throws -> PickerPage {
    var params: [(String, String)] = []
    let search = query.search?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    if let ids = query.ids {
      params.append(("ids", ids.joined(separator: ",")))
    } else if search.isEmpty {
      params.append(("folder", query.folder))
    } else {
      params.append(("search", search))
    }
    if let accept = query.accept, !accept.isEmpty { params.append(("accept", accept)) }
    if let cursor = query.cursor { params.append(("cursor", cursor)) }
    params.append(("limit", String(query.limit)))
    let path = "/projects/" + (try CdnUrls.id(projectId)) + "/picker/assets?"
      + params.map { CdnUrls.encodeComponent($0.0) + "=" + CdnUrls.encodeComponent($0.1) }.joined(separator: "&")

    let current = try await currentToken()
    do {
      return try Self.page(await send(path, current))
    } catch let error as CalmLensError where Self.renewable.contains(error.code) && getToken != nil {
      return try Self.page(await send(path, try await freshToken()))
    }
  }

  private static let renewable: Set<String> = ["picker/token-expired", "picker/token-invalid"]

  private func send(_ path: String, _ token: String) async throws -> [String: JSONValue] {
    try await connection.json("GET", path, headers: ["Authorization": "Bearer \(token)"], retryable: false)
  }

  private func currentToken() async throws -> String {
    if let token { return token }
    return try await freshToken()
  }

  private func freshToken() async throws -> String {
    guard let getToken else { throw CalmLensError(code: "picker/token-missing", message: "No picker token") }
    let fresh = try await getToken()
    token = fresh
    return fresh
  }

  private static func page(_ o: [String: JSONValue]) throws -> PickerPage {
    PickerPage(
      items: try o.array("items").compactMap { $0.object }.map(PickedAsset.init),
      folders: o.array("folders").compactMap { $0.object }.compactMap { folder in
        folder.string("path").map { PickerFolder(path: $0, name: folder.string("name") ?? $0) }
      },
      nextCursor: o.string("nextCursor"))
  }
}
