#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI

/// A picture, video, voice clip or file in a chat message.
public struct ChatAttachment: Sendable, Equatable {
  public enum Kind: String, Sendable { case image, video, audio, file }

  public var type: Kind
  /// Its address, over HTTP or HTTPS, or a file on the device.
  public var url: String
  /// The file's name, shown for a `file`.
  public var name: String?
  /// Describes an image or a video.
  public var alt: String?
  public var width: Int?
  public var height: Int?

  public init(type: Kind, url: String, name: String? = nil, alt: String? = nil, width: Int? = nil, height: Int? = nil) {
    self.type = type
    self.url = url
    self.name = name
    self.alt = alt
    self.width = width
    self.height = height
  }
}

/// Where a chat message is.
public enum ChatItemStatus: String, Sendable {
  /// On its way to your server.
  case sending
  /// Waiting for a decision.
  case held
  /// Delivered.
  case sent
  /// Not allowed.
  case refused
  /// Not checked, because of a fault.
  case failed
}

/// How the chat shows a message with a moderation decision.
///
/// A limited message is delivered, and covered for whoever receives it. So is an age-restricted one,
/// when the person receiving it has confirmed their age; otherwise it's refused. Anything without a
/// final decision is held, so it's safe to deliver only messages whose status is `sent`.
public struct ChatItemState: Sendable, Equatable {
  public let status: ChatItemStatus
  public let covered: Bool

  public init(decision: String?, mine: Bool = false, ageConfirmed: Bool = false) {
    switch decision {
    case "allowed": (status, covered) = (.sent, false)
    case "limited": (status, covered) = (.sent, !mine)
    case "age-restricted" where ageConfirmed: (status, covered) = (.sent, !mine)
    case "age-restricted", "blocked", "purged": (status, covered) = (.refused, false)
    default: (status, covered) = (.held, false)
    }
  }
}

/// An emoji people reacted to a message with.
public struct ChatReaction: Sendable, Equatable {
  public var emoji: String
  /// How many people did. Shown from two.
  public var count: Int
  /// Whether the reader is one of them.
  public var mine: Bool

  public init(emoji: String, count: Int = 1, mine: Bool = false) {
    self.emoji = emoji
    self.count = count
    self.mine = mine
  }

  var text: String { count > 1 ? "\(emoji) \(count)" : emoji }
}

/// An emoji the reader can react with, and its name for VoiceOver.
public struct ChatReactionChoice: Sendable, Equatable {
  public var emoji: String
  public var label: String

  public init(emoji: String, label: String) {
    self.emoji = emoji
    self.label = label
  }

  /// Five common ones, named in English.
  public static let defaults = [
    ChatReactionChoice(emoji: "❤️", label: "Love"),
    ChatReactionChoice(emoji: "😂", label: "Funny"),
    ChatReactionChoice(emoji: "😮", label: "Surprised"),
    ChatReactionChoice(emoji: "😢", label: "Sad"),
    ChatReactionChoice(emoji: "👍", label: "Like"),
  ]
}

/// A message in a ``CalmLensChat``.
public struct ChatItem: Sendable, Equatable, Identifiable {
  public struct Author: Sendable, Equatable {
    public var name: String
    public var avatarURL: String?

    public init(name: String, avatarURL: String? = nil) {
      self.name = name
      self.avatarURL = avatarURL
    }
  }

  public var id: String
  /// Whether the reader wrote it.
  public var mine: Bool
  public var author: Author?
  public var text: String?
  public var attachments: [ChatAttachment]
  public var sentAt: Date?
  /// Someone else's message only shows once it's `sent`.
  public var status: ChatItemStatus
  /// Your own note in place of the usual one for its status, such as why it was refused, or on a
  /// covered message's cover. On someone else's message it shows under it, such as a safety tip.
  public var statusText: String?
  /// Hides the message behind a cover until the reader chooses to see it. Leave its `text` and
  /// `attachments` out to keep them on your server until then, and return them from `onReveal`.
  public var covered: Bool
  /// Whether the other person has read it.
  public var read: Bool
  public var reactions: [ChatReaction]

