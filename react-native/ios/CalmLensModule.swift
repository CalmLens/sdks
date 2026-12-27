import ExpoModulesCore
import SwiftUI
import UniformTypeIdentifiers

/// The CalmLens views for React Native: the SwiftUI comments, uploader, media picker and asset views,
/// with their props and events. The module's functions answer what the views ask JavaScript for: an
/// upload or picker token, the files the app's picker returned, a fresh asset URL, what the app's
/// player did, and what its callbacks resolved to.
public final class CalmLensModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CalmLens")

    AsyncFunction("resolveText") { (requestId: String, text: String?, message: String?) in
      await TextRequests.shared.resolve(requestId, text.flatMap { $0.isEmpty ? nil : $0 }, message: message)
    }

    AsyncFunction("resolvePick") { (requestId: String, files: [[String: String]]?) in
      let picked = (files ?? []).compactMap { file -> PickedFile? in
        guard let uri = file["uri"], let url = URL(string: uri) else { return nil }
        return PickedFile(url: url, name: file["name"], contentType: file["type"])
      }
      await PickRequests.shared.resolve(requestId, picked, message: nil)
    }

    AsyncFunction("resolveCall") { (requestId: String, value: String?, failed: Bool, message: String?) in
      let answer: Result<JSONValue, CallFailed> =
        failed ? .failure(CallFailed(errorDescription: message)) : .success(value.flatMap { JSONValue.parse(Data($0.utf8)) } ?? .null)
      await CallRequests.shared.resolve(requestId, answer, message: nil)
    }

    AsyncFunction("mediaFailed") { (playerId: String, position: Double, playing: Bool) in
      await MainActor.run { MediaPlayers.sources[playerId]?.failed(MediaPlayback(position: position, playing: playing)) }
    }

    AsyncFunction("mediaLoaded") { (playerId: String) in
      await MainActor.run { MediaPlayers.sources[playerId]?.loaded() }
    }

    View(CalmLensCommentsView.self)
    View(CalmLensReviewsView.self)
    View(CalmLensUploaderView.self)
    View(CalmLensViewerView.self)
    View(CalmLensAssetView.self)
    View(CalmLensMediaPickerView.self)
    View(CalmLensImageView.self)
    View(CalmLensVideoView.self)
    View(CalmLensAudioView.self)
    View(CalmLensWaveformView.self)
    View(CalmLensFilmstripView.self)
    View(CalmLensCropperView.self)
    View(CalmLensPageStripView.self)
    View(CalmLensComposerView.self)
    View(CalmLensChatView.self)
    View(CalmLensReportDialogView.self)
    View(CalmLensPhotoEditorView.self)
    View(CalmLensReviewQueueView.self)
  }
}

/// What the views asked JavaScript for, by request, until JavaScript answers, cancels, or times out.
actor JSRequests<Value: Sendable> {
  private var waiting: [String: CheckedContinuation<Value, any Error>] = [:]

  /// Sends the request through `dispatch` and waits for its answer.
  func ask(timeoutSeconds: UInt64 = 60, _ dispatch: @escaping @MainActor @Sendable ([String: Any]) -> Void) async throws -> Value {
    let requestId = UUID().uuidString
    return try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { continuation in
        waiting[requestId] = continuation
        Task { @MainActor in dispatch(["requestId": requestId]) }
        Task {
          try? await Task.sleep(nanoseconds: timeoutSeconds * 1_000_000_000)
          self.timeout(requestId)
        }
      }
    } onCancel: {
      Task { await self.cancel(requestId) }
    }
  }

  func resolve(_ requestId: String, _ value: Value?, message: String?) {
    guard let continuation = waiting.removeValue(forKey: requestId) else { return }
    if let value {
      continuation.resume(returning: value)
    } else {
      continuation.resume(throwing: CalmLensError(code: CalmLensError.invalidConfig, message: message ?? "JavaScript returned nothing"))
    }
  }

  private func timeout(_ requestId: String) {
    guard let continuation = waiting.removeValue(forKey: requestId) else { return }
    continuation.resume(throwing: CalmLensError(code: CalmLensError.timeout, message: "JavaScript did not respond in time"))
  }

  private func cancel(_ requestId: String) {
    guard let continuation = waiting.removeValue(forKey: requestId) else { return }
    continuation.resume(throwing: CancellationError())
  }
}

enum TextRequests { static let shared = JSRequests<String>() }
enum PickRequests { static let shared = JSRequests<[PickedFile]>() }

/// What the app's callbacks resolved to, or threw.
enum CallRequests { static let shared = JSRequests<Result<JSONValue, CallFailed>>() }

/// An error the app's callback threw in JavaScript, with its message for the view to show.
struct CallFailed: LocalizedError {
  let errorDescription: String?
}

/// Runs the app's callbacks in JavaScript, through a view's `onCall` event.
private struct JSCallbacks {
  let events: SendableEventDispatcher
  /// The callbacks the app gave.
  var names: [String] = []

  init(_ dispatch: EventDispatcher, names: [String] = []) {
    events = SendableEventDispatcher(dispatch: dispatch)
    self.names = names
  }

  func has(_ name: String) -> Bool { names.contains(name) }

  /// Has JavaScript run a callback, and waits for what it resolves to.
  @discardableResult func call(_ name: String, _ payload: JSONValue = .object([:])) async throws -> JSONValue {
    let events = events
    // As long as an app's own request could take, uploads included.
    return try await CallRequests.shared.ask(timeoutSeconds: 600) { request in
      events(request.merging(["name": name, "payload": payload.plain]) { $1 })
    }.get()
  }

  /// Has JavaScript run a callback that answers nothing.
  @MainActor func tell(_ name: String, _ payload: JSONValue = .object([:])) {
    events(["requestId": UUID().uuidString, "name": name, "payload": payload.plain])
  }
}

