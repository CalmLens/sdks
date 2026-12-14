@testable import CalmLensServer
@testable import CalmLensTesting
import Foundation
import Testing

/// The mock CDN checks transform options and reads selectors as the CDN does (testdata/transform-options.json,
/// packages/shared/src/TransformSelector.ts).
struct MockTransformTests {
  /// Each of the fixture's invalid options names exactly its unknown and invalid keys.
  @Test(arguments: fixture("transform-options")["invalid"]?.array ?? [])
  func checkNamesTheUnknownAndInvalidKeys(_ item: JSONValue) throws {
    let found = TransformRules.check(J(try #require(item["options"])))
    #expect(found.unknown == (item["unknownKeys"]?.array ?? []).compactMap(\.string), "\(item)")
    #expect(found.invalid == (item["invalidKeys"]?.array ?? []).compactMap(\.string), "\(item)")
  }

  /// Each fixture selector reads back to options that write the same selector.
  @Test(arguments: fixture("transform-options")["cases"]?.array ?? [])
  func readsEverySelectorBack(_ item: JSONValue) throws {
    let selector = try #require(item["selector"]?.string)
    let parsed = try TransformRules.parseSelector(selector)
    #expect(parsed.lens == nil)
    let options = try #require(parsed.options?.json.object)
    #expect(try CdnUrls.serialize(options.mapValues(TransformValue.init(json:))) == selector)
  }

  @Test func readsListItemsIntoAListInIndexOrder() throws {
    let parsed = try TransformRules.parseSelector("overlays.1.text=Hi,overlays.0.asset=a,overlays.1.color=FFF")
    #expect(parsed.lens == nil)
    let expected: J = ["overlays": [["asset": "a"], ["color": "#fff", "text": "Hi"]]]
    #expect(parsed.options == expected)
  }

  @Test func readsALensBeforeTheOptions() throws {
    let parsed = try TransformRules.parseSelector("@avatar,width=64")
    #expect(parsed.lens == "avatar")
    #expect(parsed.options == ["width": 64])
  }

  @Test(arguments: [
    "overlays.1.asset=a", "overlays.0.asset=a,overlays.2.asset=b", "overlays.00.asset=a", "overlays.0.asset=a,overlays.name=b", "overlays.0=a",
    "0.asset=a", "width=", "width=1,width=2", "width=%zz", "@Bad", "width=1,@lens", "width=1/height=2",
  ])
  func refusesMalformedSelectors(_ selector: String) {
    #expect(throws: TransformRules.InvalidSelector.self) { try TransformRules.parseSelector(selector) }
  }

  @Test func transformBoundSignedUrlLocksOverlaysAgainstStripping() async throws {
    let mock = try MockServerClient()
    let asset = try await mock.assets.classify(
      .content(.bytes(Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), type: "image/png")),
      AssetsCreateOptions(name: "photo.png", visibility: .value(.private), processingOptions: .value(.init(retainContent: true))))
    let signed = try mock.cdn.signAssetUrl(
      CdnAssetLocation(assetId: asset.id, resource: "rendered", transform: .selector("width=640,overlays.0.text=Sample,format=avif")))

    let prefix = signed.url.components(separatedBy: "/rendered/").first!
    let query = signed.url.components(separatedBy: "?").last!

    let ok = try await mock.fetchCdn(signed.url)
    #expect(ok.status == 200)

    let variedFormatDpr = try await mock.fetchCdn("\(prefix)/rendered/width=640,overlays.0.text=Sample,format=webp,dpr=2?\(query)")
    #expect(variedFormatDpr.status == 200)

    let info = try await mock.fetchCdn("\(prefix)/info")
    #expect(info.status == 200)

    for blockedPath in [
      "rendered/width=640",
      "rendered",
      "rendered/@sm",
      "original",
      "preview/width=640,overlays.0.text=Sample,format=avif",
    ] {
      let blocked = try await mock.fetchCdn("\(prefix)/\(blockedPath)")
      #expect(blocked.status == 403, "\(blockedPath)")
      #expect(JSONValue.parse(blocked.body)?["code"]?.string == ErrorCodes.signedUrlNotGranted, "\(blockedPath)")
    }
  }
}
