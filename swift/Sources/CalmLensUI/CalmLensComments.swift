#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI
#if canImport(UIKit)
  import UIKit
#endif
import UniformTypeIdentifiers

/// A comment thread for a project with native apps on: the thread's comments and replies, likes,
/// edits, reports, a composer for signed-in readers, and the project's human check when it asks for
/// one.
///
/// Readers sign in with a client token your server signs for its signed-in user
/// (`clientTokens.sign`); without one the thread is read-only. While it's shown, the view keeps a
/// live connection to the thread, as the comments widget does, so comments others post, edits,
/// removals, the count and the thread closing appear without reloading. Accessibility identifiers follow
/// the SDK's UI contract: `comments.composer`, `comments.post`, `comment.<id>.like` and so on.
public struct CalmLensComments: View {
  @StateObject private var model: CommentsModel
  @StateObject private var webCheck: WebViewHumanCheck
  private let projectId: String
  private let thread: String
  private let namespace: String?
  private let url: String?
  private let title: String?
  private let token: String?
  private let getToken: (@Sendable () async throws -> String?)?
  private let tokenURL: String?
  private let baseURL: String?
  private let cdnBaseURL: String?
  private let messages: CalmLensMessages
  private let humanCheck: (any HumanCheck)?
  private let transport: (any CalmLensTransport)?
  private let liveTransport: (any CalmLensLiveTransport)?
  private let usesWebCheck: Bool
  private let live: Bool
  private let imageLoader: (any CalmLensImageLoader)?
  private let onCommentPosted: (Comment) -> Void
  @Environment(\.calmLensImageLoader) private var envImageLoader
  @Environment(\.calmLensBaseURL) private var envBaseURL
  @Environment(\.calmLensCDNBaseURL) private var envCDNBaseURL
  @Environment(\.calmLensTransport) private var envTransport
  @Environment(\.calmLensLiveTransport) private var envLiveTransport

  /// - Parameters:
  ///   - projectId: the project
  ///   - thread: the thread's key, such as the article's ID
  ///   - namespace: optional discussion namespace
  ///   - url: optional page URL for creating/labeling the thread
  ///   - title: optional page title for creating/labeling the thread
  ///   - token: the reader's client token (`clct_…`) with `author` capability, or nil for a signed-out reader
  ///   - getToken: returns a client token for the signed-in reader, or nil when signed out
  ///   - tokenURL: an endpoint on your server that answers a `POST` of `{ projectId }` with `{ token }`
  ///   - baseURL: the API, `https://api.calmlens.com/v1` by default
  ///   - cdnBaseURL: the CDN, for the human check
  ///   - messages: the text, to translate or reword it
  ///   - humanCheck: runs the human check; a web view by default
  ///   - transport: sends the requests; `URLSession` by default
  ///   - live: whether to show others' comments, edits and removals as they happen
  ///   - liveTransport: opens the live connection; `URLSession` by default
  ///   - onCommentPosted: called with each comment the reader posts, with its `status`: `published`,
  ///     `limited`, `pending`, or `removed` when moderation refused it. A refused comment isn't
  ///     shown: its text stays in the comment box with a notice.
  public init(projectId: String, thread: String, namespace: String? = nil, url: String? = nil, title: String? = nil, token: String? = nil,
    getToken: (@Sendable () async throws -> String?)? = nil, tokenURL: String? = nil, baseURL: String? = nil,
    cdnBaseURL: String? = nil, messages: CalmLensMessages = .comments, humanCheck: (any HumanCheck)? = nil,
    transport: (any CalmLensTransport)? = nil, live: Bool = true, liveTransport: (any CalmLensLiveTransport)? = nil,
    imageLoader: (any CalmLensImageLoader)? = nil,
    onCommentPosted: @escaping (Comment) -> Void = { _ in })
  {
    let effectiveCDN = cdnBaseURL ?? WebViewHumanCheck.defaultCDNBaseURL
    let webCheck = WebViewHumanCheck(cdnBaseURL: effectiveCDN, projectId: projectId)
    _webCheck = StateObject(wrappedValue: webCheck)
    _model = StateObject(wrappedValue: CommentsModel(projectId: projectId, thread: thread, namespace: namespace, url: url, title: title, baseURL: baseURL,
      humanCheck: humanCheck ?? webCheck, transport: transport, liveTransport: liveTransport))
    self.projectId = projectId
    self.thread = thread
    self.namespace = namespace
    self.url = url
    self.title = title
    self.token = token
    self.getToken = getToken
    self.tokenURL = tokenURL
    self.baseURL = baseURL
    self.cdnBaseURL = cdnBaseURL
    self.messages = messages
    self.humanCheck = humanCheck
    self.transport = transport
    self.liveTransport = liveTransport
    usesWebCheck = humanCheck == nil
    self.live = live
    self.imageLoader = imageLoader
    self.onCommentPosted = onCommentPosted
  }