/// What JavaScript sent as JSON, such as a view's messages or photos.
private func parsed(_ json: String?) -> JSONValue { json.flatMap { JSONValue.parse(Data($0.utf8)) } ?? .null }

/// The sources the asset views handed JavaScript's players, by player.
@MainActor enum MediaPlayers {
  static var sources: [String: CalmLensMediaSource] = [:]
}

/// Sends an Expo `EventDispatcher` safely across `@Sendable` closures onto the main actor.
private struct SendableEventDispatcher: @unchecked Sendable {
  let dispatch: EventDispatcher

  @MainActor
  func callAsFunction(_ payload: [String: Any]) {
    dispatch(payload)
  }
}

/// The app's picker, run in JavaScript.
struct JSFilePicker: CalmLensFilePicker {
  let dispatch: @MainActor @Sendable ([String: Any]) -> Void
  let multiple: Bool
  let accept: [String]

  func pick(from source: CalmLensFileSource, multiple: Bool, accept: [UTType]) async -> [PickedFile] {
    let request = dispatch
    let sourceName = source.rawValue
    let isMultiple = self.multiple
    let acceptValue = self.accept.joined(separator: ",")
    return (try? await PickRequests.shared.ask(timeoutSeconds: 600) { payload in
      var merged = payload
      merged["source"] = sourceName
      merged["multiple"] = isMultiple
      merged["accept"] = acceptValue
      request(merged)
    }) ?? []
  }
}

/// The JavaScript theme.
func style(_ json: String?) -> CalmLensStyle { CalmLensStyle(json: parsed(json)) }

/// What a view tells the app, as an event's payload.
private func event(_ payload: JSONValue) -> [String: Any] { payload.plain as? [String: Any] ?? [:] }

/// The app's icons.
@MainActor func icons(_ json: String?) -> CalmLensIcons { AppBridge.icons(parsed(json)) }

final class CalmLensCommentsProps: ExpoSwiftUI.ViewProps {
  @Field var projectId: String = ""
  @Field var thread: String = ""
  @Field var namespace: String?
  @Field var url: String?
  @Field var title: String?
  @Field var token: String?
  @Field var requestsTokens: Bool = false
  @Field var baseUrl: String?
  @Field var cdnBaseUrl: String?
  @Field var live: Bool = true
  @Field var messages: [String: String] = [:]
  /// The theme, as JSON.
  @Field var theme: String?
  @Field var icons: String?
  @Field var autoSize: Bool = true
  var onTokenRequest = EventDispatcher()
  var onCommentPosted = EventDispatcher()
  var onAutoSize = EventDispatcher()
}

private struct ReportedHeightKey: PreferenceKey {
  static let defaultValue: CGFloat = 0
  static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
    value = nextValue()
  }
}

/// Scrolls the app's scroll view to the field being typed in, which React Native only does for its own
/// inputs. Without it, the keyboard can cover a widget's field.
private struct FieldInView: UIViewRepresentable {
  func makeUIView(context: Context) -> Watcher { Watcher() }
  func updateUIView(_ view: Watcher, context: Context) {}

  final class Watcher: UIView {
    override init(frame: CGRect) {
      super.init(frame: frame)
      isUserInteractionEnabled = false
      isAccessibilityElement = false
      for name in [
        UIResponder.keyboardDidShowNotification, UITextView.textDidBeginEditingNotification, UITextField.textDidBeginEditingNotification,
      ] {
        NotificationCenter.default.addObserver(self, selector: #selector(changed), name: name, object: nil)
      }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    /// After the app has made room for the keyboard, and the field has its place.
    @objc private func changed() {
      DispatchQueue.main.async { [weak self] in self?.show() }
    }

    private func show() {
      guard let host = sequence(first: self as UIView, next: \.superview).first(where: { String(describing: type(of: $0)).contains("HostingView") }),
        let scroll = sequence(first: host, next: \.superview).lazy.compactMap({ $0 as? UIScrollView }).first,
        let field = host.focusedField
      else { return }
      scroll.scrollRectToVisible(field.convert(field.bounds, to: scroll).insetBy(dx: 0, dy: -24), animated: true)
    }
  }
}

/// Reports the view's vertical height without overriding width, so `%` widths stay intact and
/// SwiftUI mounts the wrapped view once.
private struct VerticalAutoSizing<Content: View>: View {
  let shadowNodeProxy: ExpoSwiftUI.ShadowNodeProxy
  let onAutoSize: EventDispatcher
  var autoSize: Bool = true
  @ViewBuilder let content: () -> Content
  @State private var measuredHeight: CGFloat = 0

  var body: some View {
    sized.background(FieldInView())
  }

