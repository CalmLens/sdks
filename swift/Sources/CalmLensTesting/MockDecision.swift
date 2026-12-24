import CalmLensServer
import Foundation

/// A moderation decision for ``MockServerClient``'s `moderate` option or its `completeProcessing`,
/// started with a status: flag the categories it found, with their scores and qualifiers, mark the
/// categories it couldn't assess, and leave it waiting for human review. Each builder method returns
/// a new decision and checks its names and scores, throwing `sdk/invalid-argument` for one CalmLens
/// doesn't have.
///
/// ```swift
/// try MockDecision("blocked").flag("violence", 0.9, qualifiers: ["violence-threat": 0.9]).notEvaluated("profanity")
/// try MockDecision("limited").flag("violence", 0.5).pendingReview("uncertain", uncertainCategories: ["violence"])
/// try MockDecision("allowed").region("DE", "blocked", rule: "de-unconstitutional-symbols", category: "hate")
/// ```
public struct MockDecision: Sendable, Equatable {
  /// Where the mock's moderation leaves an upload: `pending` (still processing), `failed`
  /// (processing failed, retryable), or a decision with that moderation status (`purged` also
  /// removes the content).
  public static let statuses = ["pending", "failed", "allowed", "limited", "age-restricted", "blocked", "purged"]
  /// The policy action that gives each decided status.
  private static let statusActions = [
    "allowed": "allow", "limited": "limit", "age-restricted": "age-restrict", "blocked": "block", "purged": "purge",
  ]
  /// Why a decision waits for human review.
  private static let pendingReviewReasons = ["sampled", "uncertain"]
  /// The statuses a regional outcome can give: stricter than allowed.
  private static let regionStatuses = ["limited", "age-restricted", "blocked", "purged"]

  private struct Flag: Sendable, Equatable {
    var score: Double
    /// Qualifier scores, in the catalogue's order.
    var qualifiers: [(name: String, score: Double)]

    static func == (lhs: Flag, rhs: Flag) -> Bool {
      lhs.score == rhs.score && lhs.qualifiers.map(\.name) == rhs.qualifiers.map(\.name)
        && lhs.qualifiers.map(\.score) == rhs.qualifiers.map(\.score)
    }
  }

  private struct RegionOutcome: Sendable, Equatable {
    var region: String
    var status: String
    var rule: String
    var category: String?
  }

  private struct PendingReview: Sendable, Equatable {
    var reason: String
    var uncertainCategories: [String]
  }

  /// The decision's status, one of ``statuses``.
  public let status: String
  private var flags: [String: Flag] = [:]
  private var notEvaluatedCategories: [String] = []
  private var regions: [RegionOutcome] = []
  private var pending: PendingReview?
  private var ocr: JSONValue?
  private var linkDetection: JSONValue?
  private var people: JSONValue?
  private var faces: JSONValue?

  /// Starts a decision with this status, one of ``statuses``.
  /// - Throws: `sdk/invalid-argument` for an unknown status.
  public init(_ status: String) throws {
    guard Self.statuses.contains(status) else {
      throw invalidArgument("status must be one of \(Self.statuses.joined(separator: ", ")) (got \(JSONValue.quoted(status)))")
    }
    self.status = status
  }

