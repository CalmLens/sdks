import Foundation

/// An upload made through an uploader, as the uploader's reader can see it.
public struct UploadedAsset: Sendable, Equatable {
  public let id: String
  public let name: String
  public let uploaderId: String?
  /// When it was uploaded, in milliseconds since the Unix epoch.
  public let createdAt: Double
  /// `pending`, `uploading`, `completed` or `failed`.
  public let uploadStatus: String
  public let partsReceived: Int?
  /// `pending`, `processing`, `completed` or `failed`.
  public let classificationStatus: String
  public let failureReason: String?
  /// `allowed`, `limited`, `age-restricted`, `blocked` or `purged`, when the uploader reveals
  /// decisions and one was made.
  public let decision: String?
  /// Whether the uploader reveals decisions to the reader.
  public let decisionRevealed: Bool

  /// Whether processing finished, either way.
  public var isSettled: Bool { classificationStatus == "completed" || classificationStatus == "failed" }

  init(_ o: [String: JSONValue]) throws {
    guard let upload = o.object("upload"), let classification = o.object("classification") else {
      throw CalmLensError.invalidResponse("The API returned no uploaded asset")
    }
    let moderation = classification.object("moderation")
    id = try o.requiredString("id")
    name = try o.requiredString("name")
    uploaderId = o.string("uploaderId")
    createdAt = o.number("createdAt") ?? 0
    uploadStatus = try upload.requiredString("status")
    partsReceived = upload.number("partsReceived").map { Int($0) }
    classificationStatus = try classification.requiredString("status")
    failureReason = classification.string("failureReason")
    decision = moderation?.string("decision")
    decisionRevealed = moderation != nil
  }
}

/// The colours and shape of an uploader's or comment site's theme. The views draw no background of
/// their own.
public struct CalmLensTheme: Sendable, Equatable {
  /// Which palette readers see: `light`, `dark`, or `auto` to follow the system setting.
  public let colorScheme: String
  /// Colours in light mode.
  public let light: CalmLensThemePalette
  /// Colours in dark mode.
  public let dark: CalmLensThemePalette
  public let radius: Int?
  public let fontFamily: String?

  public static let `default` = CalmLensTheme([:])

  init(_ o: [String: JSONValue]?) {
    let o = o ?? [:]
    colorScheme = o.string("colorScheme") ?? "auto"
    light = CalmLensThemePalette(o.object("light"))
    dark = CalmLensThemePalette(o.object("dark"))
    radius = o.number("radius").map { Int($0) }
    fontFamily = o.string("fontFamily")
  }
}

/// A theme's colours for one colour scheme, each a hex colour such as `#5b4cf5` or nil for the
/// default.
public struct CalmLensThemePalette: Sendable, Equatable {
  /// Buttons, links and highlights.
  public let primary: String?
  /// Behind each comment, the comment box, the uploader's files and menus.
  public let surface: String?

  init(_ o: [String: JSONValue]?) {
    primary = o?.string("primary")
    surface = o?.string("surface")
  }
}

/// A picture or video attached to a comment.
public struct CommentAttachment: Sendable, Equatable, Identifiable {
  public let assetId: String
  /// `image` or `video`.
  public let type: String
  /// The picture, or the video as a browser-safe MP4.
  public let url: String
  /// A smaller picture, or the video's poster frame.
  public let previewURL: String

  public var id: String { assetId }

  public init(assetId: String, type: String, url: String, previewURL: String) {
    self.assetId = assetId
    self.type = type
    self.url = url
    self.previewURL = previewURL
  }

  init(_ o: [String: JSONValue]) throws {
    assetId = try o.requiredString("assetId")
    type = try o.requiredString("type")
    url = try o.requiredString("url")
    previewURL = try o.requiredString("previewUrl")
  }
}

