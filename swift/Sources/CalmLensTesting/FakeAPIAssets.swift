import CalmLensServer
import Foundation

// Lenses, uploaders, project settings, metadata fields, keyword search, uploads, moderation and the
// `/assets/:assetId` routes of the fake API (Ruby `fake_api.rb`, `def lens` through `def part`).
extension FakeAPI {
  /// The content a moderation reads: the stored parts, or bytes the caller has (nil for none).
  enum ModerationBytes {
    case stored
    case given(Data?)
  }

  // MARK: Lenses

  func lens(_ method: String, _ parts: [String], _ json: J) throws -> J {
    let item = state.lenses.values.first { $0["id"].string == parts[safe: 1] && $0["projectId"].string == projectId }
    guard let item, parts.count == 2 else { try fail(ErrorCodes.lensNotFound) }
    switch method {
    case "GET": return item
    case "PATCH":
      try checkLensTransform(json["transform"], "transform")
      return saveLens(item.merging(json.except("identifier", "id", "projectId", "createdAt", "updatedAt")))
    case "DELETE":
      state.lenses.delete(item["identifier"].string ?? "")
      return .object()
    default: try routeNotFound(method, parts)
    }
  }

  func canonical(_ value: J) -> J {
    if value.isObject { return J(value.entries.sorted { $0.key < $1.key }.map { ($0.key, canonical($0.value)) }) }
    if let items = value.array { return J(items.map { canonical($0) }) }
    return value
  }

  // MARK: Uploaders

  /// Project uploaders, oldest first unless `sort` says otherwise.
  func uploaderPage(_ query: J) throws -> J {
    let items = uploaders.values
    return try page(
      items, query, J([J("uploaders"), J(projectId)]).jsonText,
      default: ["field": "createdAt", "direction": "asc"])
  }

  func findUploaderById(_ uploaderId: String) throws -> J {
    guard let uploader = uploaders.values.first(where: { $0["id"].string == uploaderId }) else {
      try fail(ErrorCodes.uploaderNotFound)
    }
    return uploader
  }

  func checkProcessingOptions(_ value: J, _ path: String) throws {
    guard !value.isNull else { return }
    try rejectUnknownKeys(checkObject(value, path), path, ["retainContent", "storeSensitiveMetadata", "detectRepeats", "features"])
  }

  func parseUploaderDefinition(_ definition: J, _ path: String, allowRevision: Bool) throws -> J {
    if !definition.isObject { try invalid("validation/invalid-type", path, definition) }
    var allowedKeys = [
      "key", "name", "access", "enabled", "allowedContentTypes", "maxSizeInBytes", "byType", "folderId", "policyId",
      "visibility", "processingOptions", "revealDecision", "allowOverwrite", "dailyUploadLimit",
    ]
    if allowRevision { allowedKeys.append("revision") }
    try rejectUnknownKeys(definition, path, allowedKeys)
    func fieldPath(_ name: String) -> String { path.isEmpty ? name : "\(path).\(name)" }
    try checkProcessingOptions(definition["processingOptions"], fieldPath("processingOptions"))
    let key = MockValidation.at(definition, "key")
    guard let keyText = key?.string else { try invalid("validation/invalid-type", fieldPath("key"), key) }
    if keyText.isEmpty { try invalid("validation/too-small", fieldPath("key"), key) }
    try checkSaneName(fieldPath("name"), MockValidation.at(definition, "name") ?? .null)
    if definition.has("access") { try checkEnum(definition["access"], fieldPath("access"), ["token", "anyone"]) }
    if definition.has("enabled") && !definition["enabled"].isBool {
      try invalid("validation/invalid-type", fieldPath("enabled"), definition["enabled"])
    }
    if definition.has("visibility") { try checkEnum(definition["visibility"], fieldPath("visibility"), ["public", "private"]) }
    if definition.has("revealDecision") && !definition["revealDecision"].isBool {
      try invalid("validation/invalid-type", fieldPath("revealDecision"), definition["revealDecision"])
    }
    if definition.has("allowOverwrite") && !definition["allowOverwrite"].isBool {
      try invalid("validation/invalid-type", fieldPath("allowOverwrite"), definition["allowOverwrite"])
    }
    if definition.has("revision") && !wholeNumber(definition["revision"]) {
      try invalid("validation/invalid-type", fieldPath("revision"), definition["revision"])
    }
    let values = uploaderValues(definition)
    let daily = values["dailyUploadLimit"]
    let limited = !(daily.isNull || daily.double == 0)
    if values["access"].string == "anyone" && !limited { try fail(ErrorCodes.uploaderDailyLimitRequired) }
    return values
  }

  /// POST /projects/:projectId/uploaders.
  func createUploader(_ json: J) throws -> J {
    let values = try parseUploaderDefinition(json, "", allowRevision: false)
    let key = values["key"].string ?? ""
    if uploaders.has(key) {
      try fail(ErrorCodes.uploaderKeyTaken, details: ["key": J(key)])
    }
    return saveUploader(nil, values)
  }

  /// PATCH /uploaders/:uploaderId.
  func updateUploader(_ uploaderId: String, _ json: J) throws -> J {
    let existing = try findUploaderById(uploaderId)
    try rejectUnknownKeys(json, "", [
      "revision", "name", "access", "enabled", "allowedContentTypes", "maxSizeInBytes", "byType", "folderId", "policyId",
      "visibility", "processingOptions", "revealDecision", "allowOverwrite", "dailyUploadLimit",
    ])
    if json.has("revision") {
      if !wholeNumber(json["revision"]) { try invalid("validation/invalid-type", "revision", json["revision"]) }
      if json["revision"] != existing["revision"] {
        try fail(ErrorCodes.uploaderRevisionConflict, details: ["key": existing["key"], "revision": existing["revision"]])
      }
    }
    let merged = existing.slice([
      "key", "name", "access", "enabled", "allowedContentTypes", "maxSizeInBytes", "byType", "folderId", "policyId",
      "visibility", "processingOptions", "revealDecision", "allowOverwrite", "dailyUploadLimit",
    ])
    for key in [
      "name", "access", "enabled", "allowedContentTypes", "maxSizeInBytes", "byType", "folderId", "policyId",
      "visibility", "processingOptions", "revealDecision", "allowOverwrite", "dailyUploadLimit",
    ] where json.has(key) {
      merged[key] = json[key]
    }
    let values = try parseUploaderDefinition(merged, "", allowRevision: false)
    return saveUploader(existing, values)
  }

  /// Like the API: every uploader's revision and settings are checked before any is saved, and the
  /// stored uploaders come back in the order sent.
  func ensureUploaders(_ json: J) throws -> J {
    let definitions = json["uploaders"]
    guard let list = definitions.array else {
      try invalid("validation/invalid-type", "uploaders", MockValidation.at(json, "uploaders"))
    }
    if list.isEmpty { try invalid("validation/too-small", "uploaders", definitions) }

    var plans: [(J?, J)] = []
    for (index, definition) in list.enumerated() {
      let values = try parseUploaderDefinition(definition, "uploaders.\(index)", allowRevision: true)
      let found = uploaders[values["key"].string ?? ""]
      let existing: J? = found.isNull ? nil : found
      let stored = existing?["revision"] ?? J(0)
      if definition.has("revision") && definition["revision"] != stored {
        try fail(ErrorCodes.uploaderRevisionConflict, details: ["key": values["key"], "revision": stored])
      }
      plans.append((existing, values))
    }
    return ["uploaders": J(plans.map { saveUploader($0.0, $0.1) })]
  }

  /// The stored values a definition sets: fields left out take their defaults.
  func uploaderValues(_ definition: J) -> J {
    func given(_ field: String, _ fallback: J = .null) -> J { definition[field].isNull ? fallback : definition[field] }
    func list(_ field: String) -> J {
      guard let items = definition[field].array, !items.isEmpty else { return .null }
      var unique: [J] = []
      for item in items where !unique.contains(item) { unique.append(item) }
      return J(unique)
    }
    // Types with no settings are dropped, and none at all is null.
    func settingsByType() -> J {
      let byType = definition["byType"]
      guard byType.isObject else { return byType }
      let kept = byType.except(byType.keys.filter { byType[$0].isObject && byType[$0].isEmpty })
      return kept.isEmpty ? .null : kept
    }
    return [
      "key": definition["key"], "name": definition["name"],
      "access": given("access", "token"),
      "enabled": given("enabled", true), "allowedContentTypes": list("allowedContentTypes"),
      "maxSizeInBytes": given("maxSizeInBytes"), "byType": settingsByType(), "folderId": given("folderId"),
      "policyId": given("policyId"), "visibility": given("visibility", "private"),
      "processingOptions": given("processingOptions"), "revealDecision": given("revealDecision", false),
      "allowOverwrite": given("allowOverwrite", false), "dailyUploadLimit": given("dailyUploadLimit"),
    ]
  }

  /// Saves an uploader's values under its key; an unchanged uploader keeps its revision.
  func saveUploader(_ existing: J?, _ values: J) -> J {
    if let existing, existing.slice(values.keys) == values { return existing }

    let now = now()
    var entries: [(String, J)] = [
      ("id", existing.map { $0["id"] } ?? J(createId("upl"))), ("projectId", J(projectId)), ("createdByUserId", .null),
    ]
    entries += values.entries.map { ($0.key, $0.value) }
    entries += [
      ("revision", J((existing?["revision"].int ?? 0) + 1)),
      ("createdAt", existing.map { $0["createdAt"] } ?? J(now)), ("updatedAt", J(now)),
    ]
    let saved = J(entries)
    uploaders[values["key"].string ?? ""] = saved
    return saved
  }

  /// GET / PATCH / DELETE /uploaders/:id.
  func uploader(_ method: String, _ parts: [String], _ json: J) throws -> J {
    guard parts.count == 2 else { try routeNotFound(method, parts) }
    switch method {
    case "GET": return try findUploaderById(parts[1])
    case "PATCH": return try updateUploader(parts[1], json)
    case "DELETE":
      let uploader = try findUploaderById(parts[1])
      uploaders.delete(uploader["key"].string ?? "")
      return .object()
    default: try routeNotFound(method, parts)
    }
  }

  // MARK: Project settings

  func showProjectSettings() -> J {
    let settings: J = [
      "retainContent": true, "blockUnmoderatedAssets": true, "trashRetentionDays": 30,
      "storeSensitiveMetadata": false, "streamingEnabled": false, "streamingMaxResolution": "2160p",
      "autoTaggingEnabled": false, "aiMediaSearchEnabled": false, "remoteUrlRule": .null,
      "origins": J.array(), "defaultFolderId": .null, "humanCheck": "invisible", "nativeApps": false, "allowUploadsFromAnyOrigin": false,
    ]
    settings.merge(projectSettings.copy())
    settings["humanReview"] = J([
      ("allowedSamplePercent", J(0)), ("restrictedSamplePercent", J(0)), ("uncertaintyMarginPercent", J(0)),
      ("reviewMissingEvidence", J(false)),
    ]).merge(objectOrEmpty(projectSettings["humanReview"]).copy())
    // Like the API, which merges what is stored with the defaults member by member.
    settings["authorRules"] = mergePatch(FakeAPI.defaultAuthorRules, objectOrEmpty(projectSettings["authorRules"]))
    settings["authorSignals"] = mergePatch(FakeAPI.defaultAuthorSignals, objectOrEmpty(projectSettings["authorSignals"]))
    settings["discussions"] = resolveDiscussionSettings(
      projectSettings["discussions"].isObject ? projectSettings["discussions"] : nil
    )
    settings["theme"] = resolveSiteTheme(
      projectSettings["theme"].isObject ? projectSettings["theme"] : nil
    )
    return [
      "projectId": J(projectId),
      "revision": J(settingsRevision),
      "avatarUploaderId": .null,
      "attachmentUploaderId": .null,
      "settings": settings,
    ]
  }

  /// A revision to check, from a body or the query; none refuses nothing.
  func checkSettingsRevision(_ revision: J) throws {
    if revision.isNull { return }
    let text = revision.string ?? revision.int.map { String($0) } ?? revision.jsonText
    if text == String(settingsRevision) { return }

    try fail(ErrorCodes.projectSettingsRevisionConflict)
  }

  /// Restores `null` values on nested nullable fields after RFC 7396 `mergePatch`.
  func normalizePatchedProjectSettings(_ value: J) -> J {
    guard value.isObject else { return value }
    let copy = value.copy()
    if copy["discussions"].isObject {
      let disc = copy["discussions"]
      if !disc.has("closeAfterDays") { disc["closeAfterDays"] = .null }
    }
    if copy["theme"].isObject {
      let theme = copy["theme"]
      if !theme.has("radius") { theme["radius"] = .null }
      if !theme.has("fontFamily") { theme["fontFamily"] = .null }
      for scheme in ["light", "dark"] where theme[scheme].isObject {
        theme[scheme] = FakeAPI.defaultSiteTheme[scheme].merging(theme[scheme]).copy()
      }
    }
    return copy
  }

