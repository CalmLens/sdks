import CalmLensServer
import Foundation

// Folders, from Ruby `fake_api.rb` (`folder` to `move_folder`).
extension FakeAPI {
  /// `/folders/:id[/move]`. A deleted folder answers with an empty body, as Ruby's `nil` does.
  func folder(_ method: String, _ parts: [String], _ json: J) throws -> Reply {
    let id = parts.count > 1 ? parts[1] : ""
    let item = try checkFolder(id)
    let action: String? = parts.count > 2 ? parts[2] : nil
    switch (method, action) {
    case ("GET", nil): return .json(item)
    case ("PATCH", nil):
      if json.has("name") { try checkFolderName(json["name"]) }
      if json.has("name") && json["name"] != item["name"] { try uniqueName(json["name"], item["parentId"], id) }
      return .json(touch(item.merge(json.slice(["name"]))))
    case ("POST", "move"): return .json(try moveFolder(item, json["parentId"]))
    case ("DELETE", nil):
      let assets = projectAssets().contains { $0["folderId"].string == id }
      let children = projectFolders().contains { $0["parentId"].string == id }
      if assets || children {
        try fail(ErrorCodes.folderNotEmpty, details: J([("hasAssets", J(assets)), ("hasChildren", J(children))]))
      }
      state.folders.delete(id)
      return .http(respond(200, nil))
    default: try fail(ErrorCodes.folderNotFound, "Not found")
    }
  }

  @discardableResult
  func checkFolder(_ id: String) throws -> J {
    let item = state.folders[id]
    if item.isNull || item["projectId"].string != projectId { try fail(ErrorCodes.folderNotFound) }
    return item
  }

  func uniqueName(_ name: J, _ parentId: J, _ exclude: String? = nil) throws {
    let taken = projectFolders().contains { other in
      other["id"].string != exclude && other["name"] == name && other["parentId"] == parentId
    }
    guard taken else { return }
    try fail(ErrorCodes.folderDuplicateName, "A folder named \"\(name.string ?? name.jsonText)\" already exists in this location.")
  }

  func createFolder(_ json: J) throws -> HTTPResponse {
    // Like the API, a new folder is 201 Created.
    respond(201, try storeFolder(json).copy())
  }

  func storeFolder(_ json: J) throws -> J {
    try checkFolderName(MockValidation.at(json, "name") ?? .null)
    if json["parentId"].truthy { try checkFolder(json["parentId"].string ?? "") }
    try uniqueName(json["name"], json["parentId"])
    let time = now()
    let item = J([
      ("id", J(createId("fldr"))), ("projectId", J(projectId)), ("parentId", json["parentId"].copy()),
      ("name", json["name"].copy()), ("createdAt", J(time)), ("updatedAt", J(time)),
    ])
    state.folders[item["id"].string!] = item
    return item
  }

  /// The ID of the folder at an upload `folder`'s path from the root, made with those above it when
  /// its `createIfMissing` says so.
  func findFolderPath(_ folder: J) throws -> J {
    var parentId = J.null
    for name in folderNames(folder["path"].string ?? "") {
      let existing = projectFolders().first { $0["parentId"] == parentId && $0["name"].string == name }
      if existing == nil, !folder["createIfMissing"].truthy { try fail(ErrorCodes.folderNotFound) }
      parentId = try (existing ?? storeFolder(J([("name", J(name)), ("parentId", parentId)])))["id"]
    }
    return parentId
  }

  func moveFolder(_ item: J, _ parentId: J) throws -> J {
    var current = parentId
    var visited: [J] = [item["id"]]
    while current.truthy {
      if visited.contains(where: { $0 == current }) { try fail(ErrorCodes.folderParentCycle) }
      visited.append(current)
      current = try checkFolder(current.string ?? "")["parentId"]
    }
    if parentId != item["parentId"] { try uniqueName(item["name"], parentId, item["id"].string) }
    return touch(item.merge([("parentId", parentId.copy())]))
  }
}

// Helpers the people, folder, policy, author and site parts share.

/// Ruby's `String#length`: characters as code points.
func peopleLength(_ text: String) -> Int { text.unicodeScalars.count }

/// The later of two JSON numbers, as Ruby's `[a, b].max` picks it.
func laterOf(_ first: J, _ second: J) -> J { (second.double ?? -.infinity) > (first.double ?? -.infinity) ? second : first }

/// The earlier of two JSON numbers, as Ruby's `[a, b].min` picks it.
func earlierOf(_ first: J, _ second: J) -> J { (second.double ?? .infinity) < (first.double ?? .infinity) ? second : first }
