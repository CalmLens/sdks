#if canImport(SwiftUI)
// SwiftUI reviews view, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI
#if canImport(UIKit)
  import UIKit
#endif

/// A reviews section for a project with native apps on: aggregated star ratings, a 5→1 breakdown
/// histogram that filters reviews, photo and verified filters, sorting, an accessible 1–5 star
/// picker with optional headline and body, verified purchase badges, helpful votes, optional replies,
/// editing/deleting the viewer's own review, reports, live updates, and the project's human check.
///
/// Readers sign in with a client token your server signs (`clientTokens.sign`, optionally with
/// `author.verified`); without one the reviews are read-only. Accessibility identifiers follow the
/// SDK's UI contract: `reviews.summary`, `reviews.composer`, `reviews.post`, `review.<id>.helpful`
/// and so on.
public struct CalmLensReviews: View {
  @StateObject private var model: ReviewsModel
  @StateObject private var webCheck: WebViewHumanCheck
  private let projectId: String
  private let thread: String
  private let namespace: String
  private let url: String?
  private let title: String?
  private let token: String?
  private let getToken: (@Sendable () async throws -> String?)?
  private let tokenURL: String?
  private let sort: String?
  private let showTitle: Bool
  private let allowReplies: Bool
  private let baseURL: String?
  private let cdnBaseURL: String?
  private let messages: CalmLensMessages
  private let humanCheck: (any HumanCheck)?
  private let transport: (any CalmLensTransport)?
  private let liveTransport: (any CalmLensLiveTransport)?
  private let usesWebCheck: Bool
  private let live: Bool
  private let imageLoader: (any CalmLensImageLoader)?
  private let onReviewPosted: (Comment) -> Void
  @Environment(\.calmLensImageLoader) private var envImageLoader
  @Environment(\.calmLensBaseURL) private var envBaseURL
  @Environment(\.calmLensCDNBaseURL) private var envCDNBaseURL
  @Environment(\.calmLensTransport) private var envTransport
  @Environment(\.calmLensLiveTransport) private var envLiveTransport

  public init(projectId: String, thread: String, namespace: String = "reviews", url: String? = nil, title: String? = nil,
    token: String? = nil, getToken: (@Sendable () async throws -> String?)? = nil, tokenURL: String? = nil,
    sort: String? = nil, showTitle: Bool = true, allowReplies: Bool = true, baseURL: String? = nil,
    cdnBaseURL: String? = nil, messages: CalmLensMessages = .reviews, humanCheck: (any HumanCheck)? = nil,
    transport: (any CalmLensTransport)? = nil, live: Bool = true, liveTransport: (any CalmLensLiveTransport)? = nil,
    imageLoader: (any CalmLensImageLoader)? = nil,
    onReviewPosted: @escaping (Comment) -> Void = { _ in })
  {
    let effectiveCDN = cdnBaseURL ?? WebViewHumanCheck.defaultCDNBaseURL
    let webCheck = WebViewHumanCheck(cdnBaseURL: effectiveCDN, projectId: projectId)
    _webCheck = StateObject(wrappedValue: webCheck)
    _model = StateObject(wrappedValue: ReviewsModel(projectId: projectId, thread: thread, namespace: namespace, url: url, title: title,
      sort: sort, baseURL: baseURL, humanCheck: humanCheck ?? webCheck, transport: transport, liveTransport: liveTransport))
    self.projectId = projectId
    self.thread = thread
    self.namespace = namespace
    self.url = url
    self.title = title
    self.token = token
    self.getToken = getToken
    self.tokenURL = tokenURL
    self.sort = sort
    self.showTitle = showTitle
    self.allowReplies = allowReplies
    self.baseURL = baseURL
    self.cdnBaseURL = cdnBaseURL
    self.messages = messages
    self.humanCheck = humanCheck
    self.transport = transport
    self.liveTransport = liveTransport
    usesWebCheck = humanCheck == nil
    self.live = live
    self.imageLoader = imageLoader
    self.onReviewPosted = onReviewPosted
  }

