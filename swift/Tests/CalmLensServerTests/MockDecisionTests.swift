import Foundation
import Testing

@testable import CalmLensServer
@testable import CalmLensTesting

/// What the decision builder refuses beyond the shared scenarios.
@Suite struct MockDecisionTests {
  static func refusal(_ body: () throws -> MockDecision) -> CalmLensError? {
    do {
      _ = try body()
      return nil
    } catch {
      return error as? CalmLensError
    }
  }

  @Test func flagRefusesAQualifierOfAnotherNameWithTheSameDetailsAsATestInput() throws {
    // `harassment.insult` is a test input signal; the qualifier it declares is harassment-abuse.
    let error = try #require(Self.refusal { try MockDecision("blocked").flag("harassment", 0.93, qualifiers: ["harassment-insult": 0.91]) })
    #expect(error.code == CalmLensError.invalidArgument)
    #expect(error.details["category"] == "harassment")
    #expect(error.details["qualifier"] == "harassment-insult")
    #expect(error.details["reason"] == .string(TestInputs.QualifierError.unknown.rawValue))
    #expect(error.details["allowed"]?.array?.contains("harassment-abuse") == true)
  }

  struct Refused: Sendable, CustomTestStringConvertible {
    let testDescription: String
    let build: @Sendable () throws -> MockDecision
  }

  /// Each check refuses its mistake with `sdk/invalid-argument`.
  @Test(arguments: [
    Refused(testDescription: "unknown status") { try MockDecision("hidden") },
    Refused(testDescription: "unknown category") { try MockDecision("blocked").flag("gore", 0.9) },
    Refused(testDescription: "score above 1") { try MockDecision("blocked").flag("violence", 1.5) },
    Refused(testDescription: "infinite score") { try MockDecision("blocked").flag("violence", .infinity) },
    Refused(testDescription: "qualifier score below 0") {
      try MockDecision("blocked").flag("violence", 0.9, qualifiers: ["violence-threat": -0.1])
    },
    Refused(testDescription: "category flagged twice") { try MockDecision("blocked").flag("violence", 0.9).flag("violence", 0.8) },
    Refused(testDescription: "flagged category not evaluated") { try MockDecision("blocked").flag("violence", 0.9).notEvaluated("violence") },
    Refused(testDescription: "findings on a pending decision") { try MockDecision("pending").flag("violence", 0.9) },
    Refused(testDescription: "not evaluated on a failed decision") { try MockDecision("failed").notEvaluated("violence") },
    Refused(testDescription: "global region") { try MockDecision("allowed").region("global", "blocked", rule: "rule") },
    Refused(testDescription: "unknown region") { try MockDecision("allowed").region("US", "blocked", rule: "rule") },
    Refused(testDescription: "allowed regional status") { try MockDecision("allowed").region("DE", "allowed", rule: "rule") },
    Refused(testDescription: "empty rule") { try MockDecision("allowed").region("DE", "blocked", rule: "") },
    Refused(testDescription: "unknown regional category") {
      try MockDecision("allowed").region("DE", "blocked", rule: "rule", category: "gore")
    },
    Refused(testDescription: "region on a pending decision") { try MockDecision("pending").region("DE", "blocked", rule: "rule") },
    Refused(testDescription: "review on a failed decision") { try MockDecision("failed").pendingReview("sampled") },
    Refused(testDescription: "unknown review reason") { try MockDecision("allowed").pendingReview("reported") },
    Refused(testDescription: "sampled review with uncertain categories") {
      try MockDecision("allowed").pendingReview("sampled", uncertainCategories: ["hate"])
    },
    Refused(testDescription: "unknown uncertain category") {
      try MockDecision("allowed").pendingReview("uncertain", uncertainCategories: ["gore"])
    },
  ])
  func refuses(_ refused: Refused) {
    #expect(Self.refusal(refused.build)?.code == CalmLensError.invalidArgument)
  }

  /// Each builder method returns a new decision and leaves the one it was called on as it was.
  @Test func buildersLeaveTheOriginalUnchanged() throws {
    let original = try MockDecision("blocked")
    let flagged = try original.flag("violence", 0.9)
    #expect(original != flagged)
    #expect(original == (try MockDecision("blocked")))
    // The original still accepts the category the copy flagged.
    #expect(Self.refusal { try original.flag("violence", 0.8) } == nil)
  }
}