  @ViewBuilder private var sized: some View {
    if !autoSize {
      content()
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .onAppear { resetMeasuredHeightIfNeeded() }
    } else if #available(iOS 16.0, *) {
      content()
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .fixedSize(horizontal: false, vertical: true)
        .onGeometryChange(for: CGSize.self, of: { proxy in proxy.size }) { size in
          report(size: size)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    } else {
      content()
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .fixedSize(horizontal: false, vertical: true)
        .background {
          GeometryReader { proxy in
            Color.clear.preference(key: ReportedHeightKey.self, value: proxy.size.height)
          }
        }
        .onPreferenceChange(ReportedHeightKey.self) { height in
          report(size: CGSize(width: 1, height: height))
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
  }

  private func report(size: CGSize) {
    guard autoSize, size.width > 0, size.height > 0 else { return }
    let height = size.height
    guard abs(measuredHeight - height) > 0.5 else { return }
    measuredHeight = height
    onAutoSize(["height": Double(height)])
    shadowNodeProxy.setStyleSize?(nil, NSNumber(value: Double(height)))
  }

  private func resetMeasuredHeightIfNeeded() {
    guard measuredHeight > 0 else { return }
    measuredHeight = 0
    shadowNodeProxy.setStyleSize?(nil, nil)
  }
}

struct CalmLensCommentsView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensCommentsProps

  var body: some View {
    let request = SendableEventDispatcher(dispatch: props.onTokenRequest)
    VerticalAutoSizing(shadowNodeProxy: props.shadowNodeProxy, onAutoSize: props.onAutoSize, autoSize: props.autoSize) {
      CalmLensComments(
        projectId: props.projectId, thread: props.thread, namespace: props.namespace,
        url: props.url, title: props.title,
        token: props.token,
        getToken: props.requestsTokens ? { @Sendable in
          do {
            return try await TextRequests.shared.ask { request($0) }
          } catch let error as CalmLensError where error.code == CalmLensError.invalidConfig {
            return nil
          }
        } : nil,
        baseURL: props.baseUrl,
        cdnBaseURL: props.cdnBaseUrl ?? WebViewHumanCheck.defaultCDNBaseURL, messages: CalmLensMessages.comments.with(props.messages),
        live: props.live,
        onCommentPosted: { comment in props.onCommentPosted(event(AppBridge.json(comment: comment))) }
      )
      .id([props.projectId, props.thread, props.namespace ?? "default", props.url ?? "", props.title ?? "", props.baseUrl ?? "", props.cdnBaseUrl ?? "", String(props.live), String(props.requestsTokens)])
      .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
    }
  }
}

final class CalmLensReviewsProps: ExpoSwiftUI.ViewProps {
  @Field var projectId: String = ""
  @Field var thread: String = ""
  @Field var namespace: String = "reviews"
  @Field var url: String?
  @Field var title: String?
  @Field var token: String?
  @Field var requestsTokens: Bool = false
  @Field var sort: String?
  @Field var showTitle: Bool = true
  @Field var allowReplies: Bool = true
  @Field var baseUrl: String?
  @Field var cdnBaseUrl: String?
  @Field var live: Bool = true
  @Field var messages: [String: String] = [:]
  /// The theme, as JSON.
  @Field var theme: String?
  @Field var icons: String?
  @Field var autoSize: Bool = true
  var onTokenRequest = EventDispatcher()
  var onReviewPosted = EventDispatcher()
  var onAutoSize = EventDispatcher()
}

struct CalmLensReviewsView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensReviewsProps

  var body: some View {
    let request = SendableEventDispatcher(dispatch: props.onTokenRequest)
    VerticalAutoSizing(shadowNodeProxy: props.shadowNodeProxy, onAutoSize: props.onAutoSize, autoSize: props.autoSize) {
      CalmLensReviews(
        projectId: props.projectId, thread: props.thread, namespace: props.namespace,
        url: props.url, title: props.title,
        token: props.token,
        getToken: props.requestsTokens ? { @Sendable in
          do {
            return try await TextRequests.shared.ask { request($0) }
          } catch let error as CalmLensError where error.code == CalmLensError.invalidConfig {
            return nil
          }
        } : nil,
        sort: props.sort, showTitle: props.showTitle, allowReplies: props.allowReplies,
        baseURL: props.baseUrl,
        cdnBaseURL: props.cdnBaseUrl ?? WebViewHumanCheck.defaultCDNBaseURL,
        messages: CalmLensMessages.reviews.with(props.messages),
        live: props.live,
        onReviewPosted: { review in
          props.onReviewPosted(event(AppBridge.json(review: review)))
        }
      )
      .id([props.projectId, props.thread, props.namespace, props.url ?? "", props.title ?? "", props.sort ?? "", String(props.showTitle), String(props.allowReplies), props.baseUrl ?? "", props.cdnBaseUrl ?? "", String(props.live), String(props.requestsTokens)])
      .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
    }
  }
}

final class CalmLensUploaderProps: ExpoSwiftUI.ViewProps {
  @Field var projectId: String?
  @Field var uploaderId: String = ""
  @Field var token: String?
  /// Whether JavaScript supplies a new client token for each upload, through onTokenRequest.
  @Field var requestsTokens: Bool = false
  /// Whether JavaScript runs the app's picker, through onPickRequest.
  @Field var picksFiles: Bool = false
  @Field var multiple: Bool = false
  @Field var accept: [String] = []
  @Field var baseUrl: String?
  @Field var cdnBaseUrl: String?
  @Field var messages: [String: String] = [:]
  @Field var theme: String?
  @Field var icons: String?
  @Field var autoSize: Bool = true
  var onUploaded = EventDispatcher()
  var onRejected = EventDispatcher()
  var onFailed = EventDispatcher()
  var onTokenRequest = EventDispatcher()
  var onPickRequest = EventDispatcher()
  var onAutoSize = EventDispatcher()
}

struct CalmLensUploaderView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensUploaderProps

  var body: some View {
    let types = AppBridge.utTypes(for: props.accept)
    let request = SendableEventDispatcher(dispatch: props.onTokenRequest)
    let pick = SendableEventDispatcher(dispatch: props.onPickRequest)
    VerticalAutoSizing(shadowNodeProxy: props.shadowNodeProxy, onAutoSize: props.onAutoSize, autoSize: props.autoSize) {
      CalmLensUploader(
        uploaderId: props.uploaderId, token: props.requestsTokens ? nil : props.token,
        getToken: props.requestsTokens ? { @Sendable in try await TextRequests.shared.ask { request($0) } } : nil,
        projectId: props.projectId, multiple: props.multiple,
        accept: types, baseURL: props.baseUrl, cdnBaseURL: props.cdnBaseUrl ?? WebViewHumanCheck.defaultCDNBaseURL,
        messages: CalmLensMessages.uploader.with(props.messages),
        filePicker: props.picksFiles ? JSFilePicker(dispatch: { pick($0) }, multiple: props.multiple, accept: props.accept) : nil,
        onUploaded: { props.onUploaded(event(AppBridge.json($0))) }, onRejected: { props.onRejected(event(AppBridge.json($0))) },
        onFailed: { props.onFailed(event(AppBridge.json($0))) }
      )
      .id([props.projectId ?? "", props.uploaderId, String(props.requestsTokens), props.baseUrl ?? "", props.cdnBaseUrl ?? ""])
      .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
    }
  }
}

final class CalmLensViewerProps: ExpoSwiftUI.ViewProps {
  @Field var kind: String = ""
  @Field var text: String = ""
  @Field var pageSize: Int = 100
  @Field var initialPage: Int = 1
  @Field var src: String = ""
  @Field var theme: String?
  @Field var icons: String?
  @Field var messages: [String: String] = [:]
  @Field var autoSize: Bool = true
  var onAutoSize = EventDispatcher()
}

struct CalmLensViewerView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensViewerProps

