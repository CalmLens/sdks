import CalmLensServer
import Foundation

// Policies, from Ruby `fake_api.rb` (`new_policy` to `set_policy_automatic_updates`).
//
// The project starts on the organisation's own General preset policy, following automatic updates
// (mode `live`). The mock's presets have one release, version 1, with `presetSettings`. A stored
// policy is the API's shape without `projectIds`, with its preset's `id`, `version` and `own`,
// whether it follows its preset (`followsPreset`) and its reset `baseline`.
extension FakeAPI {
  /// A built-in preset's display name, nil for a preset the mock doesn't know.
  private func presetName(_ id: String) -> String? { FakeAPI.presetNames.first { $0.0 == id }?.1 }

  @discardableResult
  func newPolicy(_ name: String, _ settings: J, description: String = "", followsPreset: Bool = false, preset: J? = nil) -> J {
    let time = now()
    let item = J([
      ("id", J(createId("pol"))), ("name", J(name)), ("description", J(description)), ("settings", settings),
      ("revision", J(1)), ("followsPreset", J(followsPreset)), ("preset", preset ?? .null),
      ("baseline", settings.copy()), ("createdAt", J(time)), ("updatedAt", J(time)),
    ])
    policies[item["id"].string!] = item
    return item
  }

  /// The project's policy, after creating the organisation's own General policy on first use.
  @discardableResult
  func ensurePolicies() -> String {
    if let id = projectPolicyId { return id }
    let preset = J([("id", J("general-community")), ("version", J(1)), ("own", J(true))])
    let id = newPolicy(
      presetName("general-community")!, FakeAPI.presetSettings.copy(), followsPreset: true, preset: preset
    )["id"].string!
    projectPolicyId = id
    return id
  }

  /// A stored policy as the API shows it: an own preset policy is `live` while it follows its
  /// preset and `pinned` otherwise; any other preset policy is a `copy`.
  func showPolicy(_ item: J) -> J {
    let shown = item.except("baseline", "followsPreset")
    let preset = item["preset"]
    if preset.truthy {
      let mode = preset["own"].truthy ? (item["followsPreset"].truthy ? "live" : "pinned") : "copy"
      shown["preset"] = J([
        ("id", preset["id"]), ("version", preset["version"]), ("latestVersion", J(1)), ("mode", J(mode)),
      ])
    }
    return shown.merging([("projectIds", item["id"].string == projectPolicyId ? J([projectId]) : J.array())])
  }

  @discardableResult
  func findPolicy(_ id: String) throws -> J {
    ensurePolicies()
    let item = policies[id]
    if item.isNull { try fail(ErrorCodes.policyNotFound) }
    return item
  }

  /// `/policies` and `/policies/:id[/action]`, the API key's organisation's policies.
  func policies(_ method: String, _ parts: [String], _ query: J, _ json: J) throws -> Reply {
    guard parts.count > 1 else {
      if method == "GET" { return .json(try policyPage(query)) }
      if method == "POST" { return .http(try createPolicy(json)) }
      try routeNotFound(method, parts)
    }
    return .json(try policy(method, parts[1], Array(parts.dropFirst(2)), json))
  }

  /// A page of the organisation's policies, oldest first unless `sort` says otherwise.
  func policyPage(_ query: J) throws -> J {
    ensurePolicies()
    return try page(
      policies.values.map { showPolicy($0) }, query, J(["policies", projectId]).jsonText,
      default: J([("field", J("createdAt")), ("direction", J("asc"))])
    )
  }

  /// Refuses settings the API refuses (MODERATION_POLICY_SETTINGS_SCHEMA): every category, each
  /// with an `action` and its `allowances` and `restrictions` lists, and no other category.
  func checkPolicySettings(_ settings: J) throws {
    let categories = settings.isObject ? settings["categorySettings"] : J.null
    if !settings.isObject { try invalid("validation/invalid-type", "settings", settings) }
    if !categories.isObject {
      try invalid("validation/invalid-type", "settings.categorySettings", MockValidation.at(settings, "categorySettings"))
    }
    // Like the API, settings without `ai-safety` allow it.
    if MockValidation.at(categories, "ai-safety") == nil {
      categories["ai-safety"] = ["action": "allow", "allowances": J.array(), "restrictions": J.array()] as J
    }
    for category in MockClassification.categories {
      let path = "settings.categorySettings.\(category)"
      let value = MockValidation.at(categories, category)
      guard let value, value.isObject else { try invalid("validation/invalid-type", path, value) }
      for key in ["allowances", "restrictions"] where !value[key].isArray {
        try invalid("validation/invalid-type", "\(path).\(key)", MockValidation.at(value, key))
      }
      let action = MockValidation.at(value, "action")
      if !FakeAPI.policyActions.contains(action?.string ?? "\u{0}") {
        try invalid("validation/invalid-value", "\(path).action", action)
      }
    }
    if let unknown = categories.keys.first(where: { !MockClassification.categories.contains($0) }) {
      try invalid("validation/unknown-field", "settings.categorySettings", categories, key: unknown)
    }
  }