  public var body: some View {
    let resolvedBase = baseURL ?? envBaseURL
    let resolvedCDN = cdnBaseURL ?? envCDNBaseURL
    let resolvedTransport = transport ?? envTransport
    let resolvedLiveTransport = liveTransport ?? envLiveTransport
    VStack(alignment: .leading, spacing: 12) {
      if usesWebCheck { CalmLensHumanCheckHost(webCheck) }
      ReviewsContent(model: model, messages: messages, showTitle: showTitle, allowReplies: allowReplies,
        imageLoader: imageLoader ?? envImageLoader, onReviewPosted: onReviewPosted)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .siteStyle(model.thread?.theme)
    .task(id: "\(projectId)|\(thread)|\(namespace)|\(url ?? "")|\(title ?? "")|\(sort ?? "")|\(getToken == nil ? (token ?? "") : "")|\(tokenURL ?? "")|\(resolvedBase ?? "")|\(resolvedCDN)|\(live)") {
      model.configure(projectId: projectId, thread: thread, namespace: namespace, url: url, title: title, sort: sort,
        baseURL: resolvedBase, humanCheck: humanCheck ?? webCheck, transport: resolvedTransport, liveTransport: resolvedLiveTransport)
      await model.run(token, getToken: getToken, tokenURL: tokenURL, transport: resolvedTransport, live: live)
    }
  }
}

struct ReviewsContent: View {
  @ObservedObject var model: ReviewsModel
  let messages: CalmLensMessages
  let showTitle: Bool
  let allowReplies: Bool
  var imageLoader: any CalmLensImageLoader = URLSessionImageLoader()
  var onReviewPosted: (Comment) -> Void = { _ in }
  @Environment(\.calmLensStyle) private var style

  static let brandingURL = URL(string: "https://calmlens.com/reviews?utm_source=reviews-widget")!

  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      if model.loadFailed {
        Text(messages["loadError"]).foregroundStyle(style.danger).accessibilityIdentifier("reviews.load-failed")
        Button(messages["retry"]) { Task { await model.retry() } }.accessibilityIdentifier("reviews.retry")
      } else if let thread = model.thread {
        loaded(thread)
      } else {
        Text(messages["loading"]).foregroundStyle(style.muted).accessibilityIdentifier("reviews.loading")
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(style.background)
  }

  @ViewBuilder private func loaded(_ thread: CommentThread) -> some View {
    header(thread.ratingSummary)
    toolbar(thread)
    composerArea(thread)
    if let statusMessage = model.statusMessage {
      Text(statusMessage).font(.footnote).foregroundStyle(style.muted).accessibilityIdentifier("reviews.status")
    }
    if let error = model.error {
      Text(messages.error(error)).font(.footnote).foregroundStyle(style.danger).accessibilityIdentifier("reviews.error")
    }
    if model.reviews.isEmpty {
      Text(model.hasFilters ? messages["noMatches"] : messages["empty"])
        .foregroundStyle(style.muted)
        .accessibilityIdentifier("reviews.empty")
    } else {
      ForEach(model.reviews) { review in
        ReviewRow(review: review, model: model, thread: thread, messages: messages,
          showTitle: showTitle, allowReplies: allowReplies, imageLoader: imageLoader, onReviewPosted: onReviewPosted)
      }
      if model.nextCursor != nil {
        Button(messages["loadMore"]) { Task { await model.loadMore() } }
          .disabled(model.busy)
          .accessibilityIdentifier("reviews.load-more")
      }
    }
    if thread.branding {
      Link(messages["branding"], destination: Self.brandingURL)
        .font(.footnote)
        .foregroundStyle(style.muted)
        .accessibilityIdentifier("reviews.branding")
    }
  }