  /// Records findings in `category` with its `score` (0 to 1) and, optionally, scores for its
  /// qualifiers, such as `["violence-threat": 0.9]`. The policy acts on a category at 0.5 and
  /// above, so `automated.flaggedCategories` lists it there unless the status is `allowed`.
  /// - Throws: `sdk/invalid-argument` for an unknown category or qualifier, a score outside 0 to 1, a
  ///   category already in the decision, or a `pending` or `failed` decision.
  public func flag(_ category: String, _ score: Double, qualifiers: [String: Double] = [:]) throws -> MockDecision {
    let category = try checkCategory(category)
    guard Self.isScore(score) else { throw invalidArgument("\(category)'s score must be from 0 to 1") }
    let allowed = MockClassification.qualifiers[category] ?? []
    for (qualifier, qualifierScore) in qualifiers.sorted(by: { $0.key < $1.key }) {
      guard allowed.contains(qualifier) else {
        // The same details as a test input's unknown qualifier.
        throw CalmLensError(
          code: CalmLensError.invalidArgument,
          message: "Unknown \(category) qualifier \(JSONValue.quoted(qualifier)): choose from \(allowed.joined(separator: ", "))",
          details: [
            "category": .string(category), "qualifier": .string(qualifier), "reason": "unknown-qualifier",
            "allowed": .array(allowed.map(JSONValue.string)),
          ])
      }
      guard Self.isScore(qualifierScore) else { throw invalidArgument("\(qualifier)'s score must be from 0 to 1") }
    }
    var copy = self
    copy.flags[category] = Flag(score: score, qualifiers: allowed.compactMap { name in qualifiers[name].map { (name, $0) } })
    return copy
  }

  /// Marks `category` as not assessed (`not-evaluated` for reason `not-supported`).
  /// - Throws: `sdk/invalid-argument` like ``flag(_:_:qualifiers:)``.
  public func notEvaluated(_ category: String) throws -> MockDecision {
    var copy = self
    copy.notEvaluatedCategories.append(try checkCategory(category))
    return copy
  }

  /// Adds a regional outcome, as `classification.moderation.regions` reports it: viewers under the
  /// `region` jurisdiction get `status` because of the mandatory `rule`, optionally for findings in
  /// `category`. The mock CDN applies it for a viewer whose `region` claim is under that
  /// jurisdiction. Outcomes are reported in call order.
  /// - Parameters:
  ///   - region: A jurisdiction other than `global`, such as `DE` or `FR`.
  ///   - status: `limited`, `age-restricted`, `blocked` or `purged`.
  /// - Throws: `sdk/invalid-argument` for another region or status, an empty rule, an unknown
  ///   category, or a `pending` or `failed` decision.
  public func region(_ region: String, _ status: String, rule: String, category: String? = nil) throws -> MockDecision {
    if undecided { throw invalidArgument("a \(self.status) decision has no regional outcomes") }
    let regions = MockJurisdictions.all.filter { $0 != "global" }
    guard regions.contains(region) else {
      throw invalidArgument("region must be one of \(regions.joined(separator: ", ")) (got \(JSONValue.quoted(region)))")
    }
    guard Self.regionStatuses.contains(status) else {
      throw invalidArgument("status must be one of \(Self.regionStatuses.joined(separator: ", ")) (got \(JSONValue.quoted(status)))")
    }
    guard !rule.isEmpty else { throw invalidArgument("rule must be a non-empty String") }
    let checked = try category.map { try Self.knownCategory($0) }
    var copy = self
    copy.regions.append(RegionOutcome(region: region, status: status, rule: rule, category: checked))
    return copy
  }

  /// Leaves the decision waiting for human review, as `classification.moderation.pendingReview`
  /// reports: `sampled`, or `uncertain` with the `uncertainCategories` that made it so.
  /// ``MockServerClient``'s `decide` clears it; `assets.decide` doesn't, as with the API.
  /// - Parameter reason: `sampled` or `uncertain`.
  /// - Throws: `sdk/invalid-argument` for a `pending` or `failed` decision, another reason, a
  ///   `sampled` reason with uncertain categories, or an unknown category.
  public func pendingReview(_ reason: String, uncertainCategories: [String] = []) throws -> MockDecision {
    if undecided { throw invalidArgument("a \(status) decision can't wait for review") }
    guard Self.pendingReviewReasons.contains(reason) else {
      throw invalidArgument("reason must be one of \(Self.pendingReviewReasons.joined(separator: ", "))")
    }
    if reason == "sampled" && !uncertainCategories.isEmpty { throw invalidArgument("a sampled review has no uncertain categories") }
    let categories = try uncertainCategories.map { try Self.knownCategory($0) }
    var copy = self
    copy.pending = PendingReview(reason: reason, uncertainCategories: categories)
    return copy
  }