  public init(id: String, mine: Bool = false, author: Author? = nil, text: String? = nil, attachments: [ChatAttachment] = [],
    sentAt: Date?, status: ChatItemStatus = .sent, statusText: String? = nil, covered: Bool = false, read: Bool = false,
    reactions: [ChatReaction] = [])
  {
    self.id = id
    self.mine = mine
    self.author = author
    self.text = text
    self.attachments = attachments
    self.sentAt = sentAt
    self.status = status
    self.statusText = statusText
    self.covered = covered
    self.read = read
    self.reactions = reactions
  }

  var shows: Bool { mine || status == .sent }

  /// Whether the reader reacted with `emoji`.
  func reacted(_ emoji: String) -> Bool { reactions.contains { $0.mine && $0.emoji == emoji } }
}

/// The content of a covered message, for one you held back on your server.
public struct ChatRevealed: Sendable, Equatable {
  public var text: String?
  public var attachments: [ChatAttachment]?

  public init(text: String? = nil, attachments: [ChatAttachment]? = nil) {
    self.text = text
    self.attachments = attachments
  }
}

/// Options for the chat's message box.
public struct ChatComposerOptions: Sendable {
  public var placeholder: String?
  public var maxLength: Int?
  /// Whether it takes files.
  public var attachments: Bool
  /// The file types to offer, comma-separated: asset types, MIME types or extensions, such as `image,video/mp4,.pdf`.
  public var accept: String?
  public var multiple: Bool
  public var maxFiles: Int
  /// The uploader the files go to before `onSend`, which then gets their asset IDs. Without one,
  /// `onSend` gets the files.
  public var uploaderId: String?
  public var token: String?
  public var getToken: (@Sendable () async throws -> String)?
  public var tokenURL: String?
  public var projectId: String?
  /// The composer's own messages, such as `attach` and `tooManyAttachments`.
  public var messages: CalmLensMessages
  /// The text the box starts with. A later change to it does nothing.
  public var defaultValue: String

  public init(placeholder: String? = nil, maxLength: Int? = nil, attachments: Bool = false, accept: String? = "image/*,video/*",
    multiple: Bool = true, maxFiles: Int = 4, uploaderId: String? = nil, token: String? = nil,
    getToken: (@Sendable () async throws -> String)? = nil, tokenURL: String? = nil, projectId: String? = nil,
    messages: CalmLensMessages = .composer, defaultValue: String = "")
  {
    self.placeholder = placeholder
    self.maxLength = maxLength
    self.attachments = attachments
    self.accept = accept
    self.multiple = multiple
    self.maxFiles = max(1, maxFiles)
    self.uploaderId = uploaderId
    self.token = token
    self.getToken = getToken
    self.tokenURL = tokenURL
    self.projectId = projectId
    self.messages = messages
    self.defaultValue = defaultValue
  }
}

/// A conversation: its messages, and a box to write one. It shows what moderation did to each
/// message, and sends and receives through your own chat service. Give it a height: its messages
/// scroll within it.
///
/// ```swift
/// CalmLensChat(items: chat.items, onSend: { message in try await chat.send(message.text) })
/// ```
///
/// Accessibility identifiers follow the SDK's UI contract: `chat.message.<id>` with `.text`,
/// `.status`, `.covered`, `.reveal`, `.retry`, `.report`, `.react`, `.react.<n>` (each reaction to
/// choose from) and `.reactions`, `chat.older`, `chat.typing`, `composer.input` and `composer.submit`.
public struct CalmLensChat: View {
  @StateObject private var model: ChatModel
  @StateObject private var webCheck: WebViewHumanCheck
  private var configuration: ChatConfiguration
  private let composer: ChatComposerOptions
  private let imageLoader: (any CalmLensImageLoader)?
  @Environment(\.calmLensImageLoader) private var envImageLoader
  @Environment(\.calmLensBaseURL) private var envBaseURL
  @Environment(\.calmLensCDNBaseURL) private var envCDNBaseURL
  @Environment(\.calmLensTransport) private var envTransport