  /// Replaces the settings: those left out return to their defaults. A real change bumps the revision.
  func replaceProjectSettings(_ json: J) throws -> J {
    try checkSettingsRevision(json["revision"])
    let settings = try checkObject(MockValidation.at(json, "settings"), "settings").shallowCopy()
    if settings.has("origins") {
      settings["origins"] = J(try checkSiteOrigins(settings["origins"], "settings.origins"))
    }
    if settings.has("defaultFolderId") {
      settings["defaultFolderId"] = try checkProjectFolderId(settings["defaultFolderId"], "settings.defaultFolderId")
    }
    if settings.has("humanCheck") {
      try checkEnum(settings["humanCheck"], "settings.humanCheck", FakeAPI.humanCheckModes)
    }
    if settings.has("streamingMaxResolution") {
      try checkEnum(settings["streamingMaxResolution"], "settings.streamingMaxResolution", FakeAPI.streamMaxResolutions)
    }
    if settings.has("nativeApps") {
      try checkNativeApps(settings["nativeApps"], "settings.nativeApps")
    }
    if settings.has("allowUploadsFromAnyOrigin") {
      try checkNativeApps(settings["allowUploadsFromAnyOrigin"], "settings.allowUploadsFromAnyOrigin")
    }
    if settings.has("discussions") {
      let checkedDiscussions = try checkDiscussionSettings(settings["discussions"], "settings.discussions")
      settings["discussions"] = resolveDiscussionSettings(checkedDiscussions)
    }
    if settings.has("theme") {
      let checkedTheme = try checkSiteTheme(settings["theme"], "settings.theme")
      settings["theme"] = resolveSiteTheme(checkedTheme)
    }

    let before = showProjectSettings()["settings"]
    let previous = projectSettings
    projectSettings = settings
    if showProjectSettings()["settings"] == before {
      projectSettings = previous
    } else {
      settingsRevision += 1
    }
    return showProjectSettings()
  }

  /// Like the API: the merge patch applies to the current settings, defaults included, and `null`
  /// returns a setting to its default.
  func updateProjectSettings(_ json: J) throws -> J {
    try checkSettingsRevision(json["revision"])
    let settings = try checkObject(MockValidation.at(json, "settings"), "settings")
    if settings.has("origins") && !settings["origins"].isNull {
      _ = try checkSiteOrigins(settings["origins"], "settings.origins")
    }
    if settings.has("defaultFolderId") {
      _ = try checkProjectFolderId(settings["defaultFolderId"], "settings.defaultFolderId")
    }
    if settings.has("humanCheck") && !settings["humanCheck"].isNull {
      try checkEnum(settings["humanCheck"], "settings.humanCheck", FakeAPI.humanCheckModes)
    }
    if settings.has("streamingMaxResolution") && !settings["streamingMaxResolution"].isNull {
      try checkEnum(settings["streamingMaxResolution"], "settings.streamingMaxResolution", FakeAPI.streamMaxResolutions)
    }
    if settings.has("nativeApps") && !settings["nativeApps"].isNull {
      try checkNativeApps(settings["nativeApps"], "settings.nativeApps")
    }
    if settings.has("allowUploadsFromAnyOrigin") && !settings["allowUploadsFromAnyOrigin"].isNull {
      try checkNativeApps(settings["allowUploadsFromAnyOrigin"], "settings.allowUploadsFromAnyOrigin")
    }
    if settings.has("discussions") && !settings["discussions"].isNull {
      _ = try checkDiscussionSettings(settings["discussions"], "settings.discussions")
    }
    if settings.has("theme") && !settings["theme"].isNull {
      _ = try checkSiteTheme(settings["theme"], "settings.theme", partialPalette: true)
    }

    let merged = normalizePatchedProjectSettings(mergePatch(showProjectSettings()["settings"], settings))
    return try replaceProjectSettings(json.merging([("settings", merged)]))
  }

  func showProjectUsage(_ query: J) throws -> J {
    try rejectUnknownKeys(query, "", ["period"])
    let periodKind: String
    if query.has("period") {
      try checkEnum(query["period"], "period", FakeAPI.usagePeriods)
      periodKind = query["period"].string!
    } else {
      periodKind = "month"
    }
    let nowMs = now()
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(secondsFromGMT: 0)!
    let currentDate = Date(timeIntervalSince1970: Double(nowMs) / 1000.0)
    let components = calendar.dateComponents([.year, .month, .day], from: currentDate)
    let year = components.year!
    let month = components.month!
    let day = components.day!
    let startDate: Date
    let endMs: Int
    if periodKind == "year" {
      let prevYear = year - 1
      let maxDay = calendar.range(of: .day, in: .month, for: calendar.date(from: DateComponents(year: prevYear, month: month, day: 1))!)!.count
      startDate = calendar.date(from: DateComponents(year: prevYear, month: month, day: min(day, maxDay)))!
      endMs = nowMs
    } else {
      startDate = calendar.date(from: DateComponents(year: year, month: month, day: 1))!
      let nextMonthStart = calendar.date(byAdding: .month, value: 1, to: startDate)!
      endMs = Int(nextMonthStart.timeIntervalSince1970 * 1000.0) - 1
    }
    let startMs = Int(startDate.timeIntervalSince1970 * 1000.0)
    let today = String(format: "%04d-%02d-%02d", year, month, day)
    let assets = projectAssets()
    let imageCount = assets.filter { $0["type"].string == "image" }.count
    let textCount = assets.filter { $0["type"].string == "plaintext-document" }.count
    let meterNames = [
      "asset_search", "asset_media_search_indexing", "asset_storage_mb_hours", "asset_read", "image_transformed",
      "website_ingestion", "text_classification_tokens", "image_classification", "ocr_classification", "stream_encoding_minutes",
    ]
    let meters = J(meterNames.map { name in
      let quantity = name == "image_classification" ? imageCount : name == "text_classification_tokens" ? textCount : 0
      let daily: J = quantity > 0 ? J([J([("date", J(today)), ("quantity", J(quantity))])]) : J.array()
      return J([("meter", J(name)), ("quantity", J(quantity)), ("daily", daily)])
    })
    return [
      "projectId": J(projectId),
      "period": ["kind": J(periodKind), "start": J(startMs), "end": J(endMs)],
      "updatedAt": J(nowMs),
      "meters": meters,
    ]
  }

  /// `patch` applied to `target` as a JSON Merge Patch (RFC 7396): objects merge member by member
  /// at every level, `null` removes a member and anything else replaces it.
  func mergePatch(_ target: J, _ patch: J) -> J {
    guard patch.isObject else { return patch.copy() }

    let merged = target.isObject ? target.copy() : J.object()
    for (key, value) in patch.entries {
      if value.isNull {
        merged.delete(key)
      } else {
        merged[key] = mergePatch(merged[key], value)
      }
    }
    return merged
  }

  func normalizeMetadataField(_ raw: J, _ path: String = "") throws -> J {
    if !raw.isObject { try invalid("validation/invalid-type", path, raw) }
    func fieldPath(_ name: String) -> String { path.isEmpty ? name : "\(path).\(name)" }
    let idVal = MockValidation.at(raw, "id")
    guard let id = idVal?.string else { try invalid("validation/invalid-type", fieldPath("id"), idVal) }
    if id.isEmpty { try invalid("validation/too-small", fieldPath("id"), idVal) }
    if jsLength(id) > 128 { try invalid("validation/too-big", fieldPath("id"), idVal) }
    if !matches(id, #"\A[a-zA-Z][a-zA-Z0-9._-]*\z"#) {
      try invalid("validation/invalid-format", fieldPath("id"), idVal)
    }
    let title = try checkText(MockValidation.at(raw, "title"), fieldPath("title"), 1, 100)
    var description: String?
    if raw.has("description") && !raw["description"].isNull {
      description = try checkText(raw["description"], fieldPath("description"), 0, 500)
    }
    try checkEnum(MockValidation.at(raw, "type"), fieldPath("type"), ["string", "number", "boolean", "date", "url", "select"])
    var allowedValues: J?
    if raw.has("allowedValues") && !raw["allowedValues"].isNull {
      allowedValues = try checkAllowedValues(raw["allowedValues"], fieldPath("allowedValues"))
    }
    let icon = raw.has("icon") && !raw["icon"].isNull ? raw["icon"] : J("tag")
    try checkEnum(icon, fieldPath("icon"), ["tag", "hash", "user", "folder", "layers", "photo", "link"])
    let colorVal = raw.has("color") && !raw["color"].isNull ? raw["color"] : J("#64748b")
    guard let color = colorVal.string else { try invalid("validation/invalid-type", fieldPath("color"), colorVal) }
    if !matches(color, #"\A#[0-9a-fA-F]{6}\z"#) {
      try invalid("validation/invalid-format", fieldPath("color"), colorVal)
    }
    // Only a `select` field lists its allowed values, and it must.
    if (raw["type"].string == "select") != (allowedValues != nil) {
      try invalid("validation/invalid-value", fieldPath("allowedValues"), allowedValues)
    }
    var entries: [(String, J)] = [
      ("id", J(id)), ("title", J(title)), ("type", raw["type"]), ("icon", icon), ("color", J(color)),
    ]
    if let allowedValues { entries.insert(("allowedValues", allowedValues), at: 3) }
    if let description { entries.insert(("description", J(description)), at: 2) }
    return J(entries)
  }

  /// The values a `select` metadata field takes: 1 to 100, each once.
  func checkAllowedValues(_ value: J, _ path: String) throws -> J {
    if !value.isArray { try invalid("validation/invalid-type", path, value) }
    let values = try value.items.enumerated().map { try checkText($1, "\(path).\($0)", 1, 100) }
    if values.isEmpty { try invalid("validation/too-small", path, value) }
    if values.count > 100 { try invalid("validation/too-big", path, value) }
    if Set(values).count != values.count { try invalid("validation/invalid-value", path, value) }
    return J(values.map { J($0) })
  }

  func showMetadataFields() -> J {
    ["projectId": J(projectId), "revision": J(settingsRevision), "fields": metadataFields]
  }

  func getMetadataField(_ fieldId: String) throws -> J {
    guard let field = metadataFields.items.first(where: { $0["id"].string == fieldId }) else {
      try fail(ErrorCodes.metadataFieldNotFound, details: ["fieldId": J(fieldId)])
    }
    return field
  }

  func createMetadataField(_ json: J) throws -> J {
    try rejectUnknownKeys(json, "", ["revision", "id", "title", "description", "type", "allowedValues", "icon", "color"])
    try checkSettingsRevision(json["revision"])
    let created = try normalizeMetadataField(json)
    if metadataFields.items.contains(where: { $0["id"] == created["id"] }) {
      try fail(ErrorCodes.metadataFieldAlreadyExists, details: ["fieldId": created["id"]])
    }
    metadataFields = J(metadataFields.items + [created])
    settingsRevision += 1
    return created
  }

  func updateMetadataField(_ fieldId: String, _ json: J) throws -> J {
    try rejectUnknownKeys(json, "", ["revision", "title", "description", "type", "allowedValues", "icon", "color"])
    guard let index = metadataFields.items.firstIndex(where: { $0["id"].string == fieldId }) else {
      try fail(ErrorCodes.metadataFieldNotFound, details: ["fieldId": J(fieldId)])
    }
    try checkSettingsRevision(json["revision"])
    let existing = metadataFields.items[index]
    let mergedInput = existing.copy()
    // A field that stops being a `select` loses its list.
    if (json.has("type") ? json["type"] : existing["type"]).string != "select" { mergedInput.delete("allowedValues") }
    for key in ["title", "type", "allowedValues", "icon", "color"] where json.has(key) {
      mergedInput[key] = json[key]
    }
    if json.has("description") {
      if json["description"].isNull { mergedInput.delete("description") } else { mergedInput["description"] = json["description"] }
    }
    let merged = try normalizeMetadataField(mergedInput)
    if merged != existing {
      var updated = metadataFields.items
      updated[index] = merged
      metadataFields = J(updated)
      settingsRevision += 1
    }
    return merged
  }

  /// Creates or replaces fields by ID, keeping the others in order. A real change bumps the revision.
  func ensureMetadataFields(_ json: J) throws -> J {
    try checkSettingsRevision(json["revision"])
    let fields = json["fields"]
    guard let rawList = fields.array else {
      try invalid("validation/invalid-type", "fields", MockValidation.at(json, "fields"))
    }
    if rawList.isEmpty { try invalid("validation/too-small", "fields", fields) }

    let list = try rawList.enumerated().map { index, field in try normalizeMetadataField(field, "fields.\(index)") }
    var byId: [J] = []
    var byIdValues: [J] = []
    for field in list {
      if let at = byId.firstIndex(of: field["id"]) { byIdValues[at] = field } else {
        byId.append(field["id"])
        byIdValues.append(field)
      }
    }
    let known = metadataFields.items.map { $0["id"] }
    let merged =
      metadataFields.items.map { field in byId.firstIndex(of: field["id"]).map { byIdValues[$0] } ?? field }
      + list.filter { !known.contains($0["id"]) }
    if J(merged) != metadataFields {
      metadataFields = J(merged)
      settingsRevision += 1
    }
    return showMetadataFields()
  }

  func deleteMetadataField(_ fieldId: String, _ query: J) throws -> J {
    if query.has("revision") { _ = try checkCount("revision", sentQuery("revision", .null)) }
    let kept = metadataFields.items.filter { $0["id"].string != fieldId }
    if kept.count == metadataFields.count {
      try fail(ErrorCodes.metadataFieldNotFound, details: ["fieldId": J(fieldId)])
    }

    try checkSettingsRevision(query["revision"])
    metadataFields = J(kept)
    settingsRevision += 1
    return showMetadataFields()
  }

  // MARK: Keyword search