  var body: some View {
    VerticalAutoSizing(shadowNodeProxy: props.shadowNodeProxy, onAutoSize: props.onAutoSize, autoSize: props.autoSize) {
      Group {
        switch props.kind {
        case "text":
          CalmLensText(text: props.text)
        case "spreadsheet":
          CalmLensSpreadsheet(text: props.text, pageSize: props.pageSize, messages: CalmLensMessages.viewer.with(props.messages))
            .id(props.text).id(props.pageSize)
        case "document":
          if let url = URL(string: props.src), ["http", "https"].contains(url.scheme ?? "") {
            CalmLensDocument(url: url, initialPage: props.initialPage, messages: CalmLensMessages.viewer.with(props.messages))
              .id(url).id(props.initialPage)
          }
        default:
          EmptyView()
        }
      }.calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
    }
  }
}

final class CalmLensAssetProps: ExpoSwiftUI.ViewProps {
  @Field var src: String = ""
  @Field var alt: String?
  @Field var display: String = "full"
  @Field var region: String?
  @Field var ageConfirmed: Bool = false
  @Field var lens: String?
  /// A selector string or structured options, as JSON.
  @Field var transform: String?
  @Field var widths: [Int]?
  @Field var stream: Bool = true
  @Field var messages: [String: String] = [:]
  @Field var theme: String?
  @Field var icons: String?
  /// Whether JavaScript opens media itself, through onOpen.
  @Field var handlesOpen: Bool = false
  /// Whether JavaScript fetches a fresh asset URL once a signed one expires, through onExpiredRequest.
  @Field var refreshesUrl: Bool = false
  /// JavaScript's player for this view, which gets its sources through onMediaSource; none without one.
  @Field var playerId: String?
  var onOpen = EventDispatcher()
  var onExpiredRequest = EventDispatcher()
  var onMediaSource = EventDispatcher()
}

struct CalmLensAssetView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensAssetProps

  var body: some View {
    asset
      .id([props.src, props.display, props.region ?? "", String(props.ageConfirmed), props.lens ?? "", props.transform ?? "", props.playerId ?? ""])
      .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
  }

  @ViewBuilder private var asset: some View {
    if let playerId = props.playerId {
      let dispatch = SendableEventDispatcher(dispatch: props.onMediaSource)
      CalmLensAsset(src: props.src, alt: props.alt, options: options, messages: messages, onExpired: refresh, onOpen: open) { source in
        JSPlayerHost(playerId: playerId, source: source, dispatch: { payload in dispatch(payload) })
      }
    } else {
      CalmLensAsset(src: props.src, alt: props.alt, options: options, messages: messages, onExpired: refresh, onOpen: open)
    }
  }

  private var options: AssetView.Options {
    let transform = props.transform.flatMap { JSONValue.parse(Data($0.utf8)) }.flatMap(CdnTransform.init(json:))
    let claims = props.region != nil || props.ageConfirmed ? ViewerClaims(region: props.region, ageConfirmed: props.ageConfirmed) : nil
    return AssetView.Options(display: props.display, viewerClaims: claims, lens: props.lens, transform: transform, widths: props.widths,
      stream: props.stream)
  }

  private var messages: CalmLensMessages { CalmLensMessages.uploader.with(props.messages) }

  private var refresh: (@Sendable () async throws -> String)? {
    guard props.refreshesUrl else { return nil }
    let expired = SendableEventDispatcher(dispatch: props.onExpiredRequest)
    return { try await TextRequests.shared.ask { payload in expired(payload) } }
  }

  private var open: ((URL) -> Void)? {
    guard props.handlesOpen else { return nil }
    let onOpen = props.onOpen
    return { url in onOpen(["url": url.absoluteString]) }
  }
}

/// Where JavaScript's player sits: hands it each source, and takes it away when the view shows
/// something else.
struct JSPlayerHost: View {
  let playerId: String
  let source: CalmLensMediaSource
  let dispatch: @MainActor ([String: Any]) -> Void

  var body: some View {
    Color.clear
      .task(id: source.id) {
        MediaPlayers.sources[playerId] = source
        dispatch(["source": AppBridge.json(source).plain])
      }
      .onDisappear {
        MediaPlayers.sources[playerId] = nil
        dispatch(["source": NSNull()])
      }
  }
}

