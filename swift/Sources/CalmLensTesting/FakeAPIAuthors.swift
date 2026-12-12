import CalmLensServer
import Foundation

// Authors, from Ruby `fake_api.rb` (`touch_author` to `author_status_changed`).
//
// Like AuthorModel.ts: an upload naming an `authorId` creates or touches its author, and the
// author's strikes are their uploads whose current decision blocks or purges them. The mock counts
// strikes when it reads an author, from the uploads since the author's record began, so a deleted
// author's earlier uploads don't count again; `lastStrikeAt` is the latest such upload's
// `updatedAt`. The mock has no author rule, and a watched author's uploads aren't held.
extension FakeAPI {
  /// Records the author an upload names, or that it was seen again, and returns their status as
  /// the upload arrived (``uploadAuthor(_:)``), read before recording them, or nil without an author.
  func touchAuthor(_ asset: J) -> J? {
    guard let authorId = asset["authorId"].string else { return nil }
    let status = uploadAuthor(authorId)
    recordAuthor(authorId, asset["createdAt"])
    return status
  }

  /// Records an author first seen at `seenAt`, or that one was seen again then.
  func recordAuthor(_ authorId: String, _ seenAt: J) {
    let stored = state.authors[authorId]
    if !stored.isNull {
      stored["lastSeenAt"] = laterOf(stored["lastSeenAt"], seenAt)
      return
    }
    state.authors[authorId] = J([
      ("id", J(authorId)), ("authorId", J(authorId)), ("status", J("active")), ("statusUntil", .null),
      ("statusReason", .null), ("statusActor", .null), ("statusChangedAt", .null), ("strikes", J(0)),
      ("lastStrikeAt", .null), ("createdAt", seenAt), ("lastSeenAt", seenAt), ("revision", J(1)),
    ])
  }

  @discardableResult
  func findAuthor(_ authorId: String) throws -> J {
    let stored = state.authors[authorId]
    if stored.isNull { try fail(ErrorCodes.authorNotFound) }
    return stored
  }

  /// Whether an asset's current decision blocks or purges it, a strike against its author.
  private func authorStrike(_ item: J) -> Bool {
    ["blocked", "purged"].contains(item.dig("classification", "moderation", "decision").string ?? "")
  }

  /// Counts every author's strikes from the project's uploads, as the API keeps them.
  func countStrikes() {
    for stored in state.authors.values { stored.merge([("strikes", J(0)), ("lastStrikeAt", .null)]) }
    for item in projectAssets() {
      guard let authorId = item["authorId"].string else { continue }
      let stored = state.authors[authorId]
      guard !stored.isNull, item["parentId"].isNull,
        (item["createdAt"].double ?? 0) >= (stored["createdAt"].double ?? 0)
      else { continue }
      guard authorStrike(item) else { continue }

      stored["strikes"] = J((stored["strikes"].int ?? 0) + 1)
      let last = stored["lastStrikeAt"].truthy ? stored["lastStrikeAt"] : J(0)
      let at = item["updatedAt"].truthy ? item["updatedAt"] : item["createdAt"]
      stored["lastStrikeAt"] = laterOf(last, at)
    }
  }

  /// The author as the API returns it: a status whose `statusUntil` has passed has ended.
  func showAuthor(_ stored: J, counted: Bool = false) -> J {
    if !counted { countStrikes() }
    let untilTime = stored["statusUntil"]
    let ended = !untilTime.isNull && (untilTime.double ?? 0) <= Double(now())
    return J([
      ("authorId", stored["authorId"]), ("status", ended ? J("active") : stored["status"]),
      ("statusUntil", ended ? .null : untilTime), ("statusReason", ended ? .null : stored["statusReason"]),
      ("statusActor", ended ? .null : stored["statusActor"]),
      ("statusChangedAt", ended ? untilTime : stored["statusChangedAt"]),
      ("strikes", stored["strikes"]), ("lastStrikeAt", stored["lastStrikeAt"]), ("firstSeenAt", stored["createdAt"]),
      ("lastSeenAt", stored["lastSeenAt"]), ("revision", stored["revision"]),
      ("profile", authorProfile(stored["authorId"].string ?? "") ?? .null),
    ])
  }