  /// Keyword search like the API: every whitespace-separated token (case-insensitive, at most 8
  /// distinct) must match some field (name, tags, autoTags and altText at the start of a word,
  /// the others anywhere), including the asset's own text while its content is stored. Results
  /// rank by the API's score, then newest first.
  func search(_ query: J) throws -> J {
    let sent = MockValidation.at(query, "query")
    guard let raw = sent?.string else { try invalid("validation/invalid-type", "query", sent) }
    let text = rubyStrip(raw)
    if text.isEmpty { try invalid("validation/too-small", "query", J(text)) }
    if text.unicodeScalars.count > FakeAPI.maxSearchQueryLength { try invalid("validation/too-big", "query", J(text)) }
    // Search coerces its page size, as JavaScript's Number reads it.
    let size = query.has("pageSize") ? J(MockJsNumber.read(sentQuery("pageSize", .null))) : J(10)
    let limit = try checkRange(size, "pageSize", FakeAPI.maxSearchPageSize)
    let mode = query.has("mode") ? (query["mode"].string ?? "") : "hybrid"
    if !["keyword", "semantic", "hybrid"].contains(mode) {
      try invalid("validation/invalid-value", "mode", query["mode"])
    }
    let uploaderId = query["uploaderId"].string
    let folderId = query["folderId"].string
    if let folderId { _ = try checkFolder(folderId) }
    let accept = query["accept"].string
    let acceptedTypes = try acceptedTypes(query)
    let decision: String? = query.has("decision") ? (query["decision"].string ?? "") : nil
    if let decision, !FakeAPI.moderationStatuses.contains(decision) {
      try invalid("validation/invalid-value", "decision", query["decision"])
    }
    var offset = 0
    if query.has("cursor") {
      guard let rawCursor = query["cursor"].string else { try invalid("validation/invalid-type", "cursor", query["cursor"]) }
      if rawCursor.isEmpty || rawCursor.count > 2048 { try fail(ErrorCodes.cursorInvalid) }
      guard let decoded = decodeSearchCursor(
        rawCursor, query: text, mode: mode, uploaderId: uploaderId, folderId: folderId, accept: accept, decision: decision
      ) else {
        try fail(ErrorCodes.cursorInvalid)
      }
      offset = decoded
    }
    let normalized = text.lowercased()
    var tokens: [String] = []
    for token in normalized.split(whereSeparator: { " \t\n\u{0B}\u{0C}\r".contains($0) }).map(String.init)
    where !tokens.contains(token) {
      tokens.append(token)
    }
    tokens = Array(tokens.prefix(FakeAPI.maxSearchTokens))
    let filterSubtree = folderId.map { Set(folderSubtreeIds($0)) }
    var results: [(result: J, score: Int, createdAt: Int, index: Int)] = []
    for item in projectAssets() {
      guard fromUploader(item, query) else { continue }
      if let filterSubtree {
        guard let itemFolder = item["folderId"].string, filterSubtree.contains(itemFolder) else { continue }
      }
      guard isAccepted(item, acceptedTypes) else { continue }
      if let decision {
        let status = item["classification"]["moderation"]["decision"].string ?? "pending"
        if status != decision { continue }
      }

      // An undecided asset's decision is searched as `pending`, as the API does.
      var values: [(String, String)] = FakeAPI.searchFields.map { field, path in
        var value = item
        for segment in path { value = value[segment] }
        if value.isNull && field == "classification.moderation.decision" { value = "pending" }
        return (field, rubyJoined(value).lowercased())
      }
      values.append(("content.extractedText", retainedText(item).lowercased()))
      guard tokens.allSatisfy({ token in values.contains { searchMatch($0.0, $0.1, token) } }) else { continue }

      let fields = values.filter { field, value in tokens.contains { searchMatch(field, value, $0) } }.map { J($0.0) }
      let score = searchScore(values, normalized)
      results.append((
        ["asset": item, "score": J(score), "matchedFields": J(fields)], score, item["createdAt"].int ?? 0, results.count
      ))
    }
    let allItems = results.sorted {
      ($0.score, $0.createdAt, -$0.index) > ($1.score, $1.createdAt, -$1.index)
    }.map(\.result)
    let page = Array(allItems.dropFirst(offset).prefix(limit))
    let hasMore = offset + limit < allItems.count
    let nextCursor: J = hasMore
      ? J(encodeSearchCursor(
        offset: offset + limit, query: text, mode: mode, uploaderId: uploaderId, folderId: folderId, accept: accept, decision: decision
      ))
      : .null
    return ["query": J(text), "items": J(page), "semanticStatus": "disabled", "nextCursor": nextCursor, "hasMore": J(hasMore)]
  }

  private func encodeSearchCursor(
    offset: Int, query: String, mode: String, uploaderId: String?, folderId: String?, accept: String?, decision: String?
  ) -> String {
    let items: [J] = [J(offset), J(query), J(mode), J(uploaderId), J(folderId), J(accept), J(decision)]
    let payload = J(items).jsonData
    return payload.base64EncodedString()
      .replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }

  private func decodeSearchCursor(
    _ token: String, query: String, mode: String, uploaderId: String?, folderId: String?, accept: String?, decision: String?
  ) -> Int? {
    var base64 = token.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
    guard let data = Data(base64Encoded: base64), let parsed = J.parse(data), let items = parsed.array, items.count == 7 else {
      return nil
    }
    guard let offset = items[0].int, offset >= 1,
      items[1].string == query,
      items[2].string == mode,
      items[3].string == uploaderId,
      items[4].string == folderId,
      items[5].string == accept,
      items[6].string == decision
    else { return nil }
    return offset
  }

  private func folderSubtreeIds(_ rootId: String) -> [String] {
    var children: [String: [String]] = [:]
    for folder in projectFolders() {
      if let parent = folder["parentId"].string, let id = folder["id"].string {
        children[parent, default: []].append(id)
      }
    }
    var ids = [rootId]
    var index = 0
    while index < ids.count {
      ids.append(contentsOf: children[ids[index]] ?? [])
      index += 1
    }
    return ids
  }

  /// The file types of the query's `accept`, or nil without one.
  func acceptedTypes(_ query: J) throws -> [String]? {
    guard let accept = query["accept"].string else { return nil }
    guard jsLength(accept) <= FileTypes.maxAcceptLength else { try invalid("validation/too-big", "accept", J(accept)) }
    guard let types = FileTypes.parseAccept(accept) else { try invalid("validation/invalid-format", "accept", J(accept)) }
    return types
  }

  /// Whether an asset is of one of `types`; any asset is when they are nil.
  func isAccepted(_ item: J, _ types: [String]?) -> Bool {
    guard let types else { return true }
    return types.contains { FileTypes.matches($0, item["content"]["format"].string ?? "") }
  }

  /// The API's keyword score for the whole normalized query.
  func searchScore(_ values: [(String, String)], _ query: String) -> Int {
    func value(_ field: String) -> String { values.first { $0.0 == field }?.1 ?? "" }
    let (id, externalId, name) = (value("id"), value("externalId"), value("name"))
    if id == query { return 1000 }
    if externalId == query { return 950 }
    if name == query { return 900 }
    if id.hasPrefix(query) { return 800 }
    if externalId.hasPrefix(query) { return 750 }
    if name.hasPrefix(query) { return 700 }
    if startsWord(name, query) { return 600 }
    if startsWord(value("tags"), query) { return 500 }
    if startsWord(value("autoTags"), query) { return 450 }
    return 100
  }

  /// Whether `token` matches the field: at the start of a word of a word field, anywhere in others.
  func searchMatch(_ field: String, _ value: String, _ token: String) -> Bool {
    FakeAPI.searchWordFields.contains(field) ? startsWord(value, token) : value.contains(token)
  }

  /// Whether `token` starts a word of `value`: at its start, or after one of the word breaks.
  func startsWord(_ value: String, _ token: String) -> Bool {
    var from = value.startIndex
    while from <= value.endIndex, let found = value.range(of: token, range: from..<value.endIndex) {
      if found.lowerBound == value.startIndex { return true }
      if FakeAPI.searchWordBreaks.contains(value[value.index(before: found.lowerBound)]) { return true }
      guard found.lowerBound < value.endIndex else { break }
      from = value.index(after: found.lowerBound)
    }
    return false
  }

  // MARK: Asset kinds

  func kind(_ mime: String?, _ url: String?) -> String {
    if let url { return urlAssetType(url) }

    let mime = mimeType(mime)
    if FakeAPI.websiteTypes.contains(mime) { return "website" }
    if mime.hasPrefix("image/") || mime.hasPrefix("video/") || mime.hasPrefix("audio/") {
      return String(mime.split(separator: "/", omittingEmptySubsequences: false)[0])
    }
    if mime.hasPrefix("text/") { return "plaintext-document" }
    if mime.contains("pdf") || mime.contains("document") { return "multimedia-document" }

    return "file"
  }

  /// A URL upload's type: the type of its path's file extension (`MockURLAssetTypes.extensionTypes`),
  /// compared lower-case without the query or fragment, or `website` for any other extension or
  /// none. The mock fetches only URLs `serveURL` registered, so for any other URL the extension
  /// stands in for the fetched content's type.
  func urlAssetType(_ url: String) -> String {
    let path: String
    if let components = URLComponents(string: url) {
      path = components.percentEncodedPath
    } else {
      path = String(url.split(omittingEmptySubsequences: false, whereSeparator: { $0 == "?" || $0 == "#" })[0])
    }
    let segment = path.split(separator: "/", omittingEmptySubsequences: false).last.map(String.init) ?? ""
    guard let dot = segment.lastIndex(of: ".") else { return "website" }
    return MockURLAssetTypes.extensionTypes[segment[segment.index(after: dot)...].lowercased()] ?? "website"
  }

  // MARK: Creating assets

  func createAsset(
    _ options: J, _ queue: Bool, url: String? = nil, data: Data? = nil, open: Bool = false, type: String? = nil, bundle: Bool = false
  ) throws -> J {
    let options = options["parentId"].truthy ? asBundleSubAsset(options) : options
    try checkUpload(options)
    var folderId = options["folderId"]
    if options["folder"].truthy {
      folderId = try findFolderPath(options["folder"])
    } else if folderId.truthy {
      try checkFolder(assetsIdText(folderId))
    }
    let (externalId, versionExternalId) = try resolveOverwriteExternalId(options)
    let now = now()
    let mime = options["contentType"].string ?? ""
    let processing = options["processingOptions"].truthy ? options["processingOptions"].shallowCopy() : J.object()
    if processing["retainContent"].isNull {
      processing["retainContent"] = showProjectSettings()["settings"]["retainContent"]
    }
    let keep = processing.isObject && processing["retainContent"].bool == true
    var context = J.null
    if options["context"].isObject {
      let sent = options["context"]
      context = try selectContext(sent.has("items") ? sent["items"] : J.array(), description: sent["description"]) ?? .null
    }
    // Fields the API returns as null when they are not set.
    let asset = J([
      ("id", J(createId("asset"))), ("projectId", J(projectId)), ("parentId", options["parentId"]), ("parentPages", .array()),
      ("folderId", folderId), ("uploaderId", options["uploaderId"]), ("policyId", options["policyId"]),
      ("trashedAt", .null), ("versionExternalId", J(versionExternalId)), ("previousAssetId", .null),
      ("replacedByAssetId", .null), ("createdAt", J(now)), ("updatedAt", J(now)), ("name", options["name"]),
      ("externalId", J(externalId)), ("externalUrl", url.map { J($0) } ?? options["externalUrl"]),
      ("type", J(bundle ? "bundle" : type ?? kind(mime, url))), ("metadata", cleanMetadata(options["metadata"])),
      ("authorId", options["authorId"]),
      // Like the API, only the posts CalmLens uses are kept, and only while the content is held.
      ("context", context), ("tags", or(options["tags"], .array())),
      // Like the API, automatic tags and alt text are empty until automatic tagging runs, which
      // the mock does when the asset is decided (`withAutoTags`), unless altText was given on upload.
      ("autoTags", .array()), ("altText", trimmedAltText(options["altText"])),
      ("autoTaggingStatus", asksForAutoTagging(processing) ? "pending" : .null),
      ("visibility", options.has("visibility") ? options["visibility"] : "private"),
      // Set as the asset's events are added (addEvent).
      ("sequence", 0),
      ("bundle", bundle ? ["status": "open", "expiresAt": J(now + FakeAPI.bundleOpenMs)] : .null),
    ])
    asset.merge(sections(now: now, open: open, keep: keep, format: mime, size: data?.count))
    // An open bundle waits until it is completed.
    if bundle { asset["classification"]["status"] = "queued" }
    let id = asset["id"].string!
    state.assets[id] = asset
    let author = touchAuthor(asset)
    processingOptions[id] = processing
    if bundle {
      uploadedEvent(asset)
      if let author { return asset.merging([("author", author)]) }
      return asset
    }
    if let data {
      state.content[id] = StoredContent(type: mime, parts: [1: data])
      if !open { asset["content"].merge(rendering(asset, false)) }
    }
    var response = asset
    if !open { response = try uploadCompleted(asset, queue, .given(data)) }
    if let author { return response.merging([("author", author)]) }
    return response
  }

  /// The status an upload's own response (never the stored asset) reports for its author, like
  /// the API's (UploadAuthor.ts, `statusOf`): `active` for an author not seen before, and once a
  /// status's `statusUntil` has passed.
  func uploadAuthor(_ authorId: String) -> J {
    let stored = state.authors[authorId]
    if stored.isNull || (stored["statusUntil"].truthy && (stored["statusUntil"].double ?? 0) <= Double(now())) {
      return ["status": "active", "statusUntil": .null]
    }

    return ["status": stored["status"], "statusUntil": stored["statusUntil"]]
  }