  @ViewBuilder private func header(_ summary: RatingSummary) -> some View {
    VStack(alignment: .leading, spacing: 10) {
      Text(messages["title"]).font(.headline).foregroundStyle(style.text).accessibilityIdentifier("reviews.title")
      HStack(alignment: .center, spacing: 10) {
        Text(Self.formatAverage(summary.average))
          .font(.largeTitle.weight(.bold))
          .foregroundStyle(style.text)
          .accessibilityIdentifier("reviews.average")
        VStack(alignment: .leading, spacing: 2) {
          StarRow(rating: summary.average, label: summary.count > 0
            ? messages.format("ratingValueLabel", ["rating": Self.formatAverage(summary.average)])
            : messages["noRatings"], color: style.accent)
          Text(summary.count == 1 ? messages.format("reviewCountOne", ["count": summary.count]) : messages.format("reviewCount", ["count": summary.count]))
            .font(.footnote)
            .foregroundStyle(style.muted)
            .accessibilityIdentifier("reviews.count")
        }
      }
      VStack(spacing: 6) {
        ForEach([5, 4, 3, 2, 1], id: \.self) { star in
          let count = summary.count(for: star)
          let ratio = summary.count > 0 ? Double(count) / Double(summary.count) : 0
          let active = model.filterRating == star
          let starText = star == 1
            ? messages.format("starLabelOne", ["count": star])
            : messages.format("starLabelMany", ["count": star])
          Button {
            Task { await model.toggleRatingFilter(star) }
          } label: {
            HStack(spacing: 8) {
              Text(starText).font(.caption).foregroundStyle(active ? style.accent : style.text).frame(width: 56, alignment: .leading)
              GeometryReader { geo in
                ZStack(alignment: .leading) {
                  Capsule().fill(style.border.opacity(0.45))
                  Capsule().fill(active ? style.accent : style.accent.opacity(0.75))
                    .frame(width: max(0, geo.size.width * ratio))
                }
              }
              .frame(height: 8)
              Text("\(count)").font(.caption).foregroundStyle(style.muted).frame(width: 28, alignment: .trailing)
            }
          }
          .buttonStyle(.plain)
          .accessibilityLabel("\(starText), \(count)")
          .accessibilityAddTraits(active ? .isSelected : [])
          .accessibilityIdentifier("reviews.histogram.\(star)")
        }
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("reviews.summary")
  }

  @ViewBuilder private func toolbar(_ thread: CommentThread) -> some View {
    HStack(spacing: 8) {
      filterChip(title: messages["withMedia"], active: model.filterWithMedia, id: "reviews.filter.media") {
        Task { await model.toggleMediaFilter() }
      }
      filterChip(title: messages["verifiedOnly"], active: model.filterVerified, id: "reviews.filter.verified") {
        Task { await model.toggleVerifiedFilter() }
      }
      if model.hasFilters {
        Button(messages["clearFilters"]) { Task { await model.clearFilters() } }
          .font(.footnote)
          .buttonStyle(.borderless)
          .tint(style.accent)
          .accessibilityIdentifier("reviews.filter.clear")
      }
      Spacer(minLength: 4)
      Picker(messages["sortLabel"], selection: Binding(get: { model.order ?? "newest" }, set: { value in
        Task { await model.sort(by: value) }
      })) {
        Text(messages["sortNewest"]).tag("newest")
        Text(messages["sortTop"]).tag("top")
        Text(messages["sortHighest"]).tag("highest")
        Text(messages["sortLowest"]).tag("lowest")
      }
      .pickerStyle(.menu)
      .tint(style.accent)
      .disabled(model.busy)
      .accessibilityIdentifier("reviews.sort")
    }
  }

  private func filterChip(title: String, active: Bool, id: String, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Text(title)
        .font(.footnote.weight(.medium))
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .foregroundStyle(active ? style.accentText : style.text)
        .background(active ? style.accent : style.surface, in: Capsule())
        .overlay(Capsule().strokeBorder(active ? style.accent : style.border))
    }
    .buttonStyle(.plain)
    .disabled(model.busy)
    .accessibilityAddTraits(active ? .isSelected : [])
    .accessibilityIdentifier(id)
  }

  @ViewBuilder private func composerArea(_ thread: CommentThread) -> some View {
    if !thread.isOpen {
      Text(messages["closed"]).foregroundStyle(style.muted).accessibilityIdentifier("reviews.closed")
    } else if model.signedIn && model.restriction != nil {
      Text(model.restriction?.status == "banned" ? messages["restrictedBanned"] : messages["restrictedSuspended"])
        .foregroundStyle(style.muted)
        .accessibilityIdentifier("reviews.restricted")
    } else if !model.signedIn {
      Text(messages["signInToReview"]).font(.footnote).foregroundStyle(style.muted).accessibilityIdentifier("reviews.sign-in-prompt")
    } else if model.editingReview != nil {
      reviewForm(isEditing: true)
    } else if let own = model.viewerReview {
      HStack(spacing: 10) {
        VStack(alignment: .leading, spacing: 2) {
          Text(messages["yourReview"]).font(.subheadline.weight(.semibold)).foregroundStyle(style.text)
          if let rating = own.rating {
            StarRow(rating: Double(rating), label: messages.format("ratingValueLabel", ["rating": rating]), color: style.accent, size: 14)
          }
        }
        Spacer()
        Button(messages["editYourReview"]) { model.startEditReview(own) }
          .buttonStyle(.bordered)
          .tint(style.accent)
          .accessibilityIdentifier("reviews.edit-own")
      }
      .padding(10)
      .background(style.surface, in: RoundedRectangle(cornerRadius: style.radius))
      .overlay(RoundedRectangle(cornerRadius: style.radius).strokeBorder(style.border))
      .accessibilityIdentifier("reviews.own-banner")
    } else {
      reviewForm(isEditing: false)
    }
  }

  @ViewBuilder private func reviewForm(isEditing: Bool) -> some View {
    VStack(alignment: .leading, spacing: 10) {
      Text(messages[isEditing ? "editYourReview" : "writeReview"])
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(style.text)
      StarPicker(
        rating: isEditing ? $model.editRating : $model.draftRating,
        messages: messages,
        color: style.accent,
        idPrefix: isEditing ? "reviews.edit.star" : "reviews.star"
      )
      if showTitle {
        TextField(messages["titlePlaceholder"], text: isEditing ? $model.editTitle : $model.draftTitle)
          .textFieldStyle(.roundedBorder)
          .accessibilityLabel(messages["titleLabel"])
          .accessibilityIdentifier(isEditing ? "reviews.edit.title" : "reviews.title-input")
      }
      TextField(messages["bodyPlaceholder"], text: isEditing ? $model.editBody : $model.draftBody, axis: .vertical)
        .lineLimit(3...8)
        .textFieldStyle(.roundedBorder)
        .accessibilityLabel(messages["bodyLabel"])
        .accessibilityIdentifier(isEditing ? "reviews.edit.body" : "reviews.composer")
      HStack {
        if isEditing {
          Button(messages["saveChanges"]) {
            dismissReviewsKeyboard()
            Task { await model.saveEdit() }
          }
          .buttonStyle(.borderedProminent)
          .tint(style.accent)
          .foregroundStyle(style.accentText)
          .disabled(model.busy)
          .accessibilityIdentifier("reviews.edit.save")
          Button(messages["cancel"]) { model.cancelEdit() }
            .accessibilityIdentifier("reviews.edit.cancel")
        } else {
          Button(messages["submit"]) {
            dismissReviewsKeyboard()
            Task {
              guard let posted = await model.postReview() else { return }
              onReviewPosted(posted)
            }
          }
          .buttonStyle(.borderedProminent)
          .tint(style.accent)
          .foregroundStyle(style.accentText)
          .disabled(model.busy)
          .accessibilityIdentifier("reviews.post")
        }
      }
    }
    .padding(12)
    .background(style.surface, in: RoundedRectangle(cornerRadius: style.radius))
    .overlay(RoundedRectangle(cornerRadius: style.radius).strokeBorder(style.border))
  }

  static func formatAverage(_ avg: Double) -> String {
    if avg == 0 { return "0" }
    let rounded = (avg * 10).rounded() / 10
    return String(format: "%.1f", rounded)
  }
}

private struct StarRow: View {
  let rating: Double
  let label: String
  let color: Color
  var size: CGFloat = 16
  @Environment(\.calmLensIcons) private var icons