  /// The profile hosted Comments keeps for a reader, whose author ID is their commenter ID, or nil
  /// for an author only uploads name. The mock imports and moderates no pictures.
  func authorProfile(_ authorId: String) -> J? {
    let commenter = state.commenters[authorId]
    if commenter.isNull { return nil }
    let published = state.comments.values.filter { $0["commenterId"].string == authorId && visibleComment($0) }.count
    let subject = commenter["subject"].string ?? ""
    return J([
      ("siteId", commenter["siteId"]),
      ("externalId", subject.hasPrefix("sso:") ? J(String(subject.dropFirst(4))) : .null),
      ("name", commenter["name"]), ("avatar", .null), ("email", commenter["email"]),
      ("replyEmails", commenter["replyEmails"]), ("publishedComments", J(published)), ("createdAt", commenter["createdAt"]),
    ])
  }

  /// `GET /projects/:projectId/authors/:authorId/export`: the author, and a reader's comments other
  /// than deleted ones, oldest first. The mock records no likes.
  func exportAuthor(_ authorId: String) throws -> J {
    let author = showAuthor(try findAuthor(authorId))
    let comments = state.comments.values
      .filter { $0["commenterId"].string == authorId && $0["status"].string != "deleted" }
      .sorted { left, right in
        let leftAt = left["createdAt"].double ?? 0, rightAt = right["createdAt"].double ?? 0
        if leftAt != rightAt { return leftAt < rightAt }
        return (left["id"].string ?? "") < (right["id"].string ?? "")
      }
    return J([
      ("author", author),
      ("comments", J(comments.map { comment -> J in
        let thread = state.commentThreads[comment["threadId"].string ?? ""]
        return J([
          ("id", comment["id"]), ("threadKey", thread.isNull ? J("") : thread["key"]),
          ("threadUrl", thread.isNull ? .null : thread["url"]),
          ("parentId", comment["parentId"]), ("body", comment["body"]), ("attachments", J.array()), ("status", comment["status"]),
          ("createdAt", comment["createdAt"]), ("editedAt", comment["editedAt"]),
        ])
      })),
      ("likes", J.array()),
    ])
  }

  /// `DELETE /projects/:projectId/authors/:authorId`: the author goes, and a reader is erased with
  /// them: their profile goes and their comments become deleted placeholders with no text.
  func deleteAuthor(_ authorId: String) throws -> J {
    _ = try findAuthor(authorId)
    state.authors.delete(authorId)
    guard state.commenters.delete(authorId) != nil else { return J.object() }

    let time = now()
    for comment in state.comments.values {
      if comment["commenterId"].string != authorId || comment["status"].string == "deleted" { continue }
      comment.merge([("status", J("deleted")), ("body", J("")), ("removedBy", .null), ("updatedAt", J(time))])
    }
    return J.object()
  }

  /// `GET /projects/:projectId/authors`: most recently seen first unless `sort` says otherwise,
  /// filtered by stored `status`. With `siteId`, only authors with uploads or a profile on the site,
  /// each with its `site` counts: like the API, those counts order the page, while each author's
  /// status and strikes stay project-wide.
  func listAuthors(_ query: J) throws -> J {
    let statusValue = query["status"]
    if !statusValue.isNull && !FakeAPI.authorStatuses.contains(statusValue.string ?? "\u{0}") {
      try invalid("validation/invalid-value", "status", statusValue)
    }
    let status = statusValue.string
    let siteId = query["siteId"].string
    if let siteId { _ = try findSite(siteId) }
    let (externalId, email) = try authorFilters(query)
    countStrikes()
    let activity = siteId.map { siteAuthorActivity($0) } ?? J.object()
    var items = state.authors.values.filter { stored in
      (status == nil || stored["status"].string == status)
        && authorMatches(stored["authorId"].string ?? "", externalId, email)
    }
    if siteId != nil {
      items = items.compactMap { stored in
        let site = activity[stored["authorId"].string ?? ""]
        if site.isNull { return nil }
        return stored.merging([
          ("strikes", site["strikes"]), ("createdAt", site["firstSeenAt"]), ("lastSeenAt", site["lastSeenAt"]),
        ])
      }
    }
    let result = try page(
      items, query, "authors:\(projectId):\(status ?? ""):\(siteId ?? ""):\(externalId ?? ""):\(email ?? "")",
      fields: ["lastSeenAt", "createdAt", "strikes", "id"],
      default: J([("field", J("lastSeenAt")), ("direction", J("desc"))])
    )
    return result.merging([
      ("items", J(result["items"].items.map { row -> J in
        let authorId = row["authorId"].string ?? ""
        let shown = showAuthor(state.authors[authorId], counted: true)
        return siteId != nil ? shown.merging([("site", activity[authorId])]) : shown
      })),
    ])
  }

