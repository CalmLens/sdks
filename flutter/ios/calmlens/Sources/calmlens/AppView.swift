import SwiftUI
import UniformTypeIdentifiers

/// The widget Dart asked for, with its options.
struct AppView: View {
  @ObservedObject var app: AppLink

  private var options: JSONValue { app.options }
  private func text(_ key: String) -> String? { options[key]?.string }
  private func flag(_ key: String, _ standard: Bool) -> Bool { options[key]?.bool ?? standard }
  private func texts(_ key: String) -> [String]? { options[key]?.array?.compactMap(\.string) }

  /// What a view starts again for, as it reads them only once.
  private func identity(_ keys: String...) -> String {
    JSONValue.array(keys.map { options[$0] ?? .null } + [.bool(app.has("getToken"))]).jsonText
  }

  /// Runs a callback the app gave, for a view to wait for; nil when it gave none.
  private func running<Value: Sendable>(
    _ name: String, _ payload: @escaping @Sendable (Value) -> JSONValue
  ) -> (@MainActor @Sendable (Value) async throws -> Void)? {
    guard app.has(name) else { return nil }
    return { [app] in try await app.call(name, payload($0)) }
  }

  var body: some View {
    if let widget = app.widget {
      content(widget).calmLensStyle(CalmLensStyle(json: options["theme"])).calmLensIcons(AppBridge.icons(options["icons"] ?? .null))
    }
  }

  @ViewBuilder private func content(_ widget: String) -> some View {
    switch widget {
    case "comments": FittedHeight(app: app) { comments }
    case "reviews": FittedHeight(app: app) { reviews }
    case "uploader": FittedHeight(app: app) { uploader }
    case "composer": FittedHeight(app: app) { composer }
    case "photo-editor": FittedHeight(app: app) { photoEditor }
    case "review-queue": FittedHeight(app: app) { reviewQueue }
    case "text": FittedHeight(app: app) { CalmLensText(text: text("text") ?? "") }
    case "spreadsheet":
      FittedHeight(app: app) {
        CalmLensSpreadsheet(text: text("text") ?? "", pageSize: options["pageSize"]?.int ?? 100, messages: messages(.viewer))
          .id(identity("text", "pageSize"))
      }
    case "document":
      if let url = text("src").flatMap(URL.init(string:)), ["http", "https"].contains(url.scheme ?? "") {
        FittedHeight(app: app) {
          CalmLensDocument(url: url, initialPage: options["initialPage"]?.int ?? 1, messages: messages(.viewer))
            .id(identity("src", "initialPage"))
        }
      }
    case "waveform": FittedHeight(app: app) { waveform }
    case "filmstrip": FittedHeight(app: app) { filmstrip }
    case "cropper": FittedHeight(app: app) { cropper }
    case "page-strip": FittedHeight(app: app) { pageStrip }
    case "asset": asset
    case "image": image
    case "video":
      CalmLensVideo(
        src: text("src") ?? "", stream: flag("stream", true), captions: flag("captions", true), alt: text("alt"), viewerClaims: claims,
        messages: messages(.viewer)
      )
      .id(identity("src", "stream", "captions", "viewerClaims"))
    case "audio":
      CalmLensAudio(
        src: text("src") ?? "", stream: flag("stream", true), captions: flag("captions", true), waveform: flag("waveform", true),
        alt: text("alt"), viewerClaims: claims, messages: messages(.viewer)
      )
      .id(identity("src", "stream", "captions", "viewerClaims"))
    case "media-picker": mediaPicker
    case "chat": chat
    case "report-dialog": ReportDialogHost(app: app, open: flag("open", false), messages: messages(.report))
    default: EmptyView()
    }
  }

  // MARK: Threads

  private var readerToken: (@Sendable () async throws -> String?)? {
    guard app.has("getToken") else { return nil }
    return { [app] in try await app.token() }
  }

