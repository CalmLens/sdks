#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI

/// A decision a reviewer can make.
public enum ReviewQueueDecision: String, Sendable, CaseIterable {
  case allowed, limited
  case ageRestricted = "age-restricted"
  case blocked

  var messageKey: String {
    switch self {
    case .allowed: "decideAllowed"
    case .limited: "decideLimited"
    case .ageRestricted: "decideAgeRestricted"
    case .blocked: "decideBlocked"
    }
  }
}

/// Something waiting for a decision in a ``CalmLensReviewQueue``.
public struct ReviewQueueItem: Sendable, Equatable, Identifiable {
  public enum Kind: String, Sendable { case text, image, video, audio, file }

  /// An earlier post the item answers.
  public struct Post: Sendable, Equatable {
    public var author: String?
    public var text: String

    public init(author: String? = nil, text: String) {
      self.author = author
      self.text = text
    }
  }

  /// Your ID for the item, such as its asset ID.
  public var id: String
  public var type: Kind
  public var text: String?
  /// Where the reviewer's device gets the file: a signed asset URL from your server.
  public var url: String?
  public var name: String?
  public var alt: String?
  public var author: String?
  public var queuedAt: Date?
  /// Why it's in the queue: `sampled`, `uncertain`, `reported`, `held` or your own text.
  public var reason: String?
  /// What whoever reported it said.
  public var reportNote: String?
  /// What moderation found, in words a reviewer reads.
  public var categories: [String]
  /// The decision as it stands: `allowed`, `limited`, `age-restricted`, `blocked` or `purged`.
  /// Changing it needs a note.
  public var decision: String?
  /// Earlier posts the item answers, oldest first.
  public var context: [Post]

  public init(id: String, type: Kind, text: String? = nil, url: String? = nil, name: String? = nil, alt: String? = nil, author: String? = nil,
    queuedAt: Date? = nil, reason: String? = nil, reportNote: String? = nil, categories: [String] = [], decision: String? = nil,
    context: [Post] = [])
  {
    self.id = id
    self.type = type
    self.text = text
    self.url = url
    self.name = name
    self.alt = alt
    self.author = author
    self.queuedAt = queuedAt
    self.reason = reason
    self.reportNote = reportNote
    self.categories = categories
    self.decision = decision
    self.context = context
  }
}

/// Some of the queue, and where the rest starts.
public struct ReviewQueuePage: Sendable, Equatable {
  public var items: [ReviewQueueItem]
  /// Passed back to `load` for the next page. Leave it out on the last one.
  public var nextCursor: String?

  public init(items: [ReviewQueueItem], nextCursor: String? = nil) {
    self.items = items
    self.nextCursor = nextCursor
  }
}

/// What a reviewer decided.
public struct ReviewQueueVerdict: Sendable, Equatable {
  public let decision: ReviewQueueDecision
  /// The reviewer's note, or an empty string.
  public let note: String
}

/// Shows your reviewers one waiting item at a time, and records what they decide. It reads and
/// decides through your server, so no API key reaches the device.
///
/// Accessibility identifiers follow the SDK's UI contract: `queue.title`, `queue.text`,
/// `queue.reveal`, `queue.media`, `queue.note`, `queue.error`, `queue.decide.<decision>`,
/// `queue.skip`, `queue.retry` and `queue.refresh`.
public struct CalmLensReviewQueue: View {
  @StateObject private var model = ReviewQueueModel()
  private let configuration: ReviewQueueConfiguration
  private let imageLoader: (any CalmLensImageLoader)?
  @Environment(\.calmLensImageLoader) private var envImageLoader

