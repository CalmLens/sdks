import CalmLensServer
import Crypto
import Foundation

// Discussion imports, threads and posts, from DiscussionServerApi.
extension FakeAPI {
  /// An optional source ID: a string of 1 to `importIdMaxLength` characters, or nil or left out.
  func checkSourceId(_ value: J?, _ path: String) throws -> String {
    guard let text = value?.string else { try invalid("validation/invalid-type", path, value) }
    if text.isEmpty { try invalid("validation/too-small", path, value) }
    if jsLength(text) > FakeAPI.importIdMaxLength { try invalid("validation/too-big", path, value) }
    return text
  }

  /// An import's lines, as DISCUSSION_IMPORT_BODY_SCHEMA reads them: 1 to `discussionImportMaxLines`.
  func checkImportLines(_ lines: J?, _ now: Int) throws -> [J] {
    guard let lines, let list = lines.array else { try invalid("validation/invalid-type", "posts", lines) }
    if list.isEmpty { try invalid("validation/too-small", "posts", lines) }
    if list.count > FakeAPI.discussionImportMaxLines { try invalid("validation/too-big", "posts", lines) }
    return try list.enumerated().map { index, value in try checkImportLine(value, "posts.\(index)", now) }
  }

  /// A line with no text is a deleted placeholder, whatever its status.
  func checkImportLine(_ value: J, _ path: String, _ now: Int) throws -> J {
    let line = try checkObject(value, path)
    try rejectUnknownKeys(line, path, ["id", "parentId", "thread", "author", "body", "title", "rating", "verified", "createdAt", "status", "attachments"])
    let id = try checkSourceId(MockValidation.at(line, "id"), "\(path).id")
    let parentId: String? = try line["parentId"].isNull ? nil : checkSourceId(line["parentId"], "\(path).parentId")
    let thread = try checkImportThread(MockValidation.at(line, "thread"), "\(path).thread")
    let author = try checkImportAuthor(MockValidation.at(line, "author"), "\(path).author")
    let bodyValue = MockValidation.at(line, "body")
    guard let body = bodyValue?.string else { try invalid("validation/invalid-type", "\(path).body", bodyValue) }
    if jsLength(body) > FakeAPI.postBodyMaxLength { try invalid("validation/too-big", "\(path).body", bodyValue) }
    var postTitle: J = .null
    if line.has("title") && !line["title"].isNull {
      postTitle = J(try checkText(line["title"], "\(path).title", 1, 140))
    }
    var rating: J = .null
    if line.has("rating") {
      let rawRating = line["rating"]
      guard wholeNumber(rawRating), let value = rawRating.double else {
        try invalid("validation/invalid-type", "\(path).rating", rawRating)
      }
      if value < 1 { try invalid("validation/too-small", "\(path).rating", rawRating) }
      if value > 5 { try invalid("validation/too-big", "\(path).rating", rawRating) }
      rating = J(Int(value))
    }
    var verified = false
    if line.has("verified") {
      guard let flag = line["verified"].bool else {
        try invalid("validation/invalid-type", "\(path).verified", line["verified"])
      }
      verified = flag
    }
    let createdAtValue = MockValidation.at(line, "createdAt")
    guard let createdAtValue, wholeNumber(createdAtValue), let createdAt = createdAtValue.double else {
      try invalid("validation/invalid-type", "\(path).createdAt", createdAtValue)
    }
    if createdAt < Double(FakeAPI.discussionImportEarliestCreatedAt) {
      try invalid("validation/too-small", "\(path).createdAt", createdAtValue)
    }
    if createdAt > Double(now + FakeAPI.discussionImportClockSkewMs) {
      try invalid("validation/invalid-value", "\(path).createdAt", createdAtValue)
    }
    let statusValue = line.has("status") ? line["status"] : J("published")
    try checkEnum(statusValue, "\(path).status", ["published", "removed", "deleted"])
    var status = statusValue.string ?? "published"
    if body.unicodeScalars.allSatisfy({ $0.properties.isWhitespace || $0 == "\u{FEFF}" }) { status = "deleted" }
    return J([
      ("id", J(id)), ("parentId", J(parentId)), ("thread", thread), ("author", author), ("body", J(body)),
      ("title", postTitle), ("rating", rating), ("verified", J(verified)),
      ("createdAt", J(Int(createdAt))), ("status", J(status)),
    ])
  }