final class CalmLensMediaPickerProps: ExpoSwiftUI.ViewProps {
  @Field var projectId: String = ""
  @Field var token: String?
  /// Whether JavaScript supplies a fresh client token, through onTokenRequest.
  @Field var requestsTokens: Bool = false
  @Field var multiple: Bool = false
  @Field var maxSelected: Int?
  @Field var accept: String?
  @Field var folderId: String?
  @Field var cancellable: Bool = false
  @Field var uploaderId: String?
  /// Where the reader can add files from: `camera`, `photos` and `files`.
  @Field var sources: [String] = CalmLensFileSource.allCases.map(\.rawValue)
  /// Whether JavaScript runs the app's picker, through onPickRequest.
  @Field var picksFiles: Bool = false
  @Field var baseUrl: String?
  @Field var cdnBaseUrl: String?
  @Field var messages: [String: String] = [:]
  @Field var theme: String?
  @Field var icons: String?
  var onChoose = EventDispatcher()
  var onCancel = EventDispatcher()
  var onSelectionChange = EventDispatcher()
  var onTokenRequest = EventDispatcher()
  var onPickRequest = EventDispatcher()
}

struct CalmLensMediaPickerView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensMediaPickerProps

  var body: some View {
    picker
      .id([props.projectId, String(props.requestsTokens), String(props.multiple), String(props.maxSelected ?? 0),
        props.accept ?? "", props.folderId ?? "", props.uploaderId ?? "",
        props.sources.joined(separator: ","), String(props.picksFiles), props.baseUrl ?? "", props.cdnBaseUrl ?? ""])
      .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
  }

  private var picker: some View {
    let request = SendableEventDispatcher(dispatch: props.onTokenRequest)
    let select = props.onChoose
    let cancel = props.onCancel
    let change = props.onSelectionChange
    let pick = SendableEventDispatcher(dispatch: props.onPickRequest)
    let accept = (props.accept ?? "").split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    return CalmLensMediaPicker(
      projectId: props.projectId, token: props.requestsTokens ? nil : props.token,
      getToken: props.requestsTokens ? { @Sendable in try await TextRequests.shared.ask { request($0) } } : nil, multiple: props.multiple,
      maxSelected: props.maxSelected, accept: props.accept, folderId: props.folderId, uploaderId: props.uploaderId,
      sources: props.sources.compactMap(CalmLensFileSource.init(rawValue:)), baseURL: props.baseUrl,
      cdnBaseURL: props.cdnBaseUrl ?? WebViewHumanCheck.defaultCDNBaseURL, messages: CalmLensMessages.uploader.with(props.messages),
      filePicker: props.picksFiles ? JSFilePicker(dispatch: { pick($0) }, multiple: props.multiple, accept: accept) : nil,
      onSelect: { select(["assets": $0.map { event(AppBridge.json($0)) }]) }, onCancel: props.cancellable ? { cancel() } : nil,
      onSelectionChange: { change(["assets": $0.map { event(AppBridge.json($0)) }]) })
  }
}

final class CalmLensImageProps: ExpoSwiftUI.ViewProps {
  @Field var src: String = ""
  @Field var alt: String = ""
  @Field var widths: [Int]?
  @Field var lens: String?
  @Field var transform: String?
  @Field var region: String?
  @Field var ageConfirmed: Bool = false
  @Field var contentMode: String = "fit"
  @Field var theme: String?
  @Field var icons: String?
  var onLoad = EventDispatcher()
  var onError = EventDispatcher()
}

struct CalmLensImageView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensImageProps

  var body: some View {
    let transform = props.transform.flatMap { JSONValue.parse(Data($0.utf8)) }.flatMap(CdnTransform.init(json:))
    let claims = props.region != nil || props.ageConfirmed ? ViewerClaims(region: props.region, ageConfirmed: props.ageConfirmed) : nil
    CalmLensImage(
      src: props.src,
      alt: props.alt,
      widths: props.widths,
      lens: props.lens,
      transform: transform,
      viewerClaims: claims,
      contentMode: props.contentMode == "fill" ? .fill : .fit,
      onLoad: { props.onLoad() },
      onError: { props.onError() }
    )
    .id([props.src, props.lens ?? "", props.transform ?? "", props.region ?? "", String(props.ageConfirmed)])
    .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
  }
}

final class CalmLensVideoProps: ExpoSwiftUI.ViewProps {
  @Field var src: String = ""
  @Field var stream: Bool = true
  @Field var captions: Bool = true
  @Field var alt: String?
  @Field var region: String?
  @Field var ageConfirmed: Bool = false
  @Field var messages: [String: String] = [:]
  @Field var theme: String?
  @Field var icons: String?
}

struct CalmLensVideoView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensVideoProps

  var body: some View {
    let claims = props.region != nil || props.ageConfirmed ? ViewerClaims(region: props.region, ageConfirmed: props.ageConfirmed) : nil
    CalmLensVideo(
      src: props.src,
      stream: props.stream,
      captions: props.captions,
      alt: props.alt,
      viewerClaims: claims,
      messages: CalmLensMessages.viewer.with(props.messages)
    )
    .id([props.src, String(props.stream), String(props.captions), props.region ?? "", String(props.ageConfirmed)])
    .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
  }
}

final class CalmLensAudioProps: ExpoSwiftUI.ViewProps {
  @Field var src: String = ""
  @Field var stream: Bool = true
  @Field var captions: Bool = true
  @Field var waveform: Bool = true
  @Field var alt: String?
  @Field var region: String?
  @Field var ageConfirmed: Bool = false
  @Field var messages: [String: String] = [:]
  @Field var theme: String?
  @Field var icons: String?
}

struct CalmLensAudioView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensAudioProps

  var body: some View {
    let claims = props.region != nil || props.ageConfirmed ? ViewerClaims(region: props.region, ageConfirmed: props.ageConfirmed) : nil
    CalmLensAudio(
      src: props.src,
      stream: props.stream,
      captions: props.captions,
      waveform: props.waveform,
      alt: props.alt,
      viewerClaims: claims,
      messages: CalmLensMessages.viewer.with(props.messages)
    )
    .id([props.src, String(props.stream), String(props.captions), props.region ?? "", String(props.ageConfirmed)])
    .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
  }
}

