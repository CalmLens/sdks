#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI
import WebKit

/// Runs CalmLens's human check in a web view: invisibly while the check passes on its own, in a
/// sheet when it needs the reader. The CalmLens views show it themselves; to use it with
/// ``CalmLensAppClient`` or ``CalmLensCommentsClient`` directly, put ``CalmLensHumanCheckHost`` in
/// your view hierarchy.
@MainActor
public final class WebViewHumanCheck: ObservableObject, HumanCheck {
  public nonisolated static let defaultCDNBaseURL = "https://cdn.calmlens.com/v1"
  public nonisolated let cdnBaseURL: String
  public nonisolated let siteId: String?
  /// The page the host shows, while a check runs.
  @Published var page: URL?
  /// Whether the check needs the reader, so the host shows it.
  @Published var interactive = false
  private var waiting: CheckedContinuation<String, any Error>?

  /// - Parameters:
  ///   - cdnBaseURL: the CDN that serves the check's page
  ///   - siteId: the comment site, for comments; nil for an uploader, whose site the API knows
  public nonisolated init(cdnBaseURL: String = WebViewHumanCheck.defaultCDNBaseURL, siteId: String? = nil) {
    self.cdnBaseURL = cdnBaseURL
    self.siteId = siteId
  }

  public nonisolated func run(_ required: HumanCheckRequired) async throws -> String { try await start(required) }

  private func start(_ required: HumanCheckRequired) async throws -> String {
    var components = URLComponents(string: cdnBaseURL + "/embed/human-check")!
    var query = [URLQueryItem(name: "action", value: required.action), URLQueryItem(name: "channel", value: "native")]
    if let siteId { query.insert(URLQueryItem(name: "site", value: siteId), at: 0) }
    if required.mode == "always" { query.append(URLQueryItem(name: "appearance", value: "always")) }
    components.queryItems = query
    finish(.failure(CalmLensError(code: CalmLensError.humanCheckRequired, message: "A newer human check replaced this one")))
    return try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { continuation in
        waiting = continuation
        interactive = required.mode == "always"
        page = components.url
      }
    } onCancel: {
      Task { @MainActor in self.finish(.failure(CancellationError())) }
    }
  }

  /// A message the page posted: `{calmlensHumanCheck: 1, type, token?}`.
  func receive(_ body: Any) {
    guard let text = body as? String, let data = text.data(using: .utf8),
      let message = try? JSONSerialization.jsonObject(with: data) as? [String: Any], message["calmlensHumanCheck"] as? Int == 1
    else { return }
    switch message["type"] as? String {
    case "token": finish(.success(message["token"] as? String ?? ""))
    case "not-required": finish(.success(""))
    case "interactive": interactive = true
    case "expired": break
    default: finish(.failure(CalmLensError(code: CalmLensError.humanCheckFailed, message: "The human check failed")))
    }
  }

  func cancel() { finish(.failure(CancellationError())) }

  private func finish(_ result: Result<String, any Error>) {
    guard let waiting else { return }
    self.waiting = nil
    page = nil
    interactive = false
    waiting.resume(with: result)
  }
}

/// Shows a ``WebViewHumanCheck``'s page while it runs: hidden until the check needs the reader.
public struct CalmLensHumanCheckHost: View {
  @ObservedObject var check: WebViewHumanCheck

  public init(_ check: WebViewHumanCheck) { self.check = check }

  public var body: some View {
    ZStack {
      if let page = check.page, !check.interactive {
        HumanCheckWebView(page: page, check: check).frame(width: 1, height: 1).opacity(0).accessibilityHidden(true)
      }
    }
    .sheet(isPresented: Binding(get: { check.interactive && check.page != nil }, set: { if !$0 { check.cancel() } })) {
      if let page = check.page { HumanCheckWebView(page: page, check: check).frame(minWidth: 320, minHeight: 320) }
    }
  }
}

final class HumanCheckMessages: NSObject, WKScriptMessageHandler {
  weak var check: WebViewHumanCheck?

  init(_ check: WebViewHumanCheck) { self.check = check }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    let body = message.body
    MainActor.assumeIsolated { check?.receive(body) }
  }
}

@MainActor
private func makeWebView(_ page: URL, _ check: WebViewHumanCheck) -> WKWebView {
  let configuration = WKWebViewConfiguration()
  configuration.userContentController.add(HumanCheckMessages(check), name: "calmlensHumanCheck")
  let view = WKWebView(frame: .zero, configuration: configuration)
  view.load(URLRequest(url: page))
  return view
}

#if os(macOS)
  struct HumanCheckWebView: NSViewRepresentable {
    let page: URL
    let check: WebViewHumanCheck
    func makeNSView(context: Context) -> WKWebView { makeWebView(page, check) }
    func updateNSView(_ view: WKWebView, context: Context) {}
  }
#else
  struct HumanCheckWebView: UIViewRepresentable {
    let page: URL
    let check: WebViewHumanCheck
    func makeUIView(context: Context) -> WKWebView { makeWebView(page, check) }
    func updateUIView(_ view: WKWebView, context: Context) {}
  }
#endif
