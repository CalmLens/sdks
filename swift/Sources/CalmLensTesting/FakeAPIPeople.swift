import CalmLensServer
import Crypto
import Foundation

// Comment imports, comment threads and comments, from Ruby `fake_api.rb` (`check_source_id` to
// `update_comment`).
extension FakeAPI {
  /// An optional source ID: a string of 1 to `importIdMaxLength` characters, or nil or left out.
  func checkSourceId(_ value: J?, _ path: String) throws -> String {
    guard let text = value?.string else { try invalid("validation/invalid-type", path, value) }
    if text.isEmpty { try invalid("validation/too-small", path, value) }
    if jsLength(text) > FakeAPI.importIdMaxLength { try invalid("validation/too-big", path, value) }
    return text
  }

  /// An import's lines, as COMMENT_IMPORT_BODY_SCHEMA reads them: 1 to `commentImportMaxLines`.
  func checkImportLines(_ lines: J?, _ now: Int) throws -> [J] {
    guard let lines, let list = lines.array else { try invalid("validation/invalid-type", "comments", lines) }
    if list.isEmpty { try invalid("validation/too-small", "comments", lines) }
    if list.count > FakeAPI.commentImportMaxLines { try invalid("validation/too-big", "comments", lines) }
    return try list.enumerated().map { index, value in try checkImportLine(value, "comments.\(index)", now) }
  }

  /// A line with no text is a deleted placeholder, whatever its status.
  func checkImportLine(_ value: J, _ path: String, _ now: Int) throws -> J {
    let line = try checkObject(value, path)
    try rejectUnknownKeys(line, path, ["id", "parentId", "thread", "author", "body", "createdAt", "status"])
    let id = try checkSourceId(MockValidation.at(line, "id"), "\(path).id")
    let parentId: String? = try line["parentId"].isNull ? nil : checkSourceId(line["parentId"], "\(path).parentId")
    let thread = try checkImportThread(MockValidation.at(line, "thread"), "\(path).thread")
    let author = try checkImportAuthor(MockValidation.at(line, "author"), "\(path).author")
    let bodyValue = MockValidation.at(line, "body")
    guard let body = bodyValue?.string else { try invalid("validation/invalid-type", "\(path).body", bodyValue) }
    if jsLength(body) > FakeAPI.commentBodyMaxLength { try invalid("validation/too-big", "\(path).body", bodyValue) }
    let createdAtValue = MockValidation.at(line, "createdAt")
    guard let createdAtValue, wholeNumber(createdAtValue), let createdAt = createdAtValue.double else {
      try invalid("validation/invalid-type", "\(path).createdAt", createdAtValue)
    }
    if createdAt < Double(FakeAPI.commentImportEarliestCreatedAt) {
      try invalid("validation/too-small", "\(path).createdAt", createdAtValue)
    }
    if createdAt > Double(now + FakeAPI.commentImportClockSkewMs) {
      try invalid("validation/invalid-value", "\(path).createdAt", createdAtValue)
    }
    let statusValue = line.has("status") ? line["status"] : J("published")
    try checkEnum(statusValue, "\(path).status", ["published", "removed", "deleted"])
    var status = statusValue.string ?? "published"
    if body.unicodeScalars.allSatisfy({ $0.properties.isWhitespace || $0 == "\u{FEFF}" }) { status = "deleted" }
    return J([
      ("id", J(id)), ("parentId", J(parentId)), ("thread", thread), ("author", author), ("body", J(body)),
      ("createdAt", J(Int(createdAt))), ("status", J(status)),
    ])
  }

  func checkImportThread(_ value: J?, _ path: String) throws -> J {
    let thread = try checkObject(value, path)
    try rejectUnknownKeys(thread, path, ["key", "url", "title", "namespace"])
    return J([
      ("namespace", J(thread.has("namespace") ? try checkText(thread["namespace"], "\(path).namespace", 1, 64) : "default")),
      ("key", J(try checkText(MockValidation.at(thread, "key"), "\(path).key", 1, FakeAPI.threadKeyMaxLength))),
      ("url", J(try checkHttpUrl(thread["url"], "\(path).url"))),
      ("title", J(try checkThreadTitle(thread["title"], "\(path).title"))),
    ])
  }