  /// The text OCR finds in an image, for an upload that turns OCR on: `classification.ocr` reports
  /// `textRegions` (each `{ "box": { "left", "top", "width", "height" }, "personalInformation" }`),
  /// and `content.extractedText` holds `text` when the upload keeps its content.
  public func withOcr(_ text: String?, textRegions: [JSONValue] = []) throws -> MockDecision {
    var copy = self
    copy.ocr = .object(["text": text.map(JSONValue.string) ?? .null, "textRegions": .array(textRegions)])
    return copy
  }

  /// The QR codes (`{ "value", "box" }`) and links (`{ "url", "source" }`, `source` being `text`
  /// or `qr-code`) link detection finds, reported as `classification.linkDetection` of an image or
  /// a text asset unless the upload turns link detection off. QR codes apply only to images: a
  /// text asset reports these links, in place of the ones the mock reads in its text as the API
  /// does, and no QR codes.
  public func withLinkDetection(qrCodes: [JSONValue] = [], links: [JSONValue] = []) throws -> MockDecision {
    var copy = self
    copy.linkDetection = .object(["qrCodes": .array(qrCodes), "links": .array(links)])
    return copy
  }

  /// The people that person detection finds in an image (each `{ "box": { "left", "top", "width",
  /// "height" }, "confidence" }`, as fractions from 0 to 1), reported as
  /// `classification.personDetection` when the upload turns person detection on. Without them, the
  /// mock finds nobody.
  public func withPersonDetection(_ people: [JSONValue]) throws -> MockDecision {
    var copy = self
    copy.people = .array(people)
    return copy
  }

  /// The faces that face detection finds in an image (each `{ "box", "confidence" }` with an
  /// optional `"ageRange": { "low", "high" }`), reported as `classification.faceDetection` when the
  /// upload turns face detection on; `ageRange` only when the upload also asks for age estimation.
  /// Without them, the mock finds no faces.
  public func withFaceDetection(_ faces: [JSONValue]) throws -> MockDecision {
    var copy = self
    copy.faces = .array(faces)
    return copy
  }

  // MARK: For the fake API

  /// Whether the decision is `pending` or `failed`: no moderation decision yet.
  var undecided: Bool { status == "pending" || status == "failed" }

  /// What ``withPersonDetection(_:)`` set, as a new tree, or nil.
  var personFindings: J? { people.map { J($0) } }
  /// What ``withFaceDetection(_:)`` set, as a new tree, or nil.
  var faceFindings: J? { faces.map { J($0) } }
  /// What ``withOcr(_:textRegions:)`` set, as a new tree, or nil.
  var ocrFindings: J? { ocr.map { J($0) } }
  /// What ``withLinkDetection(qrCodes:links:)`` set, as a new tree, or nil.
  var linkFindings: J? { linkDetection.map { J($0) } }

  /// The moderation fields a decided asset gets, as the API sends them: the `automated` decision
  /// with every category (unflagged ones evaluated with score 0), the policy's actions and its
  /// `flaggedCategories`, which the decision in force repeats, decided by `automated`. A null tree
  /// for `pending` and `failed`.
  /// - Parameter requestedAt: When a pending review joined the queue, in epoch milliseconds.
  func report(_ requestedAt: Int = 0) -> J {
    if undecided { return .null }
    let evaluated = MockClassification.categories.filter { !notEvaluatedCategories.contains($0) }.map { ($0, flags[$0]?.score ?? 0) }
    let flagged = evaluated.filter { action($0.1) != "allow" }.map(\.0)
    let pendingReview: J =
      pending.map { review in
        J([("requestedAt", J(requestedAt)), ("reason", J(review.reason)), ("uncertainCategories", J(review.uncertainCategories))])
      } ?? .null
    return J([
      (
        "raw",
        J([
          ("categories", J(MockClassification.categories.map { ($0, categoryReport($0)) })), ("hashMatches", J.array()),
        ])
      ),
      ("decidedBy", "automated"), ("flaggedCategories", J(flagged)), ("masked", false), ("review", .null),
      (
        "automated",
        J([
          ("decision", J(status)),
          ("categories", J(evaluated.map { ($0.0, policyResult($0.1)) })),
          // The mock keeps no policies, so no policy is named.
          ("explanationComplete", true), ("policy", .null), ("source", "policy"), ("rule", .null),
          ("flaggedCategories", J(flagged)),
        ])
      ),
      ("pendingReview", pendingReview),
      (
        "regions",
        J(
          regions.map { outcome in
            J(
              [("region", J(outcome.region)), ("status", J(outcome.status)), ("rule", J(outcome.rule))]
                + (outcome.category.map { [("category", J($0))] } ?? []))
          })
      ),
    ])
  }