  public var body: some View {
    let resolvedBase = baseURL ?? envBaseURL
    let resolvedCDN = cdnBaseURL ?? envCDNBaseURL
    let resolvedTransport = transport ?? envTransport
    let resolvedLiveTransport = liveTransport ?? envLiveTransport
    VStack(alignment: .leading, spacing: 12) {
      if usesWebCheck { CalmLensHumanCheckHost(webCheck) }
      CommentsContent(model: model, messages: messages, imageLoader: imageLoader ?? envImageLoader, onCommentPosted: onCommentPosted)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .siteStyle(model.thread?.theme)
    .task(id: "\(projectId)|\(thread)|\(namespace ?? "")|\(url ?? "")|\(title ?? "")|\(getToken == nil ? (token ?? "") : "")|\(tokenURL ?? "")|\(resolvedBase ?? "")|\(resolvedCDN)|\(live)") {
      model.configure(projectId: projectId, thread: thread, namespace: namespace, url: url, title: title, baseURL: resolvedBase, humanCheck: humanCheck ?? webCheck,
        transport: resolvedTransport, liveTransport: resolvedLiveTransport)
      await model.run(token, getToken: getToken, tokenURL: tokenURL, transport: resolvedTransport, live: live)
    }
  }
}

struct CommentsContent: View {
  @ObservedObject var model: CommentsModel
  let messages: CalmLensMessages
  var imageLoader: any CalmLensImageLoader = URLSessionImageLoader()
  var onCommentPosted: (Comment) -> Void = { _ in }
  @Environment(\.calmLensStyle) private var style
  @FocusState private var composerFocused: Bool

  /// Where the "Comments by CalmLens" link goes.
  static let brandingURL = URL(string: "https://calmlens.com/comments?utm_source=comments-widget")!

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      if model.loadFailed {
        Text(messages["loadFailed"]).foregroundStyle(style.danger).accessibilityIdentifier("comments.load-failed")
        Button(messages["retry"]) { Task { await model.retry() } }.accessibilityIdentifier("comments.retry")
      } else if let thread = model.thread {
        loaded(thread)
      } else {
        Text(messages["loading"]).accessibilityIdentifier("comments.loading")
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(style.background)
  }

  @ViewBuilder private func loaded(_ thread: CommentThread) -> some View {
    Text(thread.postCount == 1 ? messages["commentCountOne"] : messages.format("commentCount", ["count": thread.postCount]))
      .font(.headline)
      .foregroundStyle(style.text)
      .accessibilityIdentifier("comments.count")
    Picker(messages["sort"], selection: Binding(get: { model.order ?? thread.sort }, set: { order in
      Task { await model.sort(by: order) }
    })) {
      Text(messages["sortNewest"]).tag("newest")
      Text(messages["sortOldest"]).tag("oldest")
      Text(messages["sortTop"]).tag("top")
    }.pickerStyle(.menu).tint(style.accent).disabled(model.busy).accessibilityIdentifier("comments.sort")
    if !thread.isOpen {
      Text(messages["closed"]).accessibilityIdentifier("comments.closed")
    } else if model.signedIn && model.restriction != nil {
      // A suspended or banned reader can't post or reply.
      Text(restrictionNotice).foregroundStyle(style.muted).accessibilityIdentifier("comments.restricted")
    } else if model.signedIn {
      composer
    } else {
      Text(messages["signInPrompt"]).accessibilityIdentifier("comments.sign-in-prompt")
    }
    if let error = model.error { Text(messages.error(error)).foregroundStyle(style.danger).accessibilityIdentifier("comments.error") }
    if model.comments.isEmpty { Text(messages["empty"]).accessibilityIdentifier("comments.empty") }
    ForEach(model.comments) { comment in
      CommentRow(comment: comment, model: model, thread: thread, messages: messages, imageLoader: imageLoader, onCommentPosted: onCommentPosted)
    }
    if model.nextCursor != nil {
      Button(messages["loadMore"]) { Task { await model.loadMore() } }.accessibilityIdentifier("comments.load-more")
    }
    if thread.branding {
      Link(messages["poweredBy"], destination: Self.brandingURL)
        .font(.caption)
        .foregroundStyle(style.muted)
        .frame(maxWidth: .infinity, alignment: .trailing)
        .accessibilityIdentifier("comments.powered-by")
    }
  }

  /// A suspension says when it ends; a ban doesn't end.
  private var restrictionNotice: String {
    guard let until = model.restriction?.until else { return messages["author/restricted"] }
    return messages.format("restrictedUntil", ["until": CommentRow.time(until)])
  }