  func sections(now: Int, open: Bool, keep: Bool, format: String, size: Int?) -> J {
    let content = J([
      ("status", J(keep ? "stored" : "temporary")), ("removalReason", .null), ("updatedAt", J(now)),
      ("safetyHold", .null), ("format", format.isEmpty ? .null : J(format)), ("extension", .null),
      // The mock decodes nothing, so the file's own details are unknown, and like the API, the
      // rendered file and preview come with processing.
      ("sizeInBytes", J(size)), ("checksums", .null), ("width", .null), ("height", .null),
      ("durationSeconds", .null), ("pageCount", .null), ("perceptualHash", .null),
      ("perceptualHashQuality", .null), ("metadata", .null), ("extractedText", .null),
      // The mock masks no words.
      ("maskedText", .null),
    ]).merge(J(FakeAPI.noRendering))
    return [
      "content": content,
      // Like the API, only an open upload counts the parts received.
      "upload": ["status": J(open ? "uploading" : "completed"), "updatedAt": J(now), "partsReceived": open ? J(1) : .null,
        "expiresAt": open ? J(now + FakeAPI.uploadExpiryMs) : .null],
      "classification": [
        "status": J(open ? "queued" : "processing"), "failureReason": .null, "updatedAt": J(now),
        // The mock never reads test inputs.
        "completedAt": .null, "progress": .null, "testInput": false,
        // Like the API, moderation's results are null until it decides, and a feature's result is
        // null until it has run.
        "moderation": [
          "decision": .null, "history": [], "decidedBy": .null,
          "flaggedCategories": [], "masked": false, "automated": .null, "review": .null,
          "pendingReview": .null, "regions": [],
          "raw": .null, "timeline": .null,
        ],
        "ocr": .null, "linkDetection": .null,
      ],
    ]
  }

  /// A whole file in one request: its type, then its size within the type's one-request limit.
  func createWhole(_ fields: J, _ data: Data, _ queue: Bool) throws -> J {
    if let existing = try findExistingAsset(fields) { return existing }
    try checkUpload(fields)
    try MockUploadLimits.check(fields["contentType"].string, data.count, inParts: false)
    return try createAsset(fields, queue, data: data)
  }

  /// Like the API: a declared `sizeInBytes` must be the size of the bytes sent.
  func checkDeclaredSize(_ declared: J, _ data: Data?) throws {
    if declared.isNull || declared.double == Double(data?.count ?? 0) { return }

    try fail(ErrorCodes.uploadPayloadInvalid, "sizeInBytes must match the upload payload size")
  }

  /// Like the API: the parts may not overshoot a declared total, and must reach it at the end.
  func totalSizeError(_ total: J, _ received: Int, _ final: Bool) -> String? {
    guard let total = total.double else { return nil }

    let received = Double(received)
    return received > total || (final && received != total) ? ErrorCodes.uploadSizeMismatch : nil
  }

  func checkPartSize(_ size: Int, _ final: Bool) throws {
    if final || size >= FakeAPI.minPart { return }

    try fail(ErrorCodes.uploadPayloadInvalid, "Multipart upload parts must be at least 5MiB except the final part.")
  }

  /// `POST .../assets` as the API reads it. Asset fields in the query are refused; then the
  /// `X-CalmLens-Upload` header picks the body: absent is JSON (text, a first text part or a URL),
  /// `content` an upload form with a whole file and `part` one with a first part.
  func createUpload(_ request: APIRequest) throws -> J {
    let query = request.query
    let inQuery = FakeAPIAssetsKeys.uploadOptionKeys.filter { query.has($0) }
    if !inQuery.isEmpty {
      try fail(
        ErrorCodes.uploadOptionsInQuery, "Send the asset's fields in the request body, not in the query string",
        details: ["fields": J(inQuery)])
    }
    var queue = query["wait"].bool == false
    guard let upload = request.upload else {
      if request.json.has("type") { return try createBundle(request.json) }
      // Like the API, a bundle's sub-assets are always queued: their bundle answers for them.
      if try checkBundleSubAsset(request.json) { queue = true }
      return try createFromJSON(request.json, queue)
    }

    if !["content", "part"].contains(upload) { try routeNotFound("POST", ["assets"]) }

    try readCounts(query, ["partNumber", "sizeInBytes", "totalSizeInBytes"])
    let (options, bytes) = try formFields(request.body, request.contentType)
    if try checkBundleSubAsset(options) { queue = true }
    let fields = options.merging([("contentType", query["contentType"])])
    let checksums: J = ["sha256": J(try sentSha256(query, "sha256")), "totalSha256": J(try sentSha256(query, "totalSha256"))]
    if upload == "content" {
      try checkDeclaredSize(query["sizeInBytes"], bytes)
      try checkSha256(checksums["sha256"].string, "part", bytes)
      return try createWhole(applyUploader(fields, bytes), bytes, queue)
    }

    return try startMultipart(
      applyUploader(fields.merging(query.slice(["isFinal", "totalSizeInBytes"])), bytes), bytes, queue,
      number: query.has("partNumber") ? query["partNumber"] : J(1), declared: query["sizeInBytes"], checksums: checksums,
      parallel: query["parallelParts"].bool == true)
  }

  /// The checksum the query sends as `name`, in lower case.
  func sentSha256(_ query: J, _ name: String) throws -> String? {
    if !query.has(name) { return nil }
    guard let sent = query[name].string, sent.utf8.count == 64, sent.allSatisfy({ $0.isASCII && $0.isHexDigit }) else {
      try invalid("validation/invalid-format", name, query[name])
    }
    return sent.lowercased()
  }

  /// Refuses bytes (one `part`, or the whole `file`) that don't have the checksum sent with them.
  func checkSha256(_ expected: String?, _ scope: String, _ data: Data) throws {
    guard let expected else { return }
    let received = Signing.sha256Hex(data)
    if received != expected {
      try fail(ErrorCodes.uploadChecksumMismatch, details: ["scope": J(scope), "expected": J(expected), "received": J(received)])
    }
  }

  /// `type: "bundle"` as the API creates one (privatePostUploadAsset.ts): an open bundle with no
  /// content, queued until it is completed, that can't be a sub-asset of another.
  func createBundle(_ json: J) throws -> J {
    if json["type"].string != "bundle" { try invalid("validation/invalid-value", "type", json["type"]) }
    if !json["name"].isString { try invalid("validation/invalid-type", "name", MockValidation.at(json, "name")) }
    if !json["parentId"].isNull { try fail(ErrorCodes.bundleNested) }
    let fields = try applyUploader(json.except("type"))
    if let existing = try findExistingAsset(fields, whole: false) { return existing }
    return try createAsset(fields, true, bundle: true)
  }

  /// Whether an upload joins a bundle as one of its sub-assets, as the API takes one (Bundles.ts,
  /// `resolveBundleForSubAsset`): the project's bundle `parentId` names, still open, with room for
  /// another sub-asset; the fields the upload sent (`sent`) may not set its external ID, overwrite,
  /// returnExisting, folder, visibility or policy.
  @discardableResult
  func checkBundleSubAsset(_ sent: J) throws -> Bool {
    let parentId = sent["parentId"]
    if parentId.isNull { return false }
    guard let id = parentId.string else { try invalid("validation/invalid-type", "parentId", parentId) }
    if id.isEmpty { try invalid("validation/invalid-format", "parentId", parentId) }
    guard let bundle = ownAsset(id), bundle["trashedAt"].isNull else { try fail(ErrorCodes.assetNotFound, details: ["assetId": J(id)]) }
    if bundle["type"].string != "bundle" { try fail(ErrorCodes.bundleNotABundle) }
    let status = bundle["bundle"]["status"]
    if status.string != "open" { try fail(ErrorCodes.bundleClosed, details: ["status": status]) }
    if bundleSubAssets(bundle).count >= FakeAPI.maxBundleSubAssets {
      try fail(ErrorCodes.bundleTooManySubAssets, details: ["limit": J(FakeAPI.maxBundleSubAssets)])
    }
    if let field = FakeAPI.bundleSubAssetFieldsNotAllowed.first(where: { !sent[$0].isNull && sent[$0].bool != false }) {
      try fail(ErrorCodes.bundleSubAssetFieldNotAllowed, details: ["field": J(field)])
    }
    return true
  }

  func bundleSubAssets(_ bundle: J) -> [J] { projectAssets().filter { $0["parentId"].string == bundle["id"].string } }

  /// A sub-asset's fields as it is stored: the bundle's folder, visibility and policy, and its author
  /// unless the sub-asset names its own.
  func asBundleSubAsset(_ options: J) -> J {
    guard let bundle = ownAsset(options["parentId"].string) else { return options }
    return options.merging([
      ("folderId", bundle["folderId"]), ("visibility", bundle["visibility"]), ("policyId", bundle["policyId"]),
      ("authorId", options["authorId"].isNull ? bundle["authorId"] : options["authorId"]),
    ])
  }

  /// `POST /assets/:assetId/complete`, as the API completes a bundle (Bundles.ts, `completeBundle`):
  /// one that is still open and has a sub-asset. It takes no more sub-assets and is `processing` until its
  /// decision, which the mock makes as for any processing asset.
  func completeBundle(_ item: J) throws -> J {
    if item["type"].string != "bundle" { try fail(ErrorCodes.bundleNotABundle) }
    let status = item["bundle"]["status"]
    if status.string != "open" { try fail(ErrorCodes.bundleClosed, details: ["status": status]) }
    if bundleSubAssets(item).isEmpty { try fail(ErrorCodes.bundleEmpty) }
    item["bundle"] = item["bundle"].merging([("status", "completed")])
    item["classification"].merge([("status", "processing"), ("updatedAt", J(now()))])
    touch(item)
    if completesProcessing {
      try completeBundleChildren(item)
      try moderateStored(item, "complete", nil)
    }
    return item
  }

  /// An API-key upload through an uploader, as the API applies it: the uploader gives the
  /// folder (else the one the upload names, else the project's default) and visibility, which the
  /// upload can't change, and the processing options unless the upload sets its own, and refuses
  /// types and sizes it doesn't accept.
  func applyUploader(_ fields: J, _ data: Data? = nil) throws -> J {
    try checkProcessingOptions(fields["processingOptions"], "processingOptions")
    try checkUploadFolder(fields)
    if let policyId = fields["policyId"].string, !fields["parentId"].truthy { try findPolicy(policyId) }
    guard fields["uploaderId"].truthy else {
      return fields
    }

    guard let uploader = uploaders.values.first(where: { $0["id"] == fields["uploaderId"] }) else {
      try fail(ErrorCodes.uploaderNotFound)
    }
    if !uploader["enabled"].truthy { try fail(ErrorCodes.uploaderDisabled) }
    try checkUploaderFields(uploader, fields)
    try checkUploaderLimits(uploader, fields, data)
    let overrides = mergePatch(.object(), or(fields["processingOptions"], .object()))
    let defaultFolder = showProjectSettings()["settings"]["defaultFolderId"]
    let processing = mergePatch(uploader["processingOptions"], overrides)
    return fields.merging([
      ("folderId", or(uploader["folderId"], or(fields["folderId"], defaultFolder))),
      ("visibility", uploader["visibility"]),
      ("processingOptions", processing),
    ])
  }

  func checkUploaderFields(_ uploader: J, _ fields: J) throws {
    if uploader["folderId"].truthy && fields["folderId"].truthy && fields["folderId"] != uploader["folderId"] {
      try fail(ErrorCodes.uploaderFieldNotAllowed, details: ["field": "folderId"])
    }
    if uploader["folderId"].truthy && fields["folder"].truthy { try fail(ErrorCodes.uploaderFieldNotAllowed, details: ["field": "folder"]) }
    if fields["visibility"].truthy && fields["visibility"] != uploader["visibility"] {
      try fail(ErrorCodes.uploaderFieldNotAllowed, details: ["field": "visibility"])
    }
    // Like the API, replacing an asset by external ID is the uploader's to allow.
    guard fields["overwrite"].truthy && !uploader["allowOverwrite"].truthy else { return }

    try fail(ErrorCodes.uploaderFieldNotAllowed, details: ["field": "overwrite"])
  }

  func checkUploaderLimits(_ uploader: J, _ fields: J, _ data: Data?) throws {
    let allowed = uploader["allowedContentTypes"]
    let type = fields["contentType"]
    if allowed.truthy && type.truthy
      && !allowed.items.contains(where: { FileTypes.matches($0.string ?? "", type.string ?? "") })
    {
      try fail(
        ErrorCodes.uploadUnsupportedType,
        details: ["source": "uploader", "contentType": type, "allowedContentTypes": allowed])
    }
    let byType = uploader["byType"]
    let typeLimits = Dictionary(uniqueKeysWithValues: byType.keys.map { ($0, byType[$0]["maxSizeInBytes"].int) })
    let limit = FileTypes.largest(typeLimits, type.string ?? "").map { J($0) } ?? uploader["maxSizeInBytes"]
    let size = fields["totalSizeInBytes"].truthy ? fields["totalSizeInBytes"].double : data.map { Double($0.count) }
    if let limitValue = limit.double, let size, size > limitValue {
      try fail(ErrorCodes.uploadTooLarge, details: ["limitBytes": limit, "source": "uploader"])
    }
  }