  var body: some View {
    let filled = Int(rating.rounded())
    HStack(spacing: 2) {
      ForEach(1...5, id: \.self) { star in
        IconView(star <= filled ? icons.starFilled : icons.star, size: size)
          .foregroundStyle(star <= filled ? color : color.opacity(0.35))
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(label)
  }
}

private struct StarPicker: View {
  @Binding var rating: Int
  let messages: CalmLensMessages
  let color: Color
  let idPrefix: String
  @Environment(\.calmLensIcons) private var icons

  var body: some View {
    HStack(spacing: 6) {
      ForEach(1...5, id: \.self) { star in
        let label = star == 1
          ? messages.format("starLabelOne", ["count": star])
          : messages.format("starLabelMany", ["count": star])
        Button {
          rating = star
        } label: {
          IconView(star <= rating ? icons.starFilled : icons.star, size: 22)
            .foregroundStyle(star <= rating ? color : color.opacity(0.35))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityAddTraits(rating == star ? .isSelected : [])
        .accessibilityIdentifier("\(idPrefix).\(star)")
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(messages["ratingLabel"])
  }
}

private struct ReviewRow: View {
  let review: Comment
  @ObservedObject var model: ReviewsModel
  let thread: CommentThread
  let messages: CalmLensMessages
  let showTitle: Bool
  let allowReplies: Bool
  var imageLoader: any CalmLensImageLoader = URLSessionImageLoader()
  var onReviewPosted: (Comment) -> Void = { _ in }
  @Environment(\.calmLensStyle) private var style
  @Environment(\.openURL) private var openURL

  private var id: String { review.id }

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 8) {
        Text(review.authorName).font(.subheadline.weight(.semibold)).foregroundStyle(style.text)
          .accessibilityIdentifier("review.\(id).author")
        if review.verified {
          Text(messages["verified"])
            .font(.caption.weight(.medium))
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .foregroundStyle(style.accent)
            .background(style.accent.opacity(0.14), in: Capsule())
            .accessibilityIdentifier("review.\(id).verified")
        }
        if review.featured {
          Text(messages["featured"]).font(.caption).foregroundStyle(style.accent)
        }
        if review.editedAt != nil {
          Text(messages["edited"]).font(.caption).foregroundStyle(style.muted)
        }
      }
      if let rating = review.rating {
        StarRow(rating: Double(rating), label: messages.format("ratingValueLabel", ["rating": rating]), color: style.accent, size: 14)
          .accessibilityIdentifier("review.\(id).rating")
      }
      if showTitle, let title = review.title, !title.isEmpty, review.status != "removed", review.status != "deleted" {
        Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(style.text)
          .accessibilityIdentifier("review.\(id).title")
      }
      Text(bodyText)
        .foregroundStyle(review.status == "removed" || review.status == "deleted" ? style.muted : style.text)
        .accessibilityIdentifier("review.\(id).body")
      if !review.attachments.isEmpty && review.status != "removed" && review.status != "deleted" {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 96, maximum: 140), spacing: 8)], alignment: .leading, spacing: 8) {
          ForEach(review.attachments) { attachment in
            Button {
              if let target = URL(string: attachment.url) { openURL(target) }
            } label: {
              ZStack {
                Rectangle().fill(style.surface)
                  .overlay { RemoteImage(url: attachment.previewURL, loader: imageLoader, fills: true).allowsHitTesting(false) }
              }
              .frame(height: 96)
              .clipShape(RoundedRectangle(cornerRadius: style.radius))
            }
            .buttonStyle(.plain)
          }
        }
      }
      if review.status == "pending" {
        Text(messages["pending"]).font(.footnote).foregroundStyle(style.muted)
      }
      if review.own && review.masked && review.status != "removed" && review.status != "deleted" {
        Text(messages["maskedNote"]).font(.footnote).foregroundStyle(style.muted)
          .accessibilityIdentifier("review.\(id).masked-note")
      }
      if review.status != "removed" && review.status != "deleted" {
        HStack(spacing: 12) {
          if thread.reactions {
            Button(review.likes > 0 ? messages.format("helpfulCount", ["count": review.likes]) : messages["helpful"]) {
              Task { await model.toggleHelpful(review) }
            }
            .disabled(!model.signedIn || model.restriction != nil || review.own)
            .accessibilityAddTraits(review.liked ? .isSelected : [])
            .accessibilityIdentifier("review.\(id).helpful")
          }
          if allowReplies && model.signedIn && model.restriction == nil && thread.isOpen && review.depth == 0 {
            Button(messages["reply"]) { model.replyingTo = id }
              .accessibilityIdentifier("review.\(id).reply")
          }
          if review.own && review.depth == 0 && model.restriction == nil {
            Button(messages["edit"]) { model.startEditReview(review) }
              .accessibilityIdentifier("review.\(id).edit")
          }
          if review.own {
            Button(messages["delete"], role: .destructive) { model.confirmingDelete = id }
              .accessibilityIdentifier("review.\(id).delete")
          } else if model.signedIn {
            Button(messages["report"]) { Task { await model.report(id) } }
              .disabled(model.reported.contains(id))
              .accessibilityIdentifier("review.\(id).report")
          }
        }
        .font(.footnote)
      }
      if model.confirmingDelete == id {
        HStack {
          Text(messages["deleteConfirm"])
          Button(messages["delete"], role: .destructive) { Task { await model.delete(id) } }
            .accessibilityIdentifier("review.\(id).confirm-delete")
          Button(messages["cancel"]) { model.confirmingDelete = nil }
        }
        .font(.footnote)
      }
      if model.reported.contains(id) {
        Text(messages["reportSubmitted"]).font(.footnote).foregroundStyle(style.muted)
      }
      if model.replyingTo == id {
        VStack(alignment: .leading, spacing: 8) {
          TextField(messages["replyPlaceholder"], text: $model.replyBody, axis: .vertical)
            .textFieldStyle(.roundedBorder)
            .accessibilityIdentifier("review.\(id).reply-input")
          HStack {
            Button(messages["postReply"]) {
              dismissReviewsKeyboard()
              Task {
                guard let posted = await model.postReply(id) else { return }
                onReviewPosted(posted)
              }
            }
            .buttonStyle(.borderedProminent)
            .tint(style.accent)
            .foregroundStyle(style.accentText)
            .disabled(model.replyBody.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || model.busy)
            .accessibilityIdentifier("review.\(id).reply-submit")
            Button(messages["cancel"]) { model.replyingTo = nil }
          }
        }
      }
      if allowReplies {
        ForEach(review.replies) { reply in
          ReviewRow(review: reply, model: model, thread: thread, messages: messages,
            showTitle: false, allowReplies: false, imageLoader: imageLoader, onReviewPosted: onReviewPosted)
            .padding(.leading, 16)
        }
      }
    }
    .padding(.vertical, 8)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("review.\(id)")
  }