/// A comment or reply.
public struct Comment: Sendable, Equatable, Identifiable {
  public let id: String
  public let parentId: String?
  public let depth: Int
  public let authorId: String
  public let authorName: String
  public let authorAvatarURL: String?
  /// The text, or nil for a removed or deleted placeholder.
  public var body: String?
  /// Its pictures and videos; empty for a text-only comment or placeholder.
  public var attachments: [CommentAttachment]
  /// `published`, `limited`, `pending`, `removed` or `deleted`.
  public var status: String
  public var featured: Bool
  public var likes: Int
  public var liked: Bool
  public var own: Bool
  public var replyCount: Int
  /// Milliseconds since the Unix epoch.
  public let createdAt: Double
  public var editedAt: Double?
  public var replies: [Comment]

  init(_ o: [String: JSONValue]) throws {
    guard let author = o.object("author") else { throw CalmLensError.invalidResponse("The comment has no author") }
    id = try o.requiredString("id")
    parentId = o.string("parentId")
    depth = Int(o.number("depth") ?? 0)
    authorId = try author.requiredString("id")
    authorName = try author.requiredString("name")
    authorAvatarURL = author.string("avatarUrl")
    body = o.string("body")
    attachments = try o.array("attachments").compactMap(\.object).map(CommentAttachment.init)
    status = try o.requiredString("status")
    featured = o.bool("featured")
    likes = Int(o.number("likes") ?? 0)
    liked = o.bool("liked")
    own = o.bool("own")
    replyCount = Int(o.number("replyCount") ?? 0)
    createdAt = o.number("createdAt") ?? 0
    editedAt = o.number("editedAt")
    replies = try o.array("replies").compactMap(\.object).map(Comment.init)
  }
}

/// A thread's state and its site's settings.
public struct CommentThread: Sendable, Equatable {
  public let threadId: String?
  /// `open` or `closed`.
  public var status: String
  public var commentCount: Int
  public let ssoSignIn: Bool
  public let emailSignIn: Bool
  public let reactions: Bool
  public let avatarUploaderId: String?
  public let attachmentUploaderId: String?
  /// The site's default order: `newest`, `oldest` or `top`.
  public let sort: String
  public let theme: CalmLensTheme
  /// Whether the thread shows the "Comments by CalmLens" link.
  public let branding: Bool

  public var isOpen: Bool { status == "open" }

  init(_ o: [String: JSONValue]) throws {
    let settings = o.object("settings") ?? [:]
    let signIn = settings.object("signIn") ?? [:]
    threadId = o.string("threadId")
    status = try o.requiredString("status")
    commentCount = Int(o.number("commentCount") ?? 0)
    ssoSignIn = signIn.bool("sso")
    emailSignIn = signIn.bool("email")
    reactions = settings.bool("reactions")
    avatarUploaderId = settings.string("avatarUploaderId")
    attachmentUploaderId = settings.string("attachmentUploaderId")
    sort = settings.string("sort") ?? "newest"
    theme = CalmLensTheme(settings.object("theme"))
    branding = settings.bool("branding")
  }
}

/// What a thread's live connection sends: a comment that appeared or changed, a comment moderation
/// removed, the thread's comment count, or the thread's status when it's closed or reopened.
public enum CommentLiveMessage: Sendable, Equatable {
  case comment(Comment)
  case removed(commentId: String)
  case count(Int)
  /// `open` or `closed`.
  case thread(status: String)

  /// A message's JSON text, or nil for one this version doesn't know.
  public init?(json text: String) {
    guard let value = JSONValue.parse(Data(text.utf8)), let o = value.object, let type = o.string("type") else { return nil }
    switch type {
    case "comment":
      guard let comment = o.object("comment").flatMap({ try? Comment($0) }) else { return nil }
      self = .comment(comment)
    case "removed":
      guard let id = o.string("commentId") else { return nil }
      self = .removed(commentId: id)
    case "count":
      guard let count = o.number("commentCount") else { return nil }
      self = .count(Int(count))
    case "thread":
      guard let status = o.string("status") else { return nil }
      self = .thread(status: status)
    default:
      return nil
    }
  }
}

/// A page of a thread's comments, or of a comment's replies.
public struct CommentPage: Sendable, Equatable {
  public let thread: CommentThread
  public let comments: [Comment]
  public let nextCursor: String?
  /// The signed-in reader's suspension or ban, when they can't comment; nil otherwise.
  public let restriction: CommenterRestriction?