  /// A JSON create: text as `content` or a first `part` (`{ plainText, type }`), or a URL.
  func createFromJSON(_ json: J, _ queue: Bool) throws -> J {
    if !json["name"].isString { try invalid("validation/invalid-type", "name", MockValidation.at(json, "name")) }
    guard let key = ["content", "part"].first(where: { json.has($0) }) else {
      return try createFromURL(applyUploader(json), queue)
    }

    var text = json[key]
    // As the API does, `content` text without a type is `text/plain`; a part needs its type.
    if key == "content" && text.isObject && !text.has("type") { text = text.merging([("type", "text/plain")]) }
    try checkPlainText(key, text)
    let fields = json.except("content", "part", "sizeInBytes", "totalSizeInBytes").merging([("contentType", text["type"])])
    let data = Data((text["plainText"].string ?? "").utf8)
    if key == "content" { return try createWhole(applyUploader(fields, data), data, queue) }

    var number = 1
    if text.has("partNumber") { number = try checkCount("part.partNumber", text["partNumber"]) }
    var sizes: [String: J] = [:]
    for name in ["sizeInBytes", "totalSizeInBytes"] {
      sizes[name] = .null
      if json.has(name) { sizes[name] = J(try checkCount(name, json[name])) }
    }
    let part = fields.merging([("isFinal", J(text["isFinal"].bool == true)), ("totalSizeInBytes", sizes["totalSizeInBytes"]!)])
    return try startMultipart(applyUploader(part, data), data, queue, number: J(number), declared: sizes["sizeInBytes"]!)
  }

  /// Like the API's schema: JSON content is `{ plainText, type }`, and `content` text must hold
  /// more than whitespace.
  func checkPlainText(_ key: String, _ text: J) throws {
    if !text.isObject { try invalid("validation/invalid-value", key, text) }
    let plain = MockValidation.at(text, "plainText")
    guard let plainText = plain?.string else { try invalid("validation/invalid-type", "\(key).plainText", plain) }
    if key == "content" && plainText.unicodeScalars.allSatisfy({ CharacterSet.whitespacesAndNewlines.contains($0) }) {
      try invalid("validation/invalid-format", "\(key).plainText", plain)
    }
    if !text["type"].isString { try invalid("validation/invalid-type", "\(key).type", MockValidation.at(text, "type")) }
  }

  /// A URL upload: the mock fetches a URL `serveURL` registered, storing its content and typing it
  /// by its content type as an upload of those bytes would be, except that a web page is a
  /// `website` and stores nothing. Any other URL is typed by its path's extension, without content.
  func createFromURL(_ fields: J, _ queue: Bool) throws -> J {
    if let existing = try findExistingAsset(fields) { return existing }
    let url = fields["url"].string
    guard let key = url.flatMap({ FakeAPI.urlKey($0) }), let served = servedUrls[key] else {
      return try createAsset(fields, queue, url: url)
    }

    let type = kind(served.type, nil)
    if type == "website" { return try createAsset(fields, queue, url: url, type: type) }

    return try createAsset(
      fields.merging([("contentType", J(served.type))]), queue, url: url, data: served.bytes, type: type)
  }

  /// The asset fields in an upload form's options part, and the file's bytes. Like the API, a raw
  /// upload must be `multipart/form-data` (`request/unsupported-content-type`, 415), holding an
  /// `options` JSON object of known fields with a name, then a `file` part.
  func formFields(_ body: Data?, _ contentType: String?) throws -> (J, Data) {
    let mime = rubyStrip(
      (contentType ?? "").split(separator: ";", omittingEmptySubsequences: false).first.map(String.init) ?? ""
    ).lowercased()
    if mime != "multipart/form-data" {
      try fail(
        ErrorCodes.requestUnsupportedContentType,
        "Send a raw upload as multipart/form-data: an options part, then a file part.",
        details: ["contentType": mime.isEmpty ? .null : J(mime)])
    }
    guard let form = FakeAPI.uploadForm(body ?? Data(), contentType) else {
      try fail(ErrorCodes.uploadPayloadInvalid, "The upload form must hold an options part, then a file part")
    }

    guard let options = J.parse(form.0), options.isObject else {
      try fail(ErrorCodes.uploadPayloadInvalid, "The options part must be a JSON object with the asset's fields")
    }
    if let unknown = options.keys.first(where: { !FakeAPIAssetsKeys.uploadOptionKeys.contains($0) }) {
      try invalid("validation/unknown-field", "", options, key: unknown)
    }
    if !options["name"].isString { try invalid("validation/invalid-type", "name", MockValidation.at(options, "name")) }
    return (options, form.1)
  }

  /// In the API's order: a declared total, then a single final part as the whole upload, then the
  /// part itself. Whether to wait and the declared total are saved with an open upload.
  func startMultipart(_ fields: J, _ data: Data, _ queue: Bool, number: J, declared: J, checksums: J = J.object(),
    parallel: Bool = false) throws -> J
  {
    if let existing = try findExistingAsset(fields, whole: false) { return existing }
    try checkUpload(fields)
    if number.double != 1 { try fail(ErrorCodes.uploadUseUploadPart, "Send parts after the first to the upload part route") }
    try checkDeclaredSize(declared, data)
    try checkSha256(checksums["sha256"].string, "part", data)
    let total = fields["totalSizeInBytes"]
    let mime = fields["contentType"].string ?? ""
    let final = fields["isFinal"].bool == true
    let size = data.count
    // A declared total over the limit for parts could never finish.
    if let whole = total.int { try MockUploadLimits.check(mime, whole, inParts: true) }
    if final, let code = totalSizeError(total, size, true) { try fail(code) }
    if final { try checkSha256(checksums["totalSha256"].string, "file", data) }
    // Like the API, parts in any order need the file's size and the first part's, and more than one part.
    let parallel = parallel && !final
    if parallel {
      guard let whole = total.int, !declared.isNull else {
        try fail(ErrorCodes.uploadPayloadInvalid, "parallelParts needs totalSizeInBytes and sizeInBytes")
      }
      if whole <= size { try fail(ErrorCodes.uploadSizeMismatch) }
    }
    try MockUploadLimits.check(mime, size, inParts: true)
    try checkPartSize(size, final || parallel)
    if !final, let code = totalSizeError(total, size, false) { try fail(code) }

    let asset = try createAsset(fields, queue, data: data, open: !final)
    if !final {
      state.uploads[asset["id"].string!] = [
        "queue": J(queue), "total": total, "totalSha256": checksums["totalSha256"], "partSize": parallel ? J(size) : .null,
        "checksums": ["1": checksums["sha256"]],
      ]
    }
    return asset
  }

  // MARK: Moderation

  /// A completed upload of a processing asset: moderated for the `upload` trigger, with
  /// `asset.uploaded` (the asset before moderation) and then the processing events.
  @discardableResult
  func uploadCompleted(_ asset: J, _ queue: Bool, _ bytes: ModerationBytes = .stored) throws -> J {
    let decision = try decisionFor(asset, "upload", queue, bytes)
    let format = asset["content"]["format"]
    if decision.status != "pending" { try decided(asset, decision) }
    uploadedEvent(asset, format)
    recordProcessingEvents(asset, decision)
    return settleVersion(asset)
  }

  /// `asset.uploaded`, with the asset before moderation.
  func uploadedEvent(_ asset: J, _ format: J? = nil) {
    addEvent([
      "type": "asset.uploaded", "severity": "low", "assetId": asset["id"],
      "facts": [
        ["key": "asset-type", "value": asset["type"]], assetNameFact(asset), ["key": "file-format", "value": format ?? asset["content"]["format"]],
      ],
    ])
  }

  /// Asks `moderate` how to decide `asset`, with its content: `bytes` when the caller has them,
  /// otherwise the stored parts in order (none once the content is removed).
  func decisionFor(_ asset: J, _ trigger: String, _ queued: Bool, _ bytes: ModerationBytes = .stored) throws -> MockDecision {
    // Like the API, an upload that is always moderated in the background is queued even when the
    // caller waits.
    let queued = queued || (trigger == "upload" && classifiesInBackground(asset))
    let content: Data?
    switch bytes {
    case .stored: content = storedBytes(asset)
    case .given(let data): content = data
    }
    guard let moderate else { return try MockDecision(defaultModeration(trigger, queued)) }

    let text = content != nil && asset["type"].string == "plaintext-document" ? String(decoding: content!, as: UTF8.self) : nil
    let input = MockModerationInput(
      asset: try JSONCoding.decode(Asset.self, from: asset.copy().json), content: .init(bytes: content, text: text),
      trigger: trigger, queued: queued)
    return try moderate(input)
  }

  /// Like the API: audio, video, documents, websites and plain text over 4 MiB are always
  /// moderated in the background, even when the caller waits.
  func classifiesInBackground(_ asset: J) -> Bool {
    let type = asset["type"].string ?? ""
    return ["audio", "video", "multimedia-document", "website"].contains(type)
      || (type == "plaintext-document" && (asset["content"]["sizeInBytes"].double ?? 0) > 4 * 1024 * 1024)
  }

  /// Without `moderate`, queued work stays pending until completed, which allows it.
  func defaultModeration(_ trigger: String, _ queued: Bool) -> String { queued && trigger != "complete" ? "pending" : "allowed" }

  /// Applies `decision` to `asset` with its report. The mock reads nothing in an image, so a
  /// decided image reports what the decision supplies (`withOcr`, `withLinkDetection`,
  /// `withPersonDetection`, `withFaceDetection`), and no people or faces without them, for the
  /// features its upload ran: OCR and person and face detection when turned on, link detection
  /// unless turned off. Like the API, a face has its `ageRange` only when the upload asked for age
  /// estimation. A decided text asset (`plaintext-document`) reports the links in its text, read as
  /// the API reads them, or the decision's links instead, and never QR codes, unless its upload
  /// turned link detection off. An asset that asks for automatic tagging is then tagged (`withAutoTags`).
  @discardableResult
  func decided(_ asset: J, _ decision: MockDecision) throws -> J { withAutoTags(try decidedWithFindings(asset, decision)) }

  /// Whether an upload asks for automatic tagging: by its own option, else the project's setting.
  func asksForAutoTagging(_ processing: J) -> Bool {
    if let own = processing["features"]["autoTagging"]["enabled"].bool { return own }
    return showProjectSettings()["settings"]["autoTaggingEnabled"].bool == true
  }

  /// Like the API's automatic tagging, at once instead of in a job: a decided asset that asks for it
  /// gets fake tags (`mock` and its type) and alt text (`A mock description of <name>`) when it is
  /// shown, is a type tagging describes and keeps its content; otherwise its tagging is `skipped`.
  @discardableResult
  func withAutoTags(_ asset: J) -> J {
    guard asset["autoTaggingStatus"].string == "pending" && asset["parentId"].isNull else { return asset }

    let taggable =
      FakeAPI.autoTaggedTypes.contains(asset["type"].string ?? "")
      && ["allowed", "limited", "age-restricted"].contains(asset["classification"]["moderation"]["decision"].string ?? "")
      && asset["content"]["status"].string == "stored"
    if !taggable {
      asset["autoTaggingStatus"] = "skipped"
      return asset
    }
    return asset.merge([
      ("autoTags", ["mock", asset["type"]]),
      ("altText", or(asset["altText"], J("A mock description of \(rubyText(asset["name"]))"))),
      ("autoTaggingStatus", "done"),
    ])
  }

  /// The `auto-tag` batch operation, like the API's requestAutoTagging: an asset not described yet
  /// asks for automatic tagging from now on and is tagged in place, as `withAutoTags` tags an
  /// upload once it is decided; one still being processed stays `pending` until then. A child
  /// asset, or one already described, is left as it is.
  func requestAutoTagging(_ asset: J) {
    if asset["parentId"].truthy || asset["autoTaggingStatus"].string == "done" || !rubyArray(asset["autoTags"]).isEmpty {
      return
    }

    let id = asset["id"].string ?? ""
    let options = processingOptions[id].isObject ? processingOptions[id] : J.object()
    let features = options["features"].isObject ? options["features"] : J.object()
    processingOptions[id] = options.merging([("features", features.merging([("autoTagging", ["enabled": true])]))])
    asset["autoTaggingStatus"] = "pending"
    if !asset["classification"]["moderation"]["decision"].isNull { withAutoTags(asset) }
    touch(asset)
  }

  @discardableResult
  func decidedWithFindings(_ asset: J, _ decision: MockDecision) throws -> J {
    // Read before the outcome removes content kept only for processing.
    let (image, text) = decidedContent(asset)
    try applyOutcome(asset, decision.status, "policy", decision.report(now()))
    let classification = asset["classification"]
    let type = asset["type"].string ?? ""
    guard classification["status"].string == "completed" && ["image", "plaintext-document"].contains(type) else {
      return asset
    }

    let processing = processingOptions[asset["id"].string ?? ""]
    let features = processing.isObject && processing["features"].isObject ? processing["features"] : J.object()
    func setting(_ name: String) -> Bool? { features[name].isObject ? features[name]["enabled"].bool : nil }
    if let image { matchHashLists(asset, image) }
    if setting("linkDetection") != false { classification["linkDetection"] = linkDetection(asset, decision, text) }
    if type == "plaintext-document" { return asset }

    if setting("ocr") == true {
      let ocr = decision.ocrFindings ?? ["text": .null, "textRegions": []]
      classification["ocr"] = ["status": "evaluated", "textRegions": ocr["textRegions"]]
      if !ocr["text"].isNull && asset["content"]["status"].string == "stored" {
        asset["content"]["extractedText"] = ["type": "string", "content": ocr["text"]]
      }
    }
    if setting("personDetection") == true {
      classification["personDetection"] = ["status": "evaluated", "people": decision.personFindings ?? []]
    }
    if setting("faceDetection") == true {
      let ages = features["faceDetection"]["ageEstimation"].bool == true
      let faces = (decision.faceFindings?.items ?? []).map { ages ? $0 : $0.except("ageRange") }
      classification["faceDetection"] = ["status": "evaluated", "faces": J(faces)]
      let rule = features["faceDetection"]["require"]
      if rule.isObject { classification["faceDetection"].merge(faceRequirementResult(rule, faces)) }
    }
    return asset
  }