  private var bodyText: String {
    switch review.status {
    case "removed": messages["removedPlaceholder"]
    case "deleted": messages["deletedPlaceholder"]
    default: review.body ?? ""
    }
  }
}

private func dismissReviewsKeyboard() {
  #if canImport(UIKit)
    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
  #endif
}

@MainActor
final class ReviewsModel: ObservableObject {
  private(set) var client: CalmLensCommentsClient?
  private(set) var threadKey: String
  private var threadURL: String?
  private var threadTitle: String?
  private var configuredKey: String?
  @Published var thread: CommentThread?
  @Published var reviews: [Comment] = []
  @Published var viewerReview: Comment?
  @Published var nextCursor: String?
  @Published var loadFailed = false
  @Published var signedIn = false
  @Published var order: String?
  @Published var filterRating: Int?
  @Published var filterWithMedia = false
  @Published var filterVerified = false
  @Published var draftRating = 0
  @Published var draftTitle = ""
  @Published var draftBody = ""
  @Published var editingReview: Comment?
  @Published var editRating = 0
  @Published var editTitle = ""
  @Published var editBody = ""
  @Published var replyingTo: String?
  @Published var replyBody = ""
  @Published var confirmingDelete: String?
  @Published var reported: Set<String> = []
  @Published var busy = false
  @Published var error: String?
  @Published var statusMessage: String?
  @Published var restriction: AuthorRestriction?
  private(set) var authorToken: String?
  private var staticToken: String?
  private var getToken: (@Sendable () async throws -> String?)?
  private var tokenURL: String?
  private var tokenTransport: (any CalmLensTransport)?
  private var loadGeneration: UInt64 = 0

