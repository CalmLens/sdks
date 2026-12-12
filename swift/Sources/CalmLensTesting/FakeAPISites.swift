import CalmLensServer
import Foundation

// Sites and custom domains, from Ruby `fake_api.rb` (`find_site` to `delete_domain`).
//
// Sites and comments, like CommentModel.ts. Sites, threads, comments and commenters live in
// memory; comments come only from imports, as the mock has no comments widget. Counts
// (`commentCount`, `replyCount`, `publishedComments`) are counted when read: a comment counts when
// readers can see it (`published` or `limited`). Imports ignore `classify`, keep each line's status
// and record no likes.
extension FakeAPI {
  @discardableResult
  func findSite(_ siteId: String) throws -> J {
    let site = state.sites[siteId]
    if site.isNull { try fail(ErrorCodes.siteNotFound) }
    return site
  }

  @discardableResult
  func findCommentThread(_ threadId: String) throws -> J {
    let thread = state.commentThreads[threadId]
    if thread.isNull { try fail(ErrorCodes.commentThreadNotFound) }
    return thread
  }

  @discardableResult
  func findComment(_ commentId: String) throws -> J {
    let comment = state.comments[commentId]
    if comment.isNull { try fail(ErrorCodes.commentNotFound) }
    return comment
  }

  func boolean(_ value: J?) -> Bool { value?.isBool ?? false }

  /// Whether readers can see a comment with this status, so it counts.
  func visibleComment(_ comment: J) -> Bool { ["published", "limited"].contains(comment["status"].string ?? "") }

  /// A strict schema's check: the first key it doesn't take is `validation/unknown-field`.
  func rejectUnknownKeys(_ object: J, _ path: String, _ keys: [String]) throws {
    if let unknown = object.keys.first(where: { !keys.contains($0) }) {
      try invalid("validation/unknown-field", path, object, key: unknown)
    }
  }

  @discardableResult
  func checkObject(_ value: J?, _ path: String) throws -> J {
    guard let value, value.isObject else { try invalid("validation/invalid-type", path, value) }
    return value
  }

  func checkEnum(_ value: J?, _ path: String, _ values: [String]) throws {
    guard let text = value?.string, values.contains(text) else { try invalid("validation/invalid-value", path, value) }
  }

  /// A string the schema trims, of `min` to `max` characters (UTF-16 code units, as the API counts).
  func checkText(_ value: J?, _ path: String, _ min: Int, _ max: Int) throws -> String {
    guard let text = value?.string else { try invalid("validation/invalid-type", path, value) }
    let trimmed = strip(text)
    if jsLength(trimmed) < min { try invalid("validation/too-small", path, J(trimmed)) }
    if jsLength(trimmed) > max { try invalid("validation/too-big", path, J(trimmed)) }
    return trimmed
  }

  @discardableResult
  func checkInteger(_ value: J?, _ path: String, _ min: Int, _ max: Int) throws -> Int {
    guard let value, wholeNumber(value), let number = value.double else { try invalid("validation/invalid-type", path, value) }
    if number < Double(min) { try invalid("validation/too-small", path, value) }
    if number > Double(max) { try invalid("validation/too-big", path, value) }
    return Int(number)
  }

  /// JavaScript's `length`: UTF-16 code units.
  func jsLength(_ text: String) -> Int { text.utf16.count }

  /// A site's name: a medium saneStringField with text other than whitespace.
  func checkSiteName(_ name: J?) throws -> String {
    try checkSaneName("name", name ?? .null)
    return strip(name?.string ?? "")
  }