  /// - Parameters:
  ///   - decisions: the decisions reviewers can make
  ///   - coverMedia: covers pictures and videos until the reviewer chooses to look
  ///   - noteMaxLength: the longest note, in characters. CalmLens keeps up to 1,499
  ///   - load: reads waiting items from your server, oldest first. Check there that the caller is a reviewer
  ///   - onDecide: records a decision through your server. An error keeps the item and shows its description
  public init(decisions: [ReviewQueueDecision] = ReviewQueueDecision.allCases, coverMedia: Bool = true, noteMaxLength: Int = 1499,
    messages: CalmLensMessages = .queue, imageLoader: (any CalmLensImageLoader)? = nil,
    load: @escaping @MainActor (String?) async throws -> ReviewQueuePage,
    onDecide: @escaping @MainActor (ReviewQueueItem, ReviewQueueVerdict) async throws -> Void,
    onError: (@MainActor (any Error) -> Void)? = nil)
  {
    configuration = ReviewQueueConfiguration(decisions: decisions, coverMedia: coverMedia, noteMaxLength: noteMaxLength, messages: messages,
      load: load, onDecide: onDecide, onError: onError)
    self.imageLoader = imageLoader
  }

  public var body: some View {
    ReviewQueueContent(model: model, configuration: configuration, imageLoader: imageLoader ?? envImageLoader)
      .task { await model.start(configuration) }
  }
}

struct ReviewQueueConfiguration {
  var decisions: [ReviewQueueDecision]
  var coverMedia: Bool
  var noteMaxLength: Int
  var messages: CalmLensMessages
  var load: @MainActor (String?) async throws -> ReviewQueuePage
  var onDecide: @MainActor (ReviewQueueItem, ReviewQueueVerdict) async throws -> Void
  var onError: (@MainActor (any Error) -> Void)?
}

@MainActor
final class ReviewQueueModel: ObservableObject {
  /// How few items are left before the next page is read.
  static let readAhead = 3

  @Published private(set) var items: [ReviewQueueItem] = []
  @Published private(set) var cursor: String?
  @Published private(set) var loading = true
  @Published private(set) var loadError: String?
  @Published private(set) var deciding: ReviewQueueDecision?
  @Published private(set) var note = ""
  @Published private(set) var error: String?
  @Published private(set) var revealed = false
  /// Decided here, in case a page read at the same time still has them.
  private var decided: Set<String> = []
  private var started = false

  /// Reads the queue the first time the view shows.
  func start(_ queue: ReviewQueueConfiguration) async {
    guard !started else { return }
    started = true
    await load(queue)
  }

  /// Reads the queue again from the start.
  func reload(_ queue: ReviewQueueConfiguration) async {
    guard !loading else { return }
    items = []
    cursor = nil
    startItem()
    await load(queue)
  }

  private func load(_ queue: ReviewQueueConfiguration) async {
    loading = true
    loadError = nil
    do {
      let page = try await queue.load(cursor)
      let known = Set(items.map(\.id)).union(decided)
      items += page.items.filter { !known.contains($0.id) }
      cursor = page.nextCursor
    } catch {
      loadError = failureText(error, queue.messages, fallback: queue.messages["loadFailed"])
      queue.onError?(error)
    }
    loading = false
  }

  private func startItem() {
    note = ""
    error = nil
    revealed = false
  }

  /// Shows the next item, and reads more when few are left.
  private func advance(_ queue: ReviewQueueConfiguration) async {
    startItem()
    if cursor != nil, items.count < Self.readAhead, !loading { await load(queue) }
  }

  func reveal() { revealed = true }

  func write(_ text: String, _ queue: ReviewQueueConfiguration) {
    let clamped = String(text.prefix(queue.noteMaxLength))
    guard clamped != note else { return }
    note = clamped
    error = nil
  }

  func decide(_ item: ReviewQueueItem, _ decision: ReviewQueueDecision, _ queue: ReviewQueueConfiguration) async {
    guard deciding == nil else { return }
    let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
    if let current = item.decision, current != decision.rawValue, trimmed.isEmpty { return refuse(queue.messages["noteRequired"]) }
    deciding = decision
    error = nil
    do {
      try await queue.onDecide(item, ReviewQueueVerdict(decision: decision, note: trimmed))
    } catch {
      deciding = nil
      refuse(failureText(error, queue.messages, fallback: queue.messages["decideFailed"]))
      queue.onError?(error)
      return
    }
    deciding = nil
    decided.insert(item.id)
    items.removeAll { $0.id == item.id }
    announce(queue.messages["decided"])
    await advance(queue)
  }