  func checkImportAuthor(_ value: J?, _ path: String) throws -> J {
    let author = try checkObject(value, path)
    try rejectUnknownKeys(author, path, ["id", "name", "email"])
    let id: String? = try author["id"].isNull ? nil : checkSourceId(author["id"], "\(path).id")
    let name = try checkText(MockValidation.at(author, "name"), "\(path).name", 0, FakeAPI.commenterNameMaxLength)
    var email: String?
    if !author["email"].isNull {
      let address = try checkText(author["email"], "\(path).email", 0, 320).lowercased()
      if !matches(address, "\\A[^\\s@]+@[^\\s@]+\\.[^\\s@]+\\z") {
        try invalid("validation/invalid-format", "\(path).email", J(address))
      }
      email = address
    }
    // A guest known only by their email address belongs to whoever signs in with it.
    if id == nil && email == nil { try invalid("validation/invalid-value", "\(path).id", MockValidation.at(author, "id")) }
    return J([("id", J(id)), ("name", J(name)), ("email", J(email))])
  }

  /// `POST /projects/:projectId/comment-imports`, line by line in order, like CommentServerApi.ts: a line
  /// imported before is skipped, or with `update` corrected (importedCommentChange); a line with no
  /// text is a deleted placeholder; otherwise its thread is found by key (or created), and a reply
  /// whose parent isn't imported in that thread fails with `comment/parent-not-found`. Each source
  /// author is a reader of the project for their ID, as if they had signed in with it, and so an author.
  func importComments(_ projectId: String, _ json: J) throws -> J {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    try rejectUnknownKeys(json, "", ["comments", "classify", "update"])
    let lines = try checkImportLines(MockValidation.at(json, "comments"), now())
    for flag in ["classify", "update"] where json.has(flag) && !boolean(json[flag]) {
      try invalid("validation/invalid-type", flag, json[flag])
    }
    var imported = 0, updated = 0, skipped = 0
    var failed: [J] = []
    var seen = Set<String>()
    for line in lines {
      let lineId = line["id"].string ?? ""
      let first = seen.insert(lineId).inserted
      if let existing = importedComment(projectId, lineId) {
        let changed = json["update"].bool == true && first && updateImportedComment(existing, line) != nil
        if changed { updated += 1 } else { skipped += 1 }
        continue
      }

      let thread = importThread(projectId, line["thread"], line["createdAt"])
      let parentId = line["parentId"].string
      let parent = parentId.flatMap { importedComment(projectId, $0) }
      if parentId != nil && parent?["threadId"].string != thread["id"].string {
        failed.append(J([("id", line["id"]), ("code", J(ErrorCodes.commentParentNotFound))]))
        continue
      }
      importComment(projectId, line, thread, parent)
      imported += 1
    }
    return J([("imported", J(imported)), ("updated", J(updated)), ("skipped", J(skipped)), ("failed", J(failed))])
  }

  /// Corrects a comment imported before from its line again, like importedCommentChange: the
  /// comment when it changed, else nil. An import takes a comment down or deletes it but never
  /// brings one back, and a deleted comment stays as it is.
  @discardableResult
  func updateImportedComment(_ comment: J, _ line: J) -> J? {
    let current = comment["status"].string ?? ""
    if current == "deleted" { return nil }

    let lineStatus = line["status"].string ?? ""
    let status = ["deleted", "removed"].contains(lineStatus) ? lineStatus : current
    let text = status == "deleted" ? "" : line["body"].string ?? ""
    if status == current && text == comment["body"].string { return nil }

    switch status {
    case "removed": if !comment["removedBy"].truthy { comment["removedBy"] = J("moderator") }
    case "deleted": comment["removedBy"] = .null
    default: break
    }
    return comment.merge([("status", J(status)), ("body", J(text)), ("updatedAt", J(now()))])
  }

  func importComment(_ projectId: String, _ line: J, _ thread: J, _ parent: J?) {
    let commenter = importCommenter(projectId, line["author"], line["createdAt"])
    let status = line["status"].string ?? ""
    let deleted = status == "deleted"
    let comment = J([
      ("id", J(createId("cmt"))), ("projectId", J(projectId)), ("threadId", thread["id"]),
      ("parentId", parent?["id"] ?? .null), ("depth", J(parent.map { ($0["depth"].int ?? 0) + 1 } ?? 0)),
      ("commenterId", commenter["id"]), ("body", deleted ? J("") : line["body"]), ("status", J(status)),
      ("removedBy", status == "removed" ? J("moderator") : .null), ("featured", J(false)), ("likes", J(0)),
      ("source", J("imported")), ("importId", line["id"]), ("createdAt", line["createdAt"]), ("editedAt", .null),
      ("updatedAt", J(now())),
    ])
    state.comments[comment["id"].string!] = comment
    if visibleComment(comment) {
      let last = thread["lastCommentAt"].truthy ? thread["lastCommentAt"] : J(0)
      thread["lastCommentAt"] = laterOf(last, comment["createdAt"])
    }
  }

  func importedComment(_ projectId: String, _ importId: String) -> J? {
    state.comments.values.first { $0["projectId"].string == projectId && $0["importId"].string == importId }
  }

