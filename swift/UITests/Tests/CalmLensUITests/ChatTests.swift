#if canImport(SwiftUI)
import Foundation
import SwiftUI
import Testing
import ViewInspector

@testable import CalmLens
@testable import CalmLensUI

/// What the shared UI cases don't check of the chat.
@MainActor @Suite struct ChatTests {
  @Test func theReadersOwnReactionIsSelected() throws {
    let item = ChatItem(id: "m1", text: "Hello", sentAt: nil,
      reactions: [ChatReaction(emoji: "😂", mine: true), ChatReaction(emoji: "👍", count: 2)])
    let model = ChatModel()
    model.toggleReactions(item)
    let chat = ChatConfiguration(items: [item], hasOlder: false, typing: [], disabled: false, messages: .chat, onReact: { _, _ in })
    let view = ChatContent(model: model, configuration: chat, imageLoader: UICasesTests.NoImages())
    func selected(_ index: Int) throws -> Bool {
      try view.inspect().find(viewWithAccessibilityIdentifier: "chat.message.m1.react.\(index)").accessibilityTraits().contains(.isSelected)
    }
    #expect(try selected(1))
    #expect(try !selected(4))
  }

  @Test func theMessageBoxStartsWithItsDefaultValue() throws {
    let view = CalmLensChat(items: [], composer: ChatComposerOptions(defaultValue: "Hi Sam"), onSend: { _ in })
    let input = try view.inspect().find(viewWithAccessibilityIdentifier: "composer.input").textField().input()
    #expect(input == "Hi Sam")
  }
}
#endif