  /// Like evaluateFaceRequirement in the API: how detected faces compare with the upload's rule. A
  /// face counts from 0.9 confidence and a tenth of the image's width.
  func faceRequirementResult(_ rule: J, _ faces: [J]) -> J {
    let count = faces.filter { ($0["confidence"].double ?? 0) >= 0.9 && ($0["box"]["width"].double ?? 0) >= 0.1 }.count
    if count < (rule["min"].int ?? 0) { return ["requirement": "not-met", "unmetReason": "too-few"] }
    if count > (rule["max"].int ?? Int.max) { return ["requirement": "not-met", "unmetReason": "too-many"] }
    return ["requirement": "met"]
  }

  /// Whether an asset falls short of its upload's face rule, so it isn't delivered.
  func requirementUnmet(_ item: J) -> Bool { item["classification"]["faceDetection"]["requirement"].string == "not-met" }

  /// Like decisionEvent in the API: an image short of its upload's rule isn't reported as allowed.
  /// `facts` go ahead of the event's own.
  func decisionEvent(_ item: J, _ status: String) -> (type: String, severity: String, facts: [J]) {
    if requirementUnmet(item) && !["blocked", "purged"].contains(status) {
      return (
        "asset.requirement-not-met", "low",
        [
          ["key": "feature", "value": "face-detection"],
          ["key": "unmet-reason", "value": item["classification"]["faceDetection"]["unmetReason"]],
          ["key": "moderation-status", "value": J(status)],
        ])
    }
    // Like the event catalog: only allowing and limiting are low severity.
    return ("asset.\(status)", ["allowed", "limited"].contains(status) ? "low" : "high", [])
  }

  /// What a decision reads of an asset's content: an image's bytes (else nil) and a text asset's
  /// text (else empty).
  func decidedContent(_ asset: J) -> (Data?, String) {
    let type = asset["type"].string
    return (type == "image" ? storedBytes(asset) : nil, type == "plaintext-document" ? assetText(asset) : "")
  }

  /// What link detection reports for a decided asset: the decision's findings, and in a text asset
  /// no QR codes and, unless the decision supplies links, the links in `text` as the API reads them.
  func linkDetection(_ asset: J, _ decision: MockDecision, _ text: String) -> J {
    var found = decision.linkFindings
    if asset["type"].string == "plaintext-document" {
      let links = found.map { $0["links"] } ?? J(TextLinks.links(text).map { link -> J in ["url": J(link), "source": "text"] })
      found = ["qrCodes": [], "links": links]
    }
    let report: J = ["status": "evaluated"]
    return report.merge(found ?? ["qrCodes": [], "links": []])
  }

  /// Like the API, a reply's context references the project's own assets, each read for its text:
  /// a text asset's own text or the text found in it. Only the references CalmLens uses are kept:
  /// the most recent ones, newest first, while `contextUsedItems` posts and
  /// `contextUsedCharacters` characters allow, returned oldest first. The newest is always kept. A
  /// reference to an asset the project doesn't have counts for nothing and is listed in
  /// `missingItems`; one to an asset whose content isn't retained is refused with
  /// `context/content-not-retained`. nil when nothing was sent, or nothing sent counts.
  func selectContext(_ items: J, description: J = .null) throws -> J? {
    var described: String?
    if !description.isNull {
      guard let text = description.string else { try invalid("validation/invalid-type", "context.description", description) }
      let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
      if trimmed.isEmpty { try invalid("validation/too-small", "context.description", description) }
      // The API counts UTF-16 units.
      if trimmed.utf16.count > 1_000 { try invalid("validation/too-big", "context.description", description) }
      described = trimmed
    }
    let list = rubyArray(items)
    // Like the API's schema, a reference that isn't an asset ID is refused before any lookup.
    for (index, item) in list.enumerated() {
      let assetId = item.isObject ? item["assetId"].string : nil
      if let assetId, matches(assetId, FakeAPI.assetIdPattern) { continue }

      let path = "context.items.\(index)"
      if !item.isObject { try invalid("validation/invalid-type", path, item) }
      if assetId == nil { try invalid("validation/invalid-type", "\(path).assetId", MockValidation.at(item, "assetId")) }
      try invalid("validation/invalid-format", "\(path).assetId", item["assetId"])
    }
    var posts: [(J, Int)] = []
    var missing: [J] = []
    for item in list {
      let assetId = item["assetId"].string ?? ""
      let asset = state.assets[assetId]
      if asset.isNull || asset["projectId"].string != projectId {
        missing.append(["assetId": J(assetId)])
        continue
      }

      let content = asset["content"]
      let status = content["status"].string
      if status == "temporary" || (status == "removed" && content["removalReason"].string == "retention") {
        try fail(ErrorCodes.contextContentNotRetained, details: ["assetId": J(assetId)])
      }
      posts.append((["assetId": J(assetId)], contextText(asset).unicodeScalars.count))
    }
    var selected: [J] = []
    var characters = 0
    for (item, length) in posts.reversed() {
      if selected.count == FakeAPI.contextUsedItems
        || (!selected.isEmpty && characters + length > FakeAPI.contextUsedCharacters)
      {
        break
      }

      selected.insert(item, at: 0)
      characters += length
    }
    if selected.isEmpty && missing.isEmpty && described == nil { return nil }

    let used: J = missing.isEmpty ? ["items": J(selected)] : ["items": J(selected), "missingItems": J(missing)]
    if let described { used["description"] = J(described) }
    return used
  }

  /// An earlier post's text, to the most CalmLens reads of one post; empty once its content is gone.
  func contextText(_ asset: J) -> String {
    var scalars = String.UnicodeScalarView()
    scalars.append(contentsOf: rubyStrip(assetText(asset)).unicodeScalars.prefix(FakeAPI.contextMaxItemCharacters))
    return String(scalars)
  }

  /// The text keyword search matches as `content.extractedText`: only while the content is stored.
  func retainedText(_ asset: J) -> String {
    asset["content"]["status"].string == "stored" ? assetText(asset) : ""
  }

  /// A text asset's stored bytes as UTF-8, or else its inline extracted text (such as OCR); empty
  /// once its content is gone.
  func assetText(_ asset: J) -> String {
    let bytes = asset["type"].string == "plaintext-document" ? storedBytes(asset) : nil
    let extracted = asset["content"]["extractedText"]
    if let bytes, !bytes.isEmpty { return String(decoding: bytes, as: UTF8.self) }
    if extracted.isObject && extracted["type"].string == "string" { return rubyText(extracted["content"]) }
    return ""
  }

  /// An asset's stored content, its parts in order, or nil once it is removed.
  func storedBytes(_ asset: J) -> Data? {
    guard asset["content"]["status"].string != "removed", let stored = state.content[asset["id"].string ?? ""] else {
      return nil
    }
    return stored.parts.sorted { $0.key < $1.key }.reduce(into: Data()) { $0.append($1.value) }
  }

  /// Gives a decided image its hash and the project's hash list matches, as the API records them
  /// (AssetClassification.ts, HashMatching.ts and HashList.ts). The mock computes no PDQ hash: an
  /// image's `content.perceptualHash` is the SHA-256 of its bytes in lowercase hex, with quality
  /// 100, unless `setPerceptualHash` declared one for those bytes. An entry matches a hash up to 31
  /// bits away, so different images' SHA-256 stand-ins never match, and an entry taken from an
  /// image matches the same bytes at distance 0. Hashes below quality 50 never match. A match takes
  /// its list's action, except that a block list only flags matches more than 16 bits away;
  /// blocking matches come first, then the closest. A block raises an allowed, limited or
  /// age-restricted decision to `blocked`, with `source: "hash-list"`, and a flag only records the match.
  func matchHashLists(_ asset: J, _ bytes: Data) {
    let (hash, quality) =
      perceptualHashes[bytes] ?? (sha256Hex(bytes), 100)
    asset["content"].merge([("perceptualHash", J(hash)), ("perceptualHashQuality", J(quality))])
    var found: [(match: J, block: Bool, distance: Int, index: Int)] = []
    for entry in state.hashListEntries.values {
      let list = state.hashLists[entry["hashListId"].string ?? ""]
      let entryQuality = entry["quality"]
      guard !list.isNull && quality >= FakeAPI.hashMatchMinQuality
        && (entryQuality.isNull || (entryQuality.double ?? 0) >= Double(FakeAPI.hashMatchMinQuality))
      else { continue }

      let distance = hexBitDistance(hash, entry["hash"].string ?? "")
      if distance > FakeAPI.hashMatchMaxDistance { continue }

      let action = list["action"].string == "block" && distance <= FakeAPI.hashBlockMaxDistance ? "block" : "flag"
      let match: J = [
        "source": "hash-list", "hashListId": entry["hashListId"], "hashListEntryId": entry["id"],
        "distance": J(distance), "action": J(action),
      ]
      found.append((match, action == "block", distance, found.count))
    }
    // A stable sort: blocking matches first, then the closest, then in the order the entries were added.
    let matches = found.sorted {
      ($0.block ? 0 : 1, $0.distance, $0.index) < ($1.block ? 0 : 1, $1.distance, $1.index)
    }.prefix(FakeAPI.maxRecordedHashMatches).map(\.match)
    if matches.isEmpty { return }

    let moderation = asset["classification"]["moderation"]
    if matches.contains(where: { $0["action"].string == "block" })
      && ["allowed", "limited", "age-restricted"].contains(moderation["decision"].string ?? "")
    {
      moderation["decision"] = "blocked"
      if moderation["automated"].isObject {
        moderation["automated"].merge([("decision", "blocked"), ("source", "hash-list")])
      }
    }
    moderation["raw"] = or(moderation["raw"], .object()).merging([("hashMatches", J(Array(matches)))])
  }

  /// Asks `moderate` (unless `decision` is given) and settles a processing asset: a decision and
  /// its events, or nothing for `pending`.
  @discardableResult
  func moderateStored(_ asset: J, _ trigger: String, _ decision: MockDecision? = nil) throws -> J {
    let resolved: MockDecision
    if let decision {
      resolved = decision
    } else if asset["type"].string == "bundle" {
      resolved = try bundleDecision(asset, trigger)
    } else {
      resolved = try decisionFor(asset, trigger, true)
    }
    if resolved.status == "pending" { return asset }

    try decided(asset, resolved)
    recordProcessingEvents(asset, resolved)
    return settleVersion(asset)
  }

  func completeBundleChildren(_ bundle: J) throws {
    let children = bundleSubAssets(bundle).sorted { lhs, rhs in
      let lc = lhs["createdAt"].double ?? 0
      let rc = rhs["createdAt"].double ?? 0
      if lc != rc { return lc < rc }
      return (lhs["id"].string ?? "") < (rhs["id"].string ?? "")
    }
    for child in children where child["classification"]["status"].string == "processing" && child["upload"]["status"].string == "completed" {
      try moderateStored(child, "complete", nil)
    }
  }

  private static func bundleOutcomeRank(_ status: String?) -> Int {
    switch status {
    case "purged": 6
    case "blocked": 5
    case "failed": 4
    case "pending": 3
    case "age-restricted": 2
    case "limited": 1
    default: 0
    }
  }

