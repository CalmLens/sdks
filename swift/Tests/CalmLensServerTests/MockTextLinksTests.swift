import CalmLensServer
import Testing

@testable import CalmLensTesting

/// The links the mock lists for a text asset, which the API's own link detection found in each text
/// of testdata/text-links.json (packages/sdk-contract/mockTextLinks.ts).
@Suite struct MockTextLinksTests {
  static let cases = fixture("text-links")["cases"]!.array!

  @Test(arguments: cases.indices) func links(_ index: Int) {
    let item = Self.cases[index]
    let text = item["text"]!.string!
    #expect(TextLinks.links(text) == item["links"]!.array!.map { $0.string! }, "\(item)")
  }
}