  private var comments: some View {
    CalmLensComments(
      projectId: text("projectId") ?? "", thread: text("thread") ?? "", namespace: text("namespace"), url: text("url"), title: text("title"),
      token: text("token"), getToken: readerToken, baseURL: text("baseUrl"), cdnBaseURL: cdnBaseURL, messages: messages(.comments),
      live: flag("live", true),
      onCommentPosted: { [app] comment in
        app.tell("onCommentPosted", AppBridge.json(comment: comment))
      }
    )
    .id(identity("projectId", "thread", "namespace", "url", "title", "baseUrl", "cdnBaseUrl", "live"))
  }

  private var reviews: some View {
    CalmLensReviews(
      projectId: text("projectId") ?? "", thread: text("thread") ?? "", namespace: text("namespace") ?? "reviews", url: text("url"),
      title: text("title"), token: text("token"), getToken: readerToken, sort: text("sort"), showTitle: flag("showTitle", true),
      allowReplies: flag("allowReplies", true), baseURL: text("baseUrl"), cdnBaseURL: cdnBaseURL, messages: messages(.reviews),
      live: flag("live", true),
      onReviewPosted: { [app] review in
        app.tell("onReviewPosted", AppBridge.json(review: review))
      }
    )
    .id(identity("projectId", "thread", "namespace", "url", "title", "sort", "showTitle", "allowReplies", "baseUrl", "cdnBaseUrl", "live"))
  }

  // MARK: Uploads

  private var uploadToken: (@Sendable () async throws -> String)? {
    guard app.has("getToken") else { return nil }
    return { [app] in try await app.requiredToken() }
  }

  private func picker(multiple: Bool, accept: [String]) -> AppFilePicker? {
    app.has("pick") ? AppFilePicker(app: app, multiple: multiple, accept: accept) : nil
  }

  private var uploader: some View {
    let accept = texts("accept") ?? []
    return CalmLensUploader(
      uploaderId: text("uploaderId") ?? "", token: text("token"), getToken: uploadToken, projectId: text("projectId"),
      multiple: flag("multiple", false), accept: AppBridge.utTypes(for: accept), baseURL: text("baseUrl"), cdnBaseURL: cdnBaseURL,
      messages: messages(.uploader), filePicker: picker(multiple: flag("multiple", false), accept: accept),
      onUploaded: { [app] in app.tell("onUploaded", AppBridge.json($0)) }, onRejected: { [app] in app.tell("onRejected", AppBridge.json($0)) },
      onFailed: { [app] in app.tell("onFailed", AppBridge.json($0)) }
    )
    .id(identity("projectId", "uploaderId", "baseUrl", "cdnBaseUrl"))
  }

  private var composer: some View {
    CalmLensComposer(
      defaultValue: text("defaultValue") ?? "", placeholder: text("placeholder"), maxLength: options["maxLength"]?.int,
      allowEmpty: flag("allowEmpty", false), clearOnSubmit: flag("clearOnSubmit", true), accept: texts("accept")?.joined(separator: ","),
      multiple: flag("multiple", true), maxFiles: options["maxFiles"]?.int ?? 4, attachments: flag("attachments", true),
      uploaderId: text("uploaderId"), token: text("token"), getToken: uploadToken, projectId: text("projectId"), baseURL: text("baseUrl"),
      cdnBaseURL: text("cdnBaseUrl"), messages: messages(.composer), onCancel: app.has("onCancel") ? { [app] in app.tell("onCancel") } : nil,
      onSubmit: { [app] in try await app.call("onSubmit", AppBridge.json($0)) }
    )
    .id(identity("projectId", "uploaderId", "baseUrl", "cdnBaseUrl"))
  }

  private var photoEditor: some View {
    let accept = texts("accept") ?? ["image/*"]
    return CalmLensPhotoEditor(
      photos: (options["photos"]?.array ?? []).compactMap(EditorPhoto.init(json:)), uploaderId: text("uploaderId") ?? "", token: text("token"),
      getToken: uploadToken, projectId: text("projectId"), maxPhotos: options["maxPhotos"]?.int ?? 6, label: text("label"),
      disabled: flag("disabled", false), accept: accept.joined(separator: ","), baseURL: text("baseUrl"), cdnBaseURL: text("cdnBaseUrl"),
      messages: messages(.photos), uploaderMessages: messages(.uploader), filePicker: picker(multiple: true, accept: accept),
      onAdd: running("onAdd") { AppBridge.json($0) }, onRemove: running("onRemove") { .object(["id": .string($0.id)]) },
      onReorder: running("onReorder") { .object(["ids": .array($0.map(JSONValue.string))]) }
    )
    .id(identity("uploaderId", "projectId", "baseUrl", "cdnBaseUrl"))
  }

