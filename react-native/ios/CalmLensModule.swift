import ExpoModulesCore
import SwiftUI
import UniformTypeIdentifiers

/// The CalmLens views for React Native: the SwiftUI comments, uploader, media picker and asset views,
/// with their props and events. The module's functions answer what the views ask JavaScript for: an
/// upload or picker token, the files the app's picker returned, a fresh asset URL, and what the app's
/// player did.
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
    View(CalmLensComposerView.self)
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

/// Maps MIME accept strings including wildcards (`*/*`, `image/*`, `video/*`, `audio/*`, `text/*`) to UTTypes.
private func utTypes(for accept: [String]) -> [UTType] {
  var result: [UTType] = []
  for raw in accept {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard !trimmed.isEmpty else { continue }
    let type: UTType? = switch trimmed {
    case "*/*", "*": .item
    case "image/*": .image
    case "video/*": .movie
    case "audio/*": .audio
    case "text/*": .text
    default: UTType(mimeType: trimmed)
    }
    if let type, !result.contains(type) { result.append(type) }
  }
  return result.isEmpty ? [.item] : result
}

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

/// The JavaScript theme: colours as `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()` or `rgba()`, and the radius.
func style(_ json: String?) -> CalmLensStyle {
  guard let json, let theme = JSONValue.parse(Data(json.utf8))?.object else { return CalmLensStyle() }
  func color(_ key: String) -> Color? { theme[key]?.string.flatMap(parseColor) }
  return CalmLensStyle(accent: color("accent"), accentText: color("accentText"), text: color("text"), muted: color("muted"), border: color("border"),
    surface: color("surface"), background: color("background"), success: color("success"), warning: color("warning"), danger: color("danger"),
    radius: theme["radius"]?.double.map { CGFloat($0) })
}

private func parseColor(_ value: String) -> Color? {
  let text = value.trimmingCharacters(in: .whitespaces).lowercased()
  if text == "transparent" { return .clear }
  if text.hasPrefix("#") {
    var hex = String(text.dropFirst())
    if hex.count == 3 || hex.count == 4 { hex = hex.map { "\($0)\($0)" }.joined() }
    guard hex.count == 6 || hex.count == 8, let number = UInt64(hex, radix: 16) else { return nil }
    let alpha = hex.count == 8 ? Double(number & 0xFF) / 255 : 1
    let rgb = hex.count == 8 ? number >> 8 : number
    return Color(.sRGB, red: Double((rgb >> 16) & 0xFF) / 255, green: Double((rgb >> 8) & 0xFF) / 255, blue: Double(rgb & 0xFF) / 255, opacity: alpha)
  }
  guard text.hasPrefix("rgb"), let open = text.firstIndex(of: "("), let close = text.lastIndex(of: ")") else { return nil }
  let parts = text[text.index(after: open)..<close].split(whereSeparator: { $0 == "," || $0 == " " || $0 == "/" }).compactMap { Double($0) }
  guard parts.count >= 3 else { return nil }
  return Color(.sRGB, red: parts[0] / 255, green: parts[1] / 255, blue: parts[2] / 255, opacity: parts.count > 3 ? parts[3] : 1)
}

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

/// Reports the view's vertical height without overriding width, so `%` widths stay intact and
/// SwiftUI mounts the wrapped view once.
private struct VerticalAutoSizing<Content: View>: View {
  let shadowNodeProxy: ExpoSwiftUI.ShadowNodeProxy
  let onAutoSize: EventDispatcher
  var autoSize: Bool = true
  @ViewBuilder let content: () -> Content
  @State private var measuredHeight: CGFloat = 0