final class CalmLensWaveformProps: ExpoSwiftUI.ViewProps {
  @Field var peaks: [Double] = []
  @Field var currentTime: Double = 0
  @Field var duration: Double = 0
  @Field var playing: Bool = false
  @Field var range: [String: Double]?
  /// Whether the app takes `onRangeChange`.
  @Field var trims: Bool = false
  @Field var minRange: Double = 0.1
  @Field var trackOnly: Bool = false
  @Field var label: String?
  @Field var disabled: Bool = false
  @Field var messages: [String: String] = [:]
  @Field var theme: String?
  @Field var icons: String?
  @Field var autoSize: Bool = true
  var onSeek = EventDispatcher()
  var onPlayingChange = EventDispatcher()
  var onRangeChange = EventDispatcher()
  var onAutoSize = EventDispatcher()
}

struct CalmLensWaveformView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensWaveformProps

  var body: some View {
    VerticalAutoSizing(shadowNodeProxy: props.shadowNodeProxy, onAutoSize: props.onAutoSize, autoSize: props.autoSize) {
      CalmLensWaveform(
        peaks: props.peaks,
        currentTime: props.currentTime,
        duration: props.duration,
        playing: props.playing,
        range: AppBridge.timelineRange(props.range?["start"], props.range?["end"]),
        minRange: props.minRange,
        trackOnly: props.trackOnly,
        label: props.label,
        disabled: props.disabled,
        messages: CalmLensMessages.viewer.with(props.messages),
        onSeek: { props.onSeek(["seconds": $0]) },
        onPlayingChange: { props.onPlayingChange(["playing": $0]) },
        onRangeChange: props.trims
          ? { props.onRangeChange(event(AppBridge.json($0, moved: $1))) } : nil
      )
      .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
    }
  }
}

final class CalmLensFilmstripProps: ExpoSwiftUI.ViewProps {
  @Field var src: String = ""
  @Field var currentTime: Double = 0
  @Field var duration: Double = 0
  @Field var playing: Bool = false
  @Field var range: [String: Double]?
  /// Whether the app takes `onRangeChange`.
  @Field var trims: Bool = false
  @Field var minRange: Double = 0.1
  @Field var trackOnly: Bool = false
  @Field var label: String?
  @Field var disabled: Bool = false
  @Field var messages: [String: String] = [:]
  @Field var theme: String?
  @Field var icons: String?
  @Field var autoSize: Bool = true
  var onSeek = EventDispatcher()
  var onPlayingChange = EventDispatcher()
  var onRangeChange = EventDispatcher()
  var onAutoSize = EventDispatcher()
}

struct CalmLensFilmstripView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensFilmstripProps

  var body: some View {
    VerticalAutoSizing(shadowNodeProxy: props.shadowNodeProxy, onAutoSize: props.onAutoSize, autoSize: props.autoSize) {
      CalmLensFilmstrip(
        src: props.src,
        currentTime: props.currentTime,
        duration: props.duration,
        playing: props.playing,
        range: AppBridge.timelineRange(props.range?["start"], props.range?["end"]),
        minRange: props.minRange,
        trackOnly: props.trackOnly,
        label: props.label,
        disabled: props.disabled,
        messages: CalmLensMessages.viewer.with(props.messages),
        onSeek: { props.onSeek(["seconds": $0]) },
        onPlayingChange: { props.onPlayingChange(["playing": $0]) },
        onRangeChange: props.trims
          ? { props.onRangeChange(event(AppBridge.json($0, moved: $1))) } : nil
      )
      .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
    }
  }
}

final class CalmLensCropperProps: ExpoSwiftUI.ViewProps {
  @Field var src: String = ""
  @Field var imageSize: [String: Double]?
  /// The crop, as JSON.
  @Field var value: String?
  @Field var aspectRatio: Double?
  @Field var shapes: [String] = []
  @Field var label: String?
  @Field var disabled: Bool = false
  @Field var messages: [String: String] = [:]
  @Field var theme: String?
  @Field var icons: String?
  @Field var autoSize: Bool = true
  var onChange = EventDispatcher()
  var onAutoSize = EventDispatcher()
}

struct CalmLensCropperView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensCropperProps

  var body: some View {
    VerticalAutoSizing(shadowNodeProxy: props.shadowNodeProxy, onAutoSize: props.onAutoSize, autoSize: props.autoSize) {
      CalmLensCropper(
        src: props.src,
        imageSize: props.imageSize.flatMap { size in
          size["width"].flatMap { width in size["height"].map { CGSize(width: width, height: $0) } }
        },
        value: CalmLensImageCrop(json: parsed(props.value)),
        aspectRatio: props.aspectRatio.map { CGFloat($0) },
        shapes: props.shapes.compactMap(CalmLensImageCrop.Shape.init(rawValue:)),
        label: props.label,
        disabled: props.disabled,
        messages: CalmLensMessages.uploader.with(props.messages),
        onChange: { props.onChange(event(AppBridge.json($0))) }
      )
      .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
    }
  }
}

final class CalmLensPageStripProps: ExpoSwiftUI.ViewProps {
  @Field var src: String = ""
  @Field var pages: [Int]?
  @Field var selected: Int?
  @Field var rotate: Int = 0
  @Field var label: String?
  @Field var disabled: Bool = false
  /// Whether the app takes `onPagesChange`.
  @Field var changes: Bool = false
  @Field var messages: [String: String] = [:]
  @Field var theme: String?
  @Field var icons: String?
  @Field var autoSize: Bool = true
  var onPagesChange = EventDispatcher()
  var onSelect = EventDispatcher()
  var onAutoSize = EventDispatcher()
}