  init(_ o: [String: JSONValue]) throws {
    guard let thread = o.object("thread") else { throw CalmLensError.invalidResponse("The page has no thread") }
    self.thread = try CommentThread(thread)
    comments = try o.array("comments").compactMap(\.object).map(Comment.init)
    nextCursor = o.string("nextCursor")
    restriction = o.object("restriction").flatMap(CommenterRestriction.init)
  }
}

/// Why a signed-in reader can't comment for now: the site suspended or banned them.
public struct CommenterRestriction: Sendable, Equatable {
  /// `suspended` or `banned`.
  public let status: String
  /// When a suspension ends; nil for a ban.
  public let until: Date?

  /// From a thread page's `restriction`, or a `commenter/restricted` error's details.
  public init?(_ o: [String: JSONValue]) {
    guard let status = o.string("status") else { return nil }
    self.status = status
    until = o.number("until").map { Date(timeIntervalSince1970: $0 / 1000) }
  }
}

/// A signed-in reader.
public struct Commenter: Sendable, Equatable {
  public let id: String
  public let externalId: String?
  public let name: String
  public let avatarURL: String?
  public let email: String?
  public let replyEmails: Bool

  init(_ o: [String: JSONValue]) throws {
    id = try o.requiredString("id")
    externalId = o.string("externalId")
    name = try o.requiredString("name")
    avatarURL = o.object("avatar")?.string("url")
    email = o.string("email")
    replyEmails = o.bool("replyEmails")
  }
}

/// A reader's session, from signing in with a commenter token.
public struct CommenterSession: Sendable, Equatable {
  public let session: String
  /// Milliseconds since the Unix epoch.
  public let expiresAt: Double
  public let commenter: Commenter

  init(_ o: [String: JSONValue]) throws {
    guard let commenter = o.object("commenter") else { throw CalmLensError.invalidResponse("The session has no commenter") }
    session = try o.requiredString("session")
    expiresAt = o.number("expiresAt") ?? 0
    self.commenter = try Commenter(commenter)
  }
}

/// A file to upload: bytes, a file on disk, or plain text.
public struct AppUpload: Sendable {
  enum Content: Sendable {
    case data(Data)
    case file(URL, Int)
    case text(String)
  }

  public let name: String
  public let contentType: String
  let content: Content
  /// The key that makes retries safe; a new one for each upload unless you set one.
  public var idempotencyKey: String?

  /// Bytes in memory.
  public static func data(_ data: Data, name: String, contentType: String) -> AppUpload {
    AppUpload(name: name, contentType: contentType, content: .data(data))
  }

  /// A file on disk, read a part at a time.
  public static func file(_ url: URL, name: String? = nil, contentType: String) throws -> AppUpload {
    let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
    return AppUpload(name: name ?? url.lastPathComponent, contentType: contentType, content: .file(url, size))
  }

  /// Plain text, sent as JSON.
  public static func text(_ text: String, name: String) -> AppUpload {
    AppUpload(name: name, contentType: "text/plain", content: .text(text))
  }

  /// This upload with a key of your own.
  public func withIdempotencyKey(_ key: String) -> AppUpload {
    var copy = self
    copy.idempotencyKey = key
    return copy
  }

  var size: Int {
    switch content {
    case .data(let data): data.count
    case .file(_, let size): size
    case .text(let text): text.utf8.count
    }
  }

  /// The bytes from `offset`, `length` long.
  func bytes(offset: Int, length: Int) throws -> Data {
    switch content {
    case .data(let data): return data.subdata(in: offset..<(offset + length))
    case .file(let url, _):
      let handle = try FileHandle(forReadingFrom: url)
      defer { try? handle.close() }
      try handle.seek(toOffset: UInt64(offset))
      return try handle.read(upToCount: length) ?? Data()
    case .text(let text): return Data(text.utf8).subdata(in: offset..<(offset + length))
    }
  }
}