  /// - Parameters:
  ///   - items: the messages, oldest first. They come from your own chat service, so pass new ones as they arrive
  ///   - label: the accessible name of the list of messages, such as `Chat with Sam`
  ///   - hasOlder: shows a button that loads earlier messages
  ///   - typing: who's typing
  ///   - reactionChoices: the emoji offered with `onReact`, five common ones by default
  ///   - onSend: sends a message through your server. An error keeps what was written and shows its
  ///     description. Without it there's no message box
  ///   - onRetry: sends a failed message again
  ///   - onReveal: the reader chose to see a covered message. Return its content if you held it back
  ///   - onTyping: the reader is typing. Called at most every three seconds
  ///   - onReact: the reader reacted to someone else's message, or took their reaction back (`nil`)
  public init(items: [ChatItem], label: String? = nil, hasOlder: Bool = false, typing: [String] = [], disabled: Bool = false,
    composer: ChatComposerOptions = ChatComposerOptions(), reactionChoices: [ChatReactionChoice] = ChatReactionChoice.defaults,
    messages: CalmLensMessages = .chat,
    imageLoader: (any CalmLensImageLoader)? = nil,
    onSend: (@MainActor (ComposerSubmission) async throws -> Void)? = nil,
    onRetry: (@MainActor (ChatItem) async throws -> Void)? = nil,
    onReveal: (@MainActor (ChatItem) async throws -> ChatRevealed?)? = nil,
    onReport: (@MainActor (ChatItem) -> Void)? = nil,
    onLoadOlder: (@MainActor () async throws -> Void)? = nil,
    onTyping: (@MainActor () -> Void)? = nil,
    onError: (@MainActor (any Error) -> Void)? = nil,
    onReact: (@MainActor (ChatItem, String?) async throws -> Void)? = nil)
  {
    _model = StateObject(wrappedValue: ChatModel(draft: composer.defaultValue))
    _webCheck = StateObject(wrappedValue: WebViewHumanCheck(cdnBaseURL: WebViewHumanCheck.defaultCDNBaseURL, projectId: composer.projectId))
    self.composer = composer
    self.imageLoader = imageLoader
    configuration = ChatConfiguration(items: items, label: label, hasOlder: hasOlder, typing: typing, disabled: disabled,
      messages: messages, onSend: onSend, onRetry: onRetry, onReveal: onReveal, onReport: onReport, onLoadOlder: onLoadOlder,
      onTyping: onTyping, onError: onError, reactionChoices: reactionChoices, onReact: onReact)
    configuration.composer = Self.composer(composer, configuration)
  }

  public var body: some View {
    VStack(spacing: 0) {
      if composer.uploaderId != nil { CalmLensHumanCheckHost(webCheck) }
      ChatContent(model: model, configuration: resolved, imageLoader: imageLoader ?? envImageLoader)
    }
  }

  private var resolved: ChatConfiguration {
    guard let uploaderId = composer.uploaderId else { return configuration }
    var resolved = configuration
    resolved.composer?.client = {
      try CalmLensAppClient(uploaderId: uploaderId, token: composer.token, getToken: composer.getToken, tokenURL: composer.tokenURL,
        projectId: composer.projectId, baseURL: envBaseURL, cdnBaseURL: envCDNBaseURL, humanCheck: webCheck, transport: envTransport)
    }
    return resolved
  }

  static func composer(_ options: ChatComposerOptions, _ chat: ChatConfiguration) -> ComposerConfiguration? {
    guard let onSend = chat.onSend else { return nil }
    let text = chat.messages
    var composer = ComposerConfiguration(messages: options.messages, onSubmit: onSend)
    composer.label = text["composerLabel"]
    composer.placeholder = options.placeholder ?? text["composerPlaceholder"]
    composer.submitLabel = text["send"]
    composer.submittingLabel = text["sending"]
    composer.submitFailed = text["sendFailed"]
    composer.emptyMessage = text["emptyMessage"]
    composer.maxLength = options.maxLength
    composer.attachments = options.attachments
    composer.accept = options.accept
    composer.multiple = options.multiple
    composer.maxFiles = options.maxFiles
    composer.enabled = !chat.disabled
    composer.inline = true
    composer.onError = chat.onError
    return composer
  }
}