  var body: some View {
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
        onCommentPosted: { comment in props.onCommentPosted(["id": comment.id, "status": comment.status, "parentId": comment.parentId as Any]) }
      )
      .id([props.projectId, props.thread, props.namespace ?? "default", props.url ?? "", props.title ?? "", props.baseUrl ?? "", props.cdnBaseUrl ?? "", String(props.live), String(props.requestsTokens)])
      .calmLensStyle(style(props.theme))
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
          props.onReviewPosted([
            "id": review.id,
            "status": review.status,
            "parentId": review.parentId as Any,
            "rating": review.rating as Any,
            "title": review.title as Any,
            "verified": review.verified,
          ])
        }
      )
      .id([props.projectId, props.thread, props.namespace, props.url ?? "", props.title ?? "", props.sort ?? "", String(props.showTitle), String(props.allowReplies), props.baseUrl ?? "", props.cdnBaseUrl ?? "", String(props.live), String(props.requestsTokens)])
      .calmLensStyle(style(props.theme))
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
    let types = utTypes(for: props.accept)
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
        onUploaded: { props.onUploaded(Self.payload($0)) }, onRejected: { props.onRejected(Self.payload($0)) },
        onFailed: { props.onFailed(["errorCode": $0.errorCode as Any, "assetId": $0.assetId as Any, "name": $0.file.name, "contentType": $0.file.contentType]) }
      )
      .id([props.projectId ?? "", props.uploaderId, String(props.requestsTokens), props.baseUrl ?? "", props.cdnBaseUrl ?? ""])
      .calmLensStyle(style(props.theme))
    }
  }

  private static func payload(_ result: UploadResult) -> [String: Any] {
    ["assetId": result.assetId, "decision": result.decision as Any, "name": result.file.name, "contentType": result.file.contentType,
      "unmetFaceRequirement": result.unmetFaceRequirement as Any]
  }
}

final class CalmLensViewerProps: ExpoSwiftUI.ViewProps {
  @Field var kind: String = ""
  @Field var text: String = ""
  @Field var pageSize: Int = 100
  @Field var initialPage: Int = 1
  @Field var src: String = ""
  @Field var theme: String?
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
          CalmLensTextViewer(text: props.text)
        case "spreadsheet":
          CalmLensSpreadsheetViewer(text: props.text, pageSize: props.pageSize, messages: CalmLensMessages.viewer.with(props.messages))
            .id(props.text).id(props.pageSize)
        case "document":
          if let url = URL(string: props.src), ["http", "https"].contains(url.scheme ?? "") {
            CalmLensDocumentViewer(url: url, initialPage: props.initialPage, messages: CalmLensMessages.viewer.with(props.messages))
              .id(url).id(props.initialPage)
          }
        default:
          EmptyView()
        }
      }.calmLensStyle(style(props.theme))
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
      .calmLensStyle(style(props.theme))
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
        var payload: [String: Any] = ["kind": source.kind, "src": source.url.absoluteString, "streaming": source.streaming, "alt": source.alt]
        if let poster = source.poster { payload["poster"] = poster.absoluteString }
        if let peaks = source.peaks { payload["peaks"] = peaks }
        if let captions = source.captions {
          payload["captions"] = ["src": captions.src, "language": captions.language as Any]
        }
        if let resume = source.resumeFrom { payload["resumeFrom"] = ["position": resume.position, "playing": resume.playing] }
        dispatch(["source": payload])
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
      .calmLensStyle(style(props.theme))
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
      onSelect: { select(["assets": $0.map(Self.payload)]) }, onCancel: props.cancellable ? { cancel() } : nil,
      onSelectionChange: { change(["assets": $0.map(Self.payload)]) })
  }

  static func payload(_ asset: PickedAsset) -> [String: Any] {
    ["id": asset.id, "name": asset.name, "mimeType": asset.mimeType, "kind": asset.kind, "size": asset.size, "width": asset.width as Any,
      "height": asset.height as Any, "folderId": asset.folderId as Any, "createdAt": asset.createdAt, "url": asset.url,
      "previewUrl": asset.previewURL as Any, "altText": asset.altText as Any]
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
    .calmLensStyle(style(props.theme))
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
    .calmLensStyle(style(props.theme))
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
            submit([
              "text": submission.text,
              "assetIds": submission.assetIds,
              "files": submission.files.map { ["name": $0.name, "contentType": $0.contentType] },
            ])
          }
        }
      )
      .id([props.projectId ?? "", props.uploaderId ?? "", String(props.requestsTokens), props.baseUrl ?? "", props.cdnBaseUrl ?? ""])
      .calmLensStyle(style(props.theme))
    }
  }
}
