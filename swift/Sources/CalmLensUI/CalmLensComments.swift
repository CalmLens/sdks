#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI

/// A comment thread for a site with native apps on: the thread's comments and replies, likes,
/// edits, reports, a composer for signed-in readers, and the site's human check when it asks for
/// one.
///
/// Readers sign in with a commenter token your server signs for its signed-in user
/// (`commenterTokens.sign`); without one the thread is read-only. Accessibility identifiers follow
/// the SDK's UI contract: `comments.composer`, `comments.post`, `comment.<id>.like` and so on.
public struct CalmLensComments: View {
  @StateObject private var model: CommentsModel
  @StateObject private var webCheck: WebViewHumanCheck
  private let commenterToken: String?
  private let messages: CalmLensMessages
  private let usesWebCheck: Bool
  private let onCommentPosted: (Comment) -> Void

  /// - Parameters:
  ///   - siteId: the comment site
  ///   - thread: the thread's key, such as the article's ID
  ///   - commenterToken: the reader's commenter token (`clct_…`), or nil for a signed-out reader
  ///   - baseURL: the API, `https://api.calmlens.com/v1` by default
  ///   - cdnBaseURL: the CDN, for the human check
  ///   - messages: the text, to translate or reword it
  ///   - humanCheck: runs the human check; a web view by default
  ///   - transport: sends the requests; `URLSession` by default
  ///   - onCommentPosted: called with each comment the reader posts
  public init(siteId: String, thread: String, commenterToken: String? = nil, baseURL: String? = nil,
    cdnBaseURL: String = WebViewHumanCheck.defaultCDNBaseURL, messages: CalmLensMessages = .comments, humanCheck: (any HumanCheck)? = nil,
    transport: (any CalmLensTransport)? = nil, onCommentPosted: @escaping (Comment) -> Void = { _ in })
  {
    let webCheck = WebViewHumanCheck(cdnBaseURL: cdnBaseURL, siteId: siteId)
    _webCheck = StateObject(wrappedValue: webCheck)
    _model = StateObject(wrappedValue: CommentsModel(siteId: siteId, thread: thread, baseURL: baseURL, humanCheck: humanCheck ?? webCheck,
      transport: transport))
    self.commenterToken = commenterToken
    self.messages = messages
    usesWebCheck = humanCheck == nil
    self.onCommentPosted = onCommentPosted
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      if usesWebCheck { CalmLensHumanCheckHost(webCheck) }
      CommentsContent(model: model, messages: messages, onCommentPosted: onCommentPosted)
    }
    .task(id: commenterToken) { await model.load(commenterToken) }
  }
}

struct CommentsContent: View {
  @ObservedObject var model: CommentsModel
  let messages: CalmLensMessages
  var onCommentPosted: (Comment) -> Void = { _ in }
  @Environment(\.calmLensStyle) private var style

  /// Where the "Comments by CalmLens" link goes.
  static let brandingURL = URL(string: "https://calmlens.com/comments")!

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      if model.loadFailed {
        Text(messages["loadFailed"]).accessibilityIdentifier("comments.load-failed")
        Button(messages["retry"]) { Task { await model.load(model.commenterToken) } }.accessibilityIdentifier("comments.retry")
      } else if let thread = model.thread {
        loaded(thread)
      } else {
        Text(messages["loading"]).accessibilityIdentifier("comments.loading")
      }
    }
    .padding()
    .background(style.background)
  }

  @ViewBuilder private func loaded(_ thread: CommentThread) -> some View {
    Text(thread.commentCount == 1 ? messages["commentCountOne"] : messages.format("commentCount", ["count": thread.commentCount]))
      .font(.headline)
      .foregroundStyle(style.text)
      .accessibilityIdentifier("comments.count")
    if !thread.isOpen {
      Text(messages["closed"]).accessibilityIdentifier("comments.closed")
    } else if model.signedIn && model.restriction != nil {
      // A suspended or banned reader can't post or reply.
      Text(messages["commenter/restricted"]).foregroundStyle(style.muted).accessibilityIdentifier("comments.restricted")
    } else if model.signedIn {
      composer
    } else {
      Text(messages["signInPrompt"]).accessibilityIdentifier("comments.sign-in-prompt")
    }
    if let error = model.error { Text(messages.error(error)).foregroundStyle(style.danger).accessibilityIdentifier("comments.error") }
    if model.comments.isEmpty { Text(messages["empty"]).accessibilityIdentifier("comments.empty") }
    ForEach(model.comments) { comment in CommentRow(comment: comment, model: model, thread: thread, messages: messages) }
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

  @ViewBuilder private var composer: some View {
    TextField(messages["composerLabel"], text: $model.draft, prompt: Text(messages["composerPlaceholder"]), axis: .vertical)
      .lineLimit(2...)
      .textFieldStyle(.roundedBorder)
      .accessibilityIdentifier("comments.composer")
    Button(model.busy ? messages["posting"] : messages["post"]) {
      Task { if let posted = await model.post() { onCommentPosted(posted) } }
    }
    .buttonStyle(.borderedProminent)
    .tint(style.accent)
    .foregroundStyle(style.accentText)
    .disabled(model.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || model.busy)
    .accessibilityIdentifier("comments.post")
  }
}

