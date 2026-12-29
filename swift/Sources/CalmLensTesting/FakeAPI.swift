import CalmLensServer
import Crypto
import Foundation

/// Raised inside the fake API to answer with a CalmLens error response.
struct Failure: Error {
  let code: String
  let message: String?
  let details: J?
  let status: Int?

  init(_ code: String, _ message: String? = nil, details: J? = nil, status: Int? = nil) {
    self.code = code
    self.message = message
    self.details = details
    self.status = status
  }
}

/// The `sdk/invalid-argument` error a mock method raises to its caller.
func invalidArgument(_ message: String) -> CalmLensError { CalmLensError(code: CalmLensError.invalidArgument, message: message) }

/// What a route answers: a body for a 200 response, or a whole response.
enum Reply {
  case json(J)
  case http(HTTPResponse)
}

/// An upload's stored bytes, by part number.
final class StoredContent: @unchecked Sendable {
  var type: String
  var parts: [Int: Data]

  init(type: String, parts: [Int: Data] = [:]) {
    self.type = type
    self.parts = parts
  }

  /// The parts joined in order.
  var bytes: Data { parts.keys.sorted().reduce(into: Data()) { $0.append(parts[$1]!) } }
}

/// A successful response saved under its idempotency key.
struct SavedResponse {
  let fingerprint: [String]
  let status: Int
  let body: Data
  let headers: [String: String]
}

/// A request to the API as the routes read it.
struct APIRequest {
  var query: J
  var json: J
  var body: Data?
  var upload: String?
  var contentType: String?
}

/// The fake API's records, with the API's field names: objects by ID, in the order they were made.
final class MockState: @unchecked Sendable {
  let assets = J.object()
  let folders = J.object()
  var content: [String: StoredContent] = [:]
  let events = J.array()
  let lenses = J.object()
  let uploads = J.object()
  var idempotency: [String: SavedResponse] = [:]
  let authors = J.object()
  let hashLists = J.object()
  let hashListEntries = J.object()
  let domains = J.object()
  let sharedPages = J.object()
  let threads = J.object()
  let posts = J.object()
}

/// Compiled regular expressions, by pattern.
private final class RegexCache: @unchecked Sendable {
  static let shared = RegexCache()
  private let lock = NSLock()
  private var compiled: [String: NSRegularExpression] = [:]

  func regex(_ pattern: String, _ options: NSRegularExpression.Options) -> NSRegularExpression {
    let key = "\(options.rawValue):\(pattern)"
    return lock.withLock {
      if let found = compiled[key] { return found }
      let made = try! NSRegularExpression(pattern: pattern, options: options)
      compiled[key] = made
      return made
    }
  }
}

/// Whether `pattern` matches somewhere in `text` (anchor it with `\A` and `\z` to match all of it).
func matches(_ text: String, _ pattern: String, caseInsensitive: Bool = false) -> Bool {
  firstMatch(text, pattern, caseInsensitive: caseInsensitive) != nil
}

/// The first match's groups (index 0 the whole match; nil for a group that didn't take part).
func firstMatch(_ text: String, _ pattern: String, caseInsensitive: Bool = false) -> [String?]? {
  let regex = RegexCache.shared.regex(pattern, caseInsensitive ? [.caseInsensitive] : [])
  guard let match = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) else { return nil }
  return (0..<match.numberOfRanges).map { index in Range(match.range(at: index), in: text).map { String(text[$0]) } }
}

/// Every match of `pattern` in `text`, each as its groups.
func allMatches(_ text: String, _ pattern: String, caseInsensitive: Bool = false) -> [[String?]] {
  let regex = RegexCache.shared.regex(pattern, caseInsensitive ? [.caseInsensitive] : [])
  return regex.matches(in: text, range: NSRange(text.startIndex..., in: text)).map { match in
    (0..<match.numberOfRanges).map { index in Range(match.range(at: index), in: text).map { String(text[$0]) } }
  }
}

func sha256Hex(_ data: Data) -> String { SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() }
func sha256Hex(_ text: String) -> String { sha256Hex(Data(text.utf8)) }
func hmacSHA256Hex(key: String, _ message: String) -> String {
  HMAC<SHA256>.authenticationCode(for: Data(message.utf8), using: SymmetricKey(data: Data(key.utf8))).map { String(format: "%02x", $0) }.joined()
}

/// Ruby's `String#strip`: whitespace and NUL off both ends.
func strip(_ text: String) -> String {
  let unwanted = CharacterSet(charactersIn: " \t\n\u{0B}\u{0C}\r\0")
  return String(String.UnicodeScalarView(text.unicodeScalars.drop { unwanted.contains($0) }.reversed().drop { unwanted.contains($0) }.reversed()))
}

/// The items in order, each once.
func unique(_ items: [String]) -> [String] {
  var seen = Set<String>()
  return items.filter { seen.insert($0).inserted }
}

/// A stateful stand-in for the CalmLens API and CDN. It stores assets and folders, applies filters
/// and sorting, serves stored bytes, and answers errors with the API's codes, statuses, details and
/// body shape, checking requests in the API's order. It moderates through the `moderate` callback
/// rather than classifying content, and does not run transforms or index for semantic search.
final class FakeAPI: @unchecked Sendable {
  typealias Moderate = @Sendable (MockModerationInput) throws -> MockDecision

  static let jsonQuery: Set<String> = ["wait", "isFinal", "sizeInBytes", "totalSizeInBytes", "parallelParts", "partNumber", "pageSize", "since", "waitTimeout"]
  /// Keyword search fields, in the order matches are reported, and where each value sits in the
  /// asset; `content.extractedText` follows them, from the asset's retained text.
  static let searchFields: [(String, [String])] = [
    ("name", ["name"]), ("id", ["id"]), ("externalId", ["externalId"]), ("tags", ["tags"]), ("autoTags", ["autoTags"]),
    ("altText", ["altText"]), ("type", ["type"]), ("content.format", ["content", "format"]), ("content.extension", ["content", "extension"]),
    ("classification.moderation.decision", ["classification", "moderation", "decision"]),
  ]
  static let maxSearchTokens = 8
  /// The fields a token matches only at the start of a word, like the API's (AssetSearch.ts).
  static let searchWordFields = ["name", "tags", "autoTags", "altText"]
  /// The characters after which a word starts, besides the value's start.
  static let searchWordBreaks = " -_./\""
  /// The project settings' author rules and signals by default (Author.ts).
  static var defaultAuthorRules: J { ["enabled": false, "strikes": 3, "windowDays": 30, "status": "watched", "durationDays": 7] }
  static var defaultAuthorSignals: J {
    [
      "velocity": ["enabled": false, "uploads": 30, "windowMinutes": 10, "effect": "watch", "durationDays": 1],
      "repetition": ["enabled": true, "copies": 5, "windowHours": 24, "acrossAuthors": false, "effect": "watch", "durationDays": 7],
    ]
  }
  /// Like the API, a reply's context uses the latest earlier posts within these limits, reading at
  /// most `contextMaxItemCharacters` (Unicode code points) of each.
  static let contextUsedItems = 10
  static let contextUsedCharacters = 8_000
  static let contextMaxItemCharacters = 2_000
  static let maxSearchPageSize = 20
  static let maxSearchQueryLength = 200
  static let maxMetadataBytes = 16_384
  /// Every API cursor list returns this many items unless `pageSize` says otherwise.
  static let defaultPageSize = 50
  static let maxPageSize = 100
  static let reviewDecisions = ["allowed", "limited", "age-restricted", "blocked", "purged"]
  /// The decisions a post can be given: every one but a purge.
  static let postDecisions = ["allowed", "limited", "age-restricted", "blocked"]
  static let decisionReasons = ["fake", "off-topic", "duplicate", "misleading", "legal", "other"]
  static let moderationStatuses = ["pending"] + reviewDecisions
  static let authorStatuses = ["active", "watched", "suspended", "banned"]
  static let authorUpdateKeys = ["status", "statusUntil", "reason", "revision"]
  static let authorReasonMaxLength = 500
  static let siteOriginsMax = 20
  /// An origin a project's pages load from (SITE_ORIGIN_SCHEMA).
  static let siteOriginPattern =
    #"\A(?:https?://(?:[a-z0-9.-]+(?::\d{1,5})?|(?:localhost|127\.0\.0\.1):\*)|(?:capacitor|ionic|tauri)://[a-z0-9.-]+)\z"#
  static let customDomainsMaxPerProject = 10
  static let domainCreateKeys = ["hostname", "cloudinaryPaths", "sharedPages"]
  static let domainUpdateKeys = ["cloudinaryPaths", "sharedPages"]
  static let domainHostnamePattern = #"\A(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,63}\z"#
  static let domainHostnameMaxLength = 253
  static let domainCnameTarget = "domains.calmlens.com"
  static let siteOriginMaxLength = 253
  static let httpUrlMaxLength = 2048
  static let threadTitleMaxLength = 300
  static let threadKeyMaxLength = 256
  static let importIdMaxLength = 256
  static let authorNameMaxLength = 64
  static let postBodyMaxLength = 5_000
  static let discussionImportMaxLines = 1_000
  static let discussionImportEarliestCreatedAt = 631_152_000_000
  static let discussionImportClockSkewMs = 24 * 60 * 60 * 1000
  static let postStatuses = ["published", "limited", "pending", "removed", "deleted"]
  static let discussionPremoderations = ["off", "new-authors", "all"]
  static let threadVisibilities = ["public", "private"]
  static let threadMembersMax = 100
  static let humanCheckModes = ["off", "invisible", "always"]
  static let streamMaxResolutions = ["1080p", "1440p", "2160p"]
  static let usagePeriods = ["month", "year"]
  static let discussionSorts = ["newest", "oldest", "top"]
  static let discussionSettingBooleans = ["enabled", "reactions", "replyEmails", "avatarUploads", "attachments", "branding"]
  static let siteThemeColors = ["primary", "surface"]
  /// A new project's discussions settings (DEFAULT_DISCUSSION_SETTINGS).
  static var defaultDiscussionSettings: J {
    [
      "enabled": true, "signIn": ["sso": true, "email": true], "premoderation": "off", "newAuthorPosts": 3, "sort": "newest",
      "reactions": true, "replyEmails": true, "avatarUploads": true, "attachments": false,
      "closeAfterDays": .null, "branding": true,
    ]
  }
  /// A new project's theme (DEFAULT_SITE_THEME).
  static var defaultSiteTheme: J {
    [
      "colorScheme": "auto", "light": ["primary": .null, "surface": .null], "dark": ["primary": .null, "surface": .null],
      "radius": .null, "fontFamily": .null,
    ]
  }
  static let policyActions = ["allow", "limit", "age-restrict", "block", "purge"]
  /// How strict each moderation status is, for regional outcomes (Jurisdiction.ts).
  static let regionalRank = ["allowed": 0, "limited": 1, "age-restricted": 2, "blocked": 3, "purged": 4]
  static let grantClockSkewMs = 60_000
  static let maxSignedUrlExpiresIn = 24 * 60 * 60
  static let maxClientTokenExpiresIn = 60 * 60
  static let maxDecisionNoteLength = 1499
  /// The ID of every mock API key.
  static let apiKeyId = "key_mock0000000000000000"
  /// The actor of the events and reviews the mock's API key causes.
  static var apiKeyActor: J { ["type": "api-key", "id": J(apiKeyId)] }
  /// The reviewer name `asset.review-completed` gives for a decision through the API.
  static let apiKeyReviewerName = "An API key"
  static var automatedHistoryActor: J { ["type": "automated", "id": .null, "name": .null] }
  static var apiKeyHistoryActor: J { ["type": "api-key", "id": J(apiKeyId), "name": .null] }
  static var reviewerHistoryActor: J { ["type": "user", "id": .null, "name": .null] }
  /// The most entries an asset's history keeps; decisions and content removals are always added.
  static let maxHistoryEntries = 500
  static let maxReporterIdLength = 256
  static var reviewerActor: J { ["type": "user", "id": .null] }
  static var automatedActor: J { ["type": "automated", "id": .null] }
  static let eventTypePattern = #"\A[a-z][a-z-]*\.[a-z][a-z-]*\z"#
  static let maxEventTypes = 31
  static let resources = ["original", "rendered", "preview", "hls", "captions", "embed", "placeholder", "info"]
  static let resourceSegments = ["captions.vtt": "captions"]
  static let embedHTML = #"<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Embed</title></head><body></body></html>"#
  static let minPart = 5 * 1024 * 1024
  static let maxParts = 10_000
  /// Like the API (`MAX_BUNDLE_SUB_ASSETS`): a bundle takes at most this many sub-assets.
  static let maxBundleSubAssets = 20
  /// Like the API (`BUNDLE_OPEN_MS`): a bundle expires this many milliseconds after it is created
  /// unless it is completed. The mock doesn't expire bundles: they stay open until completed.
  static let bundleOpenMs = 3_600_000
  /// How long an unfinished multipart upload takes parts. The mock reports it, but keeps uploads open.
  static let uploadExpiryMs = 7 * 24 * 3_600_000
  /// The fields an upload joining a bundle may not set, checked in this order.
  static let bundleSubAssetFieldsNotAllowed = ["externalId", "overwrite", "returnExisting", "folderId", "folder", "visibility", "policyId"]
  /// The ThumbHash the mock gives every processed asset's preview.
  static let thumbhash = "1QcSHQRnh493V4dIh4eXh1h4kJUI"
  static var noRendering: [(String, J)] { [("rendered", .null), ("hls", .null), ("captions", .null), ("preview", .null)] }
  static var waveformSize: J { ["width": 1200, "height": 300] }
  static let browserSafeMediaFormats = ["video/mp4", "audio/mpeg", "audio/aac", "audio/mp4", "audio/x-m4a", "audio/ogg"]
  static let spreadsheetMimeTypes = [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel.sheet.macroenabled.12",
    "application/vnd.ms-excel", "application/vnd.oasis.opendocument.spreadsheet",
  ]
  /// The settings of the mock's presets: every category with its default action and no rules.
  static var presetSettings: J {
    [
      "categorySettings": J(
        MockClassification.categories.map { category in
          (
            category,
            [
              "action": J(["personal-information", "profanity"].contains(category) ? "allow" : "block"), "allowances": J.array(),
              "restrictions": J.array(),
            ] as J
          )
        })
    ]
  }
  static let presetNames: [(String, String)] = [
    ("general-community", "General"), ("children-platform", "Kids"), ("education-support", "Learning and support"),
    ("wholesome-community", "Teen-safe"), ("dating-app", "Dating"),
  ]
  static let idempotencyKeyPattern = #"\A[\x21-\x7e](?:[\x20-\x7e]{0,253}[\x21-\x7e])?\z"#
  static let hashMatchMinQuality = 50
  static let hashMatchMaxDistance = 31
  static let hashBlockMaxDistance = 16
  static let maxRecordedHashMatches = 10
  static let websiteTypes = ["text/html", "application/xhtml+xml"]
  static let activeTypes = ["image/svg+xml", "application/xhtml+xml", "text/html", "application/xml", "text/xml"]
  static let autoTaggedTypes = ["image", "audio", "video", "plaintext-document", "multimedia-document"]
  static let assetIdPattern = #"\Aasset_[0-9A-Za-z]{20}\z"#
  /// The fields `PATCH /assets/:assetId` takes (strict).
  static let assetUpdateKeys = ["name", "externalId", "externalUrl", "metadata", "tags", "autoTags", "altText", "visibility"]
  /// The argument each batch operation needs.
  static let batchArguments = [
    "add-tags": "tags", "remove-tags": "tags", "move": "folderId", "set-visibility": "visibility", "update-metadata": "metadata",
  ]
  static let batchOperations = [
    "delete", "delete-permanently", "restore", "remove-content", "add-tags", "remove-tags", "move", "set-visibility", "update-metadata", "auto-tag",
  ]

