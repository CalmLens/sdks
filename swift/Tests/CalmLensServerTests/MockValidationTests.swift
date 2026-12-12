import CalmLensServer
import Testing

@testable import CalmLensTesting

/// mock-validation.json (packages/sdk-contract/mockValidation.ts): the message the mock's validation
/// gives each issue is the one the API gives for that request, field, code and value.
@Suite struct MockValidationTests {
  static let cases = fixture("mock-validation")["cases"]!.array!

  @Test(arguments: cases.indices) func message(_ index: Int) {
    let item = Self.cases[index]
    // A case without a value is a missing field; a JSON null is a null one.
    let value = item["value"].map { J($0) }
    let message = MockValidation.message(
      item["operation"]?.string, item["path"]!.string!, item["code"]!.string!, value,
      key: item["key"]?.string, variant: item["variant"]?.string)
    #expect(message == item["message"]!.string!, "\(item)")
  }
}