struct CommentRow: View {
  let comment: Comment
  @ObservedObject var model: CommentsModel
  let thread: CommentThread
  let messages: CalmLensMessages
  @Environment(\.calmLensStyle) private var style

  private var id: String { comment.id }

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 8) {
        Text(comment.authorName).font(.subheadline.weight(.semibold)).foregroundStyle(style.text).accessibilityIdentifier("comment.\(id).author")
        if comment.editedAt != nil { Text(messages["edited"]).font(.caption).foregroundStyle(style.muted) }
        if comment.featured { Text(messages["featured"]).font(.caption).foregroundStyle(style.accent) }
      }
      if model.editing == id {
        TextField("", text: $model.editDraft, axis: .vertical).textFieldStyle(.roundedBorder).accessibilityIdentifier("comment.\(id).edit-input")
        HStack {
          Button(messages["save"]) { Task { await model.saveEdit(id) } }
            .disabled(model.editDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            .accessibilityIdentifier("comment.\(id).save")
          Button(messages["cancel"]) { model.editing = nil }.accessibilityIdentifier("comment.\(id).cancel")
        }
      } else {
        Text(bodyText).foregroundStyle(comment.status == "removed" || comment.status == "deleted" ? style.muted : style.text)
          .accessibilityIdentifier("comment.\(id).body")
      }
      if comment.status == "pending" || (comment.status == "limited" && comment.own) {
        Text(messages[comment.status == "pending" ? "pendingNote" : "limitedNote"]).font(.footnote).foregroundStyle(style.muted).accessibilityIdentifier("comment.\(id).note")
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
      ForEach(comment.replies) { reply in CommentRow(comment: reply, model: model, thread: thread, messages: messages) }
    }
    .padding(.leading, CGFloat(comment.depth * 16))
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("comment.\(id)")
  }

  private var bodyText: String {
    switch comment.status {
    case "removed": messages["removedPlaceholder"]
    case "deleted": messages["deletedPlaceholder"]
    default: comment.body ?? ""
    }
  }

  @ViewBuilder private var actions: some View {
    HStack(spacing: 4) {
      if thread.reactions {
        Button(messages.format("likes", ["count": comment.likes])) { Task { await model.toggleLike(comment) } }
          .disabled(!model.signedIn)
          .accessibilityLabel(messages["like"])
          .accessibilityValue(messages.format("likes", ["count": comment.likes]))
          .accessibilityAddTraits(comment.liked ? .isSelected : [])
          .accessibilityIdentifier("comment.\(id).like")
      }
      if model.signedIn && model.restriction == nil && thread.isOpen && comment.depth == 0 {
        Button(messages["reply"]) { model.replyingTo = id }.accessibilityIdentifier("comment.\(id).reply")
      }
      if comment.own {
        Button(messages["edit"]) { model.startEdit(comment) }.accessibilityIdentifier("comment.\(id).edit")
        Button(messages["delete"]) { model.confirmingDelete = id }.accessibilityIdentifier("comment.\(id).delete")
      } else if model.signedIn {
        Button(messages["report"]) { Task { await model.report(id) } }.accessibilityIdentifier("comment.\(id).report")
      }
    }
    .buttonStyle(.borderless)
    .tint(style.accent)
  }

  @ViewBuilder private var replyComposer: some View {
    TextField("", text: $model.replyDraft, prompt: Text(messages["replyPlaceholder"]), axis: .vertical)
      .textFieldStyle(.roundedBorder)
      .accessibilityIdentifier("comment.\(id).reply-input")
    HStack {
      Button(messages["post"]) { Task { await model.postReply(id) } }
        .disabled(model.replyDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || model.busy)
        .accessibilityIdentifier("comment.\(id).reply-post")
      Button(messages["cancel"]) { model.replyingTo = nil }
    }
  }
}