  /// The project's thread for `key`, created at `createdAt` on first use; a line's URL and title,
  /// when it has them, replace the thread's.
  func importThread(_ projectId: String, _ lineThread: J, _ createdAt: J) -> J {
    let key = lineThread["key"]
    var thread = state.commentThreads.values.first { $0["projectId"].string == projectId && $0["key"] == key && $0["namespace"] == lineThread["namespace"] }
    if thread == nil {
      let created = J([
        ("id", J(createId("cthr"))), ("projectId", J(projectId)), ("namespace", lineThread["namespace"]), ("key", key),
        ("url", .null), ("title", .null), ("status", J("open")), ("premoderation", .null), ("createdAt", createdAt),
        ("lastCommentAt", .null), ("revision", J(1)),
      ])
      state.commentThreads[created["id"].string!] = created
      thread = created
    }
    let found = thread!
    if let url = lineThread["url"].string, !url.isEmpty { found["url"] = J(url) }
    if let title = lineThread["title"].string, !title.isEmpty { found["title"] = J(title) }
    return found
  }

  /// The project's commenter for an imported author, by `sso:<author ID>`, or
  /// `email:<lowercase hex SHA-256 of the email>` for an author with no ID: created on first use,
  /// else their name is replaced, their email when the line has one, and `lastSeenAt` rises.
  func importCommenter(_ projectId: String, _ author: J, _ seenAt: J) -> J {
    let subject: String
    if let id = author["id"].string {
      subject = "sso:\(id)"
    } else {
      let digest = SHA256.hash(data: Data((author["email"].string ?? "").utf8))
      subject = "email:" + digest.map { String(format: "%02x", $0) }.joined()
    }
    let given = author["name"].string ?? ""
    let name = given.isEmpty ? "Reader" : given
    if let existing = state.commenters.values.first(where: { $0["projectId"].string == projectId && $0["subject"].string == subject }) {
      existing.merge([("name", J(name)), ("lastSeenAt", laterOf(existing["lastSeenAt"], seenAt))])
      if author["email"].truthy { existing["email"] = author["email"] }
      return existing
    }

    let commenter = J([
      ("id", J(createId("cmtr"))), ("projectId", J(projectId)), ("subject", J(subject)), ("name", J(name)),
      ("avatar", .null), ("email", author["email"]), ("replyEmails", J(true)),
      ("createdAt", seenAt), ("lastSeenAt", seenAt),
    ])
    let id = commenter["id"].string!
    state.commenters[id] = commenter
    recordAuthor(id, seenAt)
    return commenter
  }

  /// A thread as the API returns it, with its visible comments counted. `lastCommentAt` is stored:
  /// imports raise it, and it never goes back.
  func showCommentThread(_ thread: J) -> J {
    let threadId = thread["id"].string
    let count = state.comments.values.filter { $0["threadId"].string == threadId && visibleComment($0) }.count
    return thread.merging([("commentCount", J(count))])
  }

  /// `GET /projects/:projectId/comment-threads`: newest first, by `status` and `key`.
  func listCommentThreads(_ projectId: String, _ query: J) throws -> J {
    try checkListQuery(query, ["status", "key", "namespace"])
    let statusValue = query["status"]
    if !statusValue.isNull && !["open", "closed"].contains(statusValue.string ?? "\u{0}") {
      try invalid("validation/invalid-value", "status", statusValue)
    }
    let status = statusValue.string
    let key = query["key"].string.map(strip)
    if let key, key.isEmpty { try invalid("validation/too-small", "key", J(key)) }
    let namespace = query.has("namespace") ? try checkText(query["namespace"], "namespace", 1, 64) : nil
    let threads = state.commentThreads.values.filter { thread in
      thread["projectId"].string == projectId && (status == nil || thread["status"].string == status)
        && (namespace == nil || thread["namespace"].string == namespace)
        && (key == nil || thread["key"].string == key)
    }
    let result = try page(threads, query, "comment-threads:\(projectId):\(status ?? ""):\(key ?? ""):\(namespace ?? "")")
    return result.merging([("items", J(result["items"].items.map { showCommentThread($0) }))])
  }

  func commentThread(_ method: String, _ parts: [String], _ json: J) throws -> J {
    if parts.count != 2 { try routeNotFound(method, parts) }
    switch method {
    case "GET": return showCommentThread(try findCommentThread(parts[1]))
    case "PATCH": return try updateCommentThread(parts[1], json)
    default: try routeNotFound(method, parts)
    }
  }