  /// A site's origins: up to `siteOriginsMax`, each trimmed and lowercased, a scheme and host with no path.
  func checkSiteOrigins(_ origins: J?) throws -> [String] {
    guard let origins, let list = origins.array else { try invalid("validation/invalid-type", "origins", origins) }
    var checked: [String] = []
    for (index, origin) in list.enumerated() {
      let path = "origins.\(index)"
      guard let text = origin.string else { try invalid("validation/invalid-type", path, origin) }
      let normalized = strip(text).lowercased()
      if peopleLength(normalized) > FakeAPI.siteOriginMaxLength { try invalid("validation/too-big", path, J(normalized)) }
      if !matches(normalized, FakeAPI.siteOriginPattern) { try invalid("validation/invalid-format", path, J(normalized)) }
      checked.append(normalized)
    }
    if checked.count > FakeAPI.siteOriginsMax { try invalid("validation/too-big", "origins", origins) }
    return checked
  }

  /// An http or https URL of up to `httpUrlMaxLength` characters, or nil.
  func checkHttpUrl(_ url: J, _ path: String) throws -> String? {
    if url.isNull { return nil }

    guard let text = url.string else { try invalid("validation/invalid-type", path, url) }
    let trimmed = strip(text)
    if jsLength(trimmed) > FakeAPI.httpUrlMaxLength { try invalid("validation/too-big", path, J(trimmed)) }
    if !(trimmed.hasPrefix("http://") || trimmed.hasPrefix("https://")) {
      try invalid("validation/invalid-format", path, J(trimmed))
    }
    return trimmed
  }

  /// A thread title of up to `threadTitleMaxLength` characters, or nil.
  func checkThreadTitle(_ title: J, _ path: String) throws -> String? {
    if title.isNull { return nil }
    return try checkText(title, path, 0, FakeAPI.threadTitleMaxLength)
  }

  /// Comments settings to change, as COMMENT_SETTINGS_UPDATE_SCHEMA reads them: every key optional,
  /// `signIn` a whole object of its own. Nil when left out.
  func checkCommentSettings(_ json: J, _ path: String) throws -> J? {
    guard json.has(path) else { return nil }

    let settings = try checkObject(json[path], path)
    try rejectUnknownKeys(settings, path, FakeAPI.defaultCommentSettings.keys)
    for key in FakeAPI.commentSettingBooleans where settings.has(key) && !settings[key].isBool {
      try invalid("validation/invalid-type", "\(path).\(key)", settings[key])
    }
    if settings.has("signIn") { try checkSignIn(settings, "\(path).signIn") }
    if settings.has("premoderation") {
      try checkEnum(settings["premoderation"], "\(path).premoderation", FakeAPI.commentPremoderations)
    }
    if settings.has("newCommenterComments") {
      try checkInteger(settings["newCommenterComments"], "\(path).newCommenterComments", 1, 50)
    }
    if settings.has("sort") { try checkEnum(settings["sort"], "\(path).sort", FakeAPI.commentSorts) }
    if !settings["closeAfterDays"].isNull { try checkInteger(settings["closeAfterDays"], "\(path).closeAfterDays", 1, 3650) }
    return settings
  }

  func checkSignIn(_ settings: J, _ path: String) throws {
    let signIn = try checkObject(settings["signIn"], path)
    try rejectUnknownKeys(signIn, path, ["sso", "email"])
    for key in ["sso", "email"] where !signIn[key].isBool {
      try invalid("validation/invalid-type", "\(path).\(key)", MockValidation.at(signIn, key))
    }
  }

