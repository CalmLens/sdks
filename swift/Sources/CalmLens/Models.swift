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
  /// Why the photo doesn't meet the uploader's face rule, so it isn't delivered: `too-few`,
  /// `too-many` or `not-evaluated`. Nil when it meets the rule, or the uploader has none or hides
  /// decisions.
  public let unmetFaceRequirement: String?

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
    let faces = classification.object("faceDetection")
    unmetFaceRequirement =
      faces?.string("requirement") == "not-met" ? faces?.string("unmetReason") ?? "not-evaluated" : nil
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

/// Aggregated star ratings for a review thread.
public struct RatingSummary: Sendable, Equatable {
  public let count: Int
  public let average: Double
  public let counts: [String: Int]

  public static let empty = RatingSummary(count: 0, average: 0, counts: ["1": 0, "2": 0, "3": 0, "4": 0, "5": 0])

  public init(count: Int, average: Double, counts: [String: Int]) {
    self.count = count
    self.average = average
    self.counts = counts
  }

  public func count(for star: Int) -> Int { counts[String(star)] ?? 0 }

  init(_ o: [String: JSONValue]?) {
    guard let o else {
      self = .empty
      return
    }
    count = Int(o.number("count") ?? 0)
    average = o.number("average") ?? 0
    let rawCounts = o.object("counts") ?? [:]
    var parsed: [String: Int] = ["1": 0, "2": 0, "3": 0, "4": 0, "5": 0]
    for star in 1...5 {
      let key = String(star)
      parsed[key] = Int(rawCounts.number(key) ?? 0)
    }
    counts = parsed
  }
}

/// A comment, review or reply.
public struct Comment: Sendable, Equatable, Identifiable {
  public let id: String
  public let parentId: String?
  public let depth: Int
  public let authorId: String
  public let authorName: String
  public let authorAvatarURL: String?
  /// Optional review headline.
  public var title: String?
  /// The text, or nil for a removed or deleted placeholder.
  public var body: String?
  /// Whether some of its words are hidden from other people. Its author's own `title` and `body` keep
  /// them; everyone else's have them replaced.
  public var masked: Bool
  /// Star rating (`1`–`5`) for a top-level review, or nil for a comment or reply.
  public var rating: Int?
  /// Whether the author held a verified claim for this thread when posting.
  public var verified: Bool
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
    guard let author = o.object("author") else { throw CalmLensError.invalidResponse("The post has no author") }
    id = try o.requiredString("id")
    parentId = o.string("parentId")
    depth = Int(o.number("depth") ?? 0)
    authorId = try author.requiredString("authorId")
    authorName = try author.requiredString("name")
    authorAvatarURL = author.string("avatarUrl")
    title = o.string("title")
    body = o.string("body")
    masked = o.bool("masked")
    rating = o.number("rating").map { Int($0) }
    verified = o.bool("verified")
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

  /// This comment updated by a live message. The message goes to every reader, so it says nothing of
  /// whose comment it is or who likes it, and a masked one lacks its author's own words: the text
  /// the author was given stays, unless the comment was edited since.
  package func updated(live arrived: Comment) -> Comment {
    var updated = arrived
    if own, arrived.masked, arrived.editedAt == editedAt {
      updated.title = title
      updated.body = body
    }
    updated.liked = liked
    updated.own = own
    updated.replies = replies
    return updated
  }
}

/// A thread's state and its site's settings.
public struct CommentThread: Sendable, Equatable {
  public let threadId: String?
  /// `open` or `closed`.
  public var status: String
  public var postCount: Int
  public var ratingSummary: RatingSummary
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
    postCount = Int(o.number("postCount") ?? 0)
    ratingSummary = RatingSummary(o.object("ratingSummary"))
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

/// What a thread's live connection sends: a post that appeared or changed, a post moderation
/// removed, the thread's post count, the thread's rating summary, or the thread's status when it's
/// closed or reopened.
public enum CommentLiveMessage: Sendable, Equatable {
  case post(Comment)
  case removed(postId: String)
  case count(Int)
  case rating(RatingSummary)
  /// `open` or `closed`.
  case thread(status: String)

  /// A message's JSON text, or nil for one this version doesn't know.
  public init?(json text: String) {
    guard let value = JSONValue.parse(Data(text.utf8)), let o = value.object, let type = o.string("type") else { return nil }
    switch type {
    case "post":
      guard let post = o.object("post").flatMap({ try? Comment($0) }) else { return nil }
      self = .post(post)
    case "removed":
      guard let id = o.string("postId") else { return nil }
      self = .removed(postId: id)
    case "count":
      guard let count = o.number("postCount") else { return nil }
      self = .count(Int(count))
    case "rating":
      guard let summary = o.object("ratingSummary") else { return nil }
      self = .rating(RatingSummary(summary))
    case "thread":
      guard let status = o.string("status") else { return nil }
      self = .thread(status: status)
    default:
      return nil
    }
  }
}

/// A page of a thread's posts, or of a post's replies.
public struct CommentPage: Sendable, Equatable {
  public let thread: CommentThread
  public let posts: [Comment]
  public let nextCursor: String?
  /// The signed-in reader's suspension or ban, when they can't post; nil otherwise.
  public let restriction: AuthorRestriction?
  /// The signed-in viewer's own top-level review on this thread, when one exists.
  public let viewerReview: Comment?

  init(_ o: [String: JSONValue]) throws {
    guard let thread = o.object("thread") else { throw CalmLensError.invalidResponse("The page has no thread") }
    self.thread = try CommentThread(thread)
    posts = try o.array("posts").compactMap(\.object).map(Comment.init)
    nextCursor = o.string("nextCursor")
    restriction = o.object("restriction").flatMap(AuthorRestriction.init)
    viewerReview = try o.object("viewerReview").map(Comment.init)
  }
}

/// Why a signed-in reader can't post for now: the site suspended or banned them.
public struct AuthorRestriction: Sendable, Equatable {
  /// `suspended` or `banned`.
  public let status: String
  /// When a suspension ends; nil for a ban.
  public let until: Date?

  /// From a thread page's `restriction`, or an `author/restricted` error's details.
  public init?(_ o: [String: JSONValue]) {
    guard let status = o.string("status") else { return nil }
    self.status = status
    until = o.number("until").map { Date(timeIntervalSince1970: $0 / 1000) }
  }
}

/// A signed-in reader.
public struct DiscussionAuthor: Sendable, Equatable {
  public let authorId: String
  public let name: String
  public let avatarURL: String?
  public let email: String?
  public let replyEmails: Bool
  public let publishedPosts: Int
  public let createdAt: Double
  public let lastSeenAt: Double

  init(_ o: [String: JSONValue]) throws {
    authorId = try o.requiredString("authorId")
    name = try o.requiredString("name")
    avatarURL = o.object("avatar")?.string("url")
    email = o.string("email")
    replyEmails = o.bool("replyEmails")
    publishedPosts = Int(o.number("publishedPosts") ?? 0)
    createdAt = o.number("createdAt") ?? 0
    lastSeenAt = o.number("lastSeenAt") ?? 0
  }
}

/// A reader's session, from signing in with an author token.
public struct AuthorSession: Sendable, Equatable {
  public let session: String
  /// Milliseconds since the Unix epoch.
  public let expiresAt: Double
  public let author: DiscussionAuthor

  init(_ o: [String: JSONValue]) throws {
    guard let author = o.object("author") else { throw CalmLensError.invalidResponse("The session has no author") }
    session = try o.requiredString("session")
    expiresAt = o.number("expiresAt") ?? 0
    self.author = try DiscussionAuthor(author)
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
