import CalmLens
import SwiftUI
import Testing

@testable import CalmLensUI

/// What the React Native and Flutter packages share to show the views.
@Suite struct AppBridgeTests {
  @Test func readsEveryWayAThemeCanWriteAColour() {
    let style = CalmLensStyle(json: .parse(
      ##"{"accent":"#f00","text":"#00ff00","muted":"#0000ff80","border":"rgb(255, 0, 0)","surface":"rgba(0 0 255 / 0.5)","background":"transparent","danger":"nonsense","radius":12}"##
    ))
    #expect(style.accent == Color(.sRGB, red: 1, green: 0, blue: 0, opacity: 1))
    #expect(style.text == Color(.sRGB, red: 0, green: 1, blue: 0, opacity: 1))
    #expect(style.muted == Color(.sRGB, red: 0, green: 0, blue: 1, opacity: 128.0 / 255))
    #expect(style.border == Color(.sRGB, red: 1, green: 0, blue: 0, opacity: 1))
    #expect(style.surface == Color(.sRGB, red: 0, green: 0, blue: 1, opacity: 0.5))
    #expect(style.background == .clear)
    #expect(style.danger == nil)
    #expect(style.radius == 12)
  }

  @Test func aFetchedTokenTakesThePlaceOfAFixedOne() {
    let options = JSONValue.object(["token": .string("clct_fixed"), "maxFiles": .number(2), "accept": .array([.string("image/*"), .string("video/*")])])
    let fixed = ChatComposerOptions(json: options, messages: [:], getToken: nil)
    #expect(fixed.token == "clct_fixed")
    #expect(fixed.maxFiles == 2)
    #expect(fixed.accept == "image/*,video/*")
    #expect(ChatComposerOptions(json: options, messages: [:], getToken: { "clct_fresh" }).token == nil)
  }

  @Test func offersTheTypesAnAcceptListNames() {
    #expect(AppBridge.utTypes(for: ["image/*", " VIDEO/* ", "application/pdf", "image/*"]) == [.image, .movie, .pdf])
    #expect(AppBridge.utTypes(for: []) == [.item])
  }

  @Test func readsBackTheCropItSent() {
    let crop = CalmLensImageCrop(x: 10, y: 20, width: 300, height: 200, rotate: 90, flip: .horizontal, shape: .circle)
    #expect(CalmLensImageCrop(json: AppBridge.json(crop)) == crop)
    #expect(CalmLensImageCrop(json: .object(["x": .number(10), "y": .number(20)])) == nil)
  }

  @Test func takesARangeOnlyWithBothEndsInOrder() {
    #expect(AppBridge.timelineRange(1, 9) == 1...9)
    #expect(AppBridge.timelineRange(9, 1) == nil)
    #expect(AppBridge.timelineRange(1, nil) == nil)
  }
}
