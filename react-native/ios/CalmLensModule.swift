import ExpoModulesCore
import SwiftUI

/// The CalmLens views for React Native: the SwiftUI comments, uploader and asset views, with their
/// props and events. `resolveUploadToken` answers an uploader's request for a new upload token.
public final class CalmLensModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CalmLens")

    AsyncFunction("resolveUploadToken") { (requestId: String, token: String?, message: String?) in
      await UploadTokenRequests.shared.resolve(requestId, token: token, message: message)
    }

    View(CalmLensCommentsView.self)
    View(CalmLensUploaderView.self)
    View(CalmLensAssetView.self)
  }
}

/// Upload tokens the uploaders asked JavaScript for, by request.
actor UploadTokenRequests {
  static let shared = UploadTokenRequests()
  private var waiting: [String: CheckedContinuation<String, any Error>] = [:]

  func wait(_ requestId: String) async throws -> String {
    try await withCheckedThrowingContinuation { waiting[requestId] = $0 }
  }

  func resolve(_ requestId: String, token: String?, message: String?) {
    guard let continuation = waiting.removeValue(forKey: requestId) else { return }
    if let token, !token.isEmpty {
      continuation.resume(returning: token)
    } else {
      continuation.resume(throwing: CalmLensError(code: CalmLensError.invalidConfig, message: message ?? "The upload token provider returned no token"))
    }
  }
}

final class CalmLensCommentsProps: ExpoSwiftUI.ViewProps {
  @Field var siteId: String = ""
  @Field var thread: String = ""
  @Field var commenterToken: String?
  @Field var baseUrl: String?
  @Field var cdnBaseUrl: String?
  @Field var messages: [String: String] = [:]
  var onCommentPosted = EventDispatcher()
}

struct CalmLensCommentsView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensCommentsProps

  var body: some View {
    ExpoSwiftUI.AutoSizingStack(shadowNodeProxy: props.shadowNodeProxy, axis: .vertical) {
      CalmLensComments(
        siteId: props.siteId, thread: props.thread, commenterToken: props.commenterToken, baseURL: props.baseUrl,
        cdnBaseURL: props.cdnBaseUrl ?? WebViewHumanCheck.defaultCDNBaseURL, messages: CalmLensMessages.comments.with(props.messages),
        onCommentPosted: { comment in props.onCommentPosted(["id": comment.id, "status": comment.status, "parentId": comment.parentId as Any]) }
      )
      .id([props.siteId, props.thread, props.baseUrl ?? "", props.cdnBaseUrl ?? ""])
    }
  }
}

final class CalmLensUploaderProps: ExpoSwiftUI.ViewProps {
  @Field var uploaderId: String = ""
  @Field var uploadToken: String?
  /// Whether JavaScript supplies a new token for each upload, through onUploadTokenRequest.
  @Field var requestsUploadTokens: Bool = false
  @Field var multiple: Bool = false
  @Field var accept: [String] = []
  @Field var baseUrl: String?
  @Field var cdnBaseUrl: String?
  @Field var messages: [String: String] = [:]
  var onUploaded = EventDispatcher()
  var onRejected = EventDispatcher()
  var onUploadTokenRequest = EventDispatcher()
}

struct CalmLensUploaderView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensUploaderProps

  var body: some View {
    let types = props.accept.compactMap { UTType(mimeType: $0) }
    let request = props.onUploadTokenRequest
    ExpoSwiftUI.AutoSizingStack(shadowNodeProxy: props.shadowNodeProxy, axis: .vertical) {
      CalmLensUploader(
        uploaderId: props.uploaderId, uploadToken: props.requestsUploadTokens ? nil : props.uploadToken,
        uploadTokens: props.requestsUploadTokens ? { await Self.requestToken(request) } : nil, multiple: props.multiple,
        accept: types.isEmpty ? [.item] : types, baseURL: props.baseUrl, cdnBaseURL: props.cdnBaseUrl ?? WebViewHumanCheck.defaultCDNBaseURL,
        messages: CalmLensMessages.uploader.with(props.messages),
        onUploaded: { props.onUploaded(Self.payload($0)) }, onRejected: { props.onRejected(Self.payload($0)) }
      )
      .id([props.uploaderId, props.uploadToken ?? "", String(props.requestsUploadTokens), props.baseUrl ?? "", props.cdnBaseUrl ?? ""])
    }
  }

  @MainActor private static func requestToken(_ request: EventDispatcher) async throws -> String {
    let requestId = UUID().uuidString
    async let token = UploadTokenRequests.shared.wait(requestId)
    request(["requestId": requestId])
    return try await token
  }

  private static func payload(_ result: UploadResult) -> [String: Any] {
    ["assetId": result.assetId, "decision": result.decision as Any, "name": result.file.name, "contentType": result.file.contentType]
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
  /// Whether JavaScript opens media itself, through onOpen.
  @Field var handlesOpen: Bool = false
  var onOpen = EventDispatcher()
}

struct CalmLensAssetView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: CalmLensAssetProps

  var body: some View {
    let transform = props.transform.flatMap { JSONValue.parse(Data($0.utf8)) }.flatMap(CdnTransform.init(json:))
    let claims = props.region != nil || props.ageConfirmed ? ViewerClaims(region: props.region, ageConfirmed: props.ageConfirmed) : nil
    let options = AssetView.Options(display: props.display, viewerClaims: claims, lens: props.lens, transform: transform, widths: props.widths,
      stream: props.stream)
    let onOpen = props.onOpen
    CalmLensAsset(src: props.src, alt: props.alt, options: options, messages: CalmLensMessages.uploader.with(props.messages),
      onOpen: props.handlesOpen ? { onOpen(["url": $0.absoluteString]) } : nil)
      .id([props.src, props.display, props.region ?? "", String(props.ageConfirmed), props.lens ?? "", props.transform ?? ""])
  }
}
