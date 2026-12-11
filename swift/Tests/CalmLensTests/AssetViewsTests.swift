import Foundation
import Testing

@testable import CalmLens

/// Replays asset-views.json (packages/sdk-contract/uiCases.ts): what JavaScript's asset view shows
/// for each asset URL, info and options, which the SwiftUI asset view must match.
struct AssetViewsTests {
  static let cases: [JSONValue] = (try? fixture("asset-views.json"))?["cases"]?.array ?? []

  @Test(arguments: cases.map { $0["name"]!.string! }) func matchesJavaScript(_ name: String) throws {
    let c = try #require(Self.cases.first { $0["name"]?.string == name })
    let o = c["options"]?.object ?? [:]
    let image = o.object("image") ?? [:]
    let options = AssetView.Options(
      display: o.string("display") ?? "full", viewerClaims: AppCasesTests.claims(o["viewerClaims"]), lens: image.string("lens"),
      transform: AppCasesTests.transform(image["transform"]), widths: image["widths"]?.array?.compactMap(\.int),
      stream: o.object("video")?["stream"]?.bool ?? true)
    let info = c["info"]?.isNull == false ? c["info"] : nil
    let view = try AssetView.resolve(src: c["src"]!.string!, info: info, unavailable: c["unavailable"]?.bool ?? false, options: options)
    #expect(view.json == c["view"])
  }
}