  /// Theme values to change, as SITE_THEME_UPDATE_SCHEMA reads them: every key optional, colours
  /// `#rrggbb` or nil, trimmed. Nil when left out.
  func checkSiteTheme(_ json: J, _ path: String) throws -> J? {
    guard json.has(path) else { return nil }

    let theme = try checkObject(json[path], path).shallowCopy()
    try rejectUnknownKeys(theme, path, FakeAPI.defaultSiteTheme.keys)
    if theme.has("colorScheme") { try checkEnum(theme["colorScheme"], "\(path).colorScheme", ["auto", "light", "dark"]) }
    for key in FakeAPI.siteThemeColors {
      let color = theme[key]
      if color.isNull { continue }

      guard let text = color.string else { try invalid("validation/invalid-type", "\(path).\(key)", color) }
      let trimmed = strip(text)
      if !matches(trimmed, "\\A#[0-9A-Fa-f]{6}\\z") { try invalid("validation/invalid-format", "\(path).\(key)", J(trimmed)) }
      theme[key] = J(trimmed)
    }
    if !theme["radius"].isNull { try checkInteger(theme["radius"], "\(path).radius", 0, 24) }
    if !theme["fontFamily"].isNull {
      // The API also refuses a family missing from Google Fonts; the mock takes any name.
      theme["fontFamily"] = J(try checkText(theme["fontFamily"], "\(path).fontFamily", 1, 100))
    }
    return theme
  }

  /// Settings merged over `base`, `signIn` included (resolveCommentSettings).
  func resolveCommentSettings(_ settings: J?, _ base: J = FakeAPI.defaultCommentSettings) -> J {
    let given = settings ?? J.object()
    let signIn = given["signIn"].truthy ? given["signIn"] : J.object()
    return base.merging(given).merging([("signIn", base["signIn"].merging(signIn))]).copy()
  }

  /// A cursor list that takes only `cursor`, `pageSize` and `filters` in its query.
  func checkListQuery(_ query: J, _ filters: [String] = []) throws {
    if let unknown = query.keys.first(where: { !["cursor", "pageSize"].contains($0) && !filters.contains($0) }) {
      try invalid("validation/unknown-field", "", J.object(), key: unknown)
    }
  }

  /// `GET /projects/:projectId/sites`: newest first.
  func listSites(_ query: J) throws -> J {
    try checkListQuery(query)
    return try page(state.sites.values.filter { $0["projectId"].string == projectId }, query, "sites:\(projectId)")
  }

  /// `POST /projects/:projectId/sites`: the 51st site is `site/limit-reached`.
  func createSite(_ json: J) throws -> HTTPResponse {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    try rejectUnknownKeys(json, "", ["name", "origins", "defaultFolderId", "humanCheck", "nativeApps", "comments", "theme"])
    let name = try checkSiteName(MockValidation.at(json, "name"))
    let origins = try checkSiteOrigins(MockValidation.at(json, "origins"))
    let comments = try checkCommentSettings(json, "comments")
    let theme = try checkSiteTheme(json, "theme")
    if json.has("humanCheck") { try checkEnum(json["humanCheck"], "humanCheck", FakeAPI.humanCheckModes) }
    try checkNativeApps(json)
    if state.sites.values.filter({ $0["projectId"].string == projectId }).count >= FakeAPI.sitesMaxPerProject {
      try fail(ErrorCodes.siteLimitReached)
    }
    let defaultFolder = try siteFolderId(json["defaultFolderId"])
    let time = now()
    let site = J([
      ("id", J(createId("site"))), ("projectId", J(projectId)), ("name", J(name)), ("origins", J(origins)),
      ("defaultFolderId", defaultFolder), ("humanCheck", json.has("humanCheck") ? json["humanCheck"] : J("invisible")),
      ("nativeApps", json.has("nativeApps") ? json["nativeApps"] : J(false)),
      ("comments", resolveCommentSettings(comments)),
      ("theme", FakeAPI.defaultSiteTheme.merging(theme ?? J.object()).copy()),
      // The mock makes no avatar uploader: its readers never have pictures.
      ("avatarUploaderId", .null),
      // Nor an attachment uploader: its readers attach nothing.
      ("attachmentUploaderId", .null),
      ("createdAt", J(time)), ("updatedAt", J(time)), ("revision", J(1)),
    ])
    state.sites[site["id"].string!] = site
    return respond(201, site.copy())
  }

  func checkNativeApps(_ json: J) throws {
    guard json.has("nativeApps") else { return }

    let nativeApps = json["nativeApps"]
    if !nativeApps.isBool { try invalid("validation/invalid-type", "nativeApps", nativeApps) }
  }

