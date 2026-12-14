#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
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
  public nonisolated static let defaultLoadTimeout: Duration = .seconds(30)
  public nonisolated let cdnBaseURL: String
  public nonisolated let projectId: String?
  /// The page the host shows, while a check runs.
  @Published var page: URL?
  /// Whether the check needs the reader, so the host shows it.
  @Published var interactive = false
  private var waiting: CheckedContinuation<String, any Error>?
  private var loadTimeoutTask: Task<Void, Never>?
  private var persistentWebView: WKWebView?
  private var loadedURL: URL?

  /// - Parameters:
  ///   - cdnBaseURL: the CDN that serves the check's page
  ///   - projectId: the comment project, for comments; nil for an uploader, whose project the API knows
  public nonisolated init(cdnBaseURL: String = WebViewHumanCheck.defaultCDNBaseURL, projectId: String? = nil) {
    self.cdnBaseURL = cdnBaseURL
    self.projectId = projectId
  }

  public nonisolated func run(_ required: HumanCheckRequired) async throws -> String { try await start(required) }

  private func start(_ required: HumanCheckRequired) async throws -> String {
    var components = URLComponents(string: cdnBaseURL + "/embed/human-check")!
    var query = [URLQueryItem(name: "action", value: required.action), URLQueryItem(name: "channel", value: "native")]
    if let project = required.projectId ?? projectId { query.insert(URLQueryItem(name: "project", value: project), at: 0) }
    if required.mode == "always" { query.append(URLQueryItem(name: "appearance", value: "always")) }
    components.queryItems = query
    finish(.failure(CalmLensError(code: CalmLensError.humanCheckRequired, message: "A newer human check replaced this one")))
    let targetURL = components.url
    return try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { continuation in
        waiting = continuation
        interactive = required.mode == "always"
        page = targetURL
        scheduleLoadTimeout()
      }
    } onCancel: {
      Task { @MainActor in self.finish(.failure(CancellationError())) }
    }
  }

  func ensureWebView(for url: URL) -> WKWebView {
    if let existing = persistentWebView {
      if loadedURL != url {
        loadedURL = url
        existing.load(URLRequest(url: url))
      }
      return existing
    }
    let configuration = WKWebViewConfiguration()
    let messages = HumanCheckMessages(self)
    configuration.userContentController.add(messages, name: "calmlensHumanCheck")
    let view = WKWebView(frame: .zero, configuration: configuration)
    view.navigationDelegate = messages
    persistentWebView = view
    loadedURL = url
    view.load(URLRequest(url: url))
    return view
  }

  private func scheduleLoadTimeout() {
    loadTimeoutTask?.cancel()
    loadTimeoutTask = Task { [weak self] in
      do {
        try await Task.sleep(for: Self.defaultLoadTimeout)
      } catch {
        return
      }
      guard let self, self.waiting != nil, !self.interactive else { return }
      self.failLoad()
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
    case "interactive":
      loadTimeoutTask?.cancel()
      loadTimeoutTask = nil
      interactive = true
    case "expired": break
    default: finish(.failure(CalmLensError(code: CalmLensError.humanCheckFailed, message: "The human check failed")))
    }
  }

  func failLoad() {
    finish(.failure(CalmLensError(code: CalmLensError.humanCheckFailed, message: "The human check failed to load")))
  }

  func cancel() { finish(.failure(CancellationError())) }

  /// Whether a frame on this origin may post to the app: the CDN's own origin only.
  nonisolated func isCDNOrigin(scheme: String?, host: String?, port: Int?) -> Bool {
    guard let cdn = URLComponents(string: cdnBaseURL), let scheme, let host else { return false }
    func effectivePort(_ scheme: String?, _ port: Int?) -> Int? {
      if let port, port != 0 { return port }
      switch scheme?.lowercased() {
      case "https": return 443
      case "http": return 80
      default: return nil
      }
    }
    return scheme.lowercased() == cdn.scheme?.lowercased() && host.lowercased() == cdn.host?.lowercased()
      && effectivePort(scheme, port) == effectivePort(cdn.scheme, cdn.port)
  }

  /// Whether the check's web view may load `url` into a frame: its main frame stays on the CDN,
  /// while the page's own frames, such as Turnstile's, load from elsewhere.
  nonisolated func allowsNavigation(to url: URL?, mainFrame: Bool) -> Bool {
    guard mainFrame else { return true }
    guard let url, let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return false }
    return isCDNOrigin(scheme: components.scheme, host: components.host, port: components.port)
  }

  private func finish(_ result: Result<String, any Error>) {
    loadTimeoutTask?.cancel()
    loadTimeoutTask = nil
    guard let waiting else { return }
    self.waiting = nil
    page = nil
    interactive = false
    persistentWebView?.stopLoading()
    persistentWebView?.configuration.userContentController.removeScriptMessageHandler(forName: "calmlensHumanCheck")
    persistentWebView = nil
    loadedURL = nil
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
      if let page = check.page {
        VStack(spacing: 0) {
          #if os(macOS)
            HStack {
              Text(CalmLensMessages.uploader["humanCheck"]).font(.headline)
              Spacer()
              Button(CalmLensMessages.uploader["pickerCancel"]) { check.cancel() }
                .keyboardShortcut(.cancelAction)
                .accessibilityIdentifier("human-check.cancel")
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            Divider()
          #endif
          HumanCheckWebView(page: page, check: check).frame(minWidth: 320, minHeight: 320)
        }
      }
    }
  }
}