struct ChatConfiguration {
  var items: [ChatItem]
  var label: String?
  var hasOlder: Bool
  var typing: [String]
  var disabled: Bool
  var messages: CalmLensMessages
  var composer: ComposerConfiguration?
  var onSend: (@MainActor (ComposerSubmission) async throws -> Void)?
  var onRetry: (@MainActor (ChatItem) async throws -> Void)?
  var onReveal: (@MainActor (ChatItem) async throws -> ChatRevealed?)?
  var onReport: (@MainActor (ChatItem) -> Void)?
  var onLoadOlder: (@MainActor () async throws -> Void)?
  var onTyping: (@MainActor () -> Void)?
  var onError: (@MainActor (any Error) -> Void)?
  var reactionChoices = ChatReactionChoice.defaults
  var onReact: (@MainActor (ChatItem, String?) async throws -> Void)?
}

@MainActor
final class ChatModel: ObservableObject {
  static let typingInterval: TimeInterval = 3

  let composer = ComposerModel()
  @Published var draft: String
  @Published private(set) var revealed: [String: ChatRevealed] = [:]
  @Published private(set) var busy: Set<String> = []
  @Published private(set) var errors: [String: String] = [:]
  @Published private(set) var loadingOlder = false
  /// The message whose reactions are open to choose from.
  @Published private(set) var reacting: String?
  private var typedAt = Date.distantPast

  init(draft: String = "") { self.draft = draft }

  func write(_ text: String, _ chat: ChatConfiguration) {
    let clamped = chat.composer?.maxLength.map { String(text.prefix($0)) } ?? text
    guard clamped != draft else { return }
    draft = clamped
    if clamped.isEmpty { typedAt = .distantPast }
    guard !clamped.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, Date().timeIntervalSince(typedAt) >= Self.typingInterval
    else { return }
    typedAt = Date()
    chat.onTyping?()
  }

  func retry(_ item: ChatItem, _ chat: ChatConfiguration) async {
    await run(item, chat, fallback: "sendFailed") { try await chat.onRetry?(item) }
  }

  func reveal(_ item: ChatItem, _ chat: ChatConfiguration) async {
    await run(item, chat, fallback: "revealFailed") { self.revealed[item.id] = try await chat.onReveal?(item) ?? ChatRevealed() }
  }

  func toggleReactions(_ item: ChatItem) { reacting = reacting == item.id ? nil : item.id }

  /// Reacts with `emoji`, or takes it back when it's the reader's already.
  func react(_ item: ChatItem, _ emoji: String, _ chat: ChatConfiguration) async {
    reacting = nil
    let chosen = item.reacted(emoji)
    await run(item, chat, fallback: "reactFailed") { try await chat.onReact?(item, chosen ? nil : emoji) }
  }

  /// Runs one message's action, showing it as busy, and what went wrong.
  private func run(_ item: ChatItem, _ chat: ChatConfiguration, fallback: String, _ action: () async throws -> Void) async {
    guard busy.insert(item.id).inserted else { return }
    errors[item.id] = nil
    do {
      try await action()
    } catch {
      let failure = failureText(error, chat.messages, fallback: chat.messages[fallback])
      errors[item.id] = failure
      announce(failure)
      chat.onError?(error)
    }
    busy.remove(item.id)
  }

  func loadOlder(_ chat: ChatConfiguration) async {
    guard !loadingOlder else { return }
    loadingOlder = true
    do { try await chat.onLoadOlder?() } catch { chat.onError?(error) }
    loadingOlder = false
  }

  /// Forgets what the messages that have gone held.
  func keep(_ items: [ChatItem]) {
    let ids = Set(items.map(\.id))
    revealed = revealed.filter { ids.contains($0.key) }
    errors = errors.filter { ids.contains($0.key) }
    if let reacting, !ids.contains(reacting) { self.reacting = nil }
  }
}

struct ChatContent: View {
  @ObservedObject var model: ChatModel
  let configuration: ChatConfiguration
  let imageLoader: any CalmLensImageLoader

  @State private var atEnd = true
  @State private var leftEnd = Date.distantPast
  @State private var unseen = false
  @Environment(\.calmLensStyle) private var style

