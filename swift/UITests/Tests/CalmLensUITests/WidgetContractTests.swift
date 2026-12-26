#if canImport(SwiftUI)
import Foundation
import SwiftUI
import Testing
import ViewInspector

@testable import CalmLens
@testable import CalmLensUI

@MainActor @Suite struct WidgetContractTests {
  nonisolated static func load(_ name: String) throws -> JSONValue {
    let url = try #require(Bundle.module.url(forResource: name, withExtension: nil, subdirectory: "Resources"))
    let data = try Data(contentsOf: url)
    return try #require(JSONValue.parse(data))
  }

  @Test func shipsAllContractedWidgetsAndNeutralNativeMessages() throws {
    let contract = try Self.load("widget-contract.json")
    let messages = try Self.load("ui-messages.json")

    let widgets = try #require(contract["widgets"]?.array)
    #expect(widgets.count == 20)
    let appClients = try #require(contract["appClients"]?.array)
    #expect(appClients.count == 3)

    let forbidden = try Regex(#"\b(this site|on this site|from this page|click to|drag and drop)\b"#).ignoresCase()
    for domain in ["comments", "reviews", "uploader", "composer", "viewer", "chat", "report", "photos", "queue", "pages"] {
      let map = try #require(messages[domain]?.object)
      #expect(!map.isEmpty)
      for (key, value) in map {
        let text = try #require(value.string)
        #expect(text.firstMatch(of: forbidden) == nil, "Domain \(domain).\(key) contains web-only phrasing: \(text)")
      }
    }

    // Exercise each shipped CalmLensMessages static domain and required keys.
    #expect(!CalmLensMessages.comments["post"].isEmpty)
    #expect(!CalmLensMessages.reviews["writeReview"].isEmpty)
    #expect(!CalmLensMessages.uploader["chooseFile"].isEmpty)
    #expect(!CalmLensMessages.composer["placeholder"].isEmpty)
    #expect(!CalmLensMessages.composer["submitting"].isEmpty)
    #expect(!CalmLensMessages.composer["submitFailed"].isEmpty)
    #expect(!CalmLensMessages.viewer["videoLabel"].isEmpty)
    #expect(!CalmLensMessages.viewer["audioLabel"].isEmpty)
    #expect(!CalmLensMessages.viewer["previousRows"].isEmpty)
    #expect(!CalmLensMessages.viewer["nextRows"].isEmpty)
    #expect(!CalmLensMessages.viewer["documentFailed"].isEmpty)
    #expect(CalmLensMessages.chat.has("sendFailed"))
    #expect(CalmLensMessages.report.has("reasonRequired"))
    #expect(CalmLensMessages.photos.has("saveFailed"))
    #expect(CalmLensMessages.queue.has("decideFailed"))
  }

  @Test func spreadsheetAndMediaViewsMatchContractDefaults() throws {
    let sheet = CalmLensSpreadsheet(text: "Row 1: A=1")
    let mirror = Mirror(reflecting: sheet)
    let pageSize = mirror.children.first { $0.label == "pageSize" }?.value as? Int
    #expect(pageSize == 100)

    _ = CalmLensText(text: "Hello")
    _ = CalmLensVideo(src: "https://cdn.calmlens.test/v1/assets/proj_1/asset_1")
    _ = CalmLensAudio(src: "https://cdn.calmlens.test/v1/assets/proj_1/asset_1")
    _ = CalmLensWaveform(peaks: [0.2, 0.8])
    _ = CalmLensFilmstrip(src: "https://cdn.calmlens.test/v1/assets/proj_1/asset_1")
    _ = CalmLensImage(src: "https://cdn.calmlens.test/v1/assets/proj_1/asset_1")
    _ = CalmLensComposer { _ in }
    _ = CalmLensReviews(projectId: "proj_1", thread: "sku-1")
  }

  @Test func audioIsLabelledAndHasItsOwnControls() throws {
    let src = "https://cdn.calmlens.test/v1/assets/proj_1/asset_1"
    let audio = try CalmLensAudio(src: src).inspect()
    #expect(try audio.find(viewWithAccessibilityIdentifier: "calmlens.audio").accessibilityLabel().string() == "Audio")
    #expect(try audio.find(viewWithAccessibilityIdentifier: "calmlens.audio.play").accessibilityLabel().string() == "Play")
    let named = try CalmLensAudio(src: src, alt: "Interview").inspect()
    #expect(try named.find(viewWithAccessibilityIdentifier: "calmlens.audio").accessibilityLabel().string() == "Interview")
    #expect(try named.find(viewWithAccessibilityIdentifier: "calmlens.audio.position").accessibilityLabel().string() == "Position")
  }

  @available(*, deprecated)
  @Test func earlierViewerNamesStillWork() {
    #expect(CalmLensTextViewer.self == CalmLensText.self)
    #expect(CalmLensSpreadsheetViewer.self == CalmLensSpreadsheet.self)
    #expect(CalmLensDocumentViewer.self == CalmLensDocument.self)
  }
}
#endif