  private static let sessionInvalidCodes: Set<String> = ["author/session-invalid", "author/session-required"]

  var hasFilters: Bool { filterRating != nil || filterWithMedia || filterVerified }
  private var hasDynamicTokenSource: Bool { getToken != nil || tokenURL != nil }

  init(projectId: String, thread: String, namespace: String = "reviews", url: String? = nil, title: String? = nil,
    sort: String? = nil, baseURL: String?, humanCheck: any HumanCheck, transport: (any CalmLensTransport)?,
    liveTransport: (any CalmLensLiveTransport)? = nil)
  {
    client = try? CalmLensCommentsClient(projectId: projectId, namespace: namespace, baseURL: baseURL,
      humanCheck: humanCheck, transport: transport, liveTransport: liveTransport)
    threadKey = thread
    threadURL = url
    threadTitle = title
    order = sort
  }

  func configure(projectId: String, thread: String, namespace: String, url: String? = nil, title: String? = nil,
    sort: String? = nil, baseURL: String?, humanCheck: any HumanCheck, transport: (any CalmLensTransport)?,
    liveTransport: (any CalmLensLiveTransport)?)
  {
    threadURL = url
    threadTitle = title
    let key = "\(projectId)|\(thread)|\(namespace)|\(baseURL ?? "")"
    if configuredKey == nil {
      configuredKey = key
      if let sort { order = sort }
      return
    }
    guard key != configuredKey else { return }
    configuredKey = key
    threadKey = thread
    order = sort
    if let rebuilt = try? CalmLensCommentsClient(projectId: projectId, namespace: namespace, baseURL: baseURL,
      humanCheck: humanCheck, transport: transport, liveTransport: liveTransport)
    {
      client = rebuilt
    }
    self.thread = nil
    reviews = []
    viewerReview = nil
    nextCursor = nil
  }