struct CalmLensPageStripView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensPageStripProps

  var body: some View {
    VerticalAutoSizing(shadowNodeProxy: props.shadowNodeProxy, onAutoSize: props.onAutoSize, autoSize: props.autoSize) {
      CalmLensPageStrip(
        src: props.src,
        pages: props.pages,
        selected: props.selected,
        rotate: props.rotate,
        label: props.label,
        disabled: props.disabled,
        messages: CalmLensMessages.pages.with(props.messages),
        onPagesChange: props.changes ? { props.onPagesChange(["pages": $0]) } : nil,
        onSelect: { props.onSelect(["page": $0]) }
      )
      .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
    }
  }
}

final class CalmLensComposerProps: ExpoSwiftUI.ViewProps {
  @Field var defaultValue: String = ""
  @Field var placeholder: String?
  @Field var maxLength: Int?
  @Field var allowEmpty: Bool = false
  @Field var clearOnSubmit: Bool = true
  @Field var accept: [String] = ["image/*", "video/*"]
  @Field var multiple: Bool = true
  @Field var maxFiles: Int = 4
  @Field var attachments: Bool = true
  @Field var projectId: String?
  @Field var uploaderId: String?
  @Field var token: String?
  @Field var requestsTokens: Bool = false
  @Field var cancellable: Bool = false
  @Field var baseUrl: String?
  @Field var cdnBaseUrl: String?
  @Field var messages: [String: String] = [:]
  @Field var theme: String?
  @Field var icons: String?
  @Field var autoSize: Bool = true
  var onSubmit = EventDispatcher()
  var onCancel = EventDispatcher()
  var onTokenRequest = EventDispatcher()
  var onAutoSize = EventDispatcher()
}

struct CalmLensComposerView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensComposerProps

  var body: some View {
    let request = SendableEventDispatcher(dispatch: props.onTokenRequest)
    let submit = SendableEventDispatcher(dispatch: props.onSubmit)
    let cancel = props.onCancel
    let acceptValue = props.accept.isEmpty ? nil : props.accept.joined(separator: ",")
    VerticalAutoSizing(shadowNodeProxy: props.shadowNodeProxy, onAutoSize: props.onAutoSize, autoSize: props.autoSize) {
      CalmLensComposer(
        defaultValue: props.defaultValue,
        placeholder: props.placeholder,
        maxLength: props.maxLength,
        allowEmpty: props.allowEmpty,
        clearOnSubmit: props.clearOnSubmit,
        accept: acceptValue,
        multiple: props.multiple,
        maxFiles: props.maxFiles,
        attachments: props.attachments,
        uploaderId: props.uploaderId,
        token: props.requestsTokens ? nil : props.token,
        getToken: props.requestsTokens ? { @Sendable in try await TextRequests.shared.ask { request($0) } } : nil,
        projectId: props.projectId,
        baseURL: props.baseUrl,
        cdnBaseURL: props.cdnBaseUrl,
        messages: CalmLensMessages.composer.with(props.messages),
        onCancel: props.cancellable ? { cancel() } : nil,
        onSubmit: { submission in
          await MainActor.run {
            submit(event(AppBridge.json(submission)))
          }
        }
      )
      .id([props.projectId ?? "", props.uploaderId ?? "", String(props.requestsTokens), props.baseUrl ?? "", props.cdnBaseUrl ?? ""])
      .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
    }
  }
}

final class CalmLensChatProps: ExpoSwiftUI.ViewProps {
  /// The messages, as JSON.
  @Field var items: String = "[]"
  @Field var label: String?
  @Field var hasOlder: Bool = false
  @Field var typing: [String] = []
  @Field var disabled: Bool = false
  /// The message box's options, as JSON.
  @Field var composer: String?
  @Field var composerMessages: [String: String] = [:]
  /// The reactions to choose from, as JSON; the usual ones by default.
  @Field var reactionChoices: String?
  /// The callbacks the app gave.
  @Field var callbacks: [String] = []
  @Field var requestsTokens: Bool = false
  @Field var messages: [String: String] = [:]
  @Field var theme: String?
  @Field var icons: String?
  var onCall = EventDispatcher()
  var onTokenRequest = EventDispatcher()
}

struct CalmLensChatView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensChatProps

  var body: some View {
    let app = JSCallbacks(props.onCall, names: props.callbacks)
    CalmLensChat(
      items: (parsed(props.items).array ?? []).compactMap(ChatItem.init(json:)),
      label: props.label,
      hasOlder: props.hasOlder,
      typing: props.typing,
      disabled: props.disabled,
      composer: composer,
      reactionChoices: props.reactionChoices.map { (parsed($0).array ?? []).compactMap(ChatReactionChoice.init(json:)) } ?? ChatReactionChoice.defaults,
      messages: CalmLensMessages.chat.with(props.messages),
      onSend: app.has("onSend") ? { try await app.call("onSend", AppBridge.json($0)) } : nil,
      onRetry: app.has("onRetry") ? { try await app.call("onRetry", .object(["id": .string($0.id)])) } : nil,
      onReveal: app.has("onReveal") ? { ChatRevealed(json: try await app.call("onReveal", .object(["id": .string($0.id)]))) } : nil,
      onReport: app.has("onReport") ? { app.tell("onReport", .object(["id": .string($0.id)])) } : nil,
      onLoadOlder: app.has("onLoadOlder") ? { try await app.call("onLoadOlder") } : nil,
      onTyping: app.has("onTyping") ? { app.tell("onTyping") } : nil,
      onReact: app.has("onReact") ? { item, emoji in
        try await app.call("onReact", .object(["id": .string(item.id), "emoji": emoji.map(JSONValue.string) ?? .null]))
      } : nil
    )
    .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
  }

  private var composer: ChatComposerOptions {
    let request = SendableEventDispatcher(dispatch: props.onTokenRequest)
    return ChatComposerOptions(
      json: parsed(props.composer), messages: props.composerMessages,
      getToken: props.requestsTokens ? { @Sendable in try await TextRequests.shared.ask { request($0) } } : nil)
  }
}