/// Takes the page's messages and keeps the web view on the CDN. The web view's content controller
/// holds it, which keeps it alive as the web view's navigation delegate too.
final class HumanCheckMessages: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
  weak var check: WebViewHumanCheck?

  init(_ check: WebViewHumanCheck) { self.check = check }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    MainActor.assumeIsolated {
      // Only the CDN's page in the main frame can post to the app, not frames or pages from elsewhere.
      let frame = message.frameInfo, origin = frame.securityOrigin
      guard let check, frame.isMainFrame,
        check.isCDNOrigin(scheme: origin.protocol, host: origin.host, port: origin.port)
      else { return }
      check.receive(message.body)
    }
  }

  @MainActor
  func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
    // A navigation without a target frame opens a new window, which counts as leaving the page.
    let mainFrame = navigationAction.targetFrame?.isMainFrame ?? true
    return check?.allowsNavigation(to: navigationAction.request.url, mainFrame: mainFrame) == true ? .allow : .cancel
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
    handleNavigationError(error)
  }

  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
    handleNavigationError(error)
  }

  private func handleNavigationError(_ error: any Error) {
    let nsError = error as NSError
    if nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled { return }
    MainActor.assumeIsolated { check?.failLoad() }
  }
}

#if os(macOS)
  struct HumanCheckWebView: NSViewRepresentable {
    let page: URL
    let check: WebViewHumanCheck
    func makeNSView(context: Context) -> NSView {
      let container = NSView(frame: .zero)
      attach(context: context, container: container)
      return container
    }
    func updateNSView(_ view: NSView, context: Context) {
      attach(context: context, container: view)
    }
    private func attach(context: Context, container: NSView) {
      let webView = check.ensureWebView(for: page)
      if webView.superview !== container {
        webView.removeFromSuperview()
        webView.frame = container.bounds
        webView.autoresizingMask = [.width, .height]
        container.addSubview(webView)
      }
    }
  }
#else
  struct HumanCheckWebView: UIViewRepresentable {
    let page: URL
    let check: WebViewHumanCheck
    func makeUIView(context: Context) -> UIView {
      let container = UIView(frame: .zero)
      attach(container: container)
      return container
    }
    func updateUIView(_ view: UIView, context: Context) {
      attach(container: view)
    }
    private func attach(container: UIView) {
      let webView = check.ensureWebView(for: page)
      if webView.superview !== container {
        webView.removeFromSuperview()
        webView.frame = container.bounds
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        container.addSubview(webView)
      }
    }
  }
#endif
#endif