  private static let end = "chat.end"
  private var messages: CalmLensMessages { configuration.messages }
  private var shown: [ChatItem] { configuration.items.filter(\.shows) }

  var body: some View {
    VStack(spacing: 8) {
      log
      if !configuration.typing.isEmpty {
        Text(configuration.typing.count == 1 ? messages.format("typing", ["name": configuration.typing[0]]) : messages["typingSeveral"])
          .font(.footnote)
          .foregroundStyle(style.muted)
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, 12)
          .accessibilityAddTraits(.updatesFrequently)
          .accessibilityIdentifier("chat.typing")
      }
      if let composer = configuration.composer {
        ComposerContent(model: model.composer, text: Binding(get: { model.draft }, set: { model.write($0, configuration) }), configuration: composer)
          .padding([.horizontal, .bottom], 12)
      }
    }
    .background(style.background)
  }

  private var log: some View {
    ScrollViewReader { proxy in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0) {
          if configuration.hasOlder { olderButton }
          if shown.isEmpty {
            Text(messages["empty"])
              .foregroundStyle(style.muted)
              .frame(maxWidth: .infinity)
              .padding(.vertical, 32)
              .accessibilityIdentifier("chat.empty")
          }
          ForEach(Array(shown.enumerated()), id: \.element.id) { index, item in
            ChatRow(item: item, previous: index > 0 ? shown[index - 1] : nil, model: model, configuration: configuration, imageLoader: imageLoader, resized: { stay(proxy) })
              .id(item.id)
          }
          Color.clear.frame(height: 1).id(Self.end)
            .accessibilityHidden(true)
            .onAppear {
              atEnd = true
              unseen = false
            }
            .onDisappear {
              atEnd = false
              leftEnd = Date()
            }
        }
        .padding(12)
      }
      .background(GeometryReader { viewport in
        Color.clear.onChange(of: viewport.size.height) { _ in stay(proxy) }
      })
      .accessibilityElement(children: .contain)
      .accessibilityLabel(configuration.label ?? messages["label"])
      .overlay(alignment: .bottom) {
        if unseen {
          Button(messages["newMessages"]) { withAnimation { proxy.scrollTo(Self.end, anchor: .bottom) } }
            .buttonStyle(.borderedProminent)
            .controlSize(.small)
            .tint(style.accent)
            .foregroundStyle(style.accentText)
            .clipShape(Capsule())
            .padding(8)
            .accessibilityIdentifier("chat.new-messages")
        }
      }
      .onAppear { proxy.scrollTo(Self.end, anchor: .bottom) }
      .onChange(of: model.reacting) { _ in stay(proxy) }
      .onChange(of: shown) { [shown] next in moved(from: shown, to: next, proxy) }
    }
  }

  /// Keeps the end in view as the keyboard, a longer draft or the reactions to choose from take some
  /// of the list's height, or a picture grows to its own shape. That can push the end out of view just before the change is known.
  private func stay(_ proxy: ScrollViewProxy) {
    guard atEnd || Date().timeIntervalSince(leftEnd) < 0.5 else { return }
    Task { @MainActor in proxy.scrollTo(Self.end, anchor: .bottom) }
  }

  /// Follows new messages from the end, and keeps the reader's place anywhere else.
  private func moved(from before: [ChatItem], to after: [ChatItem], _ proxy: ScrollViewProxy) {
    model.keep(after)
    let added = after.last?.id != before.last?.id
    if atEnd || (added && after.last?.mine == true) {
      proxy.scrollTo(Self.end, anchor: .bottom)
    } else if added, after.last != nil {
      unseen = true
    } else if let first = before.first, after.first?.id != first.id {
      proxy.scrollTo(first.id, anchor: .top)
    }
  }

  private var olderButton: some View {
    Button(messages["loadOlder"]) { Task { await model.loadOlder(configuration) } }
      .buttonStyle(.bordered)
      .controlSize(.small)
      .tint(style.accent)
      .disabled(model.loadingOlder)
      .frame(maxWidth: .infinity)
      .padding(.bottom, 8)
      .accessibilityIdentifier("chat.older")
  }
}