  private var mediaPicker: some View {
    let multiple = flag("multiple", false)
    let accept = texts("accept") ?? []
    return CalmLensMediaPicker(
      projectId: text("projectId") ?? "", token: text("token"), getToken: uploadToken, multiple: multiple,
      maxSelected: options["maxSelected"]?.int, accept: accept.isEmpty ? nil : accept.joined(separator: ","), folderId: text("folderId"),
      uploaderId: text("uploaderId"), sources: (texts("sources") ?? []).compactMap(CalmLensFileSource.init(rawValue:)),
      baseURL: text("baseUrl"), cdnBaseURL: cdnBaseURL, messages: messages(.uploader), filePicker: picker(multiple: multiple, accept: accept),
      onSelect: { [app] in app.tell("onSelect", .object(["assets": .array($0.map { AppBridge.json($0) })])) },
      onCancel: app.has("onCancel") ? { [app] in app.tell("onCancel") } : nil,
      onSelectionChange: { [app] in app.tell("onSelectionChange", .object(["assets": .array($0.map { AppBridge.json($0) })])) }
    )
    .id(identity("projectId", "multiple", "maxSelected", "accept", "folderId", "uploaderId", "sources", "baseUrl", "cdnBaseUrl"))
  }

  // MARK: Assets

  private var claims: ViewerClaims? {
    options["viewerClaims"].map { ViewerClaims(region: $0["region"]?.string, ageConfirmed: $0["ageConfirmed"]?.bool ?? false) }
  }

  private var transform: CdnTransform? { options["transform"].flatMap(CdnTransform.init(json:)) }
  private var widths: [Int]? { options["widths"]?.array?.compactMap(\.int) }

  private var image: some View {
    CalmLensImage(
      src: text("src") ?? "", alt: text("alt") ?? "", widths: widths, lens: text("lens"), transform: transform, viewerClaims: claims,
      contentMode: text("contentMode") == "fill" ? .fill : .fit, onLoad: { [app] in app.tell("onLoad") }, onError: { [app] in app.tell("onError") }
    )
    .id(identity("src", "lens", "transform", "viewerClaims"))
  }

  private var asset: some View {
    let display = AssetView.Options(
      display: text("display") ?? "full", viewerClaims: claims, lens: text("lens"), transform: transform, widths: widths,
      stream: flag("stream", true))
    let refresh: (@Sendable () async throws -> String)? = app.has("onExpired")
      ? { @Sendable [app] in
        guard let url = try await app.call("onExpired", timeoutSeconds: 60).string else { throw CallFailed(errorDescription: nil) }
        return url
      } : nil
    let open: ((URL) -> Void)? = app.has("onOpen") ? { [app] in app.tell("onOpen", .object(["url": .string($0.absoluteString)])) } : nil
    return Group {
      if app.has("onMediaSource") {
        CalmLensAsset(
          src: text("src") ?? "", alt: text("alt"), options: display, messages: messages(.uploader), onExpired: refresh, onOpen: open
        ) { source in AppPlayerHost(app: app, source: source) }
      } else {
        CalmLensAsset(
          src: text("src") ?? "", alt: text("alt"), options: display, messages: messages(.uploader), onExpired: refresh, onOpen: open)
      }
    }
    .id(identity("src", "display", "viewerClaims", "lens", "transform", "widths", "stream"))
  }

  // MARK: Editing

  private func number(_ key: String) -> Double? { options[key]?.double }
  private var range: ClosedRange<TimeInterval>? { AppBridge.timelineRange(options["range"]?["start"]?.double, options["range"]?["end"]?.double) }
  private func seek(_ seconds: TimeInterval) { app.tell("onSeek", .object(["seconds": .number(seconds)])) }
  private func playingChange(_ playing: Bool) { app.tell("onPlayingChange", .object(["playing": .bool(playing)])) }
  private var rangeChange: ((ClosedRange<TimeInterval>, CalmLensRangeEdge) -> Void)? {
    app.has("onRangeChange") ? { [app] in app.tell("onRangeChange", AppBridge.json($0, moved: $1)) } : nil
  }

