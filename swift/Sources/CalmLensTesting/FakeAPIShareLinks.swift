import CalmLensServer
import Foundation

// Share links, like ShareLinks.ts. They live in memory; the mock serves no share pages, so a
// link's `url` has the API's shape and opens nothing.
extension FakeAPI {
  static let shareLinksMaxPerProject = 1000
  static let shareLinkMaxAssets = 100
  /// How long a link opens without an `expiresAt`.
  static let shareLinkDefaultLifetimeMs = 7 * 24 * 60 * 60_000
  static let shareLinkMaxDownloadLimit = 1_000_000
  static let shareLinkUpdateKeys = ["title", "message", "allowDownload", "maxDownloads", "notifyCreator", "excludeAiSafetyFlagged", "password", "expiresAt"]
  static let shareLinkCreateKeys = ["folderId", "includeSubfolders", "assetIds"] + shareLinkUpdateKeys

  func findShareLink(_ shareLinkId: String) throws -> J {
    let link = state.shareLinks[shareLinkId]
    if link.isNull { try fail(ErrorCodes.shareLinkNotFound) }
    return link
  }

  /// A stored link with its status now.
  func showShareLink(_ link: J) -> J {
    let shown = link.copy()
    let expired = link["expiresAt"].double.map { $0 <= Double(now()) } ?? false
    shown["status"] = J(expired ? "expired" : "active")
    return shown
  }

  private func checkShareFlag(_ json: J, _ key: String) throws {
    if json.has(key) && !boolean(json[key]) { try invalid("validation/invalid-type", key, json[key]) }
  }