  @ViewBuilder private var composer: some View {
    CommentBox(model: model, messages: messages, parent: nil) {
      TextField(messages["composerLabel"], text: $model.draft, prompt: Text(messages["composerPlaceholder"]), axis: .vertical)
        .lineLimit(2...)
        .textFieldStyle(.plain)
        .focused($composerFocused)
        .accessibilityIdentifier("comments.composer")
      HStack {
        Spacer()
        Button(model.busy ? messages["posting"] : messages["post"]) {
          composerFocused = false
          dismissCommentsKeyboard()
          Task {
            guard let posted = await model.post() else { return }
            composerFocused = false
            dismissCommentsKeyboard()
            onCommentPosted(posted)
          }
        }
        .buttonStyle(.borderedProminent)
        .tint(style.accent)
        .foregroundStyle(style.accentText)
        .disabled(model.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || model.busy)
        .accessibilityIdentifier("comments.post")
      }
    }
  }
}

struct CommentRow: View {
  let comment: Comment
  @ObservedObject var model: CommentsModel
  let thread: CommentThread
  let messages: CalmLensMessages
  var imageLoader: any CalmLensImageLoader = URLSessionImageLoader()
  var onCommentPosted: (Comment) -> Void = { _ in }
  @Environment(\.calmLensStyle) private var style
  @Environment(\.calmLensIcons) private var icons
  @Environment(\.openURL) private var openURL
  @FocusState private var replyFocused: Bool
  @FocusState private var editFocused: Bool