  let state = MockState()
  /// Finishes processing queued uploads and retries before answering each request.
  var completesProcessing = false
  /// The mock API key's `{ actions, folderId, includeSubfolders }` grants.
  var grants: J
  /// Moves the client's clock on by a number of seconds, for a request the API would hold.
  var advance: (Double) -> Void = { _ in }

  let projectId: String
  let apiKey: String
  let baseURL: String
  let cdnBaseURL: String
  let clock: @Sendable () -> Int
  let makeId: @Sendable (String) -> String
  let moderate: Moderate?
  /// Stored policies and the one the project moderates with.
  let policies = J.object()
  var projectPolicyId: String?
  /// Uploaders by key, the settings the project has set, its metadata fields and their shared revision.
  let uploaders = J.object()
  var usedUploadTokens = Set<String>()
  var projectSettings = J.object()
  var metadataFields = J.array()
  var settingsRevision = 1
  var requestCount = 0
  /// Each asset's latest `resource.sequence`.
  var assetEventSequences: [String: Int] = [:]
  /// The processing options each asset was uploaded with, which the API keeps but doesn't return.
  let processingOptions = J.object()
  /// Each served URL's content, by its normalized URL.
  var servedUrls: [String: (bytes: Data, type: String)] = [:]
  /// Each image's declared perceptual hash and quality, by its bytes.
  var perceptualHashes: [Data: (String, Int)] = [:]
  /// The review the queue holds for each asset waiting for one, by asset ID.
  let pendingReviews = J.object()
  /// Reviews of assets reported before their decision, and those that joined while their events are to come.
  let earlyReports = J.object()
  var joinedReports = Set<String>()
  /// The SDK operation the request being answered is, for validation messages.
  var operation: String?
  /// The query as sent, before numbers are read.
  var rawQuery: [String: String] = [:]

  init(
    projectId: String, baseURL: String, cdnBaseURL: String, now: @escaping @Sendable () -> Int, createId: @escaping @Sendable (String) -> String,
    moderate: Moderate?, apiKey: String, grants: J
  ) {
    self.projectId = projectId
    self.apiKey = apiKey
    self.baseURL = baseURL
    self.cdnBaseURL = cdnBaseURL
    self.clock = now
    self.makeId = createId
    self.moderate = moderate
    self.grants = grants
  }

  func now() -> Int { clock() }
  func createId(_ prefix: String) -> String { makeId(prefix) }

  // MARK: Test controls