  func createPolicy(_ json: J) throws -> HTTPResponse {
    ensurePolicies()
    let name = json["name"], presetId = json["presetId"], settings = json["settings"]
    try checkPolicyName(json)
    if json.has("presetId") && presetName(presetId.string ?? "") == nil {
      try invalid("validation/invalid-value", "presetId", presetId)
    }
    if json.has("settings") { try checkPolicySettings(settings) }
    // The API's refinements: settings or presetId, and a name with settings.
    if json.has("settings") == json.has("presetId") {
      try invalid("validation/invalid-value", "settings", MockValidation.at(json, "settings"))
    }
    if !presetId.truthy && !json.has("name") { try invalid("validation/invalid-value", "name") }
    let named = json.has("name")
    let description = json["description"].string ?? ""
    let item: J
    if presetId.truthy, let id = presetId.string {
      let origin = J([("id", J(id)), ("version", J(1)), ("own", J(false))])
      item = newPolicy(
        named ? strip(name.string ?? "") : presetName(id)!, FakeAPI.presetSettings.copy(),
        description: description, preset: origin
      )
    } else {
      item = newPolicy(strip(name.string ?? ""), settings, description: description)
    }
    // Like the API, a new policy is 201 Created.
    return respond(201, showPolicy(item).copy())
  }

  func assignPolicy(_ json: J) throws -> J {
    let given = json["policyId"]
    // Ruby's `to_s`: nil is empty text.
    let item = try findPolicy(given.string ?? (given.isNull ? "" : given.jsonText))
    projectPolicyId = item["id"].string
    return item
  }

  /// Saves new values under the next revision, once `revision` is the current one.
  func savePolicy(_ item: J, _ revision: J, _ values: J) throws -> J {
    if revision.int == nil || revision != item["revision"] { try fail(ErrorCodes.policyRevisionConflict) }
    item.merge(values)
    item.merge([("revision", J((item["revision"].int ?? 0) + 1)), ("updatedAt", J(now()))])
    return showPolicy(item)
  }

  func policy(_ method: String, _ id: String, _ rest: [String], _ json: J) throws -> J {
    let item = try findPolicy(id)
    switch (method, rest) {
    case ("GET", []): return showPolicy(item)
    case ("PATCH", []): return try updatePolicy(item, json)
    case ("DELETE", []):
      if item["id"].string == projectPolicyId { try fail(ErrorCodes.policyInUse) }
      policies.delete(id)
      return J.object()
    case ("POST", ["reset"]): return try restorePolicy(item, "reset", json)
    case ("POST", ["upgrade"]): return try restorePolicy(item, "upgrade", json)
    case ("PUT", ["automatic-updates"]): return try setPolicyAutomaticUpdates(item, json)
    default: try routeNotFound(method, ["policies", id] + rest)
    }
  }

  /// Like the API's schema: a policy's name is 1 to 80 characters once trimmed.
  func checkPolicyName(_ json: J) throws {
    guard json.has("name") else { return }
    let name = json["name"]
    guard let text = name.string else { try invalid("validation/invalid-type", "name", name) }
    let trimmed = strip(text)
    if trimmed.isEmpty { try invalid("validation/too-small", "name", J(trimmed)) }
    if peopleLength(trimmed) > 80 { try invalid("validation/too-big", "name", J(trimmed)) }
  }

  func updatePolicy(_ item: J, _ json: J) throws -> J {
    try checkPolicyName(json)
    if json.has("settings") { try checkPolicySettings(json["settings"]) }
    let values = J.object()
    for key in ["name", "description"] {
      guard let text = json[key].string else { continue }
      values[key] = J(key == "name" ? strip(text) : text)
    }
    if json.has("settings") { values["settings"] = json["settings"] }
    // Saving a `live` policy pins it.
    values["followsPreset"] = J(false)
    return try savePolicy(item, json["revision"], values)
  }

  /// Resets a `pinned` or `copy` policy to its preset release, or upgrades it to the latest.
  func restorePolicy(_ item: J, _ operation: String, _ json: J) throws -> J {
    let preset = item["preset"]
    if preset.isNull || item["followsPreset"].truthy { try fail(ErrorCodes.policyNoPreset) }
    if json["presetVersion"] != preset["version"] { try fail(ErrorCodes.policyPresetVersionConflict) }
    // The mock's presets have one release, so an upgrade never has a newer one to apply.
    if operation == "upgrade" { try fail(ErrorCodes.policyPresetUpdateUnavailable) }
    return try savePolicy(item, json["revision"], J([("settings", item["baseline"].copy())]))
  }

  func setPolicyAutomaticUpdates(_ item: J, _ json: J) throws -> J {
    let enabled = json["enabled"].bool == true
    let preset = item["preset"]
    if preset.isNull || !preset["own"].truthy || item["followsPreset"].truthy == enabled {
      try fail(ErrorCodes.policyAutomaticUpdatesUnavailable)
    }
    if json["revision"] != item["revision"] { try fail(ErrorCodes.policyRevisionConflict) }
    if json["presetVersion"].double != 1 { try fail(ErrorCodes.policyPresetVersionConflict) }
    let values = J([("followsPreset", J(enabled))])
    if enabled {
      values.merge([
        ("name", J(presetName(preset["id"].string ?? ""))), ("description", J("")),
        ("settings", item["baseline"].copy()),
      ])
    }
    return try savePolicy(item, json["revision"], values)
  }
}