  private var waveform: some View {
    CalmLensWaveform(
      peaks: options["peaks"]?.array?.compactMap(\.double) ?? [], currentTime: number("currentTime") ?? 0, duration: number("duration") ?? 0,
      playing: flag("playing", false), range: range, minRange: number("minRange") ?? 0.1, trackOnly: flag("trackOnly", false),
      label: text("label"), disabled: flag("disabled", false), messages: messages(.viewer), onSeek: seek, onPlayingChange: playingChange,
      onRangeChange: rangeChange
    )
  }

  private var filmstrip: some View {
    CalmLensFilmstrip(
      src: text("src") ?? "", currentTime: number("currentTime") ?? 0, duration: number("duration") ?? 0,
      playing: flag("playing", false), range: range, minRange: number("minRange") ?? 0.1, trackOnly: flag("trackOnly", false),
      label: text("label"), disabled: flag("disabled", false), messages: messages(.viewer), onSeek: seek, onPlayingChange: playingChange,
      onRangeChange: rangeChange
    )
  }

  private var cropper: some View {
    CalmLensCropper(
      src: text("src") ?? "", imageSize: options["imageSize"].map { CGSize(width: $0["width"]?.double ?? 0, height: $0["height"]?.double ?? 0) },
      value: options["value"].flatMap(CalmLensImageCrop.init(json:)), aspectRatio: number("aspectRatio").map { CGFloat($0) },
      shapes: (texts("shapes") ?? []).compactMap(CalmLensImageCrop.Shape.init(rawValue:)), label: text("label"),
      disabled: flag("disabled", false), messages: messages(.uploader), onChange: { [app] in app.tell("onChange", AppBridge.json($0)) }
    )
  }

  private var pageStrip: some View {
    CalmLensPageStrip(
      src: text("src") ?? "", pages: options["pages"]?.array?.compactMap(\.int), selected: options["selected"]?.int,
      rotate: options["rotate"]?.int ?? 0, label: text("label"), disabled: flag("disabled", false), messages: messages(.pages),
      onPagesChange: app.has("onPagesChange")
        ? { [app] in app.tell("onPagesChange", .object(["pages": .array($0.map { .number(Double($0)) })])) } : nil,
      onSelect: { [app] in app.tell("onSelect", .object(["page": .number(Double($0))])) }
    )
  }

  // MARK: Chat and moderation

  private var chat: some View {
    CalmLensChat(
      items: (options["items"]?.array ?? []).compactMap(ChatItem.init(json:)), label: text("label"), hasOlder: flag("hasOlder", false),
      typing: texts("typing") ?? [], disabled: flag("disabled", false), composer: chatComposer,
      reactionChoices: options["reactionChoices"]?.array.map { $0.compactMap(ChatReactionChoice.init(json:)) } ?? ChatReactionChoice.defaults,
      messages: messages(.chat),
      onSend: running("onSend") { AppBridge.json($0) },
      onRetry: running("onRetry") { reference($0) },
      onReveal: app.has("onReveal") ? reveal : nil,
      onReport: app.has("onReport") ? { @MainActor @Sendable [app] in app.tell("onReport", reference($0)) } : nil,
      onLoadOlder: app.has("onLoadOlder") ? loadOlder : nil,
      onTyping: app.has("onTyping") ? { @MainActor @Sendable [app] in app.tell("onTyping") } : nil,
      onReact: app.has("onReact") ? react : nil
    )
  }

  private var reveal: @MainActor @Sendable (ChatItem) async throws -> ChatRevealed? {
    { [app] item in ChatRevealed(json: try await app.call("onReveal", reference(item))) }
  }

  private var loadOlder: @MainActor @Sendable () async throws -> Void {
    { [app] in try await app.call("onLoadOlder") }
  }

