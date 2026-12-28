import CalmLensServer
import Foundation

// Shared pages, like SharedPages.ts. They live in memory; the mock serves none of them, so a page's
// `url` has the API's shape and opens nothing, and no files arrive through it.
extension FakeAPI {
  // The API's limits (SharedPage.ts).
  static let sharedPagesMaxPerProject = 1000
  static let sharedPageMaxSections = 12
  static let sharedPageSectionMaxAssets = 100
  static let sharedPageMaxAllowedEmails = 500
  static let sharedPageMaxDownloadLimit = 1_000_000
  /// How long a page opens without an `expiresAt`.
  static let sharedPageDefaultLifetimeMs = 7 * 24 * 60 * 60_000
  static let sharedPageKeys = [
    "sections", "collect", "title", "message", "slug", "coverAssetId", "allowDownload", "maxDownloads", "notifyCreator",
    "excludeAiSafetyFlagged", "allowedEmails", "allowAccessRequests", "password", "expiresAt",
  ]
  /// The settings that take null, and those that take it only on an update.
  static let sharedPageNullableKeys = ["collect", "maxDownloads", "allowedEmails", "expiresAt"]
  static let sharedPageClearableKeys = ["title", "message", "slug", "coverAssetId", "password"]
  /// Paths a page's host uses for something else.
  static let sharedPageReservedSlugs = ["share-assets", "favicon", "robots", "sitemap", "well-known"]
  static let sharedPageFolderIdPattern = #"\Afldr_[0-9A-Za-z]{20}\z"#
  /// An address, or `@example.com` for everyone at a domain.
  static let sharedPageEmailPattern = #"\A[^\s@,;<>"]*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\z"#

  func findSharedPage(_ sharedPageId: String) throws -> J {
    let page = state.sharedPages[sharedPageId]
    if page.isNull { try fail(ErrorCodes.sharedPageNotFound) }
    return page
  }

  /// A stored page with its address and status now.
  func showSharedPage(_ page: J) -> J {
    let shown = page.copy()
    let expired = page["expiresAt"].double.map { $0 <= Double(now()) } ?? false
    shown["url"] = J("https://mock.calmlens.page/\(page["slug"].string ?? String((page["id"].string ?? "").dropFirst(4)))")
    shown["status"] = J(expired ? "expired" : "active")
    return shown
  }

  /// Checks an on or off member of the object at `parent`, which is empty for the whole body.
  func checkFlag(_ json: J, _ key: String, _ parent: String = "") throws {
    if json.has(key) && !boolean(json[key]) { try invalid("validation/invalid-type", parent + key, json[key]) }
  }

  private func checkShareId(_ value: J, _ pattern: String, _ path: String) throws {
    guard let id = value.string else { try invalid("validation/invalid-type", path, value) }
    if !matches(id, pattern) { try invalid("validation/invalid-format", path, value) }
  }

  private func checkShareList(_ value: J, _ path: String, _ max: Int) throws -> [J] {
    guard let list = value.array else { try invalid("validation/invalid-type", path, value) }
    if list.count > max { try invalid("validation/too-big", path, value) }
    return list
  }

  /// A section, which shows a folder or assets, never both or neither.
  private func checkShareSection(_ value: J, _ path: String) throws -> J {
    let section = try checkObject(value, path)
    let (folderId, assetIds) = (section["folderId"], section["assetIds"])
    let title = section["title"].isNull ? nil : try checkText(section["title"], "\(path).title", 1, 120)
    if !folderId.isNull { try checkShareId(folderId, Self.sharedPageFolderIdPattern, "\(path).folderId") }
    try checkFlag(section, "includeSubfolders", "\(path).")
    if !assetIds.isNull { try checkBatchIds(assetIds, max: Self.sharedPageSectionMaxAssets, path: "\(path).assetIds") }
    try rejectUnknownKeys(section, path, ["title", "folderId", "includeSubfolders", "assetIds"])
    if folderId.isNull == assetIds.isNull { try invalid("validation/invalid-value", path, section) }
    return J([
      ("title", J(title)), ("folderId", folderId.copy()),
      ("includeSubfolders", J(!folderId.isNull && (section["includeSubfolders"].bool ?? true))),
      ("assetIds", assetIds.isNull ? .null : J(unique(assetIds.items.compactMap(\.string)))),
    ])
  }

  private func checkShareCollection(_ value: J) throws -> J {
    let collect = try checkObject(value, "collect")
    if !collect["folderId"].isNull { try checkShareId(collect["folderId"], Self.sharedPageFolderIdPattern, "collect.folderId") }
    try rejectUnknownKeys(collect, "collect", ["folderId"])
    return J([("folderId", collect["folderId"].copy())])
  }