  func bundleDecision(_ bundle: J, _ trigger: String) throws -> MockDecision {
    let children = bundleSubAssets(bundle).sorted { lhs, rhs in
      let lc = lhs["createdAt"].double ?? 0
      let rc = rhs["createdAt"].double ?? 0
      if lc != rc { return lc < rc }
      return (lhs["id"].string ?? "") < (rhs["id"].string ?? "")
    }
    if children.isEmpty { return try decisionFor(bundle, trigger, true) }

    var winning = "allowed"
    var childOutcomes: [String] = []
    childOutcomes.reserveCapacity(children.count)
    for child in children {
      let clsStatus = child["classification"]["status"].string ?? ""
      let childDecision = child["classification"]["moderation"]["decision"].string
      let effective: String
      if childDecision == "purged" {
        effective = "purged"
      } else if childDecision == "blocked" {
        effective = "blocked"
      } else if clsStatus == "failed" {
        effective = "failed"
      } else if clsStatus == "completed", let childDecision, childDecision != "pending" {
        effective = childDecision
      } else {
        effective = "pending"
      }
      childOutcomes.append(effective)
      if Self.bundleOutcomeRank(effective) > Self.bundleOutcomeRank(winning) {
        winning = effective
      }
    }
    if winning == "pending" || winning == "failed" { return try MockDecision(winning) }

    var decision = try MockDecision(winning)
    if winning != "allowed" {
      var flagScores: [String: Double] = [:]
      for (index, child) in children.enumerated() where childOutcomes[index] == winning {
        let mod = child["classification"]["moderation"]
        let rawCats = mod["raw"]["categories"]
        for catValue in mod["flaggedCategories"].items {
          guard let cat = catValue.string else { continue }
          let rawScore = rawCats[cat]["score"].double
          let score = rawScore.flatMap { $0 >= 0.5 ? $0 : nil } ?? 1.0
          if let prev = flagScores[cat] {
            if score > prev { flagScores[cat] = score }
          } else {
            flagScores[cat] = score
          }
        }
      }
      for cat in flagScores.keys.sorted() {
        decision = try decision.flag(cat, flagScores[cat]!)
      }
    }
    var bestRegions: [String: J] = [:]
    let winningRank = Self.bundleOutcomeRank(winning)
    for child in children {
      for entry in child["classification"]["moderation"]["regions"].items {
        guard let reg = entry["region"].string, !reg.isEmpty,
          let regStatus = entry["status"].string, Self.bundleOutcomeRank(regStatus) > winningRank
        else { continue }
        if let prev = bestRegions[reg] {
          if Self.bundleOutcomeRank(regStatus) > Self.bundleOutcomeRank(prev["status"].string) {
            bestRegions[reg] = entry
          }
        } else {
          bestRegions[reg] = entry
        }
      }
    }
    for reg in bestRegions.keys.sorted() {
      let entry = bestRegions[reg]!
      decision = try decision.region(
        entry["region"].string ?? reg, entry["status"].string ?? "limited",
        rule: entry["rule"].string ?? "", category: entry["category"].string)
    }
    var uncertainCategories: Set<String> = []
    var hasUncertain = false
    var hasSampled = false
    for child in children {
      let review = child["classification"]["moderation"]["pendingReview"]
      guard review.isObject else { continue }
      let reason = review["reason"].string
      if reason == "uncertain" {
        hasUncertain = true
        for catValue in review["uncertainCategories"].items {
          if let cat = catValue.string { uncertainCategories.insert(cat) }
        }
      } else if reason == "sampled" {
        hasSampled = true
      }
    }
    if hasUncertain {
      let ordered = MockClassification.categories.filter { uncertainCategories.contains($0) }
      decision = try decision.pendingReview("uncertain", uncertainCategories: ordered)
    } else if hasSampled {
      decision = try decision.pendingReview("sampled")
    }
    return decision
  }

  /// The events the pipeline records when it settles an asset (AssetClassification.ts and
  /// AssetErrorAlert.ts): `asset.classified` and the automated `asset.<status>`, or `asset.failed`.
  func recordProcessingEvents(_ item: J, _ decision: MockDecision) {
    if decision.status == "pending" { return }

    if decision.status == "failed" {
      let reason = item["classification"]["failureReason"]
      addEvent([
        "type": "asset.failed", "severity": "high", "assetId": item["id"],
        "actor": FakeAPI.automatedActor.copy(),
        "facts": [
          assetNameFact(item), ["key": "asset-type", "value": item["type"]],
          ["key": "previous-status", "value": "processing"],
          ["key": "failure-reason", "value": or(reason, "processing-error")],
        ],
      ])
      return
    }

    let flagged = decision.report()["automated"]["flaggedCategories"]
    // A hash list match can block what the decision allowed.
    let status = item["classification"]["moderation"]["decision"].string ?? decision.status
    addEvent([
      "type": "asset.classified", "severity": "low", "assetId": item["id"],
      "actor": FakeAPI.automatedActor.copy(),
      "facts": [
        ["key": "flagged-categories", "value": flagged.copy()],
        ["key": "moderation-status", "value": J(status)],
        ["key": "asset-type", "value": item["type"]], assetNameFact(item),
      ],
    ])
    let outcome = decisionEvent(item, status)
    let facts: [J] = [
      ["key": "flagged-categories", "value": flagged.copy()], ["key": "asset-type", "value": item["type"]], assetNameFact(item),
    ]
    addEvent([
      "type": J(outcome.type), "severity": J(outcome.severity),
      "assetId": item["id"], "actor": FakeAPI.automatedActor.copy(), "facts": J(outcome.facts + facts),
    ])
    recordHashMatch(item)
    reviewJoined(item)
  }

  /// Like AssetDecisionEvents.ts: `asset.hash-matched` for the closest match, after the decision.
  func recordHashMatch(_ item: J) {
    let match = item["classification"]["moderation"]["raw"]["hashMatches"][0]
    if match.isNull { return }

    let listId = match["hashListId"]
    let listName = state.hashLists[listId.string ?? ""]["name"]
    addEvent([
      "type": "asset.hash-matched", "severity": "high", "assetId": item["id"],
      "actor": FakeAPI.automatedActor.copy(),
      "facts": [
        ["key": "hash-list-id", "value": listId],
        [
          "key": "hash-list-name", "value": or(listName, ""),
          "url": J("https://calmlens.com/go/hash-list/\(FakeAPIAssetsKeys.component(rubyText(listId)))"),
        ],
        ["key": "distance", "value": match["distance"]],
        ["key": "match-action", "value": match["action"]],
        ["key": "asset-type", "value": item["type"]], assetNameFact(item),
      ],
    ])
  }

  /// Moves an asset to an outcome like the pipeline would: a decision finishes processing, `purged`
  /// deletes the content (with `purgeReason`, `policy` for the pipeline), and finished processing
  /// removes content kept only temporarily. A decided asset gets its rendered file and preview
  /// (with a ThumbHash for its placeholder), which go with its content. `report` is a decision's
  /// categories, score and policy.
  @discardableResult
  func applyOutcome(_ asset: J, _ outcome: String, _ purgeReason: String = "policy", _ report: J? = nil) throws -> J {
    let (processing, moderation) = try AssetRecord.statuses(outcome)
    let now = now()
    let decided = processing == "completed"
    let content = asset["content"]
    let purge = moderation == "purged" && content["status"].string != "removed"
    let remove = purge || (decided && content["status"].string == "temporary")
    // Like the API, an asset whose content is held has its rendered file and preview, completed by
    // its decision, and removing content (when processing finishes or by purging) removes them with
    // it, so no placeholder outlives the content. A safety hold withholds them.
    let held = content["status"].string != "removed" && !purge && !content["safetyHold"].truthy
    content.merge(held ? rendering(asset, decided) : J(FakeAPI.noRendering))
    if remove {
      forgetContent(asset)
      content.merge([
        ("status", "removed"), ("removalReason", J(purge ? purgeReason : "retention")), ("updatedAt", J(now)),
        ("extractedText", .null), ("maskedText", .null), ("metadata", .null),
      ])
      content.merge(J(FakeAPI.noRendering))
    }
    asset["upload"].merge([("status", "completed"), ("updatedAt", J(now))])
    updateClassification(asset["classification"], processing, moderation, now)
    if let report, !report.isNull {
      asset["classification"]["moderation"].merge(report.copy())
      recordAutomated(asset, report, now)
    } else if processing != "processing" {
      // Processing failed, or a reviewer decided first: a report made before then queues nothing.
      earlyReports.delete(asset["id"].string ?? "")
    }
    asset["updatedAt"] = J(now)
    return asset
  }

  /// Like the API, a failed asset says why (the mock has only `processing-error`).
  func updateClassification(_ classification: J, _ processing: String, _ moderation: String, _ now: Int) {
    classification.merge([
      ("status", J(processing)), ("failureReason", processing == "failed" ? "processing-error" : .null),
      ("updatedAt", J(now)), ("completedAt", processing == "completed" ? J(now) : .null),
    ])
    classification["moderation"]["decision"] = moderation == "pending" ? .null : J(moderation)
  }

  /// Like the API, the earlier posts CalmLens used go with the stored content.
  func forgetContent(_ item: J) {
    state.content.removeValue(forKey: item["id"].string ?? "")
    item["context"] = .null
  }

  /// Whether browsers play an audio or video upload's format as it is, so it is served as stored.
  func browserSafeMedia(_ format: String?) -> Bool { FakeAPI.browserSafeMediaFormats.contains(mimeType(format)) }