  func site(_ method: String, _ parts: [String], _ query: J, _ json: J) throws -> Reply {
    let siteId = parts.count > 1 ? parts[1] : ""
    let rest = Array(parts.dropFirst(2))
    switch (method, rest) {
    case ("GET", []): return .json(try findSite(siteId))
    case ("PATCH", []): return .json(try updateSite(siteId, json))
    case ("DELETE", []): return .json(try deleteSite(siteId))
    case ("POST", ["picker-tokens"]): return .http(try createPickerToken(siteId, json))
    case ("POST", ["comment-imports"]): return .json(try importComments(siteId, json))
    case ("GET", ["comment-threads"]): return .json(try listCommentThreads(siteId, query))
    case ("GET", ["comments"]): return .json(try listComments(siteId, query))
    default: try routeNotFound(method, parts)
    }
  }

  /// `POST /sites/:siteId/picker-tokens`, as PickerApi.ts checks it: the lifetime (an hour at most,
  /// 10 minutes by default), a folder of the project and MIME types. The token is the mock's own:
  /// it names nothing, and nothing serves the picker's list from it.
  func createPickerToken(_ siteId: String, _ json: J) throws -> HTTPResponse {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    try rejectUnknownKeys(json, "", ["expiresInSeconds", "folderId", "accept"])
    var ttl = FakeAPI.defaultPickerTokenExpiresIn
    if json.has("expiresInSeconds") {
      ttl = try checkInteger(json["expiresInSeconds"], "expiresInSeconds", 1, FakeAPI.maxPickerTokenExpiresIn)
    }
    let folderId = json["folderId"]
    if json.has("folderId") {
      guard let text = folderId.string else { try invalid("validation/invalid-type", "folderId", folderId) }
      if !matches(text, "\\Afldr_[0-9A-Za-z]{20}\\z") { try invalid("validation/invalid-format", "folderId", folderId) }
    }
    if json.has("accept") {
      let accept = json["accept"]
      guard let text = accept.string else { try invalid("validation/invalid-type", "accept", accept) }
      if jsLength(text) > FakeAPI.maxPickerAcceptLength { try invalid("validation/too-big", "accept", accept) }
      if !pickerAccept(text) { try invalid("validation/invalid-format", "accept", accept) }
    }
    _ = try findSite(siteId)
    if let id = folderId.string { try checkFolder(id) }
    let hex = (0..<16).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined()
    return respond(201, J([("token", J("clpt_mock.\(hex)")), ("expiresAt", J(now() + ttl * 1000))]))
  }

  /// Whether `accept` lists 1 to 20 distinct MIME types or patterns (`image/*`, `video/mp4`),
  /// comma-separated, as the picker takes them; file extensions aren't.
  func pickerAccept(_ accept: String) -> Bool {
    var types: [String] = []
    for part in accept.split(separator: ",", omittingEmptySubsequences: false) {
      let type = strip(String(part)).lowercased()
      if !type.isEmpty && !types.contains(type) { types.append(type) }
    }
    return (1...FakeAPI.maxPickerAcceptTypes).contains(types.count)
      && types.allSatisfy { matches($0, FakeAPI.pickerMimePattern) }
  }