private struct ChatRow: View {
  let item: ChatItem
  let previous: ChatItem?
  @ObservedObject var model: ChatModel
  let configuration: ChatConfiguration
  let imageLoader: any CalmLensImageLoader
  /// Called when a picture has taken its own shape.
  let resized: () -> Void

  @Environment(\.calmLensStyle) private var style
  @Environment(\.calmLensIcons) private var icons

  private var messages: CalmLensMessages { configuration.messages }
  private var tag: String { "chat.message.\(item.id)" }
  private var name: String { item.mine ? messages["you"] : item.author?.name ?? messages["them"] }
  private var covered: Bool { item.covered && model.revealed[item.id] == nil }
  private var busy: Bool { model.busy.contains(item.id) }

  private var newDay: Bool {
    guard let sentAt = item.sentAt else { return false }
    guard let before = previous?.sentAt else { return true }
    return !Calendar.current.isDate(sentAt, inSameDayAs: before)
  }

  private var grouped: Bool { !newDay && previous?.mine == item.mine && previous?.author?.name == item.author?.name }

  var body: some View {
    VStack(alignment: item.mine ? .trailing : .leading, spacing: 4) {
      if newDay, let sentAt = item.sentAt {
        Text(day(sentAt)).font(.footnote).foregroundStyle(style.muted).frame(maxWidth: .infinity).padding(.vertical, 8)
          .accessibilityAddTraits(.isHeader)
      }
      if !item.mine, !grouped, let author = item.author {
        Text(author.name).font(.footnote).foregroundStyle(style.muted).padding(.leading, avatarSpace).accessibilityHidden(true)
      }
      // A refused photo has nothing left to show but its status.
      if !item.mine || covered || !attachments.isEmpty || !(shownText ?? "").isEmpty {
        HStack(alignment: .bottom, spacing: 8) {
          if item.mine { Spacer(minLength: 48) } else if avatarSpace > 0 { avatar }
          bubble
          if !item.mine {
            HStack(spacing: 0) {
              if configuration.onReact != nil, !covered { reactButton }
              if configuration.onReport != nil { reportButton }
            }
            Spacer(minLength: 24)
          }
        }
      }
      if model.reacting == item.id, !item.mine, configuration.onReact != nil, !covered {
        reactionChoices.padding(.leading, avatarSpace)
      }
      if !item.reactions.isEmpty { reactions.padding(.leading, avatarSpace) }
      meta.padding(.leading, avatarSpace)
    }
    .frame(maxWidth: .infinity, alignment: item.mine ? .trailing : .leading)
    .padding(.top, grouped ? 4 : 12)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier(tag)
  }

  private var avatarSpace: CGFloat { !item.mine && safeMediaURL(item.author?.avatarURL) != nil ? 40 : 0 }

  @ViewBuilder private var avatar: some View {
    if grouped {
      Color.clear.frame(width: 32, height: 1)
    } else {
      RemoteImage(url: item.author?.avatarURL, loader: imageLoader, fills: true)
        .frame(width: 32, height: 32)
        .background(style.surface)
        .clipShape(Circle())
    }
  }

  private var shownText: String? { model.revealed[item.id]?.text ?? item.text }

  private var bubble: some View {
    VStack(alignment: .leading, spacing: 8) {
      if covered {
        Text(item.statusText ?? messages["covered"]).foregroundStyle(style.muted).accessibilityIdentifier("\(tag).covered")
        Button(messages["reveal"]) { Task { await model.reveal(item, configuration) } }
          .buttonStyle(.bordered)
          .controlSize(.small)
          .tint(style.accent)
          .disabled(busy)
          .accessibilityIdentifier("\(tag).reveal")
      } else {
        ForEach(Array(attachments.enumerated()), id: \.offset) { index, attachment in
          media(attachment.item, attachment.url, id: "\(tag).attachment.\(index)")
        }
        if let text = shownText, !text.isEmpty {
          Text(text)
            .textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityLabel("\(name): \(text)")
            .accessibilityIdentifier("\(tag).text")
        }
      }
    }
    .foregroundStyle(item.mine ? style.accentText : style.text)
    .padding(.horizontal, 12)
    .padding(.vertical, 8)
    .background(item.mine ? style.accent : style.surface, in: RoundedRectangle(cornerRadius: 18))
  }