  /// Splits an upload form as the API reads it: exactly an `options` part, then a `file` part, then
  /// the closing boundary. Nil when the body isn't such a form.
  static func uploadForm(_ body: Data?, _ contentType: String?) -> (options: String, file: Data)? {
    guard let boundary = firstMatch(contentType ?? "", #"\Amultipart/form-data\s*;\s*boundary=(?:"([^"]+)"|([^;\s]+))"#, caseInsensitive: true)
    else { return nil }
    let framed = Data("\r\n".utf8) + (body ?? Data())
    let delimiter = Data("\r\n--\(boundary[1] ?? boundary[2] ?? "")".utf8)
    guard framed.starts(with: delimiter) else { return nil }
    var parts: [(String?, Data)] = []
    var at = framed.startIndex
    while true {
      let marker = at + delimiter.count
      guard marker + 2 <= framed.endIndex else { return nil }
      if framed[marker..<(marker + 2)] == Data("--".utf8) { break }
      guard let headerEnd = framed.range(of: Data("\r\n\r\n".utf8), in: marker..<framed.endIndex),
        let following = framed.range(of: delimiter, in: headerEnd.upperBound..<framed.endIndex)
      else { return nil }
      let headers = String(decoding: framed[marker..<headerEnd.lowerBound], as: UTF8.self)
      let name = firstMatch(headers, #"content-disposition:\s*form-data\s*;[^\r\n]*?\bname="([^"]*)""#, caseInsensitive: true)?[1] ?? nil
      parts.append((name, Data(framed[headerEnd.upperBound..<following.lowerBound])))
      at = following.lowerBound
    }
    guard parts.map(\.0) == ["options", "file"] else { return nil }
    return (String(decoding: parts[0].1, as: UTF8.self), parts[1].1)
  }

  /// Makes `url` answer a URL upload's fetch with `bytes` of content type `type`.
  func serveUrl(_ url: String, _ bytes: Data, _ type: String) throws {
    guard let key = Self.urlKey(url) else { throw invalidArgument("url must be an absolute URL") }
    guard !strip(type).isEmpty else { throw invalidArgument("type must be a content type, such as image/png") }
    servedUrls[key] = (bytes, strip(type))
  }

  /// Makes an image upload of exactly `bytes` hash as `hash` with `quality`.
  func setPerceptualHash(_ bytes: Data, _ hash: String, _ quality: Int) throws {
    guard matches(strip(hash), #"\A[0-9a-fA-F]{64}\z"#) else { throw invalidArgument("hash must be a PDQ hash of 64 hexadecimal characters") }
    guard (0...100).contains(quality) else { throw invalidArgument("quality must be a whole number from 0 to 100") }
    perceptualHashes[bytes] = (strip(hash).lowercased(), quality)
  }

  /// A URL as ``serveUrl(_:_:_:)`` compares it, normalized; nil for one that isn't absolute.
  static func urlKey(_ url: String) -> String? {
    guard var components = URLComponents(string: url), let scheme = components.scheme, let host = components.host, !host.isEmpty else {
      return nil
    }
    components.scheme = scheme.lowercased()
    components.host = host.lowercased()
    if components.path.isEmpty { components.path = "/" }
    return components.string
  }

  /// Adds an event to the feed, filling the fields the API always sets. Its `actor` is the mock's
  /// API key unless the event names another. With an `assetId` it is about that asset.
  @discardableResult
  func addEvent(_ event: J, resource: J? = nil) -> J {
    let time = now()
    let assetId = event["assetId"].string
    let record: J = [
      "id": J(createId("evt")), "projectId": J(projectId), "actor": Self.apiKeyActor, "severity": "low", "description": .null, "facts": J.array(),
      "createdAt": J(time),
    ]
    record.merge(event.except("assetId", "resource"))
    if !record["title"].truthy { record["title"] = record["type"] }
    let stored = assetId.flatMap { ownStored($0) }
    if let assetId {
      let sequence = (assetEventSequences[assetId] ?? 0) + 1
      assetEventSequences[assetId] = sequence
      record["resource"] = ["kind": "asset", "id": J(assetId), "externalId": stored?["externalId"] ?? .null, "sequence": J(sequence)]
      stored?["sequence"] = J(sequence)
    } else if let resource {
      record["resource"] = resource
    } else {
      record["resource"] = .null
    }
    state.events.append(record)
    return record
  }

  private func ownStored(_ id: String) -> J? { state.assets.has(id) ? state.assets[id] : nil }

  /// Adds an event like ``addEvent(_:)``, for the mock's `enqueueEvent`.
  func enqueueEvent(_ event: J) -> J { addEvent(event) }

  /// Applies a reviewer's decision, adds the matching events and returns the asset, or nil when
  /// there is no such asset. A purge removes the content with reason `requested`.
  func decide(_ assetId: String, _ decision: String) throws -> J? {
    guard Self.reviewDecisions.contains(decision) else {
      throw invalidArgument("Review decisions are \(Self.reviewDecisions.joined(separator: ", ")) (got \(JSONValue.quoted(decision)))")
    }
    guard let item = ownAsset(assetId) else { return nil }
    let waiting = pendingReviewOf(item)
    let status = item["classification"]["moderation"]["decision"].string
    // Like the review queue: agreeing with the asset's decision, or deciding one still undecided,
    // only records the review; a purge or a changed decision applies.
    let applied = waiting == nil || decision == "purged" || (status != nil && decision != status)
    if applied {
      try recordDecision(item, decision, nil, false)
    } else {
      item["classification"]["moderation"]["pendingReview"] = .null
      appendHistory(
        item,
        [
          "type": "decided", "at": J(now()), "actor": Self.reviewerHistoryActor, "decision": J(decision), "previousDecision": J(status),
          "applied": false, "note": .null, "categories": J.array(), "reviewId": waiting!["id"], "appealId": .null,
        ])
    }
    if let waiting { reviewCompleted(item, waiting, decision, applied, [], nil, byReviewer: true) }
    settleVersion(item)
    return item.copy()
  }

  /// Finishes processing an asset as the pipeline would, with `decision` or else what `moderate`
  /// answers for the `complete` trigger, and returns it; nil when there is no such asset.
  func completeProcessing(_ assetId: String, _ decision: MockDecision?) throws -> J? {
    guard let item = ownAsset(assetId) else { return nil }
    guard item["classification"]["status"].string == "processing" else { throw invalidArgument("Asset \(assetId) isn't processing") }
    if decision == nil && item["type"].string == "bundle" {
      try completeBundleChildren(item)
    }
    try moderateStored(item, "complete", decision)
    return item.copy()
  }

  /// Finishes processing every uploaded asset still processing, for `completeProcessing: true`.
  /// Decides child assets before parent bundles so bundles aggregate their children's settled decisions.
  func completeQueued() throws {
    let queued = projectAssets()
      .filter { $0["classification"]["status"].string == "processing" && $0["upload"]["status"].string == "completed" }
      .sorted { lhs, rhs in
        let lb = lhs["type"].string == "bundle" ? 1 : 0
        let rb = rhs["type"].string == "bundle" ? 1 : 0
        if lb != rb { return lb < rb }
        let lc = lhs["createdAt"].double ?? 0
        let rc = rhs["createdAt"].double ?? 0
        if lc != rc { return lc < rc }
        return (lhs["id"].string ?? "") < (rhs["id"].string ?? "")
      }
    for item in queued where item["classification"]["status"].string == "processing" && item["upload"]["status"].string == "completed" {
      try moderateStored(item, "complete", nil)
    }
  }

  /// An upload through an uploader as a browser sends it, like the API's uploader upload route.
  func receiveUploaderUpload(_ uploaderId: String, _ data: Data, _ name: String, _ type: String, _ token: String?, _ queue: Bool) throws -> J {
    var queue = queue
    guard let uploader = uploaders.values.first(where: { $0["id"].string == uploaderId }) else { try fail(ErrorCodes.uploaderNotFound) }
    if !uploader["enabled"].truthy { try fail(ErrorCodes.uploaderDisabled) }
    let claims = try token.map { try clientTokenUploadClaims($0, uploaderId) }
    if uploader["access"].string == "token" && claims == nil { try fail(ErrorCodes.clientTokenRequired) }
    let fields: J = ["name": J(name), "uploaderId": J(uploaderId), "contentType": J(type)]
    let uploadClaims = claims?["u"]
    if let uploadClaims, uploadClaims.has("x") { fields["externalId"] = uploadClaims["x"] }
    if let claims, claims["a"].has("u") { fields["authorId"] = claims["a"]["u"] }
    if let uploadClaims, uploadClaims.has("y") { fields["policyId"] = uploadClaims["y"] }
    // Like the API, the token's bundle (`u.p`) takes the upload as one of its sub-assets, queued.
    if let uploadClaims, uploadClaims.has("p") {
      fields["parentId"] = uploadClaims["p"]
      try checkBundleSubAsset(fields.slice(["parentId", "externalId", "policyId"]))
      queue = true
    }
    let asset = try createWhole(try applyUploader(fields, data), data, queue)
    if let nonce = uploadClaims?["n"].string { usedUploadTokens.insert(nonce) }
    return asset.copy()
  }

  // MARK: Answering

  /// Answers a request to the API or the CDN. Errors the API would answer become error responses;
  /// errors for the caller, such as from the `moderate` callback, are thrown.
  func handle(_ method: String, _ url: String, _ headers: [String: String], _ body: Data?) throws -> HTTPResponse {
    do {
      if completesProcessing { try completeQueued() }
      operation = nil
      rawQuery = [:]
      if url.hasPrefix(cdnBaseURL + "/") { return try serve(method, String(url.dropFirst(cdnBaseURL.count)), headers) }
      return try api(method, url.hasPrefix(baseURL) ? String(url.dropFirst(baseURL.count)) : url, headers, body)
    } catch let failure as Failure {
      return error(failure.code, failure.message, details: failure.details, status: failure.status)
    }
  }

  /// An API error response, as the API sends it: `{ code, message, requestId, traceId, details }` with the
  /// code's status and `requestId` matching the `x-request-id` header.
  func error(_ code: String, _ message: String? = nil, details: J? = nil, status: Int? = nil, retryAfter: Int? = nil) -> HTTPResponse {
    let id = requestId()
    let body: J = ["code": J(code), "message": J(message ?? code), "requestId": J(id), "traceId": J("mock-trace-" + code), "details": details ?? J.object()]
    return respond(status ?? ErrorCodes.statuses[code] ?? 400, body, retryAfter.map { ["retry-after": String($0)] } ?? [:], id: id)
  }

  func respond(_ status: Int, _ data: J?, _ headers: [String: String] = [:], id: String? = nil) -> HTTPResponse {
    var all = ["content-type": "application/json", "x-request-id": id ?? requestId()]
    for (name, value) in headers { all[name] = value }
    return HTTPResponse(status: status, headers: all, body: data.map(\.jsonData) ?? Data())
  }

  func requestId() -> String {
    requestCount += 1
    return "mock-request-\(requestCount)"
  }

  func reply(_ value: J) -> HTTPResponse { respond(200, value.copy()) }
  func reply(_ value: Reply) -> HTTPResponse {
    switch value {
    case .json(let json): reply(json)
    case .http(let response): response
    }
  }
  func reply(_ value: HTTPResponse) -> HTTPResponse { value }

  /// A client token's claims, checked as the API checks them for an upload: signed with the mock's
  /// key for this project and uploader, unexpired and unused.
  func clientTokenUploadClaims(_ token: String, _ uploaderId: String) throws -> J {
    guard let match = firstMatch(token, #"\Aclct_([A-Za-z0-9_-]+)\.([0-9a-f]{64})\z"#), let body = match[1], let signature = match[2] else {
      throw Failure("client-token/invalid", status: 401)
    }
    let expected = hmacSHA256Hex(key: sha256Hex(apiKey), "calmlens-client-token:v1:" + body)
    var base64 = body.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
    let claims = Data(base64Encoded: base64).flatMap { J.parse($0) }
    guard signature == expected, let claims, claims.isObject, claims["v"].int == 1, claims["p"].string == projectId else {
      throw Failure("client-token/invalid", status: 401)
    }
    let upload = claims["u"]
    guard upload.isObject, upload["u"].string == uploaderId else { throw Failure("client-token/invalid", status: 401) }
    guard let expires = claims["e"].int, expires > now() else { throw Failure("client-token/expired", status: 401) }
    if expires > now() + Self.maxClientTokenExpiresIn * 1000 + Self.grantClockSkewMs {
      throw Failure(
        "client-token/invalid", "The client token lasts longer than a client token may last",
        details: ["maxExpiresInSeconds": J(Self.maxClientTokenExpiresIn)], status: 401)
    }
    if let nonce = upload["n"].string, usedUploadTokens.contains(nonce) { throw Failure("client-token/used", status: 409) }
    return claims
  }

  func ownAsset(_ assetId: String?) -> J? {
    guard let assetId, state.assets.has(assetId) else { return nil }
    let item = state.assets[assetId]
    return item["projectId"].string == projectId ? item : nil
  }

  /// The project's asset with this ID, or `asset/not-found`. An asset in the trash acts as deleted
  /// unless `includeTrashed` asks for it.
  func findOwnAsset(_ assetId: String?, includeTrashed: Bool = false) throws -> J {
    guard let item = ownAsset(assetId), includeTrashed || !item["trashedAt"].truthy else { try fail(ErrorCodes.assetNotFound) }
    return item
  }

  /// `auth/permission-denied` unless the mock API key holds `action` in the folder. The default key
  /// has no grants and holds every permission.
  func requireGrant(_ action: String, _ folderId: String?) throws {
    if grants.isEmpty || permits(action, folderId) { return }
    try fail(ErrorCodes.authPermissionDenied, details: ["permission": J(action)])
  }

  /// `GET /assets/:assetId`'s `includeTrashed`: `true` or `false`, else `validation/invalid-type`.
  func includeTrashed(_ query: J) throws -> Bool {
    let raw = query["includeTrashed"]
    if !(raw.isNull || raw.string == "true" || raw.string == "false") { try invalid("validation/invalid-type", "includeTrashed", raw) }
    return raw.string == "true"
  }

  // MARK: Reviews

  /// Applies a reviewer's decision like `decideAssetManually` in the API. A decision through the API
  /// (`byApiKey`) is the API key's and settles a waiting review; the test hook's is a reviewer's.
  func recordDecision(_ item: J, _ decision: String, _ note: String?, _ byApiKey: Bool, _ categories: [String] = [], reason: String? = nil) throws {
    let moderation = item["classification"]["moderation"]
    let previous = moderation["decision"].string
    let waiting = pendingReviewOf(item)
    try applyOutcome(item, decision, "requested")
    let now = self.now()
    let actor = byApiKey ? Self.apiKeyActor : Self.reviewerActor
    let historyActor = byApiKey ? Self.apiKeyHistoryActor : Self.reviewerHistoryActor
    moderation["pendingReview"] = .null
    if !byApiKey { pendingReviews.delete(item["id"].string ?? "") }
    appendHistory(
      item,
      withReason(reason, [
        "type": "decided", "at": J(now), "actor": historyActor.copy(), "decision": J(decision), "previousDecision": J(previous), "applied": true,
        "note": J(note), "categories": J(categories), "reviewId": waiting?["id"] ?? .null, "appealId": .null,
      ]))
    moderation.merge([
      ("decidedBy", "reviewer"), ("flaggedCategories", J(categories)),
      (
        "review",
        withReason(reason, [
          "decision": J(decision), "categories": J(categories), "note": J(note), "at": J(now), "actor": historyActor.copy(),
          "reviewId": waiting?["id"] ?? .null, "appealId": .null,
        ])
      ),
    ])
    if decision == "purged" {
      appendHistory(item, ["type": "content-removed", "at": J(now), "actor": historyActor.copy(), "reason": "policy"])
      lifecycleEvent("asset.content-removed", item, actor: actor)
    }
    var facts: [J] = [["key": "asset-type", "value": item["type"]], assetNameFact(item)]
    if byApiKey { facts.append(["key": "reviewer-name", "value": J(Self.apiKeyReviewerName)]) }
    if !categories.isEmpty { facts.append(["key": "reviewer-categories", "value": J(categories)]) }
    if let reason { facts.append(["key": "reason", "value": J(reason)]) }
    facts.append(["key": "note", "value": J(note)])
    let outcome = decisionEvent(item, decision)
    addEvent([
      "type": J(outcome.type), "severity": J(outcome.severity), "title": J(outcome.type),
      "assetId": item["id"], "actor": actor, "facts": J(outcome.facts + facts),
    ])
    if byApiKey, let waiting { reviewCompleted(item, waiting, decision, true, categories, note, reason: reason) }
    settleVersion(item)
  }

  /// Settles a waiting review like the API, with `asset.review-completed`.
  func reviewCompleted(_ item: J, _ review: J, _ decision: String, _ applied: Bool, _ categories: [String], _ note: String?, reason: String? = nil, byReviewer: Bool = false) {
    pendingReviews.delete(item["id"].string ?? "")
    var facts: [J] = [
      assetNameFact(item), ["key": "asset-type", "value": item["type"]], ["key": "review-id", "value": review["id"]],
      ["key": "decision", "value": J(decision)], ["key": "applied-to-asset", "value": J(applied)],
      ["key": "reviewer-name", "value": byReviewer ? .null : J(Self.apiKeyReviewerName)],
    ]
    if !categories.isEmpty { facts.append(["key": "reviewer-categories", "value": J(categories)]) }
    if let reason { facts.append(["key": "reason", "value": J(reason)]) }
    facts.append(["key": "note", "value": J(note)])
    addEvent([
      "type": "asset.review-completed", "severity": "low", "assetId": item["id"], "facts": J(facts),
      "actor": byReviewer ? Self.reviewerActor : Self.apiKeyActor,
    ])
  }

  /// Adds entries to an asset's history, like the API: at most `maxHistoryEntries`, where reports
  /// and queue entries stop once it is full and decisions and content removals are always added.
  func appendHistory(_ item: J, _ entries: J...) {
    let history = item["classification"]["moderation"]["history"]
    for entry in entries
    where ["decided", "content-removed"].contains(entry["type"].string ?? "") || history.count < Self.maxHistoryEntries {
      history.append(entry)
    }
  }

  /// Like the API, the history's first entry is the asset's one automated decision (a retry replaces
  /// it), and a decision left waiting for review records the queue entry after it.
  func recordAutomated(_ item: J, _ report: J, _ now: Int) {
    let moderation = item["classification"]["moderation"]
    let history = moderation["history"].items.filter { $0["type"].string != "moderated" }
    var entries: [J] = [
      [
        "type": "moderated", "at": J(now), "actor": Self.automatedHistoryActor, "decision": report["automated"]["decision"],
        "source": report["automated"]["source"], "categories": report["automated"]["flaggedCategories"].copy(),
      ]
    ]
    let pending = report["pendingReview"]
    let id = item["id"].string ?? ""
    let early = earlyReports.delete(id)
    if let early, reviewable(item) {
      entries.append(joinEarlyReport(item, early))
    } else if pending.truthy {
      let review: J = [
        "id": J(createId("rev")), "assetId": item["id"], "reason": pending["reason"], "status": "pending", "note": .null,
        "createdAt": pending["requestedAt"],
      ]
      pendingReviews[id] = review
      entries.append([
        "type": "review-requested", "at": pending["requestedAt"], "actor": Self.automatedHistoryActor, "reviewId": review["id"],
        "reason": pending["reason"], "uncertainCategories": J(pending["uncertainCategories"].items.map { $0.copy() }),
      ])
    }
    // The queue entry follows the decision it waits on, whenever the review was requested.
    let keyed = history.map { ($0["at"].double ?? 0, $0) } + entries.map { (Double(now), $0) }
    let sorted = keyed.enumerated().sorted { ($0.element.0, $0.offset) < ($1.element.0, $1.offset) }.map(\.element.1)
    moderation["history"] = J(sorted)
  }

  /// Queues a report made before the decision under its own review ID, like the API.
  func joinEarlyReport(_ item: J, _ review: J) -> J {
    let id = item["id"].string ?? ""
    pendingReviews[id] = review
    item["classification"]["moderation"]["pendingReview"] = ["requestedAt": review["createdAt"], "reason": "reported", "uncertainCategories": J.array()]
    joinedReports.insert(id)
    return [
      "type": "review-requested", "at": J(now()), "actor": Self.apiKeyHistoryActor, "reviewId": review["id"], "reason": "reported",
      "uncertainCategories": J.array(),
    ]
  }

  /// Records `asset.review-requested` for a report that joined the queue as its decision landed.
  func reviewJoined(_ item: J) {
    let id = item["id"].string ?? ""
    guard joinedReports.remove(id) != nil, pendingReviews.has(id) else { return }
    reviewRequestedEvent(item, pendingReviews[id], [])
  }

  func reviewRequestedEvent(_ item: J, _ review: J, _ uncertain: [String]) {
    let facts: [J] = [
      assetNameFact(item), ["key": "asset-type", "value": item["type"]], ["key": "review-id", "value": review["id"]],
      ["key": "automated-status", "value": item["classification"]["moderation"]["decision"]], ["key": "review-reason", "value": "reported"],
      ["key": "uncertain-categories", "value": J(uncertain)],
    ]
    addEvent(["type": "asset.review-requested", "severity": "low", "assetId": item["id"], "facts": J(facts)])
  }

  /// A deleted asset's reviews, which never join the queue.
  func forgetReports(_ id: String) {
    earlyReports.delete(id)
    joinedReports.remove(id)
    pendingReviews.delete(id)
  }

  /// Whether the review queue can take a decided asset: not purged, with its content.
  func reviewable(_ item: J) -> Bool {
    item["classification"]["moderation"]["decision"].string != "purged" && item["content"]["status"].string != "removed"
  }

  /// A reviewer's decision on an asset or a post, as the API's schema reads it: allowing records no
  /// categories or reason.
  func readDecision(_ json: J, _ decisions: [String]) throws -> (decision: String, note: String, categories: [String], reason: String?) {
    let decision = json["decision"].string
    guard let decision, decisions.contains(decision) else {
      try invalid("validation/invalid-value", "decision", MockValidation.at(json, "decision"))
    }
    guard let rawNote = MockValidation.at(json, "note"), let sent = rawNote.string else {
      try invalid("validation/invalid-type", "note", MockValidation.at(json, "note"))
    }
    let note = strip(sent)
    if note.isEmpty { try invalid("validation/too-small", "note", J(note)) }
    if note.count > Self.maxDecisionNoteLength { try invalid("validation/too-big", "note", J(note)) }
    let categories = try decisionCategories(json)
    if decision == "purged" && json["confirmPurge"].bool != true {
      try invalid("validation/invalid-value", "confirmPurge", MockValidation.at(json, "confirmPurge"))
    }
    if json.has("reason") { try checkEnum(json["reason"], "reason", Self.decisionReasons) }
    let allowed = decision == "allowed"
    return (decision, note, allowed ? [] : categories, allowed ? nil : json["reason"].string)
  }

  /// A history entry or `review` with its decision's `reason`, which it has only when one was given.
  private func withReason(_ reason: String?, _ entry: J) -> J {
    if let reason { entry["reason"] = J(reason) }
    return entry
  }

  /// `POST /assets/:id/decisions` as the API validates and applies it.
  func decideRequest(_ item: J, _ json: J) throws -> J {
    let sent = try readDecision(json, Self.reviewDecisions)
    let decision = sent.decision
    let processing = item["upload"]["status"].string == "uploading" || item["classification"]["status"].string == "processing"
    if processing { try fail(ErrorCodes.assetProcessing) }
    let status = item["classification"]["moderation"]["decision"].string
    if status == nil && !["blocked", "purged"].contains(decision) { try fail(ErrorCodes.assetDecisionNotAllowed) }
    if status == decision {
      // Agreeing with the decision a queued review waits on settles the review.
      guard let waiting = pendingReviewOf(item) else { try fail(ErrorCodes.assetDecisionUnchanged) }
      item["classification"]["moderation"]["pendingReview"] = .null
      appendHistory(
        item,
        withReason(sent.reason, [
          "type": "decided", "at": J(now()), "actor": Self.apiKeyHistoryActor, "decision": J(decision), "previousDecision": J(decision),
          "applied": false, "note": J(sent.note), "categories": J(sent.categories), "reviewId": waiting["id"], "appealId": .null,
        ]))
      reviewCompleted(item, waiting, decision, false, sent.categories, sent.note, reason: sent.reason)
      return item
    }
    if status == "purged" && decision != "blocked" { try fail(ErrorCodes.assetContentPurged) }
    try recordDecision(item, decision, sent.note, true, sent.categories, reason: sent.reason)
    return item
  }

  /// A decision's `categories` as the API's schema reads them: known categories, each once.
  func decisionCategories(_ json: J) throws -> [String] {
    guard json.has("categories") else { return [] }
    let categories = json["categories"]
    guard let items = categories.array else { try invalid("validation/invalid-type", "categories", categories) }
    if items.count > MockClassification.categories.count { try invalid("validation/too-big", "categories", categories) }
    for (index, category) in items.enumerated() where !MockClassification.categories.contains(category.string ?? "\u{0}") {
      try invalid("validation/invalid-value", "categories.\(index)", category)
    }
    let names = items.compactMap(\.string)
    if Set(names).count != names.count { try invalid("validation/invalid-value", "categories", categories) }
    return names
  }

  /// The review the queue holds for an asset, or nil when none is waiting. A review a decision left
  /// waiting (`pendingReview`) gets its ID the first time it is read.
  func pendingReviewOf(_ item: J) -> J? {
    let id = item["id"].string ?? ""
    let pending = item["classification"]["moderation"]["pendingReview"]
    guard pending.truthy else {
      pendingReviews.delete(id)
      return nil
    }
    if !pendingReviews.has(id) {
      pendingReviews[id] = [
        "id": J(createId("rev")), "assetId": item["id"], "reason": pending["reason"], "status": "pending", "note": .null,
        "createdAt": pending["requestedAt"],
      ]
    }
    return pendingReviews[id]
  }

  /// `POST /assets/:assetId/review-requests`, like the API.
  func requestReview(_ item: J, _ json: J) throws -> HTTPResponse {
    if item["content"]["safetyHold"].truthy { try fail(ErrorCodes.assetHeld, details: ["hold": "safety"]) }
    let reporter = try reporterId(json)
    let decision = item["classification"]["moderation"]["decision"].string
    try checkReviewable(item, decision)
    let now = self.now()
    let note = json["note"].string.map(strip)
    let id = item["id"].string ?? ""
    let waiting = decision == nil ? (earlyReports.has(id) ? earlyReports[id] : nil) : pendingReviewOf(item)
    let review =
      waiting ?? ["id": J(createId("rev")), "assetId": item["id"], "reason": "reported", "status": "pending", "note": J(note), "createdAt": J(now)]
    appendHistory(
      item,
      ["type": "reported", "at": J(now), "actor": Self.apiKeyHistoryActor, "reviewId": review["id"], "note": J(note), "reporterId": J(reporter)])
    addEvent([
      "type": "asset.reported", "severity": "low", "assetId": item["id"],
      "facts": [
        assetNameFact(item), ["key": "asset-type", "value": item["type"]], ["key": "review-id", "value": review["id"]],
        ["key": "note", "value": J(note)], ["key": "reporter-id", "value": J(reporter)],
      ],
    ])
    if let waiting { return respond(200, waiting.copy().merge([("note", J(note))])) }
    if decision == nil {
      earlyReports[id] = review
      return respond(201, review.copy())
    }
    pendingReviews[id] = review
    item["classification"]["moderation"]["pendingReview"] = ["requestedAt": J(now), "reason": "reported", "uncertainCategories": J.array()]
    appendHistory(
      item,
      [
        "type": "review-requested", "at": J(now), "actor": Self.apiKeyHistoryActor, "reviewId": review["id"], "reason": "reported",
        "uncertainCategories": J.array(),
      ])
    reviewRequestedEvent(item, review, [])
    return respond(201, review.copy())
  }

  /// Refuses a report of a child asset, and of a decided one that is purged or whose content is gone.
  func checkReviewable(_ item: J, _ decision: String?) throws {
    var reason: String?
    if item["parentId"].truthy {
      reason = "child-asset"
    } else if decision != nil && (decision == "purged" || item["content"]["status"].string == "removed") {
      reason = "content-unavailable"
    }
    if let reason { try fail(ErrorCodes.assetNotReviewable, details: ["reason": J(reason)]) }
  }

  /// A report's `reporterId` as the API's schema reads it: trimmed, 1 to 256 characters.
  func reporterId(_ json: J) throws -> String? {
    guard json.has("reporterId") else { return nil }
    guard let sent = json["reporterId"].string else { try invalid("validation/invalid-type", "reporterId", json["reporterId"]) }
    let reporter = strip(sent)
    if reporter.isEmpty { try invalid("validation/too-small", "reporterId", J(reporter)) }
    if reporter.count > Self.maxReporterIdLength { try invalid("validation/too-big", "reporterId", J(reporter)) }
    return reporter
  }

  /// The lifecycle events the API records, with the `batch-id` fact of the batch that caused them,
  /// if any, and for `asset.replaced` the asset that replaced it.
  func lifecycleEvent(_ type: String, _ item: J, batchId: String? = nil, actor: J = FakeAPI.apiKeyActor, replacedBy: String? = nil) {
    let name: J = ["key": "asset-name", "value": item["name"]]
    // A deleted asset has no portal page to link to.
    if type != "asset.deleted" { name["url"] = J("https://calmlens.com/go/asset/\(item["id"].string ?? "")") }
    var facts: [J] = [name, ["key": "asset-type", "value": item["type"]]]
    if let batchId { facts.append(["key": "batch-id", "value": J(batchId)]) }
    if let replacedBy {
      facts.append(["key": "replaced-by-asset-id", "value": J(replacedBy), "url": J("https://calmlens.com/go/asset/\(replacedBy)")])
    }
    addEvent(["type": J(type), "severity": "low", "assetId": item["id"], "actor": actor.copy(), "facts": J(facts)])
  }

  func assetNameFact(_ item: J) -> J {
    ["key": "asset-name", "value": item["name"], "url": J("https://calmlens.com/go/asset/\(item["id"].string ?? "")")]
  }

  // MARK: Failures and checks

  func fail(_ code: String, _ message: String? = nil, details: J? = nil) throws -> Never { throw Failure(code, message, details: details) }

  /// `asset/duplicate-external-id`, naming the stored asset that holds the external ID.
  func duplicateExternalId(_ holder: J) throws -> Never {
    try fail(ErrorCodes.assetDuplicateExternalId, details: ["assetId": holder["id"]])
  }

  func routeNotFound(_ method: String, _ parts: [String]) throws -> Never {
    try fail(ErrorCodes.requestRouteNotFound, "No route for \(method) /\(parts.joined(separator: "/"))")
  }

  /// A request the API's schema refuses: `validation/invalid-request` with HTTP 400, listing the
  /// field, its issue code and the API's message for the value sent there (`value`, nil for a
  /// missing field; `key` names an unknown field) in `details.issues`.
  func invalid(_ code: String, _ path: String, _ value: J? = nil, key: String? = nil, variant: String? = nil) throws -> Never {
    throw MockValidation.failure(operation, path, code, value, key: key, variant: variant)
  }

  /// A whole number above 0 in a field the API reads with `z.coerce.number()`.
  func checkCount(_ path: String, _ sent: J?) throws -> Int {
    let count = MockJsNumber.read(sent)
    if !wholeNumber(J(count)) { try invalid("validation/invalid-type", path, sent) }
    if !(count > 0) { try invalid("validation/too-small", path, sent) }
    return Int(count)
  }

  /// Reads each of `names` the query holds as a count, in place.
  func readCounts(_ query: J, _ names: [String]) throws {
    for name in names where query.has(name) { query[name] = J(try checkCount(name, sentQuery(name, nil))) }
  }

  /// A name the API reads with saneStringField: trimmed, not empty and under 200 characters.
  func checkSaneName(_ path: String, _ name: J) throws {
    guard let text = name.string else { try invalid("validation/invalid-type", path, name) }
    if strip(text).isEmpty { try invalid("validation/invalid-value", path, name) }
    if strip(text).count >= 200 { try invalid("validation/invalid-value", path, name, variant: "too-long") }
  }

  /// A folder name as the API reads it: trimmed, 1 to 100 characters, not `.` or `..`, no `/`.
  func checkFolderName(_ name: J) throws {
    guard let text = name.string else { try invalid("validation/invalid-type", "name", name) }
    let trimmed = strip(text)
    if trimmed.isEmpty { try invalid("validation/too-small", "name", J(trimmed)) }
    if trimmed.count > 100 { try invalid("validation/too-big", "name", J(trimmed)) }
    if [".", ".."].contains(trimmed) { try invalid("validation/invalid-value", "name", J(trimmed), variant: "reserved") }
    if trimmed.contains("/") { try invalid("validation/invalid-value", "name", J(trimmed), variant: "slash") }
  }

  /// An upload's `folder` as the API reads it: a `path` of up to 10 folder names separated by
  /// slashes, sent instead of `folderId`.
  func checkUploadFolder(_ fields: J) throws {
    let folder = fields["folder"]
    if folder.isNull { return }
    if !folder.isObject { try invalid("validation/invalid-type", "folder", folder) }
    let sent = MockValidation.at(folder, "path")
    guard let path = sent?.string else { try invalid("validation/invalid-type", "folder.path", sent) }
    if folder.has("createIfMissing"), !folder["createIfMissing"].isBool {
      try invalid("validation/invalid-type", "folder.createIfMissing", folder["createIfMissing"])
    }
    let names = folderNames(path)
    if names.count > 10 || names.contains(where: { $0.isEmpty || $0.utf16.count > 100 || $0 == "." || $0 == ".." }) {
      try invalid("validation/invalid-value", "folder.path", sent)
    }
    if fields["folderId"].truthy { try fail(ErrorCodes.validationInvalidRequest, "Send either folderId or folder") }
  }

  /// The folder names in a path such as `users/123`, from the root down.
  func folderNames(_ path: String) -> [String] {
    path.split(separator: "/", omittingEmptySubsequences: false).map { strip(String($0)) }
  }

  /// Normalizes an input metadata object or legacy `[{ id, value }]` array into a plain object.
  func metadataEntriesObject(_ metadata: J?) -> J {
    guard let metadata else { return .object() }
    if metadata.isObject { return metadata.copy() }
    guard let items = metadata.array else { return .object() }
    let result = J.object()
    for item in items where item.isObject {
      if let id = item["id"].string {
        result[id] = item["value"].copy()
      }
    }
    return result
  }

  /// Like the API's schema (`ASSET_METADATA_MAP_SCHEMA`): `null`, a `{ [fieldId]: value }` object,
  /// or a legacy `[{ id, value }]` array of at most 100 entries and 16 KiB as JSON.
  func checkMetadata(_ metadata: J?) throws {
    guard let metadata, !metadata.isNull else { return }
    if let items = metadata.array {
      for (index, item) in items.enumerated() {
        guard item.isObject else { try invalid("validation/invalid-type", "metadata.\(index)", item) }
        let rawId = MockValidation.at(item, "id")
        guard let itemId = rawId?.string else { try invalid("validation/invalid-type", "metadata.\(index).id", rawId) }
        if itemId.isEmpty || itemId.count >= 200 {
          try invalid("validation/invalid-value", "metadata.\(index).id", rawId)
        }
        if !item.has("value") {
          try invalid("validation/invalid-value", "metadata.\(index).value", nil)
        }
      }
      if items.count > 100 || metadata.jsonData.count > Self.maxMetadataBytes {
        try invalid("validation/too-big", "metadata", metadata)
      }
      return
    }
    guard metadata.isObject else { try invalid("validation/invalid-value", "metadata", metadata) }
    if metadata.count > 100 || metadata.jsonData.count > Self.maxMetadataBytes {
      try invalid("validation/too-big", "metadata", metadata)
    }
  }

  /// Normalizes input metadata map or legacy item array into stored public metadata (`null` entries omitted).
  func cleanMetadata(_ metadata: J?) -> J {
    guard let metadata, metadata.isObject || metadata.isArray else { return .object() }
    return J(metadataEntriesObject(metadata).entries.filter { !$0.value.isNull }.map { ($0.key, $0.value.copy()) })
  }

  /// Checks metadata schema and validates values against any matching declared metadata field definitions.
  func assertValidMetadata(_ metadata: J?) throws {
    try checkMetadata(metadata)
    guard let metadata, metadata.isObject || metadata.isArray else { return }
    let fieldsById = Dictionary(uniqueKeysWithValues: metadataFields.items.compactMap { field in
      field["id"].string.map { ($0, field) }
    })
    guard !fieldsById.isEmpty else { return }
    var issues: [J] = []
    for (key, value) in cleanMetadata(metadata).entries {
      guard let field = fieldsById[key], let type = field["type"].string else { continue }
      let path = "metadata.\(key)"
      switch type {
      case "string":
        if !value.isString {
          issues.append(["path": J(path), "message": J("Expected a string for \(key)"), "code": "validation/invalid-type"])
        }
      case "number":
        if !value.isNumber || !(value.double?.isFinite ?? false) {
          issues.append(["path": J(path), "message": J("Expected a finite number for \(key)"), "code": "validation/invalid-type"])
        }
      case "boolean":
        if !value.isBool {
          issues.append(["path": J(path), "message": J("Expected a boolean for \(key)"), "code": "validation/invalid-type"])
        }
      case "date":
        if !value.isString {
          issues.append(["path": J(path), "message": J("Expected an ISO-8601 date string for \(key)"), "code": "validation/invalid-type"])
        } else if !isValidIsoDate(value.string ?? "") {
          issues.append(["path": J(path), "message": J("Expected a valid ISO-8601 date for \(key)"), "code": "validation/invalid-value"])
        }
      case "select":
        let allowed = field["allowedValues"].items
        if !value.isString {
          issues.append(["path": J(path), "message": J("Expected a string for \(key)"), "code": "validation/invalid-type"])
        } else if !allowed.contains(where: { $0.string == value.string }) {
          let names = allowed.compactMap(\.string).joined(separator: ", ")
          issues.append([
            "path": J(path), "message": J("Expected one of the allowed values for \(key): \(names)"), "code": "validation/invalid-value",
          ])
        }
      case "url":
        if !value.isString {
          issues.append(["path": J(path), "message": J("Expected a URL string for \(key)"), "code": "validation/invalid-type"])
        } else if !isValidHttpUrl(value.string ?? "") {
          issues.append(["path": J(path), "message": J("Expected an HTTP or HTTPS URL for \(key)"), "code": "validation/invalid-value"])
        }
      default:
        break
      }
    }
    guard !issues.isEmpty else { return }
    let message = issues.count == 1
      ? "\(issues[0]["path"].string ?? ""): \(issues[0]["message"].string ?? "")"
      : "The request has \(issues.count) problems; details.issues lists each."
    throw Failure(ErrorCodes.validationInvalidRequest, message, details: ["issues": J(issues)], status: 400)
  }

  private func isValidIsoDate(_ text: String) -> Bool {
    guard matches(text, #"\A\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\z"#, caseInsensitive: true) else {
      return false
    }
    let parts = text.prefix(10).split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3 else { return false }
    var components = DateComponents()
    components.calendar = Calendar(identifier: .gregorian)
    components.timeZone = TimeZone(secondsFromGMT: 0)
    components.year = parts[0]
    components.month = parts[1]
    components.day = parts[2]
    guard components.isValidDate else { return false }
    if text.count > 10 {
      let timeStart = text.index(text.startIndex, offsetBy: 11)
      let rest = String(text[timeStart...])
      let hms = rest.split(whereSeparator: { "Z+-.".contains($0) }).first.map(String.init) ?? ""
      let timeParts = hms.split(separator: ":").compactMap { Int($0) }
      guard timeParts.count >= 2, (0...23).contains(timeParts[0]), (0...59).contains(timeParts[1]),
        timeParts.count < 3 || (0...59).contains(timeParts[2])
      else { return false }
    }
    return true
  }

  private func isValidHttpUrl(_ text: String) -> Bool {
    guard let components = URLComponents(string: text),
      let scheme = components.scheme?.lowercased(),
      scheme == "http" || scheme == "https",
      let host = components.host, !host.isEmpty
    else { return false }
    return true
  }

  /// Like the API's schema, checked before the asset is looked up.
  func checkAssetBody(_ method: String, _ action: String?, _ json: J) throws {
    if method == "POST" && action == "review-requests" { return try checkReviewNote(json) }
    guard method == "PATCH" && action == nil else { return }
    try rejectUnknownKeys(json, "", Self.assetUpdateKeys)
    try assertValidMetadata(json.has("metadata") ? json["metadata"] : nil)
    if json.has("name") && json["name"].isNull { try invalid("validation/invalid-type", "name", J.null) }
    if json.has("altText") && !json["altText"].isNull && !json["altText"].isString {
      try invalid("validation/invalid-type", "altText", json["altText"])
    }
  }

  func checkReviewNote(_ json: J) throws {
    guard json.has("note") else { return }
    let note = json["note"]
    guard let text = note.string else { try invalid("validation/invalid-type", "note", note) }
    if strip(text).isEmpty { try invalid("validation/too-small", "note", note) }
    if strip(text).count > Self.maxDecisionNoteLength { try invalid("validation/too-big", "note", note) }
  }

  /// Like the API: an upload's metadata is checked, then its MIME type.
  func checkUpload(_ options: J) throws {
    try assertValidMetadata(options.has("metadata") ? options["metadata"] : nil)
    if options.has("altText") && !options["altText"].isNull && !options["altText"].isString {
      try invalid("validation/invalid-type", "altText", options["altText"])
    }
    guard let type = options["contentType"].string, !UploadMimeTypes.accepted(type) else { return }
    try fail(ErrorCodes.uploadUnsupportedType, "\(type) is not a valid upload file type", details: ["mimeType": J(type), "source": "calmlens"])
  }

  /// Like the API's query schema: an integer from 1 to `max`.
  func checkRange(_ value: J?, _ path: String, _ max: Int) throws -> Int {
    guard let value, wholeNumber(value), let number = value.double else { try invalid("validation/invalid-type", path, sentQuery(path, value)) }
    if number < 1 { try invalid("validation/too-small", path, value) }
    if number > Double(max) { try invalid("validation/too-big", path, value) }
    return Int(number)
  }

  /// A number zod's `int()` accepts.
  func wholeNumber(_ value: J?) -> Bool {
    guard let number = value?.double else { return false }
    return number.isFinite && number.rounded() == number
  }

  /// The text a query field was sent as, or `value` for a field the query didn't hold.
  func sentQuery(_ path: String, _ value: J?) -> J? { rawQuery[path].map { J($0) } ?? value }

  // MARK: Routing

  /// Splits a query string as a form decodes it, in order.
  static func decodeForm(_ text: String) -> [(String, String)] {
    func decode(_ part: Substring) -> String {
      let spaced = part.replacingOccurrences(of: "+", with: " ")
      return spaced.removingPercentEncoding ?? spaced
    }
    return text.split(separator: "&", omittingEmptySubsequences: true).map { pair in
      let pieces = pair.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
      return (decode(pieces[0]), pieces.count > 1 ? decode(pieces[1]) : "")
    }
  }

  func api(_ method: String, _ relative: String, _ headers: [String: String], _ body: Data?) throws -> HTTPResponse {
    let split = relative.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
    let path = String(split[0])
    let queryText = split.count > 1 ? String(split[1]) : ""
    let parts = path.split(separator: "/").map { segment in
      let spaced = segment.replacingOccurrences(of: "+", with: " ")
      return spaced.removingPercentEncoding ?? spaced
    }
    let pairs = Self.decodeForm(queryText)
    var raw: [String: String] = [:]
    for (key, value) in pairs { raw[key] = value }
    rawQuery = raw
    let query = J.object()
    for (key, _) in pairs where !query.has(key) { query[key] = queryValue(key, raw[key]!) }
    let contentType = header(headers, "Content-Type")
    let upload = header(headers, "X-CalmLens-Upload")
    // A raw upload's body is the file itself, whatever its type.
    let json = contentType == "application/json" && body != nil && upload == nil ? (J.parse(body!) ?? J.object()) : J.object()
    // HTTP stacks trim header values, so the API sees the key without surrounding whitespace.
    let key = header(headers, "Idempotency-Key").map { $0.trimmingCharacters(in: CharacterSet(charactersIn: " \t\r\n")) }
    let request = APIRequest(query: query, json: json, body: body, upload: upload, contentType: contentType)
    operation = MockValidation.operationFor(method, parts)
    let replayOnly = header(headers, "Idempotency-Replay-Only") == "true"
    // Like the API, every write runs under its key; reads ignore it.
    guard (key != nil || replayOnly) && !["GET", "HEAD"].contains(method) else { return try dispatch(method, parts, request) }
    guard let key, matches(key, Self.idempotencyKeyPattern) else { try fail(ErrorCodes.idempotencyInvalidKey) }
    return try idempotent(method, relative, parts, request, key, replayOnly: replayOnly)
  }

  /// Like the API: a successful response is saved and replayed for the same key and request; a
  /// failed one frees the key. An upload form counts by its options and query, not its file.
  func idempotent(_ method: String, _ relative: String, _ parts: [String], _ request: APIRequest, _ key: String, replayOnly: Bool) throws
    -> HTTPResponse
  {
    let form = request.upload != nil ? Self.uploadForm(request.body, request.contentType) : nil
    let fingerprint =
      form.map { [method, relative, "multipart/form-data", $0.options] }
      ?? [method, relative, request.contentType ?? "", sha256Hex(request.body ?? Data())]
    if replayOnly { try checkReplayOnly(parts, request, form != nil) }
    if let saved = state.idempotency[key] {
      if saved.fingerprint != fingerprint { try fail(ErrorCodes.idempotencyKeyReused) }
      if replayOnly { return currentUpload(saved) }
      var headers = saved.headers
      headers["idempotent-replayed"] = "true"
      headers["x-request-id"] = requestId()
      return HTTPResponse(status: saved.status, headers: headers, body: saved.body)
    }
    if replayOnly { return noUpload() }
    let response = try dispatch(method, parts, request)
    if (200..<300).contains(response.status) {
      state.idempotency[key] = SavedResponse(fingerprint: fingerprint, status: response.status, body: response.body, headers: response.headers)
    }
    return response
  }

  /// A first part's replay-only check sends the original options with an empty file.
  func checkReplayOnly(_ parts: [String], _ request: APIRequest, _ isForm: Bool) throws {
    let number = request.query["partNumber"]
    let first = number.int == 1 || number.string == "1"
    if request.upload == "part" && isForm && parts.last != "parts" && first { return }
    throw Failure(ErrorCodes.validationInvalidRequest, "A replay-only check must be an upload's first part")
  }

  /// A replay-only check's answer: the asset the saved response's upload started, as it is now.
  func currentUpload(_ saved: SavedResponse) -> HTTPResponse {
    guard let id = J.parse(saved.body)?["id"].string, state.assets.has(id) else { return noUpload() }
    return respond(200, state.assets[id].copy(), ["idempotent-replayed": "true"])
  }

  func noUpload() -> HTTPResponse { HTTPResponse(status: 204, headers: ["x-request-id": requestId()], body: Data()) }

  func header(_ headers: [String: String], _ name: String) -> String? {
    headers.first { $0.key.caseInsensitiveCompare(name) == .orderedSame }?.value
  }

  /// A query value as the API's schema reads it: numbers and booleans in the fields that take them,
  /// anything else as the text sent.
  func queryValue(_ key: String, _ value: String) -> J {
    guard Self.jsonQuery.contains(key), let parsed = J.parse(value), parsed.isNumber || parsed.isBool else { return J(value) }
    return parsed
  }

  func dispatch(_ method: String, _ parts: [String], _ request: APIRequest) throws -> HTTPResponse {
    let query = request.query
    let json = request.json
    switch parts.first {
    case "projects": return try project(method, parts, request)
    case "assets": return reply(try asset(method, parts, query, json, request.body))
    case "folders": return reply(try folder(method, parts, json))
    case "hash-lists": return reply(try hashList(method, parts, query, json))
    case "domains": return reply(try domain(method, parts, json))
    case "shared-pages": return reply(try sharedPage(method, parts, json))
    case "threads": return reply(try thread(method, parts, json))
    case "posts": return reply(try post(method, parts, json))
    case "policies": return reply(try policies(method, parts, query, json))
    case "lenses": return reply(try lens(method, parts, json))
    case "uploaders": return reply(try uploader(method, parts, json))
    default: try routeNotFound(method, parts)
    }
  }

  /// Whether `rest` is `pattern`, where nil matches any one segment.
  private func route(_ rest: [String], _ pattern: [String?]) -> Bool {
    rest.count == pattern.count && zip(rest, pattern).allSatisfy { $1 == nil || $0 == $1 }
  }

  func project(_ method: String, _ parts: [String], _ request: APIRequest) throws -> HTTPResponse {
    guard parts.count > 1, parts[1] == projectId else { try fail(ErrorCodes.apiKeyProjectMismatch) }
    let query = request.query
    let json = request.json
    let rest = Array(parts.dropFirst(2))
    let get = method == "GET"
    if get && route(rest, ["events"]) { return reply(try events(query)) }
    if method == "PUT" && route(rest, ["lenses"]) { return reply(try lenses(json.has("lenses") ? json["lenses"] : J.array())) }
    if get && route(rest, ["lenses"]) { return reply(try page(state.lenses.values, query, J(["lenses", projectId]).jsonText)) }
    if method == "POST" && route(rest, ["lenses"]) { return reply(try createLens(json)) }
    if get && route(rest, ["folders"]) { return reply(try folderPage(query)) }
    if method == "POST" && route(rest, ["folders"]) { return reply(try createFolder(json)) }
    if rest.first == "authors" || route(rest, ["domains"]) { return try projectPeople(method, parts, query, json) }
    if get && route(rest, ["shared-pages"]) { return reply(try listSharedPages(query)) }
    if method == "POST" && route(rest, ["shared-pages"]) { return try createSharedPage(json) }
    if method == "POST" && route(rest, ["discussion-imports"]) { return reply(try importDiscussions(projectId, json)) }
    if get && route(rest, ["threads"]) { return reply(try listThreads(projectId, query)) }
    if method == "POST" && route(rest, ["threads"]) { return respond(201, try createThread(projectId, json)) }
    if get && route(rest, ["posts"]) { return reply(try listPosts(projectId, query)) }
    if get && route(rest, ["hash-lists"]) { return reply(try page(projectHashLists(), query, J([projectId]).jsonText)) }
    if method == "POST" && route(rest, ["hash-lists"]) { return reply(try createHashList(json)) }
    if get && route(rest, ["policy"]) { return reply(showPolicy(try findPolicy(ensurePolicies()))) }
    if method == "PUT" && route(rest, ["policy"]) { return reply(showPolicy(try assignPolicy(json))) }
    if get && route(rest, ["assets"]) { return reply(try list(query)) }
    if get && route(rest, ["assets", "search"]) { return reply(try search(query)) }
    if get && route(rest, ["assets", "by-external-id", nil]) { return reply(try byExternalId(rest[2])) }
    if method == "POST" && route(rest, ["assets", "batch"]) { return reply(try batch(json)) }
    if method == "POST" && route(rest, ["assets"]) { return reply(try createUpload(request)) }
    return try configuration(method, parts, query, json)
  }

  /// A project's authors and custom domains.
  func projectPeople(_ method: String, _ parts: [String], _ query: J, _ json: J) throws -> HTTPResponse {
    let rest = Array(parts.dropFirst(2))
    if method == "GET" && route(rest, ["authors"]) { return reply(try listAuthors(query)) }
    if route(rest, ["authors", nil]) { return reply(try author(method, rest[1], json)) }
    if method == "GET" && route(rest, ["authors", nil, "signals"]) { return reply(try authorSignals(rest[1], query)) }
    if method == "GET" && route(rest, ["authors", nil, "export"]) { return reply(try exportAuthor(rest[1])) }
    // The mock keeps no pictures, so there is none to remove.
    if method == "DELETE" && route(rest, ["authors", nil, "avatar"]) { return reply(showAuthor(try findAuthor(rest[1]))) }
    if method == "PATCH" && route(rest, ["authors", nil, "profile"]) { return reply(try updateAuthorProfile(rest[1], json)) }
    // The mock keeps no comments sessions, so there is none to end.
    if method == "DELETE" && route(rest, ["authors", nil, "sessions"]) {
      _ = try findAuthor(rest[1])
      return reply(J.object())
    }
    if method == "GET" && route(rest, ["domains"]) { return reply(try listDomains(query)) }
    if method == "POST" && route(rest, ["domains"]) { return reply(try createDomain(json)) }
    try routeNotFound(method, parts)
  }
  /// `GET /projects/:projectId/assets/by-external-id/:externalId`.
  func byExternalId(_ externalId: String) throws -> J {
    guard let holder = externalIdHolder(externalId) else { try fail(ErrorCodes.assetNotFound) }
    return holder
  }

  /// The project's asset outside the trash, other than `exceptId`, that holds `externalId`.
  func externalIdHolder(_ externalId: String?, _ exceptId: String? = nil) -> J? {
    guard let externalId, !externalId.isEmpty else { return nil }
    return projectAssets().first { item in
      item["id"].string != exceptId && item["externalId"].string == externalId && !item["trashedAt"].truthy
    }
  }

  /// A project's uploaders, settings and metadata fields.
  func configuration(_ method: String, _ parts: [String], _ query: J, _ json: J) throws -> HTTPResponse {
    let rest = Array(parts.dropFirst(2))
    if method == "GET" && route(rest, ["uploaders"]) { return reply(try uploaderPage(query)) }
    if method == "POST" && route(rest, ["uploaders"]) { return respond(201, try createUploader(json)) }
    if method == "PUT" && route(rest, ["uploaders"]) { return reply(try ensureUploaders(json)) }
    if method == "GET" && route(rest, ["settings"]) { return reply(showProjectSettings()) }
    if method == "GET" && route(rest, ["usage"]) { return reply(try showProjectUsage(query)) }
    if method == "PUT" && route(rest, ["settings"]) { return reply(try replaceProjectSettings(json)) }
    if method == "PATCH" && route(rest, ["settings"]) { return reply(try updateProjectSettings(json)) }
    if method == "GET" && route(rest, ["metadata-fields"]) { return reply(showMetadataFields()) }
    if method == "POST" && route(rest, ["metadata-fields"]) { return respond(201, try createMetadataField(json)) }
    if method == "PUT" && route(rest, ["metadata-fields"]) { return reply(try ensureMetadataFields(json)) }
    if route(rest, ["metadata-fields", nil]) {
      switch method {
      case "GET": return reply(try getMetadataField(rest[1]))
      case "PATCH": return reply(try updateMetadataField(rest[1], json))
      case "DELETE": return reply(try deleteMetadataField(rest[1], query))
      default: break
      }
    }
    try routeNotFound(method, parts)
  }

  func projectAssets() -> [J] { state.assets.values.filter { $0["projectId"].string == projectId } }

  // MARK: Batches

  /// POST /projects/:id/assets/batch: checked as the API checks it, then run at once in request order.
  func batch(_ json: J) throws -> HTTPResponse {
    let ids = MockValidation.at(json, "assetIds")
    try checkBatchIds(ids)
    let operation = json["operation"].string
    guard let operation, Self.batchOperations.contains(operation) else {
      try invalid("validation/invalid-value", "operation", MockValidation.at(json, "operation"))
    }
    try checkBatchArguments(json)
    // Like the API's schema, each operation takes the one argument it needs and no other.
    let needed = Self.batchArguments[operation]
    if let needed, !json.has(needed) { try invalid("validation/invalid-value", needed) }
    for field in ["tags", "folderId", "visibility", "metadata"] where field != needed && json.has(field) {
      try invalid("validation/invalid-value", field, json[field])
    }
    if operation == "update-metadata" { try assertValidMetadata(json["metadata"]) }
    if operation == "move", let folderId = json["folderId"].string { try checkFolder(folderId) }
    // Only restoring and deleting for good see assets in the trash, and both need `assets:trash`.
    let includeTrashed = ["delete-permanently", "restore"].contains(operation)
    var items: [J] = []
    for id in unique(ids?.items.compactMap(\.string) ?? []) {
      let item = try findOwnAsset(id, includeTrashed: includeTrashed)
      if includeTrashed { try requireGrant("assets:trash", item["folderId"].string) }
      // A child is part of its parent's one decision: deleted and restored only with it.
      if ["delete", "delete-permanently", "restore"].contains(operation) && item["parentId"].truthy { try fail(ErrorCodes.assetChildNotDeletable) }
      if operation == "move" && item["parentId"].truthy { try fail(ErrorCodes.assetChildNotMovable) }
      items.append(item)
    }
    let batchId = createId("batch")
    for item in items { try batchApply(item, operation, json, batchId) }
    return respond(202, ["batchId": J(batchId), "status": "queued", "assetCount": J(items.count)])
  }

  /// A body's `assetIds`: one to `max` asset IDs.
  func checkBatchIds(_ ids: J?, max: Int = 500, path: String = "assetIds") throws {
    guard let ids, let items = ids.array else { try invalid("validation/invalid-type", path, ids) }
    if items.isEmpty { try invalid("validation/too-small", path, ids) }
    if items.count > max { try invalid("validation/too-big", path, ids) }
    for (index, id) in items.enumerated() {
      guard let text = id.string else { try invalid("validation/invalid-type", "\(path).\(index)", id) }
      if !matches(text, Self.assetIdPattern) { try invalid("validation/invalid-format", "\(path).\(index)", id) }
    }
  }

  func batchApply(_ item: J, _ operation: String, _ json: J, _ batchId: String) throws {
    switch operation {
    case "delete": _ = try deleteOrTrash(item, batchId)
    case "delete-permanently": _ = try deleteOrTrash(item, batchId, permanent: true)
    case "auto-tag": requestAutoTagging(item)
    // An asset whose externalId a live asset holds stays in the trash.
    case "restore":
      if item["trashedAt"].truthy && externalIdHolder(item["externalId"].string, item["id"].string) == nil { restoreTrashed(item, batchId) }
    case "remove-content": removeContent(item, batchId)
    // Its children move with it.
    case "move": moveWithChildren(item, json["folderId"].string)
    default:
      if let edited = batchEditedValues(item, operation, json) { touch(item.merge(edited)) }
    }
  }

  /// Checks a batch's `tags`, `folderId`, `visibility` and `metadata` as the API's schema does, when sent.
  func checkBatchArguments(_ json: J) throws {
    if json.has("tags") {
      let tags = json["tags"]
      guard let items = tags.array else { try invalid("validation/invalid-type", "tags", tags) }
      for (index, tag) in items.enumerated() {
        guard let text = tag.string else { try invalid("validation/invalid-type", "tags.\(index)", tag) }
        if strip(text).count >= 200 { try invalid("validation/invalid-value", "tags.\(index)", tag) }
      }
      if items.isEmpty { try invalid("validation/too-small", "tags", tags) }
      if items.count > 50 { try invalid("validation/too-big", "tags", tags) }
    }
    let folderId = json["folderId"]
    if !folderId.isNull {
      guard let text = folderId.string else { try invalid("validation/invalid-type", "folderId", folderId) }
      if !matches(text, #"\Afldr_[0-9A-Za-z]{20}\z"#) { try invalid("validation/invalid-format", "folderId", folderId) }
    }
    if json.has("visibility") {
      let visibility = json["visibility"]
      if !["public", "private"].contains(visibility.string ?? "\u{0}") {
        try invalid("validation/invalid-value", "visibility", visibility)
      }
    }
    guard json.has("metadata") else { return }
    let metadata = json["metadata"]
    if metadata.isNull { try invalid("validation/invalid-value", "metadata", metadata) }
    try checkMetadata(metadata)
    if metadataEntriesObject(metadata).isEmpty { try invalid("validation/too-small", "metadata", metadata) }
  }

  /// What a batch edit changes on an asset, as the API applies it, or nil when it changes nothing.
  func batchEditedValues(_ item: J, _ operation: String, _ json: J) -> J? {
    let tags = item["tags"].items.compactMap(\.string)
    switch operation {
    case "add-tags":
      let added = unique(tags + json["tags"].items.compactMap(\.string).map(strip))
      return added.count == tags.count ? nil : ["tags": J(added)]
    case "remove-tags":
      let removing = json["tags"].items.compactMap(\.string).map(strip)
      let kept = tags.filter { !removing.contains($0) }
      return kept.count == tags.count ? nil : ["tags": J(kept)]
    case "set-visibility":
      return item["visibility"] == json["visibility"] ? nil : ["visibility": json["visibility"]]
    case "update-metadata":
      let next = item["metadata"].isObject ? item["metadata"].copy() : J.object()
      for (key, value) in metadataEntriesObject(json["metadata"]).entries {
        if value.isNull { next.delete(key) } else { next[key] = value.copy() }
      }
      return next == item["metadata"] ? nil : ["metadata": next]
    default: return nil
    }
  }

  // MARK: Trash and versions

  /// `DELETE /assets/:assetId`, like the API.
  func deleteAsset(_ id: String, _ query: J) throws -> J {
    let raw = query["permanent"]
    if !(raw.isNull || raw.string == "true" || raw.string == "false") { try invalid("validation/invalid-type", "permanent", raw) }
    let permanent = raw.string == "true"
    let item = try findOwnAsset(id, includeTrashed: permanent)
    if item["parentId"].truthy { try fail(ErrorCodes.assetChildNotDeletable) }
    if permanent { try requireGrant("assets:trash", item["folderId"].string) }
    return ["asset": try deleteOrTrash(item, permanent: permanent) ?? .null]
  }

  /// Like the API (deleteOrTrashAsset): into the trash with its children, recording `asset.trashed`;
  /// or for good, recording `asset.deleted`. Returns the trashed asset, or nil once deleted.
  func deleteOrTrash(_ item: J, _ batchId: String? = nil, permanent: Bool = false) throws -> J? {
    if permanent || (showProjectSettings())["settings"]["trashRetentionDays"].double == 0 {
      deleteTree(item)
      unlinkDeletedVersion(item)
      lifecycleEvent("asset.deleted", item, batchId: batchId)
      return nil
    }
    setTrashedAt(item, now())
    lifecycleEvent("asset.trashed", item, batchId: batchId)
    return item
  }

  /// `POST /assets/:assetId/restore`.
  func restoreAsset(_ item: J) throws -> J {
    if !item["trashedAt"].truthy { try fail(ErrorCodes.assetNotTrashed) }
    if let holder = externalIdHolder(item["externalId"].string, item["id"].string) {
      try fail(ErrorCodes.assetExternalIdTaken, details: ["assetId": holder["id"]])
    }
    return restoreTrashed(item)
  }

  @discardableResult
  func restoreTrashed(_ item: J, _ batchId: String? = nil) -> J {
    setTrashedAt(item, nil)
    lifecycleEvent("asset.restored", item, batchId: batchId)
    return item
  }

  /// Sets `trashedAt` on the asset and its child assets.
  func setTrashedAt(_ item: J, _ trashedAt: Int?) {
    let now = self.now()
    for id in treeIds(item) { state.assets[id].merge([("trashedAt", J(trashedAt)), ("updatedAt", J(now))]) }
  }

  /// Files the asset and every asset extracted from it in `folderId`.
  @discardableResult
  func moveWithChildren(_ item: J, _ folderId: String?) -> J {
    let now = self.now()
    for id in treeIds(item) { state.assets[id].merge([("folderId", J(folderId)), ("updatedAt", J(now))]) }
    return item
  }

  /// The IDs of an asset and its descendants.
  func treeIds(_ item: J) -> [String] {
    var ids = [item["id"].string ?? ""]
    while true {
      let added = projectAssets().filter { other in
        other["parentId"].string.map { ids.contains($0) } == true && !ids.contains(other["id"].string ?? "")
      }
      if added.isEmpty { return ids }
      ids += added.compactMap { $0["id"].string }
    }
  }

  /// Deletes an asset, its stored child assets and their content.
  func deleteTree(_ item: J) {
    for id in treeIds(item) {
      state.assets.delete(id)
      state.content[id] = nil
      processingOptions.delete(id)
      forgetReports(id)
    }
  }

  /// The asset an upload with `returnExisting` returns instead of being stored, if there is one.
  /// `whole` is false for a multipart part or a bundle, which can't ask for it.
  func findExistingAsset(_ options: J, whole: Bool = true) throws -> J? {
    let returnExisting = options["returnExisting"]
    if !(returnExisting.isNull || returnExisting.isBool) { try invalid("validation/invalid-type", "returnExisting", returnExisting) }
    // A bundle's sub-asset is refused for it by `checkBundleSubAsset`.
    if returnExisting.bool != true || options["parentId"].truthy { return nil }
    let externalId = options["externalId"].string ?? ""
    if externalId.isEmpty || options["overwrite"].truthy || !whole {
      try fail(
        ErrorCodes.validationInvalidRequest, "returnExisting needs an externalId, and one whole upload that isn't an overwrite",
        details: ["field": "returnExisting"])
    }
    return externalIdHolder(externalId)
  }

  /// The `externalId` and `versionExternalId` an upload is stored with (resolveOverwriteExternalId).
  func resolveOverwriteExternalId(_ options: J) throws -> (String?, String?) {
    let externalId = options["externalId"].string
    let overwrite = options["overwrite"]
    if !(overwrite.isNull || overwrite.isBool) { try invalid("validation/invalid-type", "overwrite", overwrite) }
    if overwrite.bool == true && externalId == nil {
      try fail(ErrorCodes.validationInvalidRequest, "overwrite needs the externalId of the asset to replace", details: ["field": "overwrite"])
    }
    guard let externalId else { return (nil, nil) }
    guard let holder = externalIdHolder(externalId) else { return (externalId, nil) }
    if overwrite.bool != true { try duplicateExternalId(holder) }
    return (nil, externalId)
  }

  /// Like the API (settleAssetVersion): an overwrite upload still claiming its external ID takes it
  /// over once it is approved.
  @discardableResult
  func settleVersion(_ item: J) -> J {
    let moderation = item["classification"]["moderation"]
    let claiming =
      item["versionExternalId"].truthy && !item["externalId"].truthy && !item["previousAssetId"].truthy && !item["replacedByAssetId"].truthy
      && !item["parentId"].truthy && !item["trashedAt"].truthy
    let approved =
      ["allowed", "limited"].contains(moderation["decision"].string ?? "")
      && !requirementUnmet(item)
      && !["held", "uncertain"].contains(moderation["pendingReview"]["reason"].string ?? "")
    guard claiming && approved && item["content"]["status"].string != "removed" else { return item }
    let externalId = item["versionExternalId"]
    let now = self.now()
    let previous = externalIdHolder(externalId.string, item["id"].string)
    if let previous {
      // Recorded first, so the event's resource still names the external ID it gives up.
      lifecycleEvent("asset.replaced", previous, actor: Self.automatedActor, replacedBy: item["id"].string)
      previous.merge([("externalId", .null), ("versionExternalId", externalId), ("replacedByAssetId", item["id"]), ("updatedAt", J(now))])
    }
    return item.merge([("externalId", externalId), ("previousAssetId", previous?["id"] ?? .null), ("updatedAt", J(now))])
  }

  /// `POST /assets/:assetId/rollback` (rollbackAssetVersion).
  func rollbackVersion(_ item: J) throws -> J {
    if item["externalId"].truthy && !item["replacedByAssetId"].truthy { return item }
    let externalId = item["versionExternalId"]
    if !(item["replacedByAssetId"].truthy && externalId.truthy) { try notRestorable("not-a-version") }
    if item["content"]["status"].string == "removed" { try notRestorable("content-removed") }
    let moderation = item["classification"]["moderation"]
    let approved =
      ["allowed", "limited"].contains(moderation["decision"].string ?? "")
      && !requirementUnmet(item)
      && !["held", "uncertain"].contains(moderation["pendingReview"]["reason"].string ?? "")
    if !approved { try notRestorable("not-approved") }
    let now = self.now()
    var holder: J?
    var seen = [item["id"].string ?? ""]
    var newer = ownStored(item["replacedByAssetId"].string ?? "")
    while let current = newer, !seen.contains(current["id"].string ?? "") {
      seen.append(current["id"].string ?? "")
      if current["externalId"] == externalId && !current["trashedAt"].truthy { holder = current }
      let following = current["replacedByAssetId"].string
      current.merge([("externalId", .null), ("versionExternalId", .null), ("previousAssetId", .null), ("replacedByAssetId", .null), ("updatedAt", J(now))])
      newer = following.flatMap { ownStored($0) }
    }
    item.merge([("externalId", externalId), ("versionExternalId", .null), ("replacedByAssetId", .null), ("updatedAt", J(now))])
    if let holder { lifecycleEvent("asset.replaced", holder, replacedBy: item["id"].string) }
    return item
  }

  /// `asset/version-not-restorable`, with why in `details.reason`.
  func notRestorable(_ reason: String) throws -> Never {
    try fail(ErrorCodes.assetVersionNotRestorable, details: ["reason": J(reason)])
  }

  /// Keeps a version chain whole when a version is deleted for good.
  func unlinkDeletedVersion(_ item: J) {
    let now = self.now()
    if let older = item["previousAssetId"].string.flatMap({ ownStored($0) }) {
      older.merge([("replacedByAssetId", item["replacedByAssetId"]), ("updatedAt", J(now))])
    }
    if let newer = item["replacedByAssetId"].string.flatMap({ ownStored($0) }) {
      newer.merge([("previousAssetId", item["previousAssetId"]), ("updatedAt", J(now))])
    }
  }

  /// `GET /assets/:assetId/versions` (listAssetVersions): newest first.
  func listVersions(_ item: J, _ query: J) throws -> J {
    let size =
      query.has("pageSize") ? try checkRange(J(MockJsNumber.read(sentQuery("pageSize", .null))), "pageSize", 100) : Self.defaultPageSize
    func inProject(_ id: J) -> J? { id.string.flatMap { ownAsset($0) } }
    var next: J?
    if query["cursor"].truthy {
      next = inProject(query["cursor"])
    } else {
      next = item
      var seen = [item["id"].string ?? ""]
      var newer = inProject(item["replacedByAssetId"])
      while let current = newer, !seen.contains(current["id"].string ?? "") {
        seen.append(current["id"].string ?? "")
        next = current
        newer = inProject(current["replacedByAssetId"])
      }
    }
    var items: [J] = []
    var seen: [String] = []
    while let current = next, items.count < size, !seen.contains(current["id"].string ?? "") {
      seen.append(current["id"].string ?? "")
      items.append(current)
      next = inProject(current["previousAssetId"])
    }
    let cursor = next.flatMap { seen.contains($0["id"].string ?? "") ? nil : $0["id"].string }
    return ["items": J(items), "nextCursor": J(cursor), "hasMore": J(cursor != nil)]
  }

  // MARK: Lists

  /// Like the API (listedAssetCondition): the trash is left out unless `trashed=true` lists only
  /// it, and previous versions are never listed.
  func list(_ query: J) throws -> J {
    let raw = query["trashed"]
    if !(raw.isNull || raw.string == "true" || raw.string == "false") { try invalid("validation/invalid-type", "trashed", raw) }
    let trashed = raw.string == "true"
    if trashed && !grants.isEmpty && !grants.items.contains(where: { $0["actions"].items.contains { $0.string == "assets:trash" } }) {
      try fail(ErrorCodes.authPermissionDenied, details: ["permission": "assets:trash"])
    }
    // Like the API: the query schema is checked before the filter.
    _ = try pageQuery(query)
    let acceptedTypes = try acceptedTypes(query)
    let uploaderId = query["uploaderId"].string
    let listed = projectAssets().filter { item in
      item["trashedAt"].truthy == trashed && !item["replacedByAssetId"].truthy && fromUploader(item, query)
        && isAccepted(item, acceptedTypes) && (!trashed || grants.isEmpty || permits("assets:trash", item["folderId"].string))
    }
    let scope = J([J(projectId), query["filter"], J(trashed), J(uploaderId), query["accept"]]).jsonText
    return try page(try RSQL.filter(listed, query["filter"].string), query, scope)
  }

  func fromUploader(_ item: J, _ query: J) -> Bool {
    let uploaderId = query["uploaderId"].string
    return (uploaderId == nil || item["uploaderId"].string == uploaderId)
  }

  /// Like the API: one keyset page of a parent's child folders, optionally matching `search`, and
  /// the ancestors of the parent and the listed folders.
  func folderPage(_ query: J) throws -> J {
    let parentId = query["parentId"].string
    let search = query["search"].string
    let found = projectFolders().filter { folder in
      folder["parentId"].string == parentId && (search == nil || (folder["name"].string ?? "").lowercased().contains(search!.lowercased()))
    }
    let scope = J([J(projectId), J(parentId), J(search)]).jsonText
    let result = try page(found, query, scope, fields: ["name", "createdAt"], max: 1, default: ["field": "name", "direction": "asc"])
    let listed = result["items"].items
    var ids = unique(([parentId] + listed.map { $0["id"].string }).compactMap { $0 })
    var queue = ids
    while let next = queue.popLast() {
      if let parent = state.folders[next]["parentId"].string, !ids.contains(parent) {
        ids.append(parent)
        queue.append(parent)
      }
    }
    let listedIds = Set(listed.compactMap { $0["id"].string })
    return result.merging([
      ("ancestors", J(projectFolders().filter { ids.contains($0["id"].string ?? "") && !listedIds.contains($0["id"].string ?? "") }))
    ])
  }

  func projectFolders() -> [J] { state.folders.values.filter { $0["projectId"].string == projectId } }

  // MARK: Events

  /// Like the API: without a cursor, no events and a `nextCursor` for now; with one, up to
  /// `pageSize` events added since, oldest first, of the `types` and `assetId` asked for; with
  /// `since`, from the first event created then or later.
  func events(_ query: J) throws -> J {
    let size = try checkRange(query.has("pageSize") ? query["pageSize"] : J(Self.defaultPageSize), "pageSize", Self.maxPageSize)
    var types: [String] = []
    if query.has("types") {
      let text = query["types"].string ?? query["types"].jsonText
      types = text.components(separatedBy: ",")
    }
    if types.count > Self.maxEventTypes { try invalid("validation/too-big", "types", J(types)) }
    for (index, type) in types.enumerated() where !matches(type, Self.eventTypePattern) {
      try invalid("validation/invalid-value", "types.\(index)", J(type))
    }
    let assetId = query["assetId"].string
    if let assetId, !matches(assetId, Self.assetIdPattern) { try invalid("validation/invalid-format", "assetId", J(assetId)) }
    let filter = Data(J([J(unique(types).sorted()), J(assetId)]).jsonText.utf8).base64EncodedString()
    func matchesEvent(_ event: J) -> Bool {
      (types.isEmpty || types.contains(event["type"].string ?? "")) && (assetId == nil || event["resource"]["id"].string == assetId)
    }
    let feed = state.events.items
    let position = try feedStart(query, filter)
    var taken: [J] = []
    var following = position
    while following < feed.count && taken.count < size {
      let event = feed[following]
      following += 1
      if matchesEvent(event) { taken.append(event) }
    }
    return [
      "items": J(taken), "nextCursor": J("mock_\(following)~\(filter)"), "hasMore": J(feed.dropFirst(following).contains(where: matchesEvent)),
      "excludedTypes": J.array(),
    ]
  }

  /// Where an events page starts: `0` when neither `cursor` nor `since` is sent.
  func feedStart(_ query: J, _ filter: String) throws -> Int {
    let feed = state.events.items
    if query.has("since") {
      let since = query["since"]
      guard wholeNumber(since), let value = since.double else { try invalid("validation/invalid-type", "since", sentQuery("since", since)) }
      if value < 0 { try invalid("validation/too-small", "since", since) }
      if query["cursor"].truthy { try invalid("validation/invalid-value", "since", since) }
      return feed.firstIndex { ($0["createdAt"].double ?? 0) >= value } ?? feed.count
    }
    guard let cursor = query["cursor"].string ?? (query["cursor"].isNull ? nil : query["cursor"].jsonText) else { return 0 }
    let match = firstMatch(cursor, #"\Amock_(\d+)~(.*)\z"#)
    let position = match.flatMap { $0[2] == filter ? Int($0[1] ?? "") : nil }
    guard let position, position <= feed.count else { try fail(ErrorCodes.cursorInvalid) }
    return position
  }

  // MARK: Lenses

  /// Saves lenses in order, like the API: a new identifier creates a lens, an unchanged definition
  /// returns the stored lens and a changed one updates it in place.
  func lenses(_ definitions: J) throws -> J {
    for (index, definition) in definitions.items.enumerated() {
      try checkLensTransform(definition["transform"], "lenses.\(index).transform")
    }
    return ["lenses": J(definitions.items.map { saveLens($0) })]
  }

  /// Like the API, a lens's transform must be one the CDN can draw: each refused option is a
  /// `validation/invalid-value` issue under `path`.
  func checkLensTransform(_ transform: J, _ path: String) throws {
    let issues: [J] = TransformDrawing.issues(transform).map { field, message in
      ["path": J("\(path).\(field)"), "message": J(message), "code": "validation/invalid-value"]
    }
    guard let first = issues.first else { return }
    throw Failure(
      ErrorCodes.validationInvalidRequest, "\(first["path"].string ?? ""): \(first["message"].string ?? "")", details: ["issues": J(issues)],
      status: 400)
  }

  func saveLens(_ definition: J) -> J {
    let identifier = definition["identifier"].string ?? ""
    guard state.lenses.has(identifier) else { return newLens(definition) }
    let old = state.lenses[identifier]
    // Left out, the lens keeps its `renderOnUpload`.
    let given = activeByDefault(definition)
    let definition = given["renderOnUpload"].isNull ? given.merging([("renderOnUpload", old["renderOnUpload"])]) : given
    let same =
      ["name", "type", "active", "renderOnUpload"].allSatisfy { old[$0] == definition[$0] } && old["description"] == definition["description"]
      && canonical(old["transform"]) == canonical(definition["transform"])
    if same { return old }
    let updated = old.merging(definition).merge([("updatedAt", J(now()))])
    state.lenses[identifier] = updated
    return updated
  }

  func newLens(_ definition: J) -> J {
    let now = self.now()
    let lens: J = ["id": J(createId("lens")), "projectId": J(projectId), "renderOnUpload": false]
    lens.merge(activeByDefault(definition)).merge([("createdAt", J(now)), ("updatedAt", J(now))])
    state.lenses[definition["identifier"].string ?? ""] = lens
    return lens
  }

  /// Like the API, a lens is served unless its definition says otherwise.
  func activeByDefault(_ definition: J) -> J {
    definition["active"].isNull ? definition.merging([("active", true)]) : definition
  }

  /// POST /projects/:id/lenses: like the API, the identifier must be new to the project.
  func createLens(_ json: J) throws -> HTTPResponse {
    guard let identifier = json["identifier"].string else {
      try invalid("validation/invalid-type", "identifier", MockValidation.at(json, "identifier"))
    }
    if identifier.isEmpty { try invalid("validation/too-small", "identifier", J(identifier)) }
    if state.lenses.has(identifier) { try fail(ErrorCodes.lensIdentifierTaken, details: ["identifier": J(identifier)]) }
    try checkLensTransform(json["transform"], "transform")
    // Like the API, a new lens is 201 Created.
    return respond(201, newLens(json).copy())
  }
}