  private func resolveDynamicToken() async -> String? {
    if let getToken { return try? await getToken() }
    if let tokenURL, let projectId = client?.projectId {
      return try? await ClientTokenCodec.fetchToken(from: tokenURL, body: ["projectId": .string(projectId)], transport: tokenTransport)
    }
    return nil
  }

  func run(_ token: String?, getToken: (@Sendable () async throws -> String?)? = nil, tokenURL: String? = nil,
    transport: (any CalmLensTransport)? = nil, live: Bool) async
  {
    staticToken = token
    self.getToken = getToken
    self.tokenURL = tokenURL
    tokenTransport = transport
    let resolved = if let token { token } else { await resolveDynamicToken() }
    await load(resolved)
    if live && !Task.isCancelled { await listen() }
  }

  func retry() async {
    if hasDynamicTokenSource {
      await load(await resolveDynamicToken())
    } else {
      await load(staticToken ?? authorToken)
    }
  }

  func load(_ authorToken: String?) async {
    loadGeneration &+= 1
    let generation = loadGeneration
    if self.authorToken != authorToken {
      signedIn = false
      viewerReview = nil
      editingReview = nil
      self.authorToken = authorToken
      await client?.setSession(nil)
      guard generation == loadGeneration else { return }
    }
    loadFailed = false
    error = nil
    guard let client else {
      loadFailed = true
      return
    }
    do {
      if let authorToken, await !client.isSignedIn {
        try await client.signIn(token: authorToken)
        guard generation == loadGeneration else { return }
      }
      let page = try await client.list(thread: threadKey, sort: order, rating: filterRating,
        withMedia: filterWithMedia, verified: filterVerified)
      guard generation == loadGeneration, !Task.isCancelled else { return }
      signedIn = await client.isSignedIn
      thread = page.thread
      reviews = page.posts
      viewerReview = page.viewerReview
      nextCursor = page.nextCursor
      restriction = page.restriction
    } catch is CancellationError {
      return
    } catch {
      guard generation == loadGeneration, !Task.isCancelled else { return }
      loadFailed = true
    }
  }

  private func reloadFiltered() async {
    guard !busy else { return }
    busy = true
    defer { busy = false }
    guard let page = await attempt({
      try await $0.list(thread: threadKey, sort: order, rating: filterRating, withMedia: filterWithMedia, verified: filterVerified)
    }) else { return }
    thread = page.thread
    reviews = page.posts
    viewerReview = page.viewerReview
    nextCursor = page.nextCursor
    restriction = page.restriction
  }

  func sort(by value: String) async {
    order = value
    await reloadFiltered()
  }

  func toggleRatingFilter(_ star: Int) async {
    filterRating = filterRating == star ? nil : star
    await reloadFiltered()
  }

  func toggleMediaFilter() async {
    filterWithMedia.toggle()
    await reloadFiltered()
  }

  func toggleVerifiedFilter() async {
    filterVerified.toggle()
    await reloadFiltered()
  }

  func clearFilters() async {
    filterRating = nil
    filterWithMedia = false
    filterVerified = false
    await reloadFiltered()
  }

  func loadMore() async {
    guard !busy, let cursor = nextCursor else { return }
    busy = true
    defer { busy = false }
    guard let page = await attempt({
      try await $0.list(thread: threadKey, sort: order, cursor: cursor, rating: filterRating, withMedia: filterWithMedia, verified: filterVerified)
    }) else { return }
    thread = page.thread
    reviews += page.posts.filter { added in !reviews.contains { $0.id == added.id } }
    nextCursor = page.nextCursor
  }

  func postReview() async -> Comment? {
    guard !busy else { return nil }
    guard (1...5).contains(draftRating) else {
      error = "ratingRequired"
      return nil
    }
    let body = draftBody.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !body.isEmpty else { return nil }
    let title = draftTitle.trimmingCharacters(in: .whitespacesAndNewlines)
    busy = true
    defer { busy = false }
    statusMessage = nil
    guard let posted = await attempt({
      try await $0.post(thread: threadKey, body: body, reviewTitle: title.isEmpty ? nil : title,
        rating: draftRating, url: threadURL, title: threadTitle)
    }) else { return nil }
    if posted.status == "removed" {
      statusMessage = "reviewRemoved"
      return posted
    }
    draftRating = 0
    draftTitle = ""
    draftBody = ""
    viewerReview = posted
    statusMessage = posted.status == "pending" ? "reviewPending" : "reviewSubmitted"
    await load(authorToken)
    return posted
  }