  private var id: String { comment.id }

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 8) {
        authorAvatar
        Text(comment.authorName).font(.subheadline.weight(.semibold)).foregroundStyle(style.text).accessibilityIdentifier("comment.\(id).author")
        if comment.body != nil {
          Text(Self.time(Date(timeIntervalSince1970: comment.createdAt / 1000))).font(.caption).foregroundStyle(style.muted)
            .accessibilityIdentifier("comment.\(id).time")
        }
        if comment.editedAt != nil { Text(messages["edited"]).font(.caption).foregroundStyle(style.muted) }
        if comment.featured { Text(messages["featured"]).font(.caption).foregroundStyle(style.accent) }
        if comment.own && comment.status == "limited" {
          Text(messages["limited"]).font(.caption).foregroundStyle(style.warning)
            .accessibilityIdentifier("comment.\(id).limited")
        }
      }
      if model.editing == id {
        TextField("", text: $model.editDraft, axis: .vertical)
          .textFieldStyle(.roundedBorder)
          .focused($editFocused)
          .accessibilityIdentifier("comment.\(id).edit-input")
        HStack {
          Button(messages["save"]) {
            editFocused = false
            dismissCommentsKeyboard()
            Task {
              await model.saveEdit(id)
              editFocused = false
              dismissCommentsKeyboard()
            }
          }
            .disabled(model.editDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            .accessibilityIdentifier("comment.\(id).save")
          Button(messages["cancel"]) { model.editing = nil }.accessibilityIdentifier("comment.\(id).cancel")
        }
      } else {
        Text(bodyText).foregroundStyle(comment.status == "removed" || comment.status == "deleted" ? style.muted : style.text)
          .accessibilityIdentifier("comment.\(id).body")
        if !comment.attachments.isEmpty && comment.status != "removed" && comment.status != "deleted" {
          attachments
        }
      }
      if comment.status == "pending" {
        Text(messages["pendingNote"]).font(.footnote).foregroundStyle(style.muted).accessibilityIdentifier("comment.\(id).note")
      }
      if comment.own && comment.masked && comment.status != "removed" && comment.status != "deleted" {
        Text(messages["maskedNote"]).font(.footnote).foregroundStyle(style.muted).accessibilityIdentifier("comment.\(id).note")
      }
      if comment.status != "removed" && comment.status != "deleted" { actions }
      if model.confirmingDelete == id {
        HStack {
          Text(messages["deleteConfirm"])
          Button(messages["delete"], role: .destructive) { Task { await model.delete(id) } }.accessibilityIdentifier("comment.\(id).confirm-delete")
          Button(messages["cancel"]) { model.confirmingDelete = nil }
        }
      }
      if model.reported.contains(id) { Text(messages["reported"]).accessibilityIdentifier("comment.\(id).reported") }
      if model.replyingTo == id { replyComposer }
      ForEach(comment.replies) { reply in
        CommentRow(comment: reply, model: model, thread: thread, messages: messages, imageLoader: imageLoader, onCommentPosted: onCommentPosted)
      }
      if comment.replies.count < comment.replyCount {
        let remaining = comment.replyCount - comment.replies.count
        Button(remaining == 1 ? messages["moreRepliesOne"] : messages.format("moreReplies", ["count": remaining])) {
          Task { await model.loadReplies(for: id) }
        }
        .font(.footnote)
        .buttonStyle(.borderless)
        .tint(style.accent)
        .disabled(model.busy)
        .accessibilityIdentifier("comment.\(id).more-replies")
      }
    }
    .padding(.leading, CGFloat(comment.depth * 16))
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("comment.\(id)")
  }

  @ViewBuilder private var authorAvatar: some View {
    let initial = String(comment.authorName.trimmingCharacters(in: .whitespacesAndNewlines).prefix(1)).uppercased()
    ZStack {
      Circle().fill(style.surface)
      Text(initial.isEmpty ? "?" : initial)
        .font(.caption.weight(.semibold))
        .foregroundStyle(style.muted)
      if let avatarURL = comment.authorAvatarURL {
        RemoteImage(url: avatarURL, loader: imageLoader, fills: true)
      }
    }
    .frame(width: 24, height: 24)
    .clipShape(Circle())
    .overlay(Circle().strokeBorder(style.border))
    .accessibilityHidden(true)
  }

  /// A comment's time, or a suspension's end, in the reader's language: as the comments widget
  /// shows it, a medium date and a short time.
  static func time(_ date: Date) -> String { date.formatted(date: .abbreviated, time: .shortened) }

  /// The Like button's text: "Like", with the count once someone likes it.
  private var likeText: String {
    comment.likes > 0 ? "\(messages["like"]) · \(messages.format("likes", ["count": comment.likes]))" : messages["like"]
  }

  private var bodyText: String {
    switch comment.status {
    case "removed": messages["removedPlaceholder"]
    case "deleted": messages["deletedPlaceholder"]
    default: comment.body ?? ""
    }
  }

  @ViewBuilder private var attachments: some View {
    LazyVGrid(columns: [GridItem(.adaptive(minimum: 96, maximum: 140), spacing: 8)], alignment: .leading, spacing: 8) {
      ForEach(comment.attachments) { attachment in
        Button {
          if let target = URL(string: attachment.url) { openURL(target) }
        } label: {
          ZStack {
            Rectangle().fill(style.surface)
              .overlay { RemoteImage(url: attachment.previewURL, loader: imageLoader, fills: true).allowsHitTesting(false) }
            if attachment.type == "video" {
              IconView(icons.play, size: 14)
                .foregroundStyle(.white)
                .padding(9)
                .background(Color.black.opacity(0.55), in: Circle())
            }
          }
          .frame(maxWidth: .infinity)
          .frame(height: 96)
          .clipShape(RoundedRectangle(cornerRadius: style.radius))
          .overlay(RoundedRectangle(cornerRadius: style.radius).strokeBorder(style.border))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(messages[attachment.type == "video" ? "attachmentVideo" : "attachmentImage"])
        .accessibilityIdentifier("comment.\(id).attachment.\(attachment.assetId)")
      }
    }
  }

  @ViewBuilder private var actions: some View {
    HStack(spacing: 12) {
      if thread.reactions {
        Button(likeText) { Task { await model.toggleLike(comment) } }
          .disabled(!model.signedIn || model.restriction != nil || comment.own)
          .padding(.vertical, 6)
          .contentShape(Rectangle())
          .accessibilityLabel(messages["like"])
          .accessibilityValue(messages.format("likes", ["count": comment.likes]))
          .accessibilityAddTraits(comment.liked ? .isSelected : [])
          .accessibilityIdentifier("comment.\(id).like")
      }
      if model.signedIn && model.restriction == nil && thread.isOpen && comment.depth == 0 {
        Button(messages["reply"]) { model.replyingTo = id }
          .padding(.vertical, 6)
          .contentShape(Rectangle())
          .accessibilityIdentifier("comment.\(id).reply")
      }
      if comment.own {
        if model.restriction == nil {
          Button(messages["edit"]) { model.startEdit(comment) }
            .padding(.vertical, 6)
            .contentShape(Rectangle())
            .accessibilityIdentifier("comment.\(id).edit")
        }
        Button(messages["delete"]) { model.confirmingDelete = id }
          .padding(.vertical, 6)
          .contentShape(Rectangle())
          .accessibilityIdentifier("comment.\(id).delete")
      } else if model.signedIn {
        Menu {
          Button(messages["report"], role: .destructive) { Task { await model.report(id) } }
            .accessibilityIdentifier("comment.\(id).report")
        } label: {
          IconView(icons.more)
            .padding(.vertical, 6)
            .padding(.horizontal, 4)
            .contentShape(Rectangle())
        }
        .accessibilityLabel(messages["moreActions"])
        .accessibilityIdentifier("comment.\(id).more")
      }
    }
    .buttonStyle(.borderless)
    .tint(style.accent)
  }

  @ViewBuilder private var replyComposer: some View {
    CommentBox(model: model, messages: messages, parent: id) {
      TextField("", text: $model.replyDraft, prompt: Text(messages["replyPlaceholder"]), axis: .vertical)
        .textFieldStyle(.plain)
        .focused($replyFocused)
        .accessibilityIdentifier("comment.\(id).reply-input")
      HStack {
        Spacer()
        Button(messages["cancel"]) { model.replyingTo = nil }
        Button(messages["post"]) {
          replyFocused = false
          dismissCommentsKeyboard()
          Task {
            if let posted = await model.postReply(id) {
              replyFocused = false
              dismissCommentsKeyboard()
              onCommentPosted(posted)
            }
          }
        }
          .disabled(model.replyDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || model.busy)
          .accessibilityIdentifier("comment.\(id).reply-post")
          .buttonStyle(.borderedProminent)
          .tint(style.accent)
      }
    }
  }
}