  // MARK: Checks

  private static func knownCategory(_ category: String) throws -> String {
    guard MockClassification.categories.contains(category) else { throw invalidArgument("\(category) is not a CalmLens category") }
    return category
  }

  private func checkCategory(_ category: String) throws -> String {
    let category = try Self.knownCategory(category)
    if undecided { throw invalidArgument("a \(status) decision has no findings") }
    if flags[category] != nil || notEvaluatedCategories.contains(category) {
      throw invalidArgument("\(category) is already in this decision")
    }
    return category
  }

  private static func isScore(_ score: Double) -> Bool { score.isFinite && score >= 0 && score <= 1 }

  private func action(_ score: Double) -> String {
    status != "allowed" && score >= 0.5 ? Self.statusActions[status]! : "allow"
  }

  /// A category's policy result. The mock keeps no policies: the category's setting is the
  /// decision's own action.
  private func policyResult(_ score: Double) -> J {
    J([
      ("score", J(score)), ("action", J(action(score))), ("source", J([("kind", J(score >= 0.5 ? "default" : "below-threshold"))])),
      ("settings", J([("action", J(Self.statusActions[status]!)), ("allowances", J.array()), ("restrictions", J.array())])),
    ])
  }

  /// The API's likelihood for a score (ClassificationCategories.ts, scoreToLikelihood).
  private static func likelihood(_ score: Double) -> String {
    if score >= 0.8 { return "very-likely" }
    if score >= 0.6 { return "likely" }
    if score >= 0.4 { return "possible" }
    if score >= 0.2 { return "unlikely" }
    return "very-unlikely"
  }

  private func categoryReport(_ category: String) -> J {
    if notEvaluatedCategories.contains(category) { return J([("status", "not-evaluated"), ("reason", "not-supported")]) }
    let flag = flags[category] ?? Flag(score: 0, qualifiers: [])
    let result = J([("status", "evaluated"), ("likelihood", J(Self.likelihood(flag.score))), ("score", J(flag.score))])
    if !flag.qualifiers.isEmpty {
      result["qualifiers"] = J(
        flag.qualifiers.map { qualifier in
          (qualifier.name, J([("status", "evaluated"), ("someScore", J(qualifier.score)), ("likelihood", J(Self.likelihood(qualifier.score)))]))
        })
    }
    return result
  }
}

/// What ``MockServerClient``'s `moderate` callback receives for each asset the mock moderates.
public struct MockModerationInput: Sendable {
  /// The asset as stored, still processing.
  public let asset: Asset
  /// The uploaded bytes and, for a `plaintext-document`, their text.
  public let content: Content
  /// Why the mock is moderating it: `upload` (`assets.create`, `assets.classify`, `text.classify` or
  /// a final part), `retry` (`assets.retry`) or `complete` (`completeProcessing` without a decision).
  public let trigger: String
  /// Whether the API would queue the work rather than answer with the decision: queued uploads,
  /// uploads of audio, video, documents, websites and plain text over 4 MiB (always moderated in the
  /// background, even when the caller waits), retries and `complete`.
  public let queued: Bool

  /// The content of a ``MockModerationInput``.
  public struct Content: Sendable {
    /// The uploaded bytes: nil without stored content, such as a website or removed content, and
    /// multipart parts joined in order.
    public let bytes: Data?
    /// The bytes decoded as UTF-8 for a `plaintext-document`, else nil.
    public let text: String?
  }
}