  /// The list's `externalId` and `email` filters, checked as the API's query schema does; the email
  /// is trimmed and lowercased.
  func authorFilters(_ query: J) throws -> (String?, String?) {
    let externalId = query["externalId"].string
    if let externalId, jsLength(externalId) < 1 { try invalid("validation/too-small", "externalId", J(externalId)) }
    if let externalId, jsLength(externalId) > 300 { try invalid("validation/too-big", "externalId", J(externalId)) }
    let email = query["email"].string.map { strip($0).lowercased() }
    if let email, !matches(email, "\\A[^\\s@]+@[^\\s@]+\\.[^\\s@]+\\z") {
      try invalid("validation/invalid-format", "email", J(email))
    }
    if let email, jsLength(email) > 320 { try invalid("validation/too-big", "email", J(email)) }
    return (externalId, email)
  }

  /// Readers match the filters by their profile (both when both are given), and with `externalId`
  /// alone so does the author your uploads name with it.
  func authorMatches(_ authorId: String, _ externalId: String?, _ email: String?) -> Bool {
    if externalId == nil && email == nil { return true }
    if let profile = authorProfile(authorId),
      externalId == nil || profile["externalId"].string == externalId,
      email == nil || profile["email"].string == email
    {
      return true
    }
    return email == nil && authorId == externalId
  }

  /// `PATCH /projects/:projectId/authors/:authorId/profile`: sets a reader's `replyEmails`. An
  /// author without a profile (one only uploads name) is `author/not-found`.
  func updateAuthorProfile(_ authorId: String, _ json: J) throws -> J {
    let body = json.isObject ? json : J.object()
    if let unknown = body.keys.first(where: { $0 != "replyEmails" }) {
      try invalid("validation/unknown-field", "", body, key: unknown)
    }
    let replyEmails = MockValidation.at(body, "replyEmails")
    guard let flag = replyEmails?.bool else { try invalid("validation/invalid-type", "replyEmails", replyEmails) }
    let stored = try findAuthor(authorId)
    let commenter = state.commenters[authorId]
    if commenter.isNull { try fail(ErrorCodes.authorNotFound) }

    commenter["replyEmails"] = J(flag)
    return showAuthor(stored)
  }

  /// Each author's uploads on a site, counted from the project's uploads since the author's record
  /// began: `siteId`, `strikes` (decided blocked or purged), `firstSeenAt` and `lastSeenAt`. A
  /// reader of the site is seen there from their first sign-in or import, as AuthorModel.ensure
  /// records it. An object by author ID.
  func siteAuthorActivity(_ siteId: String) -> J {
    let activity = uploadAuthorActivity(siteId)
    for commenter in state.commenters.values {
      guard commenter["siteId"].string == siteId, let id = commenter["id"].string, state.authors.has(id) else { continue }

      let seenAt = commenter["createdAt"]
      if !activity.has(id) {
        activity[id] = J([("siteId", J(siteId)), ("strikes", J(0)), ("firstSeenAt", seenAt), ("lastSeenAt", seenAt)])
      }
      let site = activity[id]
      site["firstSeenAt"] = earlierOf(site["firstSeenAt"], seenAt)
      site["lastSeenAt"] = laterOf(site["lastSeenAt"], seenAt)
    }
    return activity
  }

  func uploadAuthorActivity(_ siteId: String) -> J {
    let activity = J.object()
    for item in projectAssets() {
      guard let authorId = item["authorId"].string else { continue }
      let stored = state.authors[authorId]
      guard !stored.isNull, item["parentId"].isNull, item["siteId"].string == siteId,
        (item["createdAt"].double ?? 0) >= (stored["createdAt"].double ?? 0)
      else { continue }

      let key = stored["authorId"].string ?? authorId
      if !activity.has(key) {
        activity[key] = J([
          ("siteId", J(siteId)), ("strikes", J(0)), ("firstSeenAt", item["createdAt"]), ("lastSeenAt", item["createdAt"]),
        ])
      }
      let site = activity[key]
      site["firstSeenAt"] = earlierOf(site["firstSeenAt"], item["createdAt"])
      site["lastSeenAt"] = laterOf(site["lastSeenAt"], item["createdAt"])
      if authorStrike(item) { site["strikes"] = J((site["strikes"].int ?? 0) + 1) }
    }
    return activity
  }