  /// A MIME type without parameters, in lower case.
  func mimeType(_ format: String?) -> String {
    let lower = (format ?? "").lowercased()
    return rubyStrip(lower.split(separator: ";", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? "")
  }

  /// The rendered file and preview the API reports for an asset with its content held (Asset.ts,
  /// getAssetRendered and getAssetPreview). Once uploaded, an image renders as itself with a preview
  /// that has no ThumbHash yet, and a PDF and browser-safe audio and video render as uploaded. Once
  /// processed, a website renders as its screenshot; a document or presentation as a PDF, with its
  /// first page as the preview; video and audio as a browser-safe file (MP4 or M4A unless browsers
  /// play the upload), audio with a waveform preview and video with no poster; and every preview has
  /// its ThumbHash. Text, spreadsheets and other files have neither. The mock decodes nothing, so
  /// sizes are unknown, audio has no peaks, and audio and video never get an adaptive stream; it
  /// transcribes nothing, so they never get captions.
  func rendering(_ asset: J, _ processed: Bool) -> J {
    renderedFile(asset, processed).merge([("hls", .null), ("captions", .null)])
  }

  /// The rendered file and preview of `rendering`.
  func renderedFile(_ asset: J, _ processed: Bool) -> J {
    let format = asset["content"]["format"]
    let mime = mimeType(format.string)
    let safe = browserSafeMedia(format.string)
    let type = asset["type"].string ?? ""
    let media = ["video", "audio"].contains(type)
    guard processed || type == "image" || mime == "application/pdf" || (media && safe) else {
      return J(FakeAPI.noRendering)
    }

    func rendered(_ kind: String, _ format: J) -> J { ["kind": J(kind), "format": format, "width": .null, "height": .null] }
    func preview(_ size: J = ["width": .null, "height": .null]) -> J {
      size.merge([("thumbhash", processed ? J(FakeAPI.thumbhash) : .null), ("averageColor", processed ? "#7f7f7f" : .null)])
    }
    switch type {
    case "image": return ["rendered": rendered("image", or(format, "image/png")), "preview": preview()]
    case "website": return ["rendered": rendered("image", "image/png"), "preview": preview()]
    case "multimedia-document":
      if FakeAPI.spreadsheetMimeTypes.contains(mime) { return J(FakeAPI.noRendering) }

      return ["rendered": rendered("pdf", "application/pdf"), "preview": processed ? preview() : .null]
    case "video": return ["rendered": rendered("video", safe ? format : "video/mp4"), "preview": .null]
    case "audio":
      let file = rendered("audio", safe ? format : "audio/mp4")
      if processed { file["peaks"] = .array() }
      return ["rendered": file, "preview": processed ? preview(FakeAPI.waveformSize.copy()) : .null]
    default: return J(FakeAPI.noRendering)
    }
  }

  // MARK: The /assets/:assetId routes

  func asset(_ method: String, _ parts: [String], _ query: J, _ json: J, _ body: Data?) throws -> Reply {
    let id = parts[safe: 1] ?? ""
    let action = parts[safe: 2]
    try checkAssetBody(method, action, json)
    let found = try routeAsset(method, action, id, query)
    // Every route but DELETE without an action has its asset.
    var item: J { found! }
    switch (method, action) {
    case ("GET", nil): return .json(try waitForDecision(item, query))
    case ("PATCH", nil): return .json(try update(item, json))
    case ("DELETE", nil): return .json(try deleteAsset(id, query))
    case ("POST", "restore"): return .json(try restoreAsset(item))
    case ("POST", "rollback"): return .json(try rollbackVersion(item))
    case ("GET", "versions"): return .json(try listVersions(item, query))
    case ("GET", "timeline"): return .json(try timeline(id, query))
    case ("DELETE", "content"): return .json(removeContent(item))
    case ("GET", "children"): return .json(try page(projectAssets().filter { $0["parentId"].string == id }, query, id))
    case ("GET", "similar"): return .json(try findSimilar(query))
    case ("POST", "classify-features"):
      let results = item["classification"]
      guard item["type"].string == "image", results["status"].string == "completed",
            json["features"]["personDetection"]["enabled"].bool == true || json["features"]["faceDetection"]["enabled"].bool == true else {
        try fail(ErrorCodes.validationInvalidRequest)
      }
      if item["content"]["status"].string != "stored" { try fail(ErrorCodes.assetContentUnavailable) }
      for (key, field) in [("personDetection", "people"), ("faceDetection", "faces")] {
        if json["features"][key]["enabled"].bool == true && results[key]["status"].string != "evaluated" {
          results[key] = ["status": "evaluated", field: []]
        }
      }
      return .json(item)
    case ("POST", "retry"): return .json(try retryAsset(item))
    case ("POST", "complete"): return .json(try completeBundle(item))
    case ("POST", "decisions"): return .json(try decideRequest(item, json))
    case ("POST", "review-requests"): return .http(try requestReview(item, json))
    case ("POST", "move"):
      // Like the API, a child asset stays in its parent's folder, moving only with it.
      if item["parentId"].truthy { try fail(ErrorCodes.assetChildNotMovable) }
      let folder = json["folder"]
      if folder.isNull ? !json.has("folderId") : json["folderId"].truthy {
        try fail(ErrorCodes.validationInvalidRequest, "Send either folderId or folder", details: ["field": "folderId"])
      }
      if !folder.isNull {
        try checkUploadFolder(["folder": folder])
        return .json(moveWithChildren(item, try findFolderPath(folder).string))
      }
      if json["folderId"].truthy { try checkFolder(assetsIdText(json["folderId"])) }
      return .json(moveWithChildren(item, json["folderId"].string))
    case ("GET", "parts"): return .json(try listParts(item))
    case ("POST", "parts"): return .json(try part(item, query, body))
    default: try routeNotFound(method, parts)
    }
  }

  /// The asset an `/assets/:assetId` route works on. Only the trash's own operations see an asset
  /// in the trash, each with `assets:trash` in its folder: retrieving with `includeTrashed`
  /// (whether or not the asset is in the trash) and restoring. DELETE finds its own asset
  /// (`deleteAsset`), as only `permanent=true` sees the trash.
  func routeAsset(_ method: String, _ action: String?, _ id: String, _ query: J) throws -> J? {
    if (method == "GET" && action == nil) || (method == "POST" && action == "decisions") {
      if !matches(id, FakeAPI.assetIdPattern) { try invalid("validation/invalid-format", "assetId", J(id)) }
    }
    if method == "DELETE" && action == nil { return nil }

    var retrieveTrashed = false
    if method == "GET" && action == nil { retrieveTrashed = try includeTrashed(query) }
    let restore = method == "POST" && action == "restore"
    let item = try findOwnAsset(id, includeTrashed: retrieveTrashed || restore)
    if retrieveTrashed || restore { try requireGrant("assets:trash", item["folderId"].string) }
    return item
  }

  /// `GET /assets/:assetId` with `waitFor=decision`: the API holds the answer until the decision is
  /// made or `waitTimeout` (1 to 30 seconds, default 30) passes. The mock decides nothing while it
  /// waits, so an unsettled asset moves the client's clock on by the wait, takes no real time, and
  /// is returned as it is.
  func waitForDecision(_ item: J, _ query: J) throws -> J {
    if query.has("waitFor") && query["waitFor"].string != "decision" {
      try invalid("validation/invalid-value", "waitFor", query["waitFor"])
    }
    var wait = 30
    if query.has("waitTimeout") { wait = try checkRange(query["waitTimeout"], "waitTimeout", 30) }
    if query.has("waitFor") && !["completed", "failed"].contains(item["classification"]["status"].string ?? "") {
      advance(Double(wait))
    }
    return item
  }

  @discardableResult
  func touch(_ item: J) -> J {
    item["updatedAt"] = J(now())
    return item
  }

  /// `GET /assets/:assetId/similar`: the mock keeps no search index or perceptual hashes, so it finds
  /// no similar assets and says so with `status: "unavailable"`, as the API does where similarity
  /// search isn't available.
  func findSimilar(_ query: J) throws -> J {
    let mode = query.has("mode") ? query["mode"] : J("similar")
    if !["similar", "duplicates"].contains(mode.string ?? "") { try invalid("validation/invalid-value", "mode", mode) }
    // The page size is coerced, as JavaScript's Number reads it.
    if query.has("pageSize") { _ = try checkRange(J(MockJsNumber.read(sentQuery("pageSize", .null))), "pageSize", 20) }
    return ["mode": mode, "items": [], "status": "unavailable"]
  }

  /// Like the API: an externalId stays unique in the project; null clears a field.
  func update(_ item: J, _ json: J) throws -> J {
    if json["externalId"].truthy, let holder = externalIdHolder(rubyText(json["externalId"]), item["id"].string) {
      try duplicateExternalId(holder)
    }
    // Like the API, null automatic tags are an empty list, and metadata omits null entries.
    let changes = json.except("id", "projectId", "upload", "classification", "content", "sequence")
    if changes.has("autoTags") && changes["autoTags"].isNull { changes["autoTags"] = .array() }
    if changes.has("metadata") {
      changes["metadata"] = changes["metadata"].isNull ? .object() : cleanMetadata(changes["metadata"])
    }
    return touch(item.merge(changes))
  }

  private func trimmedAltText(_ value: J) -> J {
    guard let text = value.string else { return .null }
    let trimmed = strip(text)
    return trimmed.isEmpty ? .null : J(trimmed)
  }

  /// Like the API: the record and report stay; stored content, extracted text, metadata, the
  /// rendered file and the preview go. Content already removed keeps its reason, and an
  /// `asset.content-removed` event is recorded either way, with the `batch-id` fact of the batch
  /// that removed it, if any.
  @discardableResult
  func removeContent(_ item: J, _ batchId: String? = nil) -> J {
    forgetContent(item)
    let content = item["content"]
    if content["status"].string == "removed" {
      content.merge(J(FakeAPI.noRendering))
    } else {
      let now = now()
      content.merge([
        ("status", "removed"), ("removalReason", "requested"), ("updatedAt", J(now)), ("extractedText", .null), ("maskedText", .null),
        ("metadata", .null),
      ])
      content.merge(J(FakeAPI.noRendering))
      item["updatedAt"] = J(now)
    }
    lifecycleEvent("asset.content-removed", item, batchId: batchId)
    return item
  }

  /// Like the API: back to processing, to be moderated again, with an `asset.retried` event.
  func retryAsset(_ item: J) throws -> J {
    guard item["classification"]["status"].string == "failed" && item["classification"]["moderation"]["decision"].isNull else {
      try fail(ErrorCodes.assetNotRetryable)
    }
    if item["content"]["status"].string == "removed" { try fail(ErrorCodes.assetContentUnavailable) }

    try applyOutcome(item, "pending")
    lifecycleEvent("asset.retried", item)
    return try moderateStored(item, "retry")
  }

  /// What an unfinished multipart upload has received.
  func listParts(_ item: J) throws -> J {
    let id = item["id"].string ?? ""
    let upload = state.uploads[id]
    guard !upload.isNull, let stored = state.content[id] else { try fail(ErrorCodes.uploadNotOpen) }
    let parts = stored.parts.sorted { $0.key < $1.key }.map { number, data -> J in
      ["partNumber": J(number), "sizeInBytes": J(data.count), "sha256": upload["checksums"][String(number)]]
    }
    return [
      "assetId": J(id), "parallel": J(!upload["partSize"].isNull), "partSizeInBytes": parts[0]["sizeInBytes"],
      "totalSizeInBytes": upload["total"], "expiresAt": item["upload"]["expiresAt"], "parts": J(parts),
    ]
  }

  /// Checks a part of an upload started with `parallelParts`, whose parts come in any order: nil when
  /// the upload has it already, otherwise whether it is the last one missing.
  func parallelPart(_ upload: J, _ partSize: Int, _ number: Int, _ size: Int, _ checksum: String?) throws -> Bool? {
    let total = upload["total"].int ?? 0
    let count = (total + partSize - 1) / partSize
    if number > count { try fail(ErrorCodes.uploadPartInvalidNumber, details: ["partCount": J(count), "receivedPartNumber": J(number)]) }
    let expected = number == count ? total - (count - 1) * partSize : partSize
    if size != expected {
      try fail(ErrorCodes.uploadSizeMismatch, details: ["expectedSizeInBytes": J(expected), "receivedSizeInBytes": J(size)])
    }
    let checksums = upload["checksums"]
    if !checksums.has(String(number)) { return checksums.keys.count + 1 == count }
    if let checksum, let stored = checksums[String(number)].string, stored != checksum {
      try fail(ErrorCodes.uploadPartConflict, details: ["partNumber": J(number)])
    }
    return nil
  }

  /// In the API's order: the upload must be open, parts arrive in order (in any order for one started
  /// with `parallelParts`), image totals and the declared total are checked, then the part itself
  /// (5 MiB unless it is the last).
  func part(_ item: J, _ query: J, _ body: Data?) throws -> J {
    try readCounts(query, ["partNumber", "sizeInBytes"])
    if item["upload"]["status"].string != "uploading" { try fail(ErrorCodes.uploadNotOpen) }
    let number = query["partNumber"]
    let expected = (item["upload"]["partsReceived"].int ?? 0) + 1
    let id = item["id"].string ?? ""
    let upload = state.uploads[id].isNull ? J.object() : state.uploads[id]
    let partSize = upload["partSize"].int
    let checksum = try sentSha256(query, "sha256")
    let data = body ?? Data()
    guard let partNumber = number.int, partSize != nil || partNumber == expected, partNumber <= FakeAPI.maxParts else {
      try fail(
        ErrorCodes.uploadPartInvalidNumber, "Expected part \(expected)",
        details: ["expectedPartNumber": J(expected), "receivedPartNumber": number])
    }
    var final = query["isFinal"].bool == true
    if let partSize {
      guard let last = try parallelPart(upload, partSize, partNumber, data.count, checksum) else { return item }
      final = last
    }
    try checkSha256(checksum, "part", data)
    try checkDeclaredSize(query["sizeInBytes"], body)
    let size = data.count
    let received = (item["content"]["sizeInBytes"].int ?? 0) + size
    try MockUploadLimits.check(item["content"]["format"].string, received, inParts: true)
    if let code = totalSizeError(upload["total"], received, final) { try fail(code) }
    try checkPartSize(size, final || partSize != nil)

    let stored: StoredContent
    if let existing = state.content[id] {
      stored = existing
    } else {
      stored = StoredContent(type: item["content"]["format"].string ?? "", parts: [:])
      state.content[id] = stored
    }
    stored.parts[partNumber] = data
    upload["checksums"][String(partNumber)] = J(checksum)
    if final, !upload["totalSha256"].isNull {
      let whole = stored.parts.sorted { $0.key < $1.key }.reduce(into: Data()) { $0.append($1.value) }
      do {
        try checkSha256(upload["totalSha256"].string, "file", whole)
      } catch {
        // Like the API, a file that isn't the one declared is removed.
        state.uploads.delete(id)
        state.content[id] = nil
        state.assets.delete(id)
        throw error
      }
    }
    let now = now()
    item["content"]["sizeInBytes"] = J(received)
    // Like the API, a completed upload no longer counts parts.
    item["upload"].merge([("updatedAt", J(now)), ("partsReceived", final ? .null : J(stored.parts.count))])
    if final { item["upload"]["expiresAt"] = .null }
    item["updatedAt"] = J(now)
    if !final { return item }

    state.uploads.delete(id)
    // `wait=false` queues the final part; without `wait`, the upload's saved choice applies.
    let queue = query.has("wait") ? query["wait"].bool == false : (upload["queue"].bool ?? false)
    try applyOutcome(item, "pending")
    return try uploadCompleted(item, queue)
  }

  // MARK: Helpers

  /// An ID-like value as text, as Ruby interpolates it.
  private func assetsIdText(_ value: J) -> String { value.string ?? value.jsonText }

  /// A value as Ruby's `to_s` gives it in text: empty for null.
  private func rubyText(_ value: J) -> String {
    if value.isNull { return "" }
    if let text = value.string { return text }
    if let whole = value.int { return String(whole) }
    return value.jsonText
  }

  /// `Array(value).join(' ')`, as keyword search reads a field.
  private func rubyJoined(_ value: J) -> String { rubyArray(value).map { rubyText($0) }.joined(separator: " ") }

  /// `Array(value)`: none for null, an array's items, else the value alone.
  private func rubyArray(_ value: J) -> [J] {
    if value.isNull { return [] }
    if let items = value.array { return items }
    if value.isObject { return value.entries.map { J([J($0.key), $0.value]) } }
    return [value]
  }

  /// Ruby's `a || b` on JSON values.
  private func or(_ value: J, _ fallback: J) -> J { value.truthy ? value : fallback }

  private func objectOrEmpty(_ value: J) -> J { value.truthy ? value : .object() }

  /// Ruby's `strip`: ASCII whitespace and NUL at either end.
  private func rubyStrip(_ text: String) -> String {
    text.trimmingCharacters(in: CharacterSet(charactersIn: " \t\n\u{0B}\u{0C}\r\0"))
  }

  /// The number of bits that differ between two hexadecimal numbers (Ruby's `to_i(16)`: the
  /// leading hexadecimal digits).
  private func hexBitDistance(_ left: String, _ right: String) -> Int {
    func digits(_ text: String) -> [UInt8] {
      var values: [UInt8] = []
      for character in text.trimmingCharacters(in: .whitespaces) {
        if character == "_" { continue }
        guard let value = character.hexDigitValue else { break }
        values.append(UInt8(value))
      }
      return values
    }
    var (a, b) = (digits(left), digits(right))
    let width = max(a.count, b.count)
    a = Array(repeating: 0, count: width - a.count) + a
    b = Array(repeating: 0, count: width - b.count) + b
    return zip(a, b).reduce(0) { $0 + ($1.0 ^ $1.1).nonzeroBitCount }
  }
}

/// Constants and helpers only this file uses.
private enum FakeAPIAssetsKeys {
  /// The asset fields an upload sends in its body (Ruby `Assets::UPLOAD_OPTION_KEYS`).
  static let uploadOptionKeys = [
    "name", "processingOptions", "visibility", "metadata", "tags", "altText", "authorId", "context", "externalId", "overwrite",
    "returnExisting", "parentId", "externalUrl", "folderId", "folder", "uploaderId", "policyId",
  ]

  /// A path segment percent-encoded, as `encodeURIComponent` does.
  static func component(_ text: String) -> String {
    let kept = Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()".utf8)
    var out = ""
    for byte in text.utf8 {
      if kept.contains(byte) { out.unicodeScalars.append(Unicode.Scalar(byte)) } else { out += String(format: "%%%02X", byte) }
    }
    return out
  }
}

extension Array {
  fileprivate subscript(safe index: Int) -> Element? { indices.contains(index) ? self[index] : nil }
}