  /// A readable address: words joined by hyphens, never one that could be a page's random address.
  private func checkShareSlug(_ value: J) throws -> J {
    guard let text = value.string else { try invalid("validation/invalid-type", "slug", value) }
    let slug = strip(text).lowercased()
    let words = matches(slug, #"\A[a-z0-9]+(?:-[a-z0-9]+)*\z"#) && !matches(slug, #"\A[0-9A-Za-z]{22}\z"#)
    if !words || !(3...60).contains(jsLength(slug)) || Self.sharedPageReservedSlugs.contains(slug) {
      try invalid("validation/invalid-value", "slug", J(slug))
    }
    return J(slug)
  }

  /// Who may open a page, each once.
  private func checkShareEmails(_ value: J) throws -> J {
    var emails: [String] = []
    for (index, item) in try checkShareList(value, "allowedEmails", Self.sharedPageMaxAllowedEmails).enumerated() {
      let path = "allowedEmails.\(index)"
      guard let text = item.string else { try invalid("validation/invalid-type", path, item) }
      let email = strip(text).lowercased()
      if jsLength(email) > 254 || !matches(email, Self.sharedPageEmailPattern) { try invalid("validation/invalid-value", path, J(email)) }
      emails.append(email)
    }
    return J(unique(emails))
  }

  private func checkSharePassword(_ password: J) throws {
    guard let text = password.string else { try invalid("validation/invalid-type", "password", password) }
    if jsLength(text) < 6 { try invalid("validation/too-small", "password", password) }
    if jsLength(text) > 128 { try invalid("validation/too-big", "password", password) }
  }

  private func checkSharedPageField(_ json: J, _ key: String) throws -> J {
    let value = json[key]
    switch key {
    case "sections":
      return J(try checkShareList(value, key, Self.sharedPageMaxSections).enumerated().map { try checkShareSection($1, "sections.\($0)") })
    case "collect": return try checkShareCollection(value)
    case "title": return J(try checkText(value, key, 1, 120))
    case "message": return J(try checkText(value, key, 1, 1000))
    case "slug": return try checkShareSlug(value)
    case "allowedEmails": return try checkShareEmails(value)
    case "maxDownloads": return J(try checkInteger(value, key, 1, Self.sharedPageMaxDownloadLimit))
    case "expiresAt": return J(try checkInteger(value, key, 1, 9_007_199_254_740_991))
    case "coverAssetId": try checkShareId(value, Self.assetIdPattern, key)
    case "password": try checkSharePassword(value)
    default: try checkFlag(json, key)
    }
    return value.copy()
  }

  /// The settings a body holds, as a page keeps them. Only an update takes null to clear the text,
  /// cover and password.
  private func checkSharedPageBody(_ json: J, update: Bool) throws -> J {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    try rejectUnknownKeys(json, "", Self.sharedPageKeys)
    let settings = J.object()
    for key in Self.sharedPageKeys where json.has(key) {
      let nullable = Self.sharedPageNullableKeys.contains(key) || update && Self.sharedPageClearableKeys.contains(key)
      let value = nullable && json[key].isNull ? J.null : try checkSharedPageField(json, key)
      switch key {
      case "password": settings["passwordProtected"] = J(!value.isNull)
      case "notifyCreator": break  // Checked but not kept: an API key has nobody to email.
      default: settings[key] = value
      }
    }
    return settings
  }

  /// Every folder (`folderId`), or every asset (`assetIds`), that a page's sections show.
  private func sharedPageContent(_ page: J, _ key: String) -> [String] {
    unique(page["sections"].items.flatMap { [$0[key]] + $0[key].items }.compactMap(\.string))
  }

  /// An asset that a page can show, or nil: not a child asset, nor in the trash.
  private func sharedAsset(_ assetId: String) -> J? {
    let asset = state.assets[assetId]
    let shareable = asset["projectId"].string == projectId && !asset["trashedAt"].truthy && !asset["parentId"].truthy
    return shareable ? asset : nil
  }

  /// Refuses folders and assets the project doesn't have, unless the page showed them already.
  private func checkSharedPageContent(_ page: J, _ settings: J) throws {
    let (keptFolders, keptAssets) = (sharedPageContent(page, "folderId"), sharedPageContent(page, "assetIds"))
    for folderId in sharedPageContent(settings, "folderId") where !keptFolders.contains(folderId) { _ = try checkFolder(folderId) }
    var missing = sharedPageContent(settings, "assetIds").filter { !keptAssets.contains($0) && sharedAsset($0) == nil }
    if missing.isEmpty, let cover = settings["coverAssetId"].string, cover != page["coverAssetId"].string,
      sharedAsset(cover)?["type"].string != "image"
    {
      missing = [cover]
    }
    if !missing.isEmpty { try fail(ErrorCodes.assetNotFound, details: J([("assetIds", J(missing))])) }
  }

  /// Keeps `page` with `settings`, checked in the order the API checks them.
  private func putSharedPage(_ page: J, _ settings: J) throws -> J {
    try checkSharedPageContent(page, settings)
    if let expiresAt = settings["expiresAt"].double, expiresAt <= Double(now()) { try fail(ErrorCodes.sharedPageExpiryInvalid) }
    let id = page["id"].string ?? ""
    let updated = page.copy()
    for key in settings.keys { updated[key] = settings[key] }
    if updated["sections"].isEmpty && updated["collect"].isNull { try fail(ErrorCodes.sharedPageEmpty) }
    if !state.sharedPages.has(id) && state.sharedPages.count >= Self.sharedPagesMaxPerProject {
      try fail(ErrorCodes.sharedPageLimitReached, details: J([("limit", J(Self.sharedPagesMaxPerProject))]))
    }
    if let slug = settings["slug"].string, state.sharedPages.values.contains(where: { $0["slug"].string == slug && $0["id"].string != id }) {
      try fail(ErrorCodes.sharedPageSlugTaken, details: J([("slug", J(slug))]))
    }
    if !settings["collect"].isNull {
      let folderId = settings["collect"]["folderId"]
      // Files come through an uploader, which refuses a folder the project doesn't have.
      if let folderId = folderId.string, (try? checkFolder(folderId)) == nil { try fail(ErrorCodes.uploaderInvalidFolder) }
      updated["collect"] = J([
        ("folderId", folderId), ("fileCount", J(page["collect"]["fileCount"].int ?? 0)), ("lastFileAt", page["collect"]["lastFileAt"].copy()),
      ])
    }
    updated["updatedAt"] = J(now())
    state.sharedPages[id] = updated
    return showSharedPage(updated)
  }

  /// `GET /projects/:projectId/shared-pages`: newest first, or only those showing `folderId`.
  func listSharedPages(_ query: J) throws -> J {
    try checkListQuery(query, ["folderId"])
    let folderId = query["folderId"].string
    if query.has("folderId") {
      try checkShareId(query["folderId"], Self.sharedPageFolderIdPattern, "folderId")
      _ = try checkFolder(folderId ?? "")
    }
    let pages = state.sharedPages.values.filter { page in folderId.map { sharedPageContent(page, "folderId").contains($0) } ?? true }
    return try page(pages.map(showSharedPage), query, "shared-pages:\(projectId):\(folderId ?? "")")
  }

  /// `POST /projects/:projectId/shared-pages`: a page that shows folders and assets, collects files,
  /// or both, for seven days unless `expiresAt` says otherwise.
  func createSharedPage(_ json: J) throws -> HTTPResponse {
    let settings = try checkSharedPageBody(json, update: false)
    let time = now()
    let page = J([
      ("id", J(createId("shr"))), ("projectId", J(projectId)), ("slug", .null), ("title", .null), ("message", .null),
      ("coverAssetId", .null), ("sections", J.array()), ("collect", .null), ("allowDownload", J(true)), ("maxDownloads", .null),
      ("notifyCreator", J(false)), ("excludeAiSafetyFlagged", J(false)), ("allowedEmails", .null), ("allowAccessRequests", J(false)),
      ("viewCount", J(0)), ("downloadCount", J(0)), ("lastViewedAt", .null), ("passwordProtected", J(false)),
      ("expiresAt", J(time + Self.sharedPageDefaultLifetimeMs)), ("createdAt", J(time)),
    ])
    return respond(201, try putSharedPage(page, settings))
  }

  func sharedPage(_ method: String, _ parts: [String], _ json: J) throws -> J {
    let sharedPageId = parts.count > 1 ? parts[1] : ""
    switch (method, Array(parts.dropFirst(2))) {
    case ("GET", []): return showSharedPage(try findSharedPage(sharedPageId))
    case ("PATCH", []):
      let settings = try checkSharedPageBody(json, update: true)
      return try putSharedPage(try findSharedPage(sharedPageId), settings)
    case ("DELETE", []):
      _ = try findSharedPage(sharedPageId)
      state.sharedPages.delete(sharedPageId)
      return J.object()
    default: try routeNotFound(method, parts)
    }
  }
}