  /// The attachments with an address that's safe to load.
  private var attachments: [(item: ChatAttachment, url: URL)] {
    (model.revealed[item.id]?.attachments ?? item.attachments).compactMap { attachment in
      safeMediaURL(attachment.url).map { (attachment, $0) }
    }
  }

  @ViewBuilder private func media(_ attachment: ChatAttachment, _ url: URL, id: String) -> some View {
    let ratio = attachment.width.flatMap { width in
      attachment.height.flatMap { height in width > 0 && height > 0 ? CGFloat(width) / CGFloat(height) : nil }
    }
    switch attachment.type {
    case .image:
      AttachedMedia(kind: .image, url: url, label: attachment.alt ?? messages["photo"], id: id, aspectRatio: ratio, imageLoader: imageLoader, resized: resized)
        .frame(maxWidth: 240, maxHeight: 320)
    case .video:
      AttachedMedia(kind: .video, url: url, label: attachment.alt ?? messages["video"], id: id, aspectRatio: ratio, imageLoader: imageLoader)
        .frame(maxWidth: 240, maxHeight: 320)
    case .audio:
      AttachedMedia(kind: .audio, url: url, label: attachment.alt ?? messages["audio"], id: id, imageLoader: imageLoader)
    case .file:
      Link(attachment.name ?? messages["file"], destination: url).underline().accessibilityIdentifier(id)
    }
  }