  /// `PATCH /sites/:siteId`: a `revision` other than the site's is `site/changed`; `comments`
  /// and `theme` change only the values they hold, `signIn` included.
  func updateSite(_ siteId: String, _ json: J) throws -> J {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    try rejectUnknownKeys(
      json, "", ["name", "origins", "defaultFolderId", "humanCheck", "nativeApps", "comments", "theme", "revision"]
    )
    let name: String? = try json.has("name") ? checkSiteName(json["name"]) : nil
    let origins: [String]? = try json.has("origins") ? checkSiteOrigins(json["origins"]) : nil
    let comments = try checkCommentSettings(json, "comments")
    let theme = try checkSiteTheme(json, "theme")
    if json.has("humanCheck") { try checkEnum(json["humanCheck"], "humanCheck", FakeAPI.humanCheckModes) }
    try checkNativeApps(json)
    let revision = json["revision"]
    if json.has("revision") && !wholeNumber(revision) { try invalid("validation/invalid-type", "revision", revision) }
    let site = try findSite(siteId)
    if json.has("revision") && revision != site["revision"] { try fail(ErrorCodes.siteChanged) }
    if json.has("defaultFolderId") { site["defaultFolderId"] = try siteFolderId(json["defaultFolderId"]) }
    if let name { site["name"] = J(name) }
    if let origins { site["origins"] = J(origins) }
    if json.has("humanCheck") { site["humanCheck"] = json["humanCheck"] }
    if json.has("nativeApps") { site["nativeApps"] = json["nativeApps"] }
    if let theme { site["theme"] = site["theme"].merging(theme) }
    return site.merge([
      ("comments", resolveCommentSettings(comments, site["comments"])), ("updatedAt", J(now())),
      ("revision", J((site["revision"].int ?? 0) + 1)),
    ])
  }

  /// A site's default folder: null (the project's root) or one of the project's folders.
  func siteFolderId(_ folderId: J) throws -> J {
    if folderId.isNull { return .null }

    guard let id = folderId.string else { try invalid("validation/invalid-type", "defaultFolderId", folderId) }
    return try checkFolder(id)["id"]
  }

  /// `DELETE /sites/:siteId`: its threads, comments and readers' profiles go with it; their author
  /// records stay.
  func deleteSite(_ siteId: String) throws -> J {
    _ = try findSite(siteId)
    state.sites.delete(siteId)
    for records in [state.commentThreads, state.comments, state.commenters] {
      for (key, record) in records.entries where record["siteId"].string == siteId { records.delete(key) }
    }
    return J.object()
  }

  // Custom domains, like CustomDomains.ts. They live in memory; the mock has no edge provider, so
  // a new domain waits for its DNS record (`pending-dns`) and stays there.

  @discardableResult
  func findDomain(_ domainId: String) throws -> J {
    let domain = state.domains[domainId]
    if domain.isNull { try fail(ErrorCodes.customDomainNotFound) }
    return domain
  }

  /// A domain's hostname, trimmed and lowercased: a subdomain other than CalmLens's own.
  func checkDomainHostname(_ hostname: J?) throws -> String {
    guard let text = hostname?.string else { try invalid("validation/invalid-type", "hostname", hostname) }
    let normalized = strip(text).lowercased()
    if peopleLength(normalized) > FakeAPI.domainHostnameMaxLength { try invalid("validation/too-big", "hostname", J(normalized)) }
    if !matches(normalized, FakeAPI.domainHostnamePattern) { try invalid("validation/invalid-format", "hostname", J(normalized)) }
    if normalized == "calmlens.com" || normalized.hasSuffix(".calmlens.com") {
      try invalid("validation/invalid-value", "hostname", J(normalized))
    }
    return normalized
  }

  /// A body's `siteId`: a site ID, or nil for the project as a whole.
  func checkDomainSiteId(_ siteId: J) throws -> String? {
    if siteId.isNull { return nil }

    guard let text = siteId.string else { try invalid("validation/invalid-type", "siteId", siteId) }
    if !matches(text, FakeAPI.siteIdPattern) { try invalid("validation/invalid-format", "siteId", siteId) }
    return text
  }

  func checkDomainCloudinaryPaths(_ json: J) throws -> Bool? {
    let value = json["cloudinaryPaths"]
    if json.has("cloudinaryPaths") && !boolean(value) { try invalid("validation/invalid-type", "cloudinaryPaths", value) }
    return value.bool
  }