private struct CommentBox<Content: View>: View {
  @ObservedObject var model: CommentsModel
  let messages: CalmLensMessages
  let parent: String?
  @ViewBuilder let content: () -> Content
  @Environment(\.calmLensStyle) private var style
  @Environment(\.calmLensIcons) private var icons
  @State private var pickingSource: CalmLensFileSource?

  private var availableSources: [CalmLensFileSource] {
    AcceptedTypes("image/*,video/*").available(CalmLensFileSource.allCases)
  }

  var body: some View {
    let files = Binding(get: { model.files[parent, default: []] }, set: { model.files[parent] = $0 })
    VStack(alignment: .leading, spacing: 6) {
      if model.thread?.attachmentUploaderId != nil {
        ForEach(files.wrappedValue.indices, id: \.self) { index in
          let url = files.wrappedValue[index]
          let name = url.lastPathComponent
          Button {
            files.wrappedValue.remove(at: index)
            cleanupTemporaryUploadURL(url)
          } label: {
            Label { Text(name) } icon: { IconView(icons.remove, size: 12) }.lineLimit(1)
          }.accessibilityLabel(messages.format("attachmentRemove", ["name": name]))
        }
        Menu {
          ForEach(availableSources, id: \.self) { source in
            Button {
              pickingSource = source
            } label: {
              Label { Text(CalmLensMessages.uploader[PickerContent.label(source)]) } icon: { icons.source(source) }
            }
          }
        } label: {
          Label { Text(messages["attach"]) } icon: { IconView(icons.attach) }
        }
        .tint(style.accent)
        .disabled(files.wrappedValue.count >= 4)
        .accessibilityIdentifier("comments.attach")
      }
      content()
    }
    .fileSources(
      $pickingSource,
      multiple: true,
      maxCount: max(1, 4 - files.wrappedValue.count),
      types: AcceptedTypes("image/*,video/*")
    ) { picked in
      let urls = picked.compactMap { file -> URL? in
        if case .url(let url) = file.source { return url }
        return nil
      }
      guard urls.count + files.wrappedValue.count <= 4 else {
        urls.forEach(cleanupTemporaryUploadURL)
        model.error = "post-attachments/too-many"
        return
      }
      files.wrappedValue += urls
    }
    .disabled(model.busy)
    .padding(10)
    .background(style.surface, in: RoundedRectangle(cornerRadius: style.radius))
    .overlay(RoundedRectangle(cornerRadius: style.radius).strokeBorder(style.border).allowsHitTesting(false))
  }
}

private func dismissCommentsKeyboard() {
  #if canImport(UIKit)
    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
  #endif
}

/// The thread as the view shows it.
@MainActor
final class CommentsModel: ObservableObject {
  private(set) var client: CalmLensCommentsClient?
  private(set) var threadKey: String
  private var threadURL: String?
  private var threadTitle: String?
  private var configuredKey: String?
  @Published var thread: CommentThread?
  @Published var comments: [Comment] = []
  @Published var nextCursor: String?
  @Published var loadFailed = false
  @Published var signedIn = false
  @Published var files: [String?: [URL]] = [:]
  @Published var order: String?
  @Published var draft = ""
  @Published var replyDraft = ""
  @Published var editDraft = ""
  @Published var replyingTo: String?
  @Published var editing: String?
  @Published var confirmingDelete: String?
  @Published var reported: Set<String> = []
  @Published var busy = false
  @Published var error: String?
  /// The signed-in reader's suspension or ban: the composer gives way to a notice.
  @Published var restriction: AuthorRestriction?
  private(set) var authorToken: String?
  private var staticToken: String?
  private var getToken: (@Sendable () async throws -> String?)?
  private var tokenURL: String?
  private var tokenTransport: (any CalmLensTransport)?
  private var replyCursors: [String: String] = [:]
  private var loadGeneration: UInt64 = 0

  private static let sessionInvalidCodes: Set<String> = ["author/session-invalid", "author/session-required"]
  private static let tokenExpiredCodes: Set<String> = ["client-token/expired", "client-token/invalid"]

  private var hasDynamicTokenSource: Bool { getToken != nil || tokenURL != nil }

  init(projectId: String, thread: String, namespace: String? = nil, url: String? = nil, title: String? = nil, baseURL: String?, humanCheck: any HumanCheck,
    transport: (any CalmLensTransport)?, liveTransport: (any CalmLensLiveTransport)? = nil)
  {
    client = try? CalmLensCommentsClient(projectId: projectId, namespace: namespace, baseURL: baseURL, humanCheck: humanCheck, transport: transport,
      liveTransport: liveTransport)
    threadKey = thread
    threadURL = url
    threadTitle = title
  }

