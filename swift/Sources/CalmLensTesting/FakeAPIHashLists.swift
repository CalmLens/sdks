import CalmLensServer
import Foundation

// Hash lists and their entries, an asset's timeline and keyset pages, from Ruby `fake_api.rb`
// (`project_hash_lists` to `compare_values`).
extension FakeAPI {
  // MARK: Hash lists

  /// Hash lists and their entries. Uploads are not compared with them.
  func projectHashLists() -> [J] { state.hashLists.values.filter { $0["projectId"].string == projectId } }

  @discardableResult
  func checkHashList(_ id: String) throws -> J {
    let item = state.hashLists[id]
    if item.isNull || item["projectId"].string != projectId { try fail(ErrorCodes.hashListNotFound) }
    return item
  }

  func hashListAction(_ action: J) -> Bool { ["flag", "block"].contains(action.string ?? "") }

  func createHashList(_ json: J) throws -> HTTPResponse {
    // An absent name is refused as absent, as Ruby's check_sane_name refuses ABSENT.
    guard let name = MockValidation.at(json, "name") else { try invalid("validation/invalid-type", "name", nil) }
    try checkSaneName("name", name)
    if !hashListAction(json["action"]) { try invalid("validation/invalid-value", "action", MockValidation.at(json, "action")) }
    let time = now()
    let item = J([
      ("id", J(createId("hl"))), ("projectId", J(projectId)), ("name", J(hashListStrip(name.string ?? ""))),
      ("description", J(json["description"].string)), ("action", json["action"].copy()), ("createdAt", J(time)),
      ("updatedAt", J(time)),
    ])
    state.hashLists[item["id"].string!] = item
    // Like the API, a new hash list is 201 Created.
    return respond(201, item.copy())
  }

  /// `/hash-lists/:id[/entries[/:entryId]]`.
  func hashList(_ method: String, _ parts: [String], _ query: J, _ json: J) throws -> Reply {
    let id = parts.count > 1 ? parts[1] : ""
    let item = try checkHashList(id)
    let rest = Array(parts.dropFirst(2))
    switch (method, rest) {
    case ("GET", []): return .json(item)
    case ("PATCH", []): return .json(try updateHashList(item, json))
    case ("DELETE", []):
      state.hashLists.delete(id)
      for (key, entry) in state.hashListEntries.entries where entry["hashListId"].string == id { state.hashListEntries.delete(key) }
      return .json(J.object())
    case ("GET", ["entries"]):
      return .json(try page(state.hashListEntries.values.filter { $0["hashListId"].string == id }, query, id))
    case ("POST", ["entries"]): return try addHashListEntry(item, json)
    default:
      if method == "DELETE", rest.count == 2, rest[0] == "entries" {
        return .json(try removeHashListEntry(hashListId: id, entryId: rest[1]))
      }
      try fail(ErrorCodes.hashListNotFound, "Not found")
    }
  }

  func updateHashList(_ item: J, _ json: J) throws -> J {
    if json.has("name") { try checkSaneName("name", json["name"]) }
    if let name = json["name"].string { item["name"] = J(hashListStrip(name)) }
    if json.has("description") { item["description"] = J(json["description"].string) }
    if hashListAction(json["action"]) { item["action"] = json["action"].copy() }
    return touch(item)
  }