  private var reportButton: some View {
    Button { configuration.onReport?(item) } label: {
      IconView(icons.report, size: 14).frame(width: 44, height: 44).contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .foregroundStyle(style.muted)
    .accessibilityLabel(messages.format("report", ["name": name]))
    .accessibilityIdentifier("\(tag).report")
  }

  private var reactButton: some View {
    Button { model.toggleReactions(item) } label: {
      IconView(icons.react, size: 14).frame(width: 44, height: 44).contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .foregroundStyle(style.muted)
    .accessibilityLabel(messages.format("react", ["name": name]))
    .accessibilityAddTraits(model.reacting == item.id ? .isSelected : [])
    .accessibilityIdentifier("\(tag).react")
  }

  private var reactionChoices: some View {
    FlowLayout {
      ForEach(Array(configuration.reactionChoices.enumerated()), id: \.offset) { index, choice in
        let chosen = item.reacted(choice.emoji)
        Button { Task { await model.react(item, choice.emoji, configuration) } } label: {
          Text(choice.emoji).font(.title3).padding(4).frame(minWidth: 44, minHeight: 44)
            .background(chosen ? style.surface : .clear, in: Capsule())
            .overlay(Capsule().strokeBorder(chosen ? style.accent : .clear))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(choice.label)
        .accessibilityAddTraits(chosen ? .isSelected : [])
        .accessibilityIdentifier("\(tag).react.\(index)")
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(messages["reactions"])
  }

  private var reactions: some View {
    FlowLayout {
      ForEach(Array(item.reactions.enumerated()), id: \.offset) { _, reaction in
        Text(reaction.text)
          .font(.footnote)
          .foregroundStyle(style.text)
          .padding(.horizontal, 8)
          .padding(.vertical, 2)
          .background(style.surface, in: Capsule())
          .overlay(Capsule().strokeBorder(reaction.mine ? style.accent : .clear))
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(messages["reactions"])
    .accessibilityValue(item.reactions.map(\.text).joined(separator: ", "))
    .accessibilityIdentifier("\(tag).reactions")
  }

  private var meta: some View {
    HStack(alignment: .firstTextBaseline, spacing: 6) {
      if let sentAt = item.sentAt { Text(sentAt.formatted(date: .omitted, time: .shortened)).foregroundStyle(style.muted) }
      if let note { Text(note.text).foregroundStyle(note.problem ? style.danger : style.muted).accessibilityIdentifier("\(tag).status") }
      if item.mine, item.status == .failed, model.errors[item.id] == nil, configuration.onRetry != nil {
        Button(messages["retry"]) { Task { await model.retry(item, configuration) } }
          .buttonStyle(.borderless)
          .tint(style.accent)
          .disabled(busy)
          .accessibilityIdentifier("\(tag).retry")
      }
    }
    .font(.caption)
  }

  private var note: (text: String, problem: Bool)? {
    if let error = model.errors[item.id] { return (error, true) }
    guard item.mine else {
      return covered ? nil : item.statusText.flatMap { $0.isEmpty ? nil : ($0, false) }
    }
    if item.status == .sent {
      let text = item.statusText ?? (item.read ? messages["read"] : nil)
      return text.map { ($0, false) }
    }
    return (item.statusText ?? messages[item.status.rawValue], item.status == .refused || item.status == .failed)
  }

  private func day(_ date: Date) -> String {
    if Calendar.current.isDateInToday(date) { return messages["today"] }
    if Calendar.current.isDateInYesterday(date) { return messages["yesterday"] }
    return date.formatted(date: .long, time: .omitted)
  }
}

/// Lays views out in lines, as text does, starting another when one is full.
struct FlowLayout: Layout {
  private static let spacing: CGFloat = 4

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    arrange(subviews, width: proposal.width ?? .infinity).size
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    for (subview, place) in zip(subviews, arrange(subviews, width: bounds.width).places) {
      subview.place(at: CGPoint(x: bounds.minX + place.x, y: bounds.minY + place.y), proposal: .unspecified)
    }
  }

  private func arrange(_ subviews: Subviews, width: CGFloat) -> (places: [CGPoint], size: CGSize) {
    var places: [CGPoint] = []
    var size = CGSize.zero
    var next = CGPoint.zero
    for subview in subviews {
      let fitted = subview.sizeThatFits(.unspecified)
      // Half a point, as the width given back can be rounded down from the one asked for.
      if next.x > 0, next.x + fitted.width > width + 0.5 { next = CGPoint(x: 0, y: size.height + Self.spacing) }
      places.append(next)
      size = CGSize(width: max(size.width, next.x + fitted.width), height: max(size.height, next.y + fitted.height))
      next.x += fitted.width + Self.spacing
    }
    return (places, size)
  }
}

extension ChatReaction {
  init?(json: JSONValue) {
    guard let emoji = json["emoji"]?.string else { return nil }
    self.init(emoji: emoji, count: json["count"]?.int ?? 1, mine: json["mine"]?.bool ?? false)
  }
}

extension ChatReactionChoice {
  init?(json: JSONValue) {
    guard let emoji = json["emoji"]?.string, let label = json["label"]?.string else { return nil }
    self.init(emoji: emoji, label: label)
  }
}

extension ChatAttachment {
  init?(json: JSONValue) {
    guard let type = json["type"]?.string.flatMap(Kind.init(rawValue:)), let url = json["url"]?.string else { return nil }
    self.init(type: type, url: url, name: json["name"]?.string, alt: json["alt"]?.string, width: json["width"]?.int, height: json["height"]?.int)
  }
}

extension ChatItem {
  /// A message as JavaScript has it, with `sentAt` in milliseconds since the epoch.
  init?(json: JSONValue) {
    guard let id = json["id"]?.string else { return nil }
    self.init(id: id, mine: json["mine"]?.bool ?? false,
      author: json["author"]?["name"]?.string.map { Author(name: $0, avatarURL: json["author"]?["avatarUrl"]?.string) },
      text: json["text"]?.string, attachments: (json["attachments"]?.array ?? []).compactMap(ChatAttachment.init(json:)),
      sentAt: json["sentAt"]?.double.map { Date(timeIntervalSince1970: $0 / 1000) },
      status: json["status"]?.string.flatMap(ChatItemStatus.init(rawValue:)) ?? .sent, statusText: json["statusText"]?.string,
      covered: json["covered"]?.bool ?? false, read: json["read"]?.bool ?? false,
      reactions: (json["reactions"]?.array ?? []).compactMap(ChatReaction.init(json:)))
  }
}

extension ChatRevealed {
  init(json: JSONValue) {
    self.init(text: json["text"]?.string, attachments: json["attachments"]?.array?.compactMap(ChatAttachment.init(json:)))
  }
}
#endif