  func author(_ method: String, _ authorId: String, _ json: J) throws -> J {
    switch method {
    case "GET": return showAuthor(try findAuthor(authorId))
    case "PATCH": return try updateAuthor(authorId, json)
    case "DELETE": return try deleteAuthor(authorId)
    default: try routeNotFound(method, ["projects", projectId, "authors", authorId])
    }
  }

  /// `GET /projects/:projectId/authors/:authorId/signals`: the mock gives no bot or spam signals,
  /// so an author it knows has none.
  func authorSignals(_ authorId: String) throws -> J {
    _ = try findAuthor(authorId)
    return J([("items", J.array())])
  }

  /// Like AuthorApi.ts's schema: a strict body with a known `status`, whole-number `statusUntil`
  /// and `revision`, and a `reason` of at most `authorReasonMaxLength` characters once trimmed.
  func checkAuthorUpdate(_ json: J) throws {
    if let unknown = json.keys.first(where: { !FakeAPI.authorUpdateKeys.contains($0) }) {
      try invalid("validation/unknown-field", "", json, key: unknown)
    }
    let status = MockValidation.at(json, "status")
    if !FakeAPI.authorStatuses.contains(status?.string ?? "\u{0}") { try invalid("validation/invalid-value", "status", status) }
    let untilTime = json["statusUntil"], reason = json["reason"]
    if !(untilTime.isNull || wholeNumber(untilTime)) { try invalid("validation/invalid-type", "statusUntil", untilTime) }
    if !(reason.isNull || reason.isString) { try invalid("validation/invalid-type", "reason", reason) }
    if let text = reason.string, peopleLength(strip(text)) > FakeAPI.authorReasonMaxLength {
      try invalid("validation/too-big", "reason", reason)
    }
    if json.has("revision") && !wholeNumber(json["revision"]) {
      try invalid("validation/invalid-type", "revision", json["revision"])
    }
  }

  /// Whether `untilTime` suits `status`: a future time for `suspended`, none or a future time for
  /// `watched`, and none for `active` and `banned`.
  func statusUntilValid(_ status: String, _ untilTime: Int?, _ now: Int) -> Bool {
    switch status {
    case "suspended": return untilTime.map { $0 > now } ?? false
    case "watched": return untilTime.map { $0 > now } ?? true
    default: return untilTime == nil
    }
  }

  /// `PATCH /projects/:projectId/authors/:authorId`, like AuthorApi.ts: the body is checked first,
  /// then a `revision` other than the author's is `author/changed`, then `statusUntil` must suit
  /// the status. A change of status or `statusUntil` records `author.status-changed`.
  func updateAuthor(_ authorId: String, _ json: J) throws -> J {
    let body = json.isObject ? json : J.object()
    try checkAuthorUpdate(body)
    let stored = try findAuthor(authorId)
    if body.has("revision") && body["revision"] != stored["revision"] { try fail(ErrorCodes.authorChanged) }
    let time = now()
    let status = body["status"].string ?? ""
    // Ruby's `to_i` truncates.
    let untilTime = body["statusUntil"].double.map { Int($0) }
    if !statusUntilValid(status, untilTime, time) { try fail(ErrorCodes.authorStatusUntilInvalid) }

    let previous = showAuthor(stored)["status"]
    let changed = previous.string != status || stored["statusUntil"] != J(untilTime)
    let reason = body["reason"].string.map(strip) ?? ""
    stored.merge([
      ("status", J(status)), ("statusUntil", J(untilTime)), ("statusReason", reason.isEmpty ? .null : J(reason)),
      ("statusActor", FakeAPI.apiKeyActor.copy()), ("statusChangedAt", J(time)),
      ("revision", J((stored["revision"].int ?? 0) + 1)),
    ])
    if changed { authorStatusChanged(stored, previous) }
    return showAuthor(stored, counted: true)
  }

  func authorStatusChanged(_ stored: J, _ previous: J) {
    _ = addEvent(J([
      ("type", J("author.status-changed")), ("severity", J("high")),
      ("facts", J([
        J([("key", J("author-id")), ("value", stored["authorId"])]),
        J([("key", J("status")), ("value", stored["status"])]),
        J([("key", J("previous-status")), ("value", previous)]),
        J([("key", J("status-until")), ("value", stored["statusUntil"])]),
        J([("key", J("reason")), ("value", stored["statusReason"])]),
        J([("key", J("strikes")), ("value", stored["strikes"])]),
      ])),
    ]))
  }
}