  private var react: @MainActor @Sendable (ChatItem, String?) async throws -> Void {
    { [app] item, emoji in try await app.call("onReact", .object(["id": .string(item.id), "emoji": json(emoji)])) }
  }

  private var chatComposer: ChatComposerOptions {
    let options = options["composer"] ?? .null
    return ChatComposerOptions(json: options, messages: strings(options["messages"]), getToken: uploadToken)
  }

  private var reviewQueue: some View {
    CalmLensReviewQueue(
      decisions: texts("decisions")?.compactMap(ReviewQueueDecision.init(rawValue:)) ?? ReviewQueueDecision.allCases,
      coverMedia: flag("coverMedia", true), noteMaxLength: options["noteMaxLength"]?.int ?? 1499, messages: messages(.queue),
      load: { [app] in ReviewQueuePage(json: try await app.call("load", .object(["cursor": json($0)]))) },
      onDecide: { [app] item, verdict in
        try await app.call("onDecide", .object([
          "id": .string(item.id), "decision": .string(verdict.decision.rawValue), "note": .string(verdict.note),
        ]))
      }
    )
  }

  // MARK: Look

  private var cdnBaseURL: String { text("cdnBaseUrl") ?? WebViewHumanCheck.defaultCDNBaseURL }
  private func messages(_ standard: CalmLensMessages) -> CalmLensMessages { standard.with(strings(options["messages"])) }
}

private func strings(_ value: JSONValue?) -> [String: String] { value?.object?.compactMapValues(\.string) ?? [:] }

/// The dialog opens over the app when Dart says so.
private struct ReportDialogHost: View {
  let app: AppLink
  let open: Bool
  let messages: CalmLensMessages
  @State private var presented = false

  var body: some View {
    Color.clear
      .calmLensReportDialog(
        isPresented: $presented,
        reasons: app.options["reasons"]?.array.map { $0.compactMap(ReportReason.init(json:)) },
        noteMaxLength: app.options["noteMaxLength"]?.int ?? 1000,
        messages: messages,
        onReport: { [app] in try await app.call("onReport", .object(["reason": .string($0.reason), "note": .string($0.note)])) },
        onClose: { [app] in app.tell("onClose") }
      )
      .onAppear { presented = open }
      .onChange(of: open) { presented = $0 }
  }
}

/// Lays a view out at its content's height, and tells Dart what that is.
private struct FittedHeight<Content: View>: View {
  let app: AppLink
  @ViewBuilder let content: () -> Content

  var body: some View {
    content()
      .frame(maxWidth: .infinity, alignment: .topLeading)
      .fixedSize(horizontal: false, vertical: true)
      .onGeometryChange(for: CGSize.self, of: { $0.size }) { size in
        if size.width > 0, size.height > 0 { app.resized(size.height) }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

/// Where the app's player sits: hands Dart each source, and takes it away when the view shows
/// something else.
private struct AppPlayerHost: View {
  let app: AppLink
  let source: CalmLensMediaSource

  var body: some View {
    Color.clear
      .task(id: source.id) {
        app.media = source
        app.tell("onMediaSource", .object(["source": AppBridge.json(source)]))
      }
      .onDisappear {
        app.media = nil
        app.tell("onMediaSource", .object(["source": .null]))
      }
  }
}

/// The app's own picker.
private struct AppFilePicker: CalmLensFilePicker {
  let app: AppLink
  let multiple: Bool
  let accept: [String]

  func pick(from source: CalmLensFileSource, multiple: Bool, accept: [UTType]) async -> [PickedFile] {
    let request = JSONValue.object([
      "source": .string(source.rawValue), "multiple": .bool(self.multiple), "accept": .array(self.accept.map(JSONValue.string)),
    ])
    let files = try? await app.call("pick", request)
    return (files?.array ?? []).compactMap { file in
      guard let url = file["uri"]?.string.flatMap(URL.init(string:)) else { return nil }
      return PickedFile(url: url, name: file["name"]?.string, contentType: file["type"]?.string)
    }
  }
}

private func json(_ text: String?) -> JSONValue { AppBridge.json(text) }

private func reference(_ item: ChatItem) -> JSONValue { .object(["id": .string(item.id)]) }