  /// `GET /projects/:projectId/domains`: newest first, or only a site's with `siteId`.
  func listDomains(_ query: J) throws -> J {
    try checkListQuery(query, ["siteId"])
    let siteId = query["siteId"].string
    if let siteId, !matches(siteId, FakeAPI.siteIdPattern) { try invalid("validation/invalid-format", "siteId", J(siteId)) }
    let domains = state.domains.values.filter { domain in
      domain["projectId"].string == projectId && (siteId == nil || domain["siteId"].string == siteId)
    }
    return try page(domains, query, "domains:\(projectId):\(siteId ?? "")")
  }

  /// `POST /projects/:projectId/domains`: the site must be the project's, the 11th domain is
  /// `custom-domain/limit-reached` and a hostname already added is `custom-domain/hostname-taken`.
  func createDomain(_ json: J) throws -> HTTPResponse {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    try rejectUnknownKeys(json, "", FakeAPI.domainCreateKeys)
    let hostname = try checkDomainHostname(MockValidation.at(json, "hostname"))
    let siteId = try checkDomainSiteId(json["siteId"])
    let cloudinaryPaths = try checkDomainCloudinaryPaths(json)
    if let siteId { _ = try findSite(siteId) }
    if state.domains.values.filter({ $0["projectId"].string == projectId }).count >= FakeAPI.customDomainsMaxPerProject {
      try fail(ErrorCodes.customDomainLimitReached, details: J([("limit", J(FakeAPI.customDomainsMaxPerProject))]))
    }
    if state.domains.values.contains(where: { $0["hostname"].string == hostname }) {
      try fail(ErrorCodes.customDomainHostnameTaken, details: J([("hostname", J(hostname))]))
    }
    let time = now()
    let domainId = createId("dom")
    let domain = J([
      ("id", J(domainId)), ("projectId", J(projectId)), ("siteId", J(siteId)), ("hostname", J(hostname)),
      ("status", J("pending-dns")),
      ("verificationRecord", J([
        ("type", J("TXT")), ("name", J("_calmlens-verification.\(hostname)")),
        ("value", J("calmlens-verification=\(domainId)")),
      ])),
      ("dnsRecord", J([("type", J("CNAME")), ("name", J(hostname)), ("value", J(FakeAPI.domainCnameTarget))])),
      ("problems", J.array()), ("cloudinaryPaths", J(cloudinaryPaths ?? false)), ("checkedAt", .null),
      ("createdAt", J(time)), ("updatedAt", J(time)),
    ])
    state.domains[domainId] = domain
    return respond(201, domain.copy())
  }

  func domain(_ method: String, _ parts: [String], _ json: J) throws -> J {
    let domainId = parts.count > 1 ? parts[1] : ""
    switch (method, Array(parts.dropFirst(2))) {
    case ("GET", []): return try findDomain(domainId)
    case ("PATCH", []): return try updateDomain(domainId, json)
    case ("DELETE", []): return try deleteDomain(domainId)
    default: try routeNotFound(method, parts)
    }
  }

  /// `PATCH /domains/:domainId`: changes only what the body holds; `siteId: null` clears it.
  func updateDomain(_ domainId: String, _ json: J) throws -> J {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    try rejectUnknownKeys(json, "", FakeAPI.domainUpdateKeys)
    let siteId = try checkDomainSiteId(json["siteId"])
    let cloudinaryPaths = try checkDomainCloudinaryPaths(json)
    let domain = try findDomain(domainId)
    if let siteId { _ = try findSite(siteId) }
    if json.has("siteId") { domain["siteId"] = J(siteId) }
    if json.has("cloudinaryPaths") { domain["cloudinaryPaths"] = J(cloudinaryPaths) }
    domain["updatedAt"] = J(now())
    return domain
  }

  /// `DELETE /domains/:domainId`: the domain stops serving; its assets stay.
  func deleteDomain(_ domainId: String) throws -> J {
    _ = try findDomain(domainId)
    state.domains.delete(domainId)
    return J.object()
  }
}