  func checkImportThread(_ value: J?, _ path: String) throws -> J {
    let thread = try checkObject(value, path)
    try rejectUnknownKeys(thread, path, ["key", "url", "title", "namespace", "status"])
    let statusValue = thread["status"]
    if !statusValue.isNull { try checkEnum(statusValue, "\(path).status", ["open", "closed"]) }
    return J([
      ("namespace", J(thread.has("namespace") ? try checkText(thread["namespace"], "\(path).namespace", 1, 64) : "default")),
      ("key", J(try checkText(MockValidation.at(thread, "key"), "\(path).key", 1, FakeAPI.threadKeyMaxLength))),
      ("url", J(try checkHttpUrl(thread["url"], "\(path).url"))),
      ("title", J(try checkThreadTitle(thread["title"], "\(path).title"))),
      ("status", statusValue.isNull ? .null : statusValue),
    ])
  }

  func checkImportAuthor(_ value: J?, _ path: String) throws -> J {
    let author = try checkObject(value, path)
    try rejectUnknownKeys(author, path, ["id", "name", "email"])
    let id: String? = try author["id"].isNull ? nil : checkSourceId(author["id"], "\(path).id")
    let name = try checkText(MockValidation.at(author, "name"), "\(path).name", 0, FakeAPI.authorNameMaxLength)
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

  /// `POST /projects/:projectId/discussion-imports`, line by line in order, like DiscussionServerApi.ts:
  /// a line imported before is skipped, or with `update` corrected; a line with no text is a deleted
  /// placeholder; otherwise its thread is found by key (or created), and a reply whose parent isn't
  /// imported in that thread fails with `post/parent-not-found`.
  func importDiscussions(_ projectId: String, _ json: J) throws -> J {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    try rejectUnknownKeys(json, "", ["posts", "classify", "update"])
    let lines = try checkImportLines(MockValidation.at(json, "posts"), now())
    for flag in ["classify", "update"] where json.has(flag) && !boolean(json[flag]) {
      try invalid("validation/invalid-type", flag, json[flag])
    }
    var imported = 0, updated = 0, skipped = 0
    var failed: [J] = []
    var seen = Set<String>()
    for line in lines {
      let lineId = line["id"].string ?? ""
      let first = seen.insert(lineId).inserted
      if let existing = importedPost(projectId, lineId) {
        let changed = json["update"].bool == true && first && updateImportedPost(existing, line) != nil
        if changed { updated += 1 } else { skipped += 1 }
        continue
      }

      let thread = importThread(projectId, line["thread"], line["createdAt"])
      let parentId = line["parentId"].string
      let parent = parentId.flatMap { importedPost(projectId, $0) }
      if parentId != nil && parent?["threadId"].string != thread["id"].string {
        failed.append(J([("id", line["id"]), ("code", J(ErrorCodes.postParentNotFound))]))
        continue
      }
      importPost(projectId, line, thread, parent)
      imported += 1
    }
    return J([("imported", J(imported)), ("updated", J(updated)), ("skipped", J(skipped)), ("failed", J(failed))])
  }

  /// Corrects a post imported before from its line again: the post when it changed, else nil. An
  /// import takes a post down or deletes it but never brings one back, and a deleted post stays as it is.
  @discardableResult
  func updateImportedPost(_ post: J, _ line: J) -> J? {
    let current = post["status"].string ?? ""
    if current == "deleted" { return nil }

    let lineStatus = line["status"].string ?? ""
    let status = ["deleted", "removed"].contains(lineStatus) ? lineStatus : current
    let text = status == "deleted" ? "" : line["body"].string ?? ""
    if status == current && text == post["body"].string { return nil }

    switch status {
    case "removed": if !post["removedBy"].truthy { post["removedBy"] = J("moderator") }
    case "deleted": post.merge([("removedBy", .null), ("removal", .null)])
    default: break
    }
    return post.merge([("status", J(status)), ("body", J(text)), ("revision", J((post["revision"].int ?? 0) + 1)), ("updatedAt", J(now()))])
  }

  func importPost(_ projectId: String, _ line: J, _ thread: J, _ parent: J?) {
    let author = importDiscussionAuthor(line["author"], line["createdAt"])
    let status = line["status"].string ?? ""
    let deleted = status == "deleted"
    let post = J([
      ("id", J(createId("post"))), ("projectId", J(projectId)), ("threadId", thread["id"]),
      ("parentId", parent?["id"] ?? .null), ("depth", J(parent.map { ($0["depth"].int ?? 0) + 1 } ?? 0)),
      ("authorId", author["authorId"]), ("body", deleted ? J("") : line["body"]),
      ("title", deleted ? .null : line["title"]), ("rating", line["rating"]), ("verified", J(!deleted && (line["verified"].bool ?? false))),
      ("status", J(status)),
      ("removedBy", status == "removed" ? J("moderator") : .null), ("removal", .null), ("featured", J(false)), ("likes", J(0)),
      ("source", J("imported")), ("importId", line["id"]), ("createdAt", line["createdAt"]), ("editedAt", .null),
      ("revision", J(1)), ("updatedAt", J(now())),
    ])
    state.posts[post["id"].string!] = post
    if visiblePost(post) {
      let last = thread["lastPostAt"].truthy ? thread["lastPostAt"] : J(0)
      thread["lastPostAt"] = laterOf(last, post["createdAt"])
    }
  }

  func importedPost(_ projectId: String, _ importId: String) -> J? {
    state.posts.values.first { $0["projectId"].string == projectId && $0["importId"].string == importId }
  }

  /// The project's thread for `key`, created at `createdAt` on first use; a line's URL and title,
  /// when it has them, replace the thread's.
  func importThread(_ projectId: String, _ lineThread: J, _ createdAt: J) -> J {
    let key = lineThread["key"]
    var thread = state.threads.values.first { $0["projectId"].string == projectId && $0["key"] == key && $0["namespace"] == lineThread["namespace"] }
    if thread == nil {
      let created = J([
        ("id", J(createId("thr"))), ("projectId", J(projectId)), ("namespace", lineThread["namespace"]), ("key", key),
        ("url", .null), ("title", .null), ("status", lineThread["status"].string.map { J($0) } ?? J("open")), ("visibility", J("public")),
        ("members", J.array()), ("premoderation", .null),
        ("createdAt", createdAt), ("lastPostAt", .null), ("revision", J(1)),
      ])
      state.threads[created["id"].string!] = created
      thread = created
    } else if let status = lineThread["status"].string {
      thread?["status"] = J(status)
    }
    let found = thread!
    if let url = lineThread["url"].string, !url.isEmpty { found["url"] = J(url) }
    if let title = lineThread["title"].string, !title.isEmpty { found["title"] = J(title) }
    return found
  }

  /// Finds or creates the unified `Author` for an imported post's author. SSO users share their
  /// project `authorId`; email-only guests get a generated `athr_` ID keyed by `subject`.
  func importDiscussionAuthor(_ author: J, _ seenAt: J) -> J {
    let subject: String
    if let id = author["id"].string {
      subject = "sso:\(id)"
    } else {
      let digest = SHA256.hash(data: Data((author["email"].string ?? "").utf8))
      subject = "email:" + digest.map { String(format: "%02x", $0) }.joined()
    }
    let given = author["name"].string ?? ""
    let name = given.isEmpty ? "Reader" : given
    let existing: J?
    if let id = author["id"].string {
      let found = state.authors[id]
      existing = found.isNull ? nil : found
    } else {
      existing = state.authors.values.first(where: { $0["subject"].string == subject })
    }
    if let existing {
      existing.merge([("subject", J(subject)), ("name", J(name)), ("lastSeenAt", laterOf(existing["lastSeenAt"], seenAt))])
      if author["email"].truthy { existing["email"] = author["email"] }
      return existing
    }

    let authorId = author["id"].string ?? createId("athr")
    recordAuthor(authorId, seenAt)
    let created = state.authors[authorId]
    created.merge([("subject", J(subject)), ("name", J(name)), ("email", author["email"])])
    return created
  }

  /// A thread as the API returns it, with its visible posts counted. `lastPostAt` is stored:
  /// imports raise it, and it never goes back.
  func showThread(_ thread: J) -> J {
    let threadId = thread["id"].string
    var count = 0
    var buckets = [0, 0, 0, 0, 0]
    var ratingTotal = 0
    var ratingSum = 0
    for post in state.posts.values where post["threadId"].string == threadId && visiblePost(post) {
      count += 1
      if post["parentId"].isNull, let r = post["rating"].int, (1...5).contains(r) {
        buckets[r - 1] += 1
        ratingTotal += 1
        ratingSum += r
      }
    }
    let average = ratingTotal > 0 ? (Double(ratingSum) / Double(ratingTotal) * 10).rounded() / 10 : 0.0
    let summary = J([
      ("count", J(ratingTotal)),
      ("average", J(average)),
      ("counts", J([("1", J(buckets[0])), ("2", J(buckets[1])), ("3", J(buckets[2])), ("4", J(buckets[3])), ("5", J(buckets[4]))])),
    ])
    return thread.merging([("postCount", J(count)), ("ratingSummary", summary)])
  }

  /// A private thread's members: up to 100 author IDs, each listed once, and at least `min`.
  func checkThreadMembers(_ members: J, min: Int) throws -> J {
    guard let items = members.array else { try invalid("validation/invalid-type", "members", members) }
    let ids = try items.enumerated().map { index, member in try checkSourceId(member, "members.\(index)") }
    if ids.count < min { try invalid("validation/too-small", "members", members) }
    if ids.count > FakeAPI.threadMembersMax { try invalid("validation/too-big", "members", members) }
    // Compared by code units, as the API does: Swift's own equality ignores how accents are encoded.
    if Set(ids.map { Array($0.utf16) }).count != ids.count { try invalid("validation/invalid-value", "members", members) }
    return members.copy()
  }

  /// `POST /projects/:projectId/threads`: a private thread has members, and a public one has none.
  func createThread(_ projectId: String, _ json: J) throws -> J {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    let namespace = json.has("namespace") ? try checkText(json["namespace"], "namespace", 1, 64) : "default"
    let key = try checkText(MockValidation.at(json, "key"), "key", 1, FakeAPI.threadKeyMaxLength)
    if json.has("visibility") { try checkEnum(json["visibility"], "visibility", FakeAPI.threadVisibilities) }
    let visibility = json["visibility"].string ?? "public"
    let members = json.has("members") ? try checkThreadMembers(json["members"], min: 1) : nil
    let title = json.has("title") ? J(try checkThreadTitle(json["title"], "title")) : .null
    let url = json.has("url") ? J(try checkHttpUrl(json["url"], "url")) : .null
    if !json["premoderation"].isNull {
      try checkEnum(json["premoderation"], "premoderation", FakeAPI.discussionPremoderations)
    }
    try rejectUnknownKeys(json, "", ["namespace", "key", "visibility", "members", "title", "url", "premoderation"])
    if (visibility == "private") != (members != nil) { try invalid("validation/invalid-value", "members", members) }
    let existing = state.threads.values.first {
      $0["projectId"].string == projectId && $0["namespace"].string == namespace && $0["key"].string == key
    }
    if let existing { try fail(ErrorCodes.threadAlreadyExists, details: ["threadId": existing["id"]]) }
    let thread = J([
      ("id", J(createId("thr"))), ("projectId", J(projectId)), ("namespace", J(namespace)), ("key", J(key)),
      ("url", url), ("title", title), ("status", J("open")), ("visibility", J(visibility)),
      ("members", members ?? J.array()), ("premoderation", json["premoderation"]),
      ("createdAt", J(now())), ("lastPostAt", .null), ("revision", J(1)),
    ])
    state.threads[thread["id"].string!] = thread
    return showThread(thread)
  }

  /// `GET /projects/:projectId/threads`: newest first, by `status`, `visibility`, `memberId` and `key`.
  func listThreads(_ projectId: String, _ query: J) throws -> J {
    try checkListQuery(query, ["status", "key", "keys", "namespace", "visibility", "memberId"])
    let statusValue = query["status"]
    if !statusValue.isNull && !["open", "closed"].contains(statusValue.string ?? "\u{0}") {
      try invalid("validation/invalid-value", "status", statusValue)
    }
    let status = statusValue.string
    let key = query["key"].string.map(strip)
    if let key, key.isEmpty { try invalid("validation/too-small", "key", J(key)) }
    var keys: [String]?
    if query.has("keys") {
      let rawList: [J] = if let strVal = query["keys"].string {
        strVal.split(separator: ",", omittingEmptySubsequences: false).map { J(String($0)) }
      } else {
        query["keys"].items
      }
      if rawList.isEmpty { try invalid("validation/too-small", "keys", query["keys"]) }
      if rawList.count > 50 { try invalid("validation/too-big", "keys", query["keys"]) }
      keys = try rawList.enumerated().map { index, entry in
        let candidate = entry.string.map { J(strip($0)) } ?? entry
        return try checkText(candidate, "keys.\(index)", 1, FakeAPI.threadKeyMaxLength)
      }
    }
    let namespace = query.has("namespace") ? try checkText(query["namespace"], "namespace", 1, 64) : nil
    if query.has("visibility") { try checkEnum(query["visibility"], "visibility", FakeAPI.threadVisibilities) }
    let visibility = query["visibility"].string
    let memberId = query.has("memberId") ? try checkSourceId(query["memberId"], "memberId") : nil
    let threads = state.threads.values.filter { thread in
      thread["projectId"].string == projectId && (status == nil || thread["status"].string == status)
        && (namespace == nil || thread["namespace"].string == namespace)
        && (visibility == nil || thread["visibility"].string == visibility)
        && (memberId == nil || thread["members"].items.contains { $0.string == memberId })
        && (key == nil || thread["key"].string == key)
        && (keys == nil || (thread["key"].string.map { keys!.contains($0) } ?? false))
    }
    let sortedKeys = (keys ?? []).sorted().joined(separator: ",")
    let filters = "\(status ?? ""):\(key ?? ""):\(namespace ?? ""):\(sortedKeys):\(visibility ?? ""):\(memberId ?? "")"
    let result = try page(threads, query, "threads:\(projectId):\(filters)")
    return result.merging([("items", J(result["items"].items.map { showThread($0) }))])
  }

  func thread(_ method: String, _ parts: [String], _ json: J) throws -> J {
    if parts.count != 2 { try routeNotFound(method, parts) }
    switch method {
    case "GET": return showThread(try findThread(parts[1]))
    case "PATCH": return try updateThread(parts[1], json)
    case "DELETE": return try deleteThread(parts[1])
    default: try routeNotFound(method, parts)
    }
  }

  /// `DELETE /threads/:threadId`: the thread goes, and its posts with it.
  func deleteThread(_ threadId: String) throws -> J {
    _ = try findThread(threadId)
    state.threads.delete(threadId)
    for post in state.posts.values where post["threadId"].string == threadId {
      state.posts.delete(post["id"].string ?? "")
    }
    return J.object()
  }

  /// `PATCH /threads/:threadId`: each field given changes, and the revision moves on.
  func updateThread(_ threadId: String, _ json: J) throws -> J {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    try rejectUnknownKeys(json, "", ["status", "premoderation", "title", "url", "members", "revision"])
    if json.has("status") && !["open", "closed"].contains(json["status"].string ?? "\u{0}") {
      try invalid("validation/invalid-value", "status", json["status"])
    }
    if !json["premoderation"].isNull {
      try checkEnum(json["premoderation"], "premoderation", FakeAPI.discussionPremoderations)
    }
    let revision = json.has("revision") ? try checkInteger(json["revision"], "revision", 1, Int.max) : nil
    let changes = json.slice(["status", "premoderation"])
    if json.has("title") { changes["title"] = J(try checkThreadTitle(json["title"], "title")) }
    if json.has("url") { changes["url"] = J(try checkHttpUrl(json["url"], "url")) }
    if json.has("members") { changes["members"] = try checkThreadMembers(json["members"], min: 0) }
    let thread = try findThread(threadId)
    if json.has("members"), thread["visibility"].string != "private" { try fail(ErrorCodes.threadNotPrivate) }
    if let revision, revision != thread["revision"].int { try fail(ErrorCodes.threadChanged) }
    if !changes.isEmpty {
      thread.merge(changes)
      thread["revision"] = J((thread["revision"].int ?? 0) + 1)
    }
    return showThread(thread)
  }

  /// A post as the API returns it: its author from `state.authors`, and its visible direct replies counted.
  func showPost(_ post: J) -> J {
    let author = state.authors[post["authorId"].string ?? ""]
    let postId = post["id"].string
    let replies = state.posts.values.filter { $0["parentId"].string == postId && visiblePost($0) }.count
    return J([
      ("id", post["id"]), ("projectId", post["projectId"]), ("threadId", post["threadId"]),
      ("parentId", post["parentId"]), ("depth", post["depth"]),
      ("author", J([
        ("authorId", post["authorId"]), ("name", author.isNull || author["name"].isNull ? J("") : author["name"]), ("avatarUrl", .null),
      ])),
      ("body", post["body"]), ("title", post["title"]), ("rating", post["rating"]), ("verified", J(post["verified"].bool ?? false)),
      ("attachments", J.array()), ("status", post["status"]), ("removedBy", post["removedBy"]),
      // The mock masks no words.
      ("removal", post["removal"]), ("maskedBody", .null), ("maskedTitle", .null),
      ("assetId", .null),
      ("featured", post["featured"]), ("likes", post["likes"]), ("replyCount", J(replies)),
      ("source", post["source"]), ("createdAt", post["createdAt"]), ("editedAt", post["editedAt"]),
      ("revision", post["revision"]),
    ])
  }

  /// `GET /projects/:projectId/posts`: newest first, in any status, by thread, author or status.
  func listPosts(_ projectId: String, _ query: J) throws -> J {
    try checkListQuery(query, ["threadId", "authorId", "status"])
    let threadId = query["threadId"], authorId = query["authorId"], status = query["status"]
    if !threadId.isNull && !matches(threadId.string ?? "", "\\Athr_[0-9A-Za-z]{20}\\z") {
      try invalid("validation/invalid-format", "threadId", threadId)
    }
    if !authorId.isNull {
      _ = try checkText(authorId, "authorId", 1, 256)
    }
    if !status.isNull { try checkEnum(status, "status", FakeAPI.postStatuses) }
    let posts = state.posts.values.filter { post in
      post["projectId"].string == projectId && (threadId.isNull || post["threadId"] == threadId)
        && (authorId.isNull || post["authorId"] == authorId) && (status.isNull || post["status"] == status)
    }
    let scope = "posts:\(projectId):\(threadId.string ?? ""):\(authorId.string ?? ""):\(status.string ?? "")"
    let result = try page(posts, query, scope)
    return result.merging([("items", J(result["items"].items.map { showPost($0) }))])
  }

  func post(_ method: String, _ parts: [String], _ json: J) throws -> J {
    if method == "POST", parts.count == 3, parts[2] == "decisions" { return try decidePost(parts[1], json) }
    if parts.count != 2 { try routeNotFound(method, parts) }
    switch method {
    case "GET": return showPost(try findPost(parts[1]))
    case "PATCH": return try updatePost(parts[1], json)
    default: try routeNotFound(method, parts)
    }
  }

  /// `POST /posts/:postId/decisions`: the mock's posts are imported without an asset, so the decision
  /// is kept on the post itself.
  func decidePost(_ postId: String, _ json: J) throws -> J {
    let sent = try readDecision(json, Self.postDecisions)
    let post = try findPost(postId)
    if post["status"].string == "deleted" { try fail(ErrorCodes.postNotFound) }
    let status = ["allowed": "published", "limited": "limited"][sent.decision] ?? "removed"
    if post["status"].string == status { try fail(ErrorCodes.assetDecisionUnchanged) }
    let removed = status == "removed"
    let removal: J = ["reason": J(sent.reason), "categories": J(sent.categories), "note": J(sent.note)]
    post.merge([
      ("status", J(status)), ("removedBy", removed ? J("moderator") : .null), ("removal", removed ? removal : .null),
      ("revision", J((post["revision"].int ?? 0) + 1)), ("updatedAt", J(now())),
    ])
    return showPost(post)
  }

  /// `PATCH /posts/:postId`: `featured` features it.
  func updatePost(_ postId: String, _ json: J) throws -> J {
    if !json.isObject { try invalid("validation/invalid-type", "", json) }
    try rejectUnknownKeys(json, "", ["featured", "revision"])
    if json.has("featured") && !boolean(json["featured"]) { try invalid("validation/invalid-type", "featured", json["featured"]) }
    let revision = json.has("revision") ? try checkInteger(json["revision"], "revision", 1, Int.max) : nil
    let post = try findPost(postId)
    if let revision, revision != post["revision"].int { try fail(ErrorCodes.postChanged) }
    let wasFeatured = post["featured"].bool == true
    if json["featured"].bool == true && !visiblePost(post) { try fail(ErrorCodes.postNotVisible) }
    if json.has("featured") {
      post["featured"] = json["featured"]
      post["revision"] = J((post["revision"].int ?? 0) + 1)
      post["updatedAt"] = J(now())
    }
    let isFeatured = post["featured"].bool == true
    if isFeatured != wasFeatured {
      let thread = state.threads[post["threadId"].string ?? ""]
      _ = addEvent(
        J([
          ("type", J(isFeatured ? "post.featured" : "post.unfeatured")),
          ("severity", J("low")),
          ("facts", J([
            J([("key", J("thread-namespace")), ("value", thread.isNull ? J("default") : thread["namespace"])]),
            J([("key", J("thread-id")), ("value", post["threadId"])]),
            J([("key", J("thread-key")), ("value", thread.isNull ? J("") : thread["key"])]),
            J([("key", J("post-id")), ("value", post["id"])]),
            J([("key", J("author-id")), ("value", post["authorId"])]),
          ])),
        ]),
        resource: .null
      )
    }
    return showPost(post)
  }
}