  /// `PATCH /comment-threads/:threadId`: each field given changes, and the revision moves on.
  func updateCommentThread(_ threadId: String, _ json: J) throws -> J {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    try rejectUnknownKeys(json, "", ["status", "premoderation", "title", "url"])
    if json.has("status") && !["open", "closed"].contains(json["status"].string ?? "\u{0}") {
      try invalid("validation/invalid-value", "status", json["status"])
    }
    if !json["premoderation"].isNull {
      try checkEnum(json["premoderation"], "premoderation", FakeAPI.commentPremoderations)
    }
    let changes = json.slice(["status", "premoderation"])
    if json.has("title") { changes["title"] = J(try checkThreadTitle(json["title"], "title")) }
    if json.has("url") { changes["url"] = J(try checkHttpUrl(json["url"], "url")) }
    let thread = try findCommentThread(threadId)
    thread.merge(changes)
    thread["revision"] = J((thread["revision"].int ?? 0) + 1)
    return showCommentThread(thread)
  }

  /// A comment as the API returns it: its author from the commenter, and its visible replies counted.
  func showComment(_ comment: J) -> J {
    let commenter = state.commenters[comment["commenterId"].string ?? ""]
    let commentId = comment["id"].string
    let replies = state.comments.values.filter { $0["parentId"].string == commentId && visibleComment($0) }.count
    return J([
      ("id", comment["id"]), ("projectId", comment["projectId"]), ("threadId", comment["threadId"]),
      ("parentId", comment["parentId"]), ("depth", comment["depth"]),
      ("author", J([
        ("id", comment["commenterId"]), ("name", commenter.isNull ? J("") : commenter["name"]), ("avatarUrl", .null),
      ])),
      ("body", comment["body"]), ("attachments", J.array()), ("status", comment["status"]), ("removedBy", comment["removedBy"]),
      ("assetId", .null),
      ("featured", comment["featured"]), ("likes", comment["likes"]), ("replyCount", J(replies)),
      ("source", comment["source"]), ("createdAt", comment["createdAt"]), ("editedAt", comment["editedAt"]),
    ])
  }

  /// `GET /projects/:projectId/comments`: newest first, in any status, by thread, author or status.
  func listComments(_ projectId: String, _ query: J) throws -> J {
    try checkListQuery(query, ["threadId", "authorId", "status"])
    let threadId = query["threadId"], authorId = query["authorId"], status = query["status"]
    if !threadId.isNull && !matches(threadId.string ?? "", "\\Acthr_[0-9A-Za-z]{20}\\z") {
      try invalid("validation/invalid-format", "threadId", threadId)
    }
    if !authorId.isNull && !matches(authorId.string ?? "", "\\Acmtr_[0-9A-Za-z]{20}\\z") {
      try invalid("validation/invalid-format", "authorId", authorId)
    }
    if !status.isNull { try checkEnum(status, "status", FakeAPI.commentStatuses) }
    let comments = state.comments.values.filter { comment in
      comment["projectId"].string == projectId && (threadId.isNull || comment["threadId"] == threadId)
        && (authorId.isNull || comment["commenterId"] == authorId) && (status.isNull || comment["status"] == status)
    }
    let scope = "comments:\(projectId):\(threadId.string ?? ""):\(authorId.string ?? ""):\(status.string ?? "")"
    let result = try page(comments, query, scope)
    return result.merging([("items", J(result["items"].items.map { showComment($0) }))])
  }

  func comment(_ method: String, _ parts: [String], _ json: J) throws -> J {
    if parts.count != 2 { try routeNotFound(method, parts) }
    switch method {
    case "GET": return showComment(try findComment(parts[1]))
    case "PATCH": return try updateComment(parts[1], json)
    default: try routeNotFound(method, parts)
    }
  }

  /// `PATCH /comments/:commentId`: `featured` features it; `removed` takes it down as a moderator,
  /// and `published` restores only a comment a moderator took down.
  func updateComment(_ commentId: String, _ json: J) throws -> J {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    try rejectUnknownKeys(json, "", ["featured", "status"])
    if json.has("featured") && !boolean(json["featured"]) { try invalid("validation/invalid-type", "featured", json["featured"]) }
    if json.has("status") { try checkEnum(json["status"], "status", ["removed", "published"]) }
    let comment = try findComment(commentId)
    if json.has("featured") { comment["featured"] = json["featured"] }
    if json["status"].string == "removed" && comment["status"].string != "deleted" {
      comment.merge([("status", J("removed")), ("removedBy", J("moderator"))])
    } else if json["status"].string == "published" && comment["removedBy"].string == "moderator" {
      comment.merge([("status", J("published")), ("removedBy", .null)])
    }
    comment["updatedAt"] = J(now())
    return showComment(comment)
  }
}