/// The thread as the view shows it.
@MainActor
final class CommentsModel: ObservableObject {
  let client: CalmLensCommentsClient?
  let threadKey: String
  @Published var thread: CommentThread?
  @Published var comments: [Comment] = []
  @Published var nextCursor: String?
  @Published var loadFailed = false
  @Published var signedIn = false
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
  @Published var restriction: CommenterRestriction?
  private(set) var commenterToken: String?

  init(siteId: String, thread: String, baseURL: String?, humanCheck: any HumanCheck, transport: (any CalmLensTransport)?) {
    client = try? CalmLensCommentsClient(siteId: siteId, baseURL: baseURL, humanCheck: humanCheck, transport: transport)
    threadKey = thread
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
    } catch let failure as CalmLensError where failure.code == CalmLensError.commenterRestricted {
      // Suspended or banned since the thread loaded.
      restriction = CommenterRestriction(failure.details) ?? CommenterRestriction(["status": .string("suspended")])
    } catch let failure as CalmLensError {
      error = failure.code
    } catch {
      self.error = CalmLensError.transportError
    }
    return nil
  }

  func load(_ commenterToken: String?) async {
    self.commenterToken = commenterToken
    loadFailed = false
    guard let client else {
      loadFailed = true
      return
    }
    do {
      if let commenterToken, await !client.isSignedIn { try await client.signIn(commenterToken: commenterToken) }
      signedIn = await client.isSignedIn
      let page = try await client.list(thread: threadKey)
      thread = page.thread
      comments = page.comments
      nextCursor = page.nextCursor
      restriction = page.restriction
    } catch {
      loadFailed = true
    }
  }

  func loadMore() async {
    guard let cursor = nextCursor, let page = await attempt({ try await $0.list(thread: threadKey, cursor: cursor) }) else { return }
    thread = page.thread
    comments += page.comments.filter { added in !comments.contains { $0.id == added.id } }
    nextCursor = page.nextCursor
  }

  func post() async -> Comment? {
    let body = draft.trimmingCharacters(in: .whitespacesAndNewlines)
    busy = true
    let posted = await attempt { try await $0.post(thread: threadKey, body: body) }
    busy = false
    if let posted {
      comments.insert(posted, at: 0)
      draft = ""
      thread?.commentCount += 1
    }
    return posted
  }

  func postReply(_ parentId: String) async {
    let body = replyDraft.trimmingCharacters(in: .whitespacesAndNewlines)
    busy = true
    let posted = await attempt { try await $0.post(thread: threadKey, parentId: parentId, body: body) }
    busy = false
    guard let posted else { return }
    replace(parentId) {
      $0.replies.append(posted)
      $0.replyCount += 1
    }
    replyDraft = ""
    replyingTo = nil
  }

  func toggleLike(_ comment: Comment) async {
    let liked = !comment.liked
    guard let likes = await attempt({ try await $0.setLiked(commentId: comment.id, liked) }) else { return }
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
    guard let edited = await attempt({ try await $0.edit(commentId: id, body: body) }) else { return }
    replace(id) {
      $0.body = edited.body
      $0.status = edited.status
      $0.editedAt = edited.editedAt
    }
    editing = nil
  }

  func delete(_ id: String) async {
    guard await attempt({ try await $0.delete(commentId: id) }) != nil else { return }
    confirmingDelete = nil
    replace(id) {
      $0.body = nil
      $0.status = "deleted"
      $0.likes = 0
      $0.liked = false
    }
  }

  func report(_ id: String) async {
    guard await attempt({ try await $0.report(commentId: id) }) != nil else { return }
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