  func configure(projectId: String, thread: String, namespace: String?, url: String? = nil, title: String? = nil, baseURL: String?, humanCheck: any HumanCheck,
    transport: (any CalmLensTransport)?, liveTransport: (any CalmLensLiveTransport)?)
  {
    threadURL = url
    threadTitle = title
    let key = "\(projectId)|\(thread)|\(namespace ?? "")|\(baseURL ?? "")"
    if configuredKey == nil {
      configuredKey = key
      return
    }
    guard key != configuredKey else { return }
    configuredKey = key
    threadKey = thread
    if let rebuilt = try? CalmLensCommentsClient(projectId: projectId, namespace: namespace, baseURL: baseURL, humanCheck: humanCheck,
      transport: transport, liveTransport: liveTransport)
    {
      client = rebuilt
    }
    self.thread = nil
    comments = []
    nextCursor = nil
    replyCursors = [:]
  }

  func setTokenSource(_ token: String?, getToken: (@Sendable () async throws -> String?)? = nil, tokenURL: String? = nil,
    transport: (any CalmLensTransport)? = nil)
  {
    staticToken = token
    self.getToken = getToken
    self.tokenURL = tokenURL
    tokenTransport = transport
  }

  private func resolveDynamicToken() async -> String? {
    if let getToken {
      return try? await getToken()
    }
    if let tokenURL, let projectId = client?.projectId {
      return try? await ClientTokenCodec.fetchToken(from: tokenURL, body: ["projectId": .string(projectId)], transport: tokenTransport)
    }
    return nil
  }

  /// Loads the thread, then, with `live`, keeps its live connection until the task is cancelled.
  func run(_ token: String?, getToken: (@Sendable () async throws -> String?)? = nil, tokenURL: String? = nil,
    transport: (any CalmLensTransport)? = nil, live: Bool) async
  {
    setTokenSource(token, getToken: getToken, tokenURL: tokenURL, transport: transport)
    let resolved = if let token { token } else { await resolveDynamicToken() }
    await load(resolved)
    if live && !Task.isCancelled { await listen() }
  }

  /// Re-evaluates `getToken` or `tokenURL` (or reuses the static `token`) and reloads the thread.
  func retry() async {
    if hasDynamicTokenSource {
      await load(await resolveDynamicToken())
    } else {
      await load(staticToken ?? authorToken)
    }
  }

  /// Reconnecting waits this long at first, doubling to `liveMaxDelay`, as the widget does.
  static let liveFirstDelay: Duration = .seconds(1)
  static let liveMaxDelay: Duration = .seconds(30)

  /// Keeps the thread's live connection open once it has loaded, reconnecting when it closes,
  /// until the task is cancelled.
  func listen() async {
    guard let client else { return }
    var delay = Self.liveFirstDelay
    while !Task.isCancelled {
      if thread != nil, let messages = try? client.live(thread: threadKey) {
        let opened = ContinuousClock.now
        var received = false
        do {
          for try await message in messages {
            received = true
            receive(message)
          }
        } catch {}
        // A connection that worked for a while starts the back-off over.
        if received || ContinuousClock.now - opened >= Self.liveMaxDelay { delay = Self.liveFirstDelay }
      }
      if Task.isCancelled { return }
      try? await Task.sleep(for: delay)
      delay = min(delay * 2, Self.liveMaxDelay)
    }
  }

  /// Shows what the live connection sent, as the comments widget does.
  func receive(_ message: CommentLiveMessage) {
    switch message {
    case .count(let count): thread?.postCount = count
    case .rating(let summary): thread?.ratingSummary = summary
    case .thread(let status): thread?.status = status
    case .removed(let id): remove(id, status: "removed")
    case .post(let arrived):
      if find(arrived.id) != nil {
        // Keep what this reader knows: their own like and words, whether it's theirs, and the replies
        // loaded.
        replace(arrived.id) { $0 = $0.updated(live: arrived) }
      } else if Self.isVisible(arrived) {
        insert(arrived)
      }
    }
  }

  /// Whether everyone sees a comment: published, or shown lower down.
  static func isVisible(_ comment: Comment) -> Bool { comment.status == "published" || comment.status == "limited" }

  private func find(_ id: String) -> Comment? {
    func walk(_ list: [Comment]) -> Comment? {
      for item in list {
        if item.id == id { return item }
        if let found = walk(item.replies) { return found }
      }
      return nil
    }
    return walk(comments)
  }

  /// Adds a comment where it belongs: under its parent when that's shown, else at the top, or at
  /// the end of an oldest-first thread once every page has loaded.
  private func insert(_ comment: Comment) {
    if let parentId = comment.parentId {
      replace(parentId) {
        $0.replies.append(comment)
        if Self.isVisible(comment) { $0.replyCount += 1 }
      }
    } else if (order ?? thread?.sort) == "oldest" {
      if nextCursor == nil { comments.append(comment) }
    } else {
      comments.insert(comment, at: 0)
    }
  }