  private func refuse(_ text: String) {
    error = text
    announce(text)
  }

  func skip(_ queue: ReviewQueueConfiguration) async {
    guard deciding == nil, !items.isEmpty else { return }
    items.append(items.removeFirst())
    await advance(queue)
  }
}

struct ReviewQueueContent: View {
  @ObservedObject var model: ReviewQueueModel
  let configuration: ReviewQueueConfiguration
  let imageLoader: any CalmLensImageLoader

  @Environment(\.calmLensStyle) private var style

  private var messages: CalmLensMessages { configuration.messages }

  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      if let item = model.items.first {
        review(item)
      } else if model.loading {
        title(messages["loading"])
      } else if let error = model.loadError {
        title(error)
        again("retry")
      } else {
        title(messages["emptyTitle"])
        Text(messages["empty"]).foregroundStyle(style.muted).accessibilityIdentifier("queue.empty")
        again("refresh")
      }
    }
    .padding()
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(style.background)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(messages["label"])
  }

  private func title(_ text: String) -> some View {
    Text(text).font(.headline).foregroundStyle(style.text).accessibilityAddTraits(.isHeader).accessibilityIdentifier("queue.title")
  }

  private func again(_ key: String) -> some View {
    Button(messages[key]) { Task { await model.reload(configuration) } }
      .buttonStyle(.bordered)
      .tint(style.accent)
      .accessibilityIdentifier("queue.\(key)")
  }

  @ViewBuilder private func review(_ item: ReviewQueueItem) -> some View {
    HStack {
      title(messages.format(model.cursor == nil ? "waiting" : "waitingMore", ["count": model.items.count]))
      Spacer()
      if model.items.count > 1 {
        Button(messages["skip"]) { Task { await model.skip(configuration) } }
          .buttonStyle(.bordered)
          .controlSize(.small)
          .tint(style.accent)
          .disabled(model.deciding != nil)
          .accessibilityIdentifier("queue.skip")
      }
    }
    if !item.context.isEmpty { context(item.context) }
    content(item)
    facts(item)
    noteField(item)
    if let error = model.error { ProblemText(error, id: "queue.error") }
    VStack(alignment: .leading, spacing: 8) {
      Text(messages["decide"]).font(.subheadline).foregroundStyle(style.muted)
      LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
        ForEach(configuration.decisions, id: \.self) { decision in
          Button { Task { await model.decide(item, decision, configuration) } } label: {
            HStack(spacing: 6) {
              if model.deciding == decision { ProgressView().controlSize(.small) }
              Text(messages[decision.messageKey])
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 4)
          }
          .buttonStyle(.bordered)
          .tint(style.accent)
          .disabled(model.deciding != nil)
          .accessibilityIdentifier("queue.decide.\(decision.rawValue)")
        }
      }
    }
  }

  private func context(_ posts: [ReviewQueueItem.Post]) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(messages["context"]).font(.subheadline).foregroundStyle(style.muted)
      ForEach(Array(posts.enumerated()), id: \.offset) { index, post in
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          if let author = post.author { Text(author).fontWeight(.semibold) }
          Text(post.text).accessibilityIdentifier("queue.context.\(index)")
        }
        .foregroundStyle(style.text)
      }
    }
  }

  @ViewBuilder private func content(_ item: ReviewQueueItem) -> some View {
    let label = item.alt ?? item.name ?? messages["openFile"]
    if item.type == .text, let text = item.text {
      Text(text)
        .textSelection(.enabled)
        .foregroundStyle(style.text)
        .accessibilityIdentifier("queue.text")
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(style.surface, in: RoundedRectangle(cornerRadius: style.radius))
    } else if let url = safeMediaURL(item.url) {
      switch item.type {
      case .image, .video:
        if configuration.coverMedia && !model.revealed {
          notice {
            Text(messages["covered"]).foregroundStyle(style.muted).accessibilityIdentifier("queue.covered")
            Button(messages["reveal"]) { model.reveal() }.buttonStyle(.bordered).tint(style.accent).accessibilityIdentifier("queue.reveal")
          }
        } else {
          AttachedMedia(kind: item.type == .image ? .image : .video, url: url, label: label, id: "queue.media", imageLoader: imageLoader)
            .frame(maxHeight: 480)
        }
      case .audio:
        AttachedMedia(kind: .audio, url: url, label: label, id: "queue.media", imageLoader: imageLoader)
      case .text, .file:
        notice { Link(messages["openFile"], destination: url).tint(style.accent).accessibilityIdentifier("queue.file") }
      }
    } else {
      notice { Text(messages["noPreview"]).foregroundStyle(style.muted).accessibilityIdentifier("queue.no-preview") }
    }
  }

  private func notice<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
    VStack(spacing: 10, content: content)
      .multilineTextAlignment(.center)
      .padding(24)
      .frame(maxWidth: .infinity)
      .background(style.surface, in: RoundedRectangle(cornerRadius: style.radius))
  }

  private func facts(_ item: ReviewQueueItem) -> some View {
    let rows: [(id: String, label: String, value: String?)] = [
      ("author", messages["author"], item.author),
      ("reason", messages["reason"], item.reason.map { messages[$0] }),
      ("report-note", messages["reportNote"], item.reportNote),
      ("categories", messages["categories"], item.categories.isEmpty ? nil : item.categories.joined(separator: ", ")),
      ("current", messages["current"], item.decision.map { messages[$0] }),
      ("queued", messages["queued"], item.queuedAt.map { $0.formatted(date: .abbreviated, time: .shortened) }),
    ]
    return VStack(alignment: .leading, spacing: 8) {
      ForEach(rows.filter { $0.value?.isEmpty == false }, id: \.id) { row in
        VStack(alignment: .leading, spacing: 2) {
          Text(row.label).font(.footnote).foregroundStyle(style.muted)
          Text(row.value ?? "").foregroundStyle(style.text).accessibilityIdentifier("queue.\(row.id)")
        }
      }
    }
  }

  private func noteField(_ item: ReviewQueueItem) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(messages["note"]).font(.subheadline).foregroundStyle(style.muted).accessibilityHidden(true)
      TextField(messages["note"], text: Binding(get: { model.note }, set: { model.write($0, configuration) }), prompt: Text(""), axis: .vertical)
        .lineLimit(2...6)
        .textFieldStyle(.plain)
        .foregroundStyle(style.text)
        .padding(10)
        .background(style.surface, in: RoundedRectangle(cornerRadius: style.radius))
        .overlay(RoundedRectangle(cornerRadius: style.radius).strokeBorder(style.border).allowsHitTesting(false))
        .accessibilityHint(item.decision == nil ? "" : messages["noteHint"])
        .accessibilityIdentifier("queue.note")
      if item.decision != nil { Text(messages["noteHint"]).font(.footnote).foregroundStyle(style.muted).accessibilityHidden(true) }
    }
  }
}

extension ReviewQueueItem {
  /// An item as JavaScript has it, with `queuedAt` in milliseconds since the epoch.
  init?(json: JSONValue) {
    guard let id = json["id"]?.string else { return nil }
    self.init(id: id, type: json["type"]?.string.flatMap(Kind.init(rawValue:)) ?? .file, text: json["text"]?.string, url: json["url"]?.string,
      name: json["name"]?.string, alt: json["alt"]?.string, author: json["author"]?.string,
      queuedAt: json["queuedAt"]?.double.map { Date(timeIntervalSince1970: $0 / 1000) }, reason: json["reason"]?.string,
      reportNote: json["reportNote"]?.string, categories: (json["categories"]?.array ?? []).compactMap(\.string), decision: json["decision"]?.string,
      context: (json["context"]?.array ?? []).compactMap { post in
        post["text"]?.string.map { Post(author: post["author"]?.string, text: $0) }
      })
  }
}

extension ReviewQueuePage {
  init(json: JSONValue) {
    self.init(items: (json["items"]?.array ?? []).compactMap(ReviewQueueItem.init(json:)), nextCursor: json["nextCursor"]?.string)
  }
}
#endif