final class CalmLensReportDialogProps: ExpoSwiftUI.ViewProps {
  @Field var open: Bool = false
  /// The reasons, as JSON; the usual ones by default.
  @Field var reasons: String?
  @Field var noteMaxLength: Int = 1000
  @Field var messages: [String: String] = [:]
  @Field var theme: String?
  @Field var icons: String?
  var onCall = EventDispatcher()
  var onClose = EventDispatcher()
}

struct CalmLensReportDialogView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensReportDialogProps
  @State private var presented = false

  var body: some View {
    let app = JSCallbacks(props.onCall)
    let close = props.onClose
    Color.clear
      .calmLensReportDialog(
        isPresented: $presented,
        reasons: props.reasons.map { (parsed($0).array ?? []).compactMap(ReportReason.init(json:)) },
        noteMaxLength: props.noteMaxLength,
        messages: CalmLensMessages.report.with(props.messages),
        onReport: { try await app.call("onReport", .object(["reason": .string($0.reason), "note": .string($0.note)])) },
        onClose: { close() }
      )
      .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
      .onAppear { presented = props.open }
      .onChange(of: props.open) { presented = $0 }
  }
}

final class CalmLensPhotoEditorProps: ExpoSwiftUI.ViewProps {
  /// The saved photos, as JSON.
  @Field var photos: String = "[]"
  @Field var uploaderId: String = ""
  @Field var projectId: String?
  @Field var maxPhotos: Int = 6
  @Field var label: String?
  @Field var disabled: Bool = false
  @Field var accept: [String] = []
  @Field var token: String?
  @Field var requestsTokens: Bool = false
  /// Whether photos go as background uploads, which carry on without the editor.
  @Field var background: Bool = false
  @Field var picksFiles: Bool = false
  /// The callbacks the app gave.
  @Field var callbacks: [String] = []
  @Field var baseUrl: String?
  @Field var cdnBaseUrl: String?
  @Field var messages: [String: String] = [:]
  @Field var theme: String?
  @Field var icons: String?
  @Field var autoSize: Bool = true
  var onCall = EventDispatcher()
  var onTokenRequest = EventDispatcher()
  var onPickRequest = EventDispatcher()
  var onAutoSize = EventDispatcher()
}

struct CalmLensPhotoEditorView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensPhotoEditorProps

  var body: some View {
    let app = JSCallbacks(props.onCall, names: props.callbacks)
    let request = SendableEventDispatcher(dispatch: props.onTokenRequest)
    let pick = SendableEventDispatcher(dispatch: props.onPickRequest)
    let accept = props.accept.isEmpty ? ["image/*"] : props.accept
    VerticalAutoSizing(shadowNodeProxy: props.shadowNodeProxy, onAutoSize: props.onAutoSize, autoSize: props.autoSize) {
      CalmLensPhotoEditor(
        photos: (parsed(props.photos).array ?? []).compactMap(EditorPhoto.init(json:)),
        uploaderId: props.uploaderId,
        token: props.requestsTokens ? nil : props.token,
        getToken: props.requestsTokens ? { @Sendable in try await TextRequests.shared.ask { request($0) } } : nil,
        projectId: props.projectId,
        maxPhotos: props.maxPhotos,
        label: props.label,
        disabled: props.disabled,
        accept: accept.joined(separator: ","),
        baseURL: props.baseUrl,
        cdnBaseURL: props.cdnBaseUrl,
        messages: CalmLensMessages.photos.with(props.messages),
        uploaderMessages: CalmLensMessages.uploader.with(props.messages),
        filePicker: props.picksFiles ? JSFilePicker(dispatch: { pick($0) }, multiple: true, accept: accept) : nil,
        background: props.background,
        onAdd: app.has("onAdd") ? { try await app.call("onAdd", AppBridge.json($0)) } : nil,
        onRemove: app.has("onRemove") ? { try await app.call("onRemove", .object(["id": .string($0.id)])) } : nil,
        onReorder: app.has("onReorder") ? { try await app.call("onReorder", .object(["ids": .array($0.map(JSONValue.string))])) } : nil
      )
      .id([props.uploaderId, props.projectId ?? "", String(props.requestsTokens), props.baseUrl ?? "", props.cdnBaseUrl ?? ""])
      .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
    }
  }
}

final class CalmLensReviewQueueProps: ExpoSwiftUI.ViewProps {
  @Field var decisions: [String]?
  @Field var coverMedia: Bool = true
  @Field var noteMaxLength: Int = 1499
  @Field var messages: [String: String] = [:]
  @Field var theme: String?
  @Field var icons: String?
  @Field var autoSize: Bool = true
  var onCall = EventDispatcher()
  var onAutoSize = EventDispatcher()
}

struct CalmLensReviewQueueView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensReviewQueueProps

  var body: some View {
    let app = JSCallbacks(props.onCall)
    VerticalAutoSizing(shadowNodeProxy: props.shadowNodeProxy, onAutoSize: props.onAutoSize, autoSize: props.autoSize) {
      CalmLensReviewQueue(
        decisions: props.decisions?.compactMap(ReviewQueueDecision.init(rawValue:)) ?? ReviewQueueDecision.allCases,
        coverMedia: props.coverMedia,
        noteMaxLength: props.noteMaxLength,
        messages: CalmLensMessages.queue.with(props.messages),
        load: { ReviewQueuePage(json: try await app.call("load", .object(["cursor": $0.map(JSONValue.string) ?? .null]))) },
        onDecide: { item, verdict in
          try await app.call("onDecide", .object([
            "id": .string(item.id), "decision": .string(verdict.decision.rawValue), "note": .string(verdict.note),
          ]))
        }
      )
      .calmLensStyle(style(props.theme)).calmLensIcons(icons(props.icons))
    }
  }
}