  private func checkShareFolderId(_ folderId: J) throws -> String {
    guard let id = folderId.string else { try invalid("validation/invalid-type", "folderId", folderId) }
    if !matches(id, #"\Afldr_[0-9A-Za-z]{20}\z"#) { try invalid("validation/invalid-format", "folderId", folderId) }
    return id
  }

  private func checkSharePassword(_ password: J) throws {
    guard let text = password.string else { try invalid("validation/invalid-type", "password", password) }
    if jsLength(text) < 6 { try invalid("validation/too-small", "password", password) }
    if jsLength(text) > 128 { try invalid("validation/too-big", "password", password) }
  }

  /// Checks the settings a new link and an update share, and returns what to store. Only an
  /// update takes null for the text and password.
  private func checkShareLinkSettings(_ json: J, nullable: Bool) throws -> J {
    let settings = J.object()
    for (key, max) in [("title", 120), ("message", 1000)] where json.has(key) {
      settings[key] = nullable && json[key].isNull ? .null : J(try checkText(json[key], key, 1, max))
    }
    try checkShareFlag(json, "allowDownload")
    if json.has("allowDownload") { settings["allowDownload"] = json["allowDownload"].copy() }
    if json.has("maxDownloads") {
      let limit = json["maxDownloads"]
      settings["maxDownloads"] = limit.isNull ? .null : J(try checkInteger(limit, "maxDownloads", 1, FakeAPI.shareLinkMaxDownloadLimit))
    }
    // Checked but not kept: an API key has nobody to email.
    try checkShareFlag(json, "notifyCreator")
    try checkShareFlag(json, "excludeAiSafetyFlagged")
    if json.has("excludeAiSafetyFlagged") {
      settings["excludeAiSafetyFlagged"] = json["excludeAiSafetyFlagged"].copy()
    }
    if json.has("password") {
      let password = json["password"]
      if !(nullable && password.isNull) { try checkSharePassword(password) }
      settings["passwordProtected"] = J(!password.isNull)
    }
    if json.has("expiresAt") {
      let expiresAt = json["expiresAt"]
      settings["expiresAt"] = expiresAt.isNull ? .null : J(try checkInteger(expiresAt, "expiresAt", 1, 9_007_199_254_740_991))
    }
    return settings
  }

  private func requireFutureExpiry(_ settings: J) throws {
    if let expiresAt = settings["expiresAt"].double, expiresAt <= Double(now()) { try fail(ErrorCodes.shareLinkExpiryInvalid) }
  }

  /// `GET /projects/:projectId/share-links`: newest first, or only a folder's with `folderId`.
  func listShareLinks(_ query: J) throws -> J {
    try checkListQuery(query, ["folderId"])
    let folderId = query.has("folderId") ? try checkShareFolderId(query["folderId"]) : nil
    if let folderId { _ = try checkFolder(folderId) }
    let links = state.shareLinks.values.filter { folderId == nil || $0["folderId"].string == folderId }
    return try page(links.map(showShareLink), query, "share-links:\(projectId):\(folderId ?? "")")
  }

  /// Whether the asset can be shared: it exists outside the trash, and isn't a child, which is
  /// shared with its parent.
  private func canShareAsset(_ assetId: String) -> Bool {
    let asset = state.assets[assetId]
    return !asset.isNull && asset["projectId"].string == projectId && !asset["trashedAt"].truthy && !asset["parentId"].truthy
  }

  /// `POST /projects/:projectId/share-links`: shares one of the project's folders, or up to 100 of
  /// its assets, for seven days unless `expiresAt` says otherwise.
  func createShareLink(_ json: J) throws -> HTTPResponse {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    try rejectUnknownKeys(json, "", FakeAPI.shareLinkCreateKeys)
    let folderId = json.has("folderId") ? try checkShareFolderId(json["folderId"]) : nil
    try checkShareFlag(json, "includeSubfolders")
    if json.has("assetIds") { try checkBatchIds(json["assetIds"], max: FakeAPI.shareLinkMaxAssets) }
    let assetIds = json.has("assetIds") ? unique(json["assetIds"].items.compactMap(\.string)) : nil
    let settings = try checkShareLinkSettings(json, nullable: false)
    if (folderId == nil) == (assetIds == nil) { try invalid("validation/invalid-value", "", json) }
    if let folderId { _ = try checkFolder(folderId) }
    let missing = (assetIds ?? []).filter { !canShareAsset($0) }
    if !missing.isEmpty { try fail(ErrorCodes.assetNotFound, details: J([("assetIds", J(missing.map { J($0) }))])) }
    try requireFutureExpiry(settings)
    if state.shareLinks.values.count >= FakeAPI.shareLinksMaxPerProject {
      try fail(ErrorCodes.shareLinkLimitReached, details: J([("limit", J(FakeAPI.shareLinksMaxPerProject))]))
    }
    let time = now()
    let id = createId("shr")
    let includeSubfolders = folderId != nil && (json["includeSubfolders"].bool ?? true)
    let link = J([
      ("id", J(id)), ("projectId", J(projectId)), ("url", J("https://mock.calmlens.page/\(id.dropFirst(4))")),
      ("title", .null), ("message", .null), ("folderId", folderId.map { J($0) } ?? .null),
      ("includeSubfolders", J(includeSubfolders)),
      ("assetIds", assetIds.map { ids in J(ids.map { J($0) }) } ?? .null),
      ("allowDownload", J(true)), ("maxDownloads", .null), ("notifyCreator", J(false)),
      ("excludeAiSafetyFlagged", J(false)),
      ("viewCount", J(0)), ("downloadCount", J(0)), ("lastViewedAt", .null), ("passwordProtected", J(false)),
      ("expiresAt", J(time + FakeAPI.shareLinkDefaultLifetimeMs)), ("createdAt", J(time)), ("updatedAt", J(time)),
    ])
    for key in settings.keys { link[key] = settings[key] }
    state.shareLinks[id] = link
    return respond(201, showShareLink(link))
  }

  func shareLink(_ method: String, _ parts: [String], _ json: J) throws -> J {
    let shareLinkId = parts.count > 1 ? parts[1] : ""
    switch (method, Array(parts.dropFirst(2))) {
    case ("GET", []): return showShareLink(try findShareLink(shareLinkId))
    case ("PATCH", []): return try updateShareLink(shareLinkId, json)
    case ("DELETE", []):
      _ = try findShareLink(shareLinkId)
      state.shareLinks.delete(shareLinkId)
      return J.object()
    default: try routeNotFound(method, parts)
    }
  }

  /// `PATCH /share-links/:shareLinkId`: changes only what the body holds.
  private func updateShareLink(_ shareLinkId: String, _ json: J) throws -> J {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    try rejectUnknownKeys(json, "", FakeAPI.shareLinkUpdateKeys)
    let settings = try checkShareLinkSettings(json, nullable: true)
    let link = try findShareLink(shareLinkId)
    try requireFutureExpiry(settings)
    for key in settings.keys { link[key] = settings[key] }
    link["updatedAt"] = J(now())
    return showShareLink(link)
  }
}