  /// Like the API's schema: a String `hash` of 64 hexadecimal characters or an asset ID, not both.
  func checkHashListEntry(_ json: J, _ hash: String?, _ assetId: String?) throws {
    if json.has("hash") && hash == nil { try invalid("validation/invalid-type", "hash", json["hash"]) }
    if json.has("assetId") && assetId == nil { try invalid("validation/invalid-type", "assetId", json["assetId"]) }
    if let hash, !matches(hash, #"\A[0-9A-Fa-f]{64}\z"#) { try invalid("validation/invalid-format", "hash", json["hash"]) }
    if let assetId, !matches(assetId, FakeAPI.assetIdPattern) { try invalid("validation/invalid-format", "assetId", J(assetId)) }
    if (hash == nil) == (assetId == nil) { try invalid("validation/invalid-value", "", json) }
  }

  /// Like the API: a hash or an image asset's hash; a hash already in the list returns its entry (200).
  func addHashListEntry(_ list: J, _ json: J) throws -> Reply {
    var hash = json["hash"].string.map { hashListStrip($0).lowercased() }
    var quality = json["quality"].isNumber ? json["quality"] : J.null
    let assetId = json["assetId"].string
    try checkHashListEntry(json, hash, assetId)
    if let assetId {
      let asset = try findOwnAsset(assetId)
      let content = asset["content"]
      if !content["perceptualHash"].truthy { try fail(ErrorCodes.hashListAssetNotHashed) }
      hash = content["perceptualHash"].string
      quality = content["perceptualHashQuality"]
    }

    let listId = list["id"].string
    if let existing = state.hashListEntries.values.first(where: { $0["hashListId"].string == listId && $0["hash"].string == hash }) {
      return .json(existing)
    }

    let entry = J([
      ("id", J(createId("hle"))), ("projectId", J(projectId)), ("hashListId", J(listId)), ("hash", J(hash)),
      ("quality", quality.copy()), ("label", J(json["label"].string)), ("assetId", J(assetId)), ("createdAt", J(now())),
    ])
    state.hashListEntries[entry["id"].string!] = entry
    return .http(respond(201, entry.copy()))
  }

  func removeHashListEntry(hashListId: String, entryId: String) throws -> J {
    let entry = state.hashListEntries[entryId]
    let found = !entry.isNull && entry["projectId"].string == projectId && entry["hashListId"].string == hashListId
    if !found { try fail(ErrorCodes.hashListEntryNotFound) }

    state.hashListEntries.delete(entryId)
    return J.object()
  }

  // MARK: Timeline

  /// An asset's findings timeline, as the API lists it (publicGetAssetTimeline.ts): refused while a
  /// safety hold is on. The mock analyses no audio or video, so it keeps no segments: every
  /// timeline is empty, and no cursor continues one.
  func timeline(_ id: String, _ query: J) throws -> J {
    let item = try findOwnAsset(id)
    _ = try checkRange(query.has("pageSize") ? query["pageSize"] : J(FakeAPI.defaultPageSize), "pageSize", FakeAPI.maxPageSize)
    if item["content"]["safetyHold"].truthy { try fail(ErrorCodes.assetHeld, details: J([("hold", J("safety"))])) }
    if query.has("cursor") { try fail(ErrorCodes.cursorInvalid) }

    return J([("items", J.array()), ("nextCursor", J.null), ("hasMore", J(false))])
  }

  // MARK: Pages

  /// The page size and sort, refused like the API's query schema: `sort` is comma-separated
  /// fields from `fields`, each descending when prefixed with `-`, none repeated and at most `max`
  /// (`validation/invalid-value` at `sort` otherwise). Without one, `defaultSort` applies.
  func pageQuery(_ query: J, _ fields: [String] = ["createdAt", "id"],
    _ defaultSort: J = J([("field", J("createdAt")), ("direction", J("desc"))]), max: Int = 2) throws -> (size: Int, sort: [J])
  {
    let size = try checkRange(query.has("pageSize") ? query["pageSize"] : J(FakeAPI.defaultPageSize), "pageSize", FakeAPI.maxPageSize)
    let sort = try query.has("sort") ? parseSort(query["sort"], fields, max) : [defaultSort.copy()]
    return (size, sort)
  }

  func parseSort(_ value: J, _ fields: [String], _ max: Int) throws -> [J] {
    let text = value.string ?? pageText(value)
    var sort: [J] = []
    if !text.isEmpty {
      for raw in text.split(separator: ",", omittingEmptySubsequences: false) {
        let part = hashListStrip(String(raw))
        let field = part.hasPrefix("-") ? String(part.dropFirst()) : part
        if !(matches(part, #"\A-?[A-Za-z][A-Za-z0-9.]*\z"#) && fields.contains(field)) {
          try invalid("validation/invalid-value", "sort", value)
        }
        sort.append(J([("field", J(field)), ("direction", J(part.hasPrefix("-") ? "desc" : "asc"))]))
      }
    }
    if sort.isEmpty { try invalid("validation/invalid-value", "sort", value) }
    let sent = sort.map { $0["field"].string ?? "" }
    if let repeated = sent.first(where: { field in sent.filter { $0 == field }.count > 1 }) {
      try invalid("validation/invalid-value", "sort", value, key: repeated, variant: "duplicate")
    }
    if sort.count > max { try invalid("validation/invalid-value", "sort", value, variant: "too-many") }
    return sort
  }

  /// One keyset page like the API's: sorted by `sort` (`createdAt` descending by default; an `id`
  /// tie-breaker is added), starting after the cursor's values. The cursor is tied to `scope` (the
  /// filter, folder or parent) and the sort, so it only continues the query it came from.
  func page(_ items: [J], _ query: J, _ scope: String, fields: [String] = ["createdAt", "id"], max: Int = 2,
    default defaultSort: J = J([("field", J("createdAt")), ("direction", J("desc"))])) throws -> J
  {
    var (size, ordering) = try pageQuery(query, fields, defaultSort, max: max)
    if !ordering.contains(where: { $0["field"].string == "id" }) {
      ordering.append(J([("field", J("id")), ("direction", ordering[0]["direction"].copy())]))
    }
    let signature = J([J(scope), J(ordering)]).jsonText
    var sorted = items.sorted { compareItems($0, $1, ordering) < 0 }
    if query["cursor"].truthy {
      let values = try cursorValues(query["cursor"].string ?? "", signature, ordering)
      sorted = sorted.filter { afterCursor($0, values, ordering) }
    }
    let selected = Array(sorted.prefix(size))
    let more = sorted.count > size
    var cursor = J.null
    if more, let last = selected.last {
      let body = J([("scope", J(signature)), ("values", J(ordering.map { last[$0["field"].string ?? ""] }))])
      cursor = J(body.jsonData.base64EncodedString())
    }
    return J([("items", J(selected)), ("hasMore", J(more)), ("nextCursor", cursor)])
  }

  func cursorValues(_ cursor: String, _ signature: String, _ ordering: [J]) throws -> [J] {
    let textFields = ["id", "name"]
    guard let data = Data(base64Encoded: cursor), let parsed = J.parse(data) else { try fail(ErrorCodes.cursorInvalid) }
    let values = parsed.isObject ? parsed["values"] : J.null
    let valid =
      parsed.isObject && parsed["scope"].string == signature && values.isArray && values.count == ordering.count
      && zip(values.items, ordering).allSatisfy { value, rule in
        textFields.contains(rule["field"].string ?? "") ? value.isString : value.isNumber
      }
    if !valid { try fail(ErrorCodes.cursorInvalid) }
    return values.items
  }

  func afterCursor(_ item: J, _ values: [J], _ ordering: [J]) -> Bool {
    for (index, rule) in ordering.enumerated() {
      let result = compareValues(item[rule["field"].string ?? ""], values[index])
      if result != 0 { return rule["direction"].string == "desc" ? result < 0 : result > 0 }
    }
    return false
  }

  func compareItems(_ left: J, _ right: J, _ ordering: [J]) -> Int {
    for rule in ordering {
      let field = rule["field"].string ?? ""
      let result = compareValues(left[field], right[field])
      if result != 0 { return rule["direction"].string == "desc" ? -result : result }
    }
    return 0
  }

  /// Like the API: missing values first, numbers by value, everything else as text.
  func compareValues(_ left: J, _ right: J) -> Int {
    if left == right { return 0 }
    if left.isNull { return -1 }
    if right.isNull { return 1 }
    if let a = left.double, let b = right.double { return a < b ? -1 : (a > b ? 1 : 0) }

    let a = pageText(left).utf8
    let b = pageText(right).utf8
    if a.elementsEqual(b) { return 0 }
    return a.lexicographicallyPrecedes(b) ? -1 : 1
  }
}

/// Ruby's `to_s` of a JSON value, as the pages compare and read it.
private func pageText(_ value: J) -> String {
  switch value.kind {
  case .null: ""
  case .string(let text): text
  case .number: value.int.map(String.init) ?? value.jsonText
  default: value.jsonText
  }
}

/// Ruby's `String#strip`: leading and trailing ASCII whitespace and NUL.
private func hashListStrip(_ text: String) -> String {
  let space: Set<Unicode.Scalar> = [" ", "\t", "\n", "\u{0B}", "\u{0C}", "\r", "\0"]
  var scalars = text.unicodeScalars[...]
  while let first = scalars.first, space.contains(first) { scalars.removeFirst() }
  while let last = scalars.last, space.contains(last) { scalars.removeLast() }
  return String(scalars)
}