  /// Takes a comment out, or leaves a placeholder when it has replies.
  private func remove(_ id: String, status: String) {
    guard let shown = find(id) else { return }
    if !shown.replies.isEmpty || shown.replyCount > 0 {
      replace(id) {
        $0.status = status
        $0.body = nil
        $0.attachments = []
      }
      return
    }
    func walk(_ list: inout [Comment]) {
      list.removeAll { $0.id == id }
      for index in list.indices { walk(&list[index].replies) }
    }
    walk(&comments)
    if let parentId = shown.parentId, Self.isVisible(shown) { replace(parentId) { $0.replyCount = max(0, $0.replyCount - 1) } }
  }

  /// Runs `body`, showing its failure's message; nil when it failed.
  private func attempt<T: Sendable>(_ body: (CalmLensCommentsClient) async throws -> T) async -> T? {
    error = nil
    guard let client else {
      error = CalmLensError.invalidConfig
      return nil
    }
    do {
      return try await body(client)
    } catch let failure as CalmLensError where failure.code == CalmLensError.authorRestricted {
      // Suspended or banned since the thread loaded.
      restriction = AuthorRestriction(failure.details) ?? AuthorRestriction(["status": .string("suspended")])
    } catch let failure as CalmLensError where Self.sessionInvalidCodes.contains(failure.code) {
      await client.setSession(nil)
      if hasDynamicTokenSource, let fresh = await resolveDynamicToken() {
        authorToken = fresh
        do {
          try await client.signIn(token: fresh)
          signedIn = await client.isSignedIn
          return try await body(client)
        } catch let retryFailure as CalmLensError where retryFailure.code == CalmLensError.authorRestricted {
          restriction = AuthorRestriction(retryFailure.details) ?? AuthorRestriction(["status": .string("suspended")])
        } catch let retryFailure as CalmLensError {
          if Self.sessionInvalidCodes.contains(retryFailure.code) || Self.tokenExpiredCodes.contains(retryFailure.code) {
            await client.setSession(nil)
            signedIn = false
          }
          error = retryFailure.code
        } catch {
          self.error = CalmLensError.transportError
        }
      } else {
        if hasDynamicTokenSource { authorToken = nil }
        signedIn = false
        error = failure.code
      }
    } catch let failure as CalmLensError {
      error = failure.code
    } catch {
      self.error = CalmLensError.transportError
    }
    return nil
  }

  func load(_ authorToken: String?) async {
    loadGeneration &+= 1
    let generation = loadGeneration
    if self.authorToken != authorToken {
      signedIn = false
      draft = ""
      replyDraft = ""
      files.removeAll()
      replyingTo = nil
      comments.removeAll()
      thread = nil
      self.authorToken = authorToken
      loadFailed = false
      await client?.setSession(nil)
      guard generation == loadGeneration else { return }
    } else {
      self.authorToken = authorToken
      loadFailed = false
    }
    guard let client else {
      loadFailed = true
      return
    }
    do {
      if let authorToken, await !client.isSignedIn {
        try await client.signIn(token: authorToken)
        guard generation == loadGeneration else { return }
      }
      let isSignedIn = await client.isSignedIn
      guard generation == loadGeneration else { return }
      let page: CommentPage
      do {
        page = try await client.list(thread: threadKey, sort: order)
      } catch let failure as CalmLensError where Self.sessionInvalidCodes.contains(failure.code) {
        await client.setSession(nil)
        guard generation == loadGeneration else { return }
        if hasDynamicTokenSource {
          let fresh = await resolveDynamicToken()
          guard generation == loadGeneration else { return }
          self.authorToken = fresh
          if let fresh {
            try await client.signIn(token: fresh)
            guard generation == loadGeneration else { return }
          }
          signedIn = await client.isSignedIn
          guard generation == loadGeneration else { return }
          let retried = try await client.list(thread: threadKey, sort: order)
          guard generation == loadGeneration, !Task.isCancelled else { return }
          thread = retried.thread
          comments = retried.posts
          nextCursor = retried.nextCursor
          restriction = retried.restriction
          return
        }
        self.authorToken = nil
        signedIn = false
        let anonymous = try await client.list(thread: threadKey, sort: order)
        guard generation == loadGeneration, !Task.isCancelled else { return }
        thread = anonymous.thread
        comments = anonymous.posts
        nextCursor = anonymous.nextCursor
        restriction = anonymous.restriction
        return
      }
      guard generation == loadGeneration, !Task.isCancelled else { return }
      signedIn = isSignedIn
      thread = page.thread
      comments = page.posts
      nextCursor = page.nextCursor
      restriction = page.restriction
    } catch is CancellationError {
      return
    } catch let failure as CalmLensError where failure.code == CalmLensError.cancelled {
      return
    } catch let failure as URLError where failure.code == .cancelled {
      return
    } catch {
      guard generation == loadGeneration, !Task.isCancelled else { return }
      loadFailed = true
    }
  }