  func startEditReview(_ review: Comment) {
    editingReview = review
    editRating = review.rating ?? 0
    editTitle = review.title ?? ""
    editBody = review.body ?? ""
    error = nil
  }

  func cancelEdit() {
    editingReview = nil
    error = nil
  }

  func saveEdit() async {
    guard !busy, let target = editingReview else { return }
    guard (1...5).contains(editRating) else {
      error = "ratingRequired"
      return
    }
    let body = editBody.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !body.isEmpty else { return }
    busy = true
    defer { busy = false }
    guard let updated = await attempt({
      try await $0.edit(postId: target.id, body: body, reviewTitle: editTitle, rating: editRating)
    }) else { return }
    editingReview = nil
    if viewerReview?.id == updated.id { viewerReview = updated }
    replace(updated.id) { shown in
      var next = updated
      next.replies = shown.replies
      shown = next
    }
    statusMessage = "reviewUpdated"
    await load(authorToken)
  }

  func postReply(_ parentId: String) async -> Comment? {
    guard !busy else { return nil }
    let body = replyBody.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !body.isEmpty else { return nil }
    busy = true
    defer { busy = false }
    guard let posted = await attempt({
      try await $0.post(thread: threadKey, parentId: parentId, body: body, url: threadURL, title: threadTitle)
    }) else { return nil }
    replyBody = ""
    replyingTo = nil
    replace(parentId) {
      $0.replies.append(posted)
      if posted.status == "published" || posted.status == "limited" { $0.replyCount += 1 }
    }
    return posted
  }

  func toggleHelpful(_ review: Comment) async {
    let liked = !review.liked
    guard let likes = await attempt({ try await $0.setLiked(postId: review.id, liked) }) else { return }
    replace(review.id) {
      $0.likes = likes
      $0.liked = liked
    }
  }

  func delete(_ id: String) async {
    guard await attempt({ try await $0.delete(postId: id) }) != nil else { return }
    confirmingDelete = nil
    if viewerReview?.id == id { viewerReview = nil }
    reviews.removeAll { $0.id == id }
    await load(authorToken)
  }

  func report(_ id: String) async {
    guard await attempt({ try await $0.report(postId: id) }) != nil else { return }
    reported.insert(id)
  }

  func listen() async {
    guard let client else { return }
    var delay: Duration = .seconds(1)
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
        if received || ContinuousClock.now - opened >= .seconds(30) { delay = .seconds(1) }
      }
      if Task.isCancelled { return }
      try? await Task.sleep(for: delay)
      delay = min(delay * 2, .seconds(30))
    }
  }

  func receive(_ message: CommentLiveMessage) {
    switch message {
    case .count(let count): thread?.postCount = count
    case .rating(let summary): thread?.ratingSummary = summary
    case .thread(let status): thread?.status = status
    case .removed(let id):
      reviews.removeAll { $0.id == id }
      if viewerReview?.id == id { viewerReview = nil }
    case .post(let arrived):
      if let _ = reviews.firstIndex(where: { $0.id == arrived.id }) {
        replace(arrived.id) { $0 = $0.updated(live: arrived) }
      } else if arrived.parentId == nil && (arrived.status == "published" || arrived.status == "limited") {
        reviews.insert(arrived, at: 0)
      }
    }
  }

  private func attempt<T: Sendable>(_ body: (CalmLensCommentsClient) async throws -> T) async -> T? {
    error = nil
    guard let client else {
      error = CalmLensError.invalidConfig
      return nil
    }
    do {
      return try await body(client)
    } catch let failure as CalmLensError where failure.code == CalmLensError.authorRestricted {
      restriction = AuthorRestriction(failure.details) ?? AuthorRestriction(["status": .string("suspended")])
    } catch let failure as CalmLensError where Self.sessionInvalidCodes.contains(failure.code) {
      await client.setSession(nil)
      signedIn = false
      error = failure.code
    } catch let failure as CalmLensError {
      error = failure.code
    } catch {
      self.error = CalmLensError.transportError
    }
    return nil
  }

  private func replace(_ id: String, _ change: (inout Comment) -> Void) {
    func walk(_ list: inout [Comment]) {
      for index in list.indices {
        if list[index].id == id { change(&list[index]) } else { walk(&list[index].replies) }
      }
    }
    walk(&reviews)
  }
}
#endif