  func sort(by value: String) async {
    guard !busy else { return }
    busy = true
    defer { busy = false }
    guard let page = await attempt({ try await $0.list(thread: threadKey, sort: value) }) else { return }
    order = value
    thread = page.thread
    comments = page.posts
    nextCursor = page.nextCursor
    restriction = page.restriction
  }

  func loadMore() async {
    guard !busy else { return }
    busy = true
    defer { busy = false }
    guard let cursor = nextCursor, let page = await attempt({ try await $0.list(thread: threadKey, sort: order, cursor: cursor) }) else { return }
    thread = page.thread
    comments += page.posts.filter { added in !comments.contains { $0.id == added.id } }
    nextCursor = page.nextCursor
  }

  func loadReplies(for parentId: String) async {
    guard !busy else { return }
    busy = true
    defer { busy = false }
    let cursor = replyCursors[parentId]
    guard let page = await attempt({ try await $0.list(thread: threadKey, sort: order, cursor: cursor, parentId: parentId) }) else { return }
    if let next = page.nextCursor { replyCursors[parentId] = next }
    else { replyCursors.removeValue(forKey: parentId) }
    replace(parentId) { parent in
      let known = Set(parent.replies.map(\.id))
      parent.replies += page.posts.filter { !known.contains($0.id) }
    }
  }

  private func submit(_ body: String, parent: String?) async -> Comment? {
    guard !busy else { return nil }
    busy = true
    defer { busy = false }
    let urls = files[parent, default: []]
    let scoped = urls.filter { $0.startAccessingSecurityScopedResource() }
    defer { scoped.forEach { $0.stopAccessingSecurityScopedResource() } }
    let startingGeneration = loadGeneration
    let posted = await attempt { client in
      let uploads = try urls.map { url in
        let type = try url.resourceValues(forKeys: [.contentTypeKey]).contentType
        return try AppUpload.file(url, contentType: type?.preferredMIMEType ?? "application/octet-stream")
      }
      return try await client.post(thread: threadKey, parentId: parent, body: body, attachments: uploads, url: threadURL, title: threadTitle)
    }
    guard startingGeneration == loadGeneration else { return nil }
    if let posted, posted.status != "removed" {
      urls.forEach(cleanupTemporaryUploadURL)
      files[parent] = nil
    }
    return posted
  }

  func post() async -> Comment? {
    let body = draft.trimmingCharacters(in: .whitespacesAndNewlines)
    let posted = await submit(body, parent: nil)
    guard let posted else { return nil }
    if posted.status == "removed" {
      // Refused: the text stays in the box so the reader can change it, and nobody sees it.
      error = "refused"
      return posted
    }
    draft = ""
    show(posted)
    return posted
  }

  /// Shows the reader's new comment or reply. The live connection may have shown it already, not
  /// knowing it's theirs; a pending comment shows only to them, so it doesn't count.
  private func show(_ posted: Comment) {
    if find(posted.id) != nil {
      replace(posted.id) { shown in
        var updated = posted
        updated.replies = shown.replies
        shown = updated
      }
      return
    }
    insert(posted)
    if Self.isVisible(posted) { thread?.postCount += 1 }
  }

  func postReply(_ parentId: String) async -> Comment? {
    let body = replyDraft.trimmingCharacters(in: .whitespacesAndNewlines)
    let posted = await submit(body, parent: parentId)
    guard let posted else { return nil }
    if posted.status == "removed" {
      error = "refused"
      return posted
    }
    show(posted)
    replyDraft = ""
    replyingTo = nil
    return posted
  }

  func toggleLike(_ comment: Comment) async {
    let liked = !comment.liked
    guard let likes = await attempt({ try await $0.setLiked(postId: comment.id, liked) }) else { return }
    replace(comment.id) {
      $0.likes = likes
      $0.liked = liked
    }
  }

  func startEdit(_ comment: Comment) {
    editDraft = comment.body ?? ""
    editing = comment.id
  }

  func saveEdit(_ id: String) async {
    let body = editDraft.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let edited = await attempt({ try await $0.edit(postId: id, body: body) }) else { return }
    replace(id) {
      $0.body = edited.body
      $0.masked = edited.masked
      $0.status = edited.status
      $0.editedAt = edited.editedAt
    }
    editing = nil
  }

  func delete(_ id: String) async {
    guard await attempt({ try await $0.delete(postId: id) }) != nil else { return }
    confirmingDelete = nil
    replace(id) {
      $0.body = nil
      $0.attachments = []
      $0.status = "deleted"
      $0.likes = 0
      $0.liked = false
    }
  }

  func report(_ id: String) async {
    guard await attempt({ try await $0.report(postId: id) }) != nil else { return }
    reported.insert(id)
  }

  /// Changes the comment or reply with `id`.
  private func replace(_ id: String, _ change: (inout Comment) -> Void) {
    func walk(_ list: inout [Comment]) {
      for index in list.indices {
        if list[index].id == id { change(&list[index]) } else { walk(&list[index].replies) }
      }
    }
    walk(&comments)
  }
}
#endif
